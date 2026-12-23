import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/editor/editor.worker?worker'
import cssWorker from 'monaco-editor/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import { Code2, Eye } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  useEditorStore,
  type EditorPane as EditorPaneId,
  type EditorSettings
} from '../store/editorStore'
import { useDebugStore } from '../store/debugStore'
import { EditorBreadcrumbs } from './EditorBreadcrumbs'
import { EditorWelcome } from './EditorWelcome'
import { isRasterImagePath, isSvgPath } from '../store/editorStore'
import { TabBar } from './TabBar'

const MarkdownPreview = lazy(() =>
  import('./MarkdownPreview').then(({ MarkdownPreview: LazyMarkdownPreview }) => ({
    default: LazyMarkdownPreview
  }))
)
const ImagePreview = lazy(() =>
  import('./ImagePreview').then(({ ImagePreview: LazyImagePreview }) => ({
    default: LazyImagePreview
  }))
)

interface MonacoWorkerEnvironment {
  getWorker: (workerId: string, label: string) => Worker
}

const workerEnvironment: MonacoWorkerEnvironment = {
// Retourne ou charge les données nécessaires à worker.
  getWorker(_workerId, label) {
    switch (label) {
      case 'json':
        return new jsonWorker()
      case 'css':
      case 'scss':
      case 'less':
        return new cssWorker()
      case 'html':
      case 'handlebars':
      case 'razor':
        return new htmlWorker()
      case 'typescript':
      case 'javascript':
        return new tsWorker()
      default:
        return new editorWorker()
    }
  }
}

;(globalThis as typeof globalThis & { MonacoEnvironment: MonacoWorkerEnvironment }).MonacoEnvironment =
  workerEnvironment

monaco.editor.defineTheme('cami-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '657184', fontStyle: 'italic' },
    { token: 'keyword', foreground: '7CA9F1' },
    { token: 'keyword.control', foreground: 'C792EA' },
    { token: 'string', foreground: 'A8CE9C' },
    { token: 'number', foreground: 'E9B57D' },
    { token: 'regexp', foreground: 'E9B57D' },
    { token: 'type', foreground: '70C7BA' },
    { token: 'type.identifier', foreground: '70C7BA' },
    { token: 'function', foreground: 'D7BA7D' },
    { token: 'variable', foreground: 'D6DEE9' },
    { token: 'constant', foreground: 'E9B57D' },
    { token: 'delimiter', foreground: '95A3B6' },
    { token: 'tag', foreground: '7CA9F1' },
    { token: 'attribute.name', foreground: '70C7BA' },
    { token: 'attribute.value', foreground: 'A8CE9C' },
    { token: 'metatag', foreground: 'C792EA' },
    { token: 'invalid', foreground: 'F37878' }
  ],
  colors: {
    'editor.background': '#0f141b',
    'editor.foreground': '#d6dee9',
    'editorLineNumber.foreground': '#394557',
    'editorLineNumber.activeForeground': '#8798ad',
    'editorGutter.background': '#0f141b',
    'editor.lineHighlightBackground': '#151c25',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#22415f',
    'editor.inactiveSelectionBackground': '#1a2f45',
    'editor.selectionHighlightBackground': '#1e344a',
    'editor.wordHighlightBackground': '#24384d',
    'editor.wordHighlightStrongBackground': '#2c4c69',
    'editor.findMatchBackground': '#544b22',
    'editor.findMatchHighlightBackground': '#3b371d',
    'editorCursor.foreground': '#68b5ff',
    'editorWhitespace.foreground': '#2b3747',
    'editorIndentGuide.background1': '#1a222d',
    'editorIndentGuide.activeBackground1': '#344356',
    'editorBracketMatch.background': '#1b2d40',
    'editorBracketMatch.border': '#3c6c96',
    'editorBracketHighlight.foreground1': '#7ca9f1',
    'editorBracketHighlight.foreground2': '#70c7ba',
    'editorBracketHighlight.foreground3': '#d7ba7d',
    'editorOverviewRuler.border': '#00000000',
    'editorOverviewRuler.findMatchForeground': '#8e7d36',
    'editorError.foreground': '#f37878',
    'editorWarning.foreground': '#e9b57d',
    'editorInfo.foreground': '#7ca9f1',
    'editorWidget.background': '#151b24',
    'editorWidget.border': '#2a3544',
    'editorSuggestWidget.background': '#151b24',
    'editorSuggestWidget.border': '#2a3544',
    'editorSuggestWidget.selectedBackground': '#203044',
    'editorHoverWidget.background': '#151b24',
    'editorHoverWidget.border': '#2a3544',
    'input.background': '#0d1219',
    'input.border': '#2a3544',
    'focusBorder': '#3b82c4',
    'scrollbarSlider.background': '#43506566',
    'scrollbarSlider.hoverBackground': '#5c6e8599',
    'scrollbarSlider.activeBackground': '#71869faa',
    'minimap.background': '#0f141b',
    'minimapSlider.background': '#26334355',
    'minimapSlider.hoverBackground': '#35465a88'
  }
})

monaco.editor.defineTheme('cami-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6a737d', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'd73a49' },
    { token: 'keyword.control', foreground: '6f42c1' },
    { token: 'string', foreground: '032f62' },
    { token: 'number', foreground: '005cc5' },
    { token: 'regexp', foreground: '22863a' },
    { token: 'type', foreground: '22863a' },
    { token: 'type.identifier', foreground: '22863a' },
    { token: 'function', foreground: '6f42c1' },
    { token: 'variable', foreground: '24292e' },
    { token: 'constant', foreground: '005cc5' },
    { token: 'delimiter', foreground: '24292e' },
    { token: 'tag', foreground: '22863a' },
    { token: 'attribute.name', foreground: '6f42c1' },
    { token: 'attribute.value', foreground: '032f62' },
    { token: 'metatag', foreground: 'd73a49' },
    { token: 'invalid', foreground: 'cb2431' }
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#24292e',
    'editorLineNumber.foreground': '#959da5',
    'editorLineNumber.activeForeground': '#24292e',
    'editorGutter.background': '#ffffff',
    'editor.lineHighlightBackground': '#f6f8fa',
    'editor.lineHighlightBorder': '#e1e4e8',
    'editor.selectionBackground': '#c8e1ff',
    'editor.inactiveSelectionBackground': '#e1e4e8',
    'editor.selectionHighlightBackground': '#ffeb3b44',
    'editor.wordHighlightBackground': '#ffeb3b33',
    'editor.wordHighlightStrongBackground': '#ffeb3b4d',
    'editor.findMatchBackground': '#fff3a3',
    'editor.findMatchHighlightBackground': '#ffeb3b80',
    'editorCursor.foreground': '#005cc5',
    'editorWhitespace.foreground': '#d1d5da',
    'editorIndentGuide.background1': '#e1e4e8',
    'editorIndentGuide.activeBackground1': '#959da5',
    'editorBracketMatch.background': '#ffeb3b44',
    'editorBracketMatch.border': '#ffd600',
    'editorBracketHighlight.foreground1': '#d73a49',
    'editorBracketHighlight.foreground2': '#22863a',
    'editorBracketHighlight.foreground3': '#6f42c1',
    'editorOverviewRuler.border': '#e1e4e8',
    'editorOverviewRuler.findMatchForeground': '#ffeb3b',
    'editorError.foreground': '#cb2431',
    'editorWarning.foreground': '#bf8700',
    'editorInfo.foreground': '#005cc5',
    'editorWidget.background': '#ffffff',
    'editorWidget.border': '#e1e4e8',
    'editorSuggestWidget.background': '#ffffff',
    'editorSuggestWidget.border': '#e1e4e8',
    'editorSuggestWidget.selectedBackground': '#f6f8fa',
    'editorHoverWidget.background': '#ffffff',
    'editorHoverWidget.border': '#e1e4e8',
    'input.background': '#ffffff',
    'input.border': '#e1e4e8',
    'focusBorder': '#005cc5',
    'scrollbarSlider.background': '#c2c7cc88',
    'scrollbarSlider.hoverBackground': '#959da5aa',
    'scrollbarSlider.activeBackground': '#6a737dcc',
    'minimap.background': '#ffffff',
    'minimapSlider.background': '#959da555',
    'minimapSlider.hoverBackground': '#6a737d88'
  }
})

monaco.editor.defineTheme('cami-high-contrast', {
  base: 'hc-black',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '808080', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'ffff00' },
    { token: 'keyword.control', foreground: '00ffff' },
    { token: 'string', foreground: '00ff00' },
    { token: 'number', foreground: 'ff00ff' },
    { token: 'regexp', foreground: 'ffa500' },
    { token: 'type', foreground: '00ffff' },
    { token: 'type.identifier', foreground: '00ffff' },
    { token: 'function', foreground: 'ffd700' },
    { token: 'variable', foreground: 'ffffff' },
    { token: 'constant', foreground: 'ff00ff' },
    { token: 'delimiter', foreground: 'ffffff' },
    { token: 'tag', foreground: 'ffff00' },
    { token: 'attribute.name', foreground: '00ffff' },
    { token: 'attribute.value', foreground: '00ff00' },
    { token: 'metatag', foreground: 'ffa500' },
    { token: 'invalid', foreground: 'ff0000' }
  ],
  colors: {
    'editor.background': '#000000',
    'editor.foreground': '#ffffff',
    'editorLineNumber.foreground': '#808080',
    'editorLineNumber.activeForeground': '#ffffff',
    'editorGutter.background': '#000000',
    'editor.lineHighlightBackground': '#1a1a1a',
    'editor.lineHighlightBorder': '#333333',
    'editor.selectionBackground': '#ffff0055',
    'editor.inactiveSelectionBackground': '#333333',
    'editor.selectionHighlightBackground': '#ffff0033',
    'editor.wordHighlightBackground': '#ffff0022',
    'editor.wordHighlightStrongBackground': '#ffff0044',
    'editor.findMatchBackground': '#ffff00',
    'editor.findMatchHighlightBackground': '#ffff0088',
    'editorCursor.foreground': '#ffffff',
    'editorWhitespace.foreground': '#333333',
    'editorIndentGuide.background1': '#333333',
    'editorIndentGuide.activeBackground1': '#555555',
    'editorBracketMatch.background': '#ffff0044',
    'editorBracketMatch.border': '#ffff00',
    'editorBracketHighlight.foreground1': '#ffff00',
    'editorBracketHighlight.foreground2': '#00ffff',
    'editorBracketHighlight.foreground3': '#ffd700',
    'editorOverviewRuler.border': '#333333',
    'editorOverviewRuler.findMatchForeground': '#ffff00',
    'editorError.foreground': '#ff0000',
    'editorWarning.foreground': '#ffa500',
    'editorInfo.foreground': '#00ffff',
    'editorWidget.background': '#1a1a1a',
    'editorWidget.border': '#333333',
    'editorSuggestWidget.background': '#1a1a1a',
    'editorSuggestWidget.border': '#333333',
    'editorSuggestWidget.selectedBackground': '#333333',
    'editorHoverWidget.background': '#1a1a1a',
    'editorHoverWidget.border': '#333333',
    'input.background': '#1a1a1a',
    'input.border': '#333333',
    'focusBorder': '#ffff00',
    'scrollbarSlider.background': '#333333',
    'scrollbarSlider.hoverBackground': '#555555',
    'scrollbarSlider.activeBackground': '#777777',
    'minimap.background': '#000000',
    'minimapSlider.background': '#333333',
    'minimapSlider.hoverBackground': '#555555'
  }
})

monaco.editor.defineTheme('cami-dracula', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6272a4', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'ff79c6' },
    { token: 'keyword.control', foreground: 'ff79c6' },
    { token: 'string', foreground: 'f1fa8c' },
    { token: 'number', foreground: 'bd93f9' },
    { token: 'regexp', foreground: 'ffb86c' },
    { token: 'type', foreground: '8be9fd' },
    { token: 'type.identifier', foreground: '8be9fd' },
    { token: 'function', foreground: '50fa7b' },
    { token: 'variable', foreground: 'f8f8f2' },
    { token: 'constant', foreground: 'bd93f9' },
    { token: 'delimiter', foreground: 'f8f8f2' },
    { token: 'tag', foreground: 'ff79c6' },
    { token: 'attribute.name', foreground: '50fa7b' },
    { token: 'attribute.value', foreground: 'f1fa8c' },
    { token: 'metatag', foreground: 'ff79c6' },
    { token: 'invalid', foreground: 'ff5555' }
  ],
  colors: {
    'editor.background': '#282a36',
    'editor.foreground': '#f8f8f2',
    'editorLineNumber.foreground': '#6272a4',
    'editorLineNumber.activeForeground': '#f8f8f2',
    'editorGutter.background': '#282a36',
    'editor.lineHighlightBackground': '#44475a',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#44475a',
    'editor.inactiveSelectionBackground': '#44475a99',
    'editor.selectionHighlightBackground': '#44475a',
    'editor.wordHighlightBackground': '#44475a',
    'editor.wordHighlightStrongBackground': '#44475a',
    'editor.findMatchBackground': '#ffb86c88',
    'editor.findMatchHighlightBackground': '#ffb86c44',
    'editorCursor.foreground': '#f8f8f2',
    'editorWhitespace.foreground': '#44475a',
    'editorIndentGuide.background1': '#44475a',
    'editorIndentGuide.activeBackground1': '#6272a4',
    'editorBracketMatch.background': '#44475a',
    'editorBracketMatch.border': '#ff79c6',
    'editorBracketHighlight.foreground1': '#ff79c6',
    'editorBracketHighlight.foreground2': '#50fa7b',
    'editorBracketHighlight.foreground3': '#f1fa8c',
    'editorOverviewRuler.border': '#00000000',
    'editorOverviewRuler.findMatchForeground': '#ffb86c',
    'editorError.foreground': '#ff5555',
    'editorWarning.foreground': '#ffb86c',
    'editorInfo.foreground': '#8be9fd',
    'editorWidget.background': '#282a36',
    'editorWidget.border': '#44475a',
    'editorSuggestWidget.background': '#282a36',
    'editorSuggestWidget.border': '#44475a',
    'editorSuggestWidget.selectedBackground': '#44475a',
    'editorHoverWidget.background': '#282a36',
    'editorHoverWidget.border': '#44475a',
    'input.background': '#282a36',
    'input.border': '#44475a',
    'focusBorder': '#bd93f9',
    'scrollbarSlider.background': '#44475a88',
    'scrollbarSlider.hoverBackground': '#6272a4aa',
    'scrollbarSlider.activeBackground': '#bd93f9cc',
    'minimap.background': '#282a36',
    'minimapSlider.background': '#44475a88',
    'minimapSlider.hoverBackground': '#6272a4aa'
  }
})

monaco.editor.defineTheme('cami-neon', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6F9EAE', fontStyle: 'italic' },
    { token: 'keyword', foreground: '42E8FF' },
    { token: 'keyword.control', foreground: 'FF5364' },
    { token: 'string', foreground: '9FE7BE' },
    { token: 'number', foreground: 'FFD166' },
    { token: 'type', foreground: '7DF2FF' },
    { token: 'function', foreground: 'FF7B88' },
    { token: 'variable', foreground: 'D9F7FF' },
    { token: 'invalid', foreground: 'FF5364' }
  ],
  colors: {
    'editor.background': '#09101dcc',
    'editor.foreground': '#d9f7ff',
    'editorLineNumber.foreground': '#4a7483',
    'editorLineNumber.activeForeground': '#a1d5e4',
    'editorGutter.background': '#09101dcc',
    'editor.lineHighlightBackground': '#15304399',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#185c6c99',
    'editor.inactiveSelectionBackground': '#185c6c66',
    'editorCursor.foreground': '#42e8ff',
    'editorIndentGuide.background1': '#1a3744',
    'editorIndentGuide.activeBackground1': '#2d6d7f',
    'editorBracketMatch.background': '#185c6c88',
    'editorBracketMatch.border': '#42e8ff',
    'editorWidget.background': '#101c2fee',
    'editorWidget.border': '#185c6c',
    'editorSuggestWidget.background': '#101c2fee',
    'editorSuggestWidget.border': '#185c6c',
    'editorSuggestWidget.selectedBackground': '#153043',
    'editorHoverWidget.background': '#101c2fee',
    'editorHoverWidget.border': '#185c6c',
    'input.background': '#08101de8',
    'input.border': '#185c6c',
    'focusBorder': '#42e8ff',
    'scrollbarSlider.background': '#42e8ff33',
    'scrollbarSlider.hoverBackground': '#42e8ff66',
    'scrollbarSlider.activeBackground': '#42e8ff99',
    'minimap.background': '#09101dcc',
    'minimapSlider.background': '#42e8ff33'
  }
})

monaco.editor.defineTheme('cami-tui', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '4D8A48', fontStyle: 'italic' },
    { token: 'keyword', foreground: '4AF626', fontStyle: 'bold' },
    { token: 'keyword.control', foreground: 'FFB000', fontStyle: 'bold' },
    { token: 'string', foreground: 'A6F79A' },
    { token: 'number', foreground: 'FFB000' },
    { token: 'regexp', foreground: '56D4DD' },
    { token: 'type', foreground: '56D4DD' },
    { token: 'type.identifier', foreground: '56D4DD' },
    { token: 'function', foreground: '8AFF70' },
    { token: 'variable', foreground: 'D6FFD0' },
    { token: 'constant', foreground: 'FFB000' },
    { token: 'delimiter', foreground: '5A9C56' },
    { token: 'tag', foreground: '4AF626' },
    { token: 'attribute.name', foreground: '56D4DD' },
    { token: 'attribute.value', foreground: 'A6F79A' },
    { token: 'invalid', foreground: 'FF5555' }
  ],
  colors: {
    'editor.background': '#050805',
    'editor.foreground': '#d6ffd0',
    'editorLineNumber.foreground': '#356133',
    'editorLineNumber.activeForeground': '#4af626',
    'editorGutter.background': '#050805',
    'editor.lineHighlightBackground': '#0b180b',
    'editor.lineHighlightBorder': '#1b3b1b',
    'editor.selectionBackground': '#1b4a18',
    'editor.inactiveSelectionBackground': '#113010',
    'editor.selectionHighlightBackground': '#163814',
    'editor.wordHighlightBackground': '#163814',
    'editor.wordHighlightStrongBackground': '#21541e',
    'editor.findMatchBackground': '#594200',
    'editor.findMatchHighlightBackground': '#382a00',
    'editorCursor.foreground': '#4af626',
    'editorWhitespace.foreground': '#1d381d',
    'editorIndentGuide.background1': '#122612',
    'editorIndentGuide.activeBackground1': '#2a5a2a',
    'editorBracketMatch.background': '#163814',
    'editorBracketMatch.border': '#4af626',
    'editorBracketHighlight.foreground1': '#4af626',
    'editorBracketHighlight.foreground2': '#ffb000',
    'editorBracketHighlight.foreground3': '#56d4dd',
    'editorOverviewRuler.border': '#2a5a2a',
    'editorError.foreground': '#ff5555',
    'editorWarning.foreground': '#ffb000',
    'editorInfo.foreground': '#56d4dd',
    'editorWidget.background': '#070b07',
    'editorWidget.border': '#4af626',
    'editorSuggestWidget.background': '#070b07',
    'editorSuggestWidget.border': '#4af626',
    'editorSuggestWidget.selectedBackground': '#163316',
    'editorHoverWidget.background': '#070b07',
    'editorHoverWidget.border': '#4af626',
    'input.background': '#040704',
    'input.border': '#2a5a2a',
    'focusBorder': '#4af626',
    'scrollbarSlider.background': '#2a5a2a88',
    'scrollbarSlider.hoverBackground': '#4af626aa',
    'scrollbarSlider.activeBackground': '#4af626',
    'minimap.background': '#050805',
    'minimapSlider.background': '#2a5a2a66'
  }
})

// Implémente la logique de editor options.
function editorOptions(
  settings: EditorSettings,
  readOnly: boolean
): monaco.editor.IStandaloneEditorConstructionOptions {
  return {
    automaticLayout: false,
    fontFamily: '"SFMono-Regular", "Cascadia Code", "Liberation Mono", Menlo, Consolas, monospace',
    fontSize: settings.fontSize,
    fontLigatures: settings.fontLigatures,
    lineHeight: 0,
    letterSpacing: 0.1,
    lineNumbers: settings.lineNumbers,
    lineNumbersMinChars: 3,
    glyphMargin: true,
    folding: true,
    foldingHighlight: true,
    showFoldingControls: 'mouseover',
    minimap: {
      enabled: settings.minimap,
      showSlider: 'mouseover',
      renderCharacters: false,
      maxColumn: 120
    },
    wordWrap: settings.wordWrap ? 'on' : 'off',
    tabSize: settings.tabSize,
    insertSpaces: true,
    detectIndentation: false,
    inlineSuggest: { enabled: true },
    padding: {
      top: 16,
      bottom: 24
    },
    renderLineHighlight: 'all',
    renderWhitespace: 'selection',
    cursorBlinking: 'smooth',
    cursorSmoothCaretAnimation: 'on',
    smoothScrolling: true,
    scrollBeyondLastLine: false,
    scrollbar: {
      verticalScrollbarSize: 10,
      horizontalScrollbarSize: 10,
      useShadows: false
    },
    overviewRulerBorder: false,
    overviewRulerLanes: 3,
    bracketPairColorization: { enabled: settings.bracketPairColorization },
    guides: {
      bracketPairs: true,
      indentation: true,
      highlightActiveIndentation: true
    },
    stickyScroll: { enabled: settings.stickyScroll, maxLineCount: 4 },
    suggest: {
      showWords: true,
      preview: true
    },
    quickSuggestions: {
      comments: false,
      strings: false,
      other: true
    },
    tabCompletion: 'on',
    fixedOverflowWidgets: true,
    accessibilitySupport: 'auto',
    ariaLabel: 'Éditeur de code Cami',
    readOnly,
    theme: settings.theme
  }
}

interface SharedModelEntry {
  model: monaco.editor.ITextModel
  users: number
}

const sharedModels = new Map<string, SharedModelEntry>()
const EMPTY_BREAKPOINTS: never[] = []

// Implémente la logique de acquire shared model.
function acquireSharedModel(
  filePath: string,
  content: string,
  language: string
): monaco.editor.ITextModel {
  let entry = sharedModels.get(filePath)

  if (!entry) {
    entry = {
      model: monaco.editor.createModel(content, language, monaco.Uri.file(filePath)),
      users: 0
    }
    sharedModels.set(filePath, entry)
  }

  entry.users += 1
  return entry.model
}

// Implémente la logique de release shared model.
function releaseSharedModel(filePath: string): void {
  const entry = sharedModels.get(filePath)
  if (!entry) {
    return
  }

  entry.users -= 1
  if (entry.users <= 0) {
    sharedModels.delete(filePath)
    entry.model.dispose()
  }
}

// Rend le composant Editor avec son interface et ses interactions.
export function Editor(): React.JSX.Element {
  const splitOpen = useEditorStore((state) => state.splitOpen)
  const setActivePane = useEditorStore((state) => state.setActivePane)
  const openFiles = useEditorStore((state) => state.openFiles)
  const keeperPathsRef = useRef(new Set<string>())

  useEffect(() => {
    return window.electronAPI.menu.onCommand((command) => {
      if (command !== 'format-document') {
        return
      }

      const focused = monaco.editor.getEditors().find((editor) => editor.hasTextFocus())
      void focused?.getAction('editor.action.formatDocument')?.run()
    })
  }, [])

  useEffect(() => {
    const currentPaths = new Set(openFiles.map((file) => file.path))

    for (const filePath of [...keeperPathsRef.current]) {
      if (!currentPaths.has(filePath)) {
        releaseSharedModel(filePath)
        keeperPathsRef.current.delete(filePath)
      }
    }

    for (const file of openFiles) {
      if (!keeperPathsRef.current.has(file.path)) {
        acquireSharedModel(file.path, file.content, file.language)
        keeperPathsRef.current.add(file.path)
        continue
      }

      const entry = sharedModels.get(file.path)
      if (entry && entry.model.getValue() !== file.content) {
        entry.model.setValue(file.content)
      }
    }
  }, [openFiles])

  useEffect(() => {
    return () => {
      for (const filePath of keeperPathsRef.current) {
        releaseSharedModel(filePath)
      }
      keeperPathsRef.current.clear()
    }
  }, [])

  return (
    <div className={`editor-area${splitOpen ? ' is-split' : ''}`}>
      <section
        className="editor-pane"
        aria-label="Groupe d’éditeurs principal"
        onClick={() => {
          setActivePane('primary')
        }}
      >
        <TabBar pane="primary" />
        <EditorPaneView pane="primary" />
      </section>

      {splitOpen ? (
        <section
          className="editor-pane editor-pane-secondary"
          aria-label="Groupe d’éditeurs secondaire"
          onClick={() => {
            setActivePane('secondary')
          }}
        >
          <TabBar pane="secondary" />
          <EditorPaneView pane="secondary" />
        </section>
      ) : null}
    </div>
  )
}

// Rend le composant EditorPaneView avec son interface et ses interactions.
function EditorPaneView({ pane }: { pane: EditorPaneId }): React.JSX.Element {
  const activeFile = useEditorStore(
    (state) =>
      state.openFiles.find(
        (file) =>
          file.path ===
          (pane === 'secondary' ? state.secondaryFilePath : state.activeFilePath)
      ) ?? null
  )
  const settings = useEditorStore((state) => state.settings)
  const isWorkspaceTrusted = useEditorStore(
    (state) =>
      state.workspaceTrust?.workspacePath === state.workspace?.path &&
      state.workspaceTrust?.decision === 'trusted'
  )
  const pendingReveal = useEditorStore((state) => state.pendingReveal)
  const breakpoints = useDebugStore((state) =>
    activeFile ? (state.breakpoints[activeFile.path] ?? EMPTY_BREAKPOINTS) : EMPTY_BREAKPOINTS
  )
  const verifiedBreakpoints = useDebugStore((state) =>
    activeFile ? state.verifiedBreakpoints[activeFile.path] : undefined
  )
  const debugState = useDebugStore((state) => state.state)
  const currentDebugLocation = useDebugStore((state) => state.currentLocation)
  const splitOpen = useEditorStore((state) => state.splitOpen)
  const openCommandPalette = useEditorStore((state) => state.openCommandPalette)
  const closeSplit = useEditorStore((state) => state.closeSplit)
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const viewStatesRef = useRef(new Map<string, monaco.editor.ICodeEditorViewState>())
  const currentModelPathRef = useRef<string | null>(null)
  const lastActivePathRef = useRef<string | null>(null)
  const [previewPaths, setPreviewPaths] = useState<Set<string>>(() => new Set())
  const markdownPreviewOpen =
    activeFile?.language === 'markdown' && previewPaths.has(activeFile.path)
  const imagePreviewOpen =
    activeFile !== null &&
    (isRasterImagePath(activeFile.path) ||
      (isSvgPath(activeFile.path) && previewPaths.has(activeFile.path)))

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    const initialSettings = useEditorStore.getState().settings
    const editor = monaco.editor.create(
      container,
      editorOptions(initialSettings, !isWorkspaceTrusted)
    )
    editorRef.current = editor

    const contentSubscription = editor.onDidChangeModelContent(() => {
      const model = editor.getModel()
      const modelPath = currentModelPathRef.current
      if (!model || !modelPath) {
        return
      }

      useEditorStore.getState().updateFileContent(modelPath, model.getValue())
    })

    const selectionSubscription = editor.onDidChangeCursorSelection(() => {
      const position = editor.getPosition()
      if (!position || !currentModelPathRef.current) {
        return
      }

      const state = useEditorStore.getState()
      if (state.splitOpen && state.activePane !== pane) {
        return
      }

      const model = editor.getModel()
      let selectionLength = 0
      if (model) {
        for (const selection of editor.getSelections() ?? []) {
          selectionLength += model.getValueInRange(selection).length
        }
      }

      state.setCursor({
        line: position.lineNumber,
        column: position.column,
        selectionLength
      })
    })

    const focusSubscription = editor.onDidFocusEditorText(() => {
      const state = useEditorStore.getState()
      state.setActivePane(pane)

      const position = editor.getPosition()
      if (position) {
        state.setCursor({
          line: position.lineNumber,
          column: position.column,
          selectionLength: 0
        })
      }
    })

    const mouseSubscription = editor.onMouseDown((event) => {
      if (
        event.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ||
        !event.target.position
      ) {
        return
      }
      const filePath = currentModelPathRef.current
      if (!filePath) {
        return
      }
      event.event.preventDefault()
      useDebugStore
        .getState()
        .toggleBreakpoint(filePath, event.target.position.lineNumber, 1)
    })

    let layoutFrame = 0
    const resizeObserver = new ResizeObserver(() => {
      window.cancelAnimationFrame(layoutFrame)
      layoutFrame = window.requestAnimationFrame(() => {
        editor.layout()
      })
    })
    resizeObserver.observe(container)

    return () => {
      window.cancelAnimationFrame(layoutFrame)
      resizeObserver.disconnect()
      contentSubscription.dispose()
      selectionSubscription.dispose()
      focusSubscription.dispose()
      mouseSubscription.dispose()
      editor.dispose()

      const currentPath = currentModelPathRef.current
      if (currentPath) {
        releaseSharedModel(currentPath)
      }

      viewStatesRef.current.clear()
      editorRef.current = null
      currentModelPathRef.current = null
      lastActivePathRef.current = null
    }
  }, [isWorkspaceTrusted, pane])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor) {
      return
    }

    if (!activeFile) {
      const previousPath = currentModelPathRef.current
      if (previousPath) {
        const viewState = editor.saveViewState()
        if (viewState) {
          viewStatesRef.current.set(previousPath, viewState)
        }
        releaseSharedModel(previousPath)
      }

      editor.setModel(null)
      currentModelPathRef.current = null
      lastActivePathRef.current = null
      return
    }

    let model: monaco.editor.ITextModel
    const previousPath = currentModelPathRef.current

    if (previousPath === activeFile.path) {
      const entry = sharedModels.get(activeFile.path)
      model = entry
        ? entry.model
        : acquireSharedModel(activeFile.path, activeFile.content, activeFile.language)
    } else {
      if (previousPath) {
        const viewState = editor.saveViewState()
        if (viewState) {
          viewStatesRef.current.set(previousPath, viewState)
        }
        releaseSharedModel(previousPath)
      }

      model = acquireSharedModel(activeFile.path, activeFile.content, activeFile.language)
      currentModelPathRef.current = activeFile.path
    }

    const modelChanged = editor.getModel() !== model
    if (modelChanged) {
      editor.setModel(model)
    }

    if (model.getLanguageId() !== activeFile.language) {
      monaco.editor.setModelLanguage(model, activeFile.language)
    }

    const modelOptions = model.getOptions()
    if (modelOptions.tabSize !== settings.tabSize || !modelOptions.insertSpaces) {
      model.updateOptions({
        tabSize: settings.tabSize,
        insertSpaces: true
      })
    }

    if (model.getValue() !== activeFile.content) {
      const viewState = editor.saveViewState()
      model.setValue(activeFile.content)
      if (viewState) {
        editor.restoreViewState(viewState)
      }
    }

    currentModelPathRef.current = activeFile.path

    if (modelChanged) {
      const viewState = viewStatesRef.current.get(activeFile.path)
      if (viewState) {
        editor.restoreViewState(viewState)
      }
    }

    if (lastActivePathRef.current !== activeFile.path) {
      lastActivePathRef.current = activeFile.path
      const state = useEditorStore.getState()
      if (!state.splitOpen || state.activePane === pane) {
        editor.focus()
      }

      const position = editor.getPosition()
      state.setCursor({
        line: position?.lineNumber ?? 1,
        column: position?.column ?? 1,
        selectionLength: 0
      })
    }
  }, [activeFile, settings.tabSize, pane])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor) {
      return
    }

    editor.updateOptions({
      fontSize: settings.fontSize,
      readOnly: !isWorkspaceTrusted,
      tabSize: settings.tabSize,
      fontLigatures: settings.fontLigatures,
      lineNumbers: settings.lineNumbers,
      wordWrap: settings.wordWrap ? 'on' : 'off',
      bracketPairColorization: { enabled: settings.bracketPairColorization },
      stickyScroll: { enabled: settings.stickyScroll, maxLineCount: 4 },
      minimap: {
        enabled: settings.minimap
      }
    })

    monaco.editor.setTheme(settings.theme)

    const model = editor.getModel()
    if (model) {
      model.updateOptions({
        tabSize: settings.tabSize,
        insertSpaces: true
      })
    }
  }, [isWorkspaceTrusted, settings])

  useEffect(() => {
    const editor = editorRef.current
    if (
      !pendingReveal ||
      !editor ||
      !activeFile ||
      pendingReveal.pane !== pane ||
      pendingReveal.path !== activeFile.path
    ) {
      return
    }

    const entry = sharedModels.get(pendingReveal.path)
    const model = entry?.model
    if (!model) {
      return
    }

    const lineNumber = Math.min(Math.max(1, pendingReveal.line), model.getLineCount())
    const column = Math.min(
      Math.max(1, pendingReveal.column),
      model.getLineMaxColumn(lineNumber)
    )

    editor.setPosition({ lineNumber, column })
    editor.revealPositionInCenter({ lineNumber, column })
    useEditorStore.getState().setActivePane(pane)
    editor.focus()
    useEditorStore.getState().clearReveal()
  }, [activeFile, pendingReveal, pane])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !activeFile) {
      return
    }

    const decorations: monaco.editor.IModelDeltaDecoration[] = []
    for (const breakpoint of breakpoints) {
      const key = `${breakpoint.line}:${breakpoint.column ?? 1}`
      const verified = verifiedBreakpoints?.[key] !== false
      decorations.push({
        range: new monaco.Range(breakpoint.line, 1, breakpoint.line, 1),
        options: {
          isWholeLine: false,
          glyphMarginClassName: `cami-breakpoint-glyph${verified ? '' : ' is-unverified'}`,
          linesDecorationsClassName: 'cami-breakpoint-line',
          hoverMessage: {
            value: `Point d’arrêt — ligne ${breakpoint.line}`
          }
        }
      })
    }

    if (
      debugState === 'paused' &&
      currentDebugLocation &&
      currentDebugLocation.path === activeFile.path
    ) {
      const line = Math.min(
        Math.max(1, currentDebugLocation.line),
        editor.getModel()?.getLineCount() ?? Number.MAX_SAFE_INTEGER
      )
      decorations.push({
        range: new monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          className: 'cami-debug-current-line',
          glyphMarginClassName: 'cami-debug-current-glyph'
        }
      })
    }

    const collection = editor.createDecorationsCollection(decorations)
    return () => {
      collection.clear()
    }
  }, [activeFile, breakpoints, currentDebugLocation, debugState, verifiedBreakpoints])

  const showCompactEmptyState = splitOpen

  return (
    <div
      className={`editor-shell${activeFile ? ' has-breadcrumbs' : ''}${activeFile?.language === 'markdown' ? ' has-markdown-file' : ''}${markdownPreviewOpen ? ' has-markdown-preview' : ''}${imagePreviewOpen ? ' has-image-preview' : ''}`}
    >
      {activeFile ? (
        <>
          <EditorBreadcrumbs filePath={activeFile.path} />
          {activeFile.language === 'markdown' || isSvgPath(activeFile.path) ? (
            <button
              type="button"
              className="markdown-preview-toggle"
              aria-pressed={markdownPreviewOpen}
              title={
                markdownPreviewOpen || imagePreviewOpen
                  ? 'Fermer l’aperçu'
                  : 'Afficher l’aperçu'
              }
              onClick={() => {
                setPreviewPaths((current) => {
                  const next = new Set(current)
                  if (next.has(activeFile.path)) {
                    next.delete(activeFile.path)
                  } else {
                    next.add(activeFile.path)
                  }
                  return next
                })
              }}
            >
              {markdownPreviewOpen || imagePreviewOpen ? (
                <Code2 size={13} strokeWidth={1.9} />
              ) : (
                <Eye size={13} strokeWidth={1.9} />
              )}
              {markdownPreviewOpen || imagePreviewOpen ? 'Éditeur' : 'Aperçu'}
            </button>
          ) : null}
        </>
      ) : null}
      <div ref={containerRef} className="monaco-host" />
      {markdownPreviewOpen && activeFile ? (
        <Suspense fallback={<div className="markdown-preview" aria-busy="true" />}>
          <MarkdownPreview content={activeFile.content} fileName={activeFile.name} />
        </Suspense>
      ) : null}
      {imagePreviewOpen && activeFile ? (
        <Suspense fallback={<div className="image-preview" aria-busy="true" />}>
          <ImagePreview filePath={activeFile.path} />
        </Suspense>
      ) : null}
      {!activeFile ? (
        showCompactEmptyState ? (
          <div className="editor-empty-pane">
            <p>Aucun éditeur dans ce groupe.</p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                if (pane === 'secondary') {
                  closeSplit()
                } else {
                  openCommandPalette('files')
                }
              }}
            >
              {pane === 'secondary' ? 'Fermer la division' : 'Ouvrir un fichier'}
            </button>
          </div>
        ) : (
          <EditorWelcome />
        )
      ) : null}
    </div>
  )
}
