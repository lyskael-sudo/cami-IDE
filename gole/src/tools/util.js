// src/tools/util.js — Shared helpers for tool implementations
'use strict';

const fs     = require('fs');
const path   = require('path');
const config = require('../config');

// Directories never worth walking into
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next']);

/** Truncate long strings so they don't blow up the context window */
// Raccourcit une chaîne à la longueur autorisée.
function truncate(str, max = config.MAX_OUTPUT_LENGTH) {
  if (!str) return '';
  const s = String(str);
  if (s.length <= max) return s;
  const half = Math.floor(max / 2);
  return (
    s.slice(0, half) +
    `\n\n⚠ [OUTPUT TRUNCATED — ${s.length.toLocaleString()} chars total, showing first & last ${half} chars]\n\n` +
    s.slice(-half)
  );
}

/** Resolve a path relative to the working directory */
// Résout une référence vers sa valeur effective.
function resolve(filePath) {
  const configuredRoot = path.resolve(config.WORKING_DIR);
  const root = fs.realpathSync(configuredRoot);
  const target = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(configuredRoot, filePath);
  const isWithin = (base, candidate) => {
    const relative = path.relative(base, candidate);
    return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  };

  if (!isWithin(configuredRoot, target) && !isWithin(root, target)) {
    throw new Error(`Path is outside the workspace: ${filePath}`);
  }

  let existing = target;
  while (true) {
    try {
      fs.lstatSync(existing);
      break;
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      const parent = path.dirname(existing);
      if (parent === existing) throw new Error(`Cannot resolve workspace path: ${filePath}`);
      existing = parent;
    }
  }

  let canonicalExisting;
  try {
    canonicalExisting = fs.realpathSync(existing);
  } catch (error) {
    throw new Error(`Path traverses an unresolved symbolic link: ${filePath}`, { cause: error });
  }
  if (!isWithin(root, canonicalExisting)) {
    throw new Error(`Path resolves outside the workspace: ${filePath}`);
  }
  return target;
}

// Formate une taille octet lisible.
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

/** Path as the agent should pass it back to tools (relative to the working directory) */
// Rend un chemin relatif au contexte courant.
function rel(abs) {
  return path.relative(config.WORKING_DIR, abs) || '.';
}

/**
 * Recursive directory listing in pure Node (no shell, works on Windows).
 * Returns absolute paths (directories end with path.sep), directories first per level, sorted; stops at `limit`.
 */
// Parcourt récursivement les éléments ciblés.
function walk(root, { hidden = false, maxDepth = Infinity, limit = 300, dirs = true } = {}) {
  const out = [];
  (function visit(dir, depth) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
    for (const e of entries) {
      if (out.length >= limit) return;
      if (SKIP_DIRS.has(e.name) || (!hidden && e.name.startsWith('.'))) continue;
      if (e.isSymbolicLink()) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (dirs) out.push(abs + path.sep);
        if (depth < maxDepth) visit(abs, depth + 1);
      } else {
        out.push(abs);
      }
    }
  })(root, 1);
  return out;
}

/** Glob for a file name ("*.test.js", "test_?.py") → RegExp */
// Transforme un motif glob en expression régulière.
function globToRegExp(glob) {
  const body = String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${body}$`, 'i');
}

module.exports = { truncate, resolve, formatBytes, rel, walk, globToRegExp };
