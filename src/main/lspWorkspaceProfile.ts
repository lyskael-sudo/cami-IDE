import { promises as fs } from 'node:fs'
import path from 'node:path'
import { findExecutable } from './processUtils'

export interface WorkspaceLanguageProfile {
  pythonPath: string | null
  pythonVenvDir: string | null
  hasPyproject: boolean
  hasRuffConfig: boolean
  compileCommandsDir: string | null
  hasCMake: boolean
  hasMakefile: boolean
  shellcheckPath: string | null
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

async function detectPythonEnv(
  root: string
): Promise<{ pythonPath: string | null; pythonVenvDir: string | null }> {
  const candidates = ['.venv', 'venv', '.conda', 'env']
  const binSubdir = process.platform === 'win32' ? 'Scripts' : 'bin'
  const binName = process.platform === 'win32' ? 'python.exe' : 'python'

  for (const name of candidates) {
    const venvDir = path.join(root, name)
    const interpreter = path.join(venvDir, binSubdir, binName)
    if (await exists(interpreter)) {
      return { pythonPath: interpreter, pythonVenvDir: venvDir }
    }
  }

  const envVenv = process.env.VIRTUAL_ENV
  if (envVenv) {
    const interpreter = path.join(envVenv, binSubdir, binName)
    if (await exists(interpreter)) {
      return { pythonPath: interpreter, pythonVenvDir: envVenv }
    }
  }

  const systemPython =
    (await findExecutable('python3')) ?? (await findExecutable('python'))
  return { pythonPath: systemPython, pythonVenvDir: null }
}

async function detectCompileCommandsDir(root: string): Promise<string | null> {
  const dirs = ['', 'build', 'out', 'cmake-build-debug', 'cmake-build-release']
  for (const relativeDir of dirs) {
    const dir = relativeDir ? path.join(root, relativeDir) : root
    if (await exists(path.join(dir, 'compile_commands.json'))) {
      return dir
    }
  }
  return null
}

/** Détecte les outils et métadonnées workspace pour Python, Bash et C/C++. */
export async function detectWorkspaceLanguageProfile(
  root: string
): Promise<WorkspaceLanguageProfile> {
  const [
    python,
    hasPyproject,
    hasRuffConfig,
    compileCommandsDir,
    hasCMake,
    hasMakefile,
    shellcheckPath
  ] = await Promise.all([
    detectPythonEnv(root),
    exists(path.join(root, 'pyproject.toml')),
    Promise.any([
      exists(path.join(root, 'ruff.toml')),
      exists(path.join(root, '.ruff.toml'))
    ]).catch(() => false),
    detectCompileCommandsDir(root),
    exists(path.join(root, 'CMakeLists.txt')),
    exists(path.join(root, 'Makefile')),
    findExecutable('shellcheck')
  ])

  return {
    pythonPath: python.pythonPath,
    pythonVenvDir: python.pythonVenvDir,
    hasPyproject,
    hasRuffConfig: Boolean(hasRuffConfig),
    compileCommandsDir,
    hasCMake,
    hasMakefile,
    shellcheckPath
  }
}

/** Enrichit les arguments, l'env et les options d'init d'un serveur LSP natif. */
export async function enrichLspLaunchOptions(
  serverId: string,
  command: string,
  args: string[],
  env: Record<string, string>,
  initializationOptions: unknown,
  root: string
): Promise<{
  args: string[]
  env: Record<string, string>
  initializationOptions: unknown
  summary: string | null
}> {
  if (!['python', 'clangd', 'shell'].includes(serverId)) {
    return { args, env, initializationOptions, summary: null }
  }

  const profile = await detectWorkspaceLanguageProfile(root)
  const nextArgs = [...args]
  const nextEnv = { ...env }

  if (serverId === 'python') {
    const baseOptions =
      initializationOptions && typeof initializationOptions === 'object'
        ? (initializationOptions as Record<string, unknown>)
        : {}
    const pythonOptions = {
      ...baseOptions,
      ...(profile.pythonPath ? { pythonPath: profile.pythonPath } : {}),
      ...(profile.pythonVenvDir ? { venvPath: path.dirname(profile.pythonVenvDir), venv: path.basename(profile.pythonVenvDir) } : {})
    }
    if (profile.pythonVenvDir) {
      nextEnv.VIRTUAL_ENV = profile.pythonVenvDir
      const binDir = path.join(profile.pythonVenvDir, process.platform === 'win32' ? 'Scripts' : 'bin')
      nextEnv.PATH = `${binDir}${path.delimiter}${process.env.PATH ?? ''}`
    }
    const summary = profile.pythonVenvDir
      ? `Environnement Python détecté : ${path.basename(profile.pythonVenvDir)}`
      : profile.pythonPath
        ? `Interpréteur Python : ${path.basename(profile.pythonPath)}`
        : null
    return { args: nextArgs, env: nextEnv, initializationOptions: pythonOptions, summary }
  }

  if (serverId === 'clangd' && path.basename(command).includes('clangd')) {
    if (!nextArgs.some((arg) => arg.startsWith('--background-index'))) {
      nextArgs.push('--background-index')
    }
    if (!nextArgs.some((arg) => arg.startsWith('--header-insertion'))) {
      nextArgs.push('--header-insertion=iwyu')
    }
    if (
      profile.compileCommandsDir &&
      !nextArgs.some((arg) => arg.startsWith('--compile-commands-dir'))
    ) {
      nextArgs.push(`--compile-commands-dir=${profile.compileCommandsDir}`)
    }
    const details = [
      profile.compileCommandsDir
        ? `compile_commands.json (${path.relative(root, profile.compileCommandsDir) || '.'})`
        : null,
      profile.hasCMake ? 'CMake' : null,
      profile.hasMakefile ? 'Makefile' : null
    ].filter(Boolean)
    return {
      args: nextArgs,
      env: nextEnv,
      initializationOptions,
      summary: details.length > 0 ? `C/C++ détecté : ${details.join(', ')}` : null
    }
  }

  if (serverId === 'shell') {
    if (profile.shellcheckPath) {
      nextEnv.SHELLCHECK_PATH = profile.shellcheckPath
    }
    return {
      args: nextArgs,
      env: nextEnv,
      initializationOptions,
      summary: profile.shellcheckPath ? 'ShellCheck détecté et relié à bash-language-server' : null
    }
  }

  return { args: nextArgs, env: nextEnv, initializationOptions, summary: null }
}
