import { FolderOpen, FilePlus2, Search, Keyboard } from 'lucide-react'
import { useEditorStore } from '../store/editorStore'
import { formatShortcut, isMacPlatform } from './shortcutLabels'

export function EditorWelcome(): React.JSX.Element {
  const workspace = useEditorStore((state) => state.workspace)
  const openWorkspace = useEditorStore((state) => state.openWorkspace)
  const openCommandPalette = useEditorStore((state) => state.openCommandPalette)
  const beginCreateFile = useEditorStore((state) => state.beginCreateFile)
  const modifierKey = isMacPlatform() ? '⌘' : 'Ctrl'

  const quickActions: Array<{
    label: string
    shortcut: string
    icon: React.JSX.Element
    onClick: () => void
    disabled?: boolean
  }> = [
    {
      label: 'Ouvrir un dossier',
      shortcut: `${modifierKey}+O`,
      icon: <FolderOpen size={16} strokeWidth={1.8} />,
      onClick: () => {
        void openWorkspace()
      }
    },
    {
      label: 'Nouveau fichier',
      shortcut: `${modifierKey}+N`,
      icon: <FilePlus2 size={16} strokeWidth={1.8} />,
      disabled: !workspace,
      onClick: () => {
        if (workspace) {
          beginCreateFile(workspace.path)
        }
      }
    },
    {
      label: 'Recherche rapide',
      shortcut: `${modifierKey}+P`,
      icon: <Search size={16} strokeWidth={1.8} />,
      onClick: () => {
        openCommandPalette('files')
      }
    }
  ]

  return (
    <div className="editor-welcome">
      <div className="welcome-mark" aria-hidden="true">
        <span>C</span>
      </div>
      <div className="welcome-heading">
        <h1>Cami</h1>
        <p className="welcome-description">
          {workspace
            ? `Espace de travail : ${workspace.name}`
            : 'Un espace de travail net, rapide et concentré sur votre code.'}
        </p>
      </div>

      <div className="welcome-quick-actions" aria-label="Actions rapides">
        {quickActions.map((action) => (
          <button
            key={action.label}
            type="button"
            className="welcome-quick-action"
            disabled={action.disabled}
            onClick={() => {
              action.onClick()
            }}
          >
            <span className="welcome-quick-action-icon" aria-hidden="true">
              {action.icon}
            </span>
            <span className="welcome-quick-action-label">{action.label}</span>
            <kbd className="welcome-quick-action-shortcut">{action.shortcut}</kbd>
          </button>
        ))}
      </div>

      <p className="welcome-hint">
        <Keyboard size={13} strokeWidth={1.8} />
        Astuce : {formatShortcut('Ctrl+Shift+P')} ouvre toutes les commandes de Cami.
      </p>
    </div>
  )
}
