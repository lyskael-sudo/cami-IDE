import * as monaco from 'monaco-editor'
import type { LanguageProfile, ProfileDiagnostic } from './types'

const PYTHON_MODULES = [
  'os', 'sys', 'pathlib', 'json', 're', 'math', 'time', 'datetime',
  'asyncio', 'dataclasses', 'typing', 'collections', 'itertools',
  'functools', 'subprocess', 'logging', 'argparse', 'unittest', 'pytest', 'sqlite3'
]

const PYTHON_METHODS: Record<string, Array<[string, string]>> = {
  str: [
    ['strip', 'Supprime les espaces en début et fin de chaîne.'],
    ['split', 'Découpe la chaîne selon un séparateur.'],
    ['join', 'Concatène un itérable avec cette chaîne.'],
    ['replace', 'Remplace une sous-chaîne par une autre.'],
    ['startswith', 'Teste le préfixe.'],
    ['endswith', 'Teste le suffixe.'],
    ['lower', 'Convertit en minuscules.'],
    ['upper', 'Convertit en majuscules.']
  ],
  list: [
    ['append', 'Ajoute un élément en fin de liste.'],
    ['extend', 'Étend la liste avec un itérable.'],
    ['pop', 'Retire et retourne un élément.'],
    ['insert', 'Insère un élément à un index donné.'],
    ['sort', 'Trie la liste sur place.']
  ],
  dict: [
    ['get', 'Retourne la valeur ou une valeur par défaut.'],
    ['items', 'Itère sur les paires (clé, valeur).'],
    ['keys', 'Retourne les clés du dictionnaire.'],
    ['values', 'Retourne les valeurs du dictionnaire.'],
    ['setdefault', 'Lit ou initialise une clé.']
  ],
  path: [
    ['exists', 'Vérifie si le chemin existe.'],
    ['read_text', 'Lit le fichier texte en UTF-8.'],
    ['write_text', 'Écrit du texte dans le fichier.'],
    ['mkdir', 'Crée le répertoire (avec parents=True).'],
    ['glob', 'Recherche les fichiers correspondant au motif.'],
    ['resolve', 'Résout le chemin absolu canonique.']
  ]
}

function extractPythonDocstring(lines: string[], word: string): string | null {
  const defPattern = new RegExp(`^\\s*(?:async\\s+)?(def|class)\\s+${word}\\b(.*)`)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    const match = defPattern.exec(line)
    if (!match) continue
    const signature = line.trim()
    const nextLines: string[] = []
    for (let j = i + 1; j < Math.min(lines.length, i + 10); j += 1) {
      const candidate = (lines[j] ?? '').trim()
      if (!candidate) continue
      if (candidate.startsWith('"""') || candidate.startsWith("'''")) {
        const quote = candidate.slice(0, 3)
        const rest = candidate.slice(3)
        if (rest.includes(quote)) {
          nextLines.push(rest.slice(0, rest.indexOf(quote)).trim())
          break
        }
        if (rest) nextLines.push(rest)
        for (let k = j + 1; k < Math.min(lines.length, j + 12); k += 1) {
          const docLine = (lines[k] ?? '').trim()
          if (docLine.includes(quote)) {
            const before = docLine.slice(0, docLine.indexOf(quote)).trim()
            if (before) nextLines.push(before)
            break
          }
          nextLines.push(docLine)
        }
        break
      }
      break
    }
    return nextLines.length > 0
      ? `\`\`\`python\n${signature}\n\`\`\`\n\n${nextLines.join('\n')}`
      : `\`\`\`python\n${signature}\n\`\`\`\n*(défini ligne ${i + 1})*`
  }
  return null
}

function analyzePython(model: monaco.editor.ITextModel): ProfileDiagnostic[] {
  const diagnostics: ProfileDiagnostic[] = []
  const lines = model.getValue().split(/\r?\n/)

  lines.forEach((line, index) => {
    const ln = index + 1
    const trimmed = line.trim()
    if (trimmed.startsWith('#')) return

    if (/def\s+\w+\([^)]*=\s*(?:\[\s*\]|\{\s*\})/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Python : argument par défaut mutable ([] ou {}). Préférez None puis initialisation dans le corps.',
        severity: monaco.MarkerSeverity.Warning,
        code: 'py-mutable-default'
      })
    }
    if (/^\s*except\s*:/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Python : clause `except:` nue. Précisez le type d’exception (ex. `except ValueError:`).',
        severity: monaco.MarkerSeverity.Warning,
        code: 'py-bare-except'
      })
    }
    const eqNone = /[!=]=\s*None\b/.exec(line)
    if (eqNone) {
      diagnostics.push({
        range: new monaco.Range(ln, eqNone.index + 1, ln, eqNone.index + eqNone[0].length + 1),
        message: 'Python : comparez avec `is None` / `is not None` plutôt que `==` / `!=`.',
        severity: monaco.MarkerSeverity.Info,
        code: 'py-compare-none'
      })
    }
    if (/\b(?:eval|exec)\s*\(/.test(line)) {
      diagnostics.push({
        range: new monaco.Range(ln, 1, ln, line.length + 1),
        message: 'Python (sécurité) : éviter `eval()` / `exec()` sur des entrées non fiables.',
        severity: monaco.MarkerSeverity.Warning,
        code: 'py-unsafe-eval'
      })
    }
  })

  return diagnostics
}

export const pythonProfile: LanguageProfile = {
  snippets: [
    { label: 'def', insertText: 'def ${1:name}(${2:args}) -> ${3:None}:\n    """${4:Description.}"""\n    ${0:pass}', detail: 'Fonction typée avec docstring' },
    { label: 'async def', insertText: 'async def ${1:name}(${2:args}) -> ${3:None}:\n    """${4:Description.}"""\n    ${0:pass}', detail: 'Coroutine asynchrone' },
    { label: 'class', insertText: 'class ${1:Name}:\n    """${2:Description.}"""\n\n    def __init__(self${3:, arg: str}) -> None:\n        ${0:pass}', detail: 'Classe avec constructeur' },
    { label: 'dataclass', insertText: '@dataclass\nclass ${1:Name}:\n    ${2:field}: ${3:str}', detail: 'Dataclass typée' },
    { label: 'with open', insertText: 'with open(${1:path}, "${2:r}", encoding="utf-8") as ${3:file}:\n    ${0:content = file.read()}', detail: 'Lecture/écriture sécurisée' },
    { label: 'try/except', insertText: 'try:\n    ${1:pass}\nexcept ${2:Exception} as ${3:error}:\n    ${0:raise}', detail: 'Gestion d’exception' },
    { label: 'if main', insertText: 'if __name__ == "__main__":\n    ${0:main()}', detail: 'Point d’entrée script' }
  ],
  keywords: [
    'def', 'class', 'async', 'await', 'import', 'from', 'as', 'return', 'yield',
    'if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'try', 'except',
    'finally', 'with', 'pass', 'raise', 'lambda', 'None', 'True', 'False', 'in', 'is', 'not', 'and', 'or'
  ],
  hoverDocs: {
    isinstance: '`isinstance(obj, classinfo)` — vérifie le type d’un objet (héritage inclus).',
    enumerate: '`enumerate(iterable, start=0)` — itère avec `(index, valeur)`.',
    dataclass: '`@dataclasses.dataclass` — génère automatiquement `__init__`, `__repr__` et `__eq__`.',
    Path: '`pathlib.Path` — API objet cross-platform pour manipuler les chemins de fichiers.',
    asyncio: 'Bibliothèque standard Python pour la programmation asynchrone (`async`/`await`).'
  },
  analyze: analyzePython,
  provideCompletions(model, position, range) {
    const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
    const items: monaco.languages.CompletionItem[] = []

    if (/^\s*(?:import|from)\s+[\w.]*$/.test(linePrefix)) {
      for (const mod of PYTHON_MODULES) {
        items.push({
          label: mod,
          kind: monaco.languages.CompletionItemKind.Module,
          detail: 'Module standard Python',
          insertText: mod,
          range
        })
      }
      return items
    }

    if (linePrefix.endsWith('.')) {
      const seen = new Set<string>()
      for (const [owner, methods] of Object.entries(PYTHON_METHODS)) {
        for (const [name, doc] of methods) {
          if (seen.has(name)) continue
          seen.add(name)
          items.push({
            label: name,
            kind: monaco.languages.CompletionItemKind.Method,
            detail: `${owner}.${name}`,
            documentation: doc,
            insertText: `${name}($0)`,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range
          })
        }
      }
    }
    return items
  },
  provideHover(model, word) {
    return extractPythonDocstring(model.getValue().split(/\r?\n/), word.word)
  },
  provideCodeActions(model, range) {
    const line = model.getLineContent(range.startLineNumber)
    const actions: monaco.languages.CodeAction[] = []
    const eqNone = /==\s*None\b/.exec(line)
    if (eqNone) {
      actions.push({
        title: 'Python : remplacer `== None` par `is None`',
        isPreferred: true,
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: {
              range: new monaco.Range(range.startLineNumber, eqNone.index + 1, range.startLineNumber, eqNone.index + eqNone[0].length + 1),
              text: 'is None'
            }
          }]
        }
      })
    }
    const neqNone = /!=\s*None\b/.exec(line)
    if (neqNone) {
      actions.push({
        title: 'Python : remplacer `!= None` par `is not None`',
        isPreferred: true,
        edit: {
          edits: [{
            resource: model.uri,
            versionId: model.getVersionId(),
            textEdit: {
              range: new monaco.Range(range.startLineNumber, neqNone.index + 1, range.startLineNumber, neqNone.index + neqNone[0].length + 1),
              text: 'is not None'
            }
          }]
        }
      })
    }
    return actions
  },
  findDefinition(model, word) {
    const pattern = new RegExp(`^\\s*(?:async\\s+)?(?:def|class)\\s+${word}\\b`)
    const lines = model.getValue().split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      if (pattern.test(lines[i] ?? '')) return { lineNumber: i + 1, column: 1 }
    }
    return null
  }
}
