import * as monaco from 'monaco-editor'
import { bashProfile } from './lsp/profiles/bashProfile'
import { cppProfile } from './lsp/profiles/cppProfile'
import { multiLangProfiles } from './lsp/profiles/multiLangProfiles'
import { pythonProfile } from './lsp/profiles/pythonProfile'
import type { LanguageProfile, ProfileDiagnostic } from './lsp/profiles/types'
import { registerInlineCompletions } from './lsp/inlineCompletionProvider'
import { useEditorStore } from './store/editorStore'

const MARKER_OWNER = 'cami-int'

const SUPPORTED_LANGUAGES = [
  'javascript',
  'typescript',
  'javascriptreact',
  'typescriptreact',
  'python',
  'java',
  'csharp',
  'cpp',
  'c',
  'go',
  'rust',
  'php',
  'ruby',
  'html',
  'css',
  'scss',
  'json',
  'yaml',
  'shell',
  'sql',
  'markdown'
]

function isWorkspaceTrusted(): boolean {
  const { workspace, workspaceTrust } = useEditorStore.getState()
  return Boolean(
    workspace &&
      workspaceTrust?.workspacePath === workspace.path &&
      workspaceTrust.decision === 'trusted'
  )
}

function familyFor(languageId: string): string {
  if (languageId.includes('javascript') || languageId === 'jsx') return 'javascript'
  if (languageId.includes('typescript') || languageId === 'tsx') return 'typescript'
  if (languageId === 'scss') return 'css'
  return languageId
}

function profileFor(languageId: string): LanguageProfile | null {
  const family = familyFor(languageId)
  if (family === 'python') return pythonProfile
  if (family === 'shell') return bashProfile
  if (family === 'c' || family === 'cpp') return cppProfile
  return multiLangProfiles[family] ?? null
}

export function analyzeIntDocument(model: monaco.editor.ITextModel): ProfileDiagnostic[] {
  const profile = profileFor(model.getLanguageId())
  const diagnostics = profile ? [...profile.analyze(model)] : []

  // Complément universel léger (var / console.log / debugger) pour JS/TS.
  const family = familyFor(model.getLanguageId())
  if (family === 'javascript' || family === 'typescript') {
    model.getValue().split(/\r?\n/).forEach((line, index) => {
      const ln = index + 1
      const varMatch = /\bvar\s+/.exec(line)
      if (varMatch) {
        diagnostics.push({
          range: new monaco.Range(ln, varMatch.index + 1, ln, varMatch.index + 4),
          message: 'int : préférez `const` ou `let` pour une liaison explicite.',
          severity: monaco.MarkerSeverity.Hint
        })
      }
      if (/console\.log\s*\(/.test(line)) {
        diagnostics.push({
          range: new monaco.Range(ln, 1, ln, line.length + 1),
          message: 'int : vérifier l’absence de données sensibles dans `console.log`.',
          severity: monaco.MarkerSeverity.Info
        })
      }
    })
  }

  return diagnostics.slice(0, 500)
}

let disposables: monaco.IDisposable[] = []
let reviewCommandDisposable: monaco.IDisposable | null = null
let analysisTimer: number | undefined

export function installIntelligence(): () => void {
  disposables.forEach((disposable) => disposable.dispose())
  disposables = []
  reviewCommandDisposable?.dispose()
  reviewCommandDisposable = null

  // Ghost text inline (Tab / Flèche droite pour accepter, Échap pour rejeter).
  disposables.push(registerInlineCompletions(SUPPORTED_LANGUAGES))

  for (const languageId of SUPPORTED_LANGUAGES) {
    const profile = profileFor(languageId)

    disposables.push(
      monaco.languages.registerCompletionItemProvider(languageId, {
        triggerCharacters: ['.', ':', '/', '<', '>', '_', '-', '$'],
        provideCompletionItems(model, position) {
          const word = model.getWordUntilPosition(position)
          const range = new monaco.Range(
            position.lineNumber,
            word.startColumn,
            position.lineNumber,
            word.endColumn
          )
          const suggestions: monaco.languages.CompletionItem[] = []

          if (profile) {
            for (const snippet of profile.snippets) {
              suggestions.push({
                label: snippet.label,
                kind: monaco.languages.CompletionItemKind.Snippet,
                detail: `int · ${snippet.detail}`,
                documentation: snippet.documentation ?? 'Snippet Cami IntelliSense.',
                insertText: snippet.insertText,
                insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                range
              })
            }
            if (profile.provideCompletions) {
              suggestions.push(...profile.provideCompletions(model, position, range))
            }
            for (const keyword of profile.keywords) {
              if (!keyword.toLowerCase().startsWith(word.word.toLowerCase())) continue
              suggestions.push({
                label: keyword,
                kind: monaco.languages.CompletionItemKind.Keyword,
                detail: `int · mot-clé ${languageId}`,
                insertText: keyword,
                range
              })
            }
          }

          const seen = new Set(suggestions.map((item) => String(item.label)))
          const identifiers =
            model
              .getValue()
              .match(/[A-Za-z_$][\w$]{2,}/g)
              ?.filter((id) => {
                if (seen.has(id)) return false
                seen.add(id)
                return id.toLowerCase().startsWith(word.word.toLowerCase())
              })
              .slice(0, 40) ?? []

          for (const identifier of identifiers) {
            suggestions.push({
              label: identifier,
              kind: monaco.languages.CompletionItemKind.Reference,
              detail: 'int · symbole du fichier',
              insertText: identifier,
              range
            })
          }

          return { suggestions, incomplete: false }
        }
      })
    )

    disposables.push(
      monaco.languages.registerHoverProvider(languageId, {
        provideHover(model, position) {
          const word = model.getWordAtPosition(position)
          if (!word) return null
          const contents: monaco.IMarkdownString[] = []
          const docFromProfile = profile?.provideHover?.(model, word, position)
          if (docFromProfile) contents.push({ value: docFromProfile })
          const staticDoc = profile?.hoverDocs[word.word]
          if (staticDoc) contents.push({ value: staticDoc })
          const occurrences = model.getValue().split(word.word).length - 1
          contents.push({
            value: `**int** — \`${word.word}\` (${occurrences} occurrence${occurrences > 1 ? 's' : ''})`
          })
          return {
            range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
            contents
          }
        }
      })
    )

    if (profile?.findDefinition) {
      disposables.push(
        monaco.languages.registerDefinitionProvider(languageId, {
          provideDefinition(model, position) {
            const word = model.getWordAtPosition(position)
            if (!word) return null
            const target = profile.findDefinition?.(model, word.word)
            if (!target || target.lineNumber === position.lineNumber) return null
            return {
              uri: model.uri,
              range: new monaco.Range(target.lineNumber, target.column, target.lineNumber, target.column)
            }
          }
        })
      )
    }

    disposables.push(
      monaco.languages.registerCodeActionProvider(languageId, {
        provideCodeActions(model, range) {
          const actions: monaco.languages.CodeAction[] = []
          if (profile?.provideCodeActions) {
            actions.push(...profile.provideCodeActions(model, range))
          }
          const line = model.getLineContent(range.startLineNumber)
          const varMatch = /\bvar\b/.exec(line)
          if (varMatch && ['javascript', 'typescript'].includes(familyFor(languageId))) {
            actions.push({
              title: 'int : remplacer `var` par `let`',
              isPreferred: true,
              edit: {
                edits: [{
                  resource: model.uri,
                  versionId: model.getVersionId(),
                  textEdit: {
                    range: new monaco.Range(range.startLineNumber, varMatch.index + 1, range.startLineNumber, varMatch.index + 4),
                    text: 'let'
                  }
                }]
              }
            })
          }
          const selected = model.getValueInRange(range)
          if (selected.trim() && isWorkspaceTrusted()) {
            actions.push({
              title: 'int : demander une analyse à Cami Gole',
              command: {
                id: 'int.reviewSelection',
                title: 'int : demander une analyse à Cami Gole',
                arguments: [selected]
              }
            })
          }
          return { actions, dispose: () => undefined }
        }
      })
    )
  }

  const runAnalysis = (model: monaco.editor.ITextModel): void => {
    if (model.isDisposed()) return
    const diagnostics = analyzeIntDocument(model)
    monaco.editor.setModelMarkers(
      model,
      MARKER_OWNER,
      diagnostics.map((diagnostic) => ({
        severity: diagnostic.severity,
        message: diagnostic.message,
        code: diagnostic.code,
        startLineNumber: diagnostic.range.startLineNumber,
        startColumn: diagnostic.range.startColumn,
        endLineNumber: diagnostic.range.endLineNumber,
        endColumn: diagnostic.range.endColumn,
        source: 'int'
      }))
    )
  }

  const scheduleAnalysis = (model: monaco.editor.ITextModel): void => {
    if (analysisTimer !== undefined) window.clearTimeout(analysisTimer)
    analysisTimer = window.setTimeout(() => runAnalysis(model), 320)
  }

  const modelListeners = new Map<monaco.editor.ITextModel, monaco.IDisposable>()
  const watchModel = (model: monaco.editor.ITextModel): void => {
    runAnalysis(model)
    if (modelListeners.has(model)) return
    modelListeners.set(model, model.onDidChangeContent(() => scheduleAnalysis(model)))
  }

  for (const model of monaco.editor.getModels()) watchModel(model)
  disposables.push(monaco.editor.onDidCreateModel(watchModel))
  disposables.push(
    monaco.editor.onWillDisposeModel((model) => {
      modelListeners.get(model)?.dispose()
      modelListeners.delete(model)
    })
  )

  reviewCommandDisposable = monaco.editor.registerCommand(
    'int.reviewSelection',
    (_accessor, selectedText: string) => {
      if (!isWorkspaceTrusted()) {
        useEditorStore
          .getState()
          .appendOutput('warning', '[Gole] Analyse refusée : approuvez le workspace d’abord.')
        useEditorStore.getState().showPanel('output')
        return
      }
      void window.electronAPI.gole.getPreferences().then((preferences) => {
        void window.electronAPI.gole.send(
          `Analyse ce code et propose une correction précise, sans inventer de contexte:\n\n${selectedText.slice(0, 8_000)}`,
          preferences
        )
      })
    }
  )

  return () => {
    if (analysisTimer !== undefined) window.clearTimeout(analysisTimer)
    modelListeners.forEach((listener) => listener.dispose())
    modelListeners.clear()
    reviewCommandDisposable?.dispose()
    reviewCommandDisposable = null
    disposables.forEach((disposable) => disposable.dispose())
    disposables = []
    for (const model of monaco.editor.getModels()) {
      monaco.editor.setModelMarkers(model, MARKER_OWNER, [])
    }
  }
}
