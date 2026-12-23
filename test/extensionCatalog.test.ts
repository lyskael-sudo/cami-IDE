import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mergeCatalogResults,
  mergeInstalledExtensions
} from '../src/renderer/components/extensionCatalog'
import type {
  InstalledExtension,
  MarketplaceExtension,
  OpenVsxExtension
} from '../src/extensions'

function makeInstalled(
  id: string,
  name: string,
  source: 'local' | 'marketplace'
): InstalledExtension {
  return {
    manifest: {
      id,
      name,
      publisher: 'test',
      version: '1.0.0',
      description: 'desc',
      contributes: { commands: [], menus: [], panels: [], themes: [], languages: [], grammars: [] }
    },
    enabled: true,
    source
  }
}

test('merges local, GitHub, and Open VSX installed extensions with accurate origin', () => {
  const merged = mergeInstalledExtensions(
    [makeInstalled('alpha-local', 'Alpha', 'local'), makeInstalled('beta-gh', 'Beta', 'marketplace')],
    [makeInstalled('dracula-theme.theme-dracula', 'Dracula', 'marketplace'), makeInstalled('beta-gh', 'Beta Dup', 'marketplace')]
  )

  assert.equal(merged.length, 3)
  assert.equal(merged.find((item) => item.manifest.id === 'alpha-local')?.origin, 'local')
  assert.equal(merged.find((item) => item.manifest.id === 'beta-gh')?.origin, 'github')
  assert.equal(
    merged.find((item) => item.manifest.id === 'dracula-theme.theme-dracula')?.origin,
    'open-vsx'
  )
})

test('filters and combines GitHub and Open VSX marketplace results', () => {
  const github: MarketplaceExtension[] = [
    {
      id: 'python-pack',
      version: '1.2.0',
      description: 'Python snippets',
      sha256: 'a'.repeat(64),
      manifestPath: 'extensions/python-pack/manifest.json',
      installed: false,
      installedVersion: null
    }
  ]
  const openVsx: OpenVsxExtension[] = [
    {
      id: 'ms-python.python',
      namespace: 'ms-python',
      name: 'python',
      version: '2026.0.0',
      displayName: 'Python',
      description: 'Python language support',
      author: 'ms-python',
      iconUrl: null,
      downloadUrl: null,
      verified: true,
      installed: true,
      installedVersion: '2025.0.0'
    }
  ]

  const all = mergeCatalogResults(github, openVsx, 'python', 'all')
  assert.equal(all.length, 2)
  assert.equal(all[0]?.source, 'open-vsx')
  assert.equal(all[1]?.source, 'github')

  const onlyGithub = mergeCatalogResults(github, openVsx, 'python', 'github')
  assert.equal(onlyGithub.length, 1)
  assert.equal(onlyGithub[0]?.source, 'github')

  const unmatched = mergeCatalogResults(github, [], 'rust', 'github')
  assert.equal(unmatched.length, 0)
})
