import { promises as fs } from 'node:fs'
import path from 'node:path'
import { resolveWorkspaceTarget } from './workspacePaths'

export interface WorkspaceTemplateResult {
  createdFiles: string[]
  skippedFiles: string[]
}

const COMPILED_TASKS = `{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "Build C (gcc)",
      "type": "process",
      "command": "gcc",
      "args": ["-Wall", "-Wextra", "-g", "src/main.c", "-o", "main-c"],
      "group": "build"
    },
    {
      "label": "Build C++ (g++)",
      "type": "process",
      "command": "g++",
      "args": ["-Wall", "-Wextra", "-g", "src/main.cpp", "-o", "main-cpp"],
      "group": "build"
    },
    {
      "label": "Cargo check",
      "type": "process",
      "command": "cargo",
      "args": ["check"],
      "group": "build"
    },
    {
      "label": "Cargo test",
      "type": "process",
      "command": "cargo",
      "args": ["test"],
      "group": "test"
    }
  ]
}
`

const COMPILED_LANGUAGE_SERVERS = `{
  "servers": [
    {
      "id": "clangd",
      "label": "clangd (C / C++)",
      "languages": ["c", "cpp"],
      "command": "clangd",
      "args": []
    },
    {
      "id": "rust-analyzer",
      "label": "rust-analyzer",
      "languages": ["rust"],
      "command": "rust-analyzer",
      "args": []
    }
  ]
}
`

/** Implémente l’opération « error Code ». */
function errorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return null
  }
  return typeof error.code === 'string' ? error.code : null
}

/** Implémente l’opération « ensure Configuration Directory ». */
async function ensureConfigurationDirectory(root: string, directoryPath: string): Promise<string> {
  try {
    const stats = await fs.lstat(directoryPath)
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new Error('Le chemin .cami doit être un dossier normal du workspace.')
    }
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') {
      throw error
    }
    await fs.mkdir(directoryPath)
  }

  return resolveWorkspaceTarget(root, directoryPath, 'Dossier de configuration')
}

/** Implémente l’opération « initialize Compiled Workspace Templates ». */
export async function initializeCompiledWorkspaceTemplates(
  root: string
): Promise<WorkspaceTemplateResult> {
  const configDirectory = await ensureConfigurationDirectory(root, path.join(root, '.cami'))
  const templates = [
    { name: 'tasks.json', content: COMPILED_TASKS },
    { name: 'language-servers.json', content: COMPILED_LANGUAGE_SERVERS }
  ]
  const result: WorkspaceTemplateResult = { createdFiles: [], skippedFiles: [] }

  for (const template of templates) {
    const targetPath = path.join(configDirectory, template.name)
    try {
      await fs.writeFile(targetPath, template.content, {
        encoding: 'utf8',
        flag: 'wx'
      })
      result.createdFiles.push(path.relative(root, targetPath).split(path.sep).join('/'))
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') {
        throw error
      }
      result.skippedFiles.push(path.relative(root, targetPath).split(path.sep).join('/'))
    }
  }

  return result
}
