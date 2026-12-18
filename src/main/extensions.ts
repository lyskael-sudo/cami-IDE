import { app, dialog, type BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  parseExtensionManifest,
  type ExtensionManifest,
  type ExtensionMarketplace,
  type InstalledExtension,
  type MarketplaceExtension
} from '../extensions'

const REGISTRY_URL =
  'https://raw.githubusercontent.com/lyskael-sudo/ext-cami-IDE/main/registry.json'
const RAW_REPOSITORY_ROOT =
  'https://raw.githubusercontent.com/lyskael-sudo/ext-cami-IDE/main/'
const MAX_REGISTRY_BYTES = 1_000_000
const MAX_MANIFEST_BYTES = 256_000
const ID_PATTERN = /^[a-z0-9][a-z0-9.-]{1,63}$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const MANIFEST_PATH_PATTERN = /^extensions\/([a-z0-9][a-z0-9.-]{1,63})\/manifest\.json$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/i

interface RegistryEntry {
  id: string
  version: string
  description: string
  manifestPath: string
  sha256: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function fetchText(url: string, maximumBytes: number): Promise<string> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'Cami-IDE' },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000)
  })
  if (!response.ok) {
    throw new Error(`Le registre d’extensions a répondu ${response.status} (${response.statusText}).`)
  }
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    throw new Error('La réponse du registre d’extensions dépasse la taille autorisée.')
  }
  if (!response.body) throw new Error('Le registre d’extensions a renvoyé une réponse vide.')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    totalBytes += value.byteLength
    if (totalBytes > maximumBytes) {
      await reader.cancel()
      throw new Error('La réponse du registre d’extensions dépasse la taille autorisée.')
    }
    chunks.push(value)
  }
  const bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), totalBytes)
  return bytes.toString('utf8')
}

function parseRegistry(value: unknown): RegistryEntry[] {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.extensions)) {
    throw new Error('Le catalogue GitHub doit utiliser le format registry.json version 1.')
  }
  if (value.extensions.length > 500) {
    throw new Error('Le catalogue contient plus de 500 extensions.')
  }

  const ids = new Set<string>()
  return value.extensions.map((entry): RegistryEntry => {
    if (!isRecord(entry)) throw new Error('Une entrée du catalogue est invalide.')
    const { id, version, description, manifestPath, sha256 } = entry
    if (
      typeof id !== 'string' ||
      !ID_PATTERN.test(id) ||
      typeof version !== 'string' ||
      !VERSION_PATTERN.test(version) ||
      typeof description !== 'string' ||
      description.length > 500 ||
      typeof manifestPath !== 'string' ||
      !MANIFEST_PATH_PATTERN.test(manifestPath) ||
      manifestPath !== `extensions/${id}/manifest.json` ||
      typeof sha256 !== 'string' ||
      !SHA256_PATTERN.test(sha256) ||
      ids.has(id)
    ) {
      throw new Error('Une entrée du catalogue contient des métadonnées invalides ou dupliquées.')
    }
    ids.add(id)
    return { id, version, description, manifestPath, sha256 }
  })
}

export class ExtensionManager {
  private get extensionsDirectory(): string {
    return path.join(app.getPath('userData'), 'extensions')
  }

  private extensionDirectory(id: string): string {
    if (!ID_PATTERN.test(id)) throw new Error('Identifiant d’extension invalide.')
    return path.join(this.extensionsDirectory, id)
  }

  private async ensureExtensionDirectory(id: string): Promise<string> {
    const root = this.extensionsDirectory
    await fs.mkdir(root, { recursive: true })
    const rootRealPath = await fs.realpath(root)
    const directory = this.extensionDirectory(id)
    await fs.mkdir(directory, { recursive: true })
    const directoryRealPath = await fs.realpath(directory)
    if (path.dirname(directoryRealPath) !== rootRealPath || directoryRealPath !== path.resolve(directory)) {
      throw new Error('Le dossier d’installation de l’extension sort du répertoire autorisé.')
    }
    return directoryRealPath
  }

  async listInstalled(): Promise<InstalledExtension[]> {
    let entries
    try {
      entries = await fs.readdir(this.extensionsDirectory, { withFileTypes: true })
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }

    const installed: InstalledExtension[] = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !ID_PATTERN.test(entry.name)) continue
      const directory = this.extensionDirectory(entry.name)
      const realDirectory = await fs.realpath(directory)
      if (
        path.dirname(realDirectory) !== await fs.realpath(this.extensionsDirectory) ||
        realDirectory !== path.resolve(directory)
      ) continue
      const [manifestText, stateText] = await Promise.all([
        fs.readFile(path.join(realDirectory, 'manifest.json'), 'utf8'),
        fs.readFile(path.join(realDirectory, 'state.json'), 'utf8')
      ])
      const manifest = parseExtensionManifest(JSON.parse(manifestText))
      if (manifest.id !== entry.name) {
        throw new Error(`L’identifiant du manifeste ne correspond pas au dossier ${entry.name}.`)
      }
      const state: unknown = JSON.parse(stateText)
      if (!isRecord(state) || typeof state.enabled !== 'boolean') {
        throw new Error(`État invalide pour l’extension ${entry.name}.`)
      }
      if (state.source !== 'marketplace' && state.source !== 'local') {
        throw new Error(`Source d’installation invalide pour l’extension ${entry.name}.`)
      }
      installed.push({
        manifest,
        enabled: state.enabled,
        source: state.source
      })
    }
    return installed.sort((left, right) => left.manifest.name.localeCompare(right.manifest.name))
  }

  async getMarketplace(): Promise<ExtensionMarketplace> {
    const registryText = await fetchText(REGISTRY_URL, MAX_REGISTRY_BYTES)
    const records = parseRegistry(JSON.parse(registryText))
    const installed = new Map(
      (await this.listInstalled()).map((item) => [item.manifest.id, item.manifest.version])
    )
    const extensions: MarketplaceExtension[] = records.map((record) => {
      const installedVersion = installed.get(record.id) ?? null
      return {
        ...record,
        installed: installedVersion !== null,
        installedVersion
      }
    })
    return { registryUrl: REGISTRY_URL, extensions }
  }

  async installFromMarketplace(id: unknown): Promise<InstalledExtension> {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      throw new Error('Identifiant d’extension invalide.')
    }
    const marketplace = await this.getMarketplace()
    const entry = marketplace.extensions.find((extension) => extension.id === id)
    if (!entry) throw new Error('Cette extension n’existe pas dans le catalogue configuré.')

    const manifestText = await fetchText(
      new URL(entry.manifestPath, RAW_REPOSITORY_ROOT).toString(),
      MAX_MANIFEST_BYTES
    )
    if (Buffer.byteLength(manifestText, 'utf8') > MAX_MANIFEST_BYTES) {
      throw new Error('Le manifeste téléchargé dépasse la taille autorisée.')
    }
    const actualDigest = createHash('sha256').update(manifestText).digest('hex')
    if (actualDigest.toLowerCase() !== entry.sha256.toLowerCase()) {
      throw new Error('La vérification SHA-256 du manifeste a échoué; installation annulée.')
    }
    const manifest = parseExtensionManifest(JSON.parse(manifestText))
    if (manifest.id !== id || manifest.version !== entry.version) {
      throw new Error('Le manifeste téléchargé ne correspond pas au catalogue.')
    }
    return this.saveManifest(manifest, 'marketplace')
  }

  async installLocal(window: BrowserWindow): Promise<InstalledExtension | null> {
    const result = await dialog.showOpenDialog(window, {
      title: 'Installer une extension Cami',
      properties: ['openFile'],
      filters: [{ name: 'Manifeste Cami', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null

    const filePath = result.filePaths[0]
    const stats = await fs.stat(filePath)
    if (!stats.isFile() || stats.size > MAX_MANIFEST_BYTES) {
      throw new Error('Le manifeste doit être un fichier JSON de 256 Ko maximum.')
    }
    const manifest = parseExtensionManifest(JSON.parse(await fs.readFile(filePath, 'utf8')))
    return this.saveManifest(manifest, 'local')
  }

  async setEnabled(id: unknown, enabled: unknown): Promise<void> {
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || typeof enabled !== 'boolean') {
      throw new Error('Paramètres d’activation d’extension invalides.')
    }
    const directory = await this.existingExtensionDirectory(id)
    const statePath = path.join(directory, 'state.json')
    const current: unknown = JSON.parse(await fs.readFile(statePath, 'utf8'))
    if (!isRecord(current) || typeof current.source !== 'string') {
      throw new Error(`État invalide pour l’extension ${id}.`)
    }
    await this.atomicWrite(statePath, JSON.stringify({ ...current, enabled }))
  }

  async uninstall(id: unknown): Promise<void> {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      throw new Error('Identifiant d’extension invalide.')
    }
    const directory = await this.existingExtensionDirectory(id)
    await fs.rm(directory, { recursive: true, force: false })
  }

  private async saveManifest(
    manifest: ExtensionManifest,
    source: InstalledExtension['source']
  ): Promise<InstalledExtension> {
    const directory = await this.ensureExtensionDirectory(manifest.id)
    await this.atomicWrite(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2))
    await this.atomicWrite(
      path.join(directory, 'state.json'),
      JSON.stringify({ enabled: true, source })
    )
    return { manifest, enabled: true, source }
  }

  private async existingExtensionDirectory(id: string): Promise<string> {
    const directory = await fs.realpath(this.extensionDirectory(id))
    const root = await fs.realpath(this.extensionsDirectory)
    if (path.dirname(directory) !== root || directory !== path.resolve(this.extensionDirectory(id))) {
      throw new Error('Le dossier de l’extension sort du répertoire autorisé.')
    }
    return directory
  }

  private async atomicWrite(filePath: string, content: string): Promise<void> {
    const temporaryPath = `${filePath}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temporaryPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
      await fs.rename(temporaryPath, filePath)
    } catch (error) {
      await fs.rm(temporaryPath, { force: true })
      throw error
    }
  }
}
