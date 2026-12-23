import { app, dialog, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { testOpenAiCompatibleApi } from './goleApiTest'
import { GoleSessionStore } from './goleSessions'
import { GoleSkillsManager } from './goleSkills'

interface GoleIpcDeps {
  registerHandler: (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
  ) => void
  assertTrustedSender: (event: IpcMainInvokeEvent) => BrowserWindow
  requireTrustedWorkspace: () => string
  resolveExistingWorkspaceFile: (filePath: unknown, label: string) => Promise<string>
}

/** Enregistre les canaux IPC additifs Gole (sessions, skills, test API, patch). */
export function registerGoleExtendedHandlers(deps: GoleIpcDeps): void {
  const goleUserDir = path.join(app.getPath('userData'), 'gole')
  const sessionStore = new GoleSessionStore(path.join(goleUserDir, 'sessions'))
  const skillsManager = new GoleSkillsManager(goleUserDir)

  deps.registerHandler('gole-sessions:list', (event) => {
    deps.assertTrustedSender(event)
    return sessionStore.list()
  })

  deps.registerHandler('gole-sessions:get', (event, id) => {
    deps.assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant de session invalide.')
    return sessionStore.get(id)
  })

  deps.registerHandler('gole-sessions:save', (event, session) => {
    deps.assertTrustedSender(event)
    return sessionStore.save(session)
  })

  deps.registerHandler('gole-sessions:rename', (event, id, title) => {
    deps.assertTrustedSender(event)
    if (typeof id !== 'string' || typeof title !== 'string') {
      throw new Error('Paramètres de renommage invalides.')
    }
    return sessionStore.rename(id, title)
  })

  deps.registerHandler('gole-sessions:delete', async (event, id) => {
    deps.assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant de session invalide.')
    await sessionStore.remove(id)
  })

  deps.registerHandler('gole-sessions:export', async (event, id) => {
    const window = deps.assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant de session invalide.')
    const json = await sessionStore.exportJson(id)
    const result = await dialog.showSaveDialog(window, {
      title: 'Exporter la session Gole',
      defaultPath: `gole-session-${id.slice(0, 8)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return null
    await fs.writeFile(result.filePath, json, { encoding: 'utf8', mode: 0o600 })
    return result.filePath
  })

  deps.registerHandler('gole-sessions:prune', (event, days) => {
    deps.assertTrustedSender(event)
    if (typeof days !== 'number' || !Number.isFinite(days)) {
      throw new Error('Durée de rétention invalide.')
    }
    return sessionStore.pruneOlderThan(days)
  })

  deps.registerHandler('gole-sessions:storage-info', (event) => {
    deps.assertTrustedSender(event)
    return sessionStore.storageInfo()
  })

  deps.registerHandler('gole-skills:list', (event) => {
    deps.assertTrustedSender(event)
    return skillsManager.list()
  })

  deps.registerHandler('gole-skills:set-enabled', (event, id, enabled) => {
    deps.assertTrustedSender(event)
    if (typeof id !== 'string' || typeof enabled !== 'boolean') {
      throw new Error('Paramètres de skill invalides.')
    }
    return skillsManager.setEnabled(id, enabled)
  })

  deps.registerHandler('gole-api:test', (event, baseUrl, apiKey, model) => {
    deps.assertTrustedSender(event)
    if (
      typeof baseUrl !== 'string' ||
      typeof apiKey !== 'string' ||
      typeof model !== 'string'
    ) {
      throw new Error('Paramètres de test API invalides.')
    }
    return testOpenAiCompatibleApi(baseUrl, apiKey, model)
  })

  // Applique un bloc de modification proposé uniquement si l'original correspond exactement.
  deps.registerHandler('gole-edit:apply-block', async (event, filePath, originalSnippet, proposedSnippet) => {
    deps.assertTrustedSender(event)
    deps.requireTrustedWorkspace()
    if (typeof originalSnippet !== 'string' || typeof proposedSnippet !== 'string') {
      throw new Error('Bloc de modification invalide.')
    }
    const targetPath = await deps.resolveExistingWorkspaceFile(filePath, 'Fichier à modifier')
    const current = await fs.readFile(targetPath, 'utf8')
    const matchIndex = originalSnippet ? current.indexOf(originalSnippet) : -1
    if (matchIndex === -1) {
      throw new Error('Le bloc original ne correspond plus au fichier sur le disque. Aucune modification appliquée.')
    }
    if (current.indexOf(originalSnippet, matchIndex + 1) !== -1) {
      throw new Error('Le bloc original apparaît plusieurs fois dans le fichier. Précisez davantage de contexte.')
    }
    const updated =
      current.slice(0, matchIndex) +
      proposedSnippet +
      current.slice(matchIndex + originalSnippet.length)
    await fs.writeFile(targetPath, updated, 'utf8')
    return { applied: true, path: targetPath }
  })
}
