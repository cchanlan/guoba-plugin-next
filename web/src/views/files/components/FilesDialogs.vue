<script setup lang="ts">
/**
 * 文件管理 · 弹窗。
 *
 * 预览 / 编辑、新建、重命名这三件在 PC 和手机上是同一套交互（都是 antd 的 Modal），
 * 所以不按端拆，放在这里给两个视图共用。
 */
import { computed } from 'vue'
import GIcon from '@/components/GIcon.vue'
import GCodeEditor from '@/components/GCodeEditor.vue'
import { isCodeFilename } from '@/utils/codeLanguage'
import type { FileManager } from '../useFileManager'

const props = defineProps<{ vm: FileManager }>()

/** 代码/配置/标记文件用 Monaco，普通 txt 与日志继续轻量文本预览 */
const isCodeFile = computed(() => props.vm.viewMode === 'text' && isCodeFilename(props.vm.viewName))

const viewWidth = computed(() => {
  if (props.vm.viewMode === 'image') return 'min(90vw, 960px)'
  return isCodeFile.value ? 'min(94vw, 1160px)' : '760px'
})
</script>

<template>
  <!-- 预览 / 编辑：图片直接看大图，代码用 Monaco，普通文本按内容宽度展示 -->
  <a-modal
    :open="vm.viewOpen"
    :title="vm.viewName"
    :width="viewWidth"
    :footer="null"
    :mask-closable="!vm.editing"
    :keyboard="!vm.editing"
    destroy-on-close
    @cancel="vm.requestCloseView"
  >
    <a-button size="small" type="text" @click="vm.copyPath(vm.viewPath)">
      <GIcon icon="ant-design:copy-outlined" :size="13" />复制文件路径
    </a-button>
    <div class="g-files-preview" :class="{ 'is-code': isCodeFile }">
      <template v-if="vm.viewMode === 'image'">
        <img :src="vm.fileUrl(vm.viewPath)" :alt="vm.viewName" class="g-files-img" />
      </template>
      <template v-else-if="vm.viewMode === 'text'">
        <GCodeEditor
          v-if="isCodeFile"
          v-model="vm.viewContent"
          :filename="vm.viewName"
          :read-only="!vm.editing"
          :minimap="true"
          height="min(64vh, 680px)"
          @save="vm.savePreview"
        />
        <template v-else>
          <pre v-if="!vm.editing" class="g-files-code">{{ vm.viewContent }}</pre>
          <a-textarea
            v-else
            v-model:value="vm.viewContent"
            :auto-size="{ minRows: 2 }"
            spellcheck="false"
            class="g-files-edit"
          />
        </template>
      </template>
    </div>

    <div v-if="vm.viewMode === 'text'" class="g-files-view-actions">
      <template v-if="!vm.editing">
        <a-button type="primary" @click="vm.editing = true">
          <GIcon icon="ant-design:edit-outlined" :size="13" />
          编辑
        </a-button>
      </template>
      <template v-else>
        <a-button @click="vm.cancelEdit">取消</a-button>
        <a-button type="primary" :loading="vm.saving" @click="vm.savePreview">保存</a-button>
      </template>
    </div>
  </a-modal>

  <!-- 新建：就输个名字，窄一点。width 要传数字，antd 才会补 px，字符串无单位会被 CSS 忽略 -->
  <a-modal
    v-model:open="vm.createOpen"
    :title="vm.createType === 'dir' ? '新建文件夹' : '新建文件'"
    :width="300"
    @ok="vm.submitCreate"
  >
    <a-input
      v-model:value="vm.createName"
      :placeholder="vm.createType === 'dir' ? '文件夹名' : '文件名'"
      @press-enter="vm.submitCreate"
    />
  </a-modal>

  <!-- 重命名 -->
  <a-modal v-model:open="vm.renameOpen" title="重命名" :width="300" @ok="vm.submitRename">
    <a-input v-model:value="vm.renameName" @press-enter="vm.submitRename" />
  </a-modal>
</template>

<style scoped>
/* 预览区：图片和普通文本居中，代码编辑器占满弹窗宽度 */
.g-files-preview {
  text-align: center;
}

.g-files-preview.is-code {
  text-align: left;
}

/* 普通文本代码块 inline-block，由内容（最长行）决定宽度；超宽内部横向滚动 */
.g-files-code {
  display: inline-block;
  max-width: 100%;
  max-height: 60vh;
  overflow: auto;
  margin: 0;
  padding: 10px;
  border-radius: 6px;
  background: var(--g-bg-soft);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
  text-align: left;
  white-space: pre;
  word-break: normal;
}

.g-files-img {
  max-width: 100%;
  max-height: 70vh;
  border-radius: 6px;
  box-shadow: var(--g-shadow);
}

.g-files-edit {
  text-align: left;
  max-height: 60vh;
  overflow-y: auto;
  padding: 10px !important;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
}

.g-files-view-actions {
  display: flex;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
}
</style>