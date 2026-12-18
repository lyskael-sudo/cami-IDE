import { spawn, type ChildProcess } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { promises as fs } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { createInterface, type Interface } from 'node:readline'
import path from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import { isPathInside } from './workspacePaths'

export type BrowserPreviewEngine = 'chromium' | 'webkit'
export type WebPreviewServerMode = 'static' | 'php'

interface BrowserMessage {
  event?: string
  id?: string
  error?: string
  result?: unknown
  url?: string
  pageId?: number
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

type PreviewEvent =
  | { type: 'state'; state: 'opening' | 'open' | 'closed'; engine?: BrowserPreviewEngine }
  | { type: 'navigation'; url: string }
  | { type: 'title'; title: string }
  | { type: 'error'; message: string }
  | { type: 'server'; state: 'started' | 'stopped'; mode?: WebPreviewServerMode; url?: string }
  | { type: 'server-output'; text: string }

interface PreviewOwner {
  isDestroyed: () => boolean
  send: (channel: string, payload: PreviewEvent) => void
  once: (event: 'destroyed', listener: () => void) => unknown
  removeListener: (event: 'destroyed', listener: () => void) => unknown
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
}

// Normalise une adresse saisie et n’autorise que les URL HTTP et HTTPS sans identifiants.
export function parsePreviewUrl(input: unknown): string {
  if (typeof input !== 'string' || input.trim().length === 0 || input.length > 4_096) {
    throw new Error('Saisissez une adresse Web HTTP ou HTTPS valide.')
  }

  const raw = input.trim()
  const isHttpAddress = /^https?:\/\//i.test(raw)
  const isHostPort = /^[a-z\d][a-z\d.-]*:\d+(?:[/?#]|$)/i.test(raw)
  if (!isHttpAddress && /^[a-z][a-z\d+.-]*:/i.test(raw) && !isHostPort) {
    throw new Error('Seules les adresses HTTP et HTTPS sans identifiants sont acceptées.')
  }
  const authority = isHttpAddress ? raw.match(/^https?:\/\/([^/?#]*)/i)?.[1] : null
  if (isHttpAddress && !authority) {
    throw new Error('Adresse Web invalide. Utilisez une URL telle que http://localhost:3000.')
  }
  const candidate = isHttpAddress ? raw : `http://${raw}`
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    throw new Error('Adresse Web invalide. Utilisez une URL telle que http://localhost:3000.')
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new Error('Seules les adresses HTTP et HTTPS sans identifiants sont acceptées.')
  }

  return url.toString()
}

// Indique si une navigation cible une adresse HTTP ou HTTPS valide.
function isHttpUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

export class BrowserPreviewManager {
  private owner: PreviewOwner | null = null
  private ownerDestroyedListener: (() => void) | null = null
  private chromiumWindow: BrowserWindow | null = null
  private webkitChild: ChildProcess | null = null
  private webkitInput: NodeJS.WritableStream | null = null
  private webkitReadline: Interface | null = null
  private webkitReady: Promise<void> | null = null
  private webkitActivePageId = 0
  private pendingRequests = new Map<string, PendingRequest>()
  private nextRequestId = 1
  private staticServer: Server | null = null
  private phpServer: ChildProcess | null = null
  private activeServerMode: WebPreviewServerMode | null = null

  // Ouvre le moteur demandé après avoir validé l’adresse et associé sa fenêtre Cami.
  async open(
    ownerWindow: BrowserWindow,
    engine: BrowserPreviewEngine,
    rawUrl: unknown,
    webkitBinary: string
  ): Promise<void> {
    const url = parsePreviewUrl(rawUrl)
    if (engine !== 'chromium' && engine !== 'webkit') {
      throw new Error('Moteur de navigateur non pris en charge.')
    }

    this.bindOwner(ownerWindow.webContents)
    if (engine === 'chromium') {
      await this.openChromium(ownerWindow, url)
      return
    }

    await this.openWebKit(url, webkitBinary)
  }

  // Navigue vers une adresse dans le navigateur actuellement ouvert.
  async navigate(rawUrl: unknown): Promise<void> {
    const url = parsePreviewUrl(rawUrl)
    if (this.chromiumWindow && !this.chromiumWindow.isDestroyed()) {
      await this.chromiumWindow.loadURL(url)
      return
    }
    if (this.webkitChild) {
      await this.requestWebKit('navigate', { pageId: this.webkitActivePageId, url })
      return
    }
    throw new Error('Ouvrez d’abord un navigateur de prévisualisation.')
  }

  // Revient à la page précédente dans le moteur actif.
  async goBack(): Promise<void> {
    if (this.chromiumWindow && !this.chromiumWindow.isDestroyed()) {
      if (this.chromiumWindow.webContents.navigationHistory.canGoBack()) {
        this.chromiumWindow.webContents.navigationHistory.goBack()
      }
      return
    }
    await this.requestWebKit('back', { pageId: this.webkitActivePageId })
  }

  // Avance à la page suivante dans le moteur actif.
  async goForward(): Promise<void> {
    if (this.chromiumWindow && !this.chromiumWindow.isDestroyed()) {
      if (this.chromiumWindow.webContents.navigationHistory.canGoForward()) {
        this.chromiumWindow.webContents.navigationHistory.goForward()
      }
      return
    }
    await this.requestWebKit('forward', { pageId: this.webkitActivePageId })
  }

  // Recharge la page affichée dans le moteur actif.
  async reload(): Promise<void> {
    if (this.chromiumWindow && !this.chromiumWindow.isDestroyed()) {
      this.chromiumWindow.webContents.reload()
      return
    }
    await this.requestWebKit('reload', { pageId: this.webkitActivePageId })
  }

  // Ferme proprement les fenêtres Chromium et les pages WebKit ouvertes.
  async closeBrowser(): Promise<void> {
    const chromiumWindow = this.chromiumWindow
    this.chromiumWindow = null
    if (chromiumWindow && !chromiumWindow.isDestroyed()) {
      chromiumWindow.destroy()
    }
    const child = this.webkitChild
    if (child && child.exitCode === null && !child.killed) {
      try {
        await this.requestWebKit('closeAll')
      } catch {
        child.kill()
      }
      child.stdin?.end()
    }
  }

  // Démarre le serveur statique ou PHP pour le workspace et retourne son URL locale.
  async startServer(
    owner: PreviewOwner,
    workspacePath: string,
    mode: WebPreviewServerMode
  ): Promise<string> {
    if (mode !== 'static' && mode !== 'php') {
      throw new Error('Type de serveur Web non pris en charge.')
    }
    this.bindOwner(owner)

    await this.stopServer()
    const root = await fs.realpath(workspacePath)
    const rootStats = await fs.stat(root)
    if (!rootStats.isDirectory()) {
      throw new Error('Le dossier du workspace est invalide.')
    }

    if (mode === 'static') {
      const server = createServer((request, response) => {
        void this.serveStaticFile(root, request, response)
      })
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => {
          server.removeListener('error', reject)
          resolve()
        })
      })
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close()
        throw new Error('Impossible de déterminer le port du serveur Web.')
      }
      this.staticServer = server
      this.activeServerMode = mode
      const url = `http://127.0.0.1:${address.port}/`
      this.emit({ type: 'server', state: 'started', mode, url })
      return url
    }

    const portServer = createServer()
    await new Promise<void>((resolve, reject) => {
      portServer.once('error', reject)
      portServer.listen(0, '127.0.0.1', () => {
        portServer.removeListener('error', reject)
        resolve()
      })
    })
    const address = portServer.address()
    await new Promise<void>((resolve) => portServer.close(() => resolve()))
    if (!address || typeof address === 'string') {
      throw new Error('Impossible de réserver un port pour le serveur PHP.')
    }

    const child = spawn('php', ['-S', `127.0.0.1:${address.port}`, '-t', root], {
      cwd: root,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    this.phpServer = child
    this.activeServerMode = mode
    child.stdout?.on('data', (data: Buffer) => this.emitServerOutput(data))
    child.stderr?.on('data', (data: Buffer) => this.emitServerOutput(data))

    await new Promise<void>((resolve, reject) => {
      let settled = false
      const timeout = setTimeout(() => {
        if (settled) return
        settled = true
        reject(new Error('Le serveur PHP ne démarre pas. Vérifiez que PHP est installé.'))
      }, 8_000)
      timeout.unref()
      const finish = (error?: Error): void => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        if (error) reject(error)
        else resolve()
      }
      child.once('error', (error) => finish(
        'code' in error && error.code === 'ENOENT'
          ? new Error('PHP est introuvable. Installez PHP ou utilisez le serveur statique.')
          : error
      ))
      child.once('exit', (code) => {
        if (this.phpServer === child) this.phpServer = null
        if (this.activeServerMode === 'php') {
          this.activeServerMode = null
          this.emit({ type: 'server', state: 'stopped', mode: 'php' })
        }
        finish(new Error(`Le serveur PHP s’est arrêté${code === null ? '' : ` (${code})`}.`))
      })
      child.stderr?.on('data', (data: Buffer) => {
        if (/Development Server.*started/i.test(data.toString())) finish()
      })
    }).catch(async (error: unknown) => {
      if (this.phpServer === child) {
        this.phpServer = null
        child.kill()
      }
      this.activeServerMode = null
      throw error
    })

    const url = `http://127.0.0.1:${address.port}/`
    this.emit({ type: 'server', state: 'started', mode, url })
    return url
  }

  // Arrête le serveur du workspace et notifie l’interface de son arrêt.
  async stopServer(): Promise<void> {
    const server = this.staticServer
    this.staticServer = null
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve())
      })
    }
    const php = this.phpServer
    this.phpServer = null
    if (php && php.exitCode === null && !php.killed) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (php.exitCode === null) php.kill('SIGKILL')
          resolve()
        }, 2_000)
        timer.unref()
        php.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
        php.kill('SIGTERM')
      })
    }
    const mode = this.activeServerMode
    this.activeServerMode = null
    if (mode) this.emit({ type: 'server', state: 'stopped', mode })
  }

  // Libère les fenêtres, processus, écouteurs et requêtes en attente du navigateur.
  dispose(): void {
    this.detachOwner()
    void this.stopServer().catch((error: unknown) => {
      console.warn('[Cami] Arrêt du serveur de prévisualisation impossible :', error)
    })
    const chromiumWindow = this.chromiumWindow
    this.chromiumWindow = null
    if (chromiumWindow && !chromiumWindow.isDestroyed()) chromiumWindow.destroy()

    const child = this.webkitChild
    this.webkitChild = null
    this.webkitInput = null
    this.webkitReadline?.close()
    this.webkitReadline = null
    this.webkitReady = null
    this.webkitActivePageId = 0
    this.rejectPendingRequests(new Error('Le navigateur de prévisualisation est fermé.'))
    if (child && child.exitCode === null && !child.killed) child.kill()
    this.owner = null
  }

  // Associe le navigateur à sa fenêtre Cami et le libère si cette fenêtre est détruite.
  private bindOwner(owner: PreviewOwner): void {
    if (this.owner === owner) return
    this.dispose()
    this.owner = owner
    this.ownerDestroyedListener = () => this.dispose()
    owner.once('destroyed', this.ownerDestroyedListener)
  }

  // Détache l’écouteur de destruction de la fenêtre propriétaire.
  private detachOwner(): void {
    if (this.owner && this.ownerDestroyedListener) {
      this.owner.removeListener('destroyed', this.ownerDestroyedListener)
    }
    this.ownerDestroyedListener = null
  }

  // Envoie un événement au renderer propriétaire tant qu’il reste disponible.
  private emit(event: PreviewEvent): void {
    if (this.owner && !this.owner.isDestroyed()) {
      this.owner.send('browser-preview:event', event)
    }
  }

  // Crée ou réutilise la fenêtre Chromium avec des restrictions de navigation.
  private async openChromium(owner: BrowserWindow, url: string): Promise<void> {
    if (this.chromiumWindow && !this.chromiumWindow.isDestroyed()) {
      this.chromiumWindow.show()
      this.chromiumWindow.focus()
      await this.chromiumWindow.loadURL(url)
      return
    }

    this.emit({ type: 'state', state: 'opening', engine: 'chromium' })
    const browser = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 640,
      minHeight: 420,
      title: 'Cami Browser',
      parent: owner,
      webPreferences: {
        allowRunningInsecureContent: false,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        partition: 'persist:cami-browser-preview'
      }
    })
    this.chromiumWindow = browser
    browser.webContents.on('will-navigate', (event, targetUrl) => {
      if (!isHttpUrl(targetUrl)) event.preventDefault()
    })
    browser.webContents.on('will-redirect', (event, targetUrl) => {
      if (!isHttpUrl(targetUrl)) event.preventDefault()
    })
    browser.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
      if (isHttpUrl(targetUrl)) void shell.openExternal(targetUrl)
      return { action: 'deny' }
    })
    browser.webContents.on('did-navigate', (_event, targetUrl) => {
      this.emit({ type: 'navigation', url: targetUrl })
    })
    browser.webContents.on('did-navigate-in-page', (_event, targetUrl, isMainFrame) => {
      if (isMainFrame) this.emit({ type: 'navigation', url: targetUrl })
    })
    browser.webContents.on('page-title-updated', (_event, title) => {
      this.emit({ type: 'title', title })
    })
    browser.webContents.on('render-process-gone', (_event, details) => {
      this.emit({ type: 'error', message: `Le rendu du navigateur s’est arrêté : ${details.reason}.` })
    })
    browser.on('closed', () => {
      if (this.chromiumWindow === browser) this.chromiumWindow = null
      this.emit({ type: 'state', state: 'closed', engine: 'chromium' })
    })

    try {
      await browser.loadURL(url)
      this.emit({ type: 'state', state: 'open', engine: 'chromium' })
    } catch (error) {
      if (this.chromiumWindow === browser) this.chromiumWindow = null
      if (!browser.isDestroyed()) browser.destroy()
      throw error
    }
  }

  // Lance le navigateur WebKit natif et traite son protocole événementiel en JSON.
  private async openWebKit(url: string, binary: string): Promise<void> {
    if (process.platform !== 'linux') {
      throw new Error('Le navigateur WebKit natif est disponible uniquement sous Linux.')
    }
    if (this.webkitChild && this.webkitChild.exitCode === null) {
      await this.requestWebKit('navigate', { pageId: this.webkitActivePageId, url })
      return
    }

    const realBinary = await fs.realpath(binary)
    const binaryStats = await fs.stat(realBinary)
    if (!binaryStats.isFile()) {
      throw new Error('Le binaire du navigateur WebKit Cami est invalide.')
    }

    const profilePath = path.join(
      app.getPath('userData'),
      'browser-preview'
    )
    await fs.mkdir(profilePath, { recursive: true, mode: 0o700 })
    this.emit({ type: 'state', state: 'opening', engine: 'webkit' })
    const child = spawn(realBinary, [profilePath, url], {
      windowsHide: false,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.webkitChild = child
    const reader = createInterface({ input: child.stdout! })
    this.webkitReadline = reader
    this.webkitInput = child.stdin
    this.webkitReady = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Le navigateur WebKit ne répond pas.')), 15_000)
      timer.unref()
      const finish = (error?: Error): void => {
        clearTimeout(timer)
        if (error) reject(error)
        else resolve()
      }
      child.once('error', (error) => finish(error))
      child.once('exit', (code, signal) => {
        if (this.webkitChild === child) {
          this.webkitChild = null
          this.webkitInput = null
          this.webkitReady = null
          this.webkitActivePageId = 0
          this.webkitReadline?.close()
          this.webkitReadline = null
          this.rejectPendingRequests(new Error('Le navigateur WebKit s’est fermé.'))
          this.emit({ type: 'state', state: 'closed', engine: 'webkit' })
        }
        finish(new Error(`Le navigateur WebKit s’est arrêté (${signal ?? code}).`))
      })
      reader.on('line', (line) => {
        const message = this.parseWebKitMessage(line)
        if (!message) return
        if (message.event === 'ready') {
          this.emit({ type: 'state', state: 'open', engine: 'webkit' })
          this.emit({ type: 'navigation', url: message.url ?? url })
          finish()
        } else if (message.event === 'activePage' && typeof message.pageId === 'number') {
          this.webkitActivePageId = message.pageId
        } else if (message.event === 'navigation' && message.url) {
          this.emit({ type: 'navigation', url: message.url })
        } else if (message.event === 'navigationError') {
          this.emit({ type: 'error', message: message.error ?? 'La navigation WebKit a échoué.' })
        } else if (message.id) {
          const pending = this.pendingRequests.get(message.id)
          if (pending) {
            this.pendingRequests.delete(message.id)
            clearTimeout(pending.timer)
            if (message.error) pending.reject(new Error(message.error))
            else pending.resolve(message.result)
          }
        }
      })
      child.stderr?.on('data', (data: Buffer) => {
        const message = data.toString().trim()
        if (message) this.emit({ type: 'server-output', text: message })
      })
    })
    await this.webkitReady
  }

  // Décode une ligne reçue de WebKit et signale les réponses JSON invalides.
  private parseWebKitMessage(line: string): BrowserMessage | null {
    try {
      const message: unknown = JSON.parse(line)
      return message && typeof message === 'object' ? message as BrowserMessage : null
    } catch {
      this.emit({ type: 'error', message: 'Réponse JSON invalide du navigateur WebKit.' })
      return null
    }
  }

  // Envoie une commande RPC au processus WebKit et attend sa réponse avec délai maximal.
  private async requestWebKit(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const child = this.webkitChild
    const input = this.webkitInput
    if (!child || child.exitCode !== null || !input) {
      throw new Error('Ouvrez d’abord le navigateur WebKit Cami.')
    }
    await this.webkitReady
    const id = String(this.nextRequestId++)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id)
        reject(new Error(`Le navigateur WebKit n’a pas répondu à « ${method} ».`))
      }, 10_000)
      timer.unref()
      this.pendingRequests.set(id, { resolve, reject, timer })
      input.write(`${JSON.stringify({ id, method, params })}\n`, (error) => {
        if (!error) return
        this.pendingRequests.delete(id)
        clearTimeout(timer)
        reject(error)
      })
    })
  }

  // Rejette toutes les commandes WebKit en attente lors de l’arrêt du navigateur.
  private rejectPendingRequests(error: Error): void {
    for (const pending of this.pendingRequests.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pendingRequests.clear()
  }

  // Transmet les sorties du serveur local au renderer sous forme d’événement.
  private emitServerOutput(data: Buffer): void {
    const text = data.toString().trim()
    if (text) this.emit({ type: 'server-output', text })
  }

  // Sert un fichier du workspace après validation de méthode, chemin et liens symboliques.
  private async serveStaticFile(
    root: string,
    request: import('node:http').IncomingMessage,
    response: import('node:http').ServerResponse
  ): Promise<void> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed.')
      return
    }

    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
    } catch {
      response.writeHead(400).end('Invalid URL.')
      return
    }
    const candidate = path.resolve(root, `.${pathname}`)
    if (!isPathInside(root, candidate)) {
      response.writeHead(403).end('Forbidden.')
      return
    }

    let realPath: string
    try {
      realPath = await fs.realpath(candidate)
      if (!isPathInside(root, realPath)) {
        response.writeHead(403).end('Forbidden.')
        return
      }
      const stats = await fs.stat(realPath)
      if (stats.isDirectory()) {
        realPath = path.join(realPath, 'index.html')
        realPath = await fs.realpath(realPath)
        if (!isPathInside(root, realPath)) {
          response.writeHead(403).end('Forbidden.')
          return
        }
      } else if (!stats.isFile()) {
        response.writeHead(404).end('Not found.')
        return
      }
      const fileStats = await fs.stat(realPath)
      if (!fileStats.isFile() || !isPathInside(root, realPath)) {
        response.writeHead(404).end('Not found.')
        return
      }
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Length': fileStats.size,
        'Content-Type': MIME_TYPES[path.extname(realPath).toLowerCase()] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff'
      })
      if (request.method === 'HEAD') {
        response.end()
      } else {
        createReadStream(realPath).on('error', () => {
          if (!response.headersSent) response.writeHead(500)
          response.end('Unable to read file.')
        }).pipe(response)
      }
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? error.code
          : undefined
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        response.writeHead(404).end('Not found.')
        return
      }
      if (code === 'EACCES' || code === 'EPERM') {
        response.writeHead(403).end('Forbidden.')
        return
      }
      response.writeHead(500).end('Unable to serve this file.')
      this.emit({ type: 'error', message: `Aperçu statique impossible : ${String(error)}` })
    }
  }
}
