import { spawn, type ChildProcess } from 'node:child_process'
import { childEnvironment } from './processUtils'
import type { DapMessage } from './debugTypes'
import { REQUEST_TIMEOUT_MS, asRecord } from './debugUtils'
export class DapClient {
  private readonly child: ChildProcess
  private readonly pending = new Map<
    number,
    {
      resolve: (body: unknown) => void
      reject: (error: Error) => void
      timer: NodeJS.Timeout
    }
  >()
  private readonly bufferState = { buffer: Buffer.alloc(0) }
  private nextSequence = 1
  private closed = false
  onEvent: ((event: string, body: unknown) => void) | null = null
  onExit: ((exitCode: number | null) => void) | null = null
  onConsole: ((category: 'stderr' | 'system', text: string) => void) | null = null
  private stderrBuffer = ''

  /** Initialise une instance et ses dépendances. */
  constructor(command: string, args: string[], cwd: string, env: Record<string, string>) {
    this.child = spawn(command, args, {
      cwd,
      env: {
        ...childEnvironment(),
        ...env
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32'
    })
    this.child.stdout?.on('data', (chunk: Buffer) => {
      this.receive(chunk)
    })
    this.child.stderr?.setEncoding('utf8')
    this.child.stderr?.on('data', (chunk: string) => {
      this.stderrBuffer += chunk
      const lines = this.stderrBuffer.split(/\r?\n/)
      this.stderrBuffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line.trim()) {
          this.onConsole?.('stderr', `${line}\n`)
        }
      }
    })
    this.child.on('error', (error) => {
      this.rejectAll(new Error(`Impossible de démarrer l’adaptateur DAP : ${error.message}`))
      this.onExit?.(null)
    })
    this.child.on('close', (exitCode) => {
      this.closed = true
      this.rejectAll(new Error('L’adaptateur DAP est terminé.'))
      this.onExit?.(exitCode)
    })
  }

  /** Envoie une requête pour request. */
  request<T = unknown>(
    command: string,
    args: Record<string, unknown> = {},
    timeout = REQUEST_TIMEOUT_MS
  ): Promise<T> {
    if (this.closed) {
      return Promise.reject(new Error('L’adaptateur DAP est terminé.'))
    }
    const seq = this.nextSequence
    this.nextSequence += 1

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(seq)
        reject(new Error(`L’adaptateur DAP ne répond pas à « ${command} ».`))
      }, timeout)
      this.pending.set(seq, {
        resolve: (body) => resolve(body as T),
        reject,
        timer
      })
      try {
        this.write({
          seq,
          type: 'request',
          command,
          arguments: args
        })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(seq)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  /** Arrête stop. */
  stop(): void {
    if (this.closed) {
      return
    }
    this.closed = true
    this.rejectAll(new Error('La session DAP est terminée.'))
    const pid = this.child.pid
    if (pid && process.platform !== 'win32') {
      try {
        process.kill(-pid, 'SIGTERM')
      } catch {
        try {
          this.child.kill('SIGTERM')
        } catch {
          // Ignore.
        }
      }
    } else if (pid) {
      try {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        })
      } catch {
        // Ignore.
      }
    }
    const timer = setTimeout(() => {
      if (!pid) {
        return
      }
      if (process.platform !== 'win32') {
        try {
          process.kill(-pid, 'SIGKILL')
        } catch {
          try {
            this.child.kill('SIGKILL')
          } catch {
            // Ignore.
          }
        }
      }
    }, 2_000)
    timer.unref()
  }

  /** Implémente l’opération « reject All ». */
  private rejectAll(error: Error): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer)
      request.reject(error)
    }
    this.pending.clear()
  }

  /** Écrit write. */
  private write(message: Record<string, unknown>): void {
    const body = Buffer.from(JSON.stringify(message), 'utf8')
    const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii')
    this.child.stdin?.write(Buffer.concat([header, body]))
  }

  /** Implémente l’opération « respond ». */
  private respond(request: DapMessage, body: Record<string, unknown>): void {
    this.write({
      seq: this.nextSequence++,
      type: 'response',
      request_seq: request.seq,
      success: true,
      command: request.command,
      body
    })
  }

  /** Implémente l’opération « respond Error ». */
  private respondError(request: DapMessage, message: string): void {
    this.write({
      seq: this.nextSequence++,
      type: 'response',
      request_seq: request.seq,
      success: false,
      command: request.command,
      message
    })
  }

  /** Implémente l’opération « receive ». */
  private receive(chunk: Buffer): void {
    this.bufferState.buffer = Buffer.concat([this.bufferState.buffer, chunk])
    if (this.bufferState.buffer.length > 32 * 1024 * 1024) {
      this.rejectAll(new Error('L’adaptateur DAP a envoyé un message trop volumineux.'))
      this.stop()
      return
    }

    while (true) {
      const headerEnd = this.bufferState.buffer.indexOf('\r\n\r\n')
      if (headerEnd === -1) {
        return
      }
      const header = this.bufferState.buffer.subarray(0, headerEnd).toString('ascii')
      const match = /Content-Length:\s*(\d+)/i.exec(header)
      if (!match) {
        this.bufferState.buffer = this.bufferState.buffer.subarray(headerEnd + 4)
        continue
      }
      const contentLength = Number.parseInt(match[1] ?? '', 10)
      if (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > 32 * 1024 * 1024) {
        this.rejectAll(new Error('Trame DAP invalide.'))
        this.stop()
        return
      }
      const messageStart = headerEnd + 4
      const messageEnd = messageStart + contentLength
      if (this.bufferState.buffer.length < messageEnd) {
        return
      }
      const payload = this.bufferState.buffer.subarray(messageStart, messageEnd).toString('utf8')
      this.bufferState.buffer = this.bufferState.buffer.subarray(messageEnd)
      this.handlePayload(payload)
    }
  }

  /** Traite handle Payload. */
  private handlePayload(payload: string): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(payload)
    } catch (error) {
      const protocolError = new Error('Message JSON invalide reçu de l’adaptateur DAP.', {
        cause: error
      })
      this.onConsole?.('system', `${protocolError.message}\n`)
      this.rejectAll(protocolError)
      this.stop()
      return
    }
    const message = asRecord(parsed) as DapMessage | null
    if (!message) {
      return
    }

    if (message.type === 'response') {
      const requestSeq = message.request_seq
      if (typeof requestSeq !== 'number') {
        return
      }
      const pending = this.pending.get(requestSeq)
      if (!pending) {
        return
      }
      this.pending.delete(requestSeq)
      clearTimeout(pending.timer)
      if (message.success === false) {
        pending.reject(new Error(message.message ?? `Requête DAP « ${message.command ?? ''} » refusée.`))
      } else {
        pending.resolve(message.body)
      }
      return
    }

    if (message.type === 'event' && typeof message.event === 'string') {
      this.onEvent?.(message.event, message.body)
      return
    }

    if (message.type === 'request' && typeof message.command === 'string') {
      this.handleReverseRequest(message)
    }
  }

  /** Traite handle Reverse Request. */
  private handleReverseRequest(request: DapMessage): void {
    if (request.command === 'runInTerminal') {
      this.respondError(request, 'Le terminal intégré DAP n’est pas pris en charge par cette configuration.')
      return
    }
    if (request.command === 'startDebugging') {
      this.respondError(request, 'Le lancement d’une session enfant n’est pas pris en charge.')
      return
    }
    if (request.command === 'handshake') {
      this.respond(request, {})
      return
    }
    this.respondError(request, `Requête inverse DAP non prise en charge : ${request.command}`)
  }
}
