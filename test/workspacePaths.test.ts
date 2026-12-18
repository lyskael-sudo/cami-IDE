import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { isPathInside, resolveWorkspaceTarget } from '../src/main/workspacePaths'

// Prépare des dossiers de workspace et extérieur isolés pour tester les limites de chemins.
async function createWorkspaceFixture(): Promise<{
  root: string
  outside: string
  cleanup: () => Promise<void>
}> {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'cami-path-boundary-'))
  const root = path.join(parent, 'workspace')
  const outside = path.join(parent, 'outside')
  await Promise.all([mkdir(root), mkdir(outside)])
  return {
    root,
    outside,
    cleanup: () => rm(parent, { recursive: true, force: true })
  }
}

// Vérifie qu’un fichier réel situé dans le workspace peut être résolu.
test('workspace path resolution accepts a real file inside the root', async (context) => {
  const fixture = await createWorkspaceFixture()
  context.after(fixture.cleanup)
  const target = path.join(fixture.root, 'src', 'main.ts')
  await mkdir(path.dirname(target))
  await writeFile(target, 'export {}', 'utf8')

  assert.equal(await resolveWorkspaceTarget(fixture.root, target, 'Fichier'), target)
})

// Vérifie que les traversées parentales et les chemins voisins sont hors périmètre.
test('workspace path resolution rejects parent traversal and sibling-prefix paths', async (context) => {
  const fixture = await createWorkspaceFixture()
  context.after(fixture.cleanup)
  const outsideFile = path.join(fixture.outside, 'secret.txt')
  await writeFile(outsideFile, 'outside', 'utf8')
  const traversal = path.join(fixture.root, '..', 'outside', 'secret.txt')
  const siblingPrefix = `${fixture.root}-copy${path.sep}secret.txt`

  assert.equal(isPathInside(fixture.root, siblingPrefix), false)
  await assert.rejects(
    resolveWorkspaceTarget(fixture.root, traversal, 'Fichier'),
    /hors du dossier de travail/
  )
})

// Vérifie que les liens symboliques vers des ressources externes sont refusés.
test('workspace path resolution rejects symlinks to external files and directories', async (context) => {
  const fixture = await createWorkspaceFixture()
  context.after(fixture.cleanup)
  const outsideFile = path.join(fixture.outside, 'secret.txt')
  const outsideDirectory = path.join(fixture.outside, 'nested')
  await mkdir(outsideDirectory)
  await writeFile(outsideFile, 'outside', 'utf8')
  await writeFile(path.join(outsideDirectory, 'nested.txt'), 'outside', 'utf8')
  await symlink(outsideFile, path.join(fixture.root, 'external-file'))
  await symlink(outsideDirectory, path.join(fixture.root, 'external-directory'), 'dir')

  await assert.rejects(
    resolveWorkspaceTarget(fixture.root, path.join(fixture.root, 'external-file'), 'Fichier'),
    /chemin résolu sort du dossier de travail/
  )
  await assert.rejects(
    resolveWorkspaceTarget(
      fixture.root,
      path.join(fixture.root, 'external-directory', 'nested.txt'),
      'Fichier'
    ),
    /chemin résolu sort du dossier de travail/
  )
})
