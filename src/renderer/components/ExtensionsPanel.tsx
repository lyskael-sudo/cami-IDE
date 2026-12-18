import { Download, Package, Puzzle, RefreshCw, Search, Trash2, ToggleLeft, ToggleRight } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type {
  ExtensionAction,
  InstalledExtension,
  OpenVsxExtension
} from '../../extensions'
import { getErrorMessage, useEditorStore } from '../store/editorStore'
import { extensionThemeId, registerExtensionContributions, runExtensionAction } from '../extensionsRuntime'

type ExtensionTab = 'installed' | 'marketplace'

// Affiche les extensions locales et les extensions publiées dans le catalogue Cami.
export function ExtensionsPanel(): React.JSX.Element {
  const [tab, setTab] = useState<ExtensionTab>('installed')
  const [installed, setInstalled] = useState<InstalledExtension[]>([])
  const [openVsxResults, setOpenVsxResults] = useState<OpenVsxExtension[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [activeOperation, setActiveOperation] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const updateSettings = useEditorStore((state) => state.updateSettings)

  const loadInstalled = useCallback(async (): Promise<void> => {
    const [local, openVsx] = await Promise.all([
      window.electronAPI.extensions.listInstalled(),
      window.electronAPI.extensions.listInstalledOpenVsx()
    ])
    const merged = new Map([...local, ...openVsx].map((extension) => [extension.manifest.id, extension]))
    const extensions = [...merged.values()].sort((left, right) =>
      left.manifest.name.localeCompare(right.manifest.name)
    )
    setInstalled(extensions)
    registerExtensionContributions(extensions)
  }, [])

  const loadMarketplace = useCallback(async (query = searchQuery): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const results = await window.electronAPI.extensions.searchOpenVsx(query)
      setOpenVsxResults(results)
      await loadInstalled()
    } catch (cause) {
      setError(getErrorMessage(cause))
    } finally {
      setLoading(false)
    }
  }, [loadInstalled, searchQuery])

  useEffect(() => {
    void loadInstalled().catch((cause: unknown) => setError(getErrorMessage(cause)))
  }, [loadInstalled])

  const runOperation = async (
    key: string,
    operation: () => Promise<unknown>,
    refreshMarketplace = false
  ): Promise<void> => {
    setActiveOperation(key)
    setError(null)
    try {
      await operation()
      await loadInstalled()
      if (refreshMarketplace) await loadMarketplace(searchQuery)
    } catch (cause) {
      setError(getErrorMessage(cause))
    } finally {
      setActiveOperation(null)
    }
  }

  const invokeAction = (action: ExtensionAction): void => {
    runExtensionAction(action)
  }

  const renderContributionActions = (extension: InstalledExtension): React.JSX.Element | null => {
    const { contributes } = extension.manifest
    const commandById = new Map(contributes.commands.map((command) => [command.id, command]))
    const menuItems = contributes.menus
    const commands = contributes.commands
    if (commands.length === 0 && menuItems.length === 0 && contributes.panels.length === 0 &&
      contributes.themes.length === 0 && contributes.languages.length === 0) {
      return null
    }

    return (
      <div className="extension-contributions">
        {commands.length > 0 || menuItems.length > 0 ? (
          <section>
            <h4>Commandes et menus</h4>
            {commands.map((command) => (
              <button
                type="button"
                key={`${extension.manifest.id}:${command.id}`}
                onClick={() => invokeAction(command.action)}
              >
                {command.title}
              </button>
            ))}
            {menuItems.map((menu) => {
              const command = commandById.get(menu.command)
              return command ? (
                <button
                  type="button"
                  key={`${extension.manifest.id}:menu:${menu.id}`}
                  onClick={() => invokeAction(command.action)}
                >
                  {menu.title}
                </button>
              ) : null
            })}
          </section>
        ) : null}
        {contributes.panels.map((panel) => (
          <details key={`${extension.manifest.id}:${panel.id}`}>
            <summary>{panel.title}</summary>
            <pre className="extension-panel-content">{panel.content}</pre>
          </details>
        ))}
        {contributes.themes.length > 0 ? (
          <section>
            <h4>Thèmes de l’éditeur</h4>
            {contributes.themes.map((theme) => (
              <button
                type="button"
                key={`${extension.manifest.id}:${theme.id}`}
                onClick={() =>
                  updateSettings({
                    theme: extensionThemeId(extension.manifest.id, theme.id)
                  })
                }
              >
                {theme.label}
              </button>
            ))}
          </section>
        ) : null}
        {contributes.languages.length > 0 ? (
          <section>
            <h4>Langages</h4>
            {contributes.languages.map((language) => (
              <p key={`${extension.manifest.id}:${language.id}`}>
                {language.aliases[0] ?? language.id} · {language.extensions.join(', ')}
              </p>
            ))}
          </section>
        ) : null}
      </div>
    )
  }

  const renderMarketplaceItem = (item: OpenVsxExtension): React.JSX.Element => (
    <article className="extension-card" key={item.id}>
      {item.iconUrl ? <img className="extension-card-icon" src={item.iconUrl} alt="" /> : null}
      <div className="extension-card-copy">
        <strong>{item.displayName || item.id}</strong>
        <span>{item.author} · v{item.version}</span>
        <span>
          Version {item.version}
          {item.installedVersion && item.installedVersion !== item.version
            ? ` · installée : ${item.installedVersion}`
            : ''}
        </span>
        <p>{item.description}</p>
      </div>
      <button
        type="button"
        className="extension-action"
        disabled={(item.installedVersion === item.version) || activeOperation !== null}
        onClick={() =>
          void runOperation(item.id, () => window.electronAPI.extensions.installOpenVsx(item.id), true)
        }
      >
        <Download size={13} />
        {item.installedVersion === item.version
          ? 'Installée'
          : item.installed
            ? 'Mettre à jour'
            : 'Installer'}
      </button>
    </article>
  )

  return (
    <section className="sidebar-view extensions-panel" aria-label="Extensions">
      <header className="extensions-header">
        <div>
          <Puzzle size={15} />
          <strong>Extensions</strong>
        </div>
        <button
          type="button"
          title="Actualiser le catalogue"
          aria-label="Actualiser le catalogue"
          disabled={loading}
          onClick={() => void loadMarketplace()}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
        </button>
      </header>
      <nav className="extensions-tabs" aria-label="Navigation des extensions">
        <button
          type="button"
          aria-pressed={tab === 'installed'}
          className={tab === 'installed' ? 'is-active' : ''}
          onClick={() => setTab('installed')}
        >
          Installées ({installed.length})
        </button>
        <button
          type="button"
          aria-pressed={tab === 'marketplace'}
          className={tab === 'marketplace' ? 'is-active' : ''}
          onClick={() => {
            setTab('marketplace')
            void loadMarketplace(searchQuery)
          }}
        >
          Catalogue
        </button>
      </nav>
      <div className="extensions-toolbar">
        {tab === 'marketplace' ? (
          <>
            <form className="extensions-search" onSubmit={(event) => {
              event.preventDefault()
              void loadMarketplace(searchQuery)
            }}>
              <Search size={13} />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Rechercher sur Open VSX"
                aria-label="Rechercher une extension Open VSX"
              />
            </form>
            <p className="extension-host-warning" role="note">
              Les extensions nécessitant un hôte d’extension JavaScript ne sont pas exécutées ;
              seules leurs contributions déclaratives compatibles sont chargées.
            </p>
          </>
        ) : null}
        <button
          type="button"
          disabled={activeOperation !== null}
          onClick={() =>
            void runOperation('local', async () => {
              const result = await window.electronAPI.extensions.installLocal()
              if (!result) return
            })
          }
        >
          <Package size={13} />
          Installer un manifeste local
        </button>
      </div>
      {error ? <div className="extensions-error" role="alert">{error}</div> : null}
      <div className="extensions-list">
        {tab === 'installed' ? (
          <>
            <article className="extension-card extension-intelligence">
              <div className="extension-card-heading">
                <div className="extension-card-copy">
                  <strong>Cami Intelligence</strong>
                  <span>Intégré · complétion · analyse · suggestions</span>
                  <p>Suggestions locales dans Monaco et revue du code via Gole.</p>
                </div>
                <span className="extension-built-in">Actif</span>
              </div>
            </article>
            {installed.length === 0 ? (
            <div className="extensions-empty">
              <Package size={22} />
              <strong>Aucune extension installée</strong>
              <span>Installez un manifeste local ou choisissez une extension du catalogue.</span>
            </div>
          ) : installed.map((extension) => (
            <article className="extension-card extension-installed" key={extension.manifest.id}>
              <div className="extension-card-heading">
                <div className="extension-card-copy">
                  <strong>{extension.manifest.name}</strong>
                  <span>{extension.manifest.publisher} · v{extension.manifest.version} · {extension.source === 'local' ? 'locale' : 'catalogue'}</span>
                  <p>{extension.manifest.description}</p>
                  {extension.manifest.unsupportedFeatures?.length ? (
                    <p className="extension-host-warning" role="note">
                      Hôte d’extension non pris en charge. Le code associé n’est pas exécuté.
                      Fonctionnalités : {extension.manifest.unsupportedFeatures.join(', ')}.
                    </p>
                  ) : null}
                </div>
                <div className="extension-card-actions">
                  <button
                    type="button"
                    title={extension.enabled ? 'Désactiver' : 'Activer'}
                    aria-label={`${extension.enabled ? 'Désactiver' : 'Activer'} ${extension.manifest.name}`}
                    disabled={activeOperation !== null}
                    onClick={() =>
                      void runOperation(
                        extension.manifest.id,
                        () =>
                          extension.manifest.id.includes('.')
                            ? window.electronAPI.extensions.setEnabledOpenVsx(
                                extension.manifest.id,
                                !extension.enabled
                              )
                            : window.electronAPI.extensions.setEnabled(
                                extension.manifest.id,
                                !extension.enabled
                              )
                      )
                    }
                  >
                    {extension.enabled ? <ToggleRight size={17} /> : <ToggleLeft size={17} />}
                  </button>
                  <button
                    type="button"
                    title="Désinstaller"
                    aria-label={`Désinstaller ${extension.manifest.name}`}
                    disabled={activeOperation !== null}
                    onClick={() => {
                      if (window.confirm(`Désinstaller « ${extension.manifest.name} » ?`)) {
                        void runOperation(extension.manifest.id, () =>
                          extension.manifest.id.includes('.')
                            ? window.electronAPI.extensions.uninstallOpenVsx(extension.manifest.id)
                            : window.electronAPI.extensions.uninstall(extension.manifest.id)
                        )
                      }
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
              {extension.enabled ? renderContributionActions(extension) : null}
            </article>
          ))}
          </>
        ) : openVsxResults.length ? (
          openVsxResults.map(renderMarketplaceItem)
        ) : loading ? (
          <div className="extensions-empty"><span>Recherche sur Open VSX…</span></div>
        ) : (
          <div className="extensions-empty">
            <Package size={22} />
            <strong>Aucun résultat</strong>
            <span>Essayez un autre terme de recherche sur Open VSX.</span>
          </div>
        )}
      </div>
    </section>
  )
}
