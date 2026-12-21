<template>
  <div class="md-block" v-html="renderedHtml" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { renderSafeMarkdown } from '@/utils/markdown'

const props = defineProps<{
  source: string
}>()

const renderedHtml = computed(() => renderSafeMarkdown(props.source))
</script>
