import { AlertTriangle, LoaderCircle, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import * as monaco from 'monaco-editor'
import { useEditorStore } from './store/editorStore'
import { useDebugStore, installDebugEventBridge } from './store/debugStore'
import { useLanguageStore } from './store/languageStore'
import { installTaskEventBridge, useTaskStore } from './store/taskStore'
import { FileDialog } from './components/FileDialog'
import { EditorWelcome } from './components/EditorWelcome'
import { SettingsPanel as SettingsPage, Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TabBar } from './components/TabBar'
import { TitleBar } from './components/TitleBar'
import { getErrorMessage } from './store/editorStore'
import { applyUiTheme, registerExtensionContributions } from './extensionsRuntime'

const Editor = lazy(() =>
  import('./components/Editor').then(({ Editor: LazyEditor }) => ({
    default: LazyEditor
  }))
)
const BottomPanel = lazy(() =>
  import('./components/BottomPanel').then(({ BottomPanel: LazyBottomPanel }) => ({
    default: LazyBottomPanel
  }))
)
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then(({ CommandPalette: LazyCommandPalette }) => ({
    default: LazyCommandPalette
  }))
)
const GitDiffView = lazy(() =>
  import('./components/GitDiffView').then(({ GitDiffView: LazyGitDiffView }) => ({
    default: LazyGitDiffView
  }))
)
const WorkspaceLanguageServices = lazy(() =>
  import('./lsp/WorkspaceLanguageServices').then(
    ({ WorkspaceLanguageServices: LazyWorkspaceLanguageServices }) => ({
      default: LazyWorkspaceLanguageServices
    })
  )
)

// Implémente la logique de parent directory of.
function parentDirectoryOf(filePath: string): string {
  const separatorIndex = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  return separatorIndex > 0 ? filePath.slice(0, separatorIndex) : filePath
}

function isCurrentWorkspaceTrusted(): boolean {
  const { workspace, workspaceTrust } = useEditorStore.getState()
  return Boolean(
    workspace &&
      workspaceTrust?.workspacePath === workspace.path &&
      workspaceTrust.decision === 'trusted'
  )
}

// Implémente la logique de begin new entry.
function beginNewEntry(kind: 'file' | 'folder'): void {
  const store = useEditorStore.getState()
  const activePath =
    store.splitOpen && store.activePane === 'secondary'
      ? store.secondaryFilePath
      : store.activeFilePath
  const parentPath = activePath
    ? parentDirectoryOf(activePath)
    : (store.workspace?.path ?? null)

  if (!parentPath) {
    return
  }

  if (kind === 'file') {
    store.beginCreateFile(parentPath)
  } else {
    store.beginCreateFolder(parentPath)
  }
}

// Démarre or continue debug.
function startOrContinueDebug(): void {
  const workspace = useEditorStore.getState()
  if (
    !workspace.workspace ||
    workspace.workspaceTrust?.workspacePath !== workspace.workspace.path ||
    workspace.workspaceTrust.decision !== 'trusted'
  ) {
    workspace.appendOutput('warning', 'Le débogage nécessite un workspace approuvé.')
    workspace.showPanel('output')
    return
  }
  const debug = useDebugStore.getState()
  if (debug.state === 'paused') {
    void debug.continue()
    return
  }
  if (debug.state === 'starting' || debug.state === 'running') {
    return
  }

  void (async () => {
    await debug.loadConfigurations()
    const state = useDebugStore.getState()
    const configurations = state.configurations
    if (configurations.length === 1 && configurations[0]) {
      await state.startConfiguration(configurations[0].id)
      return
    }
    if (configurations.length === 0) {
      await state.startActiveFile()
      return
    }
    useEditorStore.getState().openCommandPalette('debug')
  })()
}

// Inverse debug breakpoint at cursor.
function toggleDebugBreakpointAtCursor(): void {
  const state = useEditorStore.getState()
  const filePath =
    state.splitOpen && state.activePane === 'secondary'
      ? state.secondaryFilePath
      : state.activeFilePath
  if (!filePath) {
    return
  }
  useDebugStore.getState().toggleBreakpoint(filePath, state.cursor.line, state.cursor.column)
}

// Implémente la logique de cycle open file.
function cycleOpenFile(direction: -1 | 1): void {
  const state = useEditorStore.getState()
  const pane = state.splitOpen && state.activePane === 'secondary' ? 'secondary' : 'primary'
  const currentPath = pane === 'secondary' ? state.secondaryFilePath : state.activeFilePath
  const currentIndex = state.openFiles.findIndex((file) => file.path === currentPath)
  if (currentIndex < 0 || state.openFiles.length < 2) {
    return
  }

  const nextIndex = (currentIndex + direction + state.openFiles.length) % state.openFiles.length
  const nextFile = state.openFiles[nextIndex]
  if (nextFile) {
    state.activateFileInPane(nextFile.path, pane)
  }
}

// Implémente la logique de active code editor.
function activeCodeEditor(): monaco.editor.ICodeEditor | undefined {
  const activeElement = document.activeElement
  if (
    activeElement instanceof HTMLElement &&
    activeElement.matches('input, textarea, [contenteditable="true"]') &&
    !activeElement.closest('.monaco-editor')
  ) {
    return undefined
  }

  const state = useEditorStore.getState()
  const activePath =
    state.splitOpen && state.activePane === 'secondary'
      ? state.secondaryFilePath
      : state.activeFilePath
  const editors = monaco.editor.getEditors()
  return (
    editors.find((editor) => editor.getModel()?.uri.fsPath === activePath) ??
    editors.find((editor) => editor.hasTextFocus())
  )
}

// Rend le composant App avec son interface et ses interactions.
export function App(): React.JSX.Element {
  const workspacePath = useEditorStore((state) => state.workspace?.path ?? null)
  const themeId = useEditorStore((state) => state.settings.theme)
  const workspaceTrust = useEditorStore((state) => state.workspaceTrust)
  const workspaceTrustLoading = useEditorStore((state) => state.workspaceTrustLoading)
  const workspaceTrustSaving = useEditorStore((state) => state.workspaceTrustSaving)
  const workspaceTrustError = useEditorStore((state) => state.workspaceTrustError)
  const loadWorkspaceTrust = useEditorStore((state) => state.loadWorkspaceTrust)
  const setWorkspaceTrust = useEditorStore((state) => state.setWorkspaceTrust)
  const initialized = useEditorStore((state) => state.initialized)
  const openPathsSignature = useEditorStore((state) =>
    state.openFiles.map((file) => file.path).join('\0')
  )
  const panelOpen = useEditorStore((state) => state.panelOpen)
  const sidebarOpen = useEditorStore((state) => state.sidebarOpen)
  const sidebarView = useEditorStore((state) => state.sidebarView)
  const sidebarWidth = useEditorStore((state) => state.sidebarWidth)
  const panelHeight = useEditorStore((state) => state.panelHeight)
  const commandPaletteOpen = useEditorStore((state) => state.commandPaletteOpen)
  const gitDiff = useEditorStore((state) => state.gitDiff)
  const gitDiffLoading = useEditorStore((state) => state.gitDiffLoading)
  const activeFilePath = useEditorStore((state) => state.activeFilePath)
  const secondaryFilePath = useEditorStore((state) => state.secondaryFilePath)
  const splitOpen = useEditorStore((state) => state.splitOpen)
  const activePane = useEditorStore((state) => state.activePane)
  const navigationFilePath = useEditorStore((state) =>
    state.splitOpen && state.activePane === 'secondary'
      ? state.secondaryFilePath
      : state.activeFilePath
  )
  const error = useEditorStore((state) => state.error)
  const fileNavigationHistory = useRef<{
    workspacePath: string | null
    paths: string[]
    index: number
    pendingPath: string | null
  }>({ workspacePath: null, paths: [], index: -1, pendingPath: null })
  const dirtyCount = useEditorStore(
    (state) => state.openFiles.reduce((count, file) => count + (file.isDirty ? 1 : 0), 0)
  )
  const [hasOpenedPanel, setHasOpenedPanel] = useState(false)
  useEffect(() => {
    applyUiTheme(themeId)
  }, [themeId])
  useEffect(() => {
    let active = true
    void Promise.all([
      window.electronAPI.extensions.listInstalled(),
      window.electronAPI.extensions.listInstalledOpenVsx()
    ]).then(
      ([local, openVsx]) => {
        if (active) {
          const merged = new Map([...local, ...openVsx].map((extension) => [extension.manifest.id, extension]))
          registerExtensionContributions([...merged.values()])
        }
      },
      (cause: unknown) => {
        if (active) {
          useEditorStore
            .getState()
            .appendOutput('error', `[Extensions] ${getErrorMessage(cause)}`)
        }
      }
    )
    return () => {
      active = false
    }
  }, [])
  const currentWorkspaceTrust =
    workspaceTrust?.workspacePath === workspacePath ? workspaceTrust : null
  const currentTrustDecision = currentWorkspaceTrust?.decision ?? null

  useEffect(() => {
    if (panelOpen) {
      setHasOpenedPanel(true)
    }
  }, [panelOpen])

  useEffect(() => {
    const disposeTaskEvents = installTaskEventBridge()
    const disposeDebugEvents = installDebugEventBridge()
    return () => {
      disposeTaskEvents()
      disposeDebugEvents()
    }
  }, [])

  useEffect(() => {
    void useEditorStore.getState().initialize()
  }, [])

  useEffect(() => {
    const history = fileNavigationHistory.current
    if (history.workspacePath !== workspacePath) {
      history.workspacePath = workspacePath
      history.paths = []
      history.index = -1
      history.pendingPath = null
    }

    if (!navigationFilePath) {
      return
    }

    if (history.pendingPath === navigationFilePath) {
      history.pendingPath = null
      return
    }
    if (history.paths[history.index] === navigationFilePath) {
      return
    }

    history.paths = history.paths.slice(0, history.index + 1)
    history.paths.push(navigationFilePath)
    if (history.paths.length > 100) {
      history.paths.shift()
    }
    history.index = history.paths.length - 1
  }, [navigationFilePath, workspacePath])

  useEffect(() => {
    useLanguageStore.getState().clearWorkspace()
    useTaskStore.getState().reset()
    useDebugStore.getState().reset()
    if (workspacePath) {
      void loadWorkspaceTrust(workspacePath)
    }
  }, [loadWorkspaceTrust, workspacePath])

  useEffect(() => {
    const unsubscribe = window.electronAPI.menu.onCommand((command) => {
      const store = useEditorStore.getState()

      switch (command) {
        case 'open-workspace':
          void store.openWorkspace()
          break
        case 'save-active':
          void store.saveActiveFile()
          break
        case 'save-all':
          void store.saveAllFiles()
          break
        case 'close-active-tab':
          void store.closeActiveFile()
          break
        case 'close-all-tabs':
          void store.closeAllFiles()
          break
        case 'toggle-terminal':
          store.toggleTerminal()
          break
        case 'toggle-panel':
          store.togglePanel()
          break
        case 'toggle-sidebar':
          store.toggleSidebar()
          break
        case 'focus-search':
          store.focusSearch()
          break
        case 'quick-open':
          store.openCommandPalette('files')
          break
        case 'command-palette':
          store.openCommandPalette('commands')
          break
        case 'new-file':
          beginNewEntry('file')
          break
        case 'new-folder':
          beginNewEntry('folder')
          break
        case 'split-editor':
          store.toggleSplit()
          break
        case 'close-split-editor':
          store.closeSplit()
          break
        case 'show-problems':
          store.showPanel('problems')
          break
        case 'show-output':
          store.showPanel('output')
          break
        case 'show-git':
          store.setSidebarView('git')
          void store.refreshGitStatus()
          break
        case 'show-debug':
          if (
            !store.workspace ||
            store.workspaceTrust?.workspacePath !== store.workspace.path ||
            store.workspaceTrust.decision !== 'trusted'
          ) {
            store.appendOutput('warning', 'Le débogage nécessite un workspace approuvé.')
            store.showPanel('output')
            break
          }
          store.setSidebarView('debug')
          void useDebugStore.getState().loadConfigurations()
          break
        case 'show-tasks':
          if (
            !store.workspace ||
            store.workspaceTrust?.workspacePath !== store.workspace.path ||
            store.workspaceTrust.decision !== 'trusted'
          ) {
            store.appendOutput('warning', 'Les tâches nécessitent un workspace approuvé.')
            store.showPanel('output')
            break
          }
          store.setSidebarView('tasks')
          void useTaskStore.getState().loadTasks()
          break
        case 'show-debug-console':
          if (
            !store.workspace ||
            store.workspaceTrust?.workspacePath !== store.workspace.path ||
            store.workspaceTrust.decision !== 'trusted'
          ) {
            store.appendOutput('warning', 'La console de débogage nécessite un workspace approuvé.')
            store.showPanel('output')
            break
          }
          store.showPanel('debug')
          break
        case 'show-web-preview':
          store.showPanel('web-preview')
          break
        case 'show-settings':
          store.openSettings()
          break
        case 'show-symbols':
          store.openCommandPalette('symbols')
          break
        case 'workspace-symbols':
          store.openCommandPalette('workspace-symbols')
          break
        case 'run-task':
          if (
            !store.workspace ||
            store.workspaceTrust?.workspacePath !== store.workspace.path ||
            store.workspaceTrust.decision !== 'trusted'
          ) {
            store.appendOutput('warning', 'Les tâches nécessitent un workspace approuvé.')
            store.showPanel('output')
            break
          }
          store.setSidebarView('tasks')
          void useTaskStore.getState().loadTasks()
          store.openCommandPalette('tasks')
          break
        case 'debug-start-or-continue':
          startOrContinueDebug()
          break
        case 'debug-stop':
          void useDebugStore.getState().stop()
          break
        case 'debug-step-over':
          if (!isCurrentWorkspaceTrusted()) break
          void useDebugStore.getState().next()
          break
        case 'debug-step-into':
          if (!isCurrentWorkspaceTrusted()) break
          void useDebugStore.getState().stepIn()
          break
        case 'debug-step-out':
          if (!isCurrentWorkspaceTrusted()) break
          void useDebugStore.getState().stepOut()
          break
        case 'debug-toggle-breakpoint':
          toggleDebugBreakpointAtCursor()
          break
        case 'editor-undo':
        case 'editor-redo': {
          const editor = activeCodeEditor()
          const model = editor?.getModel()
          if (editor && model) {
            editor.focus()
            if (command === 'editor-undo') {
              model.undo()
            } else {
              model.redo()
            }
          }
          break
        }
        case 'editor-cut':
        case 'editor-copy':
        case 'editor-paste':
        case 'editor-select-all':
        case 'format-document': {
          const editor = activeCodeEditor()
          if (editor) {
            const actionMap: Record<string, string> = {
              'editor-cut': 'editor.action.clipboardCutAction',
              'editor-copy': 'editor.action.clipboardCopyAction',
              'editor-paste': 'editor.action.clipboardPasteAction',
              'editor-select-all': 'editor.action.selectAll',
              'format-document': 'editor.action.formatDocument'
            }
            editor.focus()
            void editor.getAction(actionMap[command])?.run()
          }
          break
        }
        case 'cursor-line-down-select':
        case 'cursor-line-up-select':
        case 'add-cursor-above':
        case 'add-cursor-below':
        case 'select-all-occurrences':
        case 'select-next-occurrence':
        case 'expand-selection':
        case 'shrink-selection':
        case 'select-line':
        case 'go-to-definition':
        case 'go-to-declaration':
        case 'go-to-references':
        case 'go-to-implementation':
        case 'next-problem':
        case 'prev-problem': {
          const focused = activeCodeEditor()
          if (focused) {
            const actionMap: Record<string, string> = {
              'cursor-line-down-select': 'editor.action.copyLinesDownAction',
              'cursor-line-up-select': 'editor.action.copyLinesUpAction',
              'add-cursor-above': 'editor.action.insertCursorAbove',
              'add-cursor-below': 'editor.action.insertCursorBelow',
              'select-all-occurrences': 'editor.action.selectAllMatches',
              'select-next-occurrence': 'editor.action.addSelectionToNextFindMatch',
              'expand-selection': 'editor.action.smartSelect.grow',
              'shrink-selection': 'editor.action.smartSelect.shrink',
              'select-line': 'expandLineSelection',
              'go-to-definition': 'editor.action.revealDefinition',
              'go-to-declaration': 'editor.action.goToDeclaration',
              'go-to-references': 'editor.action.goToReferences',
              'go-to-implementation': 'editor.action.goToImplementation',
              'next-problem': 'editor.action.marker.next',
              'prev-problem': 'editor.action.marker.prev'
            }
            void focused.getAction(actionMap[command])?.run()
          }
          break
        }
        case 'go-to-line': {
          const focused = activeCodeEditor()
          focused?.focus()
          void focused?.getAction('editor.action.gotoLine')?.run()
          break
        }
        case 'next-editor':
        case 'previous-editor': {
          cycleOpenFile(command === 'next-editor' ? 1 : -1)
          break
        }
        case 'quick-open-side':
          store.openCommandPalette('files-side')
          break
        case 'navigate-back':
        case 'navigate-forward': {
          const history = fileNavigationHistory.current
          const targetIndex = history.index + (command === 'navigate-back' ? -1 : 1)
          const targetPath = history.paths[targetIndex]
          if (targetPath) {
            history.index = targetIndex
            history.pendingPath = targetPath
            void store.openFile(targetPath)
          }
          break
        }
        default:
          break
      }
    })

    return unsubscribe
  }, [])

  useEffect(() => {
    return window.electronAPI.app.onSaveAllBeforeClose(() => {
      void (async () => {
        const store = useEditorStore.getState()
        const saved = await store.saveAllFiles()
        if (!saved) {
          return
        }

        try {
          await window.electronAPI.app.setDirtyCount(0)
          await window.electronAPI.window.close()
        } catch (cause) {
          console.warn('[Cami] Fermeture impossible après enregistrement :', cause)
        }
      })()
    })
  }, [])

  useEffect(() => {
    return window.electronAPI.workspace.onDidChange(() => {
      void useEditorStore.getState().refreshAfterWorkspaceChange()
    })
  }, [])

  useEffect(() => {
    if (!initialized) {
      return
    }

    const timer = window.setTimeout(() => {
      useEditorStore.getState().persistSession()
    }, 250)

    return () => {
      window.clearTimeout(timer)
    }
  }, [
    activeFilePath,
    activePane,
    initialized,
    openPathsSignature,
    secondaryFilePath,
    splitOpen,
    workspacePath
  ])

  useEffect(() => {
    if (!workspacePath) {
      return
    }

    void useEditorStore.getState().refreshGitStatus()

    const timer = window.setInterval(() => {
      void useEditorStore.getState().refreshGitStatus()
    }, 15_000)

// Gère l’action ou l’événement correspondant à handle window focus.
    const handleWindowFocus = (): void => {
      void useEditorStore.getState().refreshGitStatus()
    }

    window.addEventListener('focus', handleWindowFocus)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', handleWindowFocus)
    }
  }, [workspacePath])

  useEffect(() => {
    void window.electronAPI.app.setDirtyCount(dirtyCount).catch((cause: unknown) => {
      console.warn('[Cami] Impossible de synchroniser les modifications :', cause)
    })
  }, [dirtyCount])

  useEffect(() => {
    if (!error) {
      return
    }

    const timer = window.setTimeout(() => {
      useEditorStore.getState().dismissError()
    }, 8_000)

    return () => {
      window.clearTimeout(timer)
    }
  }, [error])

  return (
    <>
      <div
        className={`app-shell${sidebarOpen ? '' : ' is-sidebar-hidden'}${
          sidebarView === 'settings' ? ' is-settings-page' : ''
        }`}
        style={
          {
            '--sidebar-visible-width': `${sidebarOpen && sidebarView !== 'settings' ? sidebarWidth : 0}px`,
            '--terminal-height': `${panelHeight}px`
          } as CSSProperties
        }
      >
        <TitleBar />
        <Sidebar />
        <div
          className="sidebar-resizer"
          role="separator"
          aria-label="Redimensionner la barre latérale"
          aria-orientation="vertical"
          aria-valuemin={180}
          aria-valuemax={480}
          aria-valuenow={sidebarWidth}
          tabIndex={sidebarOpen ? 0 : -1}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (event.buttons === 1 && sidebarOpen) {
              useEditorStore.getState().setSidebarWidth(event.clientX - 48)
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              useEditorStore
                .getState()
                .setSidebarWidth(sidebarWidth + (event.key === 'ArrowRight' ? 16 : -16))
            }
          }}
        />
        <main className="main-area">
          {currentTrustDecision === 'restricted' ? (
            <div className="workspace-trust-banner" role="status">
              <ShieldAlert size={15} strokeWidth={1.9} />
              <span>
                Mode restreint : fichiers en lecture seule, sans tâches, LSP, débogueur,
                terminal ni Gole.
              </span>
              <button
                type="button"
                className="trust-banner-action"
                disabled={workspaceTrustSaving}
                onClick={() => {
                  void setWorkspaceTrust('trusted')
                }}
              >
                {workspaceTrustSaving ? 'Enregistrement…' : 'Faire confiance'}
              </button>
            </div>
          ) : null}
          {sidebarView === 'settings' ? (
            <SettingsPage />
          ) : openPathsSignature || splitOpen ? (
              <Suspense fallback={<div className="editor-area" aria-busy="true" />}>
                <Editor />
              </Suspense>
            ) : (
              <div className="editor-area">
                <section className="editor-pane" aria-label="Groupe d’éditeurs principal">
                  <TabBar pane="primary" />
                  <div className="editor-shell">
                    <EditorWelcome />
                  </div>
                </section>
              </div>
            )}
          {hasOpenedPanel ? (
            <Suspense fallback={null}>
              {panelOpen ? (
                <div
                  className="panel-resizer"
                  role="separator"
                  aria-label="Redimensionner le panneau inférieur"
                  aria-orientation="horizontal"
                  aria-valuemin={160}
                  aria-valuemax={600}
                  aria-valuenow={panelHeight}
                  tabIndex={0}
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId)
                  }}
                  onPointerMove={(event) => {
                    if (event.buttons === 1) {
                      useEditorStore
                        .getState()
                        .setPanelHeight(window.innerHeight - event.clientY - 24)
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                      event.preventDefault()
                      useEditorStore
                        .getState()
                        .setPanelHeight(panelHeight + (event.key === 'ArrowUp' ? 16 : -16))
                    }
                  }}
                />
              ) : null}
              <BottomPanel key={workspacePath ?? 'home'} />
            </Suspense>
          ) : null}
        </main>
        <StatusBar />
      </div>

      {commandPaletteOpen ? (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      ) : null}
      <FileDialog />
      {gitDiff || gitDiffLoading ? (
        <Suspense fallback={null}>
          <GitDiffView />
        </Suspense>
      ) : null}
      {workspacePath && openPathsSignature && currentTrustDecision === 'trusted' ? (
        <Suspense fallback={null}>
          <WorkspaceLanguageServices key={workspacePath} />
        </Suspense>
      ) : null}

      {workspacePath && currentTrustDecision !== 'trusted' &&
      currentTrustDecision !== 'restricted' ? (
        <div className="workspace-trust-overlay">
          <section
            className="workspace-trust-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="workspace-trust-title"
            aria-describedby="workspace-trust-description"
          >
            <div className="workspace-trust-icon" aria-hidden="true">
              {workspaceTrustLoading ? (
                <LoaderCircle size={23} className="spin" />
              ) : (
                <ShieldAlert size={23} strokeWidth={1.7} />
              )}
            </div>
            <p className="workspace-trust-kicker">SÉCURITÉ DU WORKSPACE</p>
            <h2 id="workspace-trust-title">
              {workspaceTrustLoading
                ? 'Vérification de la confiance…'
                : 'Faites-vous confiance à ce workspace ?'}
            </h2>
            <p id="workspace-trust-description">
              {workspaceTrustLoading
                ? 'Cami vérifie la décision enregistrée pour ce dossier.'
                : currentWorkspaceTrust
                  ? `Les tâches, serveurs de langage, configurations de débogage et outils Gole de « ${workspacePath} » peuvent exécuter du code ou modifier des fichiers.`
                  : 'Impossible de vérifier la décision enregistrée. Réessayez avant de choisir un mode.'}
            </p>
            {workspaceTrustError ? (
              <p className="workspace-trust-error" role="alert">
                {workspaceTrustError}
              </p>
            ) : null}
            {workspaceTrustLoading ? (
              <div className="workspace-trust-loading" role="status">
                <LoaderCircle size={14} className="spin" />
                Chargement…
              </div>
            ) : currentWorkspaceTrust ? (
              <div className="workspace-trust-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={workspaceTrustSaving}
                  onClick={() => {
                    void setWorkspaceTrust('restricted')
                  }}
                >
                  Continuer en mode restreint
                </button>
                <button
                  type="button"
                  className="primary-button"
                  disabled={workspaceTrustSaving}
                  onClick={() => {
                    void setWorkspaceTrust('trusted')
                  }}
                >
                  <ShieldCheck size={15} strokeWidth={1.9} />
                  {workspaceTrustSaving ? 'Enregistrement…' : 'Faire confiance au workspace'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="secondary-button"
                disabled={workspaceTrustLoading}
                onClick={() => {
                  if (workspacePath) {
                    void loadWorkspaceTrust(workspacePath)
                  }
                }}
              >
                Réessayer
              </button>
            )}
          </section>
        </div>
      ) : null}

      {error ? (
        <div className="toast" role="alert">
          <AlertTriangle size={17} strokeWidth={1.9} />
          <p>{error}</p>
          <button
            type="button"
            className="toast-close"
            aria-label="Fermer la notification"
            onClick={() => {
              useEditorStore.getState().dismissError()
            }}
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      ) : null}
    </>
  )
}
