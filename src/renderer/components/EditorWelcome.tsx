import { FolderOpen, FilePlus2, Search, Keyboard, Globe2 } from 'lucide-react'
import camiIcon from '../../../assets/icons/cami.png'
import { useEditorStore } from '../store/editorStore'
import { formatShortcut, isMacPlatform } from './shortcutLabels'

// Rend le composant EditorWelcome avec son interface et ses interactions.
export function EditorWelcome(): React.JSX.Element {
  const workspace = useEditorStore((state) => state.workspace)
  const openWorkspace = useEditorStore((state) => state.openWorkspace)
  const openCommandPalette = useEditorStore((state) => state.openCommandPalette)
  const beginCreateFile = useEditorStore((state) => state.beginCreateFile)
  const showPanel = useEditorStore((state) => state.showPanel)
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
// Gère l’action ou l’événement correspondant à on click.
      onClick: () => {
        void openWorkspace()
      }
    },
    {
      label: 'Nouveau fichier',
      shortcut: `${modifierKey}+N`,
      icon: <FilePlus2 size={16} strokeWidth={1.8} />,
      disabled: !workspace,
// Gère l’action ou l’événement correspondant à on click.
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
// Gère l’action ou l’événement correspondant à on click.
      onClick: () => {
        openCommandPalette('files')
      }
    },
    {
      label: 'Aperçu Web',
      shortcut: 'Ctrl+Shift+W',
      icon: <Globe2 size={16} strokeWidth={1.8} />,
// Gère l’action ou l’événement correspondant à on click.
      onClick: () => {
        showPanel('web-preview')
      }
    }
  ]

  return (
    <div className="editor-welcome">
      <div className="welcome-mark" aria-hidden="true">
        <img src={camiIcon} alt="" className="welcome-mark-img" />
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
