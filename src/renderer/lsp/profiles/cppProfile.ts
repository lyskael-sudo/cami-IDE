import * as monaco from 'monaco-editor'
import type { LanguageProfile, ProfileDiagnostic } from './types'

const CPP_HEADERS = [
  'iostream', 'vector', 'string', 'string_view', 'memory', 'algorithm',
  'optional', 'variant', 'unordered_map', 'map', 'set', 'array', 'span',
  'filesystem', 'thread', 'mutex', 'cstdint', 'cassert', 'stdexcept'
]

const C_HEADERS = [
  'stdio.h', 'stdlib.h', 'stdint.h', 'stdbool.h', 'string.h', 'errno.h', 'assert.h', 'math.h'
]

const STL_MEMBERS: Array<[string, string]> = [
  ['push_back', 'Ajoute un élément à la fin du conteneur.'],
  ['emplace_back', 'Construit un élément sur place à la fin du conteneur.'],
  ['size', 'Retourne le nombre d’éléments.'],
  ['empty', 'Retourne true si le conteneur est vide.'],
  ['begin', 'Itérateur vers le premier élément.'],
  ['end', 'Itérateur past-the-end.'],
  ['find', 'Recherche une clé/valeur.'],
  ['get', 'Retourne le pointeur brut d’un smart pointer.'],
  ['reset', 'Libère/remplace la ressource d’un smart pointer.'],
  ['c_str', 'Retourne `const char*` terminé par `\\0`.']
]

function analyzeCpp(model: monaco.editor.ITextModel): ProfileDiagnostic[] {
  const diagnostics: ProfileDiagnostic[] = []
  const text = model.getValue()
  const lines = text.split(/\r?\n/)
  const isCpp = model.getLanguageId() === 'cpp' || /\.(hpp|hh|hxx)$/i.test(model.uri.path)
  const isHeader = /\.(h|hpp|hh|hxx)$/i.test(model.uri.path)

  if (isHeader && !/#pragma\s+once\b/.test(text) && !/#ifndef\s+\w+/.test(text)) {
    diagnostics.push({
      range: new monaco.Range(1, 1, 1, 1),
      message: 'C/C++ : en-tête sans `#pragma once` ni include guard (`#ifndef ...`).',
      severity: monaco.MarkerSeverity.Warning,
      code: 'cpp-header-guard'
    })
  }

  lines.forEach((line, index) => {
    const ln = index + 1
    const trimmed = line.trim()
    if (trimmed.startsWith('//')) return

    if (/\b(?:gets|strcpy|strcat|sprintf)\s*\(/.test(line)) {
      const m = /\b(gets|strcpy|strcat|sprintf)\s*\(/.exec(line)!
      diagnostics.push({
        range: new monaco.Range(ln, m.index + 1, ln, m.index + m[1]!.length + 1),
        message: `C/C++ (sécurité mémoire) : \`${m[1]}\` est vulnérable au débordement de tampon. Utilisez la variante bornée (\`fgets\`, \`snprintf\`, \`strncpy\`).`,
        severity: monaco.MarkerSeverity.Error,
        code: 'cpp-unsafe-c-fn'
      })
    }

    if (isCpp && /\bNULL\b/.test(line)) {
      const m = /\bNULL\b/.exec(line)!
      diagnostics.push({
        range: new monaco.Range(ln, m.index + 1, ln, m.index + 5),
        message: 'C++ : préférez `nullptr` à la macro `NULL` pour la sûreté de typage.',
        severity: monaco.MarkerSeverity.Warning,
        code: 'cpp-prefer-nullptr'
      })
    }

    if (isCpp && /using\s+namespace\s+std\s*;/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'C++ : éviter `using namespace std;` (surtout dans les en-têtes) pour prévenir les collisions de noms.',
        severity: monaco.MarkerSeverity.Info,
        code: 'cpp-using-std'
      })
    }

    if (/\bvoid\s+main\s*\(/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'C/C++ : `main` doit retourner `int` selon la norme ISO.',
        severity: monaco.MarkerSeverity.Error,
        code: 'cpp-void-main'
      })
    }
  })

  return diagnostics
}

export const cppProfile: LanguageProfile = {
  snippets: [
    { label: 'main', insertText: 'int main(int argc, char* argv[]) {\n    ${0:return 0;}\n}', detail: 'Fonction main standard' },
    { label: 'pragma once', insertText: '#pragma once\n\n${0}', detail: 'Include guard moderne' },
    { label: 'class', insertText: 'class ${1:Name} {\npublic:\n    ${1:Name}() = default;\n    ~${1:Name}() = default;\n\nprivate:\n    ${0}\n};', detail: 'Classe C++' },
    { label: 'struct', insertText: 'struct ${1:Name} {\n    ${0}\n};', detail: 'Structure C/C++' },
    { label: 'for range', insertText: 'for (const auto& ${1:item} : ${2:container}) {\n    ${0}\n}', detail: 'Boucle range-for' },
    { label: 'unique_ptr', insertText: 'auto ${1:ptr} = std::make_unique<${2:Type}>(${3:args});', detail: 'Pointeur intelligent unique' }
  ],
  keywords: [
    'auto', 'const', 'constexpr', 'noexcept', 'override', 'final', 'virtual',
    'class', 'struct', 'enum', 'namespace', 'template', 'typename', 'using',
    'public', 'private', 'protected', 'return', 'nullptr', 'static', 'extern',
    'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'sizeof'
  ],
  hoverDocs: {
    nullptr: '`nullptr` (C++11) — littéral de pointeur nul fortement typé (`std::nullptr_t`).',
    constexpr: '`constexpr` — évalue une fonction ou variable à la compilation lorsque possible.',
    noexcept: '`noexcept` — indique qu’une fonction ne propage aucune exception.',
    override: '`override` — vérifie à la compilation que la méthode redéfinit bien une méthode virtuelle.',
    unique_ptr: '`std::unique_ptr<T>` — propriété exclusive RAII avec libération automatique.',
    shared_ptr: '`std::shared_ptr<T>` — propriété partagée par comptage de références.',
    size_t: '`size_t` — entier non signé utilisé pour les tailles et indices mémoire.',
    malloc: '`void* malloc(size_t size)` — allocation tas C ; toujours vérifier le retour `NULL` et appeler `free()`.'
  },
  analyze: analyzeCpp,
  provideCompletions(model, position, range) {
    const prefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
    if (/#include\s*<[\w./]*$/.test(prefix)) {
      const headers = model.getLanguageId() === 'c' ? C_HEADERS : [...CPP_HEADERS, ...C_HEADERS]
      return headers.map((header) => ({
        label: header,
        kind: monaco.languages.CompletionItemKind.File,
        detail: 'En-tête standard',
        insertText: header,
        range
      }))
    }
    if (prefix.endsWith('.') || prefix.endsWith('->')) {
      return STL_MEMBERS.map(([name, doc]) => ({
        label: name,
        kind: monaco.languages.CompletionItemKind.Method,
        detail: `STL / C++`,
        documentation: doc,
        insertText: `${name}($0)`,
        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        range
      }))
    }
    return []
  },
  provideCodeActions(model, range) {
    const line = model.getLineContent(range.startLineNumber)
    const actions: monaco.languages.CodeAction[] = []
    const isHeader = /\.(h|hpp|hh|hxx)$/i.test(model.uri.path)
    if (isHeader && range.startLineNumber === 1 && !/#pragma\s+once/.test(model.getValue())) {
      actions.push({
        title: 'C/C++ : ajouter `#pragma once`',
        isPreferred: true,
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: { range: new monaco.Range(1, 1, 1, 1), text: '#pragma once\n\n' }
          }]
        }
      })
    }
    const nullMatch = /\bNULL\b/.exec(line)
    if (nullMatch && model.getLanguageId() === 'cpp') {
      actions.push({
        title: 'C++ : remplacer `NULL` par `nullptr`',
        isPreferred: true,
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: {
              range: new monaco.Range(range.startLineNumber, nullMatch.index + 1, range.startLineNumber, nullMatch.index + 5),
              text: 'nullptr'
            }
          }]
        }
      })
    }
    const voidMain = /\bvoid(\s+main\s*\()/.exec(line)
    if (voidMain) {
      actions.push({
        title: 'C/C++ : corriger `void main` en `int main`',
        isPreferred: true,
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: {
              range: new monaco.Range(range.startLineNumber, voidMain.index + 1, range.startLineNumber, voidMain.index + 5),
              text: 'int'
            }
          }]
        }
      })
    }
    return actions
  },
  findDefinition(model, word) {
    const pattern = new RegExp(`^\\s*(?:class|struct|enum|namespace)\\s+${word}\\b|\\b${word}\\s*\\([^;]*\\)\\s*(?:const\\s*)?(?:noexcept\\s*)?\\{`)
    const lines = model.getValue().split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      if (pattern.test(lines[i] ?? '')) return { lineNumber: i + 1, column: 1 }
    }
    return null
  }
}
