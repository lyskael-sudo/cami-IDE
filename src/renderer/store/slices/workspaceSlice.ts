import type { WorkspaceInfo } from '../../../preload'
import { resolveExternalFileChange } from '../fileChangeConflict'
import {
  buildTreeWithExpansion,
  fileNameOf,
  findTreeNode,
  getErrorMessage,
  loadOpenFile,
  readPersistedSession,
  toTreeNodes,
  updateTreeNode
} from '../editorHelpers'
import type { EditorGetState, EditorPane, EditorSetState, OpenFile } from '../editorTypes'

let initializePromise: Promise<void> | null = null
let treeRefreshSequence = 0

export function createWorkspaceSlice(
  set: EditorSetState,
  get: EditorGetState,
  clearPendingOpenRequests: () => void
) {
  return {
    initialize: () => {
      if (get().initialized) return Promise.resolve()
      if (initializePromise) return initializePromise

      initializePromise = (async () => {
        try {
          let workspace = await window.electronAPI.workspace.current()
          if (!workspace) {
            workspace = await window.electronAPI.workspace.restoreLast()
          }
          if (!workspace) {
            set({ initialized: true })
            return
          }

          set({
            workspace,
            workspaceTrust: null,
            workspaceTrustLoading: false,
            workspaceTrustSaving: false,
            workspaceTrustError: null,
            treeLoading: true
          })

          const entries = await window.electronAPI.workspace.readDirectory()
          if (get().workspace?.path !== workspace.path) return

          let openFiles: OpenFile[] = []
          let activeFilePath: string | null = null
          let secondaryFilePath: string | null = null
          let splitOpen = false
          let activePane: EditorPane = 'primary'
          const persisted = readPersistedSession()

          if (persisted && persisted.workspacePath === workspace.path) {
            const restoredFiles = await Promise.all(
              persisted.openPaths.map(async (filePath): Promise<OpenFile | null> => {
                try {
                  return await loadOpenFile(filePath)
                } catch {
                  return null
                }
              })
            )
            if (get().workspace?.path !== workspace.path) return

            openFiles = restoredFiles.filter((file): file is OpenFile => file !== null)
            const openPaths = new Set(openFiles.map((file) => file.path))
            activeFilePath =
              persisted.activeFilePath && openPaths.has(persisted.activeFilePath)
                ? persisted.activeFilePath
                : (openFiles[0]?.path ?? null)
            secondaryFilePath =
              persisted.splitOpen &&
              persisted.secondaryFilePath &&
              openPaths.has(persisted.secondaryFilePath)
                ? persisted.secondaryFilePath
                : null
            splitOpen = persisted.splitOpen && secondaryFilePath !== null
            activePane =
              splitOpen && persisted.activePane === 'secondary' ? 'secondary' : 'primary'
          }

          set({
            tree: toTreeNodes(entries),
            treeLoading: false,
            initialized: true,
            openFiles,
            activeFilePath,
            secondaryFilePath,
            splitOpen,
            activePane,
            pendingReveal: null,
            error: null
          })

          if (openFiles.length > 0) {
            get().appendOutput(
              'info',
              `Session restaurée : ${openFiles.length} fichier${openFiles.length > 1 ? 's' : ''} ouvert${openFiles.length > 1 ? 's' : ''}.`
            )
          }
          void get().refreshGitStatus()
        } catch (error) {
          set({ error: getErrorMessage(error), treeLoading: false, initialized: true })
        } finally {
          initializePromise = null
        }
      })()

      return initializePromise
    },

    openWorkspace: async () => {
      const dirtyCount = get().openFiles.reduce(
        (count, file) => count + (file.isDirty ? 1 : 0),
        0
      )
      if (dirtyCount > 0) {
        try {
          const action = await window.electronAPI.dialog.confirmWorkspaceChange(dirtyCount)
          if (action === 'cancel') return
          if (action === 'save' && !(await get().saveAllFiles())) return
        } catch (error) {
          set({ error: getErrorMessage(error) })
          return
        }
      }

      let requestedWorkspace: WorkspaceInfo | null = null
      try {
        const workspace = await window.electronAPI.workspace.open()
        if (!workspace) return
        requestedWorkspace = workspace
        clearPendingOpenRequests()

        set({
          workspace,
          workspaceTrust: null,
          workspaceTrustLoading: false,
          workspaceTrustSaving: false,
          workspaceTrustError: null,
          tree: [],
          treeLoading: true,
          openFiles: [],
          activeFilePath: null,
          secondaryFilePath: null,
          splitOpen: false,
          activePane: 'primary',
          pendingReveal: null,
          gitStatus: null,
          gitRepository: null,
          gitBranches: [],
          gitDiff: null,
          gitError: null,
          gitBusy: false,
          gitMessage: '',
          panelOpen: false,
          panelView: 'terminal',
          commandPaletteOpen: false,
          fileDialog: null,
          error: null
        })

        const entries = await window.electronAPI.workspace.readDirectory()
        if (get().workspace?.path !== workspace.path) return

        set({ tree: toTreeNodes(entries), treeLoading: false })
        get().appendOutput('info', `Dossier ouvert : ${workspace.path}`)
        void get().refreshGitStatus()
      } catch (error) {
        if (!requestedWorkspace || get().workspace?.path === requestedWorkspace.path) {
          set({ error: getErrorMessage(error), treeLoading: false })
        }
      }
    },

    loadWorkspaceTrust: async (workspacePath: string) => {
      const currentDecision = get().workspaceTrust?.decision ?? null
      set({
        workspaceTrust: currentDecision
          ? { workspacePath, decision: currentDecision }
          : null,
        workspaceTrustLoading: currentDecision === null,
        workspaceTrustError: null,
        error: null
      })

      try {
        const trust = await window.electronAPI.workspace.trustStatus()
        if (get().workspace?.path !== workspacePath) return
        if (trust.workspacePath !== workspacePath) {
          throw new Error('Le workspace actif a changé pendant la vérification de confiance.')
        }
        set({ workspaceTrust: trust, workspaceTrustLoading: false })
      } catch (error) {
        if (get().workspace?.path === workspacePath) {
          set({ workspaceTrustLoading: false, workspaceTrustError: getErrorMessage(error) })
        }
      }
    },

    setWorkspaceTrust: async (decision: 'trusted' | 'restricted') => {
      const workspacePath = get().workspace?.path
      if (!workspacePath) return

      set({ workspaceTrustSaving: true, workspaceTrustError: null, error: null })
      try {
        const trust = await window.electronAPI.workspace.setTrust(decision)
        if (get().workspace?.path !== workspacePath) return
        if (trust.workspacePath !== workspacePath || trust.decision !== decision) {
          throw new Error(
            'La décision de confiance retournée ne correspond pas au workspace actif.'
          )
        }
        set({ workspaceTrust: trust, workspaceTrustSaving: false, workspaceTrustError: null })
      } catch (error) {
        if (get().workspace?.path === workspacePath) {
          const message = getErrorMessage(error)
          set({ workspaceTrustSaving: false, workspaceTrustError: message, error: message })
        }
      }
    },

    refreshWorkspace: async () => {
      const workspace = get().workspace
      if (!workspace) return
      const sequence = ++treeRefreshSequence
      const previousTree = get().tree
      if (previousTree.length === 0) set({ treeLoading: true })

      try {
        const entries = await window.electronAPI.workspace.readDirectory()
        if (sequence !== treeRefreshSequence || get().workspace?.path !== workspace.path) return
        const tree = await buildTreeWithExpansion(entries, previousTree)
        if (sequence !== treeRefreshSequence || get().workspace?.path !== workspace.path) return
        set({ tree, treeLoading: false, error: null })
      } catch (error) {
        if (get().workspace?.path === workspace.path) {
          set({ error: getErrorMessage(error), treeLoading: false })
        }
      }
    },

    refreshAfterWorkspaceChange: async () => {
      const workspacePath = get().workspace?.path
      if (!workspacePath) return
      const openFiles = get().openFiles
      await Promise.all([get().refreshWorkspace(), get().refreshGitStatus()])

      const refreshedFiles = await Promise.all(
        openFiles.map(async (file) => {
          try {
            return {
              path: file.path,
              contents: await window.electronAPI.workspace.readFile(file.path),
              error: null
            }
          } catch (error) {
            return { path: file.path, contents: null, error: getErrorMessage(error) }
          }
        })
      )
      if (get().workspace?.path !== workspacePath) return

      for (const refreshed of refreshedFiles) {
        if (refreshed.error) {
          if (get().openFiles.some((file) => file.path === refreshed.path)) {
            get().appendOutput(
              'warning',
              `Impossible d’actualiser ${fileNameOf(refreshed.path)} : ${refreshed.error}`
            )
          }
          continue
        }
        const contents = refreshed.contents
        if (!contents) continue
        const currentFile = get().openFiles.find((file) => file.path === refreshed.path)
        if (!currentFile) continue

        const resolution = resolveExternalFileChange(currentFile, contents.content)
        if (resolution.action === 'preserve') {
          if (resolution.conflict) {
            get().appendOutput(
              'warning',
              `${fileNameOf(refreshed.path)} a changé sur le disque avec des modifications locales non enregistrées. Le buffer Cami a été conservé ; comparez les versions avant d’enregistrer.`
            )
          }
          continue
        }

        set((state) => {
          let changed = false
          const updated = state.openFiles.map((file) => {
            if (file.path !== refreshed.path || (file.isDirty && file.content !== contents.content)) {
              return file
            }
            if (file.content === contents.content && file.lastSavedAt === contents.mtimeMs) {
              return file
            }
            changed = true
            return {
              ...file,
              content: contents.content,
              savedContent: contents.content,
              encoding: contents.encoding,
              eol: contents.eol,
              isDirty: false,
              lastSavedAt: contents.mtimeMs
            }
          })
          return changed ? { openFiles: updated } : state
        })
      }
    },

    toggleDirectory: async (directoryPath: string) => {
      const workspace = get().workspace
      if (!workspace) return
      const node = findTreeNode(get().tree, directoryPath)
      if (!node || !node.isDirectory || node.isLoading) return

      if (node.isExpanded) {
        set((state) => ({
          tree: updateTreeNode(state.tree, directoryPath, (cur) => ({ ...cur, isExpanded: false }))
        }))
        return
      }
      if (node.children) {
        set((state) => ({
          tree: updateTreeNode(state.tree, directoryPath, (cur) => ({ ...cur, isExpanded: true }))
        }))
        return
      }

      set((state) => ({
        tree: updateTreeNode(state.tree, directoryPath, (cur) => ({
          ...cur,
          isExpanded: true,
          isLoading: true
        }))
      }))

      try {
        const entries = await window.electronAPI.workspace.readDirectory(directoryPath)
        if (!findTreeNode(get().tree, directoryPath)) return
        set((state) => ({
          tree: updateTreeNode(state.tree, directoryPath, (cur) => ({
            ...cur,
            children: toTreeNodes(entries),
            isLoading: false
          }))
        }))
      } catch (error) {
        if (get().workspace?.path === workspace.path) {
          set((state) => ({
            tree: updateTreeNode(state.tree, directoryPath, (cur) => ({
              ...cur,
              isExpanded: false,
              isLoading: false
            })),
            error: getErrorMessage(error)
          }))
        }
      }
    }
  }
}
