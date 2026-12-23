import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  screen,
  shell,
  type IpcMainInvokeEvent,
  type WebContents
} from 'electron'
import { promises as fs, watch, type Dirent, type FSWatcher } from 'node:fs'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import type { IPty } from 'node-pty'
import { isMenuCommand } from '../menuCommands'
import { GoleChatManager } from './goleChat'
import { registerGoleExtendedHandlers } from './goleIpcHandlers'
import { DEFAULT_GOLE_CODE_AGENT, DEFAULT_GOLE_OPENAI, isCodeProvider } from '../goleTypes'
import { ExtensionManager } from './extensions'
import { OpenVsxService } from './openVsxService'
import {
  BrowserPreviewManager
} from './browserPreview'
import type {
  CloseDialogAction,
  DebugBreakpointFile,
  DebugBreakpointInput,
  FileContents,
  FileEntry,
  GoleAIProvider,
  GoleBrowser,
  GolePreferences,
  GitStatus,
  QuickOpenFile,
  SearchMatch,
  SearchOptions,
  SearchResponse,
  TerminalCreateOptions,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalSession,
  WorkspaceChangeEvent,
  WorkspaceInfo,
  WorkspaceTrustDecision,
  WorkspaceTrustInfo,
  WriteFileResult
} from '../preload'
import { DebugManager } from './debug'
import {
  checkoutGitBranch,
  commitGitChanges,
  getGitErrorMessage,
  readGitBranches,
  readGitDiff,
  readGitRepositoryState,
  stageAllGitPaths,
  stageGitPaths,
  unstageAllGitPaths,
  unstageGitPaths
} from './git'
import { LspManager } from './lsp'
import { TaskManager } from './tasks'
import { WorkspaceAccessGate, type WorkspaceTrustStatus } from './workspaceAccess'
import { isPathInside, parseAbsolutePath, resolveWorkspaceTarget } from './workspacePaths'
import { initializeCompiledWorkspaceTemplates } from './workspaceTemplates'
import { WorkspaceTrustStore } from './workspaceTrust'

const MAX_TEXT_FILE_BYTES = 16 * 1024 * 1024
const MAX_IMAGE_FILE_BYTES = 16 * 1024 * 1024
const MAX_SEARCH_FILE_BYTES = 1_500_000
const MAX_SEARCH_RESULTS = 200
export { requireWorkspace, requireTrustedWorkspace, requireWritableWorkspace, parseWorkspaceFilePath, resolveExistingTarget, workspaceInfo, lastWorkspaceStatePath, readPersistedWorkspacePath, activateWorkspace, deactivateWorkspaceServices, chooseWorkspace, restoreLastWorkspace, currentWorkspace, readWorkspaceDirectory, parseEntryName, createWorkspaceEntry, renameWorkspaceEntry, deleteWorkspaceEntry, listWorkspaceFiles, readWorkspaceFile, writeWorkspaceFile, normalizeSearchOptions, searchWorkspace, golePreferencesPath, getGolePreferences, saveGolePreferences, getGoleSetup, getGoleCommand }
const MAX_SEARCH_FILES = 8_000
const MAX_QUICK_OPEN_FILES = 20_000
const MAX_TERMINAL_SESSIONS = 4
const MAX_TERMINAL_DATA_LENGTH = 1_048_576
const WORKSPACE_WATCH_DEBOUNCE_MS = 180
const TERMINAL_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const IGNORED_SEARCH_DIRECTORIES = new Set([
  '.git',
  '.cache',
  '.next',
  '.nuxt',
  '.turbo',
  'coverage',
  'dist',
  'dist-electron',
  'node_modules',
  'out',
  'release'
])

type WindowGetter = () => BrowserWindow | null

interface TerminalProcess {
  id: string
  owner: WebContents
  pty: IPty
}

/** Obtient Main Window. */
let getMainWindow: WindowGetter = () => null
let workspaceRoot: string | null = null
let workspaceTrustDecision: WorkspaceTrustStatus = 'untrusted'
let workspaceTrustStore: WorkspaceTrustStore | null = null
const dirtyCounts = new WeakMap<BrowserWindow, number>()
const terminals = new Map<string, TerminalProcess>()
const goleChatManager = new GoleChatManager()
const extensionManager = new ExtensionManager()
const openVsxService = new OpenVsxService()
const browserPreviewManager = new BrowserPreviewManager()
const watchedOwners = new Set<number>()
const registeredChannels = new Set<string>()
let nodePtyModule: Promise<typeof import('node-pty')> | null = null
let workspaceWatcher: FSWatcher | null = null
let workspaceWatchTimer: NodeJS.Timeout | null = null
let workspaceWatchRetryTimer: NodeJS.Timeout | null = null
let workspaceRevision = 0
let quickOpenCache: { root: string; files: QuickOpenFile[] } | null = null

/** Envoie send Main Window Event. */
function sendMainWindowEvent(channel: string, payload: unknown): void {
  const window = getMainWindow()
  if (window && !window.isDestroyed()) {
    sendToOwner(window.webContents, channel, payload)
  }
}

const taskManager = new TaskManager(sendToOwner)
const lspManager = new LspManager(sendMainWindowEvent)
const debugManager = new DebugManager((event) => {
  sendMainWindowEvent('debug:event', event)
})
const workspaceAccess = new WorkspaceAccessGate(
  () => workspaceRoot,
  () => workspaceTrustDecision
)

/** Enregistre register Handler. */
function registerHandler(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
): void {
  ipcMain.handle(channel, listener)
  registeredChannels.add(channel)
}

/** Implémente l’opération « assert Trusted Sender ». */
function assertTrustedSender(event: IpcMainInvokeEvent): BrowserWindow {
  const window = getMainWindow()
  if (!window || window.isDestroyed() || event.sender !== window.webContents) {
    throw new Error('IPC refusé : émetteur non autorisé.')
  }

  if (event.senderFrame !== event.sender.mainFrame) {
    throw new Error('IPC refusé : seuls les cadres principaux sont autorisés.')
  }

  const senderUrl = event.senderFrame?.url ?? ''
  const developmentUrl = process.env.VITE_DEV_SERVER_URL

  if (developmentUrl) {
    let expectedOrigin = ''

    try {
      expectedOrigin = new URL(developmentUrl).origin
    } catch {
      throw new Error('Configuration du serveur de développement invalide.')
    }

    let senderOrigin = ''

    try {
      senderOrigin = new URL(senderUrl).origin
    } catch {
      throw new Error('IPC refusé : origine invalide.')
    }

    if (senderOrigin !== expectedOrigin) {
      throw new Error('IPC refusé : origine non autorisée.')
    }
  } else if (!senderUrl.startsWith('file://')) {
    throw new Error('IPC refusé : origine non autorisée.')
  }

  return window
}

/** Implémente l’opération « require Workspace ». */
function requireWorkspace(): string {
  return workspaceAccess.requireWorkspace()
}

/** Obtient Workspace Trust Store. */
function getWorkspaceTrustStore(): WorkspaceTrustStore {
  workspaceTrustStore ??= new WorkspaceTrustStore(
    path.join(app.getPath('userData'), 'workspace-trust.json')
  )
  return workspaceTrustStore
}

/** Implémente l’opération « require Trusted Workspace ». */
function requireTrustedWorkspace(): string {
  return workspaceAccess.requireTrustedWorkspace()
}

/** Implémente l’opération « require Writable Workspace ». */
function requireWritableWorkspace(): string {
  return workspaceAccess.requireWritableWorkspace()
}

/** Analyse Workspace File Path. */
function parseWorkspaceFilePath(input: unknown, label: string): string {
  const root = requireWorkspace()
  const resolved = parseAbsolutePath(input, label)
  if (!isPathInside(root, resolved) || resolved === root) {
    throw new Error('Accès refusé : le chemin se trouve hors du dossier de travail.')
  }
  return resolved
}

/** Analyse Existing Workspace File Path. */
async function parseExistingWorkspaceFilePath(input: unknown, label: string): Promise<string> {
  const root = requireWorkspace()
  const resolved = await resolveWorkspaceTarget(root, input, label)
  if (resolved === root) {
    throw new Error('Accès refusé : le chemin se trouve hors du dossier de travail.')
  }
  return resolved
}

/** Analyse Optional Existing Workspace File Path. */
async function parseOptionalExistingWorkspaceFilePath(
  input: unknown,
  label: string
): Promise<string | null> {
  if (input === null || input === undefined) {
    return null
  }
  return parseExistingWorkspaceFilePath(input, label)
}

/** Analyse String Array. */
function parseStringArray(input: unknown, label: string, maximum: number): string[] {
  if (!Array.isArray(input) || input.length > maximum) {
    throw new Error(`${label} invalide.`)
  }

  return input.map((entry) => {
    if (typeof entry !== 'string' || entry.length === 0 || entry.length > 4_096 || entry.includes('\0')) {
      throw new Error(`${label} invalide.`)
    }
    return entry
  })
}

/** Analyse Breakpoint Files. */
function parseBreakpointFiles(input: unknown): DebugBreakpointFile[] {
  if (!Array.isArray(input) || input.length > 2_000) {
    throw new Error('Points d’arrêt invalides.')
  }
  return input as DebugBreakpointFile[]
}

/** Analyse Breakpoint Inputs. */
function parseBreakpointInputs(input: unknown): DebugBreakpointInput[] {
  if (!Array.isArray(input) || input.length > 2_000) {
    throw new Error('Points d’arrêt invalides.')
  }
  return input as DebugBreakpointInput[]
}

/** Analyse Integer. */
function parseInteger(input: unknown, label: string, minimum = 0): number {
  if (typeof input !== 'number' || !Number.isInteger(input) || input < minimum) {
    throw new Error(`${label} invalide.`)
  }
  return input
}

/** Résout Existing Target. */
async function resolveExistingTarget(input: unknown, label: string): Promise<string> {
  return resolveWorkspaceTarget(requireWorkspace(), input, label)
}

/** Implémente l’opération « workspace Info ». */
async function workspaceInfo(): Promise<WorkspaceInfo | null> {
  if (!workspaceRoot) {
    return null
  }

  return {
    path: workspaceRoot,
    name: path.basename(workspaceRoot)
  }
}

/** Implémente l’opération « last Workspace State Path ». */
function lastWorkspaceStatePath(): string {
  return path.join(app.getPath('userData'), 'last-workspace.json')
}

/** Implémente l’opération « invalidate Quick Open Cache ». */
function invalidateQuickOpenCache(): void {
  quickOpenCache = null
}

/** Implémente l’opération « persist Workspace Path ». */
async function persistWorkspacePath(root: string): Promise<void> {
  const statePath = lastWorkspaceStatePath()

  try {
    await fs.mkdir(path.dirname(statePath), { recursive: true })
    const temporaryPath = `${statePath}.${process.pid}.tmp`
    await fs.writeFile(temporaryPath, JSON.stringify({ path: root }), {
      encoding: 'utf8',
      mode: 0o600
    })
    await fs.rename(temporaryPath, statePath)
  } catch {
    // Session persistence is a convenience and must never block workspace access.
  }
}

/** Lit Persisted Workspace Path. */
async function readPersistedWorkspacePath(): Promise<string | null> {
  try {
    const rawState = await fs.readFile(lastWorkspaceStatePath(), 'utf8')
    const state = JSON.parse(rawState) as { path?: unknown }

    if (typeof state.path !== 'string' || !path.isAbsolute(state.path)) {
      return null
    }

    const realPath = await fs.realpath(state.path)
    const stats = await fs.stat(realPath)
    return stats.isDirectory() ? realPath : null
  } catch {
    return null
  }
}

/** Arrête Workspace Watcher. */
function stopWorkspaceWatcher(): void {
  if (workspaceWatchRetryTimer) {
    clearTimeout(workspaceWatchRetryTimer)
    workspaceWatchRetryTimer = null
  }

  if (workspaceWatchTimer) {
    clearTimeout(workspaceWatchTimer)
    workspaceWatchTimer = null
  }

  if (workspaceWatcher) {
    try {
      workspaceWatcher.close()
    } catch {
      // The watcher may already have been closed by the operating system.
    }
    workspaceWatcher = null
  }
}

/** Implémente l’opération « retry Workspace Watcher ». */
function retryWorkspaceWatcher(root: string): void {
  if (workspaceWatchRetryTimer || workspaceRoot !== root) {
    return
  }

  workspaceWatchRetryTimer = setTimeout(() => {
    workspaceWatchRetryTimer = null
    if (workspaceRoot === root) {
      startWorkspaceWatcher()
    }
  }, 2_000)
}

/** Démarre Workspace Watcher. */
function startWorkspaceWatcher(): void {
  stopWorkspaceWatcher()

  const root = workspaceRoot
  if (!root) {
    return
  }

  try {
    const watcher = watch(root, { recursive: true, persistent: false }, (_event, fileName) => {
      if (workspaceRoot !== root) {
        return
      }

      const relativeName = fileName ? fileName.toString() : ''
      if (relativeName) {
        const segments = relativeName.split(/[\\/]/)
        if (segments.some((segment) => IGNORED_SEARCH_DIRECTORIES.has(segment))) {
          return
        }
      }

      if (workspaceWatchTimer) {
        clearTimeout(workspaceWatchTimer)
      }

      workspaceWatchTimer = setTimeout(() => {
        workspaceWatchTimer = null
        if (workspaceRoot !== root) {
          return
        }

        invalidateQuickOpenCache()
        workspaceRevision += 1

        const window = getMainWindow()
        if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
          return
        }

        const payload: WorkspaceChangeEvent = { revision: workspaceRevision }
        window.webContents.send('workspace:changed', payload)
      }, WORKSPACE_WATCH_DEBOUNCE_MS)
    })

    watcher.on('error', (error) => {
      if (workspaceWatcher === watcher) {
        console.warn('[Cami] La surveillance du dossier a échoué ; nouvelle tentative :', error)
        watcher.close()
        workspaceWatcher = null
        retryWorkspaceWatcher(root)
      }
    })

    workspaceWatcher = watcher
  } catch (error) {
    workspaceWatcher = null
    console.warn('[Cami] Impossible de surveiller le dossier ; nouvelle tentative :', error)
    retryWorkspaceWatcher(root)
  }
}

/** Implémente l’opération « activate Workspace ». */
async function activateWorkspace(root: string): Promise<void> {
  const trustDecision = (await getWorkspaceTrustStore().getDecision(root)) ?? 'untrusted'
  if (workspaceRoot !== root) {
    goleChatManager.dispose()
    await browserPreviewManager.stopServer()
  }
  stopWorkspaceWatcher()
  disposeAllTerminals()
  invalidateQuickOpenCache()
  taskManager.stopAll()
  await debugManager.setWorkspace(root)
  lspManager.setWorkspace(root)
  workspaceRoot = root
  workspaceTrustDecision = trustDecision
  startWorkspaceWatcher()
  await persistWorkspacePath(root)
}

/** Implémente l’opération « deactivate Workspace Services ». */
async function deactivateWorkspaceServices(): Promise<void> {
  goleChatManager.dispose()
  await browserPreviewManager.stopServer()
  taskManager.stopAll()
  await debugManager.dispose()
  await lspManager.dispose()
}

/** Implémente l’opération « choose Workspace ». */
async function chooseWorkspace(window: BrowserWindow): Promise<WorkspaceInfo | null> {
  const result = await dialog.showOpenDialog(window, {
    title: 'Ouvrir un dossier de travail',
    buttonLabel: 'Ouvrir le dossier',
    properties: ['openDirectory']
  })

  const selectedPath = result.filePaths[0]
  if (result.canceled || !selectedPath) {
    return null
  }

  const realPath = await fs.realpath(selectedPath)
  const stats = await fs.stat(realPath)
  if (!stats.isDirectory()) {
    throw new Error('Le chemin sélectionné n’est pas un dossier.')
  }

  await activateWorkspace(realPath)

  return {
    path: realPath,
    name: path.basename(realPath)
  }
}

/** Implémente l’opération « restore Last Workspace ». */
async function restoreLastWorkspace(): Promise<WorkspaceInfo | null> {
  if (workspaceRoot) {
    return workspaceInfo()
  }

  const persistedPath = await readPersistedWorkspacePath()
  if (!persistedPath) {
    return null
  }

  await activateWorkspace(persistedPath)
  return workspaceInfo()
}

/** Implémente l’opération « current Workspace ». */
async function currentWorkspace(): Promise<WorkspaceInfo | null> {
  if (!workspaceRoot) {
    return null
  }

  try {
    const stats = await fs.stat(workspaceRoot)
    if (!stats.isDirectory()) {
      workspaceRoot = null
      workspaceTrustDecision = 'untrusted'
      stopWorkspaceWatcher()
      await deactivateWorkspaceServices()
      return null
    }

    return workspaceInfo()
  } catch {
    workspaceRoot = null
    workspaceTrustDecision = 'untrusted'
    stopWorkspaceWatcher()
    await deactivateWorkspaceServices()
    return null
  }
}

/** Lit Workspace Directory. */
async function readWorkspaceDirectory(input: unknown): Promise<FileEntry[]> {
  const root = requireWorkspace()
  let directory = root

  if (input !== undefined && input !== null) {
    directory = await resolveExistingTarget(input, 'Chemin du dossier')
    const stats = await fs.stat(directory)
    if (!stats.isDirectory()) {
      throw new Error('Le chemin demandé n’est pas un dossier.')
    }
  }

  const directoryEntries = await fs.readdir(directory, { withFileTypes: true })
  const resolvedEntries = await Promise.all(
    directoryEntries.map(async (entry: Dirent): Promise<FileEntry | null> => {
      const entryPath = path.join(directory, entry.name)

      if (entry.isSymbolicLink()) {
        try {
          const realPath = await fs.realpath(entryPath)
          if (!isPathInside(root, realPath)) {
            return null
          }

          const stats = await fs.stat(realPath)
          if (!stats.isDirectory() && !stats.isFile()) {
            return null
          }

          return {
            name: entry.name,
            path: entryPath,
            isDirectory: stats.isDirectory()
          }
        } catch {
          return null
        }
      }

      if (!entry.isDirectory() && !entry.isFile()) {
        return null
      }

      return {
        name: entry.name,
        path: entryPath,
        isDirectory: entry.isDirectory()
      }
    })
  )

  const entries = resolvedEntries.filter((entry): entry is FileEntry => entry !== null)
  entries.sort((left, right) => {
    if (left.isDirectory !== right.isDirectory) {
      return left.isDirectory ? -1 : 1
    }

    return left.name.localeCompare(right.name, undefined, {
      numeric: true,
      sensitivity: 'base'
    })
  })

  return entries
}

/** Analyse Entry Name. */
function parseEntryName(input: unknown): string {
  if (typeof input !== 'string') {
    throw new Error('Nom invalide.')
  }

  if (input.length === 0 || input.length > 255 || input.trim().length === 0) {
    throw new Error('Le nom doit contenir entre 1 et 255 caractères.')
  }

  if (input === '.' || input === '..' || /[\\/\0]/.test(input) || /[\u0000-\u001f\u007f]/.test(input)) {
    throw new Error('Le nom contient des caractères interdits.')
  }

  if (Buffer.byteLength(input, 'utf8') > 255) {
    throw new Error('Le nom est trop long.')
  }

  return input
}

/** Crée Workspace Entry. */
async function createWorkspaceEntry(
  parentInput: unknown,
  nameInput: unknown,
  isDirectory: boolean
): Promise<string> {
  const root = requireWorkspace()
  const parentPath = await resolveExistingTarget(parentInput, 'Dossier parent')
  const parentStats = await fs.stat(parentPath)

  if (!parentStats.isDirectory()) {
    throw new Error('Le dossier parent est invalide.')
  }

  const name = parseEntryName(nameInput)
  const targetPath = path.join(parentPath, name)
  if (!isPathInside(root, targetPath) || targetPath === root) {
    throw new Error('Accès refusé : le chemin se trouve hors du dossier de travail.')
  }

  try {
    await fs.lstat(targetPath)
    throw new Error('Un élément porte déjà ce nom.')
  } catch (error) {
    if (error instanceof Error && error.message === 'Un élément porte déjà ce nom.') {
      throw error
    }
  }

  if (isDirectory) {
    await fs.mkdir(targetPath)
  } else {
    await fs.writeFile(targetPath, '', { encoding: 'utf8', flag: 'wx' })
  }

  invalidateQuickOpenCache()
  return targetPath
}

/** Implémente l’opération « rename Workspace Entry ». */
async function renameWorkspaceEntry(input: unknown, newNameInput: unknown): Promise<string> {
  const root = requireWorkspace()
  const lexicalPath = parseAbsolutePath(input, 'Chemin de l’élément')

  if (!isPathInside(root, lexicalPath) || lexicalPath === root) {
    throw new Error('Accès refusé : le chemin se trouve hors du dossier de travail.')
  }

  const linkStats = await fs.lstat(lexicalPath)
  if (linkStats.isSymbolicLink()) {
    throw new Error('Les liens symboliques ne peuvent pas être renommés.')
  }

  const realPath = await resolveExistingTarget(lexicalPath, 'Chemin de l’élément')
  if (realPath === root) {
    throw new Error('Le dossier de travail ne peut pas être renommé.')
  }

  const name = parseEntryName(newNameInput)
  const targetPath = path.join(path.dirname(realPath), name)

  if (!isPathInside(root, targetPath)) {
    throw new Error('Accès refusé : le chemin se trouve hors du dossier de travail.')
  }

  if (targetPath === realPath) {
    return realPath
  }

  try {
    await fs.lstat(targetPath)
    throw new Error('Un élément porte déjà ce nom.')
  } catch (error) {
    if (error instanceof Error && error.message === 'Un élément porte déjà ce nom.') {
      throw error
    }
  }

  await fs.rename(realPath, targetPath)
  invalidateQuickOpenCache()
  return targetPath
}

/** Implémente l’opération « delete Workspace Entry ». */
async function deleteWorkspaceEntry(input: unknown): Promise<void> {
  const root = requireWorkspace()
  const lexicalPath = parseAbsolutePath(input, 'Chemin de l’élément')

  if (!isPathInside(root, lexicalPath) || lexicalPath === root) {
    throw new Error('Le dossier de travail ne peut pas être supprimé.')
  }

  const realPath = await resolveExistingTarget(lexicalPath, 'Chemin de l’élément')
  if (realPath === root) {
    throw new Error('Le dossier de travail ne peut pas être supprimé.')
  }

  await shell.trashItem(lexicalPath)
  invalidateQuickOpenCache()
}

/** Liste Workspace Files. */
async function listWorkspaceFiles(): Promise<QuickOpenFile[]> {
  const root = requireWorkspace()
  if (quickOpenCache?.root === root) {
    return quickOpenCache.files
  }

  const files: QuickOpenFile[] = []
  const directories: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }]

  while (directories.length > 0 && files.length < MAX_QUICK_OPEN_FILES) {
    const current = directories.pop()
    if (!current || current.depth > 32) {
      continue
    }

    let entries: Dirent[]
    try {
      entries = await fs.readdir(current.path, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (files.length >= MAX_QUICK_OPEN_FILES) {
        break
      }

      if (entry.isSymbolicLink() || !entry.isFile()) {
        continue
      }

      const entryPath = path.join(current.path, entry.name)
      files.push({
        path: entryPath,
        relativePath: path.relative(root, entryPath).split(path.sep).join('/')
      })
    }

    const childDirectories: Array<{ path: string; depth: number }> = []
    for (const entry of entries) {
      if (
        entry.isDirectory() &&
        !entry.isSymbolicLink() &&
        !IGNORED_SEARCH_DIRECTORIES.has(entry.name) &&
        current.depth < 32
      ) {
        childDirectories.push({
          path: path.join(current.path, entry.name),
          depth: current.depth + 1
        })
      }
    }

    for (let index = childDirectories.length - 1; index >= 0; index -= 1) {
      const directory = childDirectories[index]
      if (directory) {
        directories.push(directory)
      }
    }
  }

  files.sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath, undefined, {
      numeric: true,
      sensitivity: 'base'
    })
  )
  quickOpenCache = { root, files }
  return files
}

/** Lit Workspace File. */
async function readWorkspaceFile(input: unknown): Promise<FileContents> {
  const realPath = await resolveExistingTarget(input, 'Chemin du fichier')
  const stats = await fs.stat(realPath)

  if (!stats.isFile()) {
    throw new Error('Le chemin demandé n’est pas un fichier.')
  }

  if (stats.size > MAX_TEXT_FILE_BYTES) {
    throw new Error('Ce fichier dépasse la taille maximale supportée (16 Mo).')
  }

  const buffer = await fs.readFile(realPath)
  if (buffer.length > MAX_TEXT_FILE_BYTES) {
    throw new Error('Ce fichier dépasse la taille maximale supportée (16 Mo).')
  }

  if (buffer.subarray(0, 8_192).includes(0)) {
    throw new Error('Les fichiers binaires ne peuvent pas être ouverts dans l’éditeur.')
  }

  const content = buffer.toString('utf8')
  const hasBom =
    buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf

  return {
    path: realPath,
    content,
    encoding: hasBom ? 'UTF-8 with BOM' : 'UTF-8',
    eol: content.includes('\r\n') ? 'CRLF' : 'LF',
    size: buffer.length,
    mtimeMs: stats.mtimeMs
  }
}

/** Lit une image du workspace en validant son format avant de l’envoyer au renderer. */
async function readWorkspaceImage(input: unknown): Promise<{
  path: string
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'
  content: string
  encoding: 'base64' | 'utf8'
  size: number
  mtimeMs: number
}> {
  const realPath = await resolveExistingTarget(input, 'Chemin de l’image')
  const extension = path.extname(realPath).toLowerCase()
  const mimeTypes = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml'
  } as const
  const mimeType = mimeTypes[extension as keyof typeof mimeTypes]
  if (!mimeType) throw new Error('Format d’image non pris en charge.')

  const stats = await fs.stat(realPath)
  if (!stats.isFile() || stats.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error('L’image est invalide ou dépasse 16 Mo.')
  }
  const buffer = await fs.readFile(realPath)
  if (buffer.length > MAX_IMAGE_FILE_BYTES) {
    throw new Error('L’image dépasse 16 Mo.')
  }

  if (mimeType === 'image/svg+xml') {
    let content: string
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '')
    } catch (error) {
      throw new Error('Le document SVG n’est pas un texte UTF-8 valide.', { cause: error })
    }
    if (content.includes('\0')) throw new Error('Le document SVG est invalide.')
    return {
      path: realPath,
      mimeType,
      content,
      encoding: 'utf8',
      size: buffer.length,
      mtimeMs: stats.mtimeMs
    }
  }

  const validSignature =
    mimeType === 'image/png'
      ? buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mimeType === 'image/jpeg'
        ? buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
        : buffer.toString('ascii', 0, 4) === 'RIFF' &&
          buffer.toString('ascii', 8, 12) === 'WEBP'
  if (!validSignature) throw new Error('Le contenu ne correspond pas au format d’image annoncé.')

  return {
    path: realPath,
    mimeType,
    content: buffer.toString('base64'),
    encoding: 'base64',
    size: buffer.length,
    mtimeMs: stats.mtimeMs
  }
}

/** Écrit Workspace File. */
async function writeWorkspaceFile(input: unknown, content: unknown): Promise<WriteFileResult> {
  if (typeof content !== 'string') {
    throw new Error('Le contenu du fichier est invalide.')
  }

  const contentSize = Buffer.byteLength(content, 'utf8')
  if (contentSize > MAX_TEXT_FILE_BYTES) {
    throw new Error('Le contenu dépasse la taille maximale supportée (16 Mo).')
  }

  const realPath = await resolveExistingTarget(input, 'Chemin du fichier')
  const stats = await fs.stat(realPath)

  if (!stats.isFile()) {
    throw new Error('Impossible d’écrire dans un dossier.')
  }

  await fs.writeFile(realPath, content, { encoding: 'utf8' })
  const updatedStats = await fs.stat(realPath)

  return {
    size: contentSize,
    mtimeMs: updatedStats.mtimeMs
  }
}

/** Normalise Search Options. */
function normalizeSearchOptions(input: unknown): Required<SearchOptions> {
  if (input === undefined || input === null) {
    return { caseSensitive: false }
  }

  if (typeof input !== 'object') {
    throw new Error('Options de recherche invalides.')
  }

  const caseSensitive = (input as SearchOptions).caseSensitive
  if (caseSensitive !== undefined && typeof caseSensitive !== 'boolean') {
    throw new Error('L’option de sensibilité à la casse est invalide.')
  }

  return {
    caseSensitive: caseSensitive ?? false
  }
}

/** Implémente l’opération « search Workspace ». */
async function searchWorkspace(
  queryInput: unknown,
  optionsInput: unknown
): Promise<SearchResponse> {
  const root = requireWorkspace()

  if (typeof queryInput !== 'string') {
    throw new Error('La requête de recherche est invalide.')
  }

  if (queryInput.length === 0) {
    return { matches: [], truncated: false }
  }

  if (queryInput.length > 200) {
    throw new Error('La requête de recherche est trop longue (200 caractères maximum).')
  }

  const options = normalizeSearchOptions(optionsInput)
  const needle = options.caseSensitive ? queryInput : queryInput.toLocaleLowerCase()
  const matches: SearchMatch[] = []
  const directories: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }]
  let scannedFiles = 0
  let truncated = false

  while (directories.length > 0) {
    const current = directories.pop()
    if (!current) {
      break
    }

    if (current.depth > 32) {
      truncated = true
      continue
    }

    let entries: Dirent[]
    try {
      entries = await fs.readdir(current.path, { withFileTypes: true })
    } catch {
      continue
    }

    entries.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    const childDirectories: Array<{ path: string; depth: number }> = []

    for (const entry of entries) {
      if (matches.length >= MAX_SEARCH_RESULTS || scannedFiles >= MAX_SEARCH_FILES) {
        truncated = true
        break
      }

      if (entry.isSymbolicLink()) {
        continue
      }

      const entryPath = path.join(current.path, entry.name)

      if (entry.isDirectory()) {
        if (!IGNORED_SEARCH_DIRECTORIES.has(entry.name)) {
          childDirectories.push({
            path: entryPath,
            depth: current.depth + 1
          })
        }
        continue
      }

      if (!entry.isFile()) {
        continue
      }

      scannedFiles += 1

      try {
        const stats = await fs.stat(entryPath)
        if (stats.size > MAX_SEARCH_FILE_BYTES) {
          continue
        }

        const buffer = await fs.readFile(entryPath)
        if (buffer.subarray(0, 8_192).includes(0)) {
          continue
        }

        const lines = buffer.toString('utf8').split(/\r?\n/)
        for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
          const line = lines[lineIndex] ?? ''
          const haystack = options.caseSensitive ? line : line.toLocaleLowerCase()
          const matchIndex = haystack.indexOf(needle)

          if (matchIndex === -1) {
            continue
          }

          const snippetStart = Math.max(0, matchIndex - 60)
          const snippetEnd = Math.min(line.length, matchIndex + queryInput.length + 120)
          let preview = line.slice(snippetStart, snippetEnd).trim()
          if (snippetStart > 0) {
            preview = `…${preview}`
          }
          if (snippetEnd < line.length) {
            preview = `${preview}…`
          }

          matches.push({
            path: entryPath,
            relativePath: path.relative(root, entryPath).split(path.sep).join('/'),
            line: lineIndex + 1,
            column: matchIndex + 1,
            preview
          })

          if (matches.length >= MAX_SEARCH_RESULTS) {
            truncated = true
            break
          }
        }
      } catch {
        // An unreadable file must not interrupt a workspace-wide search.
      }
    }

    if (truncated) {
      break
    }

    for (let index = childDirectories.length - 1; index >= 0; index -= 1) {
      const directory = childDirectories[index]
      if (directory) {
        directories.push(directory)
      }
    }
  }

  return { matches, truncated }
}

/** Lit Git Status. */
async function readGitStatus(): Promise<GitStatus> {
  const root = requireWorkspace()
  const repository = await readGitRepositoryState(root)
  return {
    isRepository: repository.isRepository,
    branch: repository.branch,
    ahead: repository.ahead,
    behind: repository.behind,
    changes: repository.changes
  }
}

/** Implémente l’opération « reveal Path ». */
async function revealPath(input: unknown): Promise<void> {
  const realPath = await resolveExistingTarget(input, 'Chemin à révéler')
  const stats = await fs.stat(realPath)

  if (stats.isDirectory()) {
    const errorMessage = await shell.openPath(realPath)
    if (errorMessage) {
      throw new Error(errorMessage)
    }
    return
  }

  shell.showItemInFolder(realPath)
}

/** Envoie send To Owner. */
function sendToOwner(owner: WebContents, channel: string, payload: unknown): void {
  if (owner.isDestroyed()) {
    return
  }

  try {
    owner.send(channel, payload)
  } catch {
    // The renderer may be tearing down its window while a PTY is exiting.
  }
}

/** Implémente l’opération « load Node Pty ». */
function loadNodePty(): Promise<typeof import('node-pty')> {
  nodePtyModule ??= import('node-pty')
  return nodePtyModule
}

/** Obtient Shell Path. */
function getShellPath(): string {
  if (process.platform === 'win32') {
    return process.env.COMSPEC || 'powershell.exe'
  }

  if (process.env.SHELL && path.isAbsolute(process.env.SHELL)) {
    return process.env.SHELL
  }

  return process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'
}

/** Crée Terminal Environment. */
function createTerminalEnvironment(): Record<string, string> {
  const environment: Record<string, string> = {}

  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      environment[key] = value
    }
  }

  delete environment.ELECTRON_RUN_AS_NODE
  delete environment.ELECTRON_ENABLE_LOGGING
  delete environment.ELECTRON_NO_ATTACH_CONSOLE
  environment.TERM = 'xterm-256color'
  environment.COLORTERM = 'truecolor'
  environment.TERM_PROGRAM = 'Cami'

  return environment
}

/** Implémente l’opération « quote Posix Argument ». */
function quotePosixArgument(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

interface GoleSetup {
  workspace: string
  entry: string
  binary: string | null
  goleHome: string
}

const GOLE_BROWSERS: readonly GoleBrowser[] = [
  'cami-browser',
  'chromium',
  'firefox',
  'brave',
  'librewolf',
  'tor'
]
const GOLE_AI_PROVIDERS: readonly GoleAIProvider[] = [
  'deepseek',
  'gemini',
  'openai-compatible',
  'openrouter',
  'openai'
]
const DEFAULT_GOLE_OPENAI_COMPATIBLE = {
  baseUrl: 'http://localhost:11434/v1',
  apiKey: '',
  model: 'llama3.2'
}
const DEFAULT_GOLE_OPENROUTER = {
  baseUrl: 'https://openrouter.ai/api/v1',
  apiKey: '',
  model: 'qwen/qwen4-35b-a3b'
}

function isValidGoleApiPreferences(value: unknown): boolean {
  if (!value || typeof value !== 'object') {
    return false
  }
  const api = value as Record<string, unknown>
  return (
    typeof api.baseUrl === 'string' &&
    api.baseUrl.length <= 2_048 &&
    /^https?:\/\//i.test(api.baseUrl) &&
    typeof api.apiKey === 'string' &&
    api.apiKey.length <= 4_096 &&
    typeof api.model === 'string' &&
    api.model.length > 0 &&
    api.model.length <= 256
  )
}

/** Détermine si Gole Preferences. */
function isGolePreferences(value: unknown): value is GolePreferences {
  if (!value || typeof value !== 'object') {
    return false
  }
  const preferences = value as Record<string, unknown>
  if (
    !GOLE_BROWSERS.includes(preferences.browser as GoleBrowser) ||
    !GOLE_AI_PROVIDERS.includes(preferences.ai as GoleAIProvider)
  ) {
    return false
  }
  if (
    (preferences.mode !== undefined &&
      preferences.mode !== 'code' &&
      preferences.mode !== 'browser') ||
    (preferences.openaiCompatible !== undefined &&
      !isValidGoleApiPreferences(preferences.openaiCompatible)) ||
    (preferences.openrouter !== undefined &&
      !isValidGoleApiPreferences(preferences.openrouter)) ||
    (preferences.openai !== undefined &&
      !isValidGoleApiPreferences(preferences.openai))
  ) {
    return false
  }
  return true
}

/** Implémente l’opération « gole Preferences Path ». */
function golePreferencesPath(): string {
  return path.join(app.getPath('userData'), 'gole', 'preferences.json')
}

/** Obtient Gole Preferences. */
async function getGolePreferences(): Promise<GolePreferences> {
  let contents: string
  try {
    contents = await fs.readFile(golePreferencesPath(), 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return {
        mode: 'code',
        browser: 'cami-browser',
        ai: 'openai-compatible',
        openaiCompatible: { ...DEFAULT_GOLE_OPENAI_COMPATIBLE },
        openrouter: { ...DEFAULT_GOLE_OPENROUTER },
        openai: { ...DEFAULT_GOLE_OPENAI },
        codeAgent: { ...DEFAULT_GOLE_CODE_AGENT }
      }
    }
    throw error
  }

  let preferences: unknown
  try {
    preferences = JSON.parse(contents)
  } catch (error) {
    throw new Error(`Le fichier des préférences Gole est invalide : ${String(error)}`)
  }
  if (!isGolePreferences(preferences)) {
    throw new Error('Les préférences Gole contiennent un navigateur ou un fournisseur IA non pris en charge.')
  }
  if (!preferences.openaiCompatible) {
    preferences.openaiCompatible = { ...DEFAULT_GOLE_OPENAI_COMPATIBLE }
  }
  if (!preferences.openrouter) {
    preferences.openrouter = { ...DEFAULT_GOLE_OPENROUTER }
  }
  if (!preferences.openai) {
    preferences.openai = { ...DEFAULT_GOLE_OPENAI }
  }
  if (!preferences.codeAgent) {
    preferences.codeAgent = { ...DEFAULT_GOLE_CODE_AGENT }
  }
  if (!preferences.mode) {
    preferences.mode = isCodeProvider(preferences.ai) ? 'code' : 'browser'
  }
  return preferences
}

/** Implémente l’opération « save Gole Preferences ». */
async function saveGolePreferences(value: unknown): Promise<GolePreferences> {
  if (!isGolePreferences(value)) {
    throw new Error('Sélection de navigateur ou de fournisseur IA Gole invalide.')
  }
  const preferences = value
  const file = golePreferencesPath()
  await fs.mkdir(path.dirname(file), { recursive: true })
  const temporaryFile = `${file}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temporaryFile, `${JSON.stringify(preferences, null, 2)}\n`, 'utf8')
    if (process.platform !== 'win32') {
      await fs.chmod(temporaryFile, 0o600)
    }
    await fs.rename(temporaryFile, file)
  } catch (error) {
    await fs.rm(temporaryFile, { force: true })
    throw error
  }
  return preferences
}

/** Obtient Gole Setup. */
async function getGoleSetup(browser: GoleBrowser): Promise<GoleSetup> {
  if (browser === 'cami-browser' && process.platform !== 'linux') {
    throw new Error('L’intégration WebKit de Gole est actuellement disponible sous Linux.')
  }

  const workspace = requireWorkspace()
  const goleHome = path.join(app.getPath('userData'), 'gole')
  await fs.mkdir(goleHome, { recursive: true })
  const legacyGoleHome = path.join(os.homedir(), '.gole')
  if (legacyGoleHome !== goleHome) {
    try {
      await fs.cp(legacyGoleHome, goleHome, {
        recursive: true,
        force: false,
        errorOnExist: false
      })
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') {
        throw error
      }
    }
  }

  const entryCandidates = [
    process.env.CAMI_GOLE_ENTRY,
    app.isPackaged
      ? path.join(process.resourcesPath, 'gole/src/index.js')
      : path.resolve(app.getAppPath(), 'gole/src/index.js')
  ].filter((candidate): candidate is string => Boolean(candidate))
  let entry: string | null = null

  for (const candidate of entryCandidates) {
    if (!path.isAbsolute(candidate)) {
      throw new Error('CAMI_GOLE_ENTRY doit être un chemin absolu.')
    }

    try {
      const realPath = await fs.realpath(candidate)
      const stats = await fs.stat(realPath)
      if (stats.isFile()) {
        entry = realPath
        break
      }
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        (error.code !== 'ENOENT' && error.code !== 'ENOTDIR')
      ) {
        throw error
      }
    }
  }

  if (!entry) {
    throw new Error(
      'Gole est introuvable. Vérifiez le dossier cami/gole ou définissez CAMI_GOLE_ENTRY.'
    )
  }

  let binary: string | null = null
  if (browser === 'cami-browser') {
    binary = process.env.GOLE_WEBKIT_BINARY
      ? path.resolve(process.env.GOLE_WEBKIT_BINARY)
      : app.isPackaged
        ? path.join(process.resourcesPath, 'native/cami-webkit-browser')
        : path.resolve(app.getAppPath(), 'native/webkit-browser/build/cami-webkit-browser')
    try {
      await fs.access(binary)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new Error('Le navigateur Cami/WebKit natif est absent. Lancez install-cami-gole-deps.sh --npm-only.')
      }
      throw error
    }
  }

  return { workspace, entry, binary, goleHome }
}

/** Obtient Gole Command. */
async function getGoleCommand(): Promise<string> {
  const preferences = await getGolePreferences()
  const { workspace, entry, binary, goleHome } = await getGoleSetup(preferences.browser)
  const nodeExecutable = process.env.NODE?.trim() || process.execPath
  const useElectronNode = !process.env.NODE?.trim()
  return [
    ...(useElectronNode ? ['ELECTRON_RUN_AS_NODE=1'] : []),
    'CAMI_GOLE_HOME=' + quotePosixArgument(goleHome),
    ...(binary ? ['GOLE_WEBKIT_BINARY=' + quotePosixArgument(binary)] : []),
    quotePosixArgument(nodeExecutable),
    quotePosixArgument(entry),
    '--browser',
    quotePosixArgument(preferences.browser),
    '--ai',
    quotePosixArgument(preferences.ai),
    '--dir',
    quotePosixArgument(workspace),
    '--interactive'
  ].join(' ')
}

/** Obtient Companion Layout. */
function getCompanionLayout(window: BrowserWindow): {
  appBounds: { x: number; y: number; width: number; height: number }
  companionBounds: { x: number; y: number; width: number; height: number }
  restoreBounds: { x: number; y: number; width: number; height: number }
  restoreMaximized: boolean
} {
  const restoreMaximized = window.isMaximized()
  const parent = restoreMaximized ? window.getNormalBounds() : window.getBounds()
  const workArea = screen.getDisplayMatching(window.getBounds()).workArea
  let companionWidth = Math.min(
    workArea.width,
    720,
    Math.max(Math.min(420, workArea.width), Math.round(workArea.width * 0.38))
  )
  const minimumAppWidth = 900
  if (workArea.width - companionWidth < minimumAppWidth && workArea.width >= minimumAppWidth + 320) {
    companionWidth = workArea.width - minimumAppWidth
  }
  const height = Math.min(800, workArea.height)
  const rightSpace = workArea.x + workArea.width - (parent.x + parent.width)
  const leftSpace = parent.x - workArea.x
  const placeRight = rightSpace >= leftSpace
  const canFitSideBySide = workArea.width - companionWidth >= minimumAppWidth
  const appHeight = Math.min(parent.height, workArea.height)
  const appY = Math.min(Math.max(parent.y, workArea.y), workArea.y + workArea.height - appHeight)
  let appBounds = {
    x: parent.x,
    y: appY,
    width: parent.width,
    height: appHeight
  }
  let x: number

  if (canFitSideBySide) {
    appBounds = {
      ...appBounds,
      x: placeRight ? workArea.x : workArea.x + companionWidth,
      y: appY,
      width: workArea.width - companionWidth
    }
    x = placeRight ? appBounds.x + appBounds.width : workArea.x
  } else if (placeRight) {
    x = workArea.x + workArea.width - companionWidth
  } else {
    x = workArea.x
  }

  return {
    appBounds,
    companionBounds: {
      x,
      y: Math.min(Math.max(parent.y, workArea.y), workArea.y + workArea.height - height),
      width: companionWidth,
      height
    },
    restoreBounds: parent,
    restoreMaximized
  }
}

/** Valide Dimension. */
function validateDimension(value: unknown, minimum: number, maximum: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }

  return Math.min(maximum, Math.max(minimum, Math.floor(value)))
}

/** Valide Terminal Options. */
function validateTerminalOptions(input: unknown): TerminalCreateOptions {
  if (!input || typeof input !== 'object') {
    throw new Error('Paramètres du terminal invalides.')
  }

  const options = input as Partial<TerminalCreateOptions>
  if (typeof options.id !== 'string' || !TERMINAL_ID_PATTERN.test(options.id)) {
    throw new Error('Identifiant du terminal invalide.')
  }

  return {
    id: options.id,
    cols: validateDimension(options.cols, 2, 500, 80),
    rows: validateDimension(options.rows, 1, 200, 24)
  }
}

/** Implémente l’opération « watch Terminal Owner ». */
function watchTerminalOwner(owner: WebContents): void {
  if (watchedOwners.has(owner.id)) {
    return
  }

  watchedOwners.add(owner.id)
  owner.once('destroyed', () => {
    watchedOwners.delete(owner.id)
    disposeTerminalsForOwner(owner.id)
  })
}

/** Libère les ressources de dispose Terminals For Owner. */
function disposeTerminalsForOwner(ownerId: number): void {
  for (const [id, session] of terminals) {
    if (session.owner.id === ownerId) {
      terminals.delete(id)
      try {
        session.pty.kill()
      } catch {
        // The process may have exited between the iteration and the kill.
      }
    }
  }
}

/** Libère les ressources de dispose All Terminals. */
function disposeAllTerminals(): void {
  for (const [id, session] of terminals) {
    terminals.delete(id)
    try {
      session.pty.kill()
    } catch {
      // The process may have exited between the iteration and the kill.
    }
  }
}

/** Crée Terminal. */
async function createTerminal(
  event: IpcMainInvokeEvent,
  input: unknown
): Promise<TerminalSession> {
  const options = validateTerminalOptions(input)
  const owner = event.sender
  const ownerSessionCount = [...terminals.values()].filter(
    (session) => session.owner.id === owner.id
  ).length

  if (ownerSessionCount >= MAX_TERMINAL_SESSIONS) {
    throw new Error('Trop de sessions de terminal sont actives.')
  }

  if (terminals.has(options.id)) {
    throw new Error('Cette session de terminal existe déjà.')
  }

  const ptyModule = await loadNodePty()

  // Re-check after the asynchronous native module load. Concurrent create calls
  // would otherwise both pass the checks above and leak an untracked PTY.
  if (terminals.has(options.id)) {
    throw new Error('Cette session de terminal existe déjà.')
  }

  const currentOwnerSessionCount = [...terminals.values()].filter(
    (session) => session.owner.id === owner.id
  ).length
  if (currentOwnerSessionCount >= MAX_TERMINAL_SESSIONS) {
    throw new Error('Trop de sessions de terminal sont actives.')
  }

  const shellPath = getShellPath()
  const shellArgs =
    process.platform === 'win32' && /powershell(?:\.exe)?$/i.test(shellPath) ? ['-NoLogo'] : []
  const cwd = workspaceRoot ?? os.homedir()

  if (!cwd) {
    throw new Error('Impossible de déterminer le dossier de travail du terminal.')
  }

  const terminalProcess = ptyModule.spawn(shellPath, shellArgs, {
    name: 'xterm-256color',
    cols: options.cols,
    rows: options.rows,
    cwd,
    env: createTerminalEnvironment()
  })

  const session: TerminalProcess = {
    id: options.id,
    owner,
    pty: terminalProcess
  }
  terminals.set(options.id, session)
  watchTerminalOwner(owner)

  terminalProcess.onData((data) => {
    const payload: TerminalDataEvent = { id: options.id, data }
    sendToOwner(owner, 'terminal:data', payload)
  })

  terminalProcess.onExit(({ exitCode, signal }) => {
    terminals.delete(options.id)
    const payload: TerminalExitEvent = {
      id: options.id,
      exitCode,
      signal: signal ?? 0
    }
    sendToOwner(owner, 'terminal:exit', payload)
  })

  return {
    id: options.id,
    shell: path.basename(shellPath)
  }
}

/** Recherche Owned Terminal. */
function findOwnedTerminal(event: IpcMainInvokeEvent, input: unknown): TerminalProcess | null {
  if (typeof input !== 'string' || !TERMINAL_ID_PATTERN.test(input)) {
    throw new Error('Identifiant du terminal invalide.')
  }

  const session = terminals.get(input)
  if (!session || session.owner.id !== event.sender.id) {
    return null
  }

  return session
}

/** Ferme Dialog Action. */
function closeDialogAction(response: number): CloseDialogAction {
  if (response === 1) {
    return 'save'
  }

  if (response === 2) {
    return 'discard'
  }

  return 'cancel'
}

/** Implémente l’opération « confirm File Close ». */
async function confirmFileClose(
  window: BrowserWindow,
  fileName: unknown
): Promise<CloseDialogAction> {
  if (typeof fileName !== 'string' || fileName.length === 0 || fileName.length > 255) {
    throw new Error('Nom de fichier invalide.')
  }

  const result = await dialog.showMessageBox(window, {
    type: 'warning',
    buttons: ['Annuler', 'Enregistrer', 'Ne pas enregistrer'],
    defaultId: 1,
    cancelId: 0,
    noLink: true,
    title: 'Modifications non enregistrées',
    message: `Enregistrer les modifications de « ${fileName} » ?`,
    detail: 'Choisissez si les modifications doivent être enregistrées avant la fermeture.'
  })

  return closeDialogAction(result.response)
}

/** Implémente l’opération « confirm Workspace Change ». */
async function confirmWorkspaceChange(
  window: BrowserWindow,
  dirtyCountInput: unknown
): Promise<CloseDialogAction> {
  const dirtyCount =
    typeof dirtyCountInput === 'number' &&
    Number.isInteger(dirtyCountInput) &&
    dirtyCountInput >= 0 &&
    dirtyCountInput <= 10_000
      ? dirtyCountInput
      : 0

  const result = await dialog.showMessageBox(window, {
    type: 'warning',
    buttons: ['Annuler', 'Enregistrer et changer', 'Ne pas enregistrer'],
    defaultId: 1,
    cancelId: 0,
    noLink: true,
    title: 'Modifications non enregistrées',
    message: 'Enregistrer les modifications avant d’ouvrir un autre dossier ?',
    detail:
      dirtyCount > 0
        ? `${dirtyCount} fichier${dirtyCount > 1 ? 's sont modifiés' : ' est modifié'}.`
        : 'Le dossier actuel sera fermé.'
  })

  return closeDialogAction(result.response)
}

/** Implémente l’opération « confirm Delete ». */
async function confirmDelete(
  window: BrowserWindow,
  nameInput: unknown,
  hasDirtyFilesInput: unknown
): Promise<boolean> {
  if (typeof nameInput !== 'string' || nameInput.length === 0 || nameInput.length > 255) {
    throw new Error('Nom d’élément invalide.')
  }

  const hasDirtyFiles = hasDirtyFilesInput === true
  const result = await dialog.showMessageBox(window, {
    type: 'warning',
    buttons: ['Annuler', 'Déplacer dans la corbeille'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'Supprimer un élément',
    message: `Déplacer « ${nameInput} » dans la corbeille ?`,
    detail: hasDirtyFiles
      ? 'Cet élément contient des fichiers modifiés non enregistrés. Leurs modifications seront perdues.'
      : 'L’élément pourra être restauré depuis la corbeille du système.'
  })

  return result.response === 1
}

/**
 * Intercepts window closure while the renderer reports dirty files. The renderer
 * remains the source of truth for editor state, while the confirmation dialog is
 * intentionally native and cannot be overridden by page JavaScript.
 */
/** Implémente l’opération « guard Window Close ». */
export function guardWindowClose(window: BrowserWindow): void {
  const ownerId = window.webContents.id
  let closeConfirmed = false
  let promptOpen = false

  window.webContents.on('did-start-loading', () => {
    dirtyCounts.set(window, 0)
  })

  window.on('close', (event) => {
    const dirtyCount = dirtyCounts.get(window) ?? 0
    if (closeConfirmed || dirtyCount === 0) {
      return
    }

    event.preventDefault()
    if (promptOpen) {
      return
    }

    promptOpen = true
    void dialog
      .showMessageBox(window, {
        type: 'warning',
        buttons: ['Annuler', 'Enregistrer', 'Ne pas enregistrer'],
        defaultId: 1,
        cancelId: 0,
        noLink: true,
        title: 'Modifications non enregistrées',
        message: 'Enregistrer les modifications avant de fermer Cami ?',
        detail:
          dirtyCount > 1
            ? `${dirtyCount} fichiers modifiés sont en attente.`
            : 'Un fichier modifié est en attente.'
      })
      .then((result) => {
        promptOpen = false

        if (result.response === 1) {
          if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
            window.webContents.send('app:save-all-before-close')
          }
          return
        }

        if (result.response === 2) {
          closeConfirmed = true
          window.close()
        }
      })
      .catch(() => {
        promptOpen = false
      })
  })

  window.on('closed', () => {
    dirtyCounts.delete(window)
    disposeTerminalsForOwner(ownerId)
    taskManager.stopForOwner(ownerId)
    void debugManager.dispose()
    void lspManager.dispose()
  })
}

/** Enregistre register Ipc Handlers. */
export function registerIpcHandlers(windowGetter: WindowGetter): () => void {
  getMainWindow = windowGetter

  registerHandler('extensions:marketplace', (event) => {
    assertTrustedSender(event)
    return extensionManager.getMarketplace()
  })

  registerHandler('extensions:list-installed', (event) => {
    assertTrustedSender(event)
    return extensionManager.listInstalled()
  })

  registerHandler('extensions:install', async (event, id) => {
    assertTrustedSender(event)
    return extensionManager.installFromMarketplace(id)
  })

  registerHandler('extensions:install-local', (event) => {
    const window = assertTrustedSender(event)
    return extensionManager.installLocal(window)
  })

  registerHandler('extensions:set-enabled', (event, id, enabled) => {
    assertTrustedSender(event)
    return extensionManager.setEnabled(id, enabled)
  })

  registerHandler('extensions:uninstall', (event, id) => {
    assertTrustedSender(event)
    return extensionManager.uninstall(id)
  })

  registerHandler('open-vsx:search', (event, query) => {
    assertTrustedSender(event)
    if (typeof query !== 'string') throw new Error('Recherche Open VSX invalide.')
    return openVsxService.search(query)
  })

  registerHandler('open-vsx:install', async (event, id) => {
    assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant Open VSX invalide.')
    return openVsxService.install(id)
  })

  registerHandler('open-vsx:uninstall', async (event, id) => {
    assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant Open VSX invalide.')
    await openVsxService.uninstall(id)
  })

  registerHandler('open-vsx:list-installed', (event) => {
    assertTrustedSender(event)
    return openVsxService.listInstalled()
  })

  registerHandler('open-vsx:set-enabled', async (event, id, enabled) => {
    assertTrustedSender(event)
    if (typeof id !== 'string' || typeof enabled !== 'boolean') {
      throw new Error('Paramètres d’activation Open VSX invalides.')
    }
    await openVsxService.setEnabled(id, enabled)
  })

  registerHandler('open-vsx:read-grammar', (event, id, grammarPath) => {
    assertTrustedSender(event)
    if (typeof id !== 'string' || typeof grammarPath !== 'string') {
      throw new Error('Paramètres de grammaire invalides.')
    }
    return openVsxService.readGrammar(id, grammarPath)
  })

  registerHandler('menu:execute', (event, input) => {
    const window = assertTrustedSender(event)
    if (!isMenuCommand(input)) {
      throw new Error('Commande de menu invalide.')
    }

    if (input === 'show-about') {
      if (process.platform === 'darwin') {
        app.showAboutPanel()
        return
      }

      return dialog.showMessageBox(window, {
        type: 'info',
        title: 'À propos de Cami',
        message: 'Cami',
        detail: `Version ${app.getVersion()}\nElectron ${process.versions.electron}`
      })
    }

    window.webContents.send('menu:command', input)
  })

  registerHandler('window:minimize', (event) => {
    const window = assertTrustedSender(event)
    window.minimize()
  })

  registerHandler('window:toggle-maximize', (event) => {
    const window = assertTrustedSender(event)
    if (window.isMaximized()) {
      window.unmaximize()
    } else {
      window.maximize()
    }
    return window.isMaximized()
  })

  registerHandler('window:close', (event) => {
    const window = assertTrustedSender(event)
    window.close()
  })

  registerHandler('window:is-maximized', (event) => {
    const window = assertTrustedSender(event)
    return window.isMaximized()
  })

  registerHandler('workspace:open', async (event) => {
    const window = assertTrustedSender(event)
    return chooseWorkspace(window)
  })

  registerHandler('workspace:current', (event) => {
    assertTrustedSender(event)
    return currentWorkspace()
  })

  registerHandler('workspace:restore-last', async (event) => {
    assertTrustedSender(event)
    return restoreLastWorkspace()
  })

  registerHandler('workspace:trust-status', (event) => {
    assertTrustedSender(event)
    const root = requireWorkspace()
    // Return the current decision immediately - it's already set in main process state
    // If workspaceRoot is null (no workspace open), return 'untrusted'
    const decision = workspaceRoot ? workspaceTrustDecision : 'untrusted'
    return {
      workspacePath: root,
      decision
    } satisfies WorkspaceTrustInfo
  })

  registerHandler('workspace:set-trust', async (event, input) => {
    assertTrustedSender(event)
    if (input !== 'trusted' && input !== 'restricted') {
      throw new Error('Décision de confiance workspace invalide.')
    }

    const root = requireWorkspace()
    const decision: WorkspaceTrustDecision = input
    await getWorkspaceTrustStore().setDecision(root, decision)
    if (workspaceRoot !== root) {
      throw new Error('Le workspace a changé avant l’enregistrement de sa confiance.')
    }

    workspaceTrustDecision = decision
    if (decision === 'restricted') {
      taskManager.stopAll()
      goleChatManager.dispose()
      disposeAllTerminals()
      await debugManager.setWorkspace(root)
      await lspManager.dispose()
    } else {
      await debugManager.setWorkspace(root)
      lspManager.setWorkspace(root)
    }

    return {
      workspacePath: root,
      decision
    } satisfies WorkspaceTrustInfo
  })

  registerHandler('workspace:initialize-compiled-templates', async (event) => {
    assertTrustedSender(event)
    const root = requireWritableWorkspace()
    const result = await initializeCompiledWorkspaceTemplates(root)
    if (result.createdFiles.length > 0) {
      lspManager.reloadWorkspaceConfiguration()
    }
    return result
  })

  registerHandler('workspace:read-directory', async (event, input) => {
    assertTrustedSender(event)
    return readWorkspaceDirectory(input)
  })

  registerHandler('workspace:read-file', async (event, input) => {
    assertTrustedSender(event)
    return readWorkspaceFile(input)
  })

  registerHandler('workspace:read-image', async (event, input) => {
    assertTrustedSender(event)
    return readWorkspaceImage(input)
  })

  registerHandler('workspace:write-file', async (event, input, content) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    return writeWorkspaceFile(input, content)
  })

  registerHandler('workspace:search', async (event, query, options) => {
    assertTrustedSender(event)
    return searchWorkspace(query, options)
  })

  registerHandler('workspace:git-status', async (event) => {
    assertTrustedSender(event)
    return readGitStatus()
  })

  registerHandler('git:status', async (event) => {
    assertTrustedSender(event)
    return readGitRepositoryState(requireWorkspace())
  })

  registerHandler('git:diff', async (event, filePath, staged) => {
    assertTrustedSender(event)
    const targetPath = parseWorkspaceFilePath(filePath, 'Chemin du diff')
    if (typeof staged !== 'boolean') {
      throw new Error('Type de diff invalide.')
    }
    try {
      return await readGitDiff(requireWorkspace(), targetPath, staged)
    } catch (error) {
      throw new Error(getGitErrorMessage(error))
    }
  })

  registerHandler('git:stage', async (event, paths) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    const entries = parseStringArray(paths, 'Liste des fichiers', 1_000)
    try {
      await stageGitPaths(requireWorkspace(), entries)
    } catch (error) {
      throw new Error(getGitErrorMessage(error))
    }
  })

  registerHandler('git:unstage', async (event, paths) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    const entries = parseStringArray(paths, 'Liste des fichiers', 1_000)
    try {
      await unstageGitPaths(requireWorkspace(), entries)
    } catch (error) {
      throw new Error(getGitErrorMessage(error))
    }
  })

  registerHandler('git:stage-all', async (event) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    try {
      await stageAllGitPaths(requireWorkspace())
    } catch (error) {
      throw new Error(getGitErrorMessage(error))
    }
  })

  registerHandler('git:unstage-all', async (event) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    try {
      await unstageAllGitPaths(requireWorkspace())
    } catch (error) {
      throw new Error(getGitErrorMessage(error))
    }
  })

  registerHandler('git:commit', async (event, message) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    if (typeof message !== 'string' || message.length > 10_000 || message.includes('\0')) {
      throw new Error('Message de validation invalide.')
    }
    try {
      return await commitGitChanges(requireWorkspace(), message)
    } catch (error) {
      throw new Error(getGitErrorMessage(error))
    }
  })

  registerHandler('git:branches', async (event) => {
    assertTrustedSender(event)
    return readGitBranches(requireWorkspace())
  })

  registerHandler('git:checkout', async (event, branch) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    if (typeof branch !== 'string') {
      throw new Error('Nom de branche invalide.')
    }
    try {
      await checkoutGitBranch(requireWorkspace(), branch)
    } catch (error) {
      throw new Error(getGitErrorMessage(error))
    }
  })

  registerHandler('lsp:statuses', (event) => {
    assertTrustedSender(event)
    return lspManager.getStatuses()
  })

  registerHandler('lsp:ensure', async (event, languageId, filePath) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    const targetPath = await parseExistingWorkspaceFilePath(filePath, 'Chemin du document')
    if (typeof languageId !== 'string' || languageId.length === 0 || languageId.length > 64) {
      throw new Error('Langage du document invalide.')
    }
    return lspManager.ensure(languageId, targetPath)
  })

  registerHandler('lsp:did-open', async (event, filePath, languageId, version, text) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    const targetPath = await parseExistingWorkspaceFilePath(filePath, 'Chemin du document')
    if (
      typeof languageId !== 'string' ||
      languageId.length === 0 ||
      languageId.length > 64 ||
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      typeof text !== 'string' ||
      text.length > MAX_TEXT_FILE_BYTES
    ) {
      throw new Error('Document de langage invalide.')
    }
    lspManager.didOpen(targetPath, languageId, version, text)
  })

  registerHandler('lsp:did-change', async (event, filePath, version, text) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    const targetPath = await parseExistingWorkspaceFilePath(filePath, 'Chemin du document')
    if (
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      typeof text !== 'string' ||
      text.length > MAX_TEXT_FILE_BYTES
    ) {
      throw new Error('Document de langage invalide.')
    }
    lspManager.didChange(targetPath, version, text)
  })

  registerHandler('lsp:did-save', async (event, filePath) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    lspManager.didSave(await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'))
  })

  registerHandler('lsp:did-close', async (event, filePath) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    lspManager.didClose(await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'))
  })

  registerHandler('lsp:hover', async (event, filePath, position) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.hover(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'),
      position
    )
  })

  registerHandler('lsp:completion', async (event, filePath, position, triggerCharacter) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.completion(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'),
      position,
      triggerCharacter
    )
  })

  registerHandler('lsp:definition', async (event, filePath, position) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.definition(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'),
      position
    )
  })

  registerHandler('lsp:references', async (event, filePath, position) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.references(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'),
      position
    )
  })

  registerHandler('lsp:document-symbols', async (event, filePath) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.documentSymbols(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document')
    )
  })

  registerHandler('lsp:workspace-symbols', async (event, query) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.workspaceSymbols(typeof query === 'string' ? query.slice(0, 200) : '')
  })

  registerHandler('lsp:formatting', async (event, filePath, tabSize, insertSpaces) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.formatting(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'),
      typeof tabSize === 'number' ? tabSize : 2,
      insertSpaces === true
    )
  })

  registerHandler('lsp:rename', async (event, filePath, position, newName) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    if (typeof newName !== 'string' || newName.length === 0 || newName.length > 512) {
      throw new Error('Nouveau nom invalide.')
    }
    return lspManager.rename(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'),
      position,
      newName
    )
  })

  registerHandler('lsp:signature-help', async (event, filePath, position) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return lspManager.signatureHelp(
      await parseExistingWorkspaceFilePath(filePath, 'Chemin du document'),
      position
    )
  })

  registerHandler('tasks:list', async (event, activeFilePath) => {
    assertTrustedSender(event)
    return taskManager.list(
      requireWorkspace(),
      await parseOptionalExistingWorkspaceFilePath(activeFilePath, 'Fichier actif')
    )
  })

  registerHandler('tasks:run', async (event, taskId, activeFilePath) => {
    assertTrustedSender(event)
    if (typeof taskId !== 'string' || taskId.length === 0 || taskId.length > 4_096) {
      throw new Error('Identifiant de tâche invalide.')
    }
    return workspaceAccess.runTrusted(async (root) => {
      const activePath = await parseOptionalExistingWorkspaceFilePath(
        activeFilePath,
        'Fichier actif'
      )
      return taskManager.run(root, taskId, event.sender, activePath)
    })
  })

  registerHandler('tasks:run-file', async (event, filePath) => {
    assertTrustedSender(event)
    return workspaceAccess.runTrusted(async (root) => {
      const targetPath = await parseExistingWorkspaceFilePath(filePath, 'Fichier à exécuter')
      return taskManager.runFile(root, targetPath, event.sender)
    })
  })

  registerHandler('tasks:stop', (event, runId) => {
    assertTrustedSender(event)
    if (typeof runId !== 'string' || runId.length === 0 || runId.length > 128) {
      throw new Error('Identifiant d’exécution invalide.')
    }
    taskManager.stop(event.sender, runId)
  })

  registerHandler('debug:configurations', async (event, activeFilePath) => {
    assertTrustedSender(event)
    return debugManager.getConfigurations(
      await parseOptionalExistingWorkspaceFilePath(activeFilePath, 'Fichier actif')
    )
  })

  registerHandler('debug:start', async (event, configurationId, breakpoints, activeFilePath) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    if (
      typeof configurationId !== 'string' ||
      configurationId.length === 0 ||
      configurationId.length > 200
    ) {
      throw new Error('Configuration de débogage invalide.')
    }
    return debugManager.start(
      configurationId,
      parseBreakpointFiles(breakpoints),
      await parseOptionalExistingWorkspaceFilePath(activeFilePath, 'Fichier actif')
    )
  })

  registerHandler('debug:start-file', async (event, filePath, breakpoints) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return debugManager.startFile(
      await parseExistingWorkspaceFilePath(filePath, 'Fichier à déboguer'),
      parseBreakpointFiles(breakpoints)
    )
  })

  registerHandler('debug:stop', async (event) => {
    assertTrustedSender(event)
    await debugManager.stop()
  })

  registerHandler('debug:continue', async (event) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    await debugManager.continue()
  })

  registerHandler('debug:pause', async (event) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    await debugManager.pause()
  })

  registerHandler('debug:next', async (event) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    await debugManager.next()
  })

  registerHandler('debug:step-in', async (event) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    await debugManager.stepIn()
  })

  registerHandler('debug:step-out', async (event) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    await debugManager.stepOut()
  })

  registerHandler('debug:set-breakpoints', async (event, filePath, breakpoints) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return debugManager.setBreakpoints(
      await parseExistingWorkspaceFilePath(filePath, 'Fichier de point d’arrêt'),
      parseBreakpointInputs(breakpoints)
    )
  })

  registerHandler('debug:stack-trace', async (event) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return debugManager.stackTrace()
  })

  registerHandler('debug:scopes', async (event, frameId) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return debugManager.scopes(parseInteger(frameId, 'Identifiant de frame'))
  })

  registerHandler('debug:variables', async (event, reference) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return debugManager.variables(parseInteger(reference, 'Référence de variable', 1))
  })

  registerHandler('debug:evaluate', async (event, expression, frameId) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    if (typeof expression !== 'string' || expression.length > 32_000) {
      throw new Error('Expression de débogage invalide.')
    }
    const normalizedFrameId =
      frameId === null || frameId === undefined
        ? null
        : parseInteger(frameId, 'Identifiant de frame')
    return debugManager.evaluate(expression, normalizedFrameId)
  })

  registerHandler('workspace:reveal', async (event, input) => {
    assertTrustedSender(event)
    await revealPath(input)
  })

  registerHandler('workspace:list-files', async (event) => {
    assertTrustedSender(event)
    return listWorkspaceFiles()
  })

  registerHandler('workspace:create-file', async (event, parentPath, name) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    return createWorkspaceEntry(parentPath, name, false)
  })

  registerHandler('workspace:create-directory', async (event, parentPath, name) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    return createWorkspaceEntry(parentPath, name, true)
  })

  registerHandler('workspace:rename', async (event, targetPath, newName) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    return renameWorkspaceEntry(targetPath, newName)
  })

  registerHandler('workspace:delete', async (event, targetPath) => {
    assertTrustedSender(event)
    requireWritableWorkspace()
    await deleteWorkspaceEntry(targetPath)
  })

  registerHandler('dialog:confirm-file-close', async (event, fileName) => {
    const window = assertTrustedSender(event)
    return confirmFileClose(window, fileName)
  })

  registerHandler('dialog:confirm-workspace-change', async (event, dirtyCount) => {
    const window = assertTrustedSender(event)
    return confirmWorkspaceChange(window, dirtyCount)
  })

  registerHandler('dialog:confirm-delete', async (event, name, hasDirtyFiles) => {
    const window = assertTrustedSender(event)
    return confirmDelete(window, name, hasDirtyFiles)
  })

  registerHandler('app:set-dirty-count', (event, count) => {
    assertTrustedSender(event)
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 10_000) {
      throw new Error('Nombre de fichiers modifiés invalide.')
    }

    const window = BrowserWindow.fromWebContents(event.sender)
    if (window) {
      dirtyCounts.set(window, count)
    }
  })

  registerHandler('terminal:create', async (event, input) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    return createTerminal(event, input)
  })

  registerHandler('gole:command', (event) => {
    assertTrustedSender(event)
    return getGoleCommand()
  })

  registerHandler('gole:preferences:get', (event) => {
    assertTrustedSender(event)
    return getGolePreferences()
  })

  registerHandler('gole:preferences:set', async (event, preferences) => {
    assertTrustedSender(event)
    return saveGolePreferences(preferences)
  })

  registerGoleExtendedHandlers({
    registerHandler,
    assertTrustedSender,
    requireTrustedWorkspace,
    resolveExistingWorkspaceFile: parseExistingWorkspaceFilePath
  })

  registerHandler('gole-chat:send', async (event, text, preferences) => {
    const window = assertTrustedSender(event)
    requireTrustedWorkspace()
    if (!isGolePreferences(preferences)) {
      throw new Error('Sélection de navigateur ou de fournisseur IA Gole invalide.')
    }
    const workspace = requireWorkspace()
    const effectiveMode =
      preferences.mode ?? (isCodeProvider(preferences.ai) ? 'code' : 'browser')
    const setup = await getGoleSetup(
      effectiveMode === 'browser' ? preferences.browser : 'chromium'
    )
    const bridgePath = path.join(path.dirname(setup.entry), 'camiBridge.js')
    try {
      await fs.access(bridgePath)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new Error('Le pont de chat Cami est absent dans les sources de Gole.')
      }
      throw error
    }

    goleChatManager.send(
      window,
      workspace,
      bridgePath,
      effectiveMode === 'browser' ? setup.binary : null,
      setup.goleHome,
      { ...preferences, mode: effectiveMode },
      () =>
        effectiveMode === 'browser' && preferences.browser === 'cami-browser'
          ? getCompanionLayout(window)
          : null,
      text
    )
  })

  registerHandler('gole-chat:stop', (event) => {
    const window = assertTrustedSender(event)
    goleChatManager.stop(window.webContents)
  })

  registerHandler('gole-chat:new-session', (event) => {
    const window = assertTrustedSender(event)
    requireTrustedWorkspace()
    goleChatManager.newSession(window.webContents)
  })

  registerHandler('gole-chat:approve-tool', (event, approvalId, approved) => {
    const window = assertTrustedSender(event)
    if (
      typeof approvalId !== 'string' ||
      approvalId.length === 0 ||
      approvalId.length > 128 ||
      typeof approved !== 'boolean'
    ) {
      throw new Error('Réponse d’approbation Gole invalide.')
    }
    if (!goleChatManager.resolveToolApproval(window.webContents, approvalId, approved)) {
      throw new Error('Cette demande d’approbation Gole n’est plus en attente.')
    }
  })

  registerHandler('browser-preview:open', async (event, engine, url) => {
    const window = assertTrustedSender(event)
    if (engine !== 'chromium' && engine !== 'webkit') {
      throw new Error('Moteur de navigateur non pris en charge.')
    }
    const binary = process.env.GOLE_WEBKIT_BINARY
      ? path.resolve(process.env.GOLE_WEBKIT_BINARY)
      : app.isPackaged
        ? path.join(process.resourcesPath, 'native/cami-webkit-browser')
        : path.resolve(app.getAppPath(), 'native/webkit-browser/build/cami-webkit-browser')
    await browserPreviewManager.open(window, engine, url, binary)
  })

  registerHandler('browser-preview:navigate', (event, url) => {
    assertTrustedSender(event)
    return browserPreviewManager.navigate(url)
  })

  registerHandler('browser-preview:back', (event) => {
    assertTrustedSender(event)
    return browserPreviewManager.goBack()
  })

  registerHandler('browser-preview:forward', (event) => {
    assertTrustedSender(event)
    return browserPreviewManager.goForward()
  })

  registerHandler('browser-preview:reload', (event) => {
    assertTrustedSender(event)
    return browserPreviewManager.reload()
  })

  registerHandler('browser-preview:close', (event) => {
    assertTrustedSender(event)
    return browserPreviewManager.closeBrowser()
  })

  registerHandler('browser-preview:server-start', async (event, mode) => {
    const window = assertTrustedSender(event)
    requireTrustedWorkspace()
    if (mode !== 'static' && mode !== 'php') {
      throw new Error('Type de serveur Web non pris en charge.')
    }
    return browserPreviewManager.startServer(
      window.webContents,
      requireWorkspace(),
      mode
    )
  })

  registerHandler('browser-preview:server-stop', (event) => {
    assertTrustedSender(event)
    return browserPreviewManager.stopServer()
  })

  registerHandler('terminal:write', (event, id, data) => {
    assertTrustedSender(event)
    requireTrustedWorkspace()
    if (typeof data !== 'string' || data.length > MAX_TERMINAL_DATA_LENGTH) {
      throw new Error('Entrée terminal invalide.')
    }

    const session = findOwnedTerminal(event, id)
    session?.pty.write(data)
  })

  registerHandler('terminal:resize', (event, id, cols, rows) => {
    assertTrustedSender(event)
    const session = findOwnedTerminal(event, id)
    if (!session) {
      return
    }

    session.pty.resize(
      validateDimension(cols, 2, 500, 80),
      validateDimension(rows, 1, 200, 24)
    )
  })

  registerHandler('terminal:dispose', (event, id) => {
    assertTrustedSender(event)
    const session = findOwnedTerminal(event, id)
    if (!session) {
      return
    }

    terminals.delete(session.id)

    try {
      session.pty.kill()
    } catch {
      // The process may already have exited.
    }
  })

  return () => {
    for (const channel of registeredChannels) {
      ipcMain.removeHandler(channel)
    }
    registeredChannels.clear()
    stopWorkspaceWatcher()
    invalidateQuickOpenCache()
    disposeAllTerminals()
    goleChatManager.dispose()
    browserPreviewManager.dispose()
    workspaceRoot = null
  }
}
