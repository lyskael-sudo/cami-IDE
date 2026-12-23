import {
  DEFAULT_GOLE_CODE_AGENT,
  DEFAULT_GOLE_OPENAI,
  isCodeProvider
} from '../../../goleTypes'
import type {
  GoleAIProvider,
  GoleBrowser,
  GoleMode,
  GoleOpenAICompatiblePreferences,
  GolePreferences,
  GoleSession,
  GoleSkill
} from '../../../preload'
import { useEditorStore } from '../../store/editorStore'
import { useLanguageStore } from '../../store/languageStore'

export const DEFAULT_GOLE_PREFERENCES: GolePreferences = {
  mode: 'code',
  browser: 'cami-browser',
  ai: 'openai-compatible',
  openaiCompatible: {
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    model: 'llama3.2'
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: '',
    model: 'qwen/qwen4-35b-a3b'
  },
  openai: { ...DEFAULT_GOLE_OPENAI },
  codeAgent: { ...DEFAULT_GOLE_CODE_AGENT }
}

export const BROWSERS: Array<{ value: GoleBrowser; label: string }> = [
  { value: 'cami-browser', label: 'Navigateur Cami' },
  { value: 'chromium', label: 'Chromium' },
  { value: 'firefox', label: 'Firefox' },
  { value: 'brave', label: 'Brave' },
  { value: 'librewolf', label: 'LibreWolf' },
  { value: 'tor', label: 'Tor Browser' }
]

export const CODE_PROVIDERS: Array<{ value: GoleAIProvider; label: string }> = [
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'openai-compatible', label: 'OpenAI-Compatible / Local' }
]

export const BROWSER_PROVIDERS: Array<{ value: GoleAIProvider; label: string }> = [
  { value: 'deepseek', label: 'DeepSeek Web' },
  { value: 'gemini', label: 'Gemini Web' }
]

export interface SlashCommandItem {
  command: string
  label: string
  description: string
  action: 'new-session' | 'mode' | 'skills' | 'settings' | 'help'
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  { command: '/new', label: 'Nouvelle session', description: 'Créer une conversation locale persistée', action: 'new-session' },
  { command: '/clear', label: 'Effacer', description: 'Repartir sur une nouvelle session vierge', action: 'new-session' },
  { command: '/mode', label: 'Basculer de mode', description: 'Passer entre Agent Code et Agent Navigateur', action: 'mode' },
  { command: '/skill', label: 'Skills', description: 'Activer ou désactiver un skill modulaire', action: 'skills' },
  { command: '/settings', label: 'Paramètres', description: 'Configurer API, agent code, navigateur et sessions', action: 'settings' },
  { command: '/help', label: 'Aide', description: 'Afficher les commandes et mentions @fichier', action: 'help' }
]

export function effectiveGoleMode(preferences: GolePreferences): GoleMode {
  return preferences.mode ?? (isCodeProvider(preferences.ai) ? 'code' : 'browser')
}

export function resolveApiConfig(preferences: GolePreferences): GoleOpenAICompatiblePreferences {
  if (preferences.ai === 'openrouter') {
    return preferences.openrouter ?? DEFAULT_GOLE_PREFERENCES.openrouter!
  }
  if (preferences.ai === 'openai') {
    return preferences.openai ?? DEFAULT_GOLE_OPENAI
  }
  return preferences.openaiCompatible ?? DEFAULT_GOLE_PREFERENCES.openaiCompatible!
}

/** Retourne vrai si le mode courant est prêt (aucune validation API en mode Navigateur). */
export function isGoleProviderReady(preferences: GolePreferences): boolean {
  const mode = effectiveGoleMode(preferences)
  if (mode === 'browser') return true
  const api = resolveApiConfig(preferences)
  if (!api.baseUrl.trim() || !api.model.trim()) return false
  if (preferences.ai === 'openrouter' || preferences.ai === 'openai') {
    return Boolean(api.apiKey.trim())
  }
  return true
}

export function createEmptySession(
  workspacePath: string | null,
  preferences: GolePreferences
): GoleSession {
  const mode = effectiveGoleMode(preferences)
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    title: 'Nouvelle session',
    workspacePath,
    mode,
    provider: preferences.ai,
    model: mode === 'code' ? resolveApiConfig(preferences).model : null,
    messageCount: 0,
    pendingEditsCount: 0,
    createdAt: now,
    updatedAt: now,
    messages: [],
    linkedFiles: [],
    proposedEdits: []
  }
}

export function buildGolePromptWithContext(
  userText: string,
  activeSkills: GoleSkill[],
  mode: GoleMode,
  linkedFiles: string[]
): { fullPrompt: string; attachedPaths: string[] } {
  const state = useEditorStore.getState()
  const activePath =
    state.splitOpen && state.activePane === 'secondary'
      ? state.secondaryFilePath
      : state.activeFilePath
  const file = state.openFiles.find((openFile) => openFile.path === activePath)
  const workspacePath = state.workspace?.path
  const relativePath =
    activePath && workspacePath && activePath.startsWith(`${workspacePath}/`)
      ? activePath.slice(workspacePath.length + 1).replace(/\\/g, '/')
      : null

  const attachedPaths = [...linkedFiles]
  if (relativePath && !attachedPaths.includes(relativePath)) {
    attachedPaths.push(relativePath)
  }

  const parts: string[] = [userText]
  const skillBlock = activeSkills
    .filter((skill) => skill.enabled)
    .map((skill) => `- ${skill.instructions}`)
    .join('\n')
  if (skillBlock) {
    parts.push(`Skills actifs:\n${skillBlock}`)
  }

  if (mode === 'code' && relativePath && file) {
    const diagnostics = activePath
      ? useLanguageStore.getState().diagnostics[activePath]?.slice(0, 12) ?? []
      : []
    const lines = file.content.split(/\r?\n/)
    const cursorLine = Math.max(1, state.cursor.line)
    const startLine = Math.max(0, cursorLine - 30)
    const endLine = Math.min(lines.length, cursorLine + 30)
    const excerpt = lines
      .slice(startLine, endLine)
      .map((line, index) => `${String(startLine + index + 1).padStart(4, ' ')} | ${line}`)
      .join('\n')
    const diagText =
      diagnostics.length > 0
        ? `\nDiagnostics actifs:\n${diagnostics.map((d) => `- L${d.range.start.line + 1}: ${d.message}`).join('\n')}`
        : ''
    parts.push(
      `Contexte Cami:\n- fichier actif: ${relativePath}\n- langage: ${file.language}\n- curseur: L${state.cursor.line}:C${state.cursor.column}${file.isDirty ? '\n- modifications non enregistrées' : ''}${diagText}\n\n\`\`\`${file.language}\n${excerpt.slice(0, 3_500)}\n\`\`\``
    )
  }

  const combined = parts.join('\n\n')
  return {
    fullPrompt: combined.length <= 7_900 ? combined : combined.slice(0, 7_900),
    attachedPaths: attachedPaths.slice(-20)
  }
}

export function displayToolArgs(args: Record<string, unknown>): string {
  const entry = Object.entries(args).find(([, value]) => typeof value === 'string')
  if (!entry) return ''
  return ` · ${entry[0]}: ${String(entry[1]).replace(/\s+/g, ' ').slice(0, 100)}`
}

export function displayToolResult(result: unknown): string {
  if (typeof result === 'string') return result.replace(/\s+/g, ' ').slice(0, 180)
  if (result === null || result === undefined) return ''
  return String(result).slice(0, 180)
}
