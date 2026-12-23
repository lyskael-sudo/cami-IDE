import type * as monaco from 'monaco-editor'

export interface ProfileSnippet {
  label: string
  insertText: string
  detail: string
  documentation?: string
}

export interface ProfileDiagnostic {
  range: monaco.IRange
  message: string
  severity: monaco.MarkerSeverity
  code?: string
}

export interface ProfileDefinitionTarget {
  lineNumber: number
  column: number
}

export interface LanguageProfile {
  snippets: ProfileSnippet[]
  keywords: string[]
  hoverDocs: Record<string, string>
  analyze: (model: monaco.editor.ITextModel) => ProfileDiagnostic[]
  provideCompletions?: (
    model: monaco.editor.ITextModel,
    position: monaco.Position,
    range: monaco.IRange
  ) => monaco.languages.CompletionItem[]
  provideHover?: (
    model: monaco.editor.ITextModel,
    word: monaco.editor.IWordAtPosition,
    position: monaco.Position
  ) => string | null
  provideCodeActions?: (
    model: monaco.editor.ITextModel,
    range: monaco.Range
  ) => monaco.languages.CodeAction[]
  findDefinition?: (
    model: monaco.editor.ITextModel,
    word: string
  ) => ProfileDefinitionTarget | null
}
