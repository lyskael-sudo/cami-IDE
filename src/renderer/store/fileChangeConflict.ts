export interface FileChangeSnapshot {
  content: string
  savedContent: string
  isDirty: boolean
}

export type ExternalFileChangeResolution =
  | { action: 'replace' }
  | { action: 'preserve'; conflict: boolean }

// Implémente la logique de resolve external file change.
export function resolveExternalFileChange(
  file: FileChangeSnapshot,
  diskContent: string
): ExternalFileChangeResolution {
  if (!file.isDirty || diskContent === file.content) {
    return { action: 'replace' }
  }

  if (diskContent === file.savedContent) {
    return { action: 'preserve', conflict: false }
  }

  return { action: 'preserve', conflict: true }
}
