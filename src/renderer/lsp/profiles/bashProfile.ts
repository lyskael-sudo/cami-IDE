import * as monaco from 'monaco-editor'
import type { LanguageProfile, ProfileDiagnostic } from './types'

function analyzeBash(model: monaco.editor.ITextModel): ProfileDiagnostic[] {
  const diagnostics: ProfileDiagnostic[] = []
  const lines = model.getValue().split(/\r?\n/)
  const firstLine = lines[0]?.trim() ?? ''
  const isBashShebang = /^#!.*\b(bash|zsh)\b/.test(firstLine)
  const hasStrictMode = lines.slice(0, 15).some((line) => /set\s+-[a-z]*e[a-z]*u/.test(line) || /set\s+-euo\s+pipefail/.test(line))

  if (firstLine.startsWith('#!') && isBashShebang && !hasStrictMode && lines.length > 5) {
    diagnostics.push({
      range: new monaco.Range(1, 1, 1, firstLine.length + 1),
      message: 'Bash : pensez à ajouter `set -euo pipefail` pour détecter les erreurs, variables non définies et échecs de pipe.',
      severity: monaco.MarkerSeverity.Hint,
      code: 'sh-strict-mode'
    })
  }

  lines.forEach((line, index) => {
    const ln = index + 1
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return

    if (/`[^`]+`/.test(line)) {
      const m = /`[^`]+`/.exec(line)!
      diagnostics.push({
        range: new monaco.Range(ln, m.index + 1, ln, m.index + m[0].length + 1),
        message: 'Shell : préférez la substitution `$(commande)` aux backticks `` `commande` ``.',
        severity: monaco.MarkerSeverity.Warning,
        code: 'sh-backticks'
      })
    }

    if (/(?:^|\s)\[\s+[^[\]]*(?:==|&&|\|\||=~)[^[\]]*\]/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Bash : utilisez `[[ ... ]]` plutôt que `[ ... ]` pour `==`, `&&`, `||` ou `=~`.',
        severity: monaco.MarkerSeverity.Warning,
        code: 'sh-single-bracket'
      })
    }

    if (/\bcd\s+(?!.*\|\|)/.test(line) && !trimmed.startsWith('if ') && !hasStrictMode) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Shell : `cd` sans vérification de code de sortie. Utilisez `cd ... || exit 1`.',
        severity: monaco.MarkerSeverity.Warning,
        code: 'sh-cd-exit'
      })
    }

    const unquotedRm = /\brm\s+-[a-z]*r[a-z]*f?\s+\$[A-Za-z_]\w*/.exec(line)
    if (unquotedRm) {
      diagnostics.push({
        range: new monaco.Range(ln, unquotedRm.index + 1, ln, unquotedRm.index + unquotedRm[0].length + 1),
        message: 'Shell (critique) : citez la variable dans `rm` (`"${var:?}"`) pour éviter une suppression accidentelle.',
        severity: monaco.MarkerSeverity.Error,
        code: 'sh-unsafe-rm'
      })
    }

    const strippedQuotes = line.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/'[^']*'/g, "''")
    const strippedDoubleBrackets = strippedQuotes.replace(/\[\[[^\]]*\]\]/g, '')
    const bareVar = /(?<!\\)\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*[^}]*\})/.exec(strippedDoubleBrackets)
    if (bareVar && !/^\s*[A-Za-z_]\w*=/.test(trimmed)) {
      diagnostics.push({
        range: new monaco.Range(ln, bareVar.index + 1, ln, bareVar.index + bareVar[0].length + 1),
        message: `Shell : citez \`${bareVar[0]}\` (ex. \`"${bareVar[0]}"\`) pour éviter le word-splitting et le globbing.`,
        severity: monaco.MarkerSeverity.Info,
        code: 'sh-unquoted-var'
      })
    }
  })

  return diagnostics
}

export const bashProfile: LanguageProfile = {
  snippets: [
    { label: 'bash header', insertText: '#!/usr/bin/env bash\nset -euo pipefail\n\n${0}', detail: 'En-tête Bash strict' },
    { label: 'if [[ ]]', insertText: 'if [[ ${1:-f "${2:path}"} ]]; then\n  ${0}\nfi', detail: 'Condition Bash [[ ]]' },
    { label: 'while read', insertText: 'while IFS= read -r ${1:line}; do\n  ${0:echo "$line"}\ndone < "${2:file}"', detail: 'Lecture ligne par ligne sûre' },
    { label: 'case', insertText: 'case "${1:$var}" in\n  ${2:pattern})\n    ${0}\n    ;;\n  *)\n    exit 1\n    ;;\nesac', detail: 'Branchement case' },
    { label: 'trap cleanup', insertText: 'cleanup() {\n  ${0:rm -f "$tmpfile"}\n}\ntrap cleanup EXIT', detail: 'Nettoyage garanti à la sortie' },
    { label: 'fn', insertText: '${1:name}() {\n  local ${2:arg}="${1:?missing arg}"\n  ${0}\n}', detail: 'Fonction Bash avec local' }
  ],
  keywords: [
    'if', 'then', 'elif', 'else', 'fi', 'for', 'while', 'until', 'do', 'done',
    'case', 'esac', 'function', 'local', 'export', 'readonly', 'return', 'exit',
    'set', 'trap', 'source', 'printf', 'echo', 'read'
  ],
  hoverDocs: {
    pipefail: '`set -o pipefail` : fait échouer un pipeline si n’importe quelle commande échoue.',
    trap: '`trap cmd EXIT` : exécute `cmd` à la sortie du script (succès ou erreur).',
    local: '`local var=...` : restreint la portée d’une variable à la fonction courante.',
    IFS: '`IFS` (Internal Field Separator) : définit les délimiteurs pour `read` et le word-splitting.',
    printf: '`printf` : plus portable et sûr que `echo` pour les chaînes arbitraires.'
  },
  analyze: analyzeBash,
  provideCodeActions(model, range) {
    const line = model.getLineContent(range.startLineNumber)
    const actions: monaco.languages.CodeAction[] = []

    if (range.startLineNumber === 1 && line.startsWith('#!')) {
      actions.push({
        title: 'Bash : insérer `set -euo pipefail`',
        isPreferred: true,
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: {
              range: new monaco.Range(1, line.length + 1, 1, line.length + 1),
              text: '\nset -euo pipefail'
            }
          }]
        }
      })
    }

    const backtick = /`([^`]+)`/.exec(line)
    if (backtick) {
      actions.push({
        title: 'Shell : convertir les backticks en `$(...)`',
        isPreferred: true,
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: {
              range: new monaco.Range(range.startLineNumber, backtick.index + 1, range.startLineNumber, backtick.index + backtick[0].length + 1),
              text: `$(${backtick[1]})`
            }
          }]
        }
      })
    }

    const singleBracket = /(\s|^)\[\s+([^[\]]+)\s+\]/.exec(line)
    if (singleBracket && /(?:==|&&|\|\||=~)/.test(singleBracket[2] ?? '')) {
      const start = singleBracket.index + (singleBracket[1]?.length ?? 0) + 1
      actions.push({
        title: 'Bash : remplacer `[ ... ]` par `[[ ... ]]`',
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: {
              range: new monaco.Range(range.startLineNumber, start, range.startLineNumber, start + singleBracket[0].trim().length),
              text: `[[ ${singleBracket[2]} ]]`
            }
          }]
        }
      })
    }
    return actions
  },
  findDefinition(model, word) {
    const pattern = new RegExp(`^\\s*(?:function\\s+)?${word}\\s*\\(\\s*\\)`)
    const lines = model.getValue().split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      if (pattern.test(lines[i] ?? '')) return { lineNumber: i + 1, column: 1 }
    }
    return null
  }
}
