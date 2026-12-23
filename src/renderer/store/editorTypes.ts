import type {
  FileContents,
  FileEntry,
  GitDiffData,
  GitRepositoryState,
  GitStatus,
  PanelView,
  WorkspaceInfo,
  WorkspaceTrustDecision,
  WorkspaceTrustInfo
} from '../../preload'

export type SidebarView =
  | 'explorer'
  | 'search'
  | 'git'
  | 'debug'
  | 'tasks'
  | 'outline'
  | 'gole'
  | 'extensions'
  | 'settings'

export type EditorPane = 'primary' | 'secondary'
export type FileDialogMode = 'create-file' | 'create-folder' | 'rename'

export type CommandPaletteMode =
  | 'files'
  | 'commands'
  | 'symbols'
  | 'workspace-symbols'
  | 'tasks'
  | 'debug'
  | 'files-side'

export type OutputLevel = 'info' | 'success' | 'warning' | 'error'

export interface EditorSettings {
  fontSize: number
  tabSize: number
  wordWrap: boolean
  minimap: boolean
  terminalFontSize: number
  fontLigatures: boolean
  bracketPairColorization: boolean
  stickyScroll: boolean
  lineNumbers: 'on' | 'relative' | 'off'
  theme: string
}

export interface OpenFile {
  path: string
  name: string
  content: string
  savedContent: string
  language: string
  encoding: FileContents['encoding']
  eol: FileContents['eol']
  isDirty: boolean
  lastSavedAt: number
}

export interface FileTreeNode extends FileEntry {
  children: FileTreeNode[] | null
  isExpanded: boolean
  isLoading: boolean
}

export interface CursorPosition {
  line: number
  column: number
  selectionLength: number
}

export interface RevealTarget {
  path: string
  line: number
  column: number
  nonce: number
  pane: EditorPane
}

export interface FileDialogState {
  mode: FileDialogMode
  parentPath: string
  targetPath: string | null
  initialValue: string
  value: string
  error: string | null
  isSubmitting: boolean
}

export interface OutputEntry {
  id: number
  timestamp: number
  level: OutputLevel
  message: string
}

export interface PersistedEditorSession {
  workspacePath: string
  openPaths: string[]
  activeFilePath: string | null
  secondaryFilePath: string | null
  splitOpen: boolean
  activePane: EditorPane
}

export interface EditorState {
  workspace: WorkspaceInfo | null
  workspaceTrust: WorkspaceTrustInfo | null
  workspaceTrustLoading: boolean
  workspaceTrustSaving: boolean
  workspaceTrustError: string | null
  tree: FileTreeNode[]
  treeLoading: boolean
  initialized: boolean
  openFiles: OpenFile[]
  activeFilePath: string | null
  secondaryFilePath: string | null
  splitOpen: boolean
  activePane: EditorPane
  sidebarView: SidebarView
  settingsPanelOpen: boolean
  sidebarOpen: boolean
  sidebarWidth: number
  panelOpen: boolean
  panelView: PanelView
  panelHeight: number
  commandPaletteOpen: boolean
  commandPaletteMode: CommandPaletteMode
  fileDialog: FileDialogState | null
  outputEntries: OutputEntry[]
  settings: EditorSettings
  cursor: CursorPosition
  gitStatus: GitStatus | null
  gitRepository: GitRepositoryState | null
  gitLoading: boolean
  gitBusy: boolean
  gitMessage: string
  gitError: string | null
  gitBranches: string[]
  gitDiff: GitDiffData | null
  gitDiffLoading: boolean
  error: string | null
  pendingReveal: RevealTarget | null
  searchFocusNonce: number
  initialize: () => Promise<void>
  openWorkspace: () => Promise<void>
  loadWorkspaceTrust: (workspacePath: string) => Promise<void>
  setWorkspaceTrust: (decision: WorkspaceTrustDecision) => Promise<void>
  refreshWorkspace: () => Promise<void>
  refreshAfterWorkspaceChange: () => Promise<void>
  toggleDirectory: (directoryPath: string) => Promise<void>
  openFile: (filePath: string, line?: number, column?: number) => Promise<void>
  activateFileInPane: (filePath: string, pane: EditorPane) => void
  setActivePane: (pane: EditorPane) => void
  toggleSplit: () => void
  closeSplit: () => void
  reorderOpenFiles: (sourcePath: string, targetPath: string) => void
  updateFileContent: (filePath: string, content: string) => void
  setActiveFileLanguage: (language: string) => void
  saveFile: (filePath: string) => Promise<boolean>
  saveActiveFile: () => Promise<boolean>
  saveAllFiles: () => Promise<boolean>
  closeFile: (filePath: string) => Promise<void>
  closeActiveFile: () => Promise<void>
  closeAllFiles: () => Promise<void>
  setSidebarView: (view: SidebarView) => void
  toggleSidebar: () => void
  setSidebarWidth: (width: number) => void
  setPanelHeight: (height: number) => void
  focusSearch: () => void
  setPanelOpen: (open: boolean) => void
  togglePanel: () => void
  setPanelView: (view: PanelView) => void
  toggleTerminal: () => void
  showPanel: (view: PanelView) => void
  openCommandPalette: (mode: CommandPaletteMode) => void
  closeCommandPalette: () => void
  openSettings: () => void
  closeSettings: () => void
  beginCreateFile: (parentPath: string) => void
  beginCreateFolder: (parentPath: string) => void
  beginRename: (targetPath: string) => void
  closeFileDialog: () => void
  updateFileDialogValue: (value: string) => void
  submitFileDialog: () => Promise<void>
  deleteEntry: (targetPath: string) => Promise<void>
  appendOutput: (level: OutputLevel, message: string) => void
  clearOutput: () => void
  setCursor: (cursor: CursorPosition) => void
  refreshGitStatus: () => Promise<void>
  setGitMessage: (message: string) => void
  stageGitPaths: (paths: string[]) => Promise<void>
  unstageGitPaths: (paths: string[]) => Promise<void>
  stageAllGitChanges: () => Promise<void>
  unstageAllGitChanges: () => Promise<void>
  commitGitChanges: () => Promise<boolean>
  loadGitBranches: () => Promise<void>
  checkoutGitBranch: (branch: string) => Promise<void>
  openGitDiff: (filePath: string, staged: boolean) => Promise<void>
  closeGitDiff: () => void
  clearReveal: () => void
  dismissError: () => void
  persistSession: () => void
  updateSettings: (settings: Partial<EditorSettings>) => void
  resetSettings: () => void
}

export const DEFAULT_SETTINGS: EditorSettings = {
  fontSize: 13,
  tabSize: 2,
  wordWrap: false,
  minimap: true,
  terminalFontSize: 13,
  fontLigatures: true,
  bracketPairColorization: true,
  stickyScroll: true,
  lineNumbers: 'on',
  theme: 'cami-dark'
}

export type EditorSetState = (
  partial:
    | Partial<EditorState>
    | ((state: EditorState) => Partial<EditorState> | EditorState)
) => void

export type EditorGetState = () => EditorState
