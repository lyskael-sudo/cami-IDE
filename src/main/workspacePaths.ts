import { realpath } from 'node:fs/promises'
import path from 'node:path'

/** Détermine si Path Inside. */
export function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  )
}

/** Analyse Absolute Path. */
export function parseAbsolutePath(input: unknown, label: string): string {
  if (
    typeof input !== 'string' ||
    input.length === 0 ||
    input.length > 4_096 ||
    input.includes('\0')
  ) {
    throw new Error(`${label} invalide.`)
  }

  if (!path.isAbsolute(input)) {
    throw new Error(`${label} doit être un chemin absolu.`)
  }

  return path.resolve(input)
}

/** Résout Workspace Target. */
export async function resolveWorkspaceTarget(
  root: string,
  input: unknown,
  label: string
): Promise<string> {
  const lexicalPath = parseAbsolutePath(input, label)
  if (!isPathInside(root, lexicalPath)) {
    throw new Error('Accès refusé : le chemin se trouve hors du dossier de travail.')
  }

  const realPath = await realpath(lexicalPath)
  if (!isPathInside(root, realPath)) {
    throw new Error('Accès refusé : le chemin résolu sort du dossier de travail.')
  }

  return realPath
}
