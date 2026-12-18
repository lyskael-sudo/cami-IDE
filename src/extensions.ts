export type ExtensionAction =
  | 'open-settings'
  | 'show-explorer'
  | 'show-search'
  | 'show-git'
  | 'show-debug'
  | 'show-tasks'
  | 'show-gole'
  | 'toggle-terminal'

export interface ExtensionCommand {
  id: string
  title: string
  action: ExtensionAction
}

export interface ExtensionMenuItem {
  id: string
  title: string
  command: string
}

export interface ExtensionPanelContribution {
  id: string
  title: string
  content: string
}

export interface ExtensionThemeContribution {
  id: string
  label: string
  base: 'vs' | 'vs-dark'
  colors: Record<string, string>
  rules: Array<{ token: string; foreground: string; fontStyle?: string }>
}

export interface ExtensionLanguageContribution {
  id: string
  extensions: string[]
  aliases: string[]
  keywords: string[]
  lineComment?: string
  blockComment?: [string, string]
  brackets?: Array<[string, string]>
}

export interface ExtensionGrammarContribution {
  id: string
  language: string
  scopeName: string
  path: string
}

export interface ExtensionManifest {
  id: string
  name: string
  publisher: string
  version: string
  description: string
  unsupportedFeatures?: string[]
  contributes: {
    commands: ExtensionCommand[]
    menus: ExtensionMenuItem[]
    panels: ExtensionPanelContribution[]
    themes: ExtensionThemeContribution[]
    languages: ExtensionLanguageContribution[]
    grammars: ExtensionGrammarContribution[]
  }
}

export interface InstalledExtension {
  manifest: ExtensionManifest
  enabled: boolean
  source: 'marketplace' | 'local'
}

export interface MarketplaceExtension {
  id: string
  version: string
  description: string
  sha256: string
  manifestPath: string
  installed: boolean
  installedVersion: string | null
}

export interface ExtensionMarketplace {
  registryUrl: string
  extensions: MarketplaceExtension[]
}

export interface OpenVsxExtension {
  id: string
  namespace: string
  name: string
  version: string
  displayName: string
  description: string
  author: string
  iconUrl: string | null
  downloadUrl: string | null
  verified: boolean
  installed: boolean
  installedVersion: string | null
}

const EXTENSION_ID_PATTERN = /^[a-z0-9][a-z0-9.-]{1,63}$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const CONTRIBUTION_ID_PATTERN = /^[a-z][a-z0-9.-]{0,63}$/
const LANGUAGE_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
const HEX_COLOR_PATTERN = /^#[\da-f]{6}(?:[\da-f]{2})?$/i
const THEME_COLOR_PATTERN = /^[\w.-]{1,80}$/
const THEME_TOKEN_PATTERN = /^[\w.-]{1,64}$/
const LANGUAGE_EXTENSION_PATTERN = /^\.[a-z\d][a-z\d.-]{0,19}$/i
const FONT_STYLE_PATTERN = /^(?:italic|bold|underline|strikethrough)(?:\s+(?:italic|bold|underline|strikethrough))*$/
const ACTIONS = new Set<ExtensionAction>([
  'open-settings',
  'show-explorer',
  'show-search',
  'show-git',
  'show-debug',
  'show-tasks',
  'show-gole',
  'toggle-terminal'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readText(value: unknown, label: string, maximum: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maximum) {
    throw new Error(`Le champ "${label}" de l’extension est invalide.`)
  }
  return value.trim()
}

function readArray<T>(value: unknown, label: string, parse: (item: unknown) => T): T[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 100) {
    throw new Error(`La contribution "${label}" doit être une liste valide (100 éléments maximum).`)
  }
  return value.map(parse)
}

function parseCommand(value: unknown): ExtensionCommand {
  if (!isRecord(value)) throw new Error('Une commande d’extension est invalide.')
  const action = value.action
  if (typeof action !== 'string' || !ACTIONS.has(action as ExtensionAction)) {
    throw new Error('Une commande d’extension utilise une action non autorisée.')
  }
  return {
    id: readText(value.id, 'commands.id', 64),
    title: readText(value.title, 'commands.title', 100),
    action: action as ExtensionAction
  }
}

function parseMenuItem(value: unknown): ExtensionMenuItem {
  if (!isRecord(value)) throw new Error('Un élément de menu d’extension est invalide.')
  return {
    id: readText(value.id, 'menus.id', 64),
    title: readText(value.title, 'menus.title', 100),
    command: readText(value.command, 'menus.command', 64)
  }
}

function parsePanel(value: unknown): ExtensionPanelContribution {
  if (!isRecord(value)) throw new Error('Un panneau d’extension est invalide.')
  return {
    id: readText(value.id, 'panels.id', 64),
    title: readText(value.title, 'panels.title', 100),
    content: readText(value.content, 'panels.content', 20_000)
  }
}

function parseTheme(value: unknown): ExtensionThemeContribution {
  if (!isRecord(value) || !isRecord(value.colors)) {
    throw new Error('Un thème d’extension est invalide.')
  }
  const base = value.base
  if (base !== 'vs' && base !== 'vs-dark') {
    throw new Error('La base du thème doit être "vs" ou "vs-dark".')
  }
  const colorEntries = Object.entries(value.colors)
  if (colorEntries.length > 100) throw new Error('Un thème contient trop de couleurs.')
  const colors: Record<string, string> = {}
  for (const [key, color] of colorEntries) {
    if (!THEME_COLOR_PATTERN.test(key) || typeof color !== 'string' || !HEX_COLOR_PATTERN.test(color)) {
      throw new Error('Une couleur de thème est invalide.')
    }
    colors[key] = color
  }
  const rules = readArray(value.rules, 'themes.rules', (rule): ExtensionThemeContribution['rules'][number] => {
    if (!isRecord(rule)) throw new Error('Une règle de thème est invalide.')
    const token = readText(rule.token, 'themes.rules.token', 64)
    const foreground = readText(rule.foreground, 'themes.rules.foreground', 9)
    if (!THEME_TOKEN_PATTERN.test(token) || !HEX_COLOR_PATTERN.test(foreground)) {
      throw new Error('Une règle de thème contient un token ou une couleur invalide.')
    }
    const fontStyle =
      rule.fontStyle === undefined ? undefined : readText(rule.fontStyle, 'themes.rules.fontStyle', 60)
    if (fontStyle && !FONT_STYLE_PATTERN.test(fontStyle)) {
      throw new Error('Le style de police d’une règle de thème est invalide.')
    }
    return { token, foreground, ...(fontStyle ? { fontStyle } : {}) }
  })
  return {
    id: readText(value.id, 'themes.id', 64),
    label: readText(value.label, 'themes.label', 100),
    base,
    colors,
    rules
  }
}

function parseLanguage(value: unknown): ExtensionLanguageContribution {
  if (!isRecord(value)) throw new Error('Une contribution de langage est invalide.')
  const id = readText(value.id, 'languages.id', 32)
  const extensions = readArray(value.extensions, 'languages.extensions', (extension) =>
    readText(extension, 'languages.extensions', 24)
  )
  const aliases = readArray(value.aliases, 'languages.aliases', (alias) =>
    readText(alias, 'languages.aliases', 60)
  )
  const keywords = readArray(value.keywords, 'languages.keywords', (keyword) =>
    readText(keyword, 'languages.keywords', 60)
  )
  if (
    !LANGUAGE_ID_PATTERN.test(id) ||
    extensions.length === 0 ||
    extensions.some((extension) => !LANGUAGE_EXTENSION_PATTERN.test(extension))
  ) {
    throw new Error('Une contribution de langage contient un identifiant ou une extension invalide.')
  }
  const lineComment =
    value.lineComment === undefined ? undefined : readText(value.lineComment, 'languages.lineComment', 8)
  const blockComment =
    value.blockComment === undefined
      ? undefined
      : readArray(value.blockComment, 'languages.blockComment', (part) =>
          readText(part, 'languages.blockComment', 8)
        )
  if (blockComment && blockComment.length !== 2) {
    throw new Error('Les commentaires de bloc doivent fournir un marqueur d’ouverture et de fermeture.')
  }
  const brackets = readArray(value.brackets, 'languages.brackets', (pair) => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error('Une paire de langage est invalide.')
    return [
      readText(pair[0], 'languages.brackets', 4),
      readText(pair[1], 'languages.brackets', 4)
    ] as [string, string]
  })
  return {
    id,
    extensions,
    aliases,
    keywords,
    ...(lineComment ? { lineComment } : {}),
    ...(blockComment ? { blockComment: blockComment as [string, string] } : {}),
    ...(brackets.length > 0 ? { brackets } : {})
  }
}

export function parseExtensionManifest(value: unknown): ExtensionManifest {
  if (!isRecord(value) || !isRecord(value.contributes)) {
    throw new Error('Le manifeste de l’extension est invalide.')
  }

  const id = readText(value.id, 'id', 64)
  if (!EXTENSION_ID_PATTERN.test(id)) throw new Error('L’identifiant de l’extension est invalide.')

  const contributes = value.contributes
  const commands = readArray(contributes.commands, 'commands', parseCommand)
  const menus = readArray(contributes.menus, 'menus', parseMenuItem)
  const panels = readArray(contributes.panels, 'panels', parsePanel)
  const themes = readArray(contributes.themes, 'themes', parseTheme)
  const languages = readArray(contributes.languages, 'languages', parseLanguage)
  const grammars = readArray(contributes.grammars, 'grammars', (value): ExtensionGrammarContribution => {
    if (!isRecord(value)) throw new Error('Une grammaire d’extension est invalide.')
    return {
      id: readText(value.id, 'grammars.id', 64),
      language: readText(value.language, 'grammars.language', 32),
      scopeName: readText(value.scopeName, 'grammars.scopeName', 128),
      path: readText(value.path, 'grammars.path', 500)
    }
  })
  const version = readText(value.version, 'version', 40)
  const unsupportedFeatures = readArray(
    value.unsupportedFeatures,
    'unsupportedFeatures',
    (feature) => readText(feature, 'unsupportedFeatures', 120)
  )
  if (!VERSION_PATTERN.test(version)) {
    throw new Error('La version de l’extension doit suivre le format x.y.z.')
  }
  const commandIds = new Set(commands.map((command) => command.id))
  const uniqueIds = new Set<string>()
  for (const item of [...commands, ...menus, ...panels, ...themes, ...languages]) {
    if (!CONTRIBUTION_ID_PATTERN.test(item.id) || uniqueIds.has(item.id)) {
      throw new Error(`L’identifiant de contribution "${item.id}" est invalide ou dupliqué.`)
    }
    uniqueIds.add(item.id)
  }
  if (menus.some((menu) => !commandIds.has(menu.command))) {
    throw new Error('Chaque élément de menu doit référencer une commande déclarée.')
  }

  return {
    id,
    name: readText(value.name, 'name', 100),
    publisher: readText(value.publisher, 'publisher', 100),
    version,
    description: readText(value.description, 'description', 500),
    ...(unsupportedFeatures.length > 0 ? { unsupportedFeatures } : {}),
    contributes: { commands, menus, panels, themes, languages, grammars }
  }
}
