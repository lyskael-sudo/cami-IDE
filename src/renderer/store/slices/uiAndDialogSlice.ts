import type { PanelView } from '../../../preload'
import {
  DEFAULT_SETTINGS,
  type CommandPaletteMode,
  type CursorPosition,
  type EditorGetState,
  type EditorSetState,
  type EditorSettings,
  type OutputEntry,
  type OutputLevel,
  type PersistedEditorSession,
  type SidebarView
} from '../editorTypes'
import {
  fileNameOf,
  findTreeNode,
  getErrorMessage,
  languageForPath,
  MAX_OUTPUT_ENTRIES,
  normalizeSettings,
  pathIsInside,
  SESSION_STORAGE_KEY
} from '../editorHelpers'

let outputSequence = 0

export function createUiAndDialogSlice(set: EditorSetState, get: EditorGetState) {
  return {
    setSidebarView: (view: SidebarView) => set({ sidebarView: view, sidebarOpen: true }),
    toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
    setSidebarWidth: (width: number) =>
      set({ sidebarWidth: Math.max(180, Math.min(480, Math.round(width))) }),
    setPanelHeight: (height: number) =>
      set({ panelHeight: Math.max(160, Math.min(600, Math.round(height))) }),
    focusSearch: () =>
      set((state) => ({
        sidebarView: 'search',
        sidebarOpen: true,
        searchFocusNonce: state.searchFocusNonce + 1
      })),
    setPanelOpen: (open: boolean) => set({ panelOpen: open }),
    openSettings: () => set({ sidebarView: 'settings', sidebarOpen: true, settingsPanelOpen: false }),
    closeSettings: () => set({ settingsPanelOpen: false }),
    togglePanel: () => set((state) => ({ panelOpen: !state.panelOpen })),
    setPanelView: (view: PanelView) => set({ panelView: view, panelOpen: true }),
    toggleTerminal: () =>
      set((state) =>
        state.panelOpen && state.panelView === 'terminal'
          ? { panelOpen: false }
          : { panelOpen: true, panelView: 'terminal' }
      ),
    showPanel: (view: PanelView) =>
      set((state) => ({
        panelOpen: true,
        panelView: view,
        panelHeight: view === 'web-preview' && state.panelHeight < 360 ? 420 : state.panelHeight
      })),
    openCommandPalette: (mode: CommandPaletteMode) =>
      set({ commandPaletteOpen: true, commandPaletteMode: mode }),
    closeCommandPalette: () => {
      if (get().commandPaletteOpen) set({ commandPaletteOpen: false })
    },

    beginCreateFile: (parentPath: string) => {
      if (!get().workspace) return
      set({
        fileDialog: {
          mode: 'create-file',
          parentPath,
          targetPath: null,
          initialValue: '',
          value: '',
          error: null,
          isSubmitting: false
        }
      })
    },
    beginCreateFolder: (parentPath: string) => {
      if (!get().workspace) return
      set({
        fileDialog: {
          mode: 'create-folder',
          parentPath,
          targetPath: null,
          initialValue: '',
          value: '',
          error: null,
          isSubmitting: false
        }
      })
    },
    beginRename: (targetPath: string) => {
      const node = findTreeNode(get().tree, targetPath)
      const name = node?.name ?? fileNameOf(targetPath)
      set({
        fileDialog: {
          mode: 'rename',
          parentPath: targetPath,
          targetPath,
          initialValue: name,
          value: name,
          error: null,
          isSubmitting: false
        }
      })
    },
    closeFileDialog: () => {
      const dialog = get().fileDialog
      if (dialog && !dialog.isSubmitting) set({ fileDialog: null })
    },
    updateFileDialogValue: (value: string) =>
      set((state) =>
        state.fileDialog ? { fileDialog: { ...state.fileDialog, value, error: null } } : state
      ),

    submitFileDialog: async () => {
      const dialog = get().fileDialog
      if (!dialog || dialog.isSubmitting) return
      const name = dialog.value.trim()
      if (!name) {
        set({ fileDialog: { ...dialog, error: 'Saisissez un nom.' } })
        return
      }
      set({ fileDialog: { ...dialog, value: name, isSubmitting: true, error: null } })

      try {
        let resultPath: string
        if (dialog.mode === 'rename') {
          if (!dialog.targetPath) throw new Error('Élément à renommer introuvable.')
          const oldPath = dialog.targetPath
          resultPath = await window.electronAPI.workspace.rename(oldPath, name)
          set((state) => {
            const remap = (candidate: string): string =>
              pathIsInside(oldPath, candidate)
                ? `${resultPath}${candidate.slice(oldPath.length)}`
                : candidate
            return {
              openFiles: state.openFiles.map((file) => {
                const mappedPath = remap(file.path)
                return mappedPath === file.path
                  ? file
                  : {
                      ...file,
                      path: mappedPath,
                      name: fileNameOf(mappedPath),
                      language: languageForPath(mappedPath, file.content)
                    }
              }),
              activeFilePath: state.activeFilePath ? remap(state.activeFilePath) : null,
              secondaryFilePath: state.secondaryFilePath ? remap(state.secondaryFilePath) : null,
              pendingReveal: state.pendingReveal
                ? { ...state.pendingReveal, path: remap(state.pendingReveal.path) }
                : null
            }
          })
        } else if (dialog.mode === 'create-file') {
          resultPath = await window.electronAPI.workspace.createFile(dialog.parentPath, name)
        } else {
          resultPath = await window.electronAPI.workspace.createDirectory(dialog.parentPath, name)
        }

        set({ fileDialog: null })
        await get().refreshWorkspace()
        if (dialog.mode === 'create-file') await get().openFile(resultPath)
        get().appendOutput(
          'success',
          dialog.mode === 'rename'
            ? `Renommé : ${name}`
            : `${dialog.mode === 'create-folder' ? 'Dossier créé' : 'Fichier créé'} : ${resultPath}`
        )
        void get().refreshGitStatus()
      } catch (error) {
        const message = getErrorMessage(error)
        set((state) =>
          state.fileDialog
            ? { fileDialog: { ...state.fileDialog, isSubmitting: false, error: message } }
            : {}
        )
      }
    },

    deleteEntry: async (targetPath: string) => {
      const state = get()
      const node = findTreeNode(state.tree, targetPath)
      const name = node?.name ?? fileNameOf(targetPath)
      const hasDirtyFiles = state.openFiles
        .filter((file) => pathIsInside(targetPath, file.path))
        .some((file) => file.isDirty)
      try {
        if (!(await window.electronAPI.dialog.confirmDelete(name, hasDirtyFiles))) return
        await window.electronAPI.workspace.deleteEntry(targetPath)
      } catch (error) {
        set({ error: getErrorMessage(error) })
        return
      }

      const current = get()
      const remainingFiles = current.openFiles.filter((file) => !pathIsInside(targetPath, file.path))
      const fallbackPath = remainingFiles[0]?.path ?? null
      let activeFilePath =
        current.activeFilePath && pathIsInside(targetPath, current.activeFilePath)
          ? fallbackPath
          : current.activeFilePath
      let secondaryFilePath =
        current.secondaryFilePath && pathIsInside(targetPath, current.secondaryFilePath)
          ? fallbackPath
          : current.secondaryFilePath
      let activePane = current.activePane
      if (remainingFiles.length === 0) {
        activeFilePath = null
        secondaryFilePath = null
        activePane = 'primary'
      } else if (activePane === 'secondary' && !secondaryFilePath) {
        activePane = 'primary'
      }
      set({
        openFiles: remainingFiles,
        activeFilePath,
        secondaryFilePath,
        splitOpen: current.splitOpen && remainingFiles.length > 0,
        activePane,
        pendingReveal:
          current.pendingReveal && pathIsInside(targetPath, current.pendingReveal.path)
            ? null
            : current.pendingReveal
      })
      await get().refreshWorkspace()
      get().appendOutput('warning', `Supprimé : ${name}`)
      void get().refreshGitStatus()
    },

    appendOutput: (level: OutputLevel, message: string) => {
      const trimmed = message.trim()
      if (!trimmed) return
      outputSequence += 1
      const entry: OutputEntry = { id: outputSequence, timestamp: Date.now(), level, message: trimmed }
      set((state) => ({
        outputEntries: [...state.outputEntries, entry].slice(-MAX_OUTPUT_ENTRIES)
      }))
    },
    clearOutput: () => set({ outputEntries: [] }),

    persistSession: () => {
      const state = get()
      if (!state.initialized) return
      if (!state.workspace) {
        try {
          localStorage.removeItem(SESSION_STORAGE_KEY)
        } catch {
          // Optional session persistence.
        }
        return
      }
      const session: PersistedEditorSession = {
        workspacePath: state.workspace.path,
        openPaths: state.openFiles.map((file) => file.path),
        activeFilePath: state.activeFilePath,
        secondaryFilePath: state.secondaryFilePath,
        splitOpen: state.splitOpen,
        activePane: state.activePane
      }
      try {
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
      } catch {
        // Ignore storage quota errors.
      }
    },

    setCursor: (cursor: CursorPosition) => {
      const current = get().cursor
      if (
        current.line === cursor.line &&
        current.column === cursor.column &&
        current.selectionLength === cursor.selectionLength
      ) {
        return
      }
      set({ cursor })
    },
    clearReveal: () => {
      if (get().pendingReveal) set({ pendingReveal: null })
    },
    dismissError: () => {
      if (get().error) set({ error: null })
    },
    updateSettings: (settings: Partial<EditorSettings>) =>
      set((state) => ({ settings: normalizeSettings({ ...state.settings, ...settings }) })),
    resetSettings: () => set({ settings: { ...DEFAULT_SETTINGS } })
  }
}
