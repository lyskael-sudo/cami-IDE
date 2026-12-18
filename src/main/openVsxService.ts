import AdmZip from 'adm-zip'
import { randomUUID } from 'node:crypto'
import { promises as fs, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseExtensionManifest, type ExtensionManifest, type InstalledExtension, type OpenVsxExtension } from '../extensions'

const OPEN_VSX_API = 'https://open-vsx.org/api'
const MAX_PACKAGE_BYTES = 100 * 1024 * 1024

interface OpenVsxSearchItem {
  id: string
  namespace: string
  name: string
  version: string
  displayName?: string
  description?: string
  downloads?: number
  averageRating?: number
  iconUrl?: string
  files?: { download?: string }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function readArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export class OpenVsxService {

  private get roots(): { root: string; staging: string } {
    const root = path.join(os.homedir(), '.cami', 'extensions')
    return { root, staging: path.join(os.tmpdir(), 'cami-open-vsx') }
  }

  private async fetchJson(url: string): Promise<unknown> {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Cami-IDE' },
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000)
    })
    if (!response.ok) throw new Error(`Open VSX a répondu ${response.status} (${response.statusText}).`)
    return response.json()
  }

  private normalizeSearchItem(value: unknown): OpenVsxSearchItem | null {
    if (!isRecord(value)) return null
    const namespace = readString(value.namespace)
    const name = readString(value.name)
    const version = readString(value.version)
    if (!namespace || !name || !version) return null
    const files = isRecord(value.files) ? value.files : null
    return {
      id: `${namespace}.${name}`,
      namespace,
      name,
      version,
      displayName: readString(value.displayName) || name,
      description: readString(value.description),
      downloads: typeof value.downloads === 'number' ? value.downloads : undefined,
      averageRating: typeof value.averageRating === 'number' ? value.averageRating : undefined,
      iconUrl: readString(value.iconUrl) || undefined,
      files: files ? { download: readString(files.download) || undefined } : undefined
    }
  }

  async search(query: string): Promise<OpenVsxExtension[]> {
    const cleanQuery = query.trim().slice(0, 200)
    const url = `${OPEN_VSX_API}/-/search?query=${encodeURIComponent(cleanQuery)}&size=20`
    const payload = await this.fetchJson(url)
    if (!isRecord(payload)) throw new Error('Réponse Open VSX invalide.')

    const installed = await this.listInstalled()
    const installedMap = new Map(installed.map((item) => [item.manifest.id, item.manifest.version]))
    const items = readArray(payload.extensions)
      .map((item) => this.normalizeSearchItem(item))
      .filter((item): item is OpenVsxSearchItem => item !== null)

    return items.map((item) => {
      const installedVersion = installedMap.get(item.id) ?? null
      return {
        id: item.id,
        namespace: item.namespace,
        name: item.name,
        version: item.version,
        displayName: item.displayName ?? item.name,
        description: item.description ?? '',
        author: item.namespace,
        iconUrl: item.iconUrl ? (item.iconUrl.startsWith('http') ? item.iconUrl : `https://open-vsx.org${item.iconUrl}`) : null,
        downloadUrl: item.files?.download ?? null,
        verified: typeof item.downloads === 'number' && item.downloads > 100,
        installed: installedVersion !== null,
        installedVersion
      }
    })
  }

  async install(id: string): Promise<InstalledExtension> {
    const match = /^([a-z0-9][a-z0-9-]*?)\.([a-z0-9][a-z0-9.-]*)$/i.exec(id.trim())
    if (!match) throw new Error('Identifiant Open VSX invalide.')
    const namespace = match[1]
    const name = match[2]
    const payload = await this.fetchJson(`${OPEN_VSX_API}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`)
    if (!isRecord(payload)) throw new Error('Détails Open VSX invalides.')

    const version = readString(payload.version)
    const downloadUrl = isRecord(payload.files) ? readString(payload.files.download) : readString(payload.downloadUrl)
    if (!version || !downloadUrl) throw new Error('Cette extension ne fournit pas de fichier .vsix téléchargeable.')

    const response = await fetch(downloadUrl.startsWith('http') ? downloadUrl : `https://open-vsx.org${downloadUrl}`, {
      headers: { 'User-Agent': 'Cami-IDE' },
      redirect: 'follow',
      signal: AbortSignal.timeout(120_000)
    })
    if (!response.ok) throw new Error(`Téléchargement Open VSX refusé (${response.status}).`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PACKAGE_BYTES) {
      throw new Error('Le fichier .vsix est vide ou dépasse 100 Mo.')
    }

    const { root, staging } = this.roots
    await fs.mkdir(root, { recursive: true })
    await fs.mkdir(staging, { recursive: true })

    const folderName = `${namespace}.${name}-${version}`
    const finalDirectory = path.join(root, folderName)
    const tempDirectory = path.join(staging, randomUUID())
    await fs.mkdir(tempDirectory, { recursive: true })

    const archivePath = path.join(staging, `${randomUUID()}.vsix`)
    await fs.writeFile(archivePath, bytes)

    try {
      const zip = new AdmZip(archivePath)
      zip.extractAllTo(tempDirectory, true)

      const packagePath = path.join(tempDirectory, 'extension', 'package.json')
      const fallbackPackagePath = path.join(tempDirectory, 'package.json')
      let manifestSource = packagePath
      try {
        await fs.access(manifestSource)
      } catch {
        manifestSource = fallbackPackagePath
      }

      const packageJson = JSON.parse(await fs.readFile(manifestSource, 'utf8')) as unknown
      if (!isRecord(packageJson)) throw new Error('package.json Open VSX invalide.')

      const manifest = this.convertPackageManifest(namespace, name, version, packageJson, tempDirectory)
      await fs.rm(finalDirectory, { recursive: true, force: true })
      await fs.rename(tempDirectory, finalDirectory)

      await fs.writeFile(path.join(finalDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
      await fs.writeFile(path.join(finalDirectory, 'state.json'), JSON.stringify({ enabled: true, source: 'marketplace' }), 'utf8')

      return { manifest, enabled: true, source: 'marketplace' }
    } finally {
      await fs.rm(archivePath, { force: true })
      await fs.rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  private convertPackageManifest(
    namespace: string,
    name: string,
    version: string,
    pkg: Record<string, unknown>,
    extensionDirectory: string
  ): ExtensionManifest {
    const contributes = isRecord(pkg.contributes) ? pkg.contributes : {}
    const themes = readArray(contributes.themes).flatMap((rawTheme, index) => {
      if (!isRecord(rawTheme)) return []
      const themePath = readString(rawTheme.path)
      if (!themePath) return []
      const id = readString(rawTheme.id) || `theme-${index}`
      const label = readString(rawTheme.label) || id
      const absolutePaths = [
        path.resolve(extensionDirectory, 'extension', themePath),
        path.resolve(extensionDirectory, themePath)
      ]
      let body: Record<string, unknown> = {}
      let themeFound = false
      for (const absolutePath of absolutePaths) {
        try {
          body = JSON.parse(readFileSync(absolutePath, 'utf8')) as Record<string, unknown>
          themeFound = true
          break
        } catch {
          continue
        }
      }
      if (!themeFound) return []
      const base = readString(rawTheme.uiTheme).includes('dark') ? 'vs-dark' as const : 'vs' as const
      const colors = isRecord(body.colors) ? body.colors : {}
      const rules = readArray(body.tokenColors).flatMap((rawRule) => {
        if (!isRecord(rawRule)) return []
        const scope = rawRule.scope
        const settings = isRecord(rawRule.settings) ? rawRule.settings : {}
        const foreground = readString(settings.foreground).replace('#', '').toLowerCase()
        if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(foreground)) return []
        const fontStyle = readString(settings.fontStyle)
        const scopes = Array.isArray(scope) ? scope : typeof scope === 'string' ? scope.split(',').map((value) => value.trim()) : []
        return scopes.flatMap((token) => [{
          token,
          foreground: foreground.slice(0, 6),
          ...(fontStyle ? { fontStyle } : {})
        }])
      })
      const monacoColors: Record<string, string> = {}
      for (const [key, value] of Object.entries(colors)) {
        if (typeof value === 'string') monacoColors[key] = value
      }
      return [{ id, label, base, colors: monacoColors, rules }]
    })

    const languages = readArray(contributes.languages).flatMap((rawLanguage) => {
      if (!isRecord(rawLanguage)) return []
      const id = readString(rawLanguage.id)
      if (!id) return []
      return [{
        id,
        extensions: readArray(rawLanguage.extensions).map((value) => readString(value)).filter(Boolean),
        aliases: readArray(rawLanguage.aliases).map((value) => readString(value)).filter(Boolean),
        keywords: []
      }]
    })

    const grammars = readArray(contributes.grammars).flatMap((rawGrammar, index) => {
      if (!isRecord(rawGrammar)) return []
      const language = readString(rawGrammar.language)
      const scopeName = readString(rawGrammar.scopeName)
      const grammarPath = readString(rawGrammar.path)
      if (!language || !scopeName || !grammarPath) return []
      return [{ id: `grammar-${index}`, language, scopeName, path: grammarPath }]
    })

    return {
      id: `${namespace}.${name}`,
      name: readString(pkg.displayName) || name,
      publisher: namespace,
      version,
      description: readString(pkg.description),
      contributes: {
        commands: [],
        menus: [],
        panels: [],
        themes,
        languages,
        grammars
      }
    }
  }

  async uninstall(id: string): Promise<void> {
    const { root } = this.roots
    if (!/^([a-z0-9][a-z0-9-]*)\.([a-z0-9][a-z0-9.-]*)$/i.test(id)) {
      throw new Error('Identifiant Open VSX invalide.')
    }
    let entries: string[] = []
    try {
      entries = await fs.readdir(root)
    } catch {
      return
    }
    const prefix = `${id}-`
    await Promise.all(entries
      .filter((entry) => entry.startsWith(prefix))
      .map((entry) => fs.rm(path.join(root, entry), { recursive: true, force: true })))
  }

  async readGrammar(id: string, grammarPath: string): Promise<string> {
    if (!/^([a-z0-9][a-z0-9-]*)\.([a-z0-9][a-z0-9.-]*)$/i.test(id)) {
      throw new Error('Identifiant Open VSX invalide.')
    }
    if (!grammarPath || grammarPath.includes('\0')) throw new Error('Chemin de grammaire invalide.')
    const { root } = this.roots
    const entries = await fs.readdir(root)
    const directoryName = entries.find((entry) => entry.startsWith(`${id}-`))
    if (!directoryName) throw new Error('Extension Open VSX non installée.')

    const directory = path.resolve(root, directoryName)
    const candidates = [
      path.resolve(directory, 'extension', grammarPath),
      path.resolve(directory, grammarPath)
    ]
    for (const candidate of candidates) {
      if (candidate !== directory && !candidate.startsWith(directory + path.sep)) continue
      try {
        return await fs.readFile(candidate, 'utf8')
      } catch {
        continue
      }
    }
    throw new Error('Fichier de grammaire introuvable.')
  }

  async listInstalled(): Promise<InstalledExtension[]> {
    const { root } = this.roots
    let entries: string[] = []
    try {
      entries = await fs.readdir(root)
    } catch {
      return []
    }

    const installed: InstalledExtension[] = []
    for (const entry of entries) {
      const directory = path.join(root, entry)
      try {
        const stat = await fs.stat(directory)
        if (!stat.isDirectory()) continue
        const manifest = parseExtensionManifest(
          JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'))
        )
        const state = JSON.parse(await fs.readFile(path.join(directory, 'state.json'), 'utf8'))
        if (!isRecord(state) || typeof state.enabled !== 'boolean') continue
        installed.push({ manifest, enabled: state.enabled, source: 'marketplace' })
      } catch {
        continue
      }
    }
    return installed.sort((left, right) => left.manifest.name.localeCompare(right.manifest.name))
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const { root } = this.roots
    const entries = await fs.readdir(root).catch(() => [] as string[])
    const directoryName = entries.find((entry) => entry.startsWith(`${id}-`))
    if (!directoryName) throw new Error('Extension Open VSX non installée.')
    const statePath = path.join(root, directoryName, 'state.json')
    const state = JSON.parse(await fs.readFile(statePath, 'utf8'))
    if (!isRecord(state)) throw new Error('État Open VSX invalide.')
    await fs.writeFile(statePath, JSON.stringify({ ...state, enabled }), 'utf8')
  }
}
