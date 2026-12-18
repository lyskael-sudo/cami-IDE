import * as monaco from 'monaco-editor'
import type { ExtensionAction, ExtensionLanguageContribution, InstalledExtension } from '../extensions'
import { useDebugStore } from './store/debugStore'
import { registerExtensionLanguages, useEditorStore } from './store/editorStore'
import { useTaskStore } from './store/taskStore'
import { installIntelligence } from './intelligence'

const languageDisposables = new Map<string, monaco.IDisposable[]>()
const grammarDisposables = new Map<string, monaco.IDisposable[]>()
let disposeIntelligence: (() => void) | null = null

export function extensionThemeId(extensionId: string, themeId: string): string {
  return `cami-extension-${extensionId}-${themeId}`
}

export function extensionLanguageId(extensionId: string, languageId: string): string {
  return `cami-ext-${extensionId}-${languageId}`
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function registerLanguage(
  extensionId: string,
  contribution: ExtensionLanguageContribution
): void {
  const id = extensionLanguageId(extensionId, contribution.id)
  languageDisposables.get(id)?.forEach((disposable) => disposable.dispose())
  const registered = monaco.languages.getLanguages().some((language) => language.id === id)
  if (!registered) {
    monaco.languages.register({
      id,
      extensions: contribution.extensions,
      aliases: contribution.aliases
    })
  }

  const comments = {
    ...(contribution.lineComment ? { lineComment: contribution.lineComment } : {}),
    ...(contribution.blockComment ? { blockComment: contribution.blockComment } : {})
  }
  const brackets = contribution.brackets ?? [
    ['{', '}'],
    ['[', ']'],
    ['(', ')']
  ]
  const disposables: monaco.IDisposable[] = [
    monaco.languages.setLanguageConfiguration(id, {
      comments,
      brackets: brackets.map(([open, close]) => [open, close]),
      autoClosingPairs: brackets.map(([open, close]) => ({ open, close }))
    }),
    monaco.languages.setMonarchTokensProvider(id, {
      defaultToken: '',
      tokenPostfix: `.${id}`,
      keywords: contribution.keywords,
      tokenizer: {
        root: [
          ...(contribution.lineComment
            ? [[new RegExp(`${escapeRegex(contribution.lineComment)}.*$`), 'comment'] as [RegExp, string]]
            : []),
          ...(contribution.blockComment
            ? [[
                new RegExp(`${escapeRegex(contribution.blockComment[0])}.*?${escapeRegex(contribution.blockComment[1])}`),
                'comment'
              ] as [RegExp, string]]
            : []),
          [/"([^"\\]|\\.)*$/, 'string.invalid'],
          [/'([^'\\]|\\.)*$/, 'string.invalid'],
          [/".*?"/, 'string'],
          [/'.*?'/, 'string'],
          [/\b\d+(?:\.\d+)?\b/, 'number'],
          [/[a-zA-Z_$][\w$]*/, {
            cases: {
              '@keywords': 'keyword',
              '@default': 'identifier'
            }
          }]
        ]
      }
    })
  ]
  languageDisposables.set(id, disposables)
}

function textMateScopeToMonacoToken(scopeName: unknown): string {
  const scope = typeof scopeName === 'string' ? scopeName : ''
  if (scope.includes('comment')) return 'comment'
  if (scope.includes('string')) return 'string'
  if (scope.includes('constant.numeric') || scope.includes('number')) return 'number'
  if (scope.includes('constant')) return 'constant'
  if (scope.includes('keyword')) return 'keyword'
  if (scope.includes('storage.type') || scope.includes('entity.name.type')) return 'type'
  if (scope.includes('entity.name.function') || scope.includes('support.function')) return 'function'
  if (scope.includes('variable')) return 'variable'
  if (scope.includes('punctuation')) return 'delimiter'
  return 'identifier'
}

function registerOpenVsxGrammar(extension: InstalledExtension, grammar: {
  id: string
  language: string
  scopeName: string
  path: string
}): void {
  const disposableId = `${extension.manifest.id}:${grammar.id}`
  grammarDisposables.get(disposableId)?.forEach((disposable) => disposable.dispose())
  const registered = monaco.languages.getLanguages().some((language) => language.id === grammar.language)
  if (!registered) {
    monaco.languages.register({ id: grammar.language, aliases: [grammar.language] })
  }

  void window.electronAPI.extensions.readOpenVsxGrammar(extension.manifest.id, grammar.path)
    .then((source) => {
      let parsed: Record<string, unknown>
      try {
        parsed = JSON.parse(source) as Record<string, unknown>
      } catch {
        return
      }
      const rootPatterns = Array.isArray(parsed.patterns) ? parsed.patterns : []
      const rules: Array<[RegExp, string]> = []
      for (const rawPattern of rootPatterns) {
        if (!rawPattern || typeof rawPattern !== 'object') continue
        const pattern = rawPattern as Record<string, unknown>
        if (typeof pattern.match === 'string') {
          try {
            rules.push([new RegExp(pattern.match), textMateScopeToMonacoToken(pattern.name)])
          } catch {
            // Ignore malformed expressions from third-party grammars.
          }
        }
      }
      grammarDisposables.set(disposableId, [
        monaco.languages.setMonarchTokensProvider(grammar.language, {
          defaultToken: 'identifier',
          tokenPostfix: `.${grammar.language}`,
          tokenizer: { root: rules }
        })
      ])
    })
    .catch(() => undefined)
}

export function registerExtensionContributions(extensions: InstalledExtension[]): void {
  const active = extensions.filter((extension) => extension.enabled)
  const intEntry = extensions.find((extension) => extension.manifest.id === 'int')
  const intEnabled = intEntry ? intEntry.enabled : true
  if (intEnabled && !disposeIntelligence) {
    disposeIntelligence = installIntelligence()
  } else if (!intEnabled && disposeIntelligence) {
    disposeIntelligence()
    disposeIntelligence = null
  }

  const activeLanguageIds = new Set<string>()
  for (const extension of active) {
    for (const theme of extension.manifest.contributes.themes) {
      monaco.editor.defineTheme(extensionThemeId(extension.manifest.id, theme.id), {
        base: theme.base,
        inherit: true,
        colors: theme.colors,
        rules: theme.rules
      })
    }
    for (const language of extension.manifest.contributes.languages) {
      activeLanguageIds.add(extensionLanguageId(extension.manifest.id, language.id))
      registerLanguage(extension.manifest.id, language)
    }
    for (const grammar of extension.manifest.contributes.grammars ?? []) {
      registerOpenVsxGrammar(extension, grammar)
    }
  }
  for (const [id, disposables] of languageDisposables) {
    if (!activeLanguageIds.has(id)) {
      disposables.forEach((disposable) => disposable.dispose())
      languageDisposables.delete(id)
    }
  }
  const activeGrammarIds = new Set(
    active.flatMap((extension) =>
      (extension.manifest.contributes.grammars ?? []).map((grammar) => `${extension.manifest.id}:${grammar.id}`)
    )
  )
  for (const [id, disposables] of grammarDisposables) {
    if (!activeGrammarIds.has(id)) {
      disposables.forEach((disposable) => disposable.dispose())
      grammarDisposables.delete(id)
    }
  }
  registerExtensionLanguages(
    active.flatMap((extension) =>
      extension.manifest.contributes.languages.map((contribution) => ({
        languageId: extensionLanguageId(extension.manifest.id, contribution.id),
        contribution
      }))
    )
  )
  const themeIds = new Set(
    active.flatMap((extension) =>
      extension.manifest.contributes.themes.map((theme) =>
        extensionThemeId(extension.manifest.id, theme.id)
      )
    )
  )
  const currentTheme = useEditorStore.getState().settings.theme
  if (currentTheme.startsWith('cami-extension-') && !themeIds.has(currentTheme)) {
    useEditorStore.getState().updateSettings({ theme: 'cami-dark' })
  }
  monaco.editor.setTheme(useEditorStore.getState().settings.theme)
}

export function runExtensionAction(action: ExtensionAction): void {
  const store = useEditorStore.getState()
  switch (action) {
    case 'open-settings':
      store.setSidebarView('settings')
      break
    case 'show-explorer':
      store.setSidebarView('explorer')
      break
    case 'show-search':
      store.focusSearch()
      break
    case 'show-git':
      store.setSidebarView('git')
      void store.refreshGitStatus()
      break
    case 'show-debug':
      store.setSidebarView('debug')
      void useDebugStore.getState().loadConfigurations()
      break
    case 'show-tasks':
      store.setSidebarView('tasks')
      void useTaskStore.getState().loadTasks()
      break
    case 'show-gole':
      store.setSidebarView('gole')
      break
    case 'toggle-terminal':
      store.toggleTerminal()
      break
  }
}
