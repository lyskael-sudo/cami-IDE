export const LANGUAGE_ICON_ALIASES: Record<string, string> = {
  angular: 'angular', ansible: 'ansible', apache: 'apache', apacheconf: 'apache',
  apachekafka: 'apacheKafka', astro: 'astro', bitbucket: 'bitbucket', biome: 'biome',
  bun: 'bun', c: 'c', c_header: 'c', clojure: 'clojure', cmake: 'cmake',
  cpp: 'cpp', cplusplus: 'cpp', csharp: 'dotnet', crystal: 'crystal', css: 'css',
  cssmodule: 'css', dart: 'dart', deno: 'deno', django: 'django', docker: 'docker',
  dockerfile: 'docker', dotnet: 'dotnet', electron: 'electron', elixir: 'elixir',
  eslint: 'eslint', erlang: 'erlang', express: 'express', fsharp: 'fsharp',
  flutter: 'flutter', gatsby: 'gatsby', git: 'git', gitcommit: 'git',
  gitconfig: 'git', gitignore: 'git', github: 'github', gitlab: 'gitlab',
  go: 'go', golang: 'go', graphql: 'graphql', handlebars: 'html', haskell: 'haskell',
  htm: 'html', html: 'html', java: 'openJdk', javascript: 'javaScript',
  javascriptreact: 'react', jl: 'julia', json: 'json', jsonc: 'json', jsonl: 'json',
  jsx: 'react', julia: 'julia', kotlin: 'kotlin', laravel: 'laravel', less: 'less',
  linux: 'linux', lua: 'lua', markdown: 'markdown', md: 'markdown', mdx: 'markdown',
  mongo: 'mongoDb', mongodb: 'mongoDb', mysql: 'mySql', nestjs: 'nestJs',
  next: 'nextJs', nextjs: 'nextJs', nginx: 'nginx', node: 'nodeJs', nodejs: 'nodeJs',
  npm: 'npm', nuget: 'nuget', ocaml: 'ocaml', perl: 'perl', php: 'php', pnpm: 'pnpm',
  postgresql: 'postgreSql', postgres: 'postgreSql', postcss: 'css', prettier: 'prettier',
  prisma: 'prisma', poetry: 'poetry', pypi: 'pypi', python: 'python', py: 'python',
  pyproject: 'python', react: 'react', redis: 'redis', remix: 'remix', ruby: 'ruby',
  rust: 'rust', sass: 'sass', scss: 'sass', scala: 'scala', solidity: 'solidity',
  spring: 'spring', sqlite: 'sqlite', svelte: 'svelte', swift: 'swift', symfony: 'symfony',
  tailwind: 'tailwind', tailwindcss: 'tailwind', terraform: 'terraform', ts: 'typescript',
  tsx: 'react', typescript: 'typescript', typescriptreact: 'react', unity: 'unity',
  unreal: 'unreal', unrealengine: 'unreal', vite: 'vite', vue: 'vue', vuejs: 'vue',
  webpack: 'webpack', xml: 'xml', xsl: 'xml', yaml: 'yaml', yml: 'yaml', yarn: 'yarn',
  zig: 'zig'
}

const FILE_NAME_ALIASES: Record<string, string> = {
  '.babelrc': 'javaScript', '.dockerignore': 'docker', '.eslintrc': 'eslint',
  '.gitconfig': 'git', '.gitattributes': 'git', '.gitignore': 'git', '.npmrc': 'npm',
  '.nvmrc': 'nodeJs', '.prettierignore': 'prettier', '.prettierrc': 'prettier',
  '.yarnrc': 'yarn', 'angular.json': 'angular', 'astro.config.js': 'astro',
  'astro.config.mjs': 'astro', 'astro.config.ts': 'astro', 'cargo.lock': 'rust',
  'cargo.toml': 'rust', 'cmakelists.txt': 'cmake', 'composer.json': 'php',
  'composer.lock': 'php', 'dockerfile': 'docker', 'gemfile': 'ruby',
  'gemfile.lock': 'ruby', 'go.mod': 'go', 'go.sum': 'go', 'next.config.js': 'nextJs',
  'next.config.mjs': 'nextJs', 'next.config.ts': 'nextJs', 'package-lock.json': 'npm',
  'package.json': 'nodeJs', 'pnpm-lock.yaml': 'pnpm', 'pnpm-workspace.yaml': 'pnpm',
  'poetry.lock': 'poetry', 'pyproject.toml': 'python', 'tailwind.config.js': 'tailwind',
  'tailwind.config.ts': 'tailwind', 'tsconfig.json': 'typescript', 'uv.lock': 'pypi',
  'vite.config.js': 'vite', 'vite.config.mjs': 'vite', 'vite.config.ts': 'vite',
  'webpack.config.js': 'webpack', 'webpack.config.ts': 'webpack', 'yarn.lock': 'yarn'
}

const EXTENSION_ALIASES: Record<string, string> = {
  '7z': 'sevenZip', a: 'c', adb: 'c', adoc: 'markdown', astro: 'astro', c: 'c',
  cjs: 'javaScript', clj: 'clojure', cljs: 'clojure', cmake: 'cmake', cpp: 'cpp',
  cr: 'crystal', cs: 'dotnet', css: 'css', cxx: 'cpp', dart: 'dart', diff: 'git',
  dockerfile: 'docker', ex: 'elixir', exs: 'elixir', fs: 'fsharp', fsx: 'fsharp',
  go: 'go', gql: 'graphql', graphql: 'graphql', h: 'c', hpp: 'cpp', hs: 'haskell',
  htm: 'html', html: 'html', java: 'openJdk', jl: 'julia', js: 'javaScript',
  json: 'json', jsonc: 'json', jsonl: 'json', jsx: 'react', kt: 'kotlin', kts: 'kotlin',
  less: 'less', lua: 'lua', md: 'markdown', mdx: 'markdown', mjs: 'javaScript',
  mts: 'typescript', php: 'php', pl: 'perl', py: 'python',
  rb: 'ruby', rs: 'rust', rst: 'markdown', sass: 'sass', scala: 'scala', scss: 'sass',
  sh: 'gnubash', sqlite: 'sqlite', swift: 'swift', ts: 'typescript', tsx: 'react',
  xhtml: 'html', xml: 'xml', xsl: 'xml', yaml: 'yaml', yml: 'yaml', zig: 'zig'
}

export const LANGUAGE_COLORS: Record<string, string> = {
  c: '#a8b9cc', cpp: '#00599c', css: '#663399', docker: '#2496ed', go: '#00add8',
  html: '#e34f26', javaScript: '#f7df1e', json: '#cbcb41', php: '#777bb4',
  python: '#3776ab', ruby: '#cc342d', rust: '#dea584', typescript: '#3178c6',
  yaml: '#cb171e'
}

export function languageIconKeyForPath(filePath: string): string | undefined {
  const fileName = filePath.split(/[\\/]/).at(-1)?.toLocaleLowerCase() ?? ''
  const specialIcon = FILE_NAME_ALIASES[fileName]
  if (specialIcon) return specialIcon
  const extension = fileName.includes('.') ? fileName.split('.').at(-1) : ''
  return EXTENSION_ALIASES[extension ?? '']
}

export function languageIconKeyForId(languageId: string): string | undefined {
  const language = languageId.toLocaleLowerCase()
  return LANGUAGE_ICON_ALIASES[language]
}
