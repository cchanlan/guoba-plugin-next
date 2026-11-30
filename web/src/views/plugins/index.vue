<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAppStore } from '@/stores/app'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Col,
  Empty,
  Input,
  Modal,
  Row,
  Segmented,
  Skeleton,
  Tag,
  Tooltip,
  message,
} from 'ant-design-vue'
import GIcon from '@/components/GIcon.vue'
import PluginIcon from './components/PluginIcon.vue'
import InstallPanel from './components/InstallPanel.vue'
import UpdatePanel from './components/UpdatePanel.vue'
import GitLogModal from './components/GitLogModal.vue'
import RemotesModal from './components/RemotesModal.vue'
import {
  apiGetPlugins,
  apiPluginGitList,
  apiUninstallPlugin,
  type PluginGitInfo,
} from '@/api'
import { sinceText } from './gitText'
import type { PluginItem } from '@/types'

const router = useRouter()
const appStore = useAppStore()

const loading = ref(true)
const refreshing = ref(false)
/** 插件市场列表正在拉取（索引仓库 reset + pull，慢） */
const marketLoading = ref(false)
/** 市场列表拉过一次就复用，切回「已安装」再进来不用重新等 */
const marketLoaded = ref(false)
const localPlugins = ref<PluginItem[]>([])
const marketPlugins = ref<PluginItem[]>([])
const keyword = ref('')
const filter = ref<'installed' | 'uninstalled' | 'updatable'>('installed')

const installOpen = ref(false)

const filterOptions = [
  { label: '已安装', value: 'installed' },
  { label: '未安装', value: 'uninstalled' },
  { label: '可更新', value: 'updatable' },
]

const counts = computed(() => ({
  installed: localPlugins.value.length,
  configurable: localPlugins.value.filter((p) => p.hasConfig).length,
  uninstalled: marketPlugins.value.filter((p) => !p.installed).length,
}))

/* ---------------- 更新 ---------------- */

const updatePanel = ref<InstanceType<typeof UpdatePanel> | null>(null)
const gitLog = ref<InstanceType<typeof GitLogModal> | null>(null)
const remotes = ref<InstanceType<typeof RemotesModal> | null>(null)
/**
 * 插件目录的 git 状态，key 是小写目录名。
 * 卡片那边的 `name` 未必是目录名（插件可以在 guoba.support.js 里把自己叫「R插件」），
 * 所以要用后端单独给的 `dir` 去对，不然这些插件卡片上就没有分支、更新和日志入口。
 */
const gitMap = ref<Record<string, PluginGitInfo>>({})

/** 有更新的插件（按上次检查的结果算） */
const updatable = computed(() => Object.values(gitMap.value).filter((it) => it.behind > 0))

/**
 * 列表空的时候说点有用的。「可更新」筛不出东西通常不是真没更新，
 * 而是还没检查过（落后数是上次 fetch 的结果）。
 */
const emptyText = computed(() => {
  if (filter.value === 'uninstalled' && marketLoading.value) return '正在联网获取插件列表…'
  if (filter.value !== 'updatable') return '没有匹配的插件'
  const checked = Object.values(gitMap.value).some((it) => it.lastFetchAt > 0)
  return checked ? '没有待更新的插件' : '还没检查过，点右上角「检查更新」'
})

function gitOf(p: PluginItem): PluginGitInfo | undefined {
  // 未安装的条目不许蹭同名目录的状态：插件市场里同名 fork 是有的（xianxin-plugin 就占了两条），
  // 不挡住的话「未安装」的卡片上会冒出「本地有改动」和日志入口
  if (!p.installed) return undefined
  return gitMap.value[String(p.dir || p.name).toLowerCase()]
}

async function loadGit() {
  try {
    const items = await apiPluginGitList()
    gitMap.value = Object.fromEntries(items.map((it) => [it.name.toLowerCase(), it]))
  } catch {
    // 读不到就当没有，卡片上不显示 git 信息
    gitMap.value = {}
  }
}

/** 打开更新日志：既是「更新了什么」的入口，也是选版本回滚的入口 */
function openGitLog(p: PluginItem) {
  const info = gitOf(p)
  if (info) gitLog.value?.openLog(info.name)
}

/** 打开远端仓库：看 / 改 .git/config 里的 remote url */
function openRemotes(p: PluginItem) {
  const info = gitOf(p)
  if (info) remotes.value?.openRemotes(info.name)
}

const list = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  // 已安装 / 可更新只看本地，未安装才用联网拉回来的全量列表
  const source = filter.value === 'uninstalled' ? marketPlugins.value : localPlugins.value
  return source.filter((p) => {
    // 未安装视图只看还能装的；已装的在「已安装」里看
    if (filter.value === 'uninstalled' && p.installed) return false
    // 「可更新」按上次检查的结果筛，没检查过就是空的（空状态里会提示去检查）
    if (filter.value === 'updatable' && !gitOf(p)?.behind) return false
    if (!kw) return true
    return [p.name, p.title, p.description, authorText(p)]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(kw))
  })
})

function authorText(p: PluginItem) {
  return Array.isArray(p.author) ? p.author.join('、') : (p.author ?? '')
}

/* ---------------- 手机上分批显示 ---------------- */

/**
 * 手机上先渲染一屏，滚到底再点「加载更多」追加。
 *
 * 三四十个插件一次性建卡片，主线程要卡一两秒，滚动手感也会跟着垮。
 * 这里把页面上的卡片数量控住，切换筛选也只看首屏，代价是多个按钮。
 * 桌面不限量，一次渲染完。
 */
const PAGE_SIZE = 8
const visibleLimit = ref(appStore.isMobile ? PAGE_SIZE : Number.POSITIVE_INFINITY)

const shownList = computed(() => list.value.slice(0, visibleLimit.value))
const hasMore = computed(() => shownList.value.length < list.value.length)

watch(
  () => list.value,
  () => {
    visibleLimit.value = appStore.isMobile ? PAGE_SIZE : Number.POSITIVE_INFINITY
  },
)

function loadMore() {
  visibleLimit.value += PAGE_SIZE
}

async function loadLocal(force = false) {
  try {
    const res = await apiGetPlugins(force, false)
    localPlugins.value = Array.isArray(res) ? res : []
  } catch {
    localPlugins.value = []
  }
}

async function loadMarket(force = false) {
  marketLoading.value = true
  try {
    const res = await apiGetPlugins(force, true)
    marketPlugins.value = Array.isArray(res) ? res : []
    marketLoaded.value = true
  } catch {
    marketPlugins.value = []
    marketLoaded.value = false
  } finally {
    marketLoading.value = false
  }
}

/** 首次进页面只读本地，不碰远程索引；点「未安装」才联网 */
async function load(force = false) {
  if (force) refreshing.value = true
  else loading.value = true
  try {
    await loadLocal(force)
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

/** 工具栏刷新：本地强制重扫（刷新没缓存到的插件），市场拉过就一起刷 */
async function refresh() {
  refreshing.value = true
  try {
    await loadLocal(true)
    if (marketLoaded.value || filter.value === 'uninstalled') {
      await loadMarket(true)
    }
  } finally {
    refreshing.value = false
  }
}

/** 装 / 卸之后市场里那条的安装状态也变了，缓存作废 */
async function reloadAfterChange() {
  marketLoaded.value = false
  marketPlugins.value = []
  await loadLocal(true)
  if (filter.value === 'uninstalled') {
    await loadMarket(true)
  }
}

watch(filter, (val) => {
  if (val === 'uninstalled' && !marketLoaded.value) {
    loadMarket()
  }
})

function openDetail(p: PluginItem) {
  if (!p.hasConfig) return
  router.push(`/plugin/@/${encodeURIComponent(p.name)}`)
}

const selectedInstall = ref<string[]>([])
try { selectedInstall.value=JSON.parse(localStorage.getItem('guoba:install-selection')||'[]').filter((v:unknown)=>typeof v==='string') } catch {}
watch(selectedInstall,v=>localStorage.setItem('guoba:install-selection',JSON.stringify(v)),{deep:true})
const installLinks = ref<string[]>([])
function toggleInstall(p:PluginItem,checked:boolean){if(!p.link)return;selectedInstall.value=checked?[...new Set([...selectedInstall.value,p.link])]:selectedInstall.value.filter(v=>v!==p.link)}
function openInstallSelection(){installLinks.value=[...selectedInstall.value];installOpen.value=true}
function openManualInstall(){installLinks.value=[];installOpen.value=true}
async function installed(){await reloadAfterChange();const installedLinks=new Set(localPlugins.value.map(p=>p.link));selectedInstall.value=selectedInstall.value.filter(l=>!installedLinks.has(l))}

function confirmUninstall(p: PluginItem) {
  Modal.confirm({
    title: `卸载 ${p.title || p.name}？`,
    content: '插件目录会被删除，未提交的本地修改会一并丢失。',
    okText: '卸载',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      // 删的是目录，得传目录名：name 可能是插件自己起的展示名，那样后端只会说「插件不存在」
      await apiUninstallPlugin({ name: p.dir || p.name, autoRestart: true })
      await reloadAfterChange()
    },
  })
}

function openLink(link?: string) {
  if (link) window.open(link, '_blank', 'noopener')
}

function installFromCard(p: PluginItem) {
  if(!p.link){message.warning('该插件没有提供仓库地址');return}
  installLinks.value=[p.link];installOpen.value=true
}

onMounted(() => {
  load()
  loadGit()
})
</script>

<template>
  <div class="g-page">
    <div class="g-page-head">
      <h2 class="g-page-title">插件管理</h2>
      <p class="g-page-desc">
        <template v-if="filter === 'uninstalled' && !marketLoaded">正在联网获取插件列表…</template>
        <template v-else-if="filter === 'uninstalled'">未安装 {{ counts.uninstalled }} 个，已安装 {{ counts.installed }} 个<template v-if="updatable.length">，{{ updatable.length }} 个有更新</template>。</template>
        <template v-else>已安装 {{ counts.installed }} 个，其中 {{ counts.configurable }} 个支持锅巴配置<template v-if="updatable.length">，{{ updatable.length }} 个有更新</template>。</template>
      </p>
    </div>

    <div class="g-toolbar">
      <Input
        v-model:value="keyword"
        placeholder="搜索插件名称、作者或简介"
        allowClear
        class="g-toolbar-search"
      >
        <template #prefix>
          <GIcon icon="ant-design:search-outlined" :size="14" />
        </template>
      </Input>

      <!-- PC：保持原布局（筛选段 + 四个按钮聚在右边一行） -->
      <template v-if="!appStore.isMobile">
        <Segmented v-model:value="filter" :options="filterOptions" />
        <div class="g-toolbar-actions">
          <Tooltip title="重新扫描已安装插件；未安装列表拉过就一起刷新">
            <Button :loading="refreshing" @click="refresh">
              <GIcon icon="ant-design:reload-outlined" :size="13" />
            </Button>
          </Tooltip>
          <Tooltip title="逐个 git fetch，看每个插件落后几个提交">
            <Button @click="updatePanel?.startCheck()">
              <GIcon icon="ant-design:sync-outlined" :size="13" />
              <span class="g-btn-text">检查更新</span>
            </Button>
          </Tooltip>
          <Button v-if="updatable.length" type="primary" @click="updatePanel?.openUpdate()">
            <GIcon icon="ant-design:cloud-sync-outlined" :size="14" />
            <span class="g-btn-text">更新 {{ updatable.length }} 个插件</span>
          </Button>
          <Button type="primary" @click="openManualInstall">
            <GIcon icon="ant-design:cloud-download-outlined" :size="14" />
            <span class="g-btn-text">安装插件</span>
          </Button>
        </div>
      </template>

      <!-- 手机：筛选段 + 刷新图标一行；检查更新 / 更新N个 / 安装插件 平分下面一行 -->
      <template v-else>
        <div class="g-toolbar-filter">
          <Segmented v-model:value="filter" :options="filterOptions" />
          <Tooltip title="重新扫描已安装插件；未安装列表拉过就一起刷新">
            <Button :loading="refreshing" class="g-toolbar-refresh" @click="refresh">
              <GIcon icon="ant-design:reload-outlined" :size="13" />
            </Button>
          </Tooltip>
        </div>
        <div class="g-toolbar-actions">
          <Tooltip title="逐个 git fetch，看每个插件落后几个提交">
            <Button @click="updatePanel?.startCheck()">
              <GIcon icon="ant-design:sync-outlined" :size="13" />
              <span class="g-btn-text">检查更新</span>
            </Button>
          </Tooltip>
          <Button v-if="updatable.length" type="primary" @click="updatePanel?.openUpdate()">
            <GIcon icon="ant-design:cloud-sync-outlined" :size="14" />
            <span class="g-btn-text">更新 {{ updatable.length }} 个</span>
          </Button>
          <Button type="primary" @click="openManualInstall">
            <GIcon icon="ant-design:cloud-download-outlined" :size="14" />
            <span class="g-btn-text">安装插件</span>
          </Button>
        </div>
      </template>
    </div>

    <div v-if="filter==='uninstalled'" class="g-plugin-batch">
      <Checkbox :checked="!!list.length && list.every(p=>!p.link || selectedInstall.includes(p.link))" @change="(e:any)=>{for(const p of list)toggleInstall(p,e.target.checked)}">选择当前筛选结果</Checkbox>
      <Button type="primary" :disabled="!selectedInstall.length" @click="openInstallSelection">批量安装（{{selectedInstall.length}}）</Button>
      <Button v-if="selectedInstall.length" type="text" @click="selectedInstall=[]">清空选择</Button>
    </div>

    <Row v-if="loading || marketLoading" :gutter="[16, 16]">
      <Col v-for="i in 8" :key="i" :xs="24" :sm="12" :lg="8" :xxl="6">
        <Card :bordered="false"><Skeleton active :paragraph="{ rows: 2 }" /></Card>
      </Col>
    </Row>

    <Empty v-else-if="!list.length" :description="emptyText" />

    <Row v-else :gutter="[16, 16]">
      <Col
        v-for="p in shownList"
        :key="p.installed ? 'local:' + (p.dir || p.name) : 'remote:' + (p.link || p.name)"
        :xs="24"
        :sm="12"
        :lg="8"
        :xxl="6"
      >
        <Card :bordered="false" class="g-plugin-card">
          <div class="g-plugin-top">
            <Checkbox v-if="!p.installed" class="g-plugin-select" :checked="!!p.link && selectedInstall.includes(p.link)" :disabled="!p.link" :aria-label="`选择 ${p.title||p.name}`" @change="(e:any)=>toggleInstall(p,e.target.checked)" />
            <PluginIcon :plugin="p" :size="38" />
            <div class="g-plugin-meta">
              <div class="g-plugin-name">
                <span class="g-plugin-title">{{ p.title || p.name }}</span>
                <Badge v-if="p.installed" status="success" />
              </div>
              <div class="g-plugin-author">{{ authorText(p) || '未知作者' }}</div>
            </div>
          </div>

          <p class="g-plugin-desc">{{ p.description || '暂无简介' }}</p>

          <div class="g-plugin-tags">
            <Tag v-if="p.installed" color="green">已安装</Tag>
            <Tag v-else>未安装</Tag>
            <Tag v-if="p.hasConfig" color="gold">可配置</Tag>
            <Tag v-if="p.isDeleted" color="red">已废弃</Tag>
            <Tag v-if="gitOf(p)?.behind" color="orange">可更新 {{ gitOf(p)!.behind }}</Tag>
            <Tooltip v-if="gitOf(p)?.dirty" :title="gitOf(p)!.changed.map((c) => c.file).join('、')">
              <Tag color="red">本地有改动</Tag>
            </Tooltip>
          </div>

          <!-- git 信息：分支 / 当前提交 / 上次检查时间，非 git 仓库说明原因 -->
          <!-- 手机上不铺 git / 提交信息：又小又挤，还让每张卡的 DOM 多出一截；详情页里能看 -->
          <div v-if="p.installed && gitOf(p) && !appStore.isMobile" class="g-plugin-git">
            <template v-if="gitOf(p)!.updatable">
              <GIcon icon="ant-design:branches-outlined" :size="12" />
              <span>{{ gitOf(p)!.branch }}</span>
              <code>{{ gitOf(p)!.shortCommit }}</code>
              <span class="g-plugin-git-dim">{{ sinceText(gitOf(p)!.lastFetchAt) }}</span>
            </template>
            <Tooltip v-else :title="gitOf(p)!.reason">
              <span class="g-plugin-git-dim">
                <GIcon icon="ant-design:info-circle-outlined" :size="12" />
                不能自动更新
              </span>
            </Tooltip>
          </div>

          <!-- 当前装的是哪一版：提交标题一行截断，下面跟作者和时间 -->
          <div v-if="p.installed && gitOf(p)?.lastCommit && !appStore.isMobile" class="g-plugin-commit">
            <div class="g-plugin-commit-subject" :title="gitOf(p)!.lastCommit!.subject">
              {{ gitOf(p)!.lastCommit!.subject }}
            </div>
            <div class="g-plugin-commit-meta">
              {{ gitOf(p)!.lastCommit!.author }} · {{ gitOf(p)!.lastCommit!.date }}
            </div>
          </div>

          <div class="g-plugin-actions">
            <!-- 按钮最多能凑到 7 个（配置 / 检查更新 / 更新 / 日志 / 远端 / 卸载 / 仓库），手机上要能换行。
                 用普通 flex 而非 ant Space：Space 开 wrap 会塞内联 margin-bottom:-6px 做行距，
                 换行后两排按钮会叠在一起 -->
            <div class="g-plugin-btns">
              <Button
                v-if="p.hasConfig"
                type="primary"
                size="small"
                @click="openDetail(p)"
              >
                配置
              </Button>
              <Button
                v-if="!p.installed"
                size="small"
                :disabled="!p.link"
                @click="installFromCard(p)"
              >
                安装
              </Button>
              <Button
                v-if="p.installed && gitOf(p)?.isRepo"
                size="small"
                @click="updatePanel?.startCheck([gitOf(p)!.name])"
              >
                检查更新
              </Button>
              <Button
                v-if="gitOf(p)?.behind"
                size="small"
                type="primary"
                ghost
                @click="updatePanel?.openUpdate([gitOf(p)!.name])"
              >
                更新
              </Button>
              <Button
                v-if="p.installed && gitOf(p)?.isRepo"
                size="small"
                @click="openGitLog(p)"
              >
                日志
              </Button>
              <Button
                v-if="p.installed && gitOf(p)?.isRepo"
                size="small"
                @click="openRemotes(p)"
              >
                远端
              </Button>
              <Button
                v-if="p.installed && (p.dir || p.name) !== 'miao-plugin'"
                size="small"
                danger
                @click="confirmUninstall(p)"
              >
                卸载
              </Button>
              <Button v-if="p.link" size="small" type="text" @click="openLink(p.link)">
                <GIcon icon="ant-design:github-outlined" :size="14" />
              </Button>
            </div>
          </div>
        </Card>
      </Col>
    </Row>

    <!-- 手机上一屏一屏放，剩下的点这里追加，避免一次性建几十张卡片卡住 -->
    <div v-if="hasMore && !loading" class="g-plugin-more">
      <Button block @click="loadMore">
        加载更多（还有 {{ list.length - shownList.length }} 个）
      </Button>
    </div>

    <InstallPanel v-model:open="installOpen" :links="installLinks" @installed="installed" />

    <!-- 检查更新 / 更新的弹窗，进度和结果都在里面 -->
    <UpdatePanel ref="updatePanel" :items="Object.values(gitMap)" @refresh="loadGit" />

    <!-- 更新日志 + 选版本回滚。要检查更新就把这个关掉，交给上面的更新面板 -->
    <GitLogModal
      ref="gitLog"
      @refresh="loadGit"
      @check="(name) => updatePanel?.startCheck([name])"
    />

    <!-- 远端仓库地址：看 / 改 .git/config 里的 remote url -->
    <RemotesModal ref="remotes" @refresh="loadGit" />
  </div>
</template>

<style scoped>
.g-plugin-batch{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:12px 0;}
/* git 信息条：分支 + 短 hash + 上次检查时间，字号压小，不跟标签抢注意力 */
.g-plugin-git {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--g-text-sub);
}

.g-plugin-git code {
  padding: 0 4px;
  border-radius: 3px;
  background: var(--g-bg-soft);
}

.g-plugin-git-dim {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--g-text-dim);
}

/* 当前版本那条提交：标题裁成一行，保证卡片高度还是齐的 */
.g-plugin-commit {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--g-bg-soft);
}

.g-plugin-commit-subject {
  font-size: 12px;
  line-height: 1.5;
  color: var(--g-text-sub);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.g-plugin-commit-meta {
  margin-top: 2px;
  font-size: 11px;
  color: var(--g-text-dim);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.g-page-head {
  margin-bottom: 14px;
}

.g-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}

.g-toolbar-search {
  width: 260px;
}

.g-toolbar-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.g-toolbar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}

/* 手机：搜索框整行；筛选段 + 安装插件一行（安装按钮靠右填空位）；
   刷新/检查更新/更新N个 三个并到下面一行 */
@media (max-width: 768px) {
  .g-toolbar-search {
    width: 100%;
  }
  .g-toolbar-filter {
    width: 100%;
    flex-wrap: nowrap;
  }
  /* Segmented 5 个选项占满宽度，让它可压缩+横滑，右边贴刷新图标 */
  .g-toolbar-filter :deep(.ant-segmented) {
    flex: 1;
    min-width: 0;
    overflow-x: auto;
  }
  .g-toolbar-refresh {
    flex-shrink: 0;
  }
  .g-toolbar-actions {
    width: 100%;
    margin-left: 0;
    flex-wrap: nowrap;
  }
  /* 三个按钮平分整行、并成一行；不裁字（文案已在手机上缩短） */
  .g-toolbar-actions > * {
    flex: 1;
  }
}

.g-btn-text {
  margin-left: 5px;
}

/* 「加载更多」跟上面的卡片栅格拉开一点，别贴在最后一张卡上 */
.g-plugin-more {
  margin-top: 16px;
}

.g-plugin-card {
  height: 100%;
  display: flex;
  flex-direction: column;
  /**
   * 插件多的时候（三四十个）切一次筛选要把全部卡片重新排一遍，手机上要卡一两秒。
   * content-visibility 让屏幕外的卡片跳过布局和绘制，只算看得见的那几张；
   * contain-intrinsic-size 给个占位高度，切换时滚动条不会乱跳。
   */
  content-visibility: auto;
  contain-intrinsic-size: auto 260px;
}

.g-plugin-card :deep(.ant-card-body) {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.g-plugin-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.g-plugin-select {
  flex-shrink: 0;
}

.g-plugin-meta {
  min-width: 0;
}

.g-plugin-name {
  display: flex;
  align-items: center;
  gap: 6px;
}

.g-plugin-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--g-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.g-plugin-author {
  font-size: 12px;
  color: var(--g-text-dim);
}

.g-plugin-desc {
  margin: 12px 0 10px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--g-text-sub);
  /* 简介长短不一，统一裁到两行以保持卡片高度一致 */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.g-plugin-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 12px;
}

.g-plugin-actions {
  /* margin-top:auto 只在卡片有余白时才撑出间距；卡片被内容填满时按钮会贴上面的文案，
     补一条 padding-top 保证跟提交/标签行之间始终有呼吸 */
  margin-top: auto;
  padding-top: 12px;
}

/* 按钮排：普通 flex + gap，换行也不会像 ant Space 那样负边距叠行 */
.g-plugin-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.g-install-alert {
  margin-bottom: 12px;
}

.g-install-opts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
}
</style>
