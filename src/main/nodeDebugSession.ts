import { spawn, type ChildProcess } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { childEnvironment } from './processUtils'
import type { DebugConfiguration, DebugEvaluateResult, DebugScope, DebugStackFrame, DebugVariable, DebugVerifiedBreakpoint } from '../preload'
import type {
  CdpCallFrame,
  CdpPausedPayload,
  CdpPropertyDescriptor,
  CdpRemoteObject,
  NormalizedBreakpoint,
  NormalizedBreakpointFile,
  DebugSessionCallbacks,
  DebugSession
} from './debugTypes'
import { CdpClient } from './cdpClient'
import {
  MAX_BREAKPOINTS_PER_FILE,
  MAX_STACK_FRAMES,
  MAX_VARIABLES,
  asRecord,
  frameLocation,
  formatRemoteObject,
  truncate
} from './debugUtils'
export class NodeInspectorSession implements DebugSession {
  readonly name: string
  private readonly root: string
  private readonly config: DebugConfiguration
  private readonly callbacks: DebugSessionCallbacks
  private readonly child: ChildProcess
  private readonly breakpointIds = new Map<string, string[]>()
  private readonly scriptUrls = new Map<string, string>()
  private cdp: CdpClient | null = null
  private callFrames: CdpCallFrame[] = []
  private variablesHandles = new Map<number, string>()
  private nextVariablesHandle = 1
  private stopped = false
  private ended = false
  private initialPauseHandled = false
  private stderrBuffer = ''
  private stdoutTail = ''
  private disconnectRequested = false
  private debuggerUrlPromise: Promise<string>
  private resolveDebuggerUrl: ((url: string) => void) | null = null
  private rejectDebuggerUrl: ((error: Error) => void) | null = null

  /** Initialise une instance et ses dépendances. */
  private constructor(
    root: string,
    config: DebugConfiguration,
    callbacks: DebugSessionCallbacks
  ) {
    this.root = root
    this.config = config
    this.callbacks = callbacks
    this.name = config.name

    const program = config.program
    if (!program) {
      throw new Error('Aucun programme n’est défini pour cette configuration Node.js.')
    }

    const cwd = config.cwd ?? root
    const runtime = config.runtime ?? process.execPath
    const runtimeArgs = config.runtimeArgs.filter((arg) => !arg.startsWith('--inspect'))
    const useElectronRuntime = runtime === process.execPath
    const environment: NodeJS.ProcessEnv = {
      ...childEnvironment(),
      ...config.env
    }
    if (useElectronRuntime) {
      environment.ELECTRON_RUN_AS_NODE = '1'
    }

    this.debuggerUrlPromise = new Promise<string>((resolve, reject) => {
      this.resolveDebuggerUrl = resolve
      this.rejectDebuggerUrl = reject
    })

    this.child = spawn(
      runtime,
      [
        ...runtimeArgs,
        '--inspect-brk=127.0.0.1:0',
        '--enable-source-maps',
        program,
        ...config.args
      ],
      {
        cwd,
        env: environment,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32'
      }
    )
    this.child.stdout?.setEncoding('utf8')
    this.child.stderr?.setEncoding('utf8')
    this.child.stdout?.on('data', (text: string) => {
      const combined = this.stdoutTail + text
      this.stdoutTail = combined.slice(-160)
      if (
        combined.includes('Waiting for the debugger to disconnect') &&
        !this.disconnectRequested
      ) {
        this.disconnectRequested = true
        this.detachAfterCompletion()
      }
      callbacks.onConsole('stdout', text)
    })
    this.child.stderr?.on('data', (text: string) => {
      this.handleStderr(text)
    })
    this.child.on('error', (error) => {
      this.rejectDebuggerUrl?.(
        new Error(`Impossible de lancer le programme Node.js : ${error.message}`)
      )
      callbacks.onConsole('stderr', `${error.message}\n`)
      this.emitTerminated(null)
    })
    this.child.on('close', (exitCode) => {
      if (!this.ended) {
        this.ended = true
        this.rejectDebuggerUrl?.(new Error('Le programme Node.js s’est arrêté avant le débogage.'))
        if (!this.stopped) {
          this.callbacks.onConsole(
            'system',
            exitCode === 0
              ? '\nLe programme est terminé.\n'
              : `\nLe programme s’est arrêté avec le code ${exitCode ?? 'inconnu'}.\n`
          )
          this.callbacks.onTerminated(exitCode)
        }
      }
      this.cdp?.close()
    })
  }

  /** Crée create. */
  static async create(
    root: string,
    config: DebugConfiguration,
    callbacks: DebugSessionCallbacks
  ): Promise<NodeInspectorSession> {
    const session = new NodeInspectorSession(root, config, callbacks)
    await session.connectToDebugger()
    return session
  }

  /** Traite handle Stderr. */
  private handleStderr(text: string): void {
    this.stderrBuffer += text
    const lines = this.stderrBuffer.split(/\r?\n/)
    this.stderrBuffer = lines.pop() ?? ''
    for (const line of lines) {
      const match = /(ws:\/\/[^\s]+)/.exec(line)
      if (match?.[1] && !this.cdp) {
        this.resolveDebuggerUrl?.(match[1])
        this.resolveDebuggerUrl = null
        this.rejectDebuggerUrl = null
        continue
      }
      if (
        line.includes('Waiting for the debugger to disconnect') &&
        !this.disconnectRequested
      ) {
        this.disconnectRequested = true
        this.detachAfterCompletion()
      }
      if (line.trim()) {
        this.callbacks.onConsole('stderr', `${line}\n`)
      }
    }
  }

  /** Implémente l’opération « detach After Completion ». */
  private detachAfterCompletion(): void {
    if (this.stopped || this.ended) {
      return
    }
    const cdp = this.cdp
    this.cdp = null
    cdp?.close()
  }

  /** Établit la connexion pour connect To Debugger. */
  private async connectToDebugger(): Promise<void> {
    let debuggerUrl: string
    try {
      debuggerUrl = await Promise.race([
        this.debuggerUrlPromise,
        new Promise<string>((_resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Le port du débogueur Node.js n’a pas été détecté.')),
            15_000
          )
          timer.unref()
        })
      ])
    } catch (error) {
      this.forceStop()
      throw error
    }

    const cdp = await CdpClient.connect(debuggerUrl)
    this.cdp = cdp
    cdp.onEvent = (method, params) => {
      this.handleEvent(method, params)
    }
    cdp.onClose = () => {
      if (!this.stopped && !this.ended) {
        this.ended = true
        this.callbacks.onTerminated(null)
      }
    }
    cdp.onProtocolError = (error) => {
      this.callbacks.onConsole('system', `${error.message}\n`)
    }
  }

  /** Démarre start. */
  async start(breakpoints: NormalizedBreakpointFile[]): Promise<DebugVerifiedBreakpoint[]> {
    const cdp = this.cdp
    if (!cdp) {
      throw new Error('La connexion au débogueur Node.js a échoué.')
    }

    try {
      await Promise.all([
        cdp.request('Runtime.enable'),
        cdp.request('Debugger.enable')
      ])
      await cdp.request('Debugger.setPauseOnExceptions', {
        state: this.config.pauseOnExceptions ? 'uncaught' : 'none'
      })
      const verified = await this.applyAllBreakpoints(breakpoints)
      await cdp.request('Runtime.runIfWaitingForDebugger')
      return verified
    } catch (error) {
      this.forceStop()
      throw error
    }
  }

  /** Implémente l’opération « apply All Breakpoints ». */
  private async applyAllBreakpoints(
    files: NormalizedBreakpointFile[]
  ): Promise<DebugVerifiedBreakpoint[]> {
    const results: DebugVerifiedBreakpoint[] = []
    for (const file of files) {
      results.push(...(await this.applyBreakpointsForFile(file.path, file.breakpoints)))
    }
    return results
  }

  /** Implémente l’opération « apply Breakpoints For File ». */
  private async applyBreakpointsForFile(
    filePath: string,
    breakpoints: NormalizedBreakpoint[]
  ): Promise<DebugVerifiedBreakpoint[]> {
    const cdp = this.cdp
    if (!cdp) {
      return breakpoints.map((breakpoint) => ({
        path: filePath,
        line: breakpoint.line,
        column: breakpoint.column,
        verified: false
      }))
    }

    const previousIds = this.breakpointIds.get(filePath) ?? []
    for (const id of previousIds) {
      try {
        await cdp.request('Debugger.removeBreakpoint', { breakpointId: id })
      } catch {
        // A stale breakpoint can be ignored.
      }
    }

    const ids: string[] = []
    const results: DebugVerifiedBreakpoint[] = []
    for (const breakpoint of breakpoints.slice(0, MAX_BREAKPOINTS_PER_FILE)) {
      try {
        const response = await cdp.request<{ breakpointId?: string }>(
          'Debugger.setBreakpointByUrl',
          {
            lineNumber: breakpoint.line - 1,
            columnNumber: Math.max(0, breakpoint.column - 1),
            url: pathToFileURL(filePath).href
          }
        )
        if (response.breakpointId) {
          ids.push(response.breakpointId)
        }
        results.push({
          path: filePath,
          line: breakpoint.line,
          column: breakpoint.column,
          verified: true
        })
      } catch {
        results.push({
          path: filePath,
          line: breakpoint.line,
          column: breakpoint.column,
          verified: false
        })
      }
    }

    if (ids.length > 0) {
      this.breakpointIds.set(filePath, ids)
    } else {
      this.breakpointIds.delete(filePath)
    }
    return results
  }

  /** Définit Breakpoints. */
  async setBreakpoints(
    filePath: string,
    breakpoints: NormalizedBreakpoint[]
  ): Promise<DebugVerifiedBreakpoint[]> {
    const results = await this.applyBreakpointsForFile(filePath, breakpoints)
    this.callbacks.onBreakpoints(results)
    return results
  }

  /** Implémente l’opération « continue ». */
  async continue(): Promise<void> {
    await this.cdp?.request('Debugger.resume')
  }

  /** Interrompt pause. */
  async pause(): Promise<void> {
    await this.cdp?.request('Debugger.pause')
  }

  /** Implémente l’opération « next ». */
  async next(): Promise<void> {
    await this.cdp?.request('Debugger.stepOver')
  }

  /** Effectue l’action de débogage step In. */
  async stepIn(): Promise<void> {
    await this.cdp?.request('Debugger.stepInto')
  }

  /** Effectue l’action de débogage step Out. */
  async stepOut(): Promise<void> {
    await this.cdp?.request('Debugger.stepOut')
  }

  /** Obtient la pile d’exécution pour stack Trace. */
  async stackTrace(): Promise<DebugStackFrame[]> {
    return this.callFrames.slice(0, MAX_STACK_FRAMES).map((frame, index) => {
      const location = frameLocation(
        frame,
        this.root,
        this.scriptUrls.get(frame.location.scriptId)
      )
      return {
        id: index,
        name: frame.functionName || '(fonction anonyme)',
        path: location.path,
        relativePath: location.relativePath,
        line: location.line,
        column: location.column
      }
    })
  }

  /** Obtient les portées pour scopes. */
  async scopes(frameId: number): Promise<DebugScope[]> {
    const frame = this.callFrames[frameId]
    if (!frame) {
      return []
    }

    const names: Record<string, string> = {
      local: 'Variables locales',
      closure: 'Closure',
      global: 'Global',
      block: 'Bloc',
      script: 'Script',
      eval: 'Évaluation',
      catch: 'Catch',
      with: 'Avec',
      module: 'Module'
    }

    const scopes: DebugScope[] = []
    for (const scope of frame.scopeChain) {
      if (!scope.object?.objectId) {
        continue
      }
      scopes.push({
        name: names[scope.type] ?? scope.type,
        variablesReference: this.allocateHandle(scope.object.objectId),
        expensive: scope.type === 'global'
      })
    }
    return scopes
  }

  /** Obtient les variables pour variables. */
  async variables(reference: number): Promise<DebugVariable[]> {
    const cdp = this.cdp
    const objectId = this.variablesHandles.get(reference)
    if (!cdp || !objectId) {
      return []
    }

    const result = await cdp.request<{ result?: CdpPropertyDescriptor[] }>(
      'Runtime.getProperties',
      {
        objectId,
        ownProperties: true,
        accessorPropertiesOnly: false,
        generatePreview: true,
        nonIndexedPropertiesOnly: false
      }
    )
    const properties = Array.isArray(result.result) ? result.result : []
    const variables: DebugVariable[] = []
    for (const property of properties.slice(0, MAX_VARIABLES)) {
      if (!property.name || property.symbol) {
        continue
      }
      const value = property.value ?? property.get
      if (!value) {
        continue
      }
      variables.push({
        name: truncate(property.name, 1_000),
        value: formatRemoteObject(value),
        type: value.subtype ? `${value.type ?? 'object'} (${value.subtype})` : (value.type ?? null),
        variablesReference: value.objectId ? this.allocateHandle(value.objectId) : 0
      })
    }
    if (properties.length > MAX_VARIABLES) {
      variables.push({
        name: '…',
        value: `${properties.length - MAX_VARIABLES} propriétés supplémentaires`,
        type: null,
        variablesReference: 0
      })
    }
    return variables
  }

  /** Évalue evaluate. */
  async evaluate(expression: string, frameId: number | null): Promise<DebugEvaluateResult> {
    const cdp = this.cdp
    if (!cdp) {
      throw new Error('Aucune session de débogage active.')
    }
    const trimmed = expression.trim()
    if (!trimmed) {
      return { value: '', type: null, variablesReference: 0 }
    }
    if (trimmed.length > 32_000) {
      throw new Error('Expression trop longue.')
    }

    const frame = frameId === null ? null : this.callFrames[frameId]
    const result = frame
      ? await cdp.request<{ result?: CdpRemoteObject; exceptionDetails?: unknown }>(
          'Debugger.evaluateOnCallFrame',
          {
            callFrameId: frame.callFrameId,
            expression: trimmed,
            returnByValue: false,
            generatePreview: true,
            silent: false
          }
        )
      : await cdp.request<{ result?: CdpRemoteObject; exceptionDetails?: unknown }>(
          'Runtime.evaluate',
          {
            expression: trimmed,
            returnByValue: false,
            generatePreview: true,
            awaitPromise: true,
            silent: false
          }
        )

    const remote = result.result
    if (result.exceptionDetails && remote?.description) {
      throw new Error(remote.description.slice(0, 8_000))
    }
    return {
      value: formatRemoteObject(remote),
      type: remote?.subtype ? `${remote.type ?? 'object'} (${remote.subtype})` : (remote?.type ?? null),
      variablesReference: remote?.objectId ? this.allocateHandle(remote.objectId) : 0
    }
  }

  /** Implémente l’opération « allocate Handle ». */
  private allocateHandle(objectId: string): number {
    const reference = this.nextVariablesHandle
    this.nextVariablesHandle += 1
    this.variablesHandles.set(reference, objectId)
    return reference
  }

  /** Traite handle Event. */
  private handleEvent(method: string, params: unknown): void {
    if (method === 'Debugger.scriptParsed') {
      const payload = asRecord(params)
      if (
        typeof payload?.scriptId === 'string' &&
        typeof payload.url === 'string' &&
        payload.url.length > 0 &&
        this.scriptUrls.size < 20_000
      ) {
        this.scriptUrls.set(payload.scriptId, payload.url)
      }
      return
    }

    if (method === 'Debugger.paused') {
      const payload = asRecord(params) as CdpPausedPayload | null
      this.callFrames = Array.isArray(payload?.callFrames) ? payload.callFrames : []
      this.variablesHandles.clear()
      const hitBreakpoints = Array.isArray(payload?.hitBreakpoints)
        ? payload.hitBreakpoints
        : []
      const reason = typeof payload?.reason === 'string' ? payload.reason : 'pause'

      if (
        !this.initialPauseHandled &&
        !this.config.stopOnEntry &&
        hitBreakpoints.length === 0 &&
        reason !== 'exception' &&
        reason !== 'promiseRejection'
      ) {
        this.initialPauseHandled = true
        void this.cdp?.request('Debugger.resume').catch(() => {
          // The program may have exited during the automatic resume.
        })
        return
      }

      this.initialPauseHandled = true
      const rawDescription = payload?.data?.description
      const rawValue = payload?.data?.value
      const description =
        typeof rawDescription === 'string'
          ? rawDescription.slice(0, 4_000)
          : typeof rawValue === 'string'
            ? rawValue.slice(0, 4_000)
            : null
      this.callbacks.onStopped(reason, description, 1)
      return
    }

    if (method === 'Debugger.resumed') {
      this.callbacks.onContinued()
      return
    }

    if (method === 'Runtime.exceptionThrown') {
      const payload = asRecord(params)
      const details = asRecord(payload?.exceptionDetails)
      const exception = asRecord(details?.exception)
      const text =
        typeof exception?.description === 'string'
          ? exception.description
          : typeof details?.text === 'string'
            ? details.text
            : 'Exception JavaScript.'
      this.callbacks.onConsole('stderr', `${text.slice(0, 8_000)}\n`)
    }
  }

  /** Arrête stop. */
  async stop(): Promise<void> {
    if (this.stopped) {
      return
    }
    this.stopped = true
    this.ended = true
    this.cdp?.close()
    this.cdp = null
    this.callFrames = []
    this.variablesHandles.clear()
    this.scriptUrls.clear()
    this.killChild()
  }

  /** Implémente l’opération « force Stop ». */
  private forceStop(): void {
    this.stopped = true
    this.ended = true
    this.cdp?.close()
    this.cdp = null
    this.scriptUrls.clear()
    this.killChild()
  }

  /** Implémente l’opération « kill Child ». */
  private killChild(): void {
    const pid = this.child.pid
    if (!pid) {
      return
    }
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        })
      } catch {
        // The process may already be gone.
      }
      return
    }

    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      try {
        this.child.kill('SIGTERM')
      } catch {
        // The process may already be gone.
      }
    }
    const timer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        try {
          this.child.kill('SIGKILL')
        } catch {
          // The process may already be gone.
        }
      }
    }, 2_000)
    timer.unref()
  }

  /** Implémente l’opération « emit Terminated ». */
  private emitTerminated(exitCode: number | null): void {
    if (this.ended && this.stopped) {
      return
    }
    if (this.ended) {
      return
    }
    this.ended = true
    this.callbacks.onTerminated(exitCode)
  }
}
