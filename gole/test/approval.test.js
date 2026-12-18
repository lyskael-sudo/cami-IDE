'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requiresToolApproval, summarizeToolAction } = require('../src/approval');

// Vérifie que les actions modifiant le projet ou exécutant du code exigent une validation.
test('file writes, shell commands, delegation, and MCP calls require approval', () => {
  for (const name of [
    'write_file',
    'write_files',
    'replace_in_file',
    'delete_file',
    'run_command',
    'spawn_subagents',
    'mcp__server__write'
  ]) {
    assert.equal(requiresToolApproval(name), true, name);
  }
});

// Vérifie que les outils de lecture usuels ne bloquent pas le flux sur une demande d’approbation.
test('read-only tools do not require approval', () => {
  for (const name of ['read_file', 'list_directory', 'search_in_files', 'read_url']) {
    assert.equal(requiresToolApproval(name), false, name);
  }
});

// Vérifie que la demande de validation masque les secrets et borne les aperçus de fichiers.
test('tool approval summaries redact secrets and limit file previews', () => {
  const command = summarizeToolAction('run_command', {
    command: 'npm test',
    apiKey: 'must-not-be-shown'
  });
  assert.deepEqual(command, { command: 'npm test', cwd: undefined });

  const write = summarizeToolAction('write_file', {
    path: 'src/app.ts',
    content: 'a'.repeat(2_000)
  });
  assert.equal(write.path, 'src/app.ts');
  assert.equal(write.content, `${'a'.repeat(1_600)}… (tronqué)`);
});
