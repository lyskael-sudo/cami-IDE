import type {
  InstalledExtension,
  MarketplaceExtension,
  OpenVsxExtension
} from '../../extensions'

export type CatalogSource = 'github' | 'open-vsx'
export type CatalogFilter = 'all' | CatalogSource

export interface UnifiedInstalledExtension extends InstalledExtension {
  origin: 'local' | 'github' | 'open-vsx'
}

export interface UnifiedCatalogItem {
  key: string
  id: string
  displayName: string
  author: string
  version: string
  description: string
  source: CatalogSource
  iconUrl: string | null
  installed: boolean
  installedVersion: string | null
}

/** Fusionne les extensions installées locales/GitHub et Open VSX sans collision d'origine. */
export function mergeInstalledExtensions(
  localAndGithub: InstalledExtension[],
  openVsx: InstalledExtension[]
): UnifiedInstalledExtension[] {
  const merged = new Map<string, UnifiedInstalledExtension>()
  for (const extension of localAndGithub) {
    merged.set(extension.manifest.id, {
      ...extension,
      origin: extension.source === 'local' ? 'local' : 'github'
    })
  }
  for (const extension of openVsx) {
    if (!merged.has(extension.manifest.id)) {
      merged.set(extension.manifest.id, { ...extension, origin: 'open-vsx' })
    }
  }
  return [...merged.values()].sort((left, right) =>
    left.manifest.name.localeCompare(right.manifest.name)
  )
}

/** Fusionne les catalogues GitHub et Open VSX en filtrant par requête et origine. */
export function mergeCatalogResults(
  githubExtensions: MarketplaceExtension[],
  openVsxExtensions: OpenVsxExtension[],
  query: string,
  filter: CatalogFilter
): UnifiedCatalogItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const items: UnifiedCatalogItem[] = []

  if (filter === 'all' || filter === 'github') {
    for (const extension of githubExtensions) {
      const haystack = `${extension.id} ${extension.description}`.toLocaleLowerCase()
      if (normalizedQuery && !haystack.includes(normalizedQuery)) continue
      items.push({
        key: `github:${extension.id}`,
        id: extension.id,
        displayName: extension.id,
        author: 'Cami GitHub',
        version: extension.version,
        description: extension.description,
        source: 'github',
        iconUrl: null,
        installed: extension.installed,
        installedVersion: extension.installedVersion
      })
    }
  }

  if (filter === 'all' || filter === 'open-vsx') {
    for (const extension of openVsxExtensions) {
      items.push({
        key: `open-vsx:${extension.id}`,
        id: extension.id,
        displayName: extension.displayName || extension.id,
        author: extension.author,
        version: extension.version,
        description: extension.description,
        source: 'open-vsx',
        iconUrl: extension.iconUrl,
        installed: extension.installed,
        installedVersion: extension.installedVersion
      })
    }
  }

  return items.sort((left, right) => {
    if (left.installed !== right.installed) return left.installed ? -1 : 1
    if (left.source !== right.source) return left.source === 'github' ? -1 : 1
    return left.displayName.localeCompare(right.displayName)
  })
}
