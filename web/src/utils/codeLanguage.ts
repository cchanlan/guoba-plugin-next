/**
 * 文件扩展名与 Monaco 语言标识的对应表。
 *
 * 文件管理和自定义页面共用这一份映射，避免「同一个 .mjs 在文件管理里是高亮、
 * 到别处又成纯文本」这种漂移。认不出的文件回退到 plaintext。
 */
const EXTENSION_LANGUAGE: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  json: 'json',
  jsonc: 'json',
  html: 'html',
  htm: 'html',
  vue: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'mdx',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  svg: 'xml',
  ini: 'ini',
  toml: 'ini',
  conf: 'ini',
  env: 'ini',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  bat: 'bat',
  cmd: 'bat',
  py: 'python',
  sql: 'sql',
  java: 'java',
  kt: 'kotlin',
  go: 'go',
  rs: 'rust',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  php: 'php',
  lua: 'lua',
  rb: 'ruby',
  proto: 'proto',
  graphql: 'graphql',
  gql: 'graphql',
}

const FILENAME_LANGUAGE: Record<string, string> = {
  dockerfile: 'dockerfile',
}

const LANGUAGE_LABELS: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  less: 'Less',
  markdown: 'Markdown',
  mdx: 'MDX',
  yaml: 'YAML',
  xml: 'XML',
  ini: 'INI / 配置',
  shell: 'Shell',
  powershell: 'PowerShell',
  bat: 'Batch',
  python: 'Python',
  sql: 'SQL',
  java: 'Java',
  kotlin: 'Kotlin',
  go: 'Go',
  rust: 'Rust',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  php: 'PHP',
  lua: 'Lua',
  ruby: 'Ruby',
  proto: 'Protocol Buffers',
  graphql: 'GraphQL',
  dockerfile: 'Dockerfile',
  plaintext: '纯文本',
}

const LANGUAGE_EXTENSIONS: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  json: 'json',
  html: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  markdown: 'md',
  mdx: 'mdx',
  yaml: 'yaml',
  xml: 'xml',
  ini: 'ini',
  shell: 'sh',
  powershell: 'ps1',
  bat: 'bat',
  python: 'py',
  sql: 'sql',
  java: 'java',
  kotlin: 'kt',
  go: 'go',
  rust: 'rs',
  c: 'c',
  cpp: 'cpp',
  csharp: 'cs',
  php: 'php',
  lua: 'lua',
  ruby: 'rb',
  proto: 'proto',
  graphql: 'graphql',
  dockerfile: 'dockerfile',
  plaintext: 'txt',
}

/** 根据文件名判断 Monaco 语言；未知文件返回 plaintext */
export function languageForFilename(filename: string, fallback = 'plaintext'): string {
  const name = String(filename || '').trim().toLowerCase()
  if (!name) return fallback
  if (FILENAME_LANGUAGE[name] || name.startsWith('dockerfile.')) {
    return FILENAME_LANGUAGE[name] || 'dockerfile'
  }
  if (name === '.env' || name.startsWith('.env.')) return 'ini'
  const dot = name.lastIndexOf('.')
  if (dot < 0) return fallback
  return EXTENSION_LANGUAGE[name.slice(dot + 1)] || fallback
}

/** 文件管理只给真正的代码/配置/标记文件启用重编辑器，普通 txt/log 仍走轻量预览 */
export function isCodeFilename(filename: string): boolean {
  return languageForFilename(filename) !== 'plaintext'
}

export function languageLabel(language: string): string {
  return LANGUAGE_LABELS[language] || language || '纯文本'
}

export function languageExtension(language: string): string {
  return LANGUAGE_EXTENSIONS[language] || 'txt'
}