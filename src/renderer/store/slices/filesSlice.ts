import type { CloseDialogAction } from '../../../preload'
import {
  activePathOf,
  fileNameOf,
  getErrorMessage,
  loadOpenFile,
  makeRevealTarget,
  paneForOpenFile,
  supportedLanguagesSet
} from '../editorHelpers'
import type { EditorGetState, EditorPane, EditorSetState, OpenFile } from '../editorTypes'

const pendingOpenRequests = new Map<string, Promise<void>>()
const saveQueues = new Map<string, Promise<boolean>>()

export function clearPendingOpenRequests(): void {
  pendingOpenRequests.clear()
}

export function createFilesSlice(set: EditorSetState, get: EditorGetState) {
  return {
    openFile: (filePath: string, line?: number, column?: number) => {
      const targetPane = paneForOpenFile(get())
      const existing = get().openFiles.find((file) => file.path === filePath)
      if (existing) {
        set((state) => ({
          ...(targetPane === 'secondary'
            ? { splitOpen: true, secondaryFilePath: filePath, activePane: 'secondary' as const }
            : { activeFilePath: filePath, activePane: 'primary' as const }),
          pendingReveal:
            line !== undefined
              ? makeRevealTarget(filePath, line, column ?? 1, targetPane)
              : state.pendingReveal
        }))
        return Promise.resolve()
      }

      const pendingRequest = pendingOpenRequests.get(filePath)
      if (pendingRequest) {
        return pendingRequest.then(() => {
          const state = get()
          if (!state.openFiles.some((file) => file.path === filePath)) return
          set(
            targetPane === 'secondary'
              ? {
                  splitOpen: true,
                  secondaryFilePath: filePath,
                  activePane: 'secondary',
                  pendingReveal:
                    line !== undefined
                      ? makeRevealTarget(filePath, line, column ?? 1, targetPane)
                      : state.pendingReveal
                }
              : {
                  activeFilePath: filePath,
                  activePane: 'primary',
                  pendingReveal:
                    line !== undefined
                      ? makeRevealTarget(filePath, line, column ?? 1, targetPane)
                      : state.pendingReveal
                }
          )
        })
      }

      const request = (async () => {
        const requestedWorkspacePath = get().workspace?.path ?? null
        try {
          const opened = await loadOpenFile(filePath)
          if (get().workspace?.path !== requestedWorkspacePath) return
          if (get().openFiles.some((entry) => entry.path === filePath)) {
            set(
              targetPane === 'secondary'
                ? { splitOpen: true, secondaryFilePath: filePath, activePane: 'secondary' }
                : { activeFilePath: filePath, activePane: 'primary' }
            )
            return
          }
          set((state) => ({
            openFiles: [...state.openFiles, opened],
            ...(targetPane === 'secondary'
              ? { splitOpen: true, secondaryFilePath: filePath, activePane: 'secondary' as const }
              : { activeFilePath: filePath, activePane: 'primary' as const }),
            pendingReveal:
              line !== undefined
                ? makeRevealTarget(filePath, line, column ?? 1, targetPane)
                : null,
            error: null
          }))
        } catch (error) {
          if (get().workspace?.path === requestedWorkspacePath) {
            const message = getErrorMessage(error)
            set({ error: message })
            get().appendOutput('error', `Impossible d’ouvrir ${fileNameOf(filePath)} : ${message}`)
          }
        }
      })()

      pendingOpenRequests.set(filePath, request)
      void request.finally(() => {
        if (pendingOpenRequests.get(filePath) === request) pendingOpenRequests.delete(filePath)
      })
      return request
    },

    activateFileInPane: (filePath: string, pane: EditorPane) => {
      if (!get().openFiles.some((file) => file.path === filePath)) return
      set(
        pane === 'secondary'
          ? { splitOpen: true, secondaryFilePath: filePath, activePane: 'secondary', pendingReveal: null }
          : { activeFilePath: filePath, activePane: 'primary', pendingReveal: null }
      )
    },

    setActivePane: (pane: EditorPane) => {
      const state = get()
      if (pane === 'secondary') {
        if (state.splitOpen && state.activePane !== 'secondary') set({ activePane: 'secondary' })
        return
      }
      if (state.activePane !== 'primary') set({ activePane: 'primary' })
    },

    toggleSplit: () => {
      const state = get()
      if (state.splitOpen) {
        set({
          splitOpen: false,
          secondaryFilePath: null,
          activePane: state.activePane === 'secondary' ? 'primary' : state.activePane,
          pendingReveal: state.pendingReveal?.pane === 'secondary' ? null : state.pendingReveal
        })
        return
      }
      set({
        splitOpen: true,
        secondaryFilePath: state.activeFilePath,
        activePane: 'secondary',
        pendingReveal: null
      })
    },

    closeSplit: () => {
      const state = get()
      if (!state.splitOpen) return
      set({
        splitOpen: false,
        secondaryFilePath: null,
        activePane: state.activePane === 'secondary' ? 'primary' : state.activePane,
        pendingReveal: state.pendingReveal?.pane === 'secondary' ? null : state.pendingReveal
      })
    },

    reorderOpenFiles: (sourcePath: string, targetPath: string) => {
      if (sourcePath === targetPath) return
      set((state) => {
        const sourceIndex = state.openFiles.findIndex((file) => file.path === sourcePath)
        const targetIndex = state.openFiles.findIndex((file) => file.path === targetPath)
        if (sourceIndex === -1 || targetIndex === -1) return state
        const openFiles = state.openFiles.slice()
        const [movedFile] = openFiles.splice(sourceIndex, 1)
        if (!movedFile) return state
        openFiles.splice(targetIndex, 0, movedFile)
        return { openFiles }
      })
    },

    updateFileContent: (filePath: string, content: string) => {
      set((state) => {
        if (
          state.workspaceTrust?.workspacePath !== state.workspace?.path ||
          state.workspaceTrust?.decision !== 'trusted'
        ) {
          return state
        }
        const index = state.openFiles.findIndex((file) => file.path === filePath)
        if (index === -1) return state
        const file = state.openFiles[index]
        if (!file || file.content === content) return state
        const updatedFile: OpenFile = {
          ...file,
          content,
          isDirty: content !== file.savedContent
        }
        const openFiles = state.openFiles.slice()
        openFiles[index] = updatedFile
        return { openFiles }
      })
    },

    setActiveFileLanguage: (language: string) => {
      if (!supportedLanguagesSet().has(language)) return
      const filePath = activePathOf(get())
      if (!filePath) return
      set((current) => ({
        openFiles: current.openFiles.map((file) =>
          file.path === filePath && file.language !== language ? { ...file, language } : file
        )
      }))
    },

    saveFile: (filePath: string) => {
      const previous = saveQueues.get(filePath) ?? Promise.resolve(true)
      const queuedSave = previous
        .catch(() => false)
        .then(async () => {
          const file = get().openFiles.find((candidate) => candidate.path === filePath)
          if (!file) return false
          if (!file.isDirty) return true
          const contentSnapshot = file.content
          const requestedWorkspacePath = get().workspace?.path ?? null
          try {
            const result = await window.electronAPI.workspace.writeFile(filePath, contentSnapshot)
            if (get().workspace?.path !== requestedWorkspacePath) return false
            set((state) => ({
              openFiles: state.openFiles.map((current) =>
                current.path !== filePath
                  ? current
                  : {
                      ...current,
                      savedContent: contentSnapshot,
                      isDirty: current.content !== contentSnapshot,
                      lastSavedAt: result.mtimeMs
                    }
              )
            }))
            get().appendOutput('success', `Enregistré : ${fileNameOf(filePath)}`)
            void get().refreshGitStatus()
            return true
          } catch (error) {
            if (get().workspace?.path === requestedWorkspacePath) {
              set({ error: getErrorMessage(error) })
            }
            return false
          }
        })

      saveQueues.set(filePath, queuedSave)
      void queuedSave.finally(() => {
        if (saveQueues.get(filePath) === queuedSave) saveQueues.delete(filePath)
      })
      return queuedSave
    },

    saveActiveFile: async () => {
      const activeFilePath = activePathOf(get())
      return activeFilePath ? get().saveFile(activeFilePath) : false
    },

    saveAllFiles: async () => {
      const dirtyFiles = get().openFiles.filter((file) => file.isDirty)
      if (dirtyFiles.length === 0) return true
      let allSaved = true
      for (const file of dirtyFiles) {
        if (!(await get().saveFile(file.path))) allSaved = false
      }
      return allSaved && get().openFiles.every((file) => !file.isDirty)
    },

    closeFile: async (filePath: string) => {
      const file = get().openFiles.find((candidate) => candidate.path === filePath)
      if (!file) return
      if (file.isDirty) {
        try {
          const action: CloseDialogAction = await window.electronAPI.dialog.confirmFileClose(file.name)
          if (action === 'cancel') return
          if (action === 'save') {
            if (!(await get().saveFile(filePath))) return
            const current = get().openFiles.find((candidate) => candidate.path === filePath)
            if (current?.isDirty) {
              set({
                error: 'Le fichier a été modifié pendant l’enregistrement. Fermez-le à nouveau.'
              })
              return
            }
          }
        } catch (error) {
          set({ error: getErrorMessage(error) })
          return
        }
      }

      const state = get()
      const index = state.openFiles.findIndex((candidate) => candidate.path === filePath)
      if (index === -1) return
      const remainingFiles = state.openFiles.filter((candidate) => candidate.path !== filePath)
      const nextFile = remainingFiles[index] ?? remainingFiles[remainingFiles.length - 1] ?? null
      let nextActiveFile = state.activeFilePath === filePath ? (nextFile?.path ?? null) : state.activeFilePath
      let nextSecondaryFile =
        state.secondaryFilePath === filePath ? (nextFile?.path ?? null) : state.secondaryFilePath
      let nextActivePane = state.activePane
      if (remainingFiles.length === 0) {
        nextActiveFile = null
        nextSecondaryFile = null
        nextActivePane = 'primary'
      } else if (nextActivePane === 'secondary' && !nextSecondaryFile) {
        nextActivePane = 'primary'
      }
      set({
        openFiles: remainingFiles,
        activeFilePath: nextActiveFile,
        secondaryFilePath: nextSecondaryFile,
        splitOpen: state.splitOpen && remainingFiles.length > 0,
        activePane: nextActivePane,
        pendingReveal: state.pendingReveal?.path === filePath ? null : state.pendingReveal
      })
      get().appendOutput('info', `Fermé : ${file.name}`)
    },

    closeActiveFile: async () => {
      const activeFilePath = activePathOf(get())
      if (activeFilePath) await get().closeFile(activeFilePath)
    },

    closeAllFiles: async () => {
      for (const file of [...get().openFiles]) {
        if (!get().openFiles.some((candidate) => candidate.path === file.path)) continue
        await get().closeFile(file.path)
        if (get().openFiles.some((candidate) => candidate.path === file.path)) break
      }
    }
  }
}
