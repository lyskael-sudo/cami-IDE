import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { GoleSkill } from '../goleTypes'

export const BUILTIN_GOLE_SKILLS: ReadonlyArray<Omit<GoleSkill, 'enabled'>> = [
  {
    id: 'debug-python',
    name: 'debug-python',
    description: 'Diagnostic d’erreurs Python, venv, tracebacks et tests ciblés.',
    instructions:
      'Skill actif [debug-python] : vérifie d’abord le virtualenv actif (.venv/venv), lis le traceback complet de bas en haut, isole la cause racine et propose un correctif minimal suivi d’un test ciblé (pytest / unittest).',
    builtIn: true
  },
  {
    id: 'refactor-clean',
    name: 'refactor-clean',
    description: 'Découpage de gros fichiers en modules (< 350 lignes) sans casser les contrats/imports.',
    instructions:
      'Skill actif [refactor-clean] : identifie les responsabilités cohésives, découpe en modules clairs de moins de 350 lignes, conserve tous les exports/types/contrats publics existants et vérifie la compilation après refactoring.',
    builtIn: true
  },
  {
    id: 'git-helper',
    name: 'git-helper',
    description: 'Analyse de git status/diff et proposition de messages de commit propres.',
    instructions:
      'Skill actif [git-helper] : inspecte git status et git diff avant toute action, regroupe les changements logiquement, signale les fichiers volumineux ou parasites et rédige des messages de commit conventionnels concis.',
    builtIn: true
  },
  {
    id: 'fix-build',
    name: 'fix-build',
    description: 'Lecture d’erreurs TypeScript/Vite/compilateur et correction minimale.',
    instructions:
      'Skill actif [fix-build] : lis les erreurs de compilation dans l’ordre (première erreur racine en priorité), corrige strictement le nécessaire sans contourner les types (pas de any inutile) puis relance la vérification.',
    builtIn: true
  }
]

const SKILL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,48}$/

export class GoleSkillsManager {
  private readonly statePath: string
  private readonly customDir: string

  constructor(goleUserDir: string) {
    this.statePath = path.join(goleUserDir, 'skills-state.json')
    this.customDir = path.join(goleUserDir, 'skills')
  }

  private async readState(): Promise<Record<string, boolean>> {
    try {
      const parsed = JSON.parse(await fs.readFile(this.statePath, 'utf8')) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
      const result: Record<string, boolean> = {}
      for (const [key, value] of Object.entries(parsed)) {
        if (SKILL_ID_PATTERN.test(key) && typeof value === 'boolean') {
          result[key] = value
        }
      }
      return result
    } catch {
      return {}
    }
  }

  private async readCustomSkills(state: Record<string, boolean>): Promise<GoleSkill[]> {
    let entries: string[]
    try {
      entries = await fs.readdir(this.customDir)
    } catch {
      return []
    }
    const skills: GoleSkill[] = []
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue
      try {
        const raw = JSON.parse(await fs.readFile(path.join(this.customDir, entry), 'utf8')) as Record<string, unknown>
        const id = typeof raw.id === 'string' ? raw.id.trim() : ''
        const name = typeof raw.name === 'string' ? raw.name.trim() : id
        const description = typeof raw.description === 'string' ? raw.description.trim() : ''
        const instructions = typeof raw.instructions === 'string' ? raw.instructions.trim() : ''
        if (!SKILL_ID_PATTERN.test(id) || !description || !instructions) continue
        if (BUILTIN_GOLE_SKILLS.some((item) => item.id === id)) continue
        skills.push({
          id,
          name: name.slice(0, 64),
          description: description.slice(0, 200),
          instructions: instructions.slice(0, 4_000),
          enabled: state[id] ?? false,
          builtIn: false
        })
      } catch {
        // Ignore invalid custom skill descriptors.
      }
    }
    return skills
  }

  async list(): Promise<GoleSkill[]> {
    const state = await this.readState()
    const builtIns: GoleSkill[] = BUILTIN_GOLE_SKILLS.map((skill) => ({
      ...skill,
      enabled: state[skill.id] ?? false
    }))
    const custom = await this.readCustomSkills(state)
    return [...builtIns, ...custom]
  }

  async setEnabled(id: string, enabled: boolean): Promise<GoleSkill[]> {
    if (!SKILL_ID_PATTERN.test(id)) throw new Error('Identifiant de skill invalide.')
    const state = await this.readState()
    state[id] = enabled
    await fs.mkdir(path.dirname(this.statePath), { recursive: true })
    const temp = `${this.statePath}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      await fs.rename(temp, this.statePath)
    } catch (error) {
      await fs.rm(temp, { force: true })
      throw error
    }
    return this.list()
  }
}
