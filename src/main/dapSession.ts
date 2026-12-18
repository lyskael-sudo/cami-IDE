import path from 'node:path'
import { findExecutable } from './processUtils'
import type { DebugConfiguration, DebugEvaluateResult, DebugScope, DebugStackFrame, DebugVariable, DebugVerifiedBreakpoint } from '../preload'
import type { NormalizedBreakpoint, NormalizedBreakpointFile, DebugSessionCallbacks, DebugSession, DapStackFrame, DapBreakpoint } from './debugTypes'
import { DapClient } from './dapClient'
import {
  MAX_STACK_FRAMES,
  MAX_VARIABLES,
  MAX_CONSOLE_TEXT,
  START_TIMEOUT_MS,
  asRecord,
  pathIsInside,
  relativePathOf
} from './debugUtils'
export class DapSession implements DebugSession {
  readonly name: string
  private readonly root: string
  private readonly config: DebugConfiguration
  private readonly callbacks: DebugSessionCallbacks
  private readonly adapterCommand: string
  private client: DapClient | null = null
  private initializedResolve: (() => void) | null = null
  private initializedPromise: Promise<void>
  private launchPromise: Promise<unknown> | null = null
  private breakpointState = new Map<string, DebugVerifiedBreakpoint[]>()
  private currentThreadId: number | null = null
  private lastExitCode: number | null = null
  private stopped = false

  /** Initialise une instance et ses dépendances. */
  private constructor(
    root: string,
    config: DebugConfiguration,
    adapterCommand: string,
    callbacks: DebugSessionCallbacks
  ) {
    this.root = root
    this.config = config
    this.adapterCommand = adapterCommand
    this.callbacks = callbacks
    this.name = config.name
    this.initializedPromise = new Promise<void>((resolve) => {
      this.initializedResolve = resolve
    })
  }

  /** Crée create. */
  static async create(
    root: string,
    config: DebugConfiguration,
    callbacks: DebugSessionCallbacks
  ): Promise<DapSession> {
    if (!config.adapterCommand) {
      throw new Error('Aucune commande d’adaptateur DAP n’est configurée.')
    }

    const rawCommand = config.adapterCommand
    const cwd = config.cwd ?? root
    const adapterCommand =
      path.isAbsolute(rawCommand) || rawCommand.includes('/') || rawCommand.includes('\\')
        ? path.resolve(cwd, rawCommand)
        : await findExecutable(rawCommand)
    if (!adapterCommand) {
      throw new Error(`Adaptateur DAP introuvable : ${rawCommand}`)
    }

    const session = new DapSession(root, config, adapterCommand, callbacks)
    await session.initialize()
    return session
  }

  /** Implémente l’opération « initialize ». */
  private async initialize(): Promise<void> {
    const client = new DapClient(
      this.adapterCommand,
      this.config.adapterArgs,
      this.config.cwd ?? this.root,
      this.config.adapterEnv
    )
    this.client = client

    client.onConsole = (category, text) => {
      this.callbacks.onConsole(category, text)
    }
    client.onExit = (exitCode) => {
      if (!this.stopped) {
        this.stopped = true
        this.callbacks.onTerminated(exitCode ?? this.lastExitCode)
      }
    }
    client.onEvent = (event, body) => {
      this.handleEvent(event, body)
    }

    try {
      await client.request(
        'initialize',
        {
          clientID: 'cami',
          clientName: 'Cami',
          adapterID: this.config.type,
          locale: 'fr',
          linesStartAt1: true,
          columnsStartAt1: true,
          pathFormat: 'path',
          supportsVariableType: true,
          supportsVariablePaging: false,
          supportsRunInTerminalRequest: false,
          supportsStartDebuggingRequest: false
        },
        START_TIMEOUT_MS
      )

      const requestType = this.config.request
      const launchArguments: Record<string, unknown> = {
        ...this.config.configuration,
        name: this.config.name,
        type: this.config.type,
        request: requestType,
        cwd: this.config.cwd ?? this.root,
        args: this.config.args,
        env: this.config.env,
        stopOnEntry: this.config.stopOnEntry
      }
      if (this.config.program) {
        launchArguments.program = this.config.program
      }

      const launchPromise = client.request(
        requestType,
        launchArguments,
        START_TIMEOUT_MS
      )
      launchPromise.catch(() => undefined)
      this.launchPromise = launchPromise

      await Promise.race([
        this.initializedPromise,
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 15_000)
          timer.unref()
        })
      ])
    } catch (error) {
      client.stop()
      throw error
    }
  }

  /** Démarre start. */
  async start(breakpoints: NormalizedBreakpointFile[]): Promise<DebugVerifiedBreakpoint[]> {
    const all: DebugVerifiedBreakpoint[] = []
    for (const file of breakpoints) {
      all.push(...(await this.setBreakpoints(file.path, file.breakpoints)))
    }

    const client = this.client
    if (!client) {
      throw new Error('L’adaptateur DAP n’est pas disponible.')
    }
    await client.request('configurationDone', {}, 15_000).catch(() => undefined)
    if (this.launchPromise) {
      await this.launchPromise
      this.launchPromise = null
    }
    return all
  }

  /** Définit Breakpoints. */
  async setBreakpoints(
    filePath: string,
    breakpoints: NormalizedBreakpoint[]
  ): Promise<DebugVerifiedBreakpoint[]> {
    const client = this.client
    if (!client) {
      return []
    }

    const response = await client.request<{ breakpoints?: DapBreakpoint[] }>('setBreakpoints', {
      source: {
        name: path.basename(filePath),
        path: filePath
      },
      breakpoints: breakpoints.map((breakpoint) => ({
        line: breakpoint.line,
        column: breakpoint.column
      })),
      sourceModified: false
    })

    const adapterBreakpoints = Array.isArray(response.breakpoints) ? response.breakpoints : []
    const results = breakpoints.map((breakpoint, index) => {
      const adapterBreakpoint = adapterBreakpoints[index]
      return {
        path: filePath,
        line: breakpoint.line,
        column: breakpoint.column,
        verified: adapterBreakpoint?.verified !== false
      }
    })
    this.breakpointState.set(filePath, results)
    this.callbacks.onBreakpoints(results)
    return results
  }

  /** Implémente l’opération « continue ». */
  async continue(): Promise<void> {
    const client = this.client
    if (!client) {
      return
    }
    await client.request('continue', {
      threadId: this.currentThreadId ?? 1,
      singleThread: false
    })
  }

  /** Interrompt pause. */
  async pause(): Promise<void> {
    const client = this.client
    if (!client) {
      return
    }
    await client.request('pause', { threadId: this.currentThreadId ?? 1 })
  }

  /** Implémente l’opération « next ». */
  async next(): Promise<void> {
    const client = this.client
    if (!client) {
      return
    }
    await client.request('next', {
      threadId: this.currentThreadId ?? 1,
      singleThread: false
    })
  }

  /** Effectue l’action de débogage step In. */
  async stepIn(): Promise<void> {
    const client = this.client
    if (!client) {
      return
    }
    await client.request('stepIn', {
      threadId: this.currentThreadId ?? 1,
      singleThread: false
    })
  }

  /** Effectue l’action de débogage step Out. */
  async stepOut(): Promise<void> {
    const client = this.client
    if (!client) {
      return
    }
    await client.request('stepOut', {
      threadId: this.currentThreadId ?? 1,
      singleThread: false
    })
  }

  /** Obtient la pile d’exécution pour stack Trace. */
  async stackTrace(): Promise<DebugStackFrame[]> {
    const client = this.client
    if (!client) {
      return []
    }
    const response = await client.request<{ stackFrames?: DapStackFrame[] }>('stackTrace', {
      threadId: this.currentThreadId ?? 1,
      startFrame: 0,
      levels: MAX_STACK_FRAMES
    })
    const frames = Array.isArray(response.stackFrames) ? response.stackFrames : []
    return frames.slice(0, MAX_STACK_FRAMES).map((frame, index) => {
      const sourcePath = frame.source?.path
        ? path.resolve(frame.source.path)
        : null
      const safePath =
        sourcePath && pathIsInside(this.root, sourcePath) ? sourcePath : null
      return {
        id: typeof frame.id === 'number' ? frame.id : index,
        name: frame.name?.slice(0, 512) || `Frame ${index + 1}`,
        path: safePath,
        relativePath: relativePathOf(this.root, safePath),
        line: typeof frame.line === 'number' && frame.line > 0 ? frame.line : 1,
        column: typeof frame.column === 'number' && frame.column > 0 ? frame.column : 1
      }
    })
  }

  /** Obtient les portées pour scopes. */
  async scopes(frameId: number): Promise<DebugScope[]> {
    const client = this.client
    if (!client) {
      return []
    }
    const response = await client.request<{
      scopes?: Array<{ name?: string; variablesReference?: number; expensive?: boolean }>
    }>('scopes', { frameId })
    const scopes = Array.isArray(response.scopes) ? response.scopes : []
    return scopes
      .filter(
        (scope): scope is { name: string; variablesReference: number; expensive?: boolean } =>
          typeof scope.name === 'string' &&
          typeof scope.variablesReference === 'number' &&
          scope.variablesReference > 0
      )
      .slice(0, 100)
      .map((scope) => ({
        name: scope.name.slice(0, 512),
        variablesReference: scope.variablesReference,
        expensive: scope.expensive === true
      }))
  }

  /** Obtient les variables pour variables. */
  async variables(reference: number): Promise<DebugVariable[]> {
    const client = this.client
    if (!client) {
      return []
    }
    const response = await client.request<{
      variables?: Array<{
        name?: string
        value?: string
        type?: string
        variablesReference?: number
      }>
    }>('variables', {
      variablesReference: reference,
      start: 0,
      count: MAX_VARIABLES
    })
    const variables = Array.isArray(response.variables) ? response.variables : []
    return variables.slice(0, MAX_VARIABLES).map((variable) => ({
      name: variable.name?.slice(0, 1_000) ?? '?',
      value: variable.value?.slice(0, 8_000) ?? '',
      type: typeof variable.type === 'string' ? variable.type.slice(0, 512) : null,
      variablesReference:
        typeof variable.variablesReference === 'number' ? variable.variablesReference : 0
    }))
  }

  /** Évalue evaluate. */
  async evaluate(expression: string, frameId: number | null): Promise<DebugEvaluateResult> {
    const client = this.client
    if (!client) {
      throw new Error('Aucune session DAP active.')
    }
    const trimmed = expression.trim()
    if (!trimmed) {
      return { value: '', type: null, variablesReference: 0 }
    }
    const args: Record<string, unknown> = {
      expression: trimmed,
      context: frameId === null ? 'repl' : 'watch'
    }
    if (frameId !== null) {
      args.frameId = frameId
    }
    const response = await client.request<{
      result?: string
      type?: string
      variablesReference?: number
    }>('evaluate', args)
    return {
      value: response.result?.slice(0, 8_000) ?? '',
      type: typeof response.type === 'string' ? response.type.slice(0, 512) : null,
      variablesReference:
        typeof response.variablesReference === 'number' ? response.variablesReference : 0
    }
  }

  /** Traite handle Event. */
  private handleEvent(event: string, body: unknown): void {
    if (event === 'initialized') {
      this.initializedResolve?.()
      this.initializedResolve = null
      return
    }

    if (event === 'stopped') {
      const record = asRecord(body)
      const threadId = typeof record?.threadId === 'number' ? record.threadId : null
      this.currentThreadId = threadId
      this.callbacks.onStopped(
        typeof record?.reason === 'string' ? record.reason : 'pause',
        typeof record?.description === 'string'
          ? record.description
          : typeof record?.text === 'string'
            ? record.text
            : null,
        threadId
      )
      return
    }

    if (event === 'continued') {
      this.callbacks.onContinued()
      return
    }

    if (event === 'output') {
      const record = asRecord(body)
      const category =
        record?.category === 'stderr'
          ? 'stderr'
          : record?.category === 'console'
            ? 'console'
            : 'stdout'
      if (typeof record?.output === 'string' && record.output.length > 0) {
        this.callbacks.onConsole(category, record.output.slice(0, MAX_CONSOLE_TEXT))
      }
      return
    }

    if (event === 'exited') {
      const record = asRecord(body)
      this.lastExitCode = typeof record?.exitCode === 'number' ? record.exitCode : null
      return
    }

    if (event === 'terminated') {
      if (!this.stopped) {
        this.stopped = true
        this.callbacks.onTerminated(this.lastExitCode)
      }
      this.client?.stop()
      return
    }

    if (event === 'breakpoint') {
      const record = asRecord(body)
      const breakpoint = asRecord(record?.breakpoint)
      const sourcePath =
        typeof breakpoint?.source === 'object'
          ? asRecord(breakpoint.source)?.path
          : typeof record?.source === 'object'
            ? asRecord(record.source)?.path
            : null
      if (typeof sourcePath === 'string') {
        const note: DebugVerifiedBreakpoint = {
          path: path.resolve(sourcePath),
          line: typeof breakpoint?.line === 'number' ? breakpoint.line : 1,
          column: typeof breakpoint?.column === 'number' ? breakpoint.column : 1,
          verified: breakpoint?.verified !== false
        }
        if (pathIsInside(this.root, note.path)) {
          this.callbacks.onBreakpoints([note])
        }
      }
    }
  }

  /** Arrête stop. */
  async stop(): Promise<void> {
    if (this.stopped) {
      return
    }
    this.stopped = true
    const client = this.client
    if (client) {
      await client.request('disconnect', { terminateDebuggee: true }, 3_000).catch(() => undefined)
      client.stop()
    }
    this.client = null
  }
}
