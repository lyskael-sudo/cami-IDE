import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WorkspaceAccessGate, type WorkspaceTrustStatus } from '../src/main/workspaceAccess'

// Vérifie que l’exécution est bloquée avant tout lancement dans les modes non approuvés.
test('task IPC execution wrapper refuses untrusted and restricted workspaces', async () => {
  for (const decision of ['untrusted', 'restricted'] satisfies WorkspaceTrustStatus[]) {
    const gate = new WorkspaceAccessGate(() => '/workspace', () => decision)
    let taskStarted = false

    await assert.rejects(
      Promise.resolve().then(() =>
        gate.runTrusted(() => {
          taskStarted = true
        })
      ),
      decision === 'restricted' ? /mode restreint/ : /n’est pas approuvé/
    )
    assert.equal(taskStarted, false)
  }
})

// Vérifie qu’une tâche approuvée reçoit bien le chemin du workspace actif.
test('trusted task IPC receives the active root and can execute', async () => {
  const gate = new WorkspaceAccessGate(() => '/workspace/project', () => 'trusted')
  const result = await gate.runTrusted(async (root) => `running:${root}`)

  assert.equal(result, 'running:/workspace/project')
})

// Vérifie que seules les écritures d’un workspace approuvé sont autorisées.
test('workspace writes are denied outside trusted mode', () => {
  const gate = new WorkspaceAccessGate(() => '/workspace', () => 'restricted')

  assert.throws(() => gate.requireWritableWorkspace(), /lecture seule/)
  assert.equal(
    new WorkspaceAccessGate(() => '/workspace', () => 'trusted').requireWritableWorkspace(),
    '/workspace'
  )
})

// Vérifie que les opérations exigeant un workspace échouent lorsqu’il n’y en a aucun.
test('execution is refused when no workspace is active', () => {
  const gate = new WorkspaceAccessGate(() => null, () => 'trusted')

  assert.throws(() => gate.requireTrustedWorkspace(), /Aucun dossier/)
})
