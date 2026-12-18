import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { LspManager } from '../src/main/lsp'
import { listTasks } from '../src/main/tasks'
import { initializeCompiledWorkspaceTemplates } from '../src/main/workspaceTemplates'

// Crée un workspace temporaire et inscrit son nettoyage dans le cycle de vie du test.
async function createWorkspace(context: {
  after: (callback: () => void | Promise<void>) => void
}): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cami-workspace-config-'))
  context.after(() => rm(root, { recursive: true, force: true }))
  return root
}

// Écrit une configuration de tâches dans le dossier .cami du workspace de test.
async function writeTaskConfiguration(root: string, contents: string): Promise<void> {
  const configDirectory = path.join(root, '.cami')
  await mkdir(configDirectory, { recursive: true })
  await writeFile(path.join(configDirectory, 'tasks.json'), contents, 'utf8')
}

// Vérifie qu’une configuration JSON invalide produit une erreur contextualisée.
test('malformed task JSON reports the configuration file and parse error', async (context) => {
  const root = await createWorkspace(context)
  await writeTaskConfiguration(root, '{"tasks": [}')

  await assert.rejects(listTasks(root), /JSON invalide dans « tasks\.json »/)
})

// Vérifie que le validateur signale la commande absente d’une tâche.
test('task entries without a command report the missing required field', async (context) => {
  const root = await createWorkspace(context)
  await writeTaskConfiguration(root, JSON.stringify({ tasks: [{ label: 'Build' }] }))

  await assert.rejects(listTasks(root), /doit définir « command »/)
})

// Vérifie qu’une commande de tâche absente du PATH est signalée clairement.
test('configured tasks report commands missing from PATH', async (context) => {
  const root = await createWorkspace(context)
  const command = 'cami-test-missing-executable-7f6a82'
  await writeTaskConfiguration(
    root,
    JSON.stringify({
      tasks: [{ label: 'Build', type: 'process', command }]
    })
  )

  await assert.rejects(listTasks(root), new RegExp(`${command}.*introuvable dans PATH`))
})

// Vérifie qu’une configuration LSP invalide apparaît dans le résultat et dans la sortie.
test('language server config errors are returned and written to the output event', async (context) => {
  const root = await createWorkspace(context)
  const configDirectory = path.join(root, '.cami')
  await mkdir(configDirectory)
  await writeFile(
    path.join(configDirectory, 'language-servers.json'),
    JSON.stringify({ servers: [{ id: 'custom-server', languages: ['cami-test'] }] }),
    'utf8'
  )

  const events: Array<{ channel: string; payload: unknown }> = []
  const manager = new LspManager((channel, payload) => {
    events.push({ channel, payload })
  })
  context.after(() => manager.dispose())
  manager.setWorkspace(root)

  const result = await manager.ensure('cami-test', path.join(root, 'main.cami'))

  assert.equal(result.available, false)
  assert.match(result.message, /language-servers\.json/)
  assert.match(result.message, /doit définir un « id » valide/)
  assert.ok(
    events.some(
      (event) =>
        event.channel === 'lsp:log' &&
        JSON.stringify(event.payload).includes('language-servers.json')
    )
  )
})

// Vérifie qu’un exécutable LSP personnalisé introuvable est indiqué au workspace.
test('language server config reports a missing custom executable', async (context) => {
  const root = await createWorkspace(context)
  const configDirectory = path.join(root, '.cami')
  await mkdir(configDirectory)
  const command = 'cami-test-missing-lsp-6c274b'
  await writeFile(
    path.join(configDirectory, 'language-servers.json'),
    JSON.stringify({
      servers: [
        {
          id: 'custom-server',
          label: 'Custom server',
          languages: ['cami-test'],
          command
        }
      ]
    }),
    'utf8'
  )

  const manager = new LspManager(() => {})
  context.after(() => manager.dispose())
  manager.setWorkspace(root)

  const result = await manager.ensure('cami-test', path.join(root, 'main.cami'))

  assert.equal(result.available, false)
  assert.match(result.message, new RegExp(`${command}.*introuvable ou non exécutable`))
})

// Vérifie que l’initialisation ajoute les modèles manquants sans écraser les fichiers.
test('compiled workspace templates create missing files without overwriting existing ones', async (context) => {
  const root = await createWorkspace(context)
  const configDirectory = path.join(root, '.cami')
  await mkdir(configDirectory)
  const taskConfigPath = path.join(configDirectory, 'tasks.json')
  await writeFile(taskConfigPath, '{"tasks":[]}', 'utf8')

  const result = await initializeCompiledWorkspaceTemplates(root)

  assert.deepEqual(result.createdFiles, ['.cami/language-servers.json'])
  assert.deepEqual(result.skippedFiles, ['.cami/tasks.json'])
  assert.equal(await readFile(taskConfigPath, 'utf8'), '{"tasks":[]}')
  const languageConfig = JSON.parse(
    await readFile(path.join(configDirectory, 'language-servers.json'), 'utf8')
  ) as { servers?: unknown }
  assert.ok(Array.isArray(languageConfig.servers))
})

// Vérifie que l’initialisation refuse un lien .cami pointant à l’extérieur du workspace.
test('compiled workspace templates reject a .cami symlink to outside the workspace', async (context) => {
  const root = await createWorkspace(context)
  const parent = path.dirname(root)
  const outside = path.join(parent, `${path.basename(root)}-outside`)
  await mkdir(outside)
  context.after(() => rm(outside, { recursive: true, force: true }))
  await symlink(outside, path.join(root, '.cami'), 'dir')

  await assert.rejects(
    initializeCompiledWorkspaceTemplates(root),
    /Le chemin \.cami doit être un dossier normal/
  )
})
