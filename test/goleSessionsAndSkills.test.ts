import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { formatGoleError, isCodeProvider } from '../src/goleTypes'
import { GoleSessionStore } from '../src/main/goleSessions'
import { GoleSkillsManager } from '../src/main/goleSkills'

test('persists, renames, prunes, and exports local Gole sessions safely', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cami-gole-sessions-'))
  try {
    const store = new GoleSessionStore(tempRoot)
    const saved = await store.save({
      id: 'session-123456',
      title: 'Initial',
      workspacePath: '/tmp/project',
      mode: 'code',
      provider: 'openrouter',
      model: 'qwen/qwen4-35b-a3b',
      messages: [
        { id: 'm1', kind: 'user', text: 'Bonjour', timestamp: Date.now(), mode: 'code' }
      ],
      linkedFiles: ['src/app.ts'],
      proposedEdits: []
    })

    assert.equal(saved.messageCount, 1)
    assert.equal((await store.list()).length, 1)

    const renamed = await store.rename(saved.id, 'Debug API')
    assert.equal(renamed.title, 'Debug API')

    const exported = JSON.parse(await store.exportJson(saved.id))
    assert.equal(exported.title, 'Debug API')
    assert.deepEqual(exported.linkedFiles, ['src/app.ts'])

    await assert.rejects(() => store.get('../escape'), /Identifiant de session Gole invalide/)

    const info = await store.storageInfo()
    assert.equal(info.sessionCount, 1)
    assert.ok(info.totalBytes > 0)

    await store.remove(saved.id)
    assert.equal((await store.list()).length, 0)
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
})

test('provides the 4 built-in Gole skills and persists enable/disable state', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cami-gole-skills-'))
  try {
    const manager = new GoleSkillsManager(tempRoot)
    const initial = await manager.list()
    assert.deepEqual(
      initial.map((skill) => skill.id),
      ['debug-python', 'refactor-clean', 'git-helper', 'fix-build']
    )
    assert.ok(initial.every((skill) => !skill.enabled && skill.description.length > 10))

    const updated = await manager.setEnabled('debug-python', true)
    assert.equal(updated.find((s) => s.id === 'debug-python')?.enabled, true)

    const reloaded = await manager.list()
    assert.equal(reloaded.find((s) => s.id === 'debug-python')?.enabled, true)
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
})

test('formats API errors cleanly and separates code vs browser providers', () => {
  assert.match(formatGoleError('HTTP 401 Unauthorized'), /401/)
  assert.match(formatGoleError('HTTP 429 Too Many Requests'), /429/)
  assert.match(formatGoleError('insufficient_quota'), /Quota épuisé/)
  assert.match(formatGoleError('The operation timed out (ETIMEDOUT)'), /timeout/i)
  assert.match(formatGoleError('connect ECONNREFUSED 127.0.0.1:11434'), /serveur local/)

  assert.equal(isCodeProvider('openrouter'), true)
  assert.equal(isCodeProvider('openai'), true)
  assert.equal(isCodeProvider('openai-compatible'), true)
  assert.equal(isCodeProvider('deepseek'), false)
  assert.equal(isCodeProvider('gemini'), false)
})
