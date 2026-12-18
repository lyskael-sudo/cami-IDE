import { Columns2, Copy, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  useEditorStore,
  type EditorPane,
  type OpenFile
} from '../store/editorStore'
import { LanguageIcon } from './LanguageIcon'

interface TabBarProps {
  pane: EditorPane
}

// Rend le composant TabBar avec son interface et ses interactions.
export function TabBar({ pane }: TabBarProps): React.JSX.Element {
  const openFiles = useEditorStore((state) => state.openFiles)
  const activeFilePath = useEditorStore((state) =>
    pane === 'secondary' ? state.secondaryFilePath : state.activeFilePath
  )
  const activateFileInPane = useEditorStore((state) => state.activateFileInPane)
  const closeFile = useEditorStore((state) => state.closeFile)
  const closeAllFiles = useEditorStore((state) => state.closeAllFiles)
  const reorderOpenFiles = useEditorStore((state) => state.reorderOpenFiles)
  const [draggingPath, setDraggingPath] = useState<string | null>(null)
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    filePath: string
  } | null>(null)
  const tabElements = useRef(new Map<string, HTMLDivElement>())
  const activeTabElement = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!contextMenu) return

// Implémente la logique de dismiss.
    const dismiss = (): void => setContextMenu(null)
// Gère l’action ou l’événement correspondant à on key down.
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') dismiss()
    }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [contextMenu])

  useEffect(() => {
    activeTabElement.current?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth'
    })
  }, [activeFilePath])

// Gère l’action ou l’événement correspondant à handle close.
  const handleClose = (event: React.MouseEvent, file: OpenFile): void => {
    event.preventDefault()
    event.stopPropagation()
    void closeFile(file.path)
  }

// Implémente la logique de focus tab at.
  const focusTabAt = (index: number): void => {
    const target = openFiles[index]
    if (!target) {
      return
    }

    activateFileInPane(target.path, pane)
    window.requestAnimationFrame(() => {
      tabElements.current.get(target.path)?.focus()
    })
  }

// Gère l’action ou l’événement correspondant à handle key down.
  const handleKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    file: OpenFile,
    index: number
  ): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activateFileInPane(file.path, pane)
      return
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusTabAt((index - 1 + openFiles.length) % openFiles.length)
      return
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusTabAt((index + 1) % openFiles.length)
      return
    }

    if (event.key === 'Delete' && event.shiftKey) {
      event.preventDefault()
      void closeFile(file.path)
    }
  }

  if (openFiles.length === 0) {
    return (
      <div className="tabbar tabbar-empty">
        <span>Aucun fichier ouvert</span>
      </div>
    )
  }

  return (
    <div className="tabbar">
      <div
        className="tabbar-scroll"
        role="tablist"
        aria-label={pane === 'secondary' ? 'Fichiers ouverts — secondaire' : 'Fichiers ouverts'}
      >
        {openFiles.map((file, index) => {
          const isActive = activeFilePath === file.path
          const isDragging = draggingPath === file.path
          const isDropTarget = dropTargetPath === file.path && draggingPath !== file.path

          return (
            <div
              key={file.path}
              ref={(element) => {
                if (element) {
                  tabElements.current.set(file.path, element)
                  if (isActive) {
                    activeTabElement.current = element
                  }
                } else {
                  tabElements.current.delete(file.path)
                }
              }}
              className={`editor-tab${isActive ? ' is-active' : ''}${file.isDirty ? ' is-dirty' : ''}${isDragging ? ' is-dragging' : ''}${isDropTarget ? ' is-drop-target' : ''}`}
              role="tab"
              aria-selected={isActive}
              aria-label={`${file.name}${file.isDirty ? ', modifié' : ''}`}
              title={`${file.path}${file.isDirty ? ' — Modifié' : ''}`}
              tabIndex={isActive ? 0 : -1}
              draggable
              onClick={() => {
                activateFileInPane(file.path, pane)
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  void closeFile(file.path)
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setContextMenu({
                  x: Math.max(8, Math.min(event.clientX, window.innerWidth - 234)),
                  y: Math.max(8, Math.min(event.clientY, window.innerHeight - 190)),
                  filePath: file.path
                })
              }}
              onKeyDown={(event) => {
                handleKeyDown(event, file, index)
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', file.path)
                setDraggingPath(file.path)
                setDropTargetPath(null)
              }}
              onDragOver={(event) => {
                if (!draggingPath || draggingPath === file.path) {
                  return
                }

                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropTargetPath(file.path)
              }}
              onDragLeave={() => {
                setDropTargetPath((current) => (current === file.path ? null : current))
              }}
              onDrop={(event) => {
                event.preventDefault()
                const sourcePath = event.dataTransfer.getData('text/plain') || draggingPath
                if (sourcePath && sourcePath !== file.path) {
                  reorderOpenFiles(sourcePath, file.path)
                }
                setDraggingPath(null)
                setDropTargetPath(null)
              }}
              onDragEnd={() => {
                setDraggingPath(null)
                setDropTargetPath(null)
              }}
            >
              <span className="tab-file-icon" aria-hidden="true">
                <LanguageIcon filePath={file.path} size={15} />
              </span>
              <span className="tab-label">{file.name}</span>
              <span className="tab-dirty-indicator" aria-hidden="true" />
              <button
                type="button"
                className="tab-close"
                title={`Fermer ${file.name}`}
                aria-label={`Fermer ${file.name}`}
                onClick={(event) => {
                  handleClose(event, file)
                }}
              >
                <X size={13} strokeWidth={2} />
              </button>
            </div>
          )
        })}
      </div>
        {contextMenu ? (
          <div
            className="tree-context-menu tab-context-menu"
            role="menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onPointerDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
          >
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const file = openFiles.find((candidate) => candidate.path === contextMenu.filePath)
                setContextMenu(null)
                if (!file) return
                void navigator.clipboard.writeText(file.path).catch(() => {
                  useEditorStore.setState({ error: 'Impossible de copier le chemin du fichier.' })
                })
              }}
            >
              <Copy size={14} strokeWidth={1.8} />
              Copier le chemin
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const filePath = contextMenu.filePath
                const otherPane: EditorPane = pane === 'primary' ? 'secondary' : 'primary'
                setContextMenu(null)
                const state = useEditorStore.getState()
                if (otherPane === 'secondary' && !state.splitOpen) {
                  state.toggleSplit()
                }
                useEditorStore.getState().activateFileInPane(filePath, otherPane)
              }}
            >
              <Columns2 size={14} strokeWidth={1.8} />
              Ouvrir dans l’autre volet
            </button>
            <div className="context-menu-separator" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const filePath = contextMenu.filePath
                setContextMenu(null)
                void closeFile(filePath)
              }}
            >
              <X size={14} strokeWidth={1.8} />
              Fermer
            </button>
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => {
                const keepPath = contextMenu.filePath
                setContextMenu(null)
                void (async () => {
                  for (const file of [...useEditorStore.getState().openFiles]) {
                    if (file.path === keepPath) continue
                    await closeFile(file.path)
                    if (useEditorStore.getState().openFiles.some((open) => open.path === file.path)) {
                      break
                    }
                  }
                })()
              }}
            >
              <X size={14} strokeWidth={1.8} />
              Fermer les autres onglets
            </button>
          </div>
        ) : null}
        {openFiles.length > 1 ? (
        <button
          type="button"
          className="tabbar-action"
          title="Fermer tous les onglets"
          aria-label="Fermer tous les onglets"
          onClick={() => {
            void closeAllFiles()
          }}
        >
          <X size={14} strokeWidth={1.8} />
        </button>
      ) : null}
    </div>
  )
}
