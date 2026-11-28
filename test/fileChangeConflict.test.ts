import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveExternalFileChange } from '../src/renderer/store/fileChangeConflict'

test('Gole disk changes do not replace a dirty renderer buffer', () => {
  const buffer = {
    content: 'local unsaved edit',
    savedContent: 'original disk version',
    isDirty: true
  }
  const result = resolveExternalFileChange(buffer, 'Gole changed the file')

  assert.deepEqual(result, { action: 'preserve', conflict: true })
  assert.equal(buffer.content, 'local unsaved edit')
  assert.equal(buffer.isDirty, true)
})

test('a disk update matching the dirty buffer marks that buffer safe to accept', () => {
  const buffer = {
    content: 'same content',
    savedContent: 'original disk version',
    isDirty: true
  }

  assert.deepEqual(resolveExternalFileChange(buffer, buffer.content), { action: 'replace' })
})

test('unrelated disk changes preserve local edits without reporting a conflict', () => {
  const buffer = {
    content: 'local unsaved edit',
    savedContent: 'original disk version',
    isDirty: true
  }

  assert.deepEqual(
    resolveExternalFileChange(buffer, buffer.savedContent),
    { action: 'preserve', conflict: false }
  )
})
