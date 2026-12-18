'use strict';

const APPROVAL_REQUIRED_TOOLS = new Set([
  'write_file',
  'write_files',
  'replace_in_file',
  'delete_file',
  'run_command',
  'spawn_subagents'
]);

// Indique si l’outil peut modifier des fichiers, lancer du code ou déléguer des actions.
function requiresToolApproval(name) {
  return APPROVAL_REQUIRED_TOOLS.has(name) || name.startsWith('mcp__');
}

function preview(value, limit = 1_600) {
  if (typeof value !== 'string') return value;
  return value.length > limit ? `${value.slice(0, limit)}… (tronqué)` : value;
}

// Nettoie récursivement les arguments externes avant de les montrer à l’utilisateur.
function sanitizeArgs(value, key = '', depth = 0) {
  if (/key|token|secret|password|authorization/i.test(key)) return '[masqué]';
  if (typeof value === 'string') return preview(value, 800);
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeArgs(item, '', depth + 1));
  }
  if (value && typeof value === 'object' && depth < 4) {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 20)
        .map(([childKey, childValue]) => [
          childKey,
          sanitizeArgs(childValue, childKey, depth + 1)
        ])
    );
  }
  return value;
}

// Prépare un résumé lisible de l’action à valider sans envoyer de secrets à l’interface.
function summarizeToolAction(name, args = {}) {
  if (name === 'run_command') {
    return {
      command: preview(args.command, 4_000),
      cwd: preview(args.cwd, 500)
    };
  }
  if (name === 'write_file') {
    return {
      path: preview(args.path, 500),
      append: Boolean(args.append),
      content: preview(args.content)
    };
  }
  if (name === 'write_files') {
    const files = Array.isArray(args.files) ? args.files : [];
    return {
      files: files.slice(0, 10).map((file) => ({
        path: preview(file?.path, 500),
        content: preview(file?.content, 500)
      })),
      omittedFiles: Math.max(0, files.length - 10)
    };
  }
  if (name === 'replace_in_file') {
    return {
      path: preview(args.path, 500),
      find: preview(args.find, 800),
      replace: preview(args.replace, 800),
      use_regex: Boolean(args.use_regex),
      all_occurrences: Boolean(args.all_occurrences)
    };
  }
  if (name === 'delete_file') {
    return { path: preview(args.path, 500) };
  }
  if (name === 'spawn_subagents') {
    const tasks = Array.isArray(args.tasks) ? args.tasks : [args.tasks];
    return { tasks: tasks.slice(0, 5).map((task) => preview(task, 500)) };
  }

  return sanitizeArgs(args)
}

module.exports = { requiresToolApproval, summarizeToolAction }
