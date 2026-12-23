<script setup lang="ts">
/**
 * 锅巴统一代码编辑器。
 *
 * 桌面端用 Monaco（VS Code 同款编辑器内核），移动端和加载失败时自动回退到
 * textarea / pre，保证手机上仍然能点、能改、能复制。Monaco 是按需动态加载的，
 * 只有真正打开代码编辑时才下载编辑器分片。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useAppStore } from '@/stores/app'
import { languageExtension, languageForFilename, languageLabel } from '@/utils/codeLanguage'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker'

type MonacoModule = typeof import('monaco-editor')
type MonacoEditor = import('monaco-editor').editor.IStandaloneCodeEditor
type MonacoModel = import('monaco-editor').editor.ITextModel

const props = withDefaults(
  defineProps<{
    modelValue?: string
    placeholder?: string
    /** 明确指定 Monaco 语言；不传时按 filename 推断 */
    language?: string
    /** 文件名，只用于识别语言和给编辑器模型补上正确扩展名，不会写到磁盘 */
    filename?: string
    /** 没有传 height 时，按行数估算一个合适的高度 */
    rows?: number
    /** 插入的空格数 */
    tabSize?: number
    readOnly?: boolean
    minimap?: boolean
    showStatus?: boolean
    /** 数字按 px 处理，字符串可直接写 CSS，例如 min(64vh, 680px) */
    height?: number | string
  }>(),
  {
    modelValue: '',
    placeholder: '',
    language: '',
    filename: '',
    rows: 16,
    tabSize: 2,
    readOnly: false,
    minimap: true,
    showStatus: true,
    height: undefined,
  },
)

const emit = defineEmits<{
  'update:modelValue': [string]
  save: []
}>()

const app = useAppStore()
const host = ref<HTMLDivElement | null>(null)
const editor = shallowRef<MonacoEditor | null>(null)
const model = shallowRef<MonacoModel | null>(null)
const ready = ref(false)
const loading = ref(false)
const loadFailed = ref(false)
const focused = ref(false)
const cursorLine = ref(1)
const cursorColumn = ref(1)
const errorCount = ref(0)
const warningCount = ref(0)

let monacoApi: MonacoModule | null = null
let destroyed = false
let applyingExternalValue = false
const listeners: Array<{ dispose(): void }> = []

/* ---------------- 模块级初始化 ---------------- */

let workerEnvironmentReady = false

function installWorkers() {
  if (workerEnvironmentReady) return
  globalThis.MonacoEnvironment = {
    getWorker(_workerId, label) {
      if (label === 'json') return new JsonWorker()
      if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker()
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker()
      if (label === 'typescript' || label === 'javascript') return new TsWorker()
      return new EditorWorker()
    },
  }
  workerEnvironmentReady = true
}

let languageServicesReady = false

/**
 * 锅巴里编辑的是 Node 插件代码。浏览器里的 TypeScript worker 没有项目
 * node_modules / @types/node，首版不能让它把 Node 模块和 process 全标红。
 * 这里补最小全局声明，并忽略无法解析的模块诊断；真正项目级补全留到后续。
 */
const NODE_GLOBAL_LIB = `
declare const process: {
  argv: string[]
  env: Record<string, string | undefined>
  cwd(): string
  platform: string
  exit(code?: number): never
  on(event: string, listener: (...args: any[]) => void): any
  [key: string]: any
}
declare const global: typeof globalThis & Record<string, any>
declare const Buffer: any
declare const __dirname: string
declare const __filename: string
declare function require(id: string): any
declare const module: { exports: any; require: (id: string) => any; [key: string]: any }
declare const exports: any
declare function setImmediate(callback: (...args: any[]) => void, ...args: any[]): any
declare function clearImmediate(handle: any): void
declare module 'node:*'
declare module 'fs'
declare module 'fs/promises'
declare module 'path'
declare module 'child_process'
declare module 'os'
declare module 'net'
declare module 'url'
declare module 'util'
declare module 'crypto'
declare module 'http'
declare module 'https'
declare module 'stream'
declare module 'events'
declare module 'zlib'
declare module 'timers/promises'
`

function setupLanguageServices(monaco: MonacoModule) {
  if (languageServicesReady) return
  const compilerOptions = {
    target: monaco.typescript.ScriptTarget.ESNext,
    module: monaco.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    allowJs: true,
    checkJs: true,
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    resolveJsonModule: true,
    jsx: monaco.typescript.JsxEmit.ReactJSX,
    skipLibCheck: true,
    strict: false,
    noEmit: true,
  }
  const diagnosticsOptions = {
    noSyntaxValidation: false,
    noSemanticValidation: false,
    noSuggestionDiagnostics: true,
    // 2307/2792 = 找不到模块，7016 = 找不到声明文件；首版没有项目索引，忽略避免满屏假红
    diagnosticCodesToIgnore: [2307, 2792, 7016],
  }

  for (const defaults of [monaco.typescript.javascriptDefaults, monaco.typescript.typescriptDefaults]) {
    defaults.setCompilerOptions(compilerOptions)
    defaults.setDiagnosticsOptions(diagnosticsOptions)
    defaults.setEagerModelSync(true)
    defaults.addExtraLib(NODE_GLOBAL_LIB, 'file:///guoba-node-globals.d.ts')
  }
  languageServicesReady = true
}

/* ---------------- 语言、主题与布局 ---------------- */

const resolvedLanguage = computed(() => {
  if (props.language) return props.language
  return languageForFilename(props.filename || '', 'plaintext')
})

const languageName = computed(() => languageLabel(resolvedLanguage.value))

const fallback = computed(() => app.isMobile || loadFailed.value)

const editorHeight = computed(() => {
  if (typeof props.height === 'number') return `${props.height}px`
  if (props.height) return props.height
  const base = Math.max(220, props.rows * 20 + 34)
  return `${base + (props.showStatus ? 28 : 0)}px`
})

const statusLead = computed(() => {
  if (loadFailed.value) return '编辑器加载失败，已回退文本框'
  if (app.isMobile) return `${languageName.value} · 移动端简洁模式`
  if (props.readOnly) return `${languageName.value} · 只读`
  return languageName.value
})

const saveHint = computed(() => {
  if (props.readOnly || app.isMobile || loadFailed.value) return ''
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  return mac ? '⌘S 保存' : 'Ctrl+S 保存'
})

function hexWithAlpha(hex: string, alpha: string) {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#d19f56'
  return `${value}${alpha}`
}

function defineThemes(monaco: MonacoModule) {
  const primary = app.effectivePrimary || '#d19f56'
  const selection = hexWithAlpha(primary, app.isDark ? '42' : '30')
  const softSelection = hexWithAlpha(primary, app.isDark ? '20' : '16')
  monaco.editor.defineTheme('guoba-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '7f8896', fontStyle: 'italic' },
      { token: 'keyword', foreground: primary.slice(1) },
      { token: 'string', foreground: 'a7c77a' },
      { token: 'number', foreground: 'e5c07b' },
      { token: 'regexp', foreground: 'f78c6c' },
      { token: 'type', foreground: '7dd3fc' },
      { token: 'type.identifier', foreground: '7dd3fc' },
      { token: 'function', foreground: '82aaff' },
      { token: 'variable', foreground: 'e4e7ed' },
      { token: 'constant', foreground: 'f6c177' },
      { token: 'tag', foreground: 'ff7b72' },
      { token: 'attribute.name', foreground: 'd2a8ff' },
      { token: 'delimiter', foreground: 'a6adc0' },
      { token: 'invalid', foreground: 'f14c4c' },
    ],
    colors: {
      'editor.background': '#12161f',
      'editor.foreground': '#e4e7ed',
      'editorLineNumber.foreground': '#5f6b7e',
      'editorLineNumber.activeForeground': '#c6cedb',
      'editorGutter.background': '#12161f',
      'editorCursor.foreground': primary,
      'editor.selectionBackground': selection,
      'editor.inactiveSelectionBackground': softSelection,
      'editor.lineHighlightBackground': '#ffffff0a',
      'editor.lineHighlightBorder': '#00000000',
      'editorIndentGuide.background1': '#ffffff12',
      'editorIndentGuide.activeBackground1': '#ffffff2e',
      'editorBracketMatch.background': softSelection,
      'editorBracketMatch.border': hexWithAlpha(primary, '99'),
      'editorWidget.background': '#1e2430',
      'editorWidget.border': '#2a3140',
      'editorSuggestWidget.background': '#1e2430',
      'editorSuggestWidget.border': '#2a3140',
      'editorSuggestWidget.selectedBackground': hexWithAlpha(primary, '30'),
      'editorHoverWidget.background': '#1e2430',
      'editorHoverWidget.border': '#2a3140',
      'editorError.foreground': '#f26d5b',
      'editorWarning.foreground': '#e0b05c',
      'editorInfo.foreground': '#5aa7e8',
      'scrollbarSlider.background': '#ffffff18',
      'scrollbarSlider.hoverBackground': '#ffffff2b',
      'scrollbarSlider.activeBackground': '#ffffff3d',
      'editorOverviewRuler.border': '#00000000',
    },
  })
  monaco.editor.defineTheme('guoba-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '8a8478', fontStyle: 'italic' },
      { token: 'keyword', foreground: primary.slice(1) },
      { token: 'string', foreground: '3d7352' },
      { token: 'number', foreground: '8a5d18' },
      { token: 'regexp', foreground: 'b4532a' },
      { token: 'type', foreground: '36677f' },
      { token: 'type.identifier', foreground: '36677f' },
      { token: 'function', foreground: '4b5fa8' },
      { token: 'variable', foreground: '35322c' },
      { token: 'constant', foreground: '8a5d18' },
      { token: 'tag', foreground: '9a3f36' },
      { token: 'attribute.name', foreground: '694a8a' },
      { token: 'delimiter', foreground: '6b665c' },
      { token: 'invalid', foreground: 'c0503c' },
    ],
    colors: {
      'editor.background': '#fbfaf6',
      'editor.foreground': '#35322c',
      'editorLineNumber.foreground': '#a9a398',
      'editorLineNumber.activeForeground': '#5b554b',
      'editorGutter.background': '#fbfaf6',
      'editorCursor.foreground': primary,
      'editor.selectionBackground': selection,
      'editor.inactiveSelectionBackground': softSelection,
      'editor.lineHighlightBackground': '#35322c0a',
      'editor.lineHighlightBorder': '#00000000',
      'editorIndentGuide.background1': '#35322c14',
      'editorIndentGuide.activeBackground1': '#35322c30',
      'editorBracketMatch.background': softSelection,
      'editorBracketMatch.border': hexWithAlpha(primary, '99'),
      'editorWidget.background': '#fdfcf9',
      'editorWidget.border': '#e3ded1',
      'editorSuggestWidget.background': '#fdfcf9',
      'editorSuggestWidget.border': '#e3ded1',
      'editorSuggestWidget.selectedBackground': hexWithAlpha(primary, '24'),
      'editorHoverWidget.background': '#fdfcf9',
      'editorHoverWidget.border': '#e3ded1',
      'editorError.foreground': '#c0503c',
      'editorWarning.foreground': '#b57924',
      'editorInfo.foreground': '#2c70a8',
      'scrollbarSlider.background': '#35322c18',
      'scrollbarSlider.hoverBackground': '#35322c28',
      'scrollbarSlider.activeBackground': '#35322c3a',
      'editorOverviewRuler.border': '#00000000',
    },
  })
}

function applyTheme() {
  if (!monacoApi) return
  defineThemes(monacoApi)
  monacoApi.editor.setTheme(app.isDark ? 'guoba-dark' : 'guoba-light')
  editor.value?.updateOptions({
    fontSize: Math.min(18, Math.max(12, app.live.fontSize || 14)),
  })
}

/* ---------------- 创建与销毁 ---------------- */

function modelFileName() {
  const base = (props.filename || `editor.${languageExtension(resolvedLanguage.value)}`)
    .replace(/[\\/:*?"<>|]/g, '_')
  return `${++modelSeq}-${base}`
}

let modelSeq = 0

function updateMarkers() {
  if (!monacoApi || !model.value) return
  const markers = monacoApi.editor.getModelMarkers({ resource: model.value.uri })
  let errors = 0
  let warnings = 0
  for (const marker of markers) {
    if (marker.severity === monacoApi.MarkerSeverity.Error) errors++
    else if (marker.severity === monacoApi.MarkerSeverity.Warning) warnings++
  }
  errorCount.value = errors
  warningCount.value = warnings
}

async function createEditor() {
  if (destroyed || editor.value || loading.value || !host.value || app.isMobile) return
  loading.value = true
  loadFailed.value = false
  try {
    installWorkers()
    const monaco = await import('monaco-editor')
    if (destroyed || !host.value || app.isMobile) return
    monacoApi = monaco
    setupLanguageServices(monaco)
    defineThemes(monaco)

    const uri = monaco.Uri.parse(`inmemory://guoba/${modelFileName()}`)
    const textModel = monaco.editor.createModel(props.modelValue || '', resolvedLanguage.value, uri)
    const instance = monaco.editor.create(host.value, {
      model: textModel,
      theme: app.isDark ? 'guoba-dark' : 'guoba-light',
      automaticLayout: true,
      readOnly: props.readOnly,
      domReadOnly: props.readOnly,
      placeholder: props.placeholder || undefined,
      ariaLabel: `代码编辑器：${props.filename || languageName.value}`,
      fontSize: Math.min(18, Math.max(12, app.live.fontSize || 14)),
      fontFamily: "'Cascadia Code', 'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
      fontLigatures: false,
      lineHeight: 21,
      tabSize: props.tabSize,
      minimap: { enabled: props.minimap, renderCharacters: false, scale: 1, maxColumn: 80 },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      renderWhitespace: 'selection',
      renderLineHighlight: 'all',
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: true, indentation: true, highlightActiveIndentation: true },
      folding: true,
      links: true,
      colorDecorators: true,
      mouseWheelZoom: true,
      contextmenu: true,
      fixedOverflowWidgets: true,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      suggest: { showWords: true },
      quickSuggestions: { other: true, comments: false, strings: false },
      wordBasedSuggestions: 'currentDocument',
      tabCompletion: 'on',
      acceptSuggestionOnEnter: 'on',
      padding: { top: 10, bottom: 10 },
      overviewRulerBorder: false,
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 12,
      glyphMargin: false,
    })

    model.value = textModel
    editor.value = instance
    ready.value = true
    cursorLine.value = 1
    cursorColumn.value = 1
    updateMarkers()

    listeners.push(
      textModel.onDidChangeContent(() => {
        if (applyingExternalValue) return
        const next = textModel.getValue()
        if (next !== props.modelValue) emit('update:modelValue', next)
      }),
      instance.onDidChangeCursorPosition((event) => {
        cursorLine.value = event.position.lineNumber
        cursorColumn.value = event.position.column
      }),
      instance.onDidFocusEditorText(() => {
        focused.value = true
      }),
      instance.onDidBlurEditorText(() => {
        focused.value = false
      }),
      monaco.editor.onDidChangeMarkers((uris) => {
        if (model.value && uris.some((uri) => uri.toString() === model.value?.uri.toString())) updateMarkers()
      }),
    )
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (!props.readOnly) emit('save')
    })

    await nextTick()
    instance.layout()
  } catch (error) {
    console.error('[GCodeEditor] Monaco 加载失败，已回退文本框', error)
    loadFailed.value = true
    ready.value = false
  } finally {
    loading.value = false
  }
}

function disposeEditor() {
  for (const listener of listeners.splice(0)) listener.dispose()
  editor.value?.dispose()
  model.value?.dispose()
  editor.value = null
  model.value = null
  ready.value = false
  errorCount.value = 0
  warningCount.value = 0
}

/* ---------------- 属性同步 ---------------- */

watch(
  () => props.modelValue,
  (value) => {
    const target = value || ''
    if (!model.value || model.value.getValue() === target) return
    applyingExternalValue = true
    model.value.setValue(target)
    applyingExternalValue = false
  },
)

watch(resolvedLanguage, (language) => {
  if (monacoApi && model.value) monacoApi.editor.setModelLanguage(model.value, language)
})

watch(
  () => props.readOnly,
  (readOnly) => {
    editor.value?.updateOptions({ readOnly, domReadOnly: readOnly })
  },
)

watch(
  () => props.minimap,
  (enabled) => {
    editor.value?.updateOptions({ minimap: { enabled } })
  },
)

watch(
  () => props.tabSize,
  (tabSize) => {
    model.value?.updateOptions({ tabSize })
  },
)

watch(
  () => [app.isDark, app.effectivePrimary, app.live.fontSize],
  () => applyTheme(),
)

watch(
  () => app.isMobile,
  async (mobile) => {
    await nextTick()
    if (mobile) return
    if (!editor.value && !loading.value && !loadFailed.value) await createEditor()
    else editor.value?.layout()
  },
)

onMounted(() => {
  if (!app.isMobile) void createEditor()
})

onBeforeUnmount(() => {
  destroyed = true
  disposeEditor()
})

/* ---------------- 移动端 / 降级文本框 ---------------- */

function onFallbackInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
}

function onFallbackTab(event: KeyboardEvent) {
  event.preventDefault()
  const target = event.target as HTMLTextAreaElement
  const pad = ' '.repeat(props.tabSize)
  const start = target.selectionStart
  const end = target.selectionEnd
  const next = target.value.slice(0, start) + pad + target.value.slice(end)
  emit('update:modelValue', next)
  requestAnimationFrame(() => {
    target.selectionStart = target.selectionEnd = start + pad.length
  })
}
</script>

<template>
  <div
    class="g-code-editor"
    :class="{ 'is-focused': focused, 'is-readonly': props.readOnly }"
    :style="{ height: editorHeight }"
  >
    <div v-if="fallback" class="g-code-fallback">
      <pre v-if="props.readOnly" class="g-code-pre">{{ props.modelValue }}</pre>
      <textarea
        v-else
        class="g-code-textarea"
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        :value="props.modelValue"
        :placeholder="props.placeholder"
        @input="onFallbackInput"
        @keydown.tab="onFallbackTab"
      />
    </div>

    <div v-show="!fallback" class="g-code-stage">
      <div ref="host" class="g-code-host" />
      <div v-if="loading && !ready" class="g-code-loading">正在加载代码编辑器…</div>
    </div>

    <div v-if="props.showStatus" class="g-code-status">
      <span class="g-code-status-main">{{ statusLead }}</span>
      <span class="g-code-status-right">
        <span v-if="saveHint" class="g-code-save-hint">{{ saveHint }}</span>
        <span v-if="!fallback && !props.readOnly">行 {{ cursorLine }}，列 {{ cursorColumn }}</span>
        <span>空格: {{ props.tabSize }}</span>
        <span>UTF-8</span>
        <span v-if="errorCount" class="g-code-error">错误 {{ errorCount }}</span>
        <span v-if="warningCount" class="g-code-warning">警告 {{ warningCount }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.g-code-editor {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 220px;
  overflow: hidden;
  border: 1px solid var(--g-border);
  border-radius: 8px;
  background: var(--g-bg-header);
  transition: border-color 0.18s, box-shadow 0.18s;
}

.g-code-editor.is-focused {
  border-color: var(--g-brand);
  box-shadow: 0 0 0 2px var(--g-brand-soft);
}

.g-code-stage,
.g-code-fallback {
  position: relative;
  flex: 1;
  min-height: 0;
}

.g-code-host {
  position: absolute;
  inset: 0;
}

.g-code-loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--g-text-dim);
  font-size: 13px;
  background: var(--g-bg-header);
}

.g-code-fallback {
  display: flex;
  min-height: 0;
  background: var(--g-bg-header);
}

.g-code-textarea,
.g-code-pre {
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 10px 12px;
  overflow: auto;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--g-text);
  font-family: 'Cascadia Code', 'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
  font-size: 13px;
  line-height: 1.62;
  tab-size: 2;
}

.g-code-textarea {
  resize: none;
}

.g-code-pre {
  white-space: pre;
  word-break: normal;
}

.g-code-textarea::placeholder {
  color: var(--g-text-dim);
}

.g-code-status {
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  height: 28px;
  padding: 0 10px;
  overflow: hidden;
  border-top: 1px solid var(--g-border);
  background: var(--g-bg-card);
  color: var(--g-text-dim);
  font-size: 11px;
  line-height: 28px;
  white-space: nowrap;
}

.g-code-status-main {
  overflow: hidden;
  color: var(--g-text-sub);
  text-overflow: ellipsis;
}

.g-code-status-right {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}

.g-code-save-hint {
  color: var(--g-text-dim);
}

.g-code-error {
  color: var(--g-danger);
}

.g-code-warning {
  color: #d99b3d;
}

html[data-theme='light'] .g-code-warning {
  color: #a66f1d;
}

.g-code-editor :deep(.monaco-editor),
.g-code-editor :deep(.monaco-editor .overflow-guard) {
  border-radius: 0;
}

@media (max-width: 640px) {
  .g-code-status-right {
    gap: 8px;
  }

  .g-code-save-hint,
  .g-code-status-right > span:nth-last-child(1) {
    display: none;
  }
}
</style>