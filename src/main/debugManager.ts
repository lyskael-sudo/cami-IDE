import path from 'node:path'
import { promises as fs } from 'node:fs'
import type {
  DebugBreakpointFile,
  DebugBreakpointInput,
  DebugConfiguration,
  DebugConfigurationList,
  DebugEvaluateResult,
  DebugEvent,
  DebugScope,
  DebugSessionState,
  DebugStackFrame,
  DebugVariable,
  DebugVerifiedBreakpoint
} from '../preload'
import { parseJsonc } from './jsonc'
import { findExecutable } from './processUtils'
import { MAX_CONFIG_BYTES, normalizeBreakpoints, pathIsInside, expandLaunchString, expandLaunchValue, readStringArray, asRecord, readStringRecord } from './debugUtils'
import type {
  RawLaunchConfiguration,
  DebugSession,
  DebugSessionCallbacks,
  LaunchFile
} from './debugTypes'
import { NodeInspectorSession } from './nodeDebugSession'
import { DapSession } from './dapSession'

type SendDebugEvent = (event: DebugEvent) => void
export class DebugManager {
  private readonly send: SendDebugEvent
  private root: string | null = null
  private session: DebugSession | null = null
  private sessionName: string | null = null
  private state: DebugSessionState = 'idle'

  /** Initialise une instance et ses dépendances. */
  constructor(send: SendDebugEvent) {
    this.send = send
  }

  /** Définit Workspace. */
  async setWorkspace(root: string): Promise<void> {
    await this.stop()
    this.root = root
    this.state = 'idle'
  }

  /** Libère les ressources de dispose. */
  async dispose(): Promise<void> {
    await this.stop()
    this.root = null
  }

  /** Obtient Configurations. */
  async getConfigurations(
    activeFilePath: string | null = null
  ): Promise<DebugConfigurationList> {
    const root = this.requireRoot()
    return readLaunchConfigurations(root, activeFilePath)
  }

  /** Démarre start. */
  async start(
    configurationId: string,
    breakpointsInput: DebugBreakpointFile[],
    activeFilePath: string | null = null
  ): Promise<DebugVerifiedBreakpoint[]> {
    const root = this.requireRoot()
    const configurations = await readLaunchConfigurations(root, activeFilePath)
    const configuration = configurations.configurations.find(
      (candidate) => candidate.id === configurationId
    )
    if (!configuration) {
      throw new Error('Cette configuration de débogage n’existe plus.')
    }

    return this.startWithConfiguration(root, configuration, breakpointsInput)
  }

  /** Démarre File. */
  async startFile(
    filePathInput: string,
    breakpointsInput: DebugBreakpointFile[]
  ): Promise<DebugVerifiedBreakpoint[]> {
    const root = this.requireRoot()
    const filePath = path.resolve(filePathInput)
    if (!pathIsInside(root, filePath)) {
      throw new Error('Le fichier à déboguer se trouve hors du dossier de travail.')
    }

    const extension = path.extname(filePath).toLocaleLowerCase()
    if (!['.js', '.mjs', '.cjs'].includes(extension)) {
      throw new Error(
        'Le débogage direct est disponible pour les fichiers JavaScript (.js, .mjs, .cjs).'
      )
    }

    let stats
    try {
      stats = await fs.stat(filePath)
    } catch {
      throw new Error('Le fichier à déboguer est introuvable.')
    }
    if (!stats.isFile()) {
      throw new Error('Le chemin à déboguer n’est pas un fichier.')
    }

    const configuration: DebugConfiguration = {
      id: 'active-file',
      name: `Fichier actif — ${path.basename(filePath)}`,
      type: 'node',
      request: 'launch',
      program: filePath,
      args: [],
      cwd: root,
      env: {},
      runtime: null,
      runtimeArgs: [],
      stopOnEntry: false,
      pauseOnExceptions: false,
      adapterCommand: null,
      adapterArgs: [],
      adapterEnv: {},
      configuration: {},
      source: 'auto'
    }

    return this.startWithConfiguration(root, configuration, breakpointsInput)
  }

  /** Démarre With Configuration. */
  private async startWithConfiguration(
    root: string,
    configuration: DebugConfiguration,
    breakpointsInput: DebugBreakpointFile[]
  ): Promise<DebugVerifiedBreakpoint[]> {
    if (this.session) {
      await this.stop()
    }

    const validatedConfiguration = await validateConfiguration(root, configuration)
    const breakpoints = normalizeBreakpoints(root, breakpointsInput)
    this.sessionName = configuration.name
    this.emitState('starting', null, `Préparation de « ${configuration.name} »…`)

    const callbacks: DebugSessionCallbacks = {
      onStopped: (reason, description, threadId) => {
        this.emitState('paused', description, null)
        this.send({
          type: 'stopped',
          reason,
          description,
          threadId
        })
      },
      onContinued: () => {
        if (this.state !== 'running') {
          this.emitState('running', null, null)
        }
        this.send({ type: 'continued' })
      },
      onConsole: (category, text) => {
        this.send({ type: 'console', category, text })
      },
      onTerminated: (exitCode) => {
        this.session = null
        this.emitState(
          'stopped',
          null,
          exitCode === null
            ? 'La session de débogage est terminée.'
            : `Le programme s’est arrêté avec le code ${exitCode}.`
        )
        this.send({ type: 'terminated', exitCode })
      },
      onBreakpoints: (verified) => {
        this.send({ type: 'breakpoints', breakpoints: verified })
      }
    }

    let session: DebugSession
    try {
      session =
        validatedConfiguration.type === 'node'
          ? await NodeInspectorSession.create(root, validatedConfiguration, callbacks)
          : await DapSession.create(root, validatedConfiguration, callbacks)
    } catch (error) {
      this.session = null
      const message =
        error instanceof Error ? error.message : 'Impossible de démarrer le débogage.'
      this.emitState('error', null, message)
      this.send({ type: 'console', category: 'system', text: `${message}\n` })
      throw error
    }

    this.session = session
    try {
      const verified = await session.start(breakpoints)
      if (this.state === 'starting') {
        this.emitState('running', null, null)
      }
      return verified
    } catch (error) {
      await session.stop()
      this.session = null
      const message =
        error instanceof Error ? error.message : 'Impossible de démarrer la session de débogage.'
      this.emitState('error', null, message)
      this.send({ type: 'console', category: 'system', text: `${message}\n` })
      throw error
    }
  }

  /** Arrête stop. */
  async stop(): Promise<void> {
    const session = this.session
    this.session = null
    if (session) {
      await session.stop()
    }
    if (this.state !== 'idle' && this.state !== 'stopped' && this.state !== 'error') {
      this.emitState('stopped', null, 'Session de débogage arrêtée.')
    } else {
      this.state = this.state === 'error' ? 'error' : 'stopped'
    }
  }

  /** Implémente l’opération « continue ». */
  async continue(): Promise<void> {
    await this.requireSession().continue()
  }

  /** Interrompt pause. */
  async pause(): Promise<void> {
    await this.requireSession().pause()
  }

  /** Implémente l’opération « next ». */
  async next(): Promise<void> {
    await this.requireSession().next()
  }

  /** Effectue l’action de débogage step In. */
  async stepIn(): Promise<void> {
    await this.requireSession().stepIn()
  }

  /** Effectue l’action de débogage step Out. */
  async stepOut(): Promise<void> {
    await this.requireSession().stepOut()
  }

  /** Définit Breakpoints. */
  async setBreakpoints(
    filePathInput: string,
    breakpointsInput: DebugBreakpointInput[]
  ): Promise<DebugVerifiedBreakpoint[]> {
    const root = this.requireRoot()
    const filePath = path.resolve(filePathInput)
    if (!pathIsInside(root, filePath)) {
      throw new Error('Le fichier de point d’arrêt se trouve hors du dossier de travail.')
    }
    const normalized = normalizeBreakpoints(root, [
      {
        path: filePath,
        breakpoints: breakpointsInput
      }
    ])[0]
    if (!normalized) {
      return []
    }
    if (!this.session) {
      return []
    }
    return this.session.setBreakpoints(filePath, normalized.breakpoints)
  }

  /** Obtient la pile d’exécution pour stack Trace. */
  async stackTrace(): Promise<DebugStackFrame[]> {
    return this.session ? this.session.stackTrace() : []
  }

  /** Obtient les portées pour scopes. */
  async scopes(frameId: number): Promise<DebugScope[]> {
    if (!Number.isInteger(frameId) || frameId < 0) {
      return []
    }
    return this.session ? this.session.scopes(frameId) : []
  }

  /** Obtient les variables pour variables. */
  async variables(reference: number): Promise<DebugVariable[]> {
    if (!Number.isInteger(reference) || reference <= 0) {
      return []
    }
    return this.session ? this.session.variables(reference) : []
  }

  /** Évalue evaluate. */
  async evaluate(expression: string, frameId: number | null): Promise<DebugEvaluateResult> {
    return this.requireSession().evaluate(expression, frameId)
  }

  /** Implémente l’opération « require Root ». */
  private requireRoot(): string {
    if (!this.root) {
      throw new Error('Aucun dossier de travail n’est ouvert.')
    }
    return this.root
  }

  /** Implémente l’opération « require Session ». */
  private requireSession(): DebugSession {
    if (!this.session) {
      throw new Error('Aucune session de débogage active.')
    }
    return this.session
  }

  /** Implémente l’opération « emit State ». */
  private emitState(
    state: DebugSessionState,
    _description: string | null,
    message: string | null
  ): void {
    this.state = state
    this.send({
      type: 'state',
      state,
      sessionName: this.sessionName,
      message
    })
  }
}

/** Lit Launch Configurations. */
export async function readLaunchConfigurations(
  root: string,
  activeFilePath: string | null = null
): Promise<DebugConfigurationList> {
  const activeFile =
    activeFilePath && pathIsInside(root, activeFilePath) ? activeFilePath : null
  const candidates = [
    path.join(root, '.cami', 'launch.json'),
    path.join(root, '.vscode', 'launch.json')
  ]

  let configPath: string | null = null
  for (const candidate of candidates) {
    try {
      const stats = await fs.stat(candidate)
      if (stats.isFile()) {
        configPath = candidate
        break
      }
    } catch {
      // Try the next candidate.
    }
  }

  let error: string | null = null
  const configurations: DebugConfiguration[] = []
  let launchFilePresent = false
  let ignored = 0

  if (configPath) {
    launchFilePresent = true
    try {
      const stats = await fs.stat(configPath)
      if (stats.size > MAX_CONFIG_BYTES) {
        throw new Error('Le fichier launch.json est trop volumineux.')
      }
      const parsed = parseJsonc<LaunchFile>(await fs.readFile(configPath, 'utf8'))
      const rawConfigurations = parsed.configurations
      if (!Array.isArray(rawConfigurations)) {
        throw new Error('Le fichier launch.json ne contient aucune configuration.')
      }

      for (let index = 0; index < rawConfigurations.length && index < 200; index += 1) {
        const raw = asRecord(rawConfigurations[index]) as RawLaunchConfiguration | null
        if (!raw) {
          continue
        }
        const type = typeof raw.type === 'string' ? raw.type.toLocaleLowerCase() : ''
        const request = raw.request === 'attach' ? 'attach' : 'launch'
        if (type === 'node' || type === 'pwa-node') {
          if (request === 'attach') {
            ignored += 1
            continue
          }
          if (typeof raw.program !== 'string' || raw.program.length === 0) {
            ignored += 1
            continue
          }
          const expandedProgram = expandLaunchString(raw.program, root, activeFile)
          const program = expandedProgram.includes('${')
            ? null
            : path.resolve(root, expandedProgram)
          const expandedCwd =
            typeof raw.cwd === 'string' && raw.cwd.length > 0
              ? expandLaunchString(raw.cwd, root, activeFile)
              : root
          const runtimeValue =
            typeof raw.runtimeExecutable === 'string'
              ? raw.runtimeExecutable
              : typeof raw.runtime === 'string'
                ? raw.runtime
                : null
          configurations.push({
            id: `launch:${index}`,
            name:
              typeof raw.name === 'string' && raw.name.length > 0
                ? raw.name.slice(0, 200)
                : `Configuration Node ${index + 1}`,
            type: 'node',
            request: 'launch',
            program,
            args: readStringArray(raw.args).map((argument) =>
              expandLaunchString(argument, root, activeFile)
            ),
            cwd: path.resolve(root, expandedCwd),
            env: Object.fromEntries(
              Object.entries(readStringRecord(raw.env)).map(([key, entry]) => [
                key,
                expandLaunchString(entry, root, activeFile)
              ])
            ),
            runtime: runtimeValue ? expandLaunchString(runtimeValue, root, activeFile) : null,
            runtimeArgs: readStringArray(raw.runtimeArgs).map((argument) =>
              expandLaunchString(argument, root, activeFile)
            ),
            stopOnEntry: raw.stopOnEntry === true,
            pauseOnExceptions: raw.pauseOnExceptions === true,
            adapterCommand: null,
            adapterArgs: [],
            adapterEnv: {},
            configuration: {},
            source: 'launch.json'
          })
          continue
        }

        if (typeof raw.adapterCommand === 'string' && raw.adapterCommand.length > 0) {
          const expandedDapProgram =
            typeof raw.program === 'string' && raw.program.length > 0
              ? expandLaunchString(raw.program, root, activeFile)
              : null
          const dapProgram =
            expandedDapProgram && !expandedDapProgram.includes('${')
              ? path.resolve(root, expandedDapProgram)
              : null
          const dapCwd =
            typeof raw.cwd === 'string' && raw.cwd.length > 0
              ? path.resolve(root, expandLaunchString(raw.cwd, root, activeFile))
              : root
          configurations.push({
            id: `launch:${index}`,
            name:
              typeof raw.name === 'string' && raw.name.length > 0
                ? raw.name.slice(0, 200)
                : `Configuration DAP ${index + 1}`,
            type: 'dap',
            request,
            program: dapProgram,
            args: readStringArray(raw.args).map((argument) =>
              expandLaunchString(argument, root, activeFile)
            ),
            cwd: dapCwd,
            env: Object.fromEntries(
              Object.entries(readStringRecord(raw.env)).map(([key, entry]) => [
                key,
                expandLaunchString(entry, root, activeFile)
              ])
            ),
            runtime: null,
            runtimeArgs: [],
            stopOnEntry: raw.stopOnEntry === true,
            pauseOnExceptions: raw.pauseOnExceptions === true,
            adapterCommand: expandLaunchString(raw.adapterCommand, root, activeFile),
            adapterArgs: readStringArray(raw.adapterArgs).map((argument) =>
              expandLaunchString(argument, root, activeFile)
            ),
            adapterEnv: Object.fromEntries(
              Object.entries(readStringRecord(raw.adapterEnv)).map(([key, entry]) => [
                key,
                expandLaunchString(entry, root, activeFile)
              ])
            ),
            configuration: (expandLaunchValue(asRecord(raw) ?? {}, root, activeFile) as Record<
              string,
              unknown
            >),
            source: 'launch.json'
          })
          continue
        }

        ignored += 1
      }
      if (ignored > 0) {
        error = `${ignored} configuration(s) ignorée(s) car leur adaptateur ou leur programme n’est pas pris en charge.`
      }
    } catch (caught) {
      error =
        caught instanceof Error
          ? `Configuration de débogage invalide : ${caught.message}`
          : 'Configuration de débogage invalide.'
    }
  }

  if (configurations.length === 0) {
    const auto = await detectMainProgramConfiguration(root)
    if (auto) {
      configurations.push(auto)
    }
  }

  return {
    configurations,
    source: configurations.some((configuration) => configuration.source === 'launch.json')
      ? 'launch.json'
      : configurations.length > 0
        ? 'auto'
        : launchFilePresent
          ? 'launch.json'
          : 'none',
    error
  }
}

/** Implémente l’opération « detect Main Program Configuration ». */
export async function detectMainProgramConfiguration(
  root: string
): Promise<DebugConfiguration | null> {
  const packagePath = path.join(root, 'package.json')
  try {
    const stats = await fs.stat(packagePath)
    if (!stats.isFile() || stats.size > MAX_CONFIG_BYTES) {
      return null
    }
    const parsed = asRecord(parseJsonc<unknown>(await fs.readFile(packagePath, 'utf8')))
    const mainPath = typeof parsed?.main === 'string' ? parsed.main : null
    if (!mainPath) {
      return null
    }
    const program = path.resolve(root, expandLaunchString(mainPath, root))
    if (!pathIsInside(root, program)) {
      return null
    }
    const programStats = await fs.stat(program)
    if (!programStats.isFile()) {
      return null
    }
    return {
      id: 'auto:main',
      name: `Programme principal — ${path.basename(program)}`,
      type: 'node',
      request: 'launch',
      program,
      args: [],
      cwd: root,
      env: {},
      runtime: null,
      runtimeArgs: [],
      stopOnEntry: false,
      pauseOnExceptions: false,
      adapterCommand: null,
      adapterArgs: [],
      adapterEnv: {},
      configuration: {},
      source: 'auto'
    }
  } catch {
    return null
  }
}

/** Valide Configuration. */
export async function validateConfiguration(
  root: string,
  configuration: DebugConfiguration
): Promise<DebugConfiguration> {
  const cwd = configuration.cwd ? path.resolve(configuration.cwd) : root
  if (!pathIsInside(root, cwd)) {
    throw new Error('Le dossier de travail du débogueur est hors de l’espace ouvert.')
  }
  try {
    if (!(await fs.stat(cwd)).isDirectory()) {
      throw new Error('Le dossier de travail du débogueur est introuvable.')
    }
  } catch {
    throw new Error('Le dossier de travail du débogueur est introuvable.')
  }

  let runtime: string | null = null
  if (configuration.runtime) {
    const rawRuntime = configuration.runtime
    if (
      path.isAbsolute(rawRuntime) ||
      rawRuntime.includes('/') ||
      rawRuntime.includes('\\')
    ) {
      runtime = path.resolve(cwd, rawRuntime)
      const executable = await findExecutable(runtime)
      if (!executable) {
        throw new Error(`L’exécutable Node.js est introuvable : ${rawRuntime}`)
      }
      runtime = executable
    } else {
      runtime = await findExecutable(rawRuntime)
      if (!runtime) {
        throw new Error(`L’exécutable Node.js est introuvable : ${rawRuntime}`)
      }
    }
  } else {
    runtime = await findExecutable('node')
  }

  let program: string | null = null
  if (configuration.program) {
    program = path.resolve(configuration.program)
    if (!pathIsInside(root, program)) {
      throw new Error('Le programme à déboguer est hors de l’espace ouvert.')
    }
    const stats = await fs.stat(program)
    if (!stats.isFile()) {
      throw new Error('Le programme à déboguer est introuvable.')
    }
  } else if (configuration.type === 'node') {
    throw new Error('Aucun programme n’est défini pour cette configuration Node.js.')
  }

  if (configuration.type === 'dap' && !configuration.adapterCommand) {
    throw new Error('Aucune commande d’adaptateur DAP n’est configurée.')
  }

  return {
    ...configuration,
    cwd,
    runtime,
    program
  }
}
export { readStringRecord }
