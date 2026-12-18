import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type {
  CdpCallFrame,
  CdpRemoteObject,
  DebugBreakpointFile,
  NormalizedBreakpoint,
  NormalizedBreakpointFile
} from './debugTypes'

export const MAX_CONFIG_BYTES = 1024 * 1024
export const MAX_BREAKPOINTS_PER_FILE = 500
export const MAX_STACK_FRAMES = 200
export const MAX_VARIABLES = 500
export const MAX_CONSOLE_TEXT = 32_000
export const REQUEST_TIMEOUT_MS = 20_000
export const START_TIMEOUT_MS = 60_000
export function pathIsInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  )
}

/** Implémente l’opération « as Record ». */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/** Lit String Array. */
export function readStringArray(value: unknown, maximum = 256): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value
    .filter(
      (entry): entry is string =>
        typeof entry === 'string' && entry.length <= 8_192 && !entry.includes('\0')
    )
    .slice(0, maximum)
}

/** Lit String Record. */
export function readStringRecord(value: unknown): Record<string, string> {
  const record = asRecord(value)
  if (!record) {
    return {}
  }
  const result: Record<string, string> = {}
  for (const [key, entry] of Object.entries(record)) {
    if (
      key.length > 0 &&
      key.length <= 256 &&
      typeof entry === 'string' &&
      entry.length <= 16_384 &&
      !key.includes('\0') &&
      !entry.includes('\0')
    ) {
      result[key] = entry
    }
  }
  return result
}

/** Implémente l’opération « truncate ». */
export function truncate(value: string, maximum = MAX_CONSOLE_TEXT): string {
  return value.length > maximum ? `${value.slice(0, maximum)}…` : value
}

/** Développe expand Launch String. */
export function expandLaunchString(
  value: string,
  root: string,
  activeFile: string | null = null
): string {
  return value.replace(/\$\{([^{}]+)\}/g, (match, expression: string) => {
    switch (expression) {
      case 'workspaceFolder':
      case 'workspaceRoot':
      case 'cwd':
        return root
      case 'workspaceFolderBasename':
        return path.basename(root)
      case 'file':
        return activeFile ?? match
      case 'relativeFile':
        return activeFile
          ? path.relative(root, activeFile).split(path.sep).join('/')
          : match
      case 'relativeFileDirname':
        return activeFile
          ? path.relative(root, path.dirname(activeFile)).split(path.sep).join('/')
          : match
      case 'fileBasename':
        return activeFile ? path.basename(activeFile) : match
      case 'fileDirname':
        return activeFile ? path.dirname(activeFile) : match
      case 'fileExtname':
        return activeFile ? path.extname(activeFile) : match
      case 'fileBasenameNoExtension':
        return activeFile ? path.basename(activeFile, path.extname(activeFile)) : match
      default:
        if (expression.startsWith('env:')) {
          return process.env[expression.slice(4)] ?? ''
        }
        return match
    }
  })
}

/** Développe expand Launch Value. */
export function expandLaunchValue(
  value: unknown,
  root: string,
  activeFile: string | null = null,
  depth = 0
): unknown {
  if (depth > 20) {
    return value
  }
  if (typeof value === 'string') {
    return expandLaunchString(value, root, activeFile)
  }
  if (Array.isArray(value)) {
    return value.map((entry) => expandLaunchValue(entry, root, activeFile, depth + 1))
  }
  const record = asRecord(value)
  if (record) {
    const expanded: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(record)) {
      expanded[key] = expandLaunchValue(entry, root, activeFile, depth + 1)
    }
    return expanded
  }
  return value
}

/** Normalise Breakpoints. */
export function normalizeBreakpoints(
  root: string,
  files: DebugBreakpointFile[]
): NormalizedBreakpointFile[] {
  const seenPaths = new Set<string>()
  const normalized: NormalizedBreakpointFile[] = []

  for (const file of files.slice(0, 2_000)) {
    if (!file || typeof file.path !== 'string' || !Array.isArray(file.breakpoints)) {
      continue
    }

    const filePath = path.resolve(file.path)
    if (!pathIsInside(root, filePath) || seenPaths.has(filePath)) {
      continue
    }
    seenPaths.add(filePath)

    const seenLocations = new Set<string>()
    const breakpoints: NormalizedBreakpoint[] = []
    for (const input of file.breakpoints.slice(0, MAX_BREAKPOINTS_PER_FILE)) {
      if (!input || typeof input !== 'object') {
        continue
      }
      const line = input.line
      const column = input.column
      if (
        !Number.isInteger(line) ||
        (line as number) < 1 ||
        (line as number) > 10_000_000 ||
        (column !== undefined &&
          (!Number.isInteger(column) || column < 1 || column > 10_000_000))
      ) {
        continue
      }
      const normalizedColumn = typeof column === 'number' ? column : 1
      const key = `${line}:${normalizedColumn}`
      if (seenLocations.has(key)) {
        continue
      }
      seenLocations.add(key)
      breakpoints.push({ line: line as number, column: normalizedColumn })
    }

    normalized.push({ path: filePath, breakpoints })
  }

  return normalized
}

/** Résout Source Path. */
export function resolveSourcePath(root: string, url: string | undefined): string | null {
  if (!url) {
    return null
  }
  try {
    const filePath = url.startsWith('file:')
      ? fileURLToPath(url)
      : path.isAbsolute(url)
        ? url
        : null
    if (!filePath) {
      return null
    }
    const resolved = path.resolve(filePath)
    return pathIsInside(root, resolved) ? resolved : null
  } catch {
    return null
  }
}

/** Implémente l’opération « relative Path Of ». */
export function relativePathOf(root: string, filePath: string | null): string | null {
  if (!filePath) {
    return null
  }
  return path.relative(root, filePath).split(path.sep).join('/')
}

/** Implémente l’opération « frame Location ». */
export function frameLocation(
  frame: CdpCallFrame,
  root: string,
  scriptUrl?: string
): {
  path: string | null
  relativePath: string | null
  line: number
  column: number
} {
  const sourcePath = resolveSourcePath(root, frame.url || scriptUrl)
  return {
    path: sourcePath,
    relativePath: relativePathOf(root, sourcePath),
    line: frame.location.lineNumber + 1,
    column: frame.location.columnNumber + 1
  }
}

/** Implémente l’opération « format Remote Object ». */
export function formatRemoteObject(value: CdpRemoteObject | undefined): string {
  if (!value) {
    return 'undefined'
  }
  if (value.type === 'undefined') {
    return 'undefined'
  }
  if (value.type === 'string') {
    return truncate(String(value.value ?? ''), 8_000)
  }
  if (value.type === 'number' || value.type === 'boolean' || value.type === 'bigint') {
    return truncate(
      String(value.value ?? value.unserializableValue ?? value.description ?? value.type),
      8_000
    )
  }
  if (value.type === 'symbol') {
    return truncate(value.description ?? 'Symbol()', 8_000)
  }
  if (value.type === 'function') {
    return truncate(value.description ?? 'function', 8_000)
  }
  if (value.subtype === 'null') {
    return 'null'
  }
  if (value.subtype === 'error') {
    return truncate(value.description ?? 'Error', 8_000)
  }

  const preview = value.preview
  if (preview?.properties && preview.properties.length > 0) {
    const entries = preview.properties.slice(0, 12).map((property) => {
      const name = property.name ?? '?'
      const propertyValue = property.value ?? property.type ?? ''
      return `${name}: ${propertyValue}`
    })
    const suffix = preview.overflow || preview.properties.length > 12 ? ', …' : ''
    if (preview.description) {
      const bracket = preview.description.match(/^([A-Za-z0-9_$.[\]]+)/)?.[1] ?? preview.description
      return truncate(`${bracket} { ${entries.join(', ')}${suffix} }`, 8_000)
    }
    return truncate(`{ ${entries.join(', ')}${suffix} }`, 8_000)
  }

  return truncate(value.description ?? 'objet', 8_000)
}
