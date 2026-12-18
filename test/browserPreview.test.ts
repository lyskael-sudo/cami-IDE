import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { BrowserPreviewManager, parsePreviewUrl } from '../src/main/browserPreview'

// Vérifie que les adresses abrégées et complètes sont normalisées correctement.
test('preview URL parsing accepts host:port shorthand', () => {
  assert.equal(parsePreviewUrl('localhost:3000'), 'http://localhost:3000/')
  assert.equal(parsePreviewUrl('https://example.test/path'), 'https://example.test/path')
})

// Vérifie que les URL dangereuses ou mal formées sont rejetées.
test('preview URL parsing rejects unsafe and malformed addresses', () => {
  for (const input of [
    '',
    null,
    'file:///etc/passwd',
    'javascript:alert(1)',
    'http://user:password@example.test',
    'http:///missing-host'
  ]) {
    assert.throws(() => parsePreviewUrl(input))
  }
})

// Vérifie le service HTTP du workspace et le refus des liens symboliques externes.
test('static preview serves workspace HTML and rejects external symlinks', async (context) => {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'cami-web-preview-'))
  context.after(() => rm(parent, { recursive: true, force: true }))
  const root = path.join(parent, 'workspace')
  const outside = path.join(parent, 'outside')
  await Promise.all([mkdir(root), mkdir(outside)])
  await writeFile(path.join(root, 'index.html'), '<h1>Cami preview works</h1>')
  await writeFile(path.join(outside, 'index.html'), '<h1>outside</h1>')
  await symlink(outside, path.join(root, 'linked'), 'dir')

  const owner = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send: () => undefined
  })
  const manager = new BrowserPreviewManager()
  // Arrête le serveur et libère ses ressources même si une assertion échoue.
  context.after(async () => {
    await manager.stopServer()
    manager.dispose()
  })
  const baseUrl = await manager.startServer(owner, root, 'static')

  const page = await fetch(baseUrl)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  assert.match(await page.text(), /Cami preview works/)

  const symlinkedPage = await fetch(new URL('linked/', baseUrl))
  assert.equal(symlinkedPage.status, 403)
})
