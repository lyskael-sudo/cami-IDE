import * as monaco from 'monaco-editor'
import type { LanguageProfile, ProfileDiagnostic } from './types'

function commonDiagnostics(model: monaco.editor.ITextModel): ProfileDiagnostic[] {
  const diagnostics: ProfileDiagnostic[] = []
  model.getValue().split(/\r?\n/).forEach((line, index) => {
    const ln = index + 1
    if (/\bdebugger\b/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Supprimer l’instruction `debugger` avant la livraison.',
        severity: monaco.MarkerSeverity.Warning
      })
    }
    if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Bloc `catch` vide : journalisez ou propagez l’erreur.',
        severity: monaco.MarkerSeverity.Warning
      })
    }
    if (/\b(TODO|FIXME):?\s*/i.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Marque TODO/FIXME à traiter.',
        severity: monaco.MarkerSeverity.Hint
      })
    }
  })
  return diagnostics
}

export const multiLangProfiles: Record<string, LanguageProfile> = {
  typescript: {
    snippets: [
      { label: 'interface', insertText: 'interface ${1:Name} {\n  ${2:id}: ${3:string}\n}', detail: 'Interface TypeScript' },
      { label: 'function', insertText: 'function ${1:name}(${2:params}: ${3:string}): ${4:void} {\n  ${0}\n}', detail: 'Fonction typée' },
      { label: 'async fn', insertText: 'async function ${1:name}(${2:params}): Promise<${3:void}> {\n  ${0}\n}', detail: 'Fonction asynchrone' },
      { label: 'try/catch', insertText: 'try {\n  ${1}\n} catch (${2:error}) {\n  ${0}\n}', detail: 'Gestion d’erreur' }
    ],
    keywords: ['const', 'let', 'async', 'await', 'import', 'export', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'try', 'catch', 'finally', 'class', 'extends', 'interface', 'type', 'enum', 'readonly'],
    hoverDocs: {
      Promise: '`Promise<T>` — représente une valeur asynchrone disponible ultérieurement.',
      unknown: '`unknown` — alternative sûre à `any` exigeant un narrowing avant usage.',
      never: '`never` — type impossible (fonction qui lance toujours ou branche exhaustive).'
    },
    analyze: commonDiagnostics,
    findDefinition(model, word) {
      const pattern = new RegExp(`^\\s*(?:export\\s+)?(?:async\\s+)?(?:function|class|interface|type|const|let)\\s+${word}\\b`)
      const lines = model.getValue().split(/\r?\n/)
      for (let i = 0; i < lines.length; i += 1) {
        if (pattern.test(lines[i] ?? '')) return { lineNumber: i + 1, column: 1 }
      }
      return null
    }
  },
  javascript: {
    snippets: [
      { label: 'function', insertText: 'function ${1:name}(${2:params}) {\n  ${0}\n}', detail: 'Fonction JavaScript' },
      { label: 'async fn', insertText: 'async function ${1:name}(${2:params}) {\n  ${0}\n}', detail: 'Fonction asynchrone' },
      { label: 'try/catch', insertText: 'try {\n  ${1}\n} catch (${2:error}) {\n  ${0}\n}', detail: 'Gestion d’erreur' }
    ],
    keywords: ['const', 'let', 'async', 'await', 'import', 'export', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'try', 'catch', 'finally', 'class', 'extends'],
    hoverDocs: {
      Promise: '`Promise` — gestion d’opérations asynchrones.',
      fetch: '`fetch(url, init)` — effectue une requête HTTP asynchrone.'
    },
    analyze: commonDiagnostics
  },
  rust: {
    snippets: [
      { label: 'fn', insertText: 'fn ${1:name}(${2:args}) -> ${3:()} {\n    ${0}\n}', detail: 'Fonction Rust' },
      { label: 'struct', insertText: '#[derive(Debug, Clone)]\nstruct ${1:Name} {\n    ${0}\n}', detail: 'Struct avec derives' },
      { label: 'impl', insertText: 'impl ${1:Name} {\n    ${0}\n}', detail: 'Bloc impl' },
      { label: 'match', insertText: 'match ${1:expr} {\n    ${2:pat} => ${3:value},\n    _ => ${0:todo!()},\n}', detail: 'Pattern matching' }
    ],
    keywords: ['fn', 'let', 'mut', 'pub', 'struct', 'enum', 'impl', 'trait', 'match', 'if', 'else', 'loop', 'while', 'for', 'in', 'return', 'async', 'await', 'use', 'mod', 'where'],
    hoverDocs: {
      Option: '`Option<T>` — `Some(T)` ou `None`, élimine les références nulles.',
      Result: '`Result<T, E>` — `Ok(T)` ou `Err(E)` pour la gestion explicite d’erreurs.',
      unwrap: '`unwrap()` — panique si `None`/`Err` ; préférez `?` ou `unwrap_or_else`.'
    },
    analyze(model) {
      const diagnostics = commonDiagnostics(model)
      model.getValue().split(/\r?\n/).forEach((line, index) => {
        if (/\.unwrap\(\)/.test(line)) {
          diagnostics.push({
            range: new monaco.Range(index + 1, 1, index + 1, line.length + 1),
            message: 'Rust : `.unwrap()` peut paniquer. Préférez `?`, `match` ou `.expect("raison")`.',
            severity: monaco.MarkerSeverity.Info
          })
        }
      })
      return diagnostics
    },
    findDefinition(model, word) {
      const pattern = new RegExp(`^\\s*(?:pub\\s+)?(?:async\\s+)?(?:fn|struct|enum|trait|type)\\s+${word}\\b`)
      const lines = model.getValue().split(/\r?\n/)
      for (let i = 0; i < lines.length; i += 1) {
        if (pattern.test(lines[i] ?? '')) return { lineNumber: i + 1, column: 1 }
      }
      return null
    }
  },
  go: {
    snippets: [
      { label: 'func', insertText: 'func ${1:name}(${2:args}) ${3:error} {\n\t${0:return nil}\n}', detail: 'Fonction Go' },
      { label: 'if err', insertText: 'if err != nil {\n\treturn ${0:err}\n}', detail: 'Vérification d’erreur Go' },
      { label: 'struct', insertText: 'type ${1:Name} struct {\n\t${0}\n}', detail: 'Structure Go' }
    ],
    keywords: ['func', 'type', 'struct', 'interface', 'package', 'import', 'return', 'if', 'else', 'for', 'range', 'switch', 'case', 'defer', 'go', 'chan', 'select', 'var', 'const'],
    hoverDocs: {
      defer: '`defer` — exécute l’appel juste avant le retour de la fonction englobante.',
      goroutine: '`go fn()` — lance une exécution concurrente légère.'
    },
    analyze: commonDiagnostics
  },
  sql: {
    snippets: [
      { label: 'select', insertText: 'SELECT ${1:*}\nFROM ${2:table}\nWHERE ${0:condition};', detail: 'Requête SELECT' },
      { label: 'insert', insertText: 'INSERT INTO ${1:table} (${2:cols})\nVALUES (${0:vals});', detail: 'Requête INSERT' },
      { label: 'create table', insertText: 'CREATE TABLE ${1:name} (\n  id INTEGER PRIMARY KEY,\n  ${0}\n);', detail: 'Création de table' }
    ],
    keywords: ['SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON', 'GROUP BY', 'ORDER BY', 'LIMIT', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'ALTER', 'DROP', 'INDEX'],
    hoverDocs: {
      JOIN: '`JOIN` — combine les lignes de plusieurs tables selon une condition.',
      INDEX: '`CREATE INDEX` — accélère les recherches au prix d’un léger coût d’écriture.'
    },
    analyze(model) {
      const diagnostics: ProfileDiagnostic[] = []
      model.getValue().split(/\r?\n/).forEach((line, index) => {
        if (/^\s*(?:DELETE\s+FROM|UPDATE)\s+\w+/i.test(line) && !/\bWHERE\b/i.test(model.getValue())) {
          diagnostics.push({
            range: new monaco.Range(index + 1, 1, index + 1, line.length + 1),
            message: 'SQL : `DELETE`/`UPDATE` sans clause `WHERE` affectera toutes les lignes.',
            severity: monaco.MarkerSeverity.Warning
          })
        }
      })
      return diagnostics
    }
  },
  html: {
    snippets: [
      { label: 'html5', insertText: '<!DOCTYPE html>\n<html lang="fr">\n<head>\n  <meta charset="UTF-8" />\n  <title>${1:Document}</title>\n</head>\n<body>\n  ${0}\n</body>\n</html>', detail: 'Squelette HTML5' }
    ],
    keywords: ['html', 'head', 'body', 'main', 'section', 'article', 'nav', 'header', 'footer', 'button', 'form', 'input'],
    hoverDocs: {},
    analyze: commonDiagnostics
  },
  css: {
    snippets: [
      { label: 'flex center', insertText: 'display: flex;\nalign-items: center;\njustify-content: center;', detail: 'Centrage Flexbox' },
      { label: 'grid', insertText: 'display: grid;\ngrid-template-columns: repeat(${1:3}, minmax(0, 1fr));\ngap: ${2:12px};', detail: 'Grille CSS responsive' }
    ],
    keywords: ['display', 'grid', 'flex', 'position', 'color', 'background', 'border', 'padding', 'margin', 'gap'],
    hoverDocs: {},
    analyze: commonDiagnostics
  },
  json: { snippets: [], keywords: ['true', 'false', 'null'], hoverDocs: {}, analyze: () => [] },
  yaml: { snippets: [], keywords: ['true', 'false', 'null', 'yes', 'no'], hoverDocs: {}, analyze: commonDiagnostics },
  markdown: {
    snippets: [
      { label: 'code block', insertText: '```${1:ts}\n${0}\n```', detail: 'Bloc de code' },
      { label: 'table', insertText: '| Col 1 | Col 2 |\n| --- | --- |\n| ${1:a} | ${2:b} |', detail: 'Tableau Markdown' }
    ],
    keywords: [],
    hoverDocs: {},
    analyze: () => []
  }
}
