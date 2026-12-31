<script setup lang="ts">
import { ref } from 'vue'

const props = withDefaults(defineProps<{
  title?: string
  defaultExpand?: boolean
}>(), { defaultExpand: false })

const expanded = ref(props.defaultExpand)
</script>

<template>
  <details class="g-collapse" :open="expanded" @toggle="expanded = ($event.currentTarget as HTMLDetailsElement).open">
    <summary class="g-collapse__title">
      <span>{{ title }}</span>
      <span class="g-collapse__chevron" aria-hidden="true">⌄</span>
    </summary>
    <div class="g-collapse__content">
      <slot />
    </div>
  </details>
</template>

<style scoped>
.g-collapse {
  width: 100%;
  border: 1px solid var(--g-border);
  border-radius: 8px;
  background: var(--g-bg-soft);
}
.g-collapse__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  color: var(--g-text);
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}
.g-collapse__title::-webkit-details-marker { display: none; }
.g-collapse__chevron {
  color: var(--g-text-dim);
  transition: transform .18s ease;
}
.g-collapse[open] .g-collapse__chevron { transform: rotate(180deg); }
.g-collapse__content {
  padding: 4px 14px 12px;
  border-top: 1px solid var(--g-border);
}
.g-collapse__content :deep(.ant-form-item:last-child) { margin-bottom: 0; }
</style>
