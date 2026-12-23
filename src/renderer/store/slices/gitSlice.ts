import { getErrorMessage } from '../editorHelpers'
import type { EditorGetState, EditorSetState } from '../editorTypes'

export function createGitSlice(set: EditorSetState, get: EditorGetState) {
  return {
    refreshGitStatus: async () => {
      const workspace = get().workspace
      if (!workspace) {
        set({ gitStatus: null, gitRepository: null, gitBranches: [] })
        return
      }
      set({ gitLoading: true })
      try {
        const repository = await window.electronAPI.git.status()
        if (get().workspace?.path !== workspace.path) return
        set({
          gitRepository: repository,
          gitLoading: false,
          gitStatus: repository.isRepository
            ? {
                isRepository: true,
                branch: repository.branch,
                ahead: repository.ahead,
                behind: repository.behind,
                changes: repository.changes
              }
            : { isRepository: false, branch: null, ahead: 0, behind: 0, changes: 0 }
        })
      } catch (error) {
        if (get().workspace?.path === workspace.path) {
          set({
            gitRepository: null,
            gitStatus: null,
            gitLoading: false,
            gitError: getErrorMessage(error)
          })
        }
      }
    },

    setGitMessage: (message: string) => set({ gitMessage: message.slice(0, 10_000) }),

    stageGitPaths: async (paths: string[]) => {
      if (paths.length === 0) return
      set({ gitBusy: true, gitError: null })
      try {
        await window.electronAPI.git.stage(paths)
        await get().refreshGitStatus()
        set({ gitBusy: false })
      } catch (error) {
        set({ gitBusy: false, gitError: getErrorMessage(error) })
      }
    },

    unstageGitPaths: async (paths: string[]) => {
      if (paths.length === 0) return
      set({ gitBusy: true, gitError: null })
      try {
        await window.electronAPI.git.unstage(paths)
        await get().refreshGitStatus()
        set({ gitBusy: false })
      } catch (error) {
        set({ gitBusy: false, gitError: getErrorMessage(error) })
      }
    },

    stageAllGitChanges: async () => {
      set({ gitBusy: true, gitError: null })
      try {
        await window.electronAPI.git.stageAll()
        await get().refreshGitStatus()
        set({ gitBusy: false })
      } catch (error) {
        set({ gitBusy: false, gitError: getErrorMessage(error) })
      }
    },

    unstageAllGitChanges: async () => {
      set({ gitBusy: true, gitError: null })
      try {
        await window.electronAPI.git.unstageAll()
        await get().refreshGitStatus()
        set({ gitBusy: false })
      } catch (error) {
        set({ gitBusy: false, gitError: getErrorMessage(error) })
      }
    },

    commitGitChanges: async () => {
      const message = get().gitMessage.trim()
      if (!message) {
        set({ gitError: 'Saisissez un message de validation.' })
        return false
      }
      set({ gitBusy: true, gitError: null })
      try {
        const result = await window.electronAPI.git.commit(message)
        set({ gitBusy: false, gitMessage: '' })
        get().appendOutput('success', result.message)
        await get().refreshGitStatus()
        return result.success
      } catch (error) {
        set({ gitBusy: false, gitError: getErrorMessage(error) })
        return false
      }
    },

    loadGitBranches: async () => {
      const workspace = get().workspace
      if (!workspace) {
        set({ gitBranches: [] })
        return
      }
      try {
        const result = await window.electronAPI.git.branches()
        if (get().workspace?.path === workspace.path) set({ gitBranches: result.branches })
      } catch (error) {
        if (get().workspace?.path === workspace.path) {
          set({ gitBranches: [], gitError: getErrorMessage(error) })
        }
      }
    },

    checkoutGitBranch: async (branch: string) => {
      set({ gitBusy: true, gitError: null })
      try {
        await window.electronAPI.git.checkout(branch)
        await get().refreshGitStatus()
        await get().loadGitBranches()
        set({ gitBusy: false })
        get().appendOutput('success', `Branche active : ${branch}`)
      } catch (error) {
        set({ gitBusy: false, gitError: getErrorMessage(error) })
      }
    },

    openGitDiff: async (filePath: string, staged: boolean) => {
      set({ gitDiffLoading: true, gitError: null })
      try {
        const diff = await window.electronAPI.git.diff(filePath, staged)
        set({ gitDiff: diff, gitDiffLoading: false })
      } catch (error) {
        set({ gitDiffLoading: false, gitError: getErrorMessage(error) })
      }
    },

    closeGitDiff: () => set({ gitDiff: null, gitDiffLoading: false })
  }
}
