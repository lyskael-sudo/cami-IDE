import type { FileContents, FileEntry } from '../../preload'
import type { ExtensionLanguageContribution } from '../../extensions'
import {
  DEFAULT_SETTINGS,
  type EditorPane,
  type EditorSettings,
  type FileTreeNode,
  type OpenFile,
  type PersistedEditorSession,
  type RevealTarget
} from './editorTypes'

export const SESSION_STORAGE_KEY = 'cami:editor-session'
export const MAX_RESTORED_FILES = 30
export const MAX_OUTPUT_ENTRIES = 500

export const LANGUAGES_BY_EXTENSION: Record<string, string> = {
  bash: 'shell',
  bat: 'bat',
  c: 'c',
  cc: 'cpp',
  cjs: 'javascript',
  clj: 'clojure',
  cljs: 'clojure',
  cmake: 'cmake',
  coffee: 'coffeescript',
  cpp: 'cpp',
  cs: 'csharp',
  css: 'css',
  cxx: 'cpp',
  dart: 'dart',
  diff: 'diff',
  dockerfile: 'dockerfile',
  elm: 'elm',
  env: 'ini',
  ex: 'elixir',
  exs: 'elixir',
  fs: 'fsharp',
  fsx: 'fsharp',
  go: 'go',
  gql: 'graphql',
  graphql: 'graphql',
  h: 'c',
  hh: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  hs: 'haskell',
  htm: 'html',
  html: 'html',
  ini: 'ini',
  java: 'java',
  js: 'javascript',
  json: 'json',
  jsonc: 'json',
  jsx: 'javascript',
  kt: 'kotlin',
  kts: 'kotlin',
  less: 'less',
  lua: 'lua',
  md: 'markdown',
  mdx: 'mdx',
  mjs: 'javascript',
  php: 'php',
  pl: 'perl',
  properties: 'ini',
  proto: 'protobuf',
  ps1: 'powershell',
  psm1: 'powershell',
  py: 'python',
  pyi: 'python',
  r: 'r',
  rb: 'ruby',
  rs: 'rust',
  sass: 'scss',
  scala: 'scala',
  svg: 'xml',
  scss: 'scss',
  sh: 'shell',
  sol: 'sol',
  sql: 'sql',
  svelte: 'html',
  swift: 'swift',
  tex: 'latex',
  toml: 'ini',
  ts: 'typescript',
  tsx: 'typescript',
  txt: 'plaintext',
  vue: 'html',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  zsh: 'shell'
}

export const SPECIAL_LANGUAGES: Record<string, string> = {
  '.bash_aliases': 'shell',
  '.bash_profile': 'shell',
  '.bashrc': 'shell',
  '.env': 'ini',
  '.gitignore': 'plaintext',
  '.npmrc': 'ini',
  '.prettierrc': 'json',
  '.profile': 'shell',
  '.zshrc': 'shell',
  'cmakelists.txt': 'cmake',
  'dockerfile': 'dockerfile',
  'gemfile': 'ruby',
  'makefile': 'makefile',
  'procfile': 'shell',
  'rakefile': 'ruby'
}

export const extensionLanguageMappings = new Map<string, string>()

const RASTER_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp'])
let revealNonce = 0

export function fileNameOf(filePath: string): string {
  const segments = filePath.split(/[\\/]/)
  return segments[segments.length - 1] || filePath
}

export function extensionOf(filePath: string): string {
  const name = fileNameOf(filePath).toLocaleLowerCase()
  const dotIndex = name.lastIndexOf('.')
  return dotIndex === -1 ? '' : name.slice(dotIndex + 1)
}

export function pathIsInside(parentPath: string, candidatePath: string): boolean {
  if (candidatePath === parentPath) return true
  if (!candidatePath.startsWith(parentPath)) return false
  const boundary = candidatePath.charAt(parentPath.length)
  return boundary === '/' || boundary === '\\'
}

export function activePathOf(state: {
  activeFilePath: string | null
  secondaryFilePath: string | null
  splitOpen: boolean
  activePane: EditorPane
}): string | null {
  return state.splitOpen && state.activePane === 'secondary'
    ? state.secondaryFilePath
    : state.activeFilePath
}

export function paneForOpenFile(state: {
  splitOpen: boolean
  activePane: EditorPane
}): EditorPane {
  return state.splitOpen && state.activePane === 'secondary' ? 'secondary' : 'primary'
}

export function isRasterImagePath(filePath: string): boolean {
  return RASTER_IMAGE_EXTENSIONS.has(extensionOf(filePath))
}

export function isSvgPath(filePath: string): boolean {
  return extensionOf(filePath) === 'svg'
}

/** Détecte le langage à partir du chemin et éventuellement du shebang. */
export function languageForPath(filePath: string, content?: string): string {
  const fileName = fileNameOf(filePath).toLocaleLowerCase()
  const specialLanguage = SPECIAL_LANGUAGES[fileName]
  if (specialLanguage) return specialLanguage

  const extension = extensionOf(filePath)
  const fromExtension =
    LANGUAGES_BY_EXTENSION[extension] ?? extensionLanguageMappings.get(extension)
  if (fromExtension) return fromExtension

  if (content) {
    const firstLine = content.split(/\r?\n/, 1)[0]?.trim() ?? ''
    if (firstLine.startsWith('#!')) {
      if (/\b(bash|sh|zsh|dash|ksh)\b/.test(firstLine)) return 'shell'
      if (/\bpython\d*\b/.test(firstLine)) return 'python'
      if (/\bnode\b/.test(firstLine)) return 'javascript'
      if (/\bruby\b/.test(firstLine)) return 'ruby'
      if (/\bphp\b/.test(firstLine)) return 'php'
      if (/\bperl\b/.test(firstLine)) return 'perl'
    }
  }

  return 'plaintext'
}

export function toOpenFile(filePath: string, file: FileContents): OpenFile {
  return {
    path: filePath,
    name: fileNameOf(filePath),
    content: file.content,
    savedContent: file.content,
    language: languageForPath(filePath, file.content),
    encoding: file.encoding,
    eol: file.eol,
    isDirty: false,
    lastSavedAt: file.mtimeMs
  }
}

export async function loadOpenFile(filePath: string): Promise<OpenFile> {
  if (isRasterImagePath(filePath)) {
    const image = await window.electronAPI.workspace.readImage(filePath)
    return {
      path: image.path || filePath,
      name: fileNameOf(filePath),
      content: '',
      savedContent: '',
      language: 'plaintext',
      encoding: 'UTF-8',
      eol: 'LF',
      isDirty: false,
      lastSavedAt: image.mtimeMs
    }
  }
  const file = await window.electronAPI.workspace.readFile(filePath)
  return toOpenFile(file.path, file)
}

export function applyExtensionLanguageMappings(
  languages: Array<{ languageId: string; contribution: ExtensionLanguageContribution }>
): void {
  extensionLanguageMappings.clear()
  const resolvedExtensions = new Map<string, string | null>()
  for (const { languageId, contribution } of languages) {
    for (const extension of contribution.extensions) {
      const normalized = extension.slice(1).toLocaleLowerCase()
      if (!(normalized in LANGUAGES_BY_EXTENSION)) {
        const existing = resolvedExtensions.get(normalized)
        resolvedExtensions.set(
          normalized,
          existing === undefined || existing === languageId ? languageId : null
        )
      }
    }
  }
  for (const [extension, languageId] of resolvedExtensions) {
    if (languageId) extensionLanguageMappings.set(extension, languageId)
  }
}

export function supportedLanguagesSet(): Set<string> {
  return new Set([
    'plaintext',
    ...Object.values(LANGUAGES_BY_EXTENSION),
    ...Object.values(SPECIAL_LANGUAGES),
    ...extensionLanguageMappings.values()
  ])
}

export function readPersistedSession(): PersistedEditorSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedEditorSession>
    if (
      typeof parsed.workspacePath !== 'string' ||
      !Array.isArray(parsed.openPaths) ||
      !parsed.openPaths.every((entry) => typeof entry === 'string')
    ) {
      return null
    }
    return {
      workspacePath: parsed.workspacePath,
      openPaths: [...new Set(parsed.openPaths)].slice(0, MAX_RESTORED_FILES),
      activeFilePath: typeof parsed.activeFilePath === 'string' ? parsed.activeFilePath : null,
      secondaryFilePath:
        typeof parsed.secondaryFilePath === 'string' ? parsed.secondaryFilePath : null,
      splitOpen: parsed.splitOpen === true,
      activePane: parsed.activePane === 'secondary' ? 'secondary' : 'primary'
    }
  } catch {
    return null
  }
}

export function getErrorMessage(error: unknown): string {
  const rawMessage = error instanceof Error ? error.message : String(error)
  return rawMessage.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
}

export function toTreeNodes(entries: FileEntry[]): FileTreeNode[] {
  return entries.map((entry) => ({
    ...entry,
    children: null,
    isExpanded: false,
    isLoading: false
  }))
}

export async function buildTreeWithExpansion(
  entries: FileEntry[],
  previousNodes: FileTreeNode[]
): Promise<FileTreeNode[]> {
  const previousByPath = new Map(previousNodes.map((node) => [node.path, node]))
  return Promise.all(
    entries.map(async (entry): Promise<FileTreeNode> => {
      const previous = previousByPath.get(entry.path)
      const node: FileTreeNode = {
        ...entry,
        children: null,
        isExpanded: previous?.isExpanded ?? false,
        isLoading: false
      }
      if (entry.isDirectory && previous?.isExpanded) {
        try {
          const childEntries = await window.electronAPI.workspace.readDirectory(entry.path)
          node.children = await buildTreeWithExpansion(childEntries, previous.children ?? [])
        } catch {
          node.isExpanded = false
        }
      }
      return node
    })
  )
}

export function updateTreeNode(
  nodes: FileTreeNode[],
  targetPath: string,
  updater: (node: FileTreeNode) => FileTreeNode
): FileTreeNode[] {
  return nodes.map((node) => {
    if (node.path === targetPath) return updater(node)
    if (!node.children) return node
    const children = updateTreeNode(node.children, targetPath, updater)
    return children === node.children ? node : { ...node, children }
  })
}

export function findTreeNode(nodes: FileTreeNode[], targetPath: string): FileTreeNode | null {
  for (const node of nodes) {
    if (node.path === targetPath) return node
    if (node.children) {
      const match = findTreeNode(node.children, targetPath)
      if (match) return match
    }
  }
  return null
}

export function makeRevealTarget(
  filePath: string,
  line: number,
  column: number,
  pane: EditorPane
): RevealTarget {
  revealNonce += 1
  return {
    path: filePath,
    line: Math.max(1, line),
    column: Math.max(1, column),
    nonce: revealNonce,
    pane
  }
}

export function clampSetting(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, Math.round(value)))
}

export function normalizeSettings(input: unknown): EditorSettings {
  const candidate =
    input && typeof input === 'object'
      ? (input as Partial<Record<keyof EditorSettings, unknown>>)
      : {}
  return {
    fontSize:
      typeof candidate.fontSize === 'number' && Number.isFinite(candidate.fontSize)
        ? clampSetting(candidate.fontSize, 10, 24)
        : DEFAULT_SETTINGS.fontSize,
    terminalFontSize:
      typeof candidate.terminalFontSize === 'number' && Number.isFinite(candidate.terminalFontSize)
        ? clampSetting(candidate.terminalFontSize, 10, 22)
        : DEFAULT_SETTINGS.terminalFontSize,
    tabSize:
      typeof candidate.tabSize === 'number' && [2, 4, 8].includes(candidate.tabSize)
        ? candidate.tabSize
        : DEFAULT_SETTINGS.tabSize,
    theme:
      typeof candidate.theme === 'string' && candidate.theme.length > 0
        ? candidate.theme
        : DEFAULT_SETTINGS.theme,
    wordWrap:
      typeof candidate.wordWrap === 'boolean' ? candidate.wordWrap : DEFAULT_SETTINGS.wordWrap,
    minimap:
      typeof candidate.minimap === 'boolean' ? candidate.minimap : DEFAULT_SETTINGS.minimap,
    fontLigatures:
      typeof candidate.fontLigatures === 'boolean'
        ? candidate.fontLigatures
        : DEFAULT_SETTINGS.fontLigatures,
    bracketPairColorization:
      typeof candidate.bracketPairColorization === 'boolean'
        ? candidate.bracketPairColorization
        : DEFAULT_SETTINGS.bracketPairColorization,
    stickyScroll:
      typeof candidate.stickyScroll === 'boolean'
        ? candidate.stickyScroll
        : DEFAULT_SETTINGS.stickyScroll,
    lineNumbers:
      candidate.lineNumbers === 'on' ||
      candidate.lineNumbers === 'relative' ||
      candidate.lineNumbers === 'off'
        ? candidate.lineNumbers
        : DEFAULT_SETTINGS.lineNumbers
  }
}
