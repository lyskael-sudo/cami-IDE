import * as monaco from 'monaco-editor'

const MARKER_OWNER = 'cami-int'
const languages = ['javascript', 'typescript', 'javascriptreact', 'typescriptreact', 'python', 'java', 'csharp', 'cpp', 'c', 'go', 'rust', 'php', 'ruby', 'html', 'css', 'json', 'yaml', 'shell']

interface IntDiagnostic {
  range: monaco.IRange
  message: string
  severity: monaco.MarkerSeverity
}

const snippets: Record<string, Array<{ label: string; insertText: string; detail: string }>> = {
  javascript: [
    { label: 'int: function', insertText: 'function ${1:name}(${2:params}) {\n  ${0}\n}', detail: 'int - declaration de fonction' },
    { label: 'int: async function', insertText: 'async function ${1:name}(${2:params}) {\n  ${0}\n}', detail: 'int - fonction asynchrone' },
    { label: 'int: try/catch', insertText: 'try {\n  ${1}\n} catch (${2:error}) {\n  ${0}\n}', detail: 'int - gestion d’erreur' }
  ],
  typescript: [
    { label: 'int: interface', insertText: 'interface ${1:Name} {\n  ${2:property}: ${3:string}\n}', detail: 'int - interface TypeScript' },
    { label: 'int: function', insertText: 'function ${1:name}(${2:params}: ${3:string}): ${4:void} {\n  ${0}\n}', detail: 'int - fonction typee' },
    { label: 'int: try/catch', insertText: 'try {\n  ${1}\n} catch (${2:error}) {\n  ${0}\n}', detail: 'int - gestion d’erreur' }
  ],
  python: [
    { label: 'int: function', insertText: 'def ${1:name}(${2:params}):\n    ${0:pass}', detail: 'int - fonction Python' },
    { label: 'int: class', insertText: 'class ${1:Name}:\n    def __init__(self${2:, params}):\n        ${0:pass}', detail: 'int - classe Python' },
    { label: 'int: try/except', insertText: 'try:\n    ${1}\nexcept ${2:Exception} as ${3:error}:\n    ${0:pass}', detail: 'int - gestion d’erreur' }
  ]
}

function familyFor(languageId: string): string {
  if (languageId.includes('javascript') || languageId === 'jsx') return 'javascript'
  if (languageId.includes('typescript') || languageId === 'tsx') return 'typescript'
  return languageId
}

export function analyzeIntDocument(model: monaco.editor.ITextModel): IntDiagnostic[] {
  const text = model.getValue()
  const diagnostics: IntDiagnostic[] = []

  const lines = text.split(/\r?\n/)
  lines.forEach((line, index) => {
    const lineNumber = index + 1
    const varMatch = /\bvar\s+/.exec(line)
    if (varMatch) {
      diagnostics.push({
        range: new monaco.Range(lineNumber, varMatch.index + 1, lineNumber, varMatch.index + 4),
        message: 'int: preferer const ou let pour une liaison explicite.',
        severity: monaco.MarkerSeverity.Hint
      })
    }
    if (/\bdebugger\b/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(lineNumber, 1, lineNumber, line.length + 1),
        message: 'int: supprimer l’instruction debugger avant la livraison.',
        severity: monaco.MarkerSeverity.Warning
      })
    }
    if (/console\.log\s*\(/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(lineNumber, 1, lineNumber, line.length + 1),
        message: 'int: penser au logging structure et verifier les donnees sensibles.',
        severity: monaco.MarkerSeverity.Info
      })
    }
    if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(line) || /except\s*[^:]*:\s*pass\s*$/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(lineNumber, 1, lineNumber, line.length + 1),
        message: 'int: ce bloc vide masque une erreur potentielle.',
        severity: monaco.MarkerSeverity.Warning
      })
    }
    if (/\b(TODO|FIXME):?\s*/i.test(line)) {
      diagnostics.push({
        range: new monaco.Range(lineNumber, 1, lineNumber, line.length + 1),
        message: 'int: cette marque TODO/FIXME reste à traiter avant la livraison.',
        severity: monaco.MarkerSeverity.Hint
      })
    }  })

  return diagnostics.slice(0, 500)
}

let disposables: monaco.IDisposable[] = []
let analysisTimer: number | undefined

export function installIntelligence(): () => void {
  disposables.forEach((disposable) => disposable.dispose())
  disposables = []

  for (const languageId of languages) {
    disposables.push(monaco.languages.registerCompletionItemProvider(languageId, {
      triggerCharacters: ['.', '(', '{', '_'],
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position)
        const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
        const family = familyFor(languageId)
        const suggestions: monaco.languages.CompletionItem[] = (snippets[family] ?? []).map((snippet) => ({
          label: snippet.label,
          kind: monaco.languages.CompletionItemKind.Snippet,
          detail: snippet.detail,
          documentation: 'Suggestion intelligente locale Cami.',
          insertText: snippet.insertText,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range
        }))

        const identifiers = model
          .getValue()
          .match(/[A-Za-z_$][\w$]{2,}/g)
          ?.filter((identifier, index, all) => all.indexOf(identifier) === index)
          .filter((identifier) => identifier.toLowerCase().startsWith(word.word.toLowerCase()))
          .slice(0, 30) ?? []
        for (const identifier of identifiers) {
          suggestions.push({
            label: identifier,
            kind: monaco.languages.CompletionItemKind.Reference,
            detail: 'int - symbole deja utilise dans le fichier',
            insertText: identifier,
            range
          })
        }
        const keywordSet = family === 'typescript' || family === 'javascript'
          ? ['const', 'let', 'async', 'await', 'import', 'export', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'try', 'catch', 'finally', 'class', 'extends', 'interface', 'type']
          : family === 'python'
            ? ['def', 'class', 'async', 'await', 'import', 'from', 'return', 'if', 'elif', 'else', 'for', 'while', 'try', 'except', 'finally', 'with', 'pass', 'raise']
            : []
        for (const keyword of keywordSet) {
          if (!keyword.toLowerCase().startsWith(word.word.toLowerCase())) continue
          suggestions.push({
            label: keyword,
            kind: monaco.languages.CompletionItemKind.Keyword,
            detail: `int - mot-clé ${family || languageId}`,
            insertText: keyword,
            range
          })
        }
        return { suggestions, incomplete: false }
      }
    }))

    disposables.push(monaco.languages.registerHoverProvider(languageId, {
      provideHover(model, position) {
        const word = model.getWordAtPosition(position)
        if (!word) return null
        const count = model.getValue().split(word.word).length - 1
        return {
          range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
          contents: [{ value: `**int** — “${word.word}” apparaît ${count} fois dans ce fichier.` }]
        }
      }
    }))

    disposables.push(monaco.languages.registerCodeActionProvider(languageId, {
      provideCodeActions(model, range) {
        const actions: monaco.languages.CodeAction[] = []
        const selected = model.getValueInRange(range)
        const line = model.getLineContent(range.startLineNumber)
        const varMatch = /\bvar\b/.exec(line)
        if (varMatch) {
          actions.push({
            title: 'int: remplacer var par let',
            edit: {
              edits: [{
                resource: model.uri,
                textEdit: {
                  range: new monaco.Range(
                    range.startLineNumber,
                    varMatch.index + 1,
                    range.startLineNumber,
                    varMatch.index + 4
                  ),
                  text: 'let'
                },
                versionId: model.getVersionId()
              }]
            },
            isPreferred: true
          })
        }
        if (selected.trim()) {
          actions.push({
            title: 'int: demander une amelioration a Cami Gole',
            command: {
              id: 'int.reviewSelection',
              title: 'int: demander une amelioration a Cami Gole',
              arguments: [selected]
            }
          })
        }
        return { actions, dispose: () => undefined }
      }
    }))
  }

  const runAnalysis = (model: monaco.editor.ITextModel) => {
    if (model.isDisposed()) return
    const diagnostics = analyzeIntDocument(model)
    monaco.editor.setModelMarkers(model, MARKER_OWNER, diagnostics.map((diagnostic) => ({
      severity: diagnostic.severity,
      message: diagnostic.message,
      startLineNumber: diagnostic.range.startLineNumber,
      startColumn: diagnostic.range.startColumn,
      endLineNumber: diagnostic.range.endLineNumber,
      endColumn: diagnostic.range.endColumn,
      source: 'int'
    })))
  }

  const scheduleAnalysis = (model: monaco.editor.ITextModel) => {
    if (analysisTimer !== undefined) window.clearTimeout(analysisTimer)
    analysisTimer = window.setTimeout(() => runAnalysis(model), 350)
  }

  const modelListeners = new Map<monaco.editor.ITextModel, monaco.IDisposable>()

  const watchModel = (model: monaco.editor.ITextModel) => {
    runAnalysis(model)
    if (modelListeners.has(model)) return
    modelListeners.set(model, model.onDidChangeContent(() => scheduleAnalysis(model)))
  }

  for (const model of monaco.editor.getModels()) watchModel(model)

  const modelListener = monaco.editor.onDidCreateModel(watchModel)
  disposables.push(modelListener)

  const disposeListener = monaco.editor.onWillDisposeModel((model) => {
    modelListeners.get(model)?.dispose()
    modelListeners.delete(model)
  })
  disposables.push(disposeListener)

  monaco.editor.registerCommand('int.reviewSelection', (_accessor, selectedText: string) => {
    void window.electronAPI.gole.getPreferences().then((preferences) => {
      void window.electronAPI.gole.send(
        `Analyse ce code et propose une correction precise, sans inventer de contexte:\n\n${selectedText.slice(0, 8_000)}`,
        preferences
      )
    })
  })

  return () => {
    if (analysisTimer !== undefined) window.clearTimeout(analysisTimer)
    modelListeners.forEach((listener) => listener.dispose())
    modelListeners.clear()
    disposables.forEach((disposable) => disposable.dispose())
    disposables = []
    for (const model of monaco.editor.getModels()) {
      monaco.editor.setModelMarkers(model, MARKER_OWNER, [])
    }
  }
}
