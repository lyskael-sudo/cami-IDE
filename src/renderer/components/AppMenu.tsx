import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  AlignJustify,
  Bug,
  CircleHelp,
  CircleStop,
  Clipboard,
  Code2,
  Columns2,
  Copy,
  File,
  FilePlus2,
  Files,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Globe2,
  ListChecks,
  ListTree,
  MoveLeft,
  MoveRight,
  PanelLeft,
  Pencil,
  Play,
  Redo2,
  Save,
  SaveAll,
  Scissors,
  Search,
  Settings,
  ScrollText,
  Terminal,
  Undo2,
  type LucideIcon
} from 'lucide-react'
import type { MenuCommand } from '../../menuCommands'
import { useEditorStore } from '../store/editorStore'
import { formatShortcut } from './shortcutLabels'

interface AppMenuItem {
  label: string
  command: MenuCommand
  shortcut?: string
}

interface AppMenuGroup {
  label: string
  icon: LucideIcon
  items: (AppMenuItem | null)[]
}

const menuGroups: AppMenuGroup[] = [
  {
    label: 'Fichier',
    icon: File,
    items: [
      { label: 'Ouvrir rapidement un fichier…', command: 'quick-open', shortcut: 'Ctrl+P' },
      { label: 'Ouvrir un dossier…', command: 'open-workspace', shortcut: 'Ctrl+O' },
      null,
      { label: 'Nouveau fichier', command: 'new-file', shortcut: 'Ctrl+N' },
      { label: 'Nouveau dossier', command: 'new-folder', shortcut: 'Ctrl+Shift+N' },
      null,
      { label: 'Enregistrer', command: 'save-active', shortcut: 'Ctrl+S' },
      { label: 'Enregistrer tout', command: 'save-all', shortcut: 'Ctrl+Alt+S' },
      null,
      { label: 'Fermer l’onglet', command: 'close-active-tab', shortcut: 'Ctrl+W' },
      { label: 'Fermer tous les onglets', command: 'close-all-tabs' },
      null,
      { label: 'Paramètres', command: 'show-settings', shortcut: 'Ctrl+U' }
    ]
  },
  {
    label: 'Édition',
    icon: Pencil,
    items: [
      { label: 'Annuler', command: 'editor-undo', shortcut: 'Ctrl+Z' },
      { label: 'Rétablir', command: 'editor-redo', shortcut: 'Ctrl+Shift+Z' },
      null,
      { label: 'Couper', command: 'editor-cut', shortcut: 'Ctrl+X' },
      { label: 'Copier', command: 'editor-copy', shortcut: 'Ctrl+C' },
      { label: 'Coller', command: 'editor-paste', shortcut: 'Ctrl+V' },
      { label: 'Tout sélectionner', command: 'editor-select-all', shortcut: 'Ctrl+A' },
      null,
      { label: 'Formater le document', command: 'format-document', shortcut: 'Shift+Alt+F' }
    ]
  },
  {
    label: 'Sélection',
    icon: AlignJustify,
    items: [
      { label: 'Dupliquer la ligne vers le bas', command: 'cursor-line-down-select', shortcut: 'Alt+Shift+Down' },
      { label: 'Dupliquer la ligne vers le haut', command: 'cursor-line-up-select', shortcut: 'Alt+Shift+Up' },
      null,
      { label: 'Ajouter un curseur au-dessus', command: 'add-cursor-above', shortcut: 'Ctrl+Alt+Up' },
      { label: 'Ajouter un curseur en dessous', command: 'add-cursor-below', shortcut: 'Ctrl+Alt+Down' },
      null,
      { label: 'Sélectionner toutes les occurrences', command: 'select-all-occurrences', shortcut: 'Ctrl+Shift+L' },
      { label: 'Sélectionner l’occurrence suivante', command: 'select-next-occurrence', shortcut: 'Ctrl+D' },
      { label: 'Sélectionner toute la ligne', command: 'select-line', shortcut: 'Ctrl+L' },
      null,
      { label: 'Étendre la sélection', command: 'expand-selection', shortcut: 'Shift+Alt+Right' },
      { label: 'Réduire la sélection', command: 'shrink-selection', shortcut: 'Shift+Alt+Left' }
    ]
  },
  {
    label: 'Accéder',
    icon: Search,
    items: [
      { label: 'Ouvrir un fichier…', command: 'quick-open', shortcut: 'Ctrl+P' },
      { label: 'Ouvrir un fichier dans l’autre volet…', command: 'quick-open-side' },
      { label: 'Aller à la ligne…', command: 'go-to-line', shortcut: 'Ctrl+G' },
      null,
      { label: 'Aller à la définition', command: 'go-to-definition', shortcut: 'F12' },
      { label: 'Aller à la déclaration', command: 'go-to-declaration', shortcut: 'Ctrl+F12' },
      { label: 'Aller aux références', command: 'go-to-references', shortcut: 'Shift+F12' },
      { label: 'Aller à l’implémentation', command: 'go-to-implementation', shortcut: 'Alt+F12' },
      null,
      { label: 'Naviguer en arrière', command: 'navigate-back', shortcut: 'Ctrl+Alt+Left' },
      { label: 'Naviguer en avant', command: 'navigate-forward', shortcut: 'Ctrl+Alt+Right' },
      { label: 'Fichier suivant', command: 'next-editor', shortcut: 'Ctrl+Tab' },
      { label: 'Fichier précédent', command: 'previous-editor', shortcut: 'Ctrl+Shift+Tab' }
    ]
  },
  {
    label: 'Affichage',
    icon: Files,
    items: [
      { label: 'Palette de commandes…', command: 'command-palette', shortcut: 'Ctrl+Shift+P' },
      { label: 'Rechercher dans le dossier', command: 'focus-search', shortcut: 'Ctrl+Shift+F' },
      null,
      { label: 'Afficher/masquer la barre latérale', command: 'toggle-sidebar', shortcut: 'Ctrl+B' },
      { label: 'Afficher/masquer le panneau', command: 'toggle-panel', shortcut: 'Ctrl+J' },
      { label: 'Diviser l’éditeur', command: 'split-editor', shortcut: 'Ctrl+\\' },
      { label: 'Fermer la division', command: 'close-split-editor' },
      { label: 'Problèmes', command: 'show-problems', shortcut: 'Ctrl+Shift+M' },
      { label: 'Sortie', command: 'show-output', shortcut: 'Ctrl+Shift+U' },
      null,
      { label: 'Contrôle de source', command: 'show-git', shortcut: 'Ctrl+Shift+G' },
      { label: 'Exécution et débogage', command: 'show-debug', shortcut: 'Ctrl+Shift+D' },
      { label: 'Tâches', command: 'show-tasks' },
      { label: 'Console de débogage', command: 'show-debug-console', shortcut: 'Ctrl+Shift+Y' },
      { label: 'Aperçu Web', command: 'show-web-preview', shortcut: 'Ctrl+Shift+W' },
      { label: 'Symboles du fichier', command: 'show-symbols', shortcut: 'Ctrl+Shift+O' },
      { label: 'Symboles du dossier', command: 'workspace-symbols', shortcut: 'Ctrl+T' }
    ]
  },
  {
    label: 'Exécuter',
    icon: Play,
    items: [
      { label: 'Démarrer ou continuer', command: 'debug-start-or-continue', shortcut: 'F5' },
      { label: 'Arrêter le débogage', command: 'debug-stop', shortcut: 'Shift+F5' },
      null,
      { label: 'Pas à pas par-dessus', command: 'debug-step-over', shortcut: 'F10' },
      { label: 'Pas à pas dans', command: 'debug-step-into', shortcut: 'F11' },
      { label: 'Sortir de la fonction', command: 'debug-step-out', shortcut: 'Shift+F11' },
      { label: 'Activer/désactiver le point d’arrêt', command: 'debug-toggle-breakpoint', shortcut: 'F9' },
      null,
      { label: 'Exécuter une tâche…', command: 'run-task', shortcut: 'Ctrl+Shift+B' }
    ]
  },
  {
    label: 'Terminal',
    icon: Terminal,
    items: [
      { label: 'Afficher/masquer le terminal', command: 'toggle-terminal', shortcut: 'Ctrl+`' }
    ]
  },
  {
    label: 'Aide',
    icon: CircleHelp,
    items: [{ label: 'À propos de Cami', command: 'show-about' }]
  }
]

const COMMAND_ICONS: Partial<Record<MenuCommand, LucideIcon>> = {
  'open-workspace': FolderOpen,
  'quick-open': Search,
  'quick-open-side': Columns2,
  'new-file': FilePlus2,
  'new-folder': FolderPlus,
  'save-active': Save,
  'save-all': SaveAll,
  'close-active-tab': File,
  'close-all-tabs': Files,
  'show-settings': Settings,
  'editor-undo': Undo2,
  'editor-redo': Redo2,
  'editor-cut': Scissors,
  'editor-copy': Copy,
  'editor-paste': Clipboard,
  'editor-select-all': AlignJustify,
  'format-document': Code2,
  'cursor-line-down-select': MoveRight,
  'cursor-line-up-select': MoveLeft,
  'add-cursor-above': MoveLeft,
  'add-cursor-below': MoveRight,
  'select-all-occurrences': AlignJustify,
  'select-next-occurrence': Search,
  'select-line': AlignJustify,
  'expand-selection': MoveRight,
  'shrink-selection': MoveLeft,
  'go-to-line': Search,
  'go-to-definition': Code2,
  'go-to-declaration': Code2,
  'go-to-references': Files,
  'go-to-implementation': Code2,
  'navigate-back': MoveLeft,
  'navigate-forward': MoveRight,
  'next-editor': Files,
  'previous-editor': Files,
  'command-palette': Search,
  'focus-search': Search,
  'toggle-sidebar': PanelLeft,
  'toggle-panel': PanelLeft,
  'split-editor': Columns2,
  'close-split-editor': Columns2,
  'show-problems': AlertTriangle,
  'show-output': ScrollText,
  'show-git': GitBranch,
  'show-debug': Bug,
  'show-tasks': ListChecks,
  'show-debug-console': Bug,
  'show-web-preview': Globe2,
  'show-symbols': ListTree,
  'workspace-symbols': ListTree,
  'debug-start-or-continue': Play,
  'debug-stop': CircleStop,
  'debug-step-over': MoveRight,
  'debug-step-into': MoveRight,
  'debug-step-out': MoveLeft,
  'debug-toggle-breakpoint': Bug,
  'run-task': ListChecks,
  'toggle-terminal': Terminal,
  'show-about': CircleHelp
}

// Affiche les menus principaux et gère leur navigation au clavier et à la souris.
export function AppMenu(): React.JSX.Element {
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const menuRef = useRef<HTMLElement>(null)

  useEffect(() => {
    // Ferme le menu lorsqu’on clique à l’extérieur ou qu’on appuie sur Échap.
    const handlePointerDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setOpenGroup(null)
      }
    }
    // Ferme le menu ouvert avec la touche Échap.
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpenGroup(null)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  // Exécute une commande et affiche dans la sortie toute erreur IPC.
  const execute = (command: MenuCommand): void => {
    setOpenGroup(null)
    void window.electronAPI.menu.execute(command).catch((error: unknown) => {
      const state = useEditorStore.getState()
      state.appendOutput(
        'error',
        `Impossible d’exécuter la commande du menu : ${
          error instanceof Error ? error.message : String(error)
        }`
      )
      state.showPanel('output')
    })
  }

  return (
    <nav ref={menuRef} className="app-menu-bar" aria-label="Menu principal">
      {menuGroups.map((group) => {
        const isOpen = openGroup === group.label
        const menuId = `app-menu-${group.label.toLocaleLowerCase()}`
        return (
          <div
            key={group.label}
            className="app-menu-group"
            onMouseEnter={() => {
              if (openGroup) {
                setOpenGroup(group.label)
              }
            }}
          >
            <button
              type="button"
              className={`app-menu-trigger${isOpen ? ' is-open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-controls={menuId}
              onClick={() => setOpenGroup(isOpen ? null : group.label)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setOpenGroup(group.label)
                  const groupElement = event.currentTarget.parentElement
                  requestAnimationFrame(() => {
                    groupElement?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
                  })
                }
              }}
            >
              <group.icon size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{group.label}</span>
            </button>
            {isOpen ? (
              <div id={menuId} className="app-menu-popup" role="menu" aria-label={group.label}>
                {group.items.map((item, index) =>
                  item ? (
                    <button
                      key={item.command + index}
                      type="button"
                      role="menuitem"
                      className="app-menu-item"
                      onClick={() => execute(item.command)}
                      onKeyDown={(event) => {
                        const menuItems = Array.from(
                          event.currentTarget
                            .closest('[role="menu"]')
                            ?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []
                        )
                        const index = menuItems.indexOf(event.currentTarget)
                        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                          event.preventDefault()
                          const direction = event.key === 'ArrowDown' ? 1 : -1
                          menuItems[(index + direction + menuItems.length) % menuItems.length]?.focus()
                        } else if (event.key === 'Home') {
                          event.preventDefault()
                          menuItems[0]?.focus()
                        } else if (event.key === 'End') {
                          event.preventDefault()
                          menuItems.at(-1)?.focus()
                        } else if (event.key === 'Escape') {
                          setOpenGroup(null)
                          event.currentTarget
                            .closest('.app-menu-group')
                            ?.querySelector<HTMLButtonElement>('.app-menu-trigger')
                            ?.focus()
                        }
                      }}
                    >
                      <span className="app-menu-item-label">
                        {(() => {
                          const Icon = COMMAND_ICONS[item.command] ?? CircleHelp
                          return <Icon size={13} strokeWidth={1.8} aria-hidden="true" />
                        })()}
                        <span>{item.label}</span>
                      </span>
                      {item.shortcut ? (
                        <kbd>{formatShortcut(item.shortcut)}</kbd>
                      ) : null}
                    </button>
                  ) : (
                    <div key={`separator-${index}`} className="app-menu-separator" role="separator" />
                  )
                )}
              </div>
            ) : null}
          </div>
        )
      })}
    </nav>
  )
}
