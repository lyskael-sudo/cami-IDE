import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type {
  GoleMode,
  GoleProposedEdit,
  GoleSession,
  GoleSessionMessage,
  GoleSessionSummary,
  GoleStorageInfo
} from '../goleTypes'

const SESSION_ID_PATTERN = /^[a-z0-9][a-z0-9-]{5,63}$/i
const MAX_SESSIONS = 200
const MAX_MESSAGES_PER_SESSION = 500
const MAX_SESSION_BYTES = 4 * 1024 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validMode(value: unknown): GoleMode {
  return value === 'browser' ? 'browser' : 'code'
}

function normalizeMessages(raw: unknown): GoleSessionMessage[] {
  if (!Array.isArray(raw)) return []
  const validKinds = new Set(['user', 'assistant', 'thought', 'tool', 'result', 'error'])
  return raw
    .slice(-MAX_MESSAGES_PER_SESSION)
    .filter(isRecord)
    .map((entry): GoleSessionMessage | null => {
      if (typeof entry.text !== 'string' || typeof entry.kind !== 'string' || !validKinds.has(entry.kind)) {
        return null
      }
      return {
        id: typeof entry.id === 'string' && entry.id.length <= 80 ? entry.id : randomUUID(),
        kind: entry.kind as GoleSessionMessage['kind'],
        text: entry.text.slice(0, 50_000),
        timestamp: typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp) ? entry.timestamp : Date.now(),
        mode: validMode(entry.mode)
      }
    })
    .filter((entry): entry is GoleSessionMessage => entry !== null)
}

function normalizeEdits(raw: unknown): GoleProposedEdit[] {
  if (!Array.isArray(raw)) return []
  const validStatuses = new Set(['pending', 'applied', 'rejected'])
  return raw
    .slice(-100)
    .filter(isRecord)
    .map((entry): GoleProposedEdit | null => {
      if (typeof entry.filePath !== 'string' || typeof entry.proposedSnippet !== 'string') return null
      return {
        id: typeof entry.id === 'string' ? entry.id : randomUUID(),
        filePath: entry.filePath.slice(0, 1024),
        relativePath: typeof entry.relativePath === 'string' ? entry.relativePath.slice(0, 512) : entry.filePath,
        originalSnippet: typeof entry.originalSnippet === 'string' ? entry.originalSnippet.slice(0, 20_000) : '',
        proposedSnippet: entry.proposedSnippet.slice(0, 20_000),
        status: typeof entry.status === 'string' && validStatuses.has(entry.status)
          ? (entry.status as GoleProposedEdit['status'])
          : 'pending',
        createdAt: typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) ? entry.createdAt : Date.now()
      }
    })
    .filter((entry): entry is GoleProposedEdit => entry !== null)
}

export function normalizeSession(raw: unknown): GoleSession {
  if (!isRecord(raw)) throw new Error('Session Gole invalide.')
  const id = typeof raw.id === 'string' && SESSION_ID_PATTERN.test(raw.id) ? raw.id : randomUUID()
  const now = Date.now()
  const messages = normalizeMessages(raw.messages)
  const proposedEdits = normalizeEdits(raw.proposedEdits)
  const linkedFiles = Array.isArray(raw.linkedFiles)
    ? raw.linkedFiles.filter((file): file is string => typeof file === 'string' && file.length <= 1024).slice(0, 50)
    : []
  const title =
    typeof raw.title === 'string' && raw.title.trim().length > 0
      ? raw.title.trim().slice(0, 120)
      : 'Nouvelle session'

  return {
    id,
    title,
    workspacePath: typeof raw.workspacePath === 'string' ? raw.workspacePath.slice(0, 1024) : null,
    mode: validMode(raw.mode),
    provider: typeof raw.provider === 'string' ? raw.provider.slice(0, 64) : 'openai-compatible',
    model: typeof raw.model === 'string' ? raw.model.slice(0, 160) : null,
    messageCount: messages.length,
    pendingEditsCount: proposedEdits.filter((edit) => edit.status === 'pending').length,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
    messages,
    linkedFiles,
    proposedEdits
  }
}

export function toSessionSummary(session: GoleSession): GoleSessionSummary {
  return {
    id: session.id,
    title: session.title,
    workspacePath: session.workspacePath,
    mode: session.mode,
    provider: session.provider,
    model: session.model,
    messageCount: session.messages.length,
    pendingEditsCount: session.proposedEdits.filter((edit) => edit.status === 'pending').length,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt
  }
}

export class GoleSessionStore {
  constructor(private readonly sessionsDir: string) {}

  get directory(): string {
    return this.sessionsDir
  }

  private filePath(id: string): string {
    if (!SESSION_ID_PATTERN.test(id)) {
      throw new Error('Identifiant de session Gole invalide.')
    }
    const target = path.resolve(this.sessionsDir, `${id}.json`)
    if (path.dirname(target) !== path.resolve(this.sessionsDir)) {
      throw new Error('Chemin de session Gole hors du dossier autorisé.')
    }
    return target
  }

  private async atomicWrite(file: string, content: string): Promise<void> {
    await fs.mkdir(this.sessionsDir, { recursive: true })
    const temp = `${file}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temp, content, { encoding: 'utf8', mode: 0o600 })
      if (process.platform !== 'win32') await fs.chmod(temp, 0o600)
      await fs.rename(temp, file)
    } catch (error) {
      await fs.rm(temp, { force: true })
      throw error
    }
  }

  async list(): Promise<GoleSessionSummary[]> {
    let entries: string[]
    try {
      entries = await fs.readdir(this.sessionsDir)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
      throw error
    }

    const summaries: GoleSessionSummary[] = []
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue
      const id = entry.slice(0, -5)
      if (!SESSION_ID_PATTERN.test(id)) continue
      try {
        const session = await this.get(id)
        if (session) summaries.push(toSessionSummary(session))
      } catch {
        // Ignore corrupted individual session files so the list stays usable.
      }
    }
    return summaries.sort((left, right) => right.updatedAt - left.updatedAt).slice(0, MAX_SESSIONS)
  }

  async get(id: string): Promise<GoleSession | null> {
    const file = this.filePath(id)
    try {
      const stats = await fs.stat(file)
      if (!stats.isFile() || stats.size > MAX_SESSION_BYTES) return null
      const content = await fs.readFile(file, 'utf8')
      return normalizeSession(JSON.parse(content))
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null
      throw error
    }
  }

  async save(raw: unknown): Promise<GoleSession> {
    const normalized = normalizeSession(raw)
    const updated: GoleSession = {
      ...normalized,
      updatedAt: Date.now(),
      messageCount: normalized.messages.length,
      pendingEditsCount: normalized.proposedEdits.filter((edit) => edit.status === 'pending').length
    }
    await this.atomicWrite(this.filePath(updated.id), `${JSON.stringify(updated, null, 2)}\n`)
    return updated
  }

  async rename(id: string, title: string): Promise<GoleSession> {
    const session = await this.get(id)
    if (!session) throw new Error('Session Gole introuvable.')
    const trimmed = title.trim().slice(0, 120)
    if (!trimmed) throw new Error('Le titre de la session ne peut pas être vide.')
    return this.save({ ...session, title: trimmed })
  }

  async remove(id: string): Promise<void> {
    await fs.rm(this.filePath(id), { force: true })
  }

  async exportJson(id: string): Promise<string> {
    const session = await this.get(id)
    if (!session) throw new Error('Session Gole introuvable.')
    return JSON.stringify(session, null, 2)
  }

  async pruneOlderThan(days: number): Promise<number> {
    const safeDays = Math.max(1, Math.min(365, Math.floor(days)))
    const cutoff = Date.now() - safeDays * 86_400_000
    const summaries = await this.list()
    let deleted = 0
    for (const summary of summaries) {
      if (summary.updatedAt < cutoff) {
        await this.remove(summary.id)
        deleted += 1
      }
    }
    return deleted
  }

  async storageInfo(): Promise<GoleStorageInfo> {
    let totalBytes = 0
    let sessionCount = 0
    try {
      const entries = await fs.readdir(this.sessionsDir)
      for (const entry of entries) {
        if (!entry.endsWith('.json')) continue
        try {
          const stats = await fs.stat(path.join(this.sessionsDir, entry))
          if (stats.isFile()) {
            totalBytes += stats.size
            sessionCount += 1
          }
        } catch {
          // Skip unreadable files.
        }
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
    return { sessionsDir: this.sessionsDir, sessionCount, totalBytes }
  }
}
