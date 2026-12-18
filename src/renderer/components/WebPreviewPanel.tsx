import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FolderOpen,
  Globe,
  LoaderCircle,
  Play,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Square
} from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type {
  BrowserPreviewEngine,
  WebPreviewServerMode
} from '../../preload'
import { getErrorMessage, useEditorStore } from '../store/editorStore'

// Présente les commandes et l’aperçu intégré du navigateur Web du workspace.
export function WebPreviewPanel(): React.JSX.Element {
  const workspace = useEditorStore((state) => state.workspace)
  const workspaceTrust = useEditorStore((state) =>
    state.workspaceTrust?.workspacePath === state.workspace?.path
      ? state.workspaceTrust
      : null
  )
  const workspaceTrustLoading = useEditorStore((state) => state.workspaceTrustLoading)
  const workspaceTrustSaving = useEditorStore((state) => state.workspaceTrustSaving)
  const workspaceTrustError = useEditorStore((state) => state.workspaceTrustError)
  const openWorkspace = useEditorStore((state) => state.openWorkspace)
  const setWorkspaceTrust = useEditorStore((state) => state.setWorkspaceTrust)
  const appendOutput = useEditorStore((state) => state.appendOutput)
  const [engine, setEngine] = useState<BrowserPreviewEngine>(
    window.electronAPI.platform === 'linux' ? 'webkit' : 'chromium'
  )
  const [url, setUrl] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [serverMode, setServerMode] = useState<WebPreviewServerMode | null>(null)
  const [previewFrameUrl, setPreviewFrameUrl] = useState<string | null>(null)
  const [message, setMessage] = useState('Saisissez une adresse locale ou démarrez un serveur.')
  const isWorkspaceTrusted = workspaceTrust?.decision === 'trusted'

  useEffect(() => {
    // Synchronise l’adresse, le serveur, l’aperçu et les erreurs avec les événements IPC.
    return window.electronAPI.browserPreview.onEvent((event) => {
      if (event.type === 'state') {
        setIsOpen(event.state !== 'closed')
      } else if (event.type === 'navigation') {
        setUrl(event.url)
      } else if (event.type === 'title') {
        setMessage(event.title)
      } else if (event.type === 'error') {
        setMessage(event.message)
        appendOutput('error', event.message)
      } else if (event.type === 'server') {
        setServerMode(event.state === 'started' ? event.mode ?? null : null)
        if (event.url) {
          setUrl(event.url)
          setPreviewFrameUrl(event.url)
        } else if (event.state === 'stopped') {
          setPreviewFrameUrl(null)
        }
        setMessage(
          event.state === 'started'
            ? `Serveur ${event.mode === 'php' ? 'PHP' : 'statique'} démarré.`
            : 'Serveur de prévisualisation arrêté.'
        )
      } else if (event.type === 'server-output') {
        appendOutput('info', `[Aperçu Web] ${event.text}`)
      }
    })
  }, [appendOutput])

  // Exécute une action du navigateur en affichant son état et ses erreurs.
  const run = async (label: string, operation: () => Promise<unknown>): Promise<void> => {
    setIsBusy(true)
    try {
      await operation()
      setMessage(label)
    } catch (error) {
      const errorMessage = getErrorMessage(error)
      setMessage(errorMessage)
      appendOutput('error', `[Aperçu Web] ${errorMessage}`)
    } finally {
      setIsBusy(false)
    }
  }

  // Valide le formulaire puis ouvre le navigateur ou navigue vers l’adresse saisie.
  const navigate = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const operation = isOpen
      ? () => window.electronAPI.browserPreview.navigate(url)
      : () => window.electronAPI.browserPreview.open(engine, url)
    void run(isOpen ? 'Navigation envoyée.' : 'Navigateur ouvert.', operation)
  }

  // Démarre le serveur choisi et charge son adresse dans l’aperçu intégré.
  const startServer = (mode: WebPreviewServerMode): void => {
    void run('Serveur démarré.', async () => {
      const serverUrl = await window.electronAPI.browserPreview.startServer(mode)
      setUrl(serverUrl)
      setPreviewFrameUrl(serverUrl)
    })
  }

  return (
    <section className="web-preview-panel" aria-label="Prévisualisation Web">
      <header className="web-preview-toolbar">
        <div className="web-preview-engine">
          <Globe size={14} strokeWidth={1.8} />
          <label htmlFor="web-preview-engine">Navigateur Cami</label>
          <select
            id="web-preview-engine"
            value={engine}
            onChange={(event) => {
              const value = event.currentTarget.value
              if (value === 'chromium' || value === 'webkit') {
                setEngine(value)
              }
            }}
          >
            <option value="chromium">Chromium · multiplateforme</option>
            <option value="webkit" disabled={window.electronAPI.platform !== 'linux'}>
              WebKit · Linux
            </option>
          </select>
        </div>
        <div className="web-preview-controls">
          <button
            type="button"
            className="icon-button"
            title="Précédent"
            aria-label="Précédent"
            disabled={!isOpen || isBusy}
            onClick={() => {
              void run('Retour dans l’historique.', () => window.electronAPI.browserPreview.back())
            }}
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Suivant"
            aria-label="Suivant"
            disabled={!isOpen || isBusy}
            onClick={() => {
              void run('Avance dans l’historique.', () => window.electronAPI.browserPreview.forward())
            }}
          >
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Actualiser"
            aria-label="Actualiser"
            disabled={!isOpen || isBusy}
            onClick={() => {
              void run('Page actualisée.', () => window.electronAPI.browserPreview.reload())
            }}
          >
            <RotateCw size={13} />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Fermer le navigateur"
            aria-label="Fermer le navigateur"
            disabled={!isOpen || isBusy}
            onClick={() => {
              void run('Navigateur fermé.', () => window.electronAPI.browserPreview.close())
            }}
          >
            <Square size={13} />
          </button>
        </div>
      </header>

      <form className="web-preview-address" onSubmit={navigate}>
        <input
          aria-label="Adresse de prévisualisation"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="http://localhost:3000"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="url"
          autoCorrect="off"
        />
        <button type="submit" className="primary-button" disabled={isBusy || !url.trim()}>
          {isBusy ? (
            <LoaderCircle size={13} className="spin" />
          ) : isOpen ? (
            <ExternalLink size={13} />
          ) : (
            <Globe size={13} />
          )}
          {isOpen ? 'Naviguer' : 'Ouvrir'}
        </button>
      </form>

      <div className="web-preview-status" role="status" aria-live="polite">
        {isBusy ? <LoaderCircle size={12} className="spin" /> : <span className="web-preview-dot" />}
        <span title={message}>{message}</span>
      </div>

      <div className="web-preview-servers">
        {!workspace ? (
          <div className="web-preview-access is-warning">
            <FolderOpen size={16} />
            <div>
              <strong>Ouvre un workspace pour commencer</strong>
              <span>Choisis le dossier de ton site web avant de lancer son serveur.</span>
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => void openWorkspace()}
            >
              <FolderOpen size={13} />
              Ouvrir un dossier
            </button>
          </div>
        ) : !isWorkspaceTrusted ? (
          <div className="web-preview-access is-warning">
            <ShieldAlert size={16} />
            <div>
              <strong>
                {workspaceTrustLoading
                  ? 'Vérification de l’autorisation…'
                  : workspaceTrust?.decision === 'restricted'
                    ? 'Workspace en mode restreint'
                    : 'Autorisation requise'}
              </strong>
              <span>
                Le serveur exécutera le code de « {workspace.name} ». Approuve ce dossier
                seulement si tu lui fais confiance.
              </span>
              {workspaceTrustError ? (
                <span className="web-preview-access-error" role="alert">
                  {workspaceTrustError}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              className="secondary-button"
              disabled={workspaceTrustLoading || workspaceTrustSaving}
              onClick={() => void setWorkspaceTrust('trusted')}
            >
              {workspaceTrustSaving ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <ShieldCheck size={13} />
              )}
              {workspaceTrustSaving ? 'Enregistrement…' : 'Faire confiance'}
            </button>
            {workspaceTrust?.decision !== 'restricted' ? (
              <button
                type="button"
                className="web-preview-restricted"
                disabled={workspaceTrustLoading || workspaceTrustSaving}
                onClick={() => void setWorkspaceTrust('restricted')}
              >
                Continuer en mode restreint
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="web-preview-servers-heading">
          <strong>Serveur du workspace</strong>
          {serverMode ? (
            <button
              type="button"
              className="web-preview-stop"
              onClick={() => {
                void run('Serveur arrêté.', () => window.electronAPI.browserPreview.stopServer())
              }}
            >
              Arrêter
            </button>
          ) : null}
        </div>
        <p>
          Prévisualisez HTML, CSS et JavaScript directement. Le serveur PHP exécute aussi les
          fichiers `.php` si PHP est installé.
        </p>
        <div className="web-preview-server-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={!workspace || !isWorkspaceTrusted || isBusy || serverMode !== null}
            title={
              !isWorkspaceTrusted
                ? 'Approuvez le workspace pour exécuter son code.'
                : 'Sert le workspace localement sans exécuter PHP.'
            }
            onClick={() => startServer('static')}
          >
            <Play size={13} />
            Serveur statique
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!workspace || !isWorkspaceTrusted || isBusy || serverMode !== null}
            title={
              !isWorkspaceTrusted
                ? 'Approuvez le workspace pour exécuter son code.'
                : 'Démarre php -S sur le workspace.'
            }
            onClick={() => startServer('php')}
          >
            <Play size={13} />
            Serveur PHP
          </button>
        </div>
      </div>
      {previewFrameUrl ? (
        <iframe
          className="web-preview-frame"
          title="Aperçu de l’application Web"
          src={previewFrameUrl}
          sandbox="allow-downloads allow-forms allow-modals allow-popups allow-same-origin allow-scripts"
        />
      ) : (
        <div className="web-preview-placeholder">
          <Globe size={24} strokeWidth={1.4} />
          <strong>Votre site s’affichera ici</strong>
          <span>Démarrez un serveur statique ou PHP pour exécuter le projet dans Cami.</span>
        </div>
      )}
    </section>
  )
}
