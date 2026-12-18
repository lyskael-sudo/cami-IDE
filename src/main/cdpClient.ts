import { REQUEST_TIMEOUT_MS, asRecord } from './debugUtils'
export class CdpClient {
  private readonly socket: WebSocket
  private readonly pending = new Map<
    number,
    {
      resolve: (value: unknown) => void
      reject: (reason: Error) => void
      timer: NodeJS.Timeout
    }
  >()
  private nextId = 1
  private closed = false
  onEvent: ((method: string, params: unknown) => void) | null = null
  onClose: (() => void) | null = null
  onProtocolError: ((error: Error) => void) | null = null

  /** Initialise une instance et ses dépendances. */
  private constructor(socket: WebSocket) {
    this.socket = socket
    socket.addEventListener('message', (event) => {
      this.handleMessage(event.data)
    })
    socket.addEventListener('error', () => {
      this.rejectAll(new Error('La connexion au débogueur Node a échoué.'))
    })
    socket.addEventListener('close', () => {
      this.closed = true
      this.rejectAll(new Error('La session de débogage Node est terminée.'))
      this.onClose?.()
    })
  }

  /** Établit la connexion pour connect. */
  static connect(url: string): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      let socket: WebSocket
      try {
        socket = new WebSocket(url)
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
        return
      }

      const timer = setTimeout(() => {
        try {
          socket.close()
        } catch {
          // Ignore a socket that is already closing.
        }
        reject(new Error('La connexion au débogueur Node a expiré.'))
      }, 15_000)
      timer.unref()

      socket.addEventListener('open', () => {
        clearTimeout(timer)
        resolve(new CdpClient(socket))
      })
      socket.addEventListener('error', () => {
        clearTimeout(timer)
        reject(new Error('La connexion au débogueur Node a échoué.'))
      })
    })
  }

  /** Envoie une requête pour request. */
  request<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeout = REQUEST_TIMEOUT_MS
  ): Promise<T> {
    if (this.closed) {
      return Promise.reject(new Error('La session de débogage est terminée.'))
    }
    const id = this.nextId
    this.nextId += 1

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Le débogueur Node ne répond pas à « ${method} ».`))
      }, timeout)
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer
      })
      try {
        this.socket.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  /** Ferme close. */
  close(): void {
    if (this.closed) {
      return
    }
    this.closed = true
    try {
      this.socket.close()
    } catch {
      // Ignore a socket that is already closed.
    }
    this.rejectAll(new Error('La session de débogage est terminée.'))
  }

  /** Implémente l’opération « reject All ». */
  private rejectAll(error: Error): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer)
      request.reject(error)
    }
    this.pending.clear()
  }

  /** Traite handle Message. */
  private handleMessage(data: unknown): void {
    const text =
      typeof data === 'string'
        ? data
        : data instanceof ArrayBuffer
          ? Buffer.from(data).toString('utf8')
          : null
    if (!text) {
      return
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      const protocolError = new Error('Message JSON invalide reçu du débogueur Node.', {
        cause: error
      })
      this.onProtocolError?.(protocolError)
      this.rejectAll(protocolError)
      this.close()
      return
    }
    const message = asRecord(parsed)
    if (!message) {
      return
    }

    if (typeof message.method === 'string') {
      this.onEvent?.(message.method, message.params)
      return
    }

    const id = typeof message.id === 'number' ? message.id : null
    if (id === null) {
      return
    }
    const request = this.pending.get(id)
    if (!request) {
      return
    }
    this.pending.delete(id)
    clearTimeout(request.timer)
    if (message.error) {
      const errorRecord = asRecord(message.error)
      request.reject(
        new Error(
          typeof errorRecord?.message === 'string'
            ? errorRecord.message
            : 'Erreur du débogueur Node.'
        )
      )
      return
    }
    request.resolve(message.result)
  }
}
