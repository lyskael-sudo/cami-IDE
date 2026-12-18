import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

export type WorkspaceTrustDecision = 'trusted' | 'restricted'

interface StoredWorkspaceTrust {
  path: string
  decision: WorkspaceTrustDecision
}

interface WorkspaceTrustFile {
  version: 1
  workspaces: StoredWorkspaceTrust[]
}

/** Détermine si Workspace Trust Decision. */
function isWorkspaceTrustDecision(value: unknown): value is WorkspaceTrustDecision {
  return value === 'trusted' || value === 'restricted'
}

/** Détermine si Workspace Trust File. */
function isWorkspaceTrustFile(value: unknown): value is WorkspaceTrustFile {
  if (!value || typeof value !== 'object') {
    return false
  }

  const file = value as Record<string, unknown>
  if (file.version !== 1 || !Array.isArray(file.workspaces)) {
    return false
  }

  const paths = new Set<string>()
  for (const entry of file.workspaces) {
    if (!entry || typeof entry !== 'object') {
      return false
    }

    const workspace = entry as Record<string, unknown>
    if (
      typeof workspace.path !== 'string' ||
      !path.isAbsolute(workspace.path) ||
      path.resolve(workspace.path) !== workspace.path ||
      paths.has(workspace.path) ||
      !isWorkspaceTrustDecision(workspace.decision)
    ) {
      return false
    }
    paths.add(workspace.path)
  }

  return true
}

export class WorkspaceTrustStore {
  private pendingWrite: Promise<void> = Promise.resolve()

  /** Initialise une instance et ses dépendances. */
  constructor(private readonly filePath: string) {}

  /** Obtient Decision. */
  async getDecision(workspacePath: string): Promise<WorkspaceTrustDecision | null> {
    await this.pendingWrite
    const records = await this.readRecords()
    return records.get(path.resolve(workspacePath)) ?? null
  }

  /** Définit Decision. */
  setDecision(workspacePath: string, decision: WorkspaceTrustDecision): Promise<void> {
    if (!path.isAbsolute(workspacePath) || !isWorkspaceTrustDecision(decision)) {
      return Promise.reject(new Error('Décision de confiance ou chemin workspace invalide.'))
    }

    const operation = this.pendingWrite.then(async () => {
      const records = await this.readRecords()
      records.set(path.resolve(workspacePath), decision)
      await this.writeRecords(records)
    })
    this.pendingWrite = operation.then(
      () => undefined,
      () => undefined
    )
    return operation
  }

  /** Lit Records. */
  private async readRecords(): Promise<Map<string, WorkspaceTrustDecision>> {
    let contents: string
    try {
      contents = await fs.readFile(this.filePath, 'utf8')
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return new Map()
      }
      throw error
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(contents)
    } catch (error) {
      throw new Error(`Le fichier de confiance workspace est invalide : ${String(error)}`)
    }

    if (!isWorkspaceTrustFile(parsed)) {
      throw new Error('Le fichier de confiance workspace contient des données invalides.')
    }

    return new Map(parsed.workspaces.map(({ path: workspacePath, decision }) => [
      workspacePath,
      decision
    ]))
  }

  /** Écrit Records. */
  private async writeRecords(records: Map<string, WorkspaceTrustDecision>): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true })
    const temporaryPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`
    const contents: WorkspaceTrustFile = {
      version: 1,
      workspaces: [...records.entries()].map(([workspacePath, decision]) => ({
        path: workspacePath,
        decision
      }))
    }

    try {
      await fs.writeFile(temporaryPath, `${JSON.stringify(contents, null, 2)}\n`, {
        encoding: 'utf8',
        mode: 0o600
      })
      await fs.rename(temporaryPath, this.filePath)
    } catch (error) {
      try {
        await fs.rm(temporaryPath, { force: true })
      } catch (cleanupError) {
        console.warn('[Cami] Impossible de supprimer le fichier temporaire de confiance :', cleanupError)
      }
      throw error
    }
  }
}
