import {
  AlertTriangle,
  Bug,
  ChevronDown,
  CircleStop,
  GitBranch,
  Globe2,
  LoaderCircle,
  Terminal as TerminalIcon
} from 'lucide-react'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { useDebugStore } from '../store/debugStore'
import { useEditorStore } from '../store/editorStore'
import { LanguageIcon } from './LanguageIcon'
import { useLanguageStore } from '../store/languageStore'
import { useTaskStore } from '../store/taskStore'

const LANGUAGE_LABELS: Record<string, string> = {
  bat: 'Batch',
  c: 'C',
  clojure: 'Clojure',
  cmake: 'CMake',
  coffeescript: 'CoffeeScript',
  cpp: 'C++',
  csharp: 'C#',
  css: 'CSS',
  dart: 'Dart',
  diff: 'Diff',
  dockerfile: 'Dockerfile',
  elm: 'Elm',
  elixir: 'Elixir',
  fsharp: 'F#',
  go: 'Go',
  graphql: 'GraphQL',
  haskell: 'Haskell',
  html: 'HTML',
  ini: 'INI',
  java: 'Java',
  javascript: 'JavaScript',
  json: 'JSON',
  kotlin: 'Kotlin',
  latex: 'LaTeX',
  less: 'Less',
  lua: 'Lua',
  makefile: 'Makefile',
  markdown: 'Markdown',
  mdx: 'MDX',
  php: 'PHP',
  perl: 'Perl',
  plaintext: 'Texte brut',
  powershell: 'PowerShell',
  protobuf: 'Protocol Buffers',
  python: 'Python',
  r: 'R',
  ruby: 'Ruby',
  rust: 'Rust',
  scala: 'Scala',
  scss: 'SCSS',
  shell: 'Shell',
  sol: 'Solidity',
  sql: 'SQL',
  swift: 'Swift',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML'
}

const LANGUAGE_OPTIONS = Object.entries(LANGUAGE_LABELS).sort((left, right) =>
  left[1].localeCompare(right[1], 'fr')
)

// Implémente la logique de language label.
function languageLabel(languageId: string | undefined): string {
  if (!languageId) {
    return 'Aucun fichier'
  }

  return (
    LANGUAGE_LABELS[languageId] ??
    `${languageId.charAt(0).toLocaleUpperCase()}${languageId.slice(1)}`
  )
}

// Rend le composant StatusBar avec son interface et ses interactions.
export function StatusBar(): React.JSX.Element {
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false)
  const [languageMenuPosition, setLanguageMenuPosition] = useState<{
    right: number
    bottom: number
    maxHeight: number
  } | null>(null)
  const languageButtonRef = useRef<HTMLButtonElement>(null)
  const languageMenuRef = useRef<HTMLDivElement>(null)
  const activeFile = useEditorStore(
    (state) =>
      state.openFiles.find(
        (file) =>
          file.path ===
          (state.splitOpen && state.activePane === 'secondary'
            ? state.secondaryFilePath
            : state.activeFilePath)
      ) ?? null
  )
  const cursor = useEditorStore((state) => state.cursor)
  const gitStatus = useEditorStore((state) => state.gitStatus)
  const workspace = useEditorStore((state) => state.workspace)
  const isWorkspaceTrusted = useEditorStore(
    (state) =>
      state.workspace !== null &&
      state.workspaceTrust?.workspacePath === state.workspace.path &&
      state.workspaceTrust.decision === 'trusted'
  )
  const lspServers = useLanguageStore((state) => state.servers)
  const settings = useEditorStore((state) => state.settings)
  const panelOpen = useEditorStore((state) => state.panelOpen)
  const panelView = useEditorStore((state) => state.panelView)
  const toggleTerminal = useEditorStore((state) => state.toggleTerminal)
  const showPanel = useEditorStore((state) => state.showPanel)
  const refreshGitStatus = useEditorStore((state) => state.refreshGitStatus)
  const setSidebarView = useEditorStore((state) => state.setSidebarView)
  const setActiveFileLanguage = useEditorStore((state) => state.setActiveFileLanguage)
  const debugState = useDebugStore((state) => state.state)
  const taskRuns = useTaskStore((state) => state.runs)
  const diagnosticCount = useLanguageStore((state) =>
    Object.values(state.diagnostics).reduce(
      (count, diagnostics) =>
        count + diagnostics.filter((diagnostic) => diagnostic.severity <= 2).length,
      0
    )
  )
  const taskProblemCount = taskRuns.reduce((count, run) => count + run.problems.length, 0)
  const runningTasks = taskRuns.filter((run) => run.status === 'running').length

  const updateLanguageMenuPosition = (): void => {
    const anchor = languageButtonRef.current
    if (!anchor) return
    const bounds = anchor.getBoundingClientRect()
    const width = Math.min(280, window.innerWidth - 16)
    setLanguageMenuPosition({
      right: Math.max(8, Math.min(window.innerWidth - bounds.right, window.innerWidth - width - 8)),
      bottom: window.innerHeight - bounds.top + 6,
      maxHeight: Math.max(120, Math.min(360, bounds.top - 16))
    })
  }

  const openLanguageMenu = (): void => {
    updateLanguageMenuPosition()
    setLanguageMenuOpen(true)
  }

  useEffect(() => {
    if (!languageMenuOpen) return
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      const target = event.target
      if (
        target instanceof Node &&
        !languageButtonRef.current?.contains(target) &&
        !languageMenuRef.current?.contains(target)
      ) {
        setLanguageMenuOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setLanguageMenuOpen(false)
        languageButtonRef.current?.focus()
      }
    }
    updateLanguageMenuPosition()
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    document.addEventListener('keydown', closeOnEscape)
    window.addEventListener('resize', updateLanguageMenuPosition)
    window.addEventListener('scroll', updateLanguageMenuPosition, true)
    const frame = window.requestAnimationFrame(() => {
      languageMenuRef.current
        ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
        ?.focus()
    })
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer)
      document.removeEventListener('keydown', closeOnEscape)
      window.removeEventListener('resize', updateLanguageMenuPosition)
      window.removeEventListener('scroll', updateLanguageMenuPosition, true)
      window.cancelAnimationFrame(frame)
    }
  }, [languageMenuOpen])

  const focusLanguageOption = (
    event: React.KeyboardEvent<HTMLDivElement>,
    current: HTMLButtonElement
  ): void => {
    const options = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')
    )
    const index = options.indexOf(current)
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? options.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
    event.preventDefault()
    options[nextIndex]?.focus()
  }

  return (
    <footer className="statusbar" aria-label="Barre d’état">
      <div className="statusbar-group statusbar-left">
        <button
          type="button"
          className="statusbar-item statusbar-git"
          title="Afficher le contrôle de source"
          onClick={() => {
            setSidebarView('git')
            void refreshGitStatus()
          }}
        >
          <GitBranch size={12} strokeWidth={2} />
          {workspace ? (
            gitStatus?.isRepository ? (
              <>
                <span>{gitStatus.branch ?? 'HEAD'}</span>
                {gitStatus.ahead > 0 ? <span className="statusbar-ahead">↑{gitStatus.ahead}</span> : null}
                {gitStatus.behind > 0 ? (
                  <span className="statusbar-behind">↓{gitStatus.behind}</span>
                ) : null}
                {gitStatus.changes > 0 ? (
                  <span className="statusbar-changes">
                    <span className="statusbar-change-dot" />
                    {gitStatus.changes}
                  </span>
                ) : (
                  <span className="statusbar-clean">propre</span>
                )}
              </>
            ) : (
              <span>Aucun dépôt Git</span>
            )
          ) : (
            <span>Aucun dossier ouvert</span>
          )}
        </button>
      </div>

      <div className="statusbar-spacer" />

      <div className="statusbar-group statusbar-right">
        {debugState !== 'idle' ? (
          <button
            type="button"
            className={`statusbar-item statusbar-debug${
              debugState === 'paused'
                ? ' is-paused'
                : debugState === 'running' || debugState === 'starting'
                  ? ' is-running'
                  : debugState === 'error'
                    ? ' is-error'
                    : ''
            }`}
            title="Afficher Exécution et débogage"
            onClick={() => {
              setSidebarView('debug')
              showPanel('debug')
            }}
          >
            <Bug size={12} strokeWidth={2} />
            <span>
              {debugState === 'paused'
                ? 'En pause'
                : debugState === 'running'
                  ? 'Débogage'
                  : debugState === 'starting'
                    ? 'Démarrage'
                    : debugState === 'error'
                      ? 'Erreur de débogage'
                      : 'Débogage arrêté'}
            </span>
          </button>
        ) : null}

        {taskRuns.length > 0 ? (
          <button
            type="button"
            className={`statusbar-item statusbar-tasks${runningTasks > 0 ? ' is-running' : ''}`}
            title="Afficher les tâches"
            onClick={() => {
              setSidebarView('tasks')
              showPanel('tasks')
            }}
          >
            {runningTasks > 0 ? (
              <LoaderCircle size={12} className="spin" strokeWidth={2} />
            ) : (
              <CircleStop size={12} strokeWidth={1.9} />
            )}
            <span>
              {runningTasks > 0
                ? `${runningTasks} tâche${runningTasks > 1 ? 's' : ''}`
                : 'Tâches'}
            </span>
          </button>
        ) : null}

        <button
          type="button"
          className={`statusbar-item${panelOpen && panelView === 'problems' ? ' is-active' : ''}`}
          title="Afficher les problèmes"
          aria-pressed={panelOpen && panelView === 'problems'}
          onClick={() => {
            showPanel('problems')
          }}
        >
          <AlertTriangle size={12} strokeWidth={1.9} />
          <span>Problèmes</span>
          {diagnosticCount + taskProblemCount > 0 ? (
            <span className="statusbar-problem-count">
              {diagnosticCount + taskProblemCount}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          className={`statusbar-item statusbar-terminal${panelOpen && panelView === 'terminal' ? ' is-active' : ''}`}
          title="Afficher ou masquer le terminal intégré"
          aria-pressed={panelOpen && panelView === 'terminal'}
          onClick={toggleTerminal}
        >
          <TerminalIcon size={12} strokeWidth={1.9} />
          <span>Terminal</span>
        </button>

        <button
          type="button"
          className={`statusbar-item${panelOpen && panelView === 'web-preview' ? ' is-active' : ''}`}
          title="Ouvrir l’aperçu et le serveur Web"
          aria-pressed={panelOpen && panelView === 'web-preview'}
          onClick={() => showPanel('web-preview')}
        >
          <Globe2 size={12} strokeWidth={1.9} />
          <span>Aperçu Web</span>
        </button>

        {activeFile ? (
          <>
            <span className="statusbar-item" title="Position du curseur">
              Ln {cursor.line}, Col {cursor.column}
            </span>
            {cursor.selectionLength > 0 ? (
              <span className="statusbar-item" title="Texte sélectionné">
                ({cursor.selectionLength} sélectionné{cursor.selectionLength > 1 ? 's' : ''})
              </span>
            ) : null}
            <span className="statusbar-item" title="Indentation">
              Espaces : {settings.tabSize}
            </span>
            <span className="statusbar-item" title="Encodage du fichier">
              {activeFile.encoding}
            </span>
            <span className="statusbar-item" title="Fin de ligne">
              {activeFile.eol}
            </span>
            {(() => {
              const server = lspServers.find((entry) =>
                entry.languages.includes(activeFile.language)
              )
              const lspState = !isWorkspaceTrusted
                ? 'restricted'
                : server?.state === 'running'
                  ? 'running'
                  : server?.state === 'starting'
                    ? 'starting'
                    : server?.state === 'error'
                      ? 'error'
                      : 'unavailable'
              const lspLabel =
                lspState === 'restricted'
                  ? 'LSP restreint'
                  : lspState === 'running'
                    ? `LSP : ${server?.label ?? 'actif'}`
                    : lspState === 'starting'
                      ? 'LSP indexation…'
                      : 'LSP local'
              const lspTitle =
                lspState === 'restricted'
                  ? 'Mode restreint : aucun serveur de langage démarré tant que le workspace n’est pas approuvé'
                  : server?.message ?? 'IntelliSense local Cami actif (serveur externe absent)'
              return (
                <button
                  type="button"
                  className={`statusbar-item statusbar-lsp is-${lspState}`}
                  title={lspTitle}
                  onClick={() => showPanel('output')}
                >
                  <span>{lspLabel}</span>
                </button>
              )
            })()}
            <div className="statusbar-item statusbar-language" title="Langage du fichier actif">
              <LanguageIcon filePath={activeFile.path} languageId={activeFile.language} size={14} />
              <button
                ref={languageButtonRef}
                type="button"
                className="statusbar-language-trigger"
                aria-label="Langage du fichier actif"
                aria-haspopup="listbox"
                aria-expanded={languageMenuOpen}
                onClick={() => {
                  if (languageMenuOpen) {
                    setLanguageMenuOpen(false)
                  } else {
                    openLanguageMenu()
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    openLanguageMenu()
                  }
                }}
              >
                <span>{languageLabel(activeFile.language)}</span>
                <ChevronDown size={11} aria-hidden="true" />
              </button>
              {languageMenuOpen && languageMenuPosition
                ? createPortal(
                    <div
                      ref={languageMenuRef}
                      className="statusbar-language-menu"
                      role="listbox"
                      aria-label="Choisir le langage du fichier"
                      style={{
                        right: languageMenuPosition.right,
                        bottom: languageMenuPosition.bottom,
                        maxHeight: languageMenuPosition.maxHeight
                      }}
                      onKeyDown={(event) => {
                        if (
                          event.target instanceof HTMLButtonElement &&
                          ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
                        ) {
                          focusLanguageOption(event, event.target)
                        }
                      }}
                    >
                      {LANGUAGE_OPTIONS.map(([language, label]) => (
                        <button
                          key={language}
                          type="button"
                          role="option"
                          aria-selected={activeFile.language === language}
                          className="statusbar-language-option"
                          onClick={() => {
                            setActiveFileLanguage(language)
                            setLanguageMenuOpen(false)
                            languageButtonRef.current?.focus()
                          }}
                        >
                          <LanguageIcon languageId={language} size={15} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>,
                    document.body
                  )
                : null}
            </div>
          </>
        ) : (
          <span className="statusbar-item">Prêt</span>
        )}
      </div>
    </footer>
  )
}
