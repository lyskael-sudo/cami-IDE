import assert from 'node:assert/strict'
import test from 'node:test'
import { parseExtensionManifest } from '../src/extensions'

const validManifest = {
  id: 'sample-tools',
  name: 'Sample Tools',
  publisher: 'Cami',
  version: '1.0.0',
  description: 'A declarative extension for testing.',
  contributes: {
    commands: [{ id: 'open-explorer', title: 'Open Explorer', action: 'show-explorer' }],
    menus: [{ id: 'explorer-menu', title: 'Explorer', command: 'open-explorer' }],
    panels: [{ id: 'welcome', title: 'Welcome', content: 'Plain text extension panel.' }],
    themes: [{
      id: 'sample-dark',
      label: 'Sample Dark',
      base: 'vs-dark',
      colors: { 'editor.background': '#101010' },
      rules: [{ token: 'keyword', foreground: '#ff00ff', fontStyle: 'bold' }]
    }],
    languages: [{
      id: 'samplelang',
      extensions: ['.sample'],
      aliases: ['Sample Language'],
      keywords: ['let', 'return'],
      lineComment: '//',
      blockComment: ['/*', '*/'],
      brackets: [['{', '}']]
    }]
  }
}

test('parses supported declarative extension contributions', () => {
  const manifest = parseExtensionManifest(validManifest)

  assert.equal(manifest.id, 'sample-tools')
  assert.equal(manifest.contributes.commands[0]?.action, 'show-explorer')
  assert.deepEqual(manifest.contributes.languages[0]?.extensions, ['.sample'])
  assert.equal(manifest.contributes.panels[0]?.content, 'Plain text extension panel.')
})

test('preserves unsupported extension host features for user-visible warnings', () => {
  const unsupportedFeatures = [
    'Code d’extension (main/browser) : hôte JavaScript non pris en charge'
  ]
  const manifest: Record<string, unknown> = structuredClone(validManifest)
  manifest.unsupportedFeatures = unsupportedFeatures

  assert.deepEqual(
    parseExtensionManifest(manifest).unsupportedFeatures,
    unsupportedFeatures
  )
})

test('rejects extension commands that could execute arbitrary code', () => {
  const manifest = structuredClone(validManifest)
  manifest.contributes.commands[0]!.action = 'run-shell-command'

  assert.throws(() => parseExtensionManifest(manifest), /action non autorisée/)
})

test('rejects menu items without a contributed command', () => {
  const manifest = structuredClone(validManifest)
  manifest.contributes.menus[0]!.command = 'not-declared'

  assert.throws(() => parseExtensionManifest(manifest), /référencer une commande déclarée/)
})

test('rejects unsafe theme values and malformed language extensions', () => {
  const invalidTheme = structuredClone(validManifest)
  invalidTheme.contributes.themes[0]!.colors['editor.background'] = 'url(https://example.invalid)'
  assert.throws(() => parseExtensionManifest(invalidTheme), /couleur de thème est invalide/)

  const invalidLanguage = structuredClone(validManifest)
  invalidLanguage.contributes.languages[0]!.extensions = ['../../file']
  assert.throws(() => parseExtensionManifest(invalidLanguage), /identifiant ou une extension invalide/)
})

test('rejects duplicate or malformed contribution identifiers', () => {
  const manifest = structuredClone(validManifest)
  manifest.contributes.panels[0]!.id = manifest.contributes.commands[0]!.id

  assert.throws(() => parseExtensionManifest(manifest), /invalide ou dupliqué/)
})

test('requires a semantic version before an extension can be installed', () => {
  const manifest = structuredClone(validManifest)
  manifest.version = 'latest'

  assert.throws(() => parseExtensionManifest(manifest), /format x\.y\.z/)
})
