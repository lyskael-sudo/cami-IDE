import { spawnSync } from 'node:child_process'

// Ignore la compilation du navigateur natif sur les plateformes non Linux.
if (process.platform !== 'linux') {
  process.exit(0)
}

// Compile WebKit natif et propage explicitement toute erreur ou code de sortie invalide.
const result = spawnSync('npm', ['run', 'native:build'], { stdio: 'inherit' })
if (result.error) {
  throw result.error
}
if (result.status !== 0) {
  process.exit(result.status ?? 1)
}
