<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Button, Input, Popover, Tag } from 'ant-design-vue'
import GIcon from '@/components/GIcon.vue'
import { explainCron } from '@/utils/cron'

/** Cron 单项输入：兼容普通字符串及 TRSS 配置实际使用的字符串数组。 */
const props = defineProps<{
  value?: string | string[] | null
  placeholder?: string
  disabled?: boolean
}>()

const emit = defineEmits<{ 'update:value': [string | string[]] }>()
const arrayValue = computed(() => Array.isArray(props.value))
const inner = ref<string[]>([''])

function normalizeEntries(value: unknown): string[] {
  const entries = Array.isArray(value) ? value : value == null || value === '' ? [] : [value]
  const normalized = entries.map((entry) => typeof entry === 'string' ? entry : String(entry ?? ''))
  return normalized.length ? normalized : ['']
}

watch(
  () => props.value,
  (value) => {
    inner.value = normalizeEntries(value)
  },
  { immediate: true, deep: true },
)

function onInput(index: number, value: string) {
  inner.value = inner.value.map((item, row) => row === index ? value : item)
  if (!arrayValue.value) {
    emit('update:value', value)
    return
  }

  // 空数组用一行空输入显示；用户开始输入后再创建第一项。已有数组按原位更新，不丢其他值。
  const entries = Array.isArray(props.value) ? [...props.value] : []
  if (entries.length === 0) {
    if (value.trim()) entries.push(value)
  } else if (index < entries.length) {
    entries[index] = value
  }
  emit('update:value', entries)
}

function invalid(expr: string) {
  const value = expr.trim()
  if (!value) return false
  const segments = value.split(/\s+/)
  return segments.length < 5 || segments.length > 6
}

const presets = [
  { label: '每分钟', expr: '0 * * * * ?' },
  { label: '每小时', expr: '0 0 * * * ?' },
  { label: '每天 0 点', expr: '0 0 0 * * ?' },
  { label: '每天 8 点', expr: '0 0 8 * * ?' },
  { label: '每天 0:02', expr: '0 2 0 * * ?' },
  { label: '每周一 8 点', expr: '0 0 8 ? * 1' },
  { label: '每月 1 号 0 点', expr: '0 0 0 1 * ?' },
]
</script>

<template>
  <div class="g-cron">
    <div v-for="(expr, index) in inner" :key="index" class="g-cron-item">
      <div class="g-cron-row">
        <Input
          :value="expr"
          :placeholder="placeholder ?? '如 0 0 8 * * ?（秒 分 时 日 月 周）'"
          :disabled="disabled"
          :status="invalid(expr) ? 'error' : undefined"
          :aria-label="`Cron 表达式 ${index + 1}`"
          allowClear
          @update:value="onInput(index, $event)"
        />
        <Popover placement="bottomRight" trigger="click">
          <template #content>
            <div class="g-cron-presets">
              <Tag
                v-for="item in presets"
                :key="item.expr"
                class="g-cron-preset"
                @click="onInput(index, item.expr)"
              >
                {{ item.label }}
              </Tag>
            </div>
          </template>
          <Button :disabled="disabled" class="g-cron-btn" aria-label="Cron 时间预设">
            <GIcon icon="ant-design:clock-circle-outlined" :size="14" />
          </Button>
        </Popover>
      </div>
      <div v-if="invalid(expr)" class="g-cron-tip is-error">
        表达式需为 5 段（分 时 日 月 周）或 6 段（含秒）
      </div>
      <div v-else-if="explainCron(expr)" class="g-cron-tip">{{ explainCron(expr) }}</div>
    </div>
  </div>
</template>

<style scoped>
.g-cron {
  width: 100%;
  max-width: 480px;
}

.g-cron-item {
  margin-bottom: 8px;
}

.g-cron-row {
  display: flex;
  width: 100%;
  gap: 6px;
  min-width: 0;
}

.g-cron-row :deep(.ant-input),
.g-cron-row :deep(.ant-input-affix-wrapper) {
  flex: 1;
  width: 0;
  min-width: 0;
}

.g-cron-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.g-cron-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-width: 240px;
}

.g-cron-preset {
  margin: 0;
  cursor: pointer;
  border-radius: 6px;
}

.g-cron-preset:hover {
  color: var(--g-brand);
  border-color: var(--g-brand);
}

.g-cron-tip {
  margin-top: 4px;
  font-size: 12px;
  color: var(--g-text-dim);
}

.g-cron-tip.is-error {
  color: #d9614c;
}
</style>