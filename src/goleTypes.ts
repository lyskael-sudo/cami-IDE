export type GoleMode = 'code' | 'browser'

export type GoleApprovalLevel = 'always' | 'commands-and-deletes'

export type GoleCodeProvider = 'openrouter' | 'openai' | 'openai-compatible'
export type GoleBrowserProvider = 'deepseek' | 'gemini'

export interface GoleCodeAgentSettings {
  approvalLevel: GoleApprovalLevel
  maxIterations: number
  temperature: number
  maxTokens: number
}

export interface GoleSkill {
  id: string
  name: string
  description: string
  instructions: string
  enabled: boolean
  builtIn: boolean
}

export type GoleMessageKind = 'user' | 'assistant' | 'thought' | 'tool' | 'result' | 'error'

export interface GoleSessionMessage {
  id: string
  kind: GoleMessageKind
  text: string
  timestamp: number
  mode: GoleMode
}

export interface GoleProposedEdit {
  id: string
  filePath: string
  relativePath: string
  originalSnippet: string
  proposedSnippet: string
  status: 'pending' | 'applied' | 'rejected'
  createdAt: number
}

export interface GoleSessionSummary {
  id: string
  title: string
  workspacePath: string | null
  mode: GoleMode
  provider: string
  model: string | null
  messageCount: number
  pendingEditsCount: number
  updatedAt: number
  createdAt: number
}

export interface GoleSession extends GoleSessionSummary {
  messages: GoleSessionMessage[]
  linkedFiles: string[]
  proposedEdits: GoleProposedEdit[]
}

export interface GoleApiTestResult {
  ok: boolean
  status: number | null
  latencyMs: number
  message: string
  modelFound?: boolean
}

export interface GoleStorageInfo {
  sessionsDir: string
  sessionCount: number
  totalBytes: number
}

export const DEFAULT_GOLE_CODE_AGENT: GoleCodeAgentSettings = {
  approvalLevel: 'always',
  maxIterations: 20,
  temperature: 0.2,
  maxTokens: 4096
}

export const DEFAULT_GOLE_OPENAI = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini'
}

export function isCodeProvider(provider: string): provider is GoleCodeProvider {
  return provider === 'openrouter' || provider === 'openai' || provider === 'openai-compatible'
}

/** Formate proprement les erreurs API (quota, 401, 429, timeout, réseau) en français. */
export function formatGoleError(raw: string): string {
  const lower = raw.toLowerCase()
  if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('invalid api key')) {
    return 'Erreur 401 (authentification) : clé API invalide ou expirée. Vérifiez vos paramètres Fournisseurs API.'
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Erreur 429 (limite de requêtes) : trop d’appels ou quota temporairement dépassé. Patientez puis réessayez.'
  }
  if (lower.includes('quota') || lower.includes('insufficient_quota') || lower.includes('credit')) {
    return 'Quota épuisé : votre fournisseur API indique un crédit insuffisant.'
  }
  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('etimedout')) {
    return 'Délai dépassé (timeout) : le serveur n’a pas répondu à temps.'
  }
  if (lower.includes('econnrefused')) {
    return 'Connexion refusée : vérifiez que votre serveur local (ex. Ollama / llama.cpp) est démarré.'
  }
  return raw
}
