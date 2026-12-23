import { fork, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow, WebContents } from 'electron'
import { formatGoleError, isCodeProvider, type GoleMode } from '../goleTypes'
import type { GoleChatEvent, GolePreferences } from '../preload'

interface PendingPrompt {
  id: string
  text: string
}

interface WorkerMessage {
  type: string
  [key: string]: unknown
}

interface CompanionBounds {
  x: number
  y: number
  width: number
  height: number
}

interface CompanionLayout {
  appBounds: CompanionBounds
  companionBounds: CompanionBounds
  restoreBounds: CompanionBounds
  restoreMaximized: boolean
}

const MAX_PROMPT_LENGTH = 8_000
const MAX_PENDING_PROMPTS = 10

export class GoleChatManager {
  private child: ChildProcess | null = null
  private owner: WebContents | null = null
  private workspacePath: string | null = null
  private bridgePath: string | null = null
  private webkitBinary: string | null = null
  private goleHome: string | null = null
  private browser: GolePreferences['browser'] | null = null
  private ai: GolePreferences['ai'] | null = null
  private mode: GoleMode | null = null
  private openaiConfigSignature: string | null = null
  private ownerWindow: BrowserWindow | null = null
  private restoreBounds: CompanionBounds | null = null
  private restoreMaximized = false
  private ready = false
  private workerReportedError = false
  private pendingPrompts: PendingPrompt[] = []
  private pendingToolApprovals = new Set<string>()
  private ownerDestroyedListener: (() => void) | null = null

  /** Envoie send. */
  send(
    window: BrowserWindow,
    workspacePath: string,
    bridgePath: string,
    webkitBinary: string | null,
    goleHome: string,
    preferences: GolePreferences,
    getLayout: () => CompanionLayout | null,
    text: unknown
  ): void {
    if (typeof text !== 'string' || text.trim().length === 0 || text.length > MAX_PROMPT_LENGTH) {
      throw new Error('Le message Gole doit contenir entre 1 et 8 000 caractères.')
    }

    const owner = window.webContents
    const effectiveMode: GoleMode =
      preferences.mode ?? (isCodeProvider(preferences.ai) ? 'code' : 'browser')
    const activeApi =
      effectiveMode === 'code'
        ? preferences.ai === 'openrouter'
          ? preferences.openrouter ?? null
          : preferences.ai === 'openai'
            ? preferences.openai ?? null
            : preferences.openaiCompatible ?? null
        : null
    const openaiConfigSignature = JSON.stringify({
      mode: effectiveMode,
      api: activeApi,
      codeAgent: effectiveMode === 'code' ? preferences.codeAgent ?? null : null
    })
    if (
      this.child &&
      (this.owner !== owner ||
        this.workspacePath !== workspacePath ||
        this.bridgePath !== bridgePath ||
        this.webkitBinary !== webkitBinary ||
        this.goleHome !== goleHome ||
        this.mode !== effectiveMode ||
        (effectiveMode === 'browser' && this.browser !== preferences.browser) ||
        this.ai !== preferences.ai ||
        this.openaiConfigSignature !== openaiConfigSignature)
    ) {
      this.dispose()
    }

    if (!this.child) {
      this.start(
        window,
        workspacePath,
        bridgePath,
        effectiveMode === 'browser' ? webkitBinary : null,
        goleHome,
        preferences,
        effectiveMode === 'browser' ? getLayout() : null
      )
    }

    if (this.pendingPrompts.length >= MAX_PENDING_PROMPTS) {
      throw new Error('La file d’attente Gole est pleine.')
    }

    const prompt = { id: randomUUID(), text: text.trim() }
    this.pendingPrompts.push(prompt)
    this.flushPrompts()
  }

  /** Arrête stop. */
  stop(owner: WebContents): void {
    if (this.owner !== owner || !this.child?.connected) {
      return
    }

    for (const approvalId of this.pendingToolApprovals) {
      this.resolveToolApproval(owner, approvalId, false)
    }
    this.child.send({ type: 'stop' })
  }

  /** Démarre une nouvelle conversation sans modifier les préférences de Gole. */
  newSession(owner: WebContents): void {
    if (this.owner && this.owner !== owner) {
      throw new Error('Cette session Gole appartient à une autre fenêtre.')
    }
    if (!this.child?.connected) {
      if (!owner.isDestroyed()) {
        owner.send('gole-chat:event', { type: 'session-reset' } satisfies GoleChatEvent)
      }
      return
    }
    this.child.send({ type: 'new-session' }, (error) => {
      if (error) {
        this.emit({ type: 'session-reset-error', message: error.message })
      }
    })
  }

  /** Transmet à Gole la décision de l’utilisateur pour une action en attente. */
  resolveToolApproval(owner: WebContents, approvalId: unknown, approved: unknown): boolean {
    if (
      this.owner !== owner ||
      typeof approvalId !== 'string' ||
      typeof approved !== 'boolean' ||
      !this.pendingToolApprovals.delete(approvalId) ||
      !this.child?.connected
    ) {
      return false
    }
    this.child.send({ type: 'tool-approval-response', approvalId, approved })
    return true
  }

  /** Libère les ressources de dispose. */
  dispose(): void {
    const child = this.child
    const ownerWindow = this.ownerWindow
    const restoreBounds = this.restoreBounds
    const restoreMaximized = this.restoreMaximized
    this.detachOwnerListener()
    this.child = null
    this.owner = null
    this.ownerWindow = null
    this.restoreBounds = null
    this.restoreMaximized = false
    this.workspacePath = null
    this.bridgePath = null
    this.webkitBinary = null
    this.goleHome = null
    this.browser = null
    this.ai = null
    this.mode = null
    this.openaiConfigSignature = null
    this.ready = false
    this.workerReportedError = false
    this.pendingPrompts = []
    this.pendingToolApprovals.clear()

    if (ownerWindow && !ownerWindow.isDestroyed() && restoreBounds) {
      ownerWindow.setBounds(restoreBounds)
      if (restoreMaximized) {
        ownerWindow.maximize()
      }
    }

    if (!child || child.killed || !child.connected) {
      return
    }

    child.send({ type: 'shutdown' }, (error) => {
      if (error) {
        console.warn('[Cami] Arrêt gracieux de Gole impossible :', error)
        child.kill()
      }
    })
    const timeout = setTimeout(() => {
      if (!child.killed) {
        child.kill()
      }
    }, 5_000)
    timeout.unref()
  }

  /** Démarre start. */
  private start(
    window: BrowserWindow,
    workspacePath: string,
    bridgePath: string,
    webkitBinary: string | null,
    goleHome: string,
    preferences: GolePreferences,
    layout: CompanionLayout | null
  ): void {
    const owner = window.webContents
    if (layout) {
      if (window.isMaximized()) {
        window.unmaximize()
      }
      window.setBounds(layout.appBounds)
    }

    const nodeExecutable = process.env.NODE?.trim()
    const effectiveMode: GoleMode =
      preferences.mode ?? (isCodeProvider(preferences.ai) ? 'code' : 'browser')
    const resolvedProvider =
      effectiveMode === 'code'
        ? preferences.ai === 'openrouter'
          ? 'openrouter'
          : 'openai-compatible'
        : preferences.ai === 'gemini'
          ? 'gemini'
          : 'deepseek'
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      CAMI_GOLE_HOME: goleHome,
      CAMI_GOLE_MODE: effectiveMode,
      CAMI_GOLE_BROWSER: effectiveMode === 'browser' ? preferences.browser : 'none',
      CAMI_GOLE_AI: resolvedProvider
    }
    // Séparation stricte : aucune clé API transmise en mode Navigateur, aucun navigateur en mode Code.
    const apiPreferences =
      effectiveMode === 'code'
        ? preferences.ai === 'openrouter'
          ? preferences.openrouter
          : preferences.ai === 'openai'
            ? preferences.openai
            : preferences.openaiCompatible
        : undefined
    if (effectiveMode === 'code' && apiPreferences) {
      childEnv.CAMI_GOLE_OPENAI_BASE_URL = apiPreferences.baseUrl
      childEnv.CAMI_GOLE_OPENAI_API_KEY = apiPreferences.apiKey
      childEnv.CAMI_GOLE_OPENAI_MODEL = apiPreferences.model
      if (preferences.codeAgent) {
        childEnv.CAMI_GOLE_APPROVAL_LEVEL = preferences.codeAgent.approvalLevel
        childEnv.CAMI_GOLE_MAX_ITERATIONS = String(preferences.codeAgent.maxIterations)
        childEnv.CAMI_GOLE_TEMPERATURE = String(preferences.codeAgent.temperature)
        childEnv.CAMI_GOLE_MAX_TOKENS = String(preferences.codeAgent.maxTokens)
      }
    } else {
      delete childEnv.CAMI_GOLE_OPENAI_BASE_URL
      delete childEnv.CAMI_GOLE_OPENAI_API_KEY
      delete childEnv.CAMI_GOLE_OPENAI_MODEL
      delete childEnv.CAMI_GOLE_APPROVAL_LEVEL
      delete childEnv.CAMI_GOLE_MAX_ITERATIONS
      delete childEnv.CAMI_GOLE_TEMPERATURE
      delete childEnv.CAMI_GOLE_MAX_TOKENS
    }
    if (layout) {
      childEnv.CAMI_COMPANION_X = String(layout.companionBounds.x)
      childEnv.CAMI_COMPANION_Y = String(layout.companionBounds.y)
      childEnv.CAMI_COMPANION_WIDTH = String(layout.companionBounds.width)
      childEnv.CAMI_COMPANION_HEIGHT = String(layout.companionBounds.height)
    } else {
      delete childEnv.CAMI_COMPANION_X
      delete childEnv.CAMI_COMPANION_Y
      delete childEnv.CAMI_COMPANION_WIDTH
      delete childEnv.CAMI_COMPANION_HEIGHT
    }
    if (webkitBinary) {
      childEnv.GOLE_WEBKIT_BINARY = webkitBinary
    } else {
      delete childEnv.GOLE_WEBKIT_BINARY
    }
    if (!nodeExecutable) {
      childEnv.ELECTRON_RUN_AS_NODE = '1'
    }

    const child = fork(bridgePath, [], {
      cwd: workspacePath,
      execArgv: [],
      execPath: nodeExecutable || process.execPath,
      env: childEnv,
      silent: true
    })

    this.child = child
    this.owner = owner
    this.ownerWindow = layout ? window : null
    this.restoreBounds = layout?.restoreBounds ?? null
    this.restoreMaximized = layout?.restoreMaximized ?? false
    this.workspacePath = workspacePath
    this.bridgePath = bridgePath
    this.webkitBinary = webkitBinary
    this.goleHome = goleHome
    this.browser = preferences.browser
    this.ai = preferences.ai
    this.mode = effectiveMode
    this.openaiConfigSignature = JSON.stringify({
      mode: effectiveMode,
      api: effectiveMode === 'code' ? apiPreferences ?? null : null,
      codeAgent: effectiveMode === 'code' ? preferences.codeAgent ?? null : null
    })
    this.ready = false
    this.ownerDestroyedListener = () => this.dispose()
    owner.once('destroyed', this.ownerDestroyedListener)
    child.stdout?.resume()
    child.stderr?.resume()

    child.on('message', (message: unknown) => {
      if (this.child !== child || !message || typeof message !== 'object') {
        return
      }

      this.handleMessage(message as WorkerMessage)
    })
    child.on('error', (error) => {
      if (this.child !== child) {
        return
      }
      this.workerReportedError = true
      this.emit({ type: 'error', requestId: null, message: error.message })
      this.dispose()
    })
    child.on('exit', (code, signal) => {
      if (this.child !== child) {
        return
      }
      if (code !== 0 && code !== null && !this.workerReportedError) {
        this.emit({
          type: 'error',
          requestId: null,
          message: `Gole s’est arrêté avec le code ${code}${signal ? ` (${signal})` : ''}.`
        })
      }
      this.dispose()
    })

    child.send({ type: 'start', workspacePath }, (error) => {
      if (error && this.child === child) {
        this.workerReportedError = true
        this.emit({ type: 'error', requestId: null, message: error.message })
        this.dispose()
      }
    })
  }

  /** Traite handle Message. */
  private handleMessage(message: WorkerMessage): void {
    if (message.type === 'tool-approval-expired' && typeof message.approvalId === 'string') {
      this.pendingToolApprovals.delete(message.approvalId)
      this.emit({ type: 'tool-approval-expired', approvalId: message.approvalId })
      return
    }
    if (message.type === 'tool-approval-request') {
      if (
        typeof message.approvalId !== 'string' ||
        message.approvalId.length > 128 ||
        typeof message.name !== 'string' ||
        !message.args ||
        typeof message.args !== 'object' ||
        Array.isArray(message.args)
      ) {
        this.emit({
          type: 'error',
          requestId: null,
          message: 'Gole a envoyé une demande d’approbation invalide.'
        })
        return
      }
      this.pendingToolApprovals.add(message.approvalId)
      this.emit({
        type: 'tool-approval-needed',
        approvalId: message.approvalId,
        name: message.name,
        args: message.args as Record<string, unknown>
      })
      return
    }
    if (message.type === 'state') {
      this.ready = message.state === 'ready'
    }
    if (message.type === 'error') {
      this.workerReportedError = true
    }
    this.emit(message as GoleChatEvent)
    if (message.type === 'state' && message.state === 'ready') {
      this.flushPrompts()
    }
  }

  /** Implémente l’opération « flush Prompts ». */
  private flushPrompts(): void {
    if (!this.ready || !this.child?.connected) {
      return
    }

    while (this.pendingPrompts.length > 0) {
      const prompt = this.pendingPrompts.shift()
      if (prompt) {
        this.child.send({ type: 'prompt', ...prompt })
      }
    }
  }

  /** Implémente l’opération « emit ». */
  private emit(event: GoleChatEvent): void {
    const owner = this.owner
    if (!owner || owner.isDestroyed()) return
    const payload: GoleChatEvent =
      event.type === 'error'
        ? { ...event, message: formatGoleError(event.message) }
        : event
    owner.send('gole-chat:event', payload)
  }

  /** Implémente l’opération « detach Owner Listener ». */
  private detachOwnerListener(): void {
    if (this.owner && this.ownerDestroyedListener) {
      this.owner.removeListener('destroyed', this.ownerDestroyedListener)
    }
    this.ownerDestroyedListener = null
  }
}
