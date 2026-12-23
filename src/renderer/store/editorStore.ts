import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { ExtensionLanguageContribution } from '../../extensions'
import {
  applyExtensionLanguageMappings,
  getErrorMessage,
  isRasterImagePath,
  isSvgPath,
  languageForPath,
  normalizeSettings
} from './editorHelpers'
import { DEFAULT_SETTINGS, type EditorState } from './editorTypes'
import { clearPendingOpenRequests, createFilesSlice } from './slices/filesSlice'
import { createGitSlice } from './slices/gitSlice'
import { createUiAndDialogSlice } from './slices/uiAndDialogSlice'
import { createWorkspaceSlice } from './slices/workspaceSlice'

export {
  DEFAULT_SETTINGS,
  getErrorMessage,
  isRasterImagePath,
  isSvgPath,
  languageForPath
}

export type {
  CommandPaletteMode,
  CursorPosition,
  EditorPane,
  EditorSettings,
  FileDialogMode,
  FileDialogState,
  FileTreeNode,
  OpenFile,
  OutputEntry,
  OutputLevel,
  RevealTarget,
  SidebarView
} from './editorTypes'

export function registerExtensionLanguages(
  languages: Array<{ languageId: string; contribution: ExtensionLanguageContribution }>
): void {
  applyExtensionLanguageMappings(languages)
  useEditorStore.setState((state) => ({
    openFiles: state.openFiles.map((file) => ({
      ...file,
      language: languageForPath(file.path, file.content)
    }))
  }))
}

export const useEditorStore = create<EditorState>()(
  persist(
    (set, get) => ({
      workspace: null,
      workspaceTrust: null,
      workspaceTrustLoading: false,
      workspaceTrustSaving: false,
      workspaceTrustError: null,
      tree: [],
      treeLoading: false,
      initialized: false,
      openFiles: [],
      activeFilePath: null,
      secondaryFilePath: null,
      splitOpen: false,
      activePane: 'primary',
      sidebarView: 'explorer',
      sidebarWidth: 264,
      sidebarOpen: true,
      settingsPanelOpen: false,
      panelOpen: false,
      panelView: 'terminal',
      panelHeight: 246,
      commandPaletteOpen: false,
      commandPaletteMode: 'files',
      fileDialog: null,
      outputEntries: [],
      settings: { ...DEFAULT_SETTINGS },
      cursor: { line: 1, column: 1, selectionLength: 0 },
      gitStatus: null,
      gitRepository: null,
      gitLoading: false,
      gitBusy: false,
      gitMessage: '',
      gitError: null,
      gitBranches: [],
      gitDiff: null,
      gitDiffLoading: false,
      error: null,
      pendingReveal: null,
      searchFocusNonce: 0,
      ...createWorkspaceSlice(set, get, clearPendingOpenRequests),
      ...createFilesSlice(set, get),
      ...createUiAndDialogSlice(set, get),
      ...createGitSlice(set, get)
    }),
    {
      name: 'cami:editor-preferences',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        settings: state.settings,
        sidebarView: state.sidebarView,
        sidebarOpen: state.sidebarOpen,
        sidebarWidth: state.sidebarWidth,
        panelOpen: state.panelOpen,
        panelView: state.panelView,
        panelHeight: state.panelHeight
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as
          | Partial<
              Pick<
                EditorState,
                | 'settings'
                | 'sidebarView'
                | 'sidebarOpen'
                | 'sidebarWidth'
                | 'panelOpen'
                | 'panelView'
                | 'panelHeight'
              >
            >
          | undefined
        const sidebarWidth = persisted?.sidebarWidth
        const panelHeight = persisted?.panelHeight

        return {
          ...currentState,
          settings: normalizeSettings(persisted?.settings),
          sidebarView: persisted?.sidebarView ?? currentState.sidebarView,
          sidebarOpen: persisted?.sidebarOpen ?? currentState.sidebarOpen,
          sidebarWidth:
            typeof sidebarWidth === 'number' && Number.isFinite(sidebarWidth)
              ? Math.max(180, Math.min(480, Math.round(sidebarWidth)))
              : currentState.sidebarWidth,
          panelOpen: persisted?.panelOpen ?? currentState.panelOpen,
          panelView: persisted?.panelView ?? currentState.panelView,
          panelHeight:
            typeof panelHeight === 'number' && Number.isFinite(panelHeight)
              ? Math.max(160, Math.min(600, Math.round(panelHeight)))
              : currentState.panelHeight
        }
      }
    }
  )
)
