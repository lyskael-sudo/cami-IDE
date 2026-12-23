import * as monaco from 'monaco-editor'
import { useEditorStore } from '../store/editorStore'

const DEBOUNCE_MS = 280

function isWorkspaceTrusted(): boolean {
  const { workspace, workspaceTrust } = useEditorStore.getState()
  return Boolean(
    workspace &&
      workspaceTrust?.workspacePath === workspace.path &&
      workspaceTrust.decision === 'trusted'
  )
}

function buildLocalGhostText(
  model: monaco.editor.ITextModel,
  position: monaco.Position
): string | null {
  const line = model.getLineContent(position.lineNumber)
  const prefix = line.slice(0, position.column - 1)
  const suffix = line.slice(position.column - 1).trim()
  if (suffix.length > 0 || prefix.trim().length < 2) {
    return null
  }

  const trimmed = prefix.trim()
  const languageId = model.getLanguageId()
  const indent = /^\s*/.exec(line)?.[0] ?? ''

  // Complétions structurelles contextuelles instantanées (sans bloquer l'éditeur).
  if (languageId === 'python') {
    if (/^if\s+__name__\s*$/.test(trimmed)) return ' == "__main__":\n    main()'
    if (/^def\s+\w+\([^)]*\)\s*$/.test(trimmed)) return ':\n    """Description."""\n    pass'
    if (/^class\s+\w+\s*$/.test(trimmed)) return ':\n    """Description."""\n    pass'
  }
  if (languageId === 'shell') {
    if (/^if\s+\[\[\s*$/.test(trimmed)) return ' -f "$file" ]]; then\n  \nfi'
    if (/^while\s+IFS=$/.test(trimmed)) return '= read -r line; do\n  echo "$line"\ndone'
    if (/^set\s+-e$/.test(trimmed)) return 'uo pipefail'
  }
  if (languageId === 'cpp' || languageId === 'c') {
    if (/^#include\s+<io$/.test(trimmed)) return 'stream>'
    if (/^#include\s+<vec$/.test(trimmed)) return 'tor>'
    if (/^int\s+main\s*\($/.test(trimmed)) return 'int argc, char* argv[]) {\n    return 0;\n}'
  }

  // Complétion de préfixe basée sur les lignes similaires déjà présentes dans le fichier.
  if (trimmed.length >= 4) {
    const startLine = Math.max(1, position.lineNumber - 200)
    const endLine = Math.min(model.getLineCount(), position.lineNumber + 50)
    for (let ln = position.lineNumber - 1; ln >= startLine; ln -= 1) {
      const candidate = model.getLineContent(ln).trim()
      if (
        candidate.length > trimmed.length + 2 &&
        candidate.length <= trimmed.length + 90 &&
        candidate.startsWith(trimmed)
      ) {
        return candidate.slice(trimmed.length)
      }
    }
    for (let ln = position.lineNumber + 1; ln <= endLine; ln += 1) {
      const candidate = model.getLineContent(ln).trim()
      if (
        candidate.length > trimmed.length + 2 &&
        candidate.length <= trimmed.length + 90 &&
        candidate.startsWith(trimmed)
      ) {
        return candidate.slice(trimmed.length)
      }
    }
  }

  // Fermeture douce sur une accolade ouvrante ou parenthèse de bloc.
  if (trimmed.endsWith('{') && !model.getValue().includes(`${indent}}`)) {
    return `\n${indent}  \n${indent}}`
  }

  return null
}

/** Installe le fournisseur de Ghost Text inline (debounce, annulation, trust strict). */
export function registerInlineCompletions(languages: string[]): monaco.IDisposable {
  let pendingTimer: number | undefined

  const provider: monaco.languages.InlineCompletionsProvider = {
    provideInlineCompletions(model, position, _context, token) {
      // Strictement désactivé hors workspace approuvé.
      if (!isWorkspaceTrusted()) {
        return { items: [] }
      }

      return new Promise((resolve) => {
        if (pendingTimer !== undefined) {
          window.clearTimeout(pendingTimer)
        }

        const cancel = token.onCancellationRequested(() => {
          if (pendingTimer !== undefined) {
            window.clearTimeout(pendingTimer)
            pendingTimer = undefined
          }
          cancel.dispose()
          resolve({ items: [] })
        })

        pendingTimer = window.setTimeout(() => {
          pendingTimer = undefined
          cancel.dispose()
          if (token.isCancellationRequested || model.isDisposed() || !isWorkspaceTrusted()) {
            resolve({ items: [] })
            return
          }
          const text = buildLocalGhostText(model, position)
          if (!text) {
            resolve({ items: [] })
            return
          }
          resolve({
            items: [
              {
                insertText: text,
                range: new monaco.Range(
                  position.lineNumber,
                  position.column,
                  position.lineNumber,
                  position.column
                )
              }
            ]
          })
        }, DEBOUNCE_MS)
      })
    },
    disposeInlineCompletions() {
      // No retained resources per completion list.
    }
  }

  const disposables = languages.map((languageId) =>
    monaco.languages.registerInlineCompletionsProvider(languageId, provider)
  )

  return {
    dispose() {
      if (pendingTimer !== undefined) {
        window.clearTimeout(pendingTimer)
      }
      disposables.forEach((disposable) => disposable.dispose())
    }
  }
}
