import {
  Download,
  Package,
  Puzzle,
  RefreshCw,
  Search,
  Trash2,
  ToggleLeft,
  ToggleRight
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { MarketplaceExtension, OpenVsxExtension } from '../../extensions'
import { getErrorMessage, useEditorStore } from '../store/editorStore'
import {
  extensionThemeId,
  registerExtensionContributions,
  runExtensionAction
} from '../extensionsRuntime'
import {
  mergeCatalogResults,
  mergeInstalledExtensions,
  type CatalogFilter,
  type UnifiedCatalogItem,
  type UnifiedInstalledExtension
} from './extensionCatalog'
import { LanguageIcon } from './LanguageIcon'

type ExtensionTab = 'installed' | 'marketplace'

function ExtensionContributionsView({
  extension,
  onSelectTheme
}: {
  extension: UnifiedInstalledExtension
  onSelectTheme: (themeId: string) => void
}): React.JSX.Element | null {
  const { contributes } = extension.manifest
  const commandById = new Map(contributes.commands.map((command) => [command.id, command]))
  if (
    contributes.commands.length === 0 &&
    contributes.menus.length === 0 &&
    contributes.panels.length === 0 &&
    contributes.themes.length === 0 &&
    contributes.languages.length === 0
  ) {
    return null
  }

  return (
    <div className="extension-contributions">
      {contributes.commands.length > 0 || contributes.menus.length > 0 ? (
        <section>
          <h4>Commandes et menus</h4>
          {contributes.commands.map((command) => (
            <button
              type="button"
              key={`${extension.manifest.id}:${command.id}`}
              onClick={() => runExtensionAction(command.action)}
            >
              {command.title}
            </button>
          ))}
          {contributes.menus.map((menu) => {
            const command = commandById.get(menu.command)
            return command ? (
              <button
                type="button"
                key={`${extension.manifest.id}:menu:${menu.id}`}
                onClick={() => runExtensionAction(command.action)}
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
              onClick={() => onSelectTheme(extensionThemeId(extension.manifest.id, theme.id))}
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

/** Panneau unifié combinant extensions locales, catalogue GitHub et Open VSX. */
export function ExtensionsPanel(): React.JSX.Element {
  const [tab, setTab] = useState<ExtensionTab>('installed')
  const [sourceFilter, setSourceFilter] = useState<CatalogFilter>('all')
  const [installed, setInstalled] = useState<UnifiedInstalledExtension[]>([])
  const [githubCatalog, setGithubCatalog] = useState<MarketplaceExtension[]>([])
  const [openVsxResults, setOpenVsxResults] = useState<OpenVsxExtension[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [activeOperation, setActiveOperation] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const updateSettings = useEditorStore((state) => state.updateSettings)
  const themeId = useEditorStore((state) => state.settings.theme)

  const loadInstalled = useCallback(async (): Promise<void> => {
    const [local, openVsx] = await Promise.all([
      window.electronAPI.extensions.listInstalled(),
      window.electronAPI.extensions.listInstalledOpenVsx()
    ])
    const extensions = mergeInstalledExtensions(local, openVsx)
    setInstalled(extensions)
    registerExtensionContributions(extensions)
  }, [])

  const loadMarketplace = useCallback(
    async (query = searchQuery): Promise<void> => {
      setLoading(true)
      setError(null)
      setWarnings([])
      try {
        const [githubResult, openVsxResult] = await Promise.allSettled([
          window.electronAPI.extensions.marketplace(),
          window.electronAPI.extensions.searchOpenVsx(query)
        ])
        const nextWarnings: string[] = []
        if (githubResult.status === 'fulfilled') {
          setGithubCatalog(githubResult.value.extensions)
        } else {
          setGithubCatalog([])
          nextWarnings.push(`GitHub : ${getErrorMessage(githubResult.reason)}`)
        }
        if (openVsxResult.status === 'fulfilled') {
          setOpenVsxResults(openVsxResult.value)
        } else {
          setOpenVsxResults([])
          nextWarnings.push(`Open VSX : ${getErrorMessage(openVsxResult.reason)}`)
        }
        if (nextWarnings.length === 2) {
          setError(nextWarnings.join(' · '))
        } else {
          setWarnings(nextWarnings)
        }
        await loadInstalled()
      } catch (cause) {
        setError(getErrorMessage(cause))
      } finally {
        setLoading(false)
      }
    },
    [loadInstalled, searchQuery]
  )

  useEffect(() => {
    void loadInstalled().catch((cause: unknown) => setError(getErrorMessage(cause)))
  }, [loadInstalled])

  const catalogItems = useMemo(
    () => mergeCatalogResults(githubCatalog, openVsxResults, searchQuery, sourceFilter),
    [githubCatalog, openVsxResults, searchQuery, sourceFilter]
  )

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

  const renderInstalledIcon = (extension: UnifiedInstalledExtension): React.JSX.Element => {
    const iconUrl =
      extension.origin === 'open-vsx'
        ? openVsxResults.find(
            (item) => item.id.toLocaleLowerCase() === extension.manifest.id.toLocaleLowerCase()
          )?.iconUrl
        : null
    return iconUrl ? (
      <img className="extension-card-icon" src={iconUrl} alt="" />
    ) : (
      <span className="extension-card-icon extension-manifest-icon">
        <LanguageIcon
          kind="extension"
          languageId={
            extension.manifest.contributes.languages[0]?.id ??
            extension.manifest.contributes.grammars[0]?.language
          }
          size={16}
        />
      </span>
    )
  }

  const originLabel = (origin: UnifiedInstalledExtension['origin']): string =>
    origin === 'local' ? 'Locale' : origin === 'github' ? 'GitHub' : 'Open VSX'

  const renderCatalogItem = (item: UnifiedCatalogItem): React.JSX.Element => (
    <article className="extension-card" key={item.key}>
      {item.iconUrl ? (
        <img className="extension-card-icon" src={item.iconUrl} alt="" />
      ) : (
        <span className="extension-card-icon extension-manifest-icon">
          <LanguageIcon kind="extension" size={16} />
        </span>
      )}
      <div className="extension-card-copy">
        <strong>{item.displayName}</strong>
        <span>
          {item.author} · v{item.version}
        </span>
        <div className="extension-badges">
          <span className={`extension-badge ${item.source === 'github' ? 'is-active' : 'is-neutral'}`}>
            {item.source === 'github' ? 'GitHub' : 'Open VSX'}
          </span>
          {item.installedVersion && item.installedVersion !== item.version ? (
            <span className="extension-badge is-warning">MAJ v{item.installedVersion}</span>
          ) : null}
        </div>
        <p>{item.description}</p>
      </div>
      <button
        type="button"
        className="extension-action"
        disabled={item.installedVersion === item.version || activeOperation !== null}
        onClick={() =>
          void runOperation(
            item.key,
            () =>
              item.source === 'github'
                ? window.electronAPI.extensions.install(item.id)
                : window.electronAPI.extensions.installOpenVsx(item.id),
            true
          )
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
          title="Actualiser le catalogue unifié"
          aria-label="Actualiser le catalogue unifié"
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
          Catalogue unifié
        </button>
      </nav>
      <div className="extensions-toolbar">
        {tab === 'marketplace' ? (
          <>
            <form
              className="extensions-search"
              onSubmit={(event) => {
                event.preventDefault()
                void loadMarketplace(searchQuery)
              }}
            >
              <Search size={13} />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Rechercher (GitHub + Open VSX)"
                aria-label="Rechercher une extension sur GitHub et Open VSX"
              />
            </form>
            <div className="extensions-source-filters" role="group" aria-label="Filtrer par source">
              {(['all', 'github', 'open-vsx'] as CatalogFilter[]).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  className={sourceFilter === filter ? 'is-active' : ''}
                  aria-pressed={sourceFilter === filter}
                  onClick={() => setSourceFilter(filter)}
                >
                  {filter === 'all' ? 'Toutes' : filter === 'github' ? 'GitHub' : 'Open VSX'}
                </button>
              ))}
            </div>
            <p className="extension-host-warning" role="note">
              Catalogue unifié GitHub & Open VSX. Aucun code JavaScript tiers n’est exécuté :
              seules les contributions déclaratives compatibles sont chargées.
            </p>
          </>
        ) : null}
        <button
          type="button"
          disabled={activeOperation !== null}
          onClick={() =>
            void runOperation('local', async () => {
              await window.electronAPI.extensions.installLocal()
            })
          }
        >
          <Package size={13} />
          Installer un manifeste local
        </button>
      </div>
      {error ? <div className="extensions-error" role="alert">{error}</div> : null}
      {warnings.map((warning) => (
        <div className="extension-host-warning" role="status" key={warning}>
          {warning}
        </div>
      ))}
      <div className="extensions-list">
        {tab === 'installed' ? (
          <>
            <article className="extension-card extension-intelligence">
              <div className="extension-card-heading">
                <div className="extension-card-copy">
                  <strong>Cami Intelligence</strong>
                  <span>Intégré · LSP · inline · diagnostics · snippets</span>
                  <p>Moteur IntelliSense unifié avec profils Python, Bash et C/C++.</p>
                </div>
                <span className="extension-built-in">Actif</span>
              </div>
            </article>
            {installed.length === 0 ? (
              <div className="extensions-empty">
                <Package size={22} />
                <strong>Aucune extension installée</strong>
                <span>Installez un manifeste local ou parcourez le catalogue unifié.</span>
              </div>
            ) : (
              installed.map((extension) => (
                <article className="extension-card extension-installed" key={`${extension.origin}:${extension.manifest.id}`}>
                  <div className="extension-card-heading">
                    {renderInstalledIcon(extension)}
                    <div className="extension-card-copy">
                      <strong>{extension.manifest.name}</strong>
                      <span>
                        {extension.manifest.publisher} · v{extension.manifest.version}
                      </span>
                      <div className="extension-badges">
                        <span className={`extension-badge ${extension.origin === 'github' ? 'is-active' : 'is-neutral'}`}>
                          {originLabel(extension.origin)}
                        </span>
                        {extension.manifest.unsupportedFeatures?.length ? (
                          <span className="extension-badge is-warning">Hôte JS non supporté</span>
                        ) : null}
                        {extension.manifest.contributes.themes.length > 0 ? (
                          <span
                            className={`extension-badge${
                              extension.enabled &&
                              extension.manifest.contributes.themes.some(
                                (theme) => themeId === extensionThemeId(extension.manifest.id, theme.id)
                              )
                                ? ' is-active'
                                : ' is-neutral'
                            }`}
                          >
                            Thème
                          </span>
                        ) : null}
                        {extension.manifest.contributes.grammars.length > 0 ? (
                          <span className={`extension-badge${extension.enabled ? ' is-active' : ' is-neutral'}`}>
                            Grammaire
                          </span>
                        ) : null}
                      </div>
                      <p>{extension.manifest.description}</p>
                    </div>
                    <div className="extension-card-actions">
                      <button
                        type="button"
                        title={extension.enabled ? 'Désactiver' : 'Activer'}
                        aria-label={`${extension.enabled ? 'Désactiver' : 'Activer'} ${extension.manifest.name}`}
                        disabled={activeOperation !== null}
                        onClick={() =>
                          void runOperation(extension.manifest.id, () =>
                            extension.origin === 'open-vsx'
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
                              extension.origin === 'open-vsx'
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
                  {extension.enabled ? (
                    <ExtensionContributionsView
                      extension={extension}
                      onSelectTheme={(nextThemeId) => updateSettings({ theme: nextThemeId })}
                    />
                  ) : null}
                </article>
              ))
            )}
          </>
        ) : catalogItems.length > 0 ? (
          catalogItems.map(renderCatalogItem)
        ) : loading ? (
          <div className="extensions-empty">
            <span>Recherche sur GitHub et Open VSX…</span>
          </div>
        ) : (
          <div className="extensions-empty">
            <Package size={22} />
            <strong>Aucun résultat</strong>
            <span>Essayez un autre terme de recherche ou filtre de source.</span>
          </div>
        )}
      </div>
    </section>
  )
}
