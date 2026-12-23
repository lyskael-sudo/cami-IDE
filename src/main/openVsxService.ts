import AdmZip from 'adm-zip'
import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { parseExtensionManifest, type ExtensionManifest, type InstalledExtension, type OpenVsxExtension } from '../extensions'

const OPEN_VSX_API = 'https://open-vsx.org/api'
const MAX_PACKAGE_BYTES = 100 * 1024 * 1024
const MAX_EXTRACTED_BYTES = 250 * 1024 * 1024
const MAX_ARCHIVE_ENTRIES = 20_000
const MAX_MANIFEST_BYTES = 512 * 1024
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const OPEN_VSX_ID_PATTERN = /^([a-z0-9][a-z0-9-]*)\.([a-z0-9][a-z0-9.-]*)$/i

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

const ID_SANITIZE_PATTERN = /[^a-z0-9.-]+/g

function normalizeContributionId(raw: string, fallback: string): string {
  const cleaned = raw.toLowerCase().replace(ID_SANITIZE_PATTERN, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return /^[a-z]/.test(cleaned) ? cleaned : fallback
}

function matchesInstalledFolder(folderName: string, id: string): boolean {
  const prefix = `${id}-`
  if (!folderName.startsWith(prefix)) return false
  return VERSION_PATTERN.test(folderName.slice(prefix.length))
}

function safeArchiveTarget(root: string, entryName: string): string {
  if (
    !entryName ||
    entryName.includes('\0') ||
    entryName.includes('\\') ||
    path.posix.isAbsolute(entryName) ||
    /^[a-z]:/i.test(entryName)
  ) {
    throw new Error('Le paquet Open VSX contient un chemin de fichier invalide.')
  }
  const segments = entryName.split('/').filter((segment) => segment.length > 0)
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error('Le paquet Open VSX contient un chemin hors du dossier autorisé.')
  }
  const target = path.resolve(root, ...segments)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new Error('Le paquet Open VSX contient un chemin hors du dossier autorisé.')
  }
  return target
}

async function extractArchiveSafely(archivePath: string, destination: string): Promise<void> {
  const zip = new AdmZip(archivePath)
  const entries = zip.getEntries()
  if (entries.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error('Le paquet Open VSX contient trop de fichiers.')
  }

  const extractedPaths = new Set<string>()
  let totalBytes = 0
  for (const entry of entries) {
    const target = safeArchiveTarget(destination, entry.entryName)
    if (extractedPaths.has(target)) {
      throw new Error('Le paquet Open VSX contient des chemins de fichier en double.')
    }
    extractedPaths.add(target)

    if (entry.isDirectory) {
      await fs.mkdir(target, { recursive: true })
      continue
    }
    if (
      !Number.isSafeInteger(entry.header.size) ||
      entry.header.size < 0 ||
      totalBytes + entry.header.size > MAX_EXTRACTED_BYTES
    ) {
      throw new Error('Le paquet Open VSX dépasse la taille décompressée autorisée.')
    }
    const data = entry.getData()
    totalBytes += data.byteLength
    if (totalBytes > MAX_EXTRACTED_BYTES) {
      throw new Error('Le paquet Open VSX dépasse la taille décompressée autorisée.')
    }
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, data, { flag: 'wx', mode: 0o600 })
  }
}

export class OpenVsxService {
  private get roots(): { root: string; staging: string } {
    const root = path.join(app.getPath('userData'), 'open-vsx-extensions')
    return { root, staging: path.join(root, '.staging') }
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
    const match = OPEN_VSX_ID_PATTERN.exec(id.trim())
    if (!match) throw new Error('Identifiant Open VSX invalide.')
    const namespace = match[1]
    const name = match[2]
    const payload = await this.fetchJson(`${OPEN_VSX_API}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`)
    if (!isRecord(payload)) throw new Error('Détails Open VSX invalides.')

    const version = readString(payload.version)
    const downloadUrl = isRecord(payload.files) ? readString(payload.files.download) : readString(payload.downloadUrl)
    if (!VERSION_PATTERN.test(version) || !downloadUrl) {
      throw new Error('Cette extension ne fournit pas de version ou de fichier .vsix valide.')
    }

    const resolvedDownloadUrl = new URL(
      downloadUrl,
      'https://open-vsx.org'
    )
    if (resolvedDownloadUrl.protocol !== 'https:') {
      throw new Error('Le téléchargement Open VSX doit utiliser HTTPS.')
    }
    const response = await fetch(resolvedDownloadUrl, {
      headers: { 'User-Agent': 'Cami-IDE' },
      redirect: 'follow',
      signal: AbortSignal.timeout(120_000)
    })
    if (!response.ok) throw new Error(`Téléchargement Open VSX refusé (${response.status}).`)
    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PACKAGE_BYTES) {
      throw new Error('Le fichier .vsix dépasse 100 Mo.')
    }
    if (!response.body) throw new Error('Le téléchargement Open VSX est vide.')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let totalBytes = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > MAX_PACKAGE_BYTES) {
        await reader.cancel()
        throw new Error('Le fichier .vsix dépasse 100 Mo.')
      }
      chunks.push(value)
    }
    const bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), totalBytes)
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
      await extractArchiveSafely(archivePath, tempDirectory)

      const packagePath = path.join(tempDirectory, 'extension', 'package.json')
      const fallbackPackagePath = path.join(tempDirectory, 'package.json')
      let manifestSource = packagePath
      try {
        await fs.access(manifestSource)
      } catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') {
          throw error
        }
        manifestSource = fallbackPackagePath
      }

      const manifestStats = await fs.stat(manifestSource)
      if (!manifestStats.isFile() || manifestStats.size > MAX_MANIFEST_BYTES) {
        throw new Error('package.json Open VSX est invalide ou trop volumineux.')
      }
      const packageJson = JSON.parse(await fs.readFile(manifestSource, 'utf8')) as unknown
      if (!isRecord(packageJson)) throw new Error('package.json Open VSX invalide.')

      const manifest = await this.convertPackageManifest(
        namespace,
        name,
        version,
        packageJson,
        tempDirectory
      )
      await fs.writeFile(path.join(tempDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
      await fs.writeFile(
        path.join(tempDirectory, 'state.json'),
        JSON.stringify({ enabled: true, source: 'marketplace' }),
        'utf8'
      )
      await fs.rm(finalDirectory, { recursive: true, force: true })
      await fs.rename(tempDirectory, finalDirectory)

      return { manifest, enabled: true, source: 'marketplace' }
    } finally {
      await fs.rm(archivePath, { force: true })
      await fs.rm(tempDirectory, { recursive: true, force: true })
    }
  }

  private async convertPackageManifest(
    namespace: string,
    name: string,
    version: string,
    pkg: Record<string, unknown>,
    extensionDirectory: string
  ): Promise<ExtensionManifest> {
    const contributes = isRecord(pkg.contributes) ? pkg.contributes : {}
    const packageRoot = path.join(extensionDirectory, 'extension')
    const readThemeFile = async (relativePath: string): Promise<Record<string, unknown> | null> => {
      for (const basePath of [packageRoot, extensionDirectory]) {
        const candidate = safeArchiveTarget(basePath, relativePath)
        try {
          const stats = await fs.stat(candidate)
          if (!stats.isFile() || stats.size > MAX_MANIFEST_BYTES) continue
          const parsed: unknown = JSON.parse(await fs.readFile(candidate, 'utf8'))
          if (isRecord(parsed)) return parsed
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue
          if (error instanceof SyntaxError) continue
          throw error
        }
      }
      return null
    }
    const usedIds = new Set<string>()
    const claimId = (raw: string, prefix: string, index: number): string => {
      const base = normalizeContributionId(raw, `${prefix}-${index}`)
      let candidate = base
      let counter = 2
      while (usedIds.has(candidate)) {
        candidate = `${base.slice(0, 56)}-${counter}`
        counter += 1
      }
      usedIds.add(candidate)
      return candidate
    }
    const themes = (await Promise.all(readArray(contributes.themes).map(async (rawTheme, index) => {
      if (!isRecord(rawTheme)) return []
      const themePath = readString(rawTheme.path)
      if (!themePath) return []
      const rawId = readString(rawTheme.id) || `theme-${index}`
      const id = claimId(rawId, 'theme', index)
      const label = readString(rawTheme.label) || rawId
      const body = await readThemeFile(themePath)
      if (!body) return []
      const base = readString(rawTheme.uiTheme).includes('dark') ? 'vs-dark' as const : 'vs' as const
      const colors = isRecord(body.colors) ? body.colors : {}
      const rules = readArray(body.tokenColors).flatMap((rawRule) => {
        if (!isRecord(rawRule)) return []
        const scope = rawRule.scope
        const settings = isRecord(rawRule.settings) ? rawRule.settings : {}
        const foreground = readString(settings.foreground).replace('#', '').toLowerCase()
        if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(foreground)) return []
        const fontStyle = readString(settings.fontStyle)
        const validFontStyle = /^(?:italic|bold|underline|strikethrough)(?:\s+(?:italic|bold|underline|strikethrough))*$/.test(fontStyle)
          ? fontStyle
          : undefined
        const scopes = Array.isArray(scope)
          ? scope.map((value) => readString(value))
          : typeof scope === 'string'
            ? scope.split(',').map((value) => value.trim())
            : []
        return scopes
          .filter((token) => /^[\w.-]{1,64}$/.test(token))
          .map((token) => ({
            token,
            foreground: foreground.slice(0, 6),
            ...(validFontStyle ? { fontStyle: validFontStyle } : {})
          }))
      }).slice(0, 100)
      const monacoColors: Record<string, string> = {}
      let colorCount = 0
      for (const [key, value] of Object.entries(colors)) {
        if (colorCount >= 100) break
        if (
          /^[\w.-]{1,80}$/.test(key) &&
          typeof value === 'string' &&
          /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value)
        ) {
          monacoColors[key] = value
          colorCount += 1
        }
      }
      return [{ id, label: label.slice(0, 100), base, colors: monacoColors, rules }]
    }))).flat()

    const languages = readArray(contributes.languages).flatMap((rawLanguage, index) => {
      if (!isRecord(rawLanguage)) return []
      const rawId = readString(rawLanguage.id)
      if (!rawId) return []
      const id = claimId(rawId, 'lang', index).replace(/\./g, '-').slice(0, 32)
      const extensions = readArray(rawLanguage.extensions)
        .map((value) => readString(value))
        .filter((ext) => /^\.[a-z\d][a-z\d.-]{0,19}$/i.test(ext))
      if (extensions.length === 0) return []
      return [{
        id,
        extensions,
        aliases: readArray(rawLanguage.aliases).map((value) => readString(value)).filter(Boolean).slice(0, 20),
        keywords: []
      }]
    })

    const extensionPrefix = `cami-ext-${namespace}.${name}-`
    const grammars = readArray(contributes.grammars).flatMap((rawGrammar, index) => {
      if (!isRecord(rawGrammar)) return []
      const rawLanguage = readString(rawGrammar.language)
      const language = rawLanguage ? `${extensionPrefix}${rawLanguage}` : ''
      const scopeName = readString(rawGrammar.scopeName)
      const grammarPath = readString(rawGrammar.path)
      if (!language || !scopeName || !grammarPath) return []
      return [{ id: `grammar-${index}`, language, scopeName, path: grammarPath }]
    })

    const unsupportedFeatures = this.unsupportedFeatures(pkg, contributes)
    return {
      id: `${namespace}.${name}`,
      name: readString(pkg.displayName) || name,
      publisher: namespace,
      version,
      description: readString(pkg.description),
      ...(unsupportedFeatures.length > 0 ? { unsupportedFeatures } : {}),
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

  private unsupportedFeatures(
    pkg: Record<string, unknown>,
    contributes: Record<string, unknown>
  ): string[] {
    const unsupported = new Set<string>()
    if (typeof pkg.main === 'string' || typeof pkg.browser === 'string') {
      unsupported.add('Code d’extension (main/browser) : hôte JavaScript non pris en charge')
    }
    if (readArray(pkg.activationEvents).length > 0) {
      unsupported.add('Événements d’activation : hôte d’extension non pris en charge')
    }
    for (const key of Object.keys(contributes)) {
      if (!['themes', 'languages', 'grammars'].includes(key)) {
        unsupported.add(`Contribution « ${key} » non prise en charge`)
      }
    }
    return [...unsupported]
  }

  async uninstall(id: string): Promise<void> {
    const { root } = this.roots
    if (!OPEN_VSX_ID_PATTERN.test(id)) {
      throw new Error('Identifiant Open VSX invalide.')
    }
    let entries: string[]
    try {
      entries = await fs.readdir(root)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return
      throw error
    }
    const rootRealPath = await fs.realpath(root)
    for (const entry of entries.filter((name) => matchesInstalledFolder(name, id))) {
      const directory = path.join(root, entry)
      const realDirectory = await fs.realpath(directory)
      if (path.dirname(realDirectory) !== rootRealPath || realDirectory !== directory) {
        throw new Error('Le dossier Open VSX sort du répertoire d’extensions autorisé.')
      }
      await fs.rm(realDirectory, { recursive: true, force: false })
    }
  }

  async readGrammar(id: string, grammarPath: string): Promise<string> {
    if (!OPEN_VSX_ID_PATTERN.test(id)) {
      throw new Error('Identifiant Open VSX invalide.')
    }
    if (!grammarPath) throw new Error('Chemin de grammaire invalide.')
    const { root } = this.roots
    const entries = await fs.readdir(root)
    const directoryName = entries.find((entry) => matchesInstalledFolder(entry, id))
    if (!directoryName) throw new Error('Extension Open VSX non installée.')

    const directory = path.resolve(root, directoryName)
    const rootRealPath = await fs.realpath(root)
    const directoryRealPath = await fs.realpath(directory)
    if (path.dirname(directoryRealPath) !== rootRealPath || directoryRealPath !== directory) {
      throw new Error('Le dossier Open VSX sort du répertoire d’extensions autorisé.')
    }
    const candidates = ['extension', '.'].map((base) =>
      safeArchiveTarget(path.resolve(directory, base), grammarPath)
    )
    for (const candidate of candidates) {
      try {
        const realCandidate = await fs.realpath(candidate)
        if (
          realCandidate !== directoryRealPath &&
          !realCandidate.startsWith(`${directoryRealPath}${path.sep}`)
        ) {
          throw new Error('Le fichier de grammaire sort du répertoire de l’extension.')
        }
        const stats = await fs.stat(realCandidate)
        if (!stats.isFile() || stats.size > MAX_MANIFEST_BYTES) {
          throw new Error('Le fichier de grammaire est invalide ou trop volumineux.')
        }
        return await fs.readFile(realCandidate, 'utf8')
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue
        throw error
      }
    }
    throw new Error('Fichier de grammaire introuvable.')
  }

  async listInstalled(): Promise<InstalledExtension[]> {
    const { root } = this.roots
    let entries: string[]
    try {
      entries = await fs.readdir(root)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
      throw error
    }

    const installed: InstalledExtension[] = []
    const rootRealPath = await fs.realpath(root)
    for (const entry of entries) {
      if (entry === '.staging' || entry.includes('/') || entry.includes('\\')) continue
      const directory = path.join(root, entry)
      const stat = await fs.lstat(directory)
      if (!stat.isDirectory() || stat.isSymbolicLink()) continue
      const realDirectory = await fs.realpath(directory)
      if (path.dirname(realDirectory) !== rootRealPath || realDirectory !== directory) {
        throw new Error('Le dossier Open VSX sort du répertoire d’extensions autorisé.')
      }
      const [manifestText, stateText] = await Promise.all([
        fs.readFile(path.join(realDirectory, 'manifest.json'), 'utf8'),
        fs.readFile(path.join(realDirectory, 'state.json'), 'utf8')
      ])
      const manifest = parseExtensionManifest(JSON.parse(manifestText))
      const state: unknown = JSON.parse(stateText)
      if (!isRecord(state) || typeof state.enabled !== 'boolean') {
        throw new Error(`État Open VSX invalide pour ${manifest.id}.`)
      }
      if (entry !== `${manifest.id}-${manifest.version}`) continue
      installed.push({ manifest, enabled: state.enabled, source: 'marketplace' })
    }
    return installed.sort((left, right) => left.manifest.name.localeCompare(right.manifest.name))
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const { root } = this.roots
    if (!OPEN_VSX_ID_PATTERN.test(id)) throw new Error('Identifiant Open VSX invalide.')
    const entries = await fs.readdir(root)
    const directoryName = entries.find((entry) => matchesInstalledFolder(entry, id))
    if (!directoryName) throw new Error('Extension Open VSX non installée.')
    const directory = path.join(root, directoryName)
    const rootRealPath = await fs.realpath(root)
    const realDirectory = await fs.realpath(directory)
    if (path.dirname(realDirectory) !== rootRealPath || realDirectory !== directory) {
      throw new Error('Le dossier Open VSX sort du répertoire d’extensions autorisé.')
    }
    const statePath = path.join(realDirectory, 'state.json')
    const state = JSON.parse(await fs.readFile(statePath, 'utf8'))
    if (!isRecord(state)) throw new Error('État Open VSX invalide.')
    await fs.writeFile(statePath, JSON.stringify({ ...state, enabled }), 'utf8')
  }
}
