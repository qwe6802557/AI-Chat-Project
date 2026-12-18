<template>
  <section class="panel-root">
    <header class="section-header">
      <div class="header-copy">
        <h2 class="section-title">资源与提示词</h2>
        <p class="section-subtitle">
          按需读取已连接 MCP 服务的 Resources 注入对话上下文，或渲染 Prompts 模板直接载入输入舱。
        </p>
      </div>
      <div class="seg-group" role="tablist" aria-label="MCP 资源与提示词视图切换">
        <button
          type="button"
          role="tab"
          :aria-selected="subTab === 'resources'"
          :class="['seg-btn', { active: subTab === 'resources' }]"
          @click="subTab = 'resources'"
        >
          <span>Resources</span>
          <span class="seg-count mono-num">{{ ecosystemStore.connectedMcpResourceCount }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="subTab === 'prompts'"
          :class="['seg-btn', { active: subTab === 'prompts' }]"
          @click="subTab = 'prompts'"
        >
          <span>Prompts</span>
          <span class="seg-count mono-num">{{ ecosystemStore.connectedMcpPromptCount }}</span>
        </button>
      </div>
    </header>

    <div class="filter-bar">
      <select
        v-model="selectedServerId"
        class="filter-select"
        aria-label="按 MCP 服务筛选"
      >
        <option value="all">全部已连接服务 ({{ connectedServers.length }})</option>
        <option
          v-for="srv in connectedServers"
          :key="srv.config.id"
          :value="srv.config.id"
        >
          {{ srv.config.name }}
        </option>
      </select>

      <div class="search-wrap">
        <Search :size="13" :stroke-width="1.6" class="search-icon" />
        <input
          v-model="keyword"
          type="text"
          class="search-input"
          :placeholder="
            subTab === 'resources'
              ? '搜索资源名称、URI 或 MIME 类型...'
              : '搜索提示词名称、说明或参数...'
          "
        />
      </div>

      <button
        type="button"
        class="ghost-btn"
        :disabled="refreshing || connectedServers.length === 0"
        title="重新拉取当前已连接服务的资源与提示词清单"
        @click="handleRefreshCapabilities"
      >
        <RefreshCw :size="12.5" :stroke-width="1.6" :class="{ spinning: refreshing }" />
        <span>刷新</span>
      </button>
    </div>

    <!-- Resources 与 URI Templates 视图 -->
    <template v-if="subTab === 'resources'">
      <div
        v-if="filteredResources.length > 0 || filteredTemplates.length > 0"
        class="content-stack"
      >
        <div v-if="filteredResources.length > 0" class="group-section">
          <div class="group-caption mono-num">固定资源 ({{ filteredResources.length }})</div>
          <div class="item-list">
            <article
              v-for="res in filteredResources"
              :key="`${res.serverId}::${res.uri}`"
              class="item-block"
            >
              <div class="item-row">
                <div class="item-copy">
                  <div class="item-head">
                    <span class="item-name">{{ res.title || res.name }}</span>
                    <span class="meta-tag mono-num">{{ res.serverName }}</span>
                    <span v-if="res.mimeType" class="mime-tag mono-num">{{ res.mimeType }}</span>
                  </div>
                  <div class="item-uri mono-num" :title="res.uri">{{ res.uri }}</div>
                  <p v-if="res.description" class="item-desc" :title="res.description">
                    {{ res.description }}
                  </p>
                </div>

                <div class="item-actions">
                  <button
                    type="button"
                    class="row-btn"
                    :disabled="loadingKey === `${res.serverId}::${res.uri}`"
                    @click="handlePreviewResource(res.serverId, res.uri, res.title || res.name)"
                  >
                    <Eye :size="12" :stroke-width="1.6" />
                    <span>{{
                      loadingKey === `${res.serverId}::${res.uri}` ? '读取中...' : '预览'
                    }}</span>
                  </button>
                  <button
                    type="button"
                    class="row-btn accent"
                    @click="handleAttachDirectResource(res)"
                  >
                    <AtSign :size="12" :stroke-width="1.6" />
                    <span>引用</span>
                  </button>
                </div>
              </div>

              <div
                v-if="activeResourcePreviewKey === `${res.serverId}::${res.uri}` && resourcePreview"
                class="preview-drawer"
              >
                <div class="preview-head">
                  <span class="preview-title mono-num">
                    {{ resourcePreview.uri }} · {{ resourcePreview.items.length }} 段内容
                  </span>
                  <div class="preview-actions">
                    <button
                      type="button"
                      class="row-btn"
                      @click="handleCopyResourcePreview"
                    >
                      <Copy :size="12" :stroke-width="1.6" />
                      <span>复制</span>
                    </button>
                    <button
                      type="button"
                      class="row-btn accent"
                      @click="handleAttachPreviewedResource(res.title || res.name)"
                    >
                      <AtSign :size="12" :stroke-width="1.6" />
                      <span>引用到对话</span>
                    </button>
                    <button
                      type="button"
                      class="text-btn"
                      @click="clearResourcePreview"
                    >
                      收起
                    </button>
                  </div>
                </div>
                <pre class="preview-pre mono-num">{{ formatResourcePreviewText(resourcePreview) }}</pre>
              </div>
            </article>
          </div>
        </div>

        <div v-if="filteredTemplates.length > 0" class="group-section">
          <div class="group-caption mono-num">
            URI 模板 ({{ filteredTemplates.length }})
          </div>
          <div class="item-list">
            <article
              v-for="tpl in filteredTemplates"
              :key="`${tpl.serverId}::${tpl.uriTemplate}`"
              class="item-block"
            >
              <div class="item-row">
                <div class="item-copy">
                  <div class="item-head">
                    <span class="item-name">{{ tpl.title || tpl.name }}</span>
                    <span class="meta-tag mono-num">{{ tpl.serverName }}</span>
                    <span v-if="tpl.mimeType" class="mime-tag mono-num">{{ tpl.mimeType }}</span>
                  </div>
                  <div class="item-uri mono-num">{{ tpl.uriTemplate }}</div>
                  <p v-if="tpl.description" class="item-desc">{{ tpl.description }}</p>
                </div>

                <div class="item-actions">
                  <button
                    type="button"
                    class="row-btn"
                    @click="toggleTemplateForm(tpl)"
                  >
                    <span>{{
                      expandedTemplateKey === `${tpl.serverId}::${tpl.uriTemplate}`
                        ? '收起参数'
                        : '展开读取'
                    }}</span>
                  </button>
                </div>
              </div>

              <div
                v-if="expandedTemplateKey === `${tpl.serverId}::${tpl.uriTemplate}`"
                class="param-drawer"
              >
                <div class="param-grid">
                  <label
                    v-for="param in extractTemplateParams(tpl.uriTemplate)"
                    :key="param"
                    class="param-field"
                  >
                    <span class="param-label mono-num">{{ param }} *</span>
                    <input
                      v-model="templateParamValues[param]"
                      type="text"
                      class="param-input mono-num"
                      :placeholder="`输入 ${param}`"
                    />
                  </label>
                </div>
                <div class="param-footer">
                  <span class="resolved-uri mono-num" :title="resolveTemplateUri(tpl.uriTemplate)">
                    {{ resolveTemplateUri(tpl.uriTemplate) }}
                  </span>
                  <button
                    type="button"
                    class="row-btn accent"
                    :disabled="loadingKey === `${tpl.serverId}::${tpl.uriTemplate}`"
                    @click="handleReadTemplate(tpl)"
                  >
                    {{
                      loadingKey === `${tpl.serverId}::${tpl.uriTemplate}` ? '读取中...' : '读取资源'
                    }}
                  </button>
                </div>

                <div
                  v-if="
                    activeResourcePreviewKey === `${tpl.serverId}::${tpl.uriTemplate}` &&
                    resourcePreview
                  "
                  class="preview-drawer nested"
                >
                  <div class="preview-head">
                    <span class="preview-title mono-num">{{ resourcePreview.uri }}</span>
                    <div class="preview-actions">
                      <button
                        type="button"
                        class="row-btn"
                        @click="handleCopyResourcePreview"
                      >
                        <Copy :size="12" :stroke-width="1.6" />
                        <span>复制</span>
                      </button>
                      <button
                        type="button"
                        class="row-btn accent"
                        @click="handleAttachPreviewedResource(tpl.title || tpl.name)"
                      >
                        <AtSign :size="12" :stroke-width="1.6" />
                        <span>引用到对话</span>
                      </button>
                    </div>
                  </div>
                  <pre class="preview-pre mono-num">{{ formatResourcePreviewText(resourcePreview) }}</pre>
                </div>
              </div>
            </article>
          </div>
        </div>
      </div>

      <div v-else class="empty-state">
        <div class="empty-title">暂无匹配的 MCP 资源</div>
        <p class="empty-desc">
          {{
            connectedServers.length === 0
              ? '请先在「MCP 服务」中连接至少一个支持 resources 能力的服务。'
              : '当前已连接服务未声明匹配的资源或 URI 模板。'
          }}
        </p>
      </div>
    </template>

    <!-- Prompts 视图 -->
    <template v-else>
      <div v-if="filteredPrompts.length > 0" class="item-list">
        <article
          v-for="prompt in filteredPrompts"
          :key="`${prompt.serverId}::${prompt.name}`"
          class="item-block"
        >
          <div class="item-row">
            <div class="item-copy">
              <div class="item-head">
                <span class="item-name">{{ prompt.title || prompt.name }}</span>
                <span class="item-uri inline mono-num">{{ prompt.name }}</span>
                <span class="meta-tag mono-num">{{ prompt.serverName }}</span>
              </div>
              <p v-if="prompt.description" class="item-desc">{{ prompt.description }}</p>
              <div v-if="prompt.arguments.length > 0" class="arg-pills">
                <span
                  v-for="arg in prompt.arguments"
                  :key="arg.name"
                  :class="['arg-pill', 'mono-num', { required: arg.required }]"
                  :title="arg.description || arg.name"
                >
                  {{ arg.name }}{{ arg.required ? ' *' : '' }}
                </span>
              </div>
            </div>

            <div class="item-actions">
              <button
                v-if="prompt.arguments.length > 0"
                type="button"
                class="row-btn"
                @click="togglePromptForm(prompt)"
              >
                <span>{{
                  expandedPromptKey === `${prompt.serverId}::${prompt.name}` ? '收起表单' : '填写参数'
                }}</span>
              </button>
              <button
                type="button"
                class="row-btn accent"
                :disabled="loadingKey === `${prompt.serverId}::${prompt.name}`"
                @click="handleRenderPrompt(prompt, true)"
              >
                <CornerDownLeft :size="12" :stroke-width="1.5" />
                <span>{{
                  loadingKey === `${prompt.serverId}::${prompt.name}` ? '渲染中...' : '载入输入框'
                }}</span>
              </button>
            </div>
          </div>

          <div
            v-if="expandedPromptKey === `${prompt.serverId}::${prompt.name}`"
            class="param-drawer"
          >
            <div class="param-grid">
              <label
                v-for="arg in prompt.arguments"
                :key="arg.name"
                class="param-field"
              >
                <span class="param-label mono-num">
                  {{ arg.name }}{{ arg.required ? ' *' : '' }}
                </span>
                <input
                  v-model="promptArgValues[arg.name]"
                  type="text"
                  class="param-input"
                  :placeholder="arg.description || `输入 ${arg.name}`"
                />
              </label>
            </div>
            <div class="param-footer">
              <span class="param-hint">带 * 为服务端声明的必填参数</span>
              <div class="preview-actions">
                <button
                  type="button"
                  class="row-btn"
                  :disabled="loadingKey === `${prompt.serverId}::${prompt.name}`"
                  @click="handleRenderPrompt(prompt, false)"
                >
                  预览结果
                </button>
                <button
                  type="button"
                  class="row-btn accent"
                  :disabled="loadingKey === `${prompt.serverId}::${prompt.name}`"
                  @click="handleRenderPrompt(prompt, true)"
                >
                  渲染并载入
                </button>
              </div>
            </div>

            <div
              v-if="
                activePromptPreviewKey === `${prompt.serverId}::${prompt.name}` &&
                promptPreview
              "
              class="preview-drawer nested"
            >
              <div class="preview-head">
                <span class="preview-title">
                  渲染预览（{{ promptPreview.messages.length }} 条消息）
                </span>
                <button
                  type="button"
                  class="row-btn accent"
                  @click="applyRenderedPrompt(promptPreview)"
                >
                  载入到输入框
                </button>
              </div>
              <pre class="preview-pre mono-num">{{ promptPreview.combinedText }}</pre>
            </div>
          </div>
        </article>
      </div>

      <div v-else class="empty-state">
        <div class="empty-title">暂无匹配的 MCP 提示词</div>
        <p class="empty-desc">
          {{
            connectedServers.length === 0
              ? '请先在「MCP 服务」中连接至少一个支持 prompts 能力的服务。'
              : '当前已连接服务未声明匹配的 Prompt 模板。'
          }}
        </p>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { AtSign, Copy, CornerDownLeft, Eye, RefreshCw, Search } from 'lucide-vue-next'
import type {
  ContextMentionPayload,
  McpPromptDescriptor,
  McpPromptRenderedResult,
  McpResourceContentResult,
  McpResourceDescriptor,
  McpResourceTemplateDescriptor,
} from '../../../../../electron/ipc/protocol'
import { useEcosystemStore } from '@/stores/ecosystem'

const props = defineProps<{
  initialServerId?: string
}>()

const emit = defineEmits<{
  'attach-resource': [mention: ContextMentionPayload]
  'apply-prompt': [promptText: string, promptName: string]
}>()

const ecosystemStore = useEcosystemStore()

const subTab = ref<'resources' | 'prompts'>('resources')
const selectedServerId = ref<string>(props.initialServerId || 'all')
const keyword = ref('')
const refreshing = ref(false)
const loadingKey = ref('')

const activeResourcePreviewKey = ref('')
const resourcePreview = ref<McpResourceContentResult | null>(null)
const expandedTemplateKey = ref('')
const templateParamValues = reactive<Record<string, string>>({})

const expandedPromptKey = ref('')
const promptArgValues = reactive<Record<string, string>>({})
const activePromptPreviewKey = ref('')
const promptPreview = ref<McpPromptRenderedResult | null>(null)

watch(
  () => props.initialServerId,
  (next) => {
    if (next) {
      selectedServerId.value = next
    }
  },
)

const connectedServers = computed(() =>
  ecosystemStore.mcpServers.filter((srv) => srv.status === 'connected'),
)

const filteredResources = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return ecosystemStore.allMcpResources.filter((item) => {
    if (selectedServerId.value !== 'all' && item.serverId !== selectedServerId.value) {
      return false
    }
    if (!q) return true
    return `${item.name} ${item.title || ''} ${item.uri} ${item.mimeType || ''} ${item.description || ''} ${item.serverName}`
      .toLowerCase()
      .includes(q)
  })
})

const filteredTemplates = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return ecosystemStore.allMcpResourceTemplates.filter((item) => {
    if (selectedServerId.value !== 'all' && item.serverId !== selectedServerId.value) {
      return false
    }
    if (!q) return true
    return `${item.name} ${item.title || ''} ${item.uriTemplate} ${item.mimeType || ''} ${item.description || ''} ${item.serverName}`
      .toLowerCase()
      .includes(q)
  })
})

const filteredPrompts = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return ecosystemStore.allMcpPrompts.filter((item) => {
    if (selectedServerId.value !== 'all' && item.serverId !== selectedServerId.value) {
      return false
    }
    if (!q) return true
    const argsText = item.arguments.map((a) => `${a.name} ${a.description || ''}`).join(' ')
    return `${item.name} ${item.title || ''} ${item.description || ''} ${item.serverName} ${argsText}`
      .toLowerCase()
      .includes(q)
  })
})

const formatResourcePreviewText = (res: McpResourceContentResult): string => {
  if (res.items.length === 0) return '(该资源返回内容为空)'
  return res.items
    .map((item) => {
      if (typeof item.text === 'string') {
        return item.text
      }
      return `[二进制资源 ${item.mimeType || 'application/octet-stream'} · ${item.byteLength || 0} bytes]`
    })
    .join('\n\n')
}

const clearResourcePreview = () => {
  activeResourcePreviewKey.value = ''
  resourcePreview.value = null
}

const handleRefreshCapabilities = async () => {
  if (refreshing.value) return
  refreshing.value = true
  try {
    const targets =
      selectedServerId.value === 'all'
        ? connectedServers.value.map((s) => s.config.id)
        : [selectedServerId.value]
    await Promise.allSettled(
      targets.map((id) => ecosystemStore.refreshMcpCapabilities(id)),
    )
    message.success('已刷新 MCP 资源与提示词清单')
  } finally {
    refreshing.value = false
  }
}

const handlePreviewResource = async (serverId: string, uri: string, _label: string) => {
  const key = `${serverId}::${uri}`
  if (activeResourcePreviewKey.value === key && resourcePreview.value) {
    clearResourcePreview()
    return
  }
  loadingKey.value = key
  try {
    const res = await ecosystemStore.readMcpResource(serverId, uri)
    resourcePreview.value = res
    activeResourcePreviewKey.value = key
  } catch (err) {
    message.error(err instanceof Error ? err.message : '读取 MCP 资源失败')
  } finally {
    if (loadingKey.value === key) loadingKey.value = ''
  }
}

const handleAttachDirectResource = (res: McpResourceDescriptor) => {
  emit('attach-resource', {
    kind: 'mcp-resource',
    label: `@mcp:${res.title || res.name}`,
    value: `${res.serverId}::${res.uri}`,
  })
}

const handleAttachPreviewedResource = (title: string) => {
  if (!resourcePreview.value) return
  const text = formatResourcePreviewText(resourcePreview.value)
  emit('attach-resource', {
    kind: 'mcp-resource',
    label: `@mcp:${title}`,
    value: `${resourcePreview.value.serverId}::${resourcePreview.value.uri}`,
    inlineContent: text,
  })
}

const handleCopyResourcePreview = async () => {
  if (!resourcePreview.value) return
  try {
    await navigator.clipboard.writeText(formatResourcePreviewText(resourcePreview.value))
    message.success('已复制资源内容')
  } catch {
    message.error('复制到剪贴板失败')
  }
}

const extractTemplateParams = (uriTemplate: string): string[] => {
  const matches = uriTemplate.matchAll(/\{([^}]+)\}/g)
  const names = new Set<string>()
  for (const m of matches) {
    const clean = m[1]?.replace(/^[+#./;?&]/, '').replace(/\*$/, '').trim()
    if (clean) names.add(clean)
  }
  return Array.from(names)
}

const resolveTemplateUri = (uriTemplate: string): string => {
  return uriTemplate.replace(/\{([^}]+)\}/g, (_full, rawName: string) => {
    const clean = rawName.replace(/^[+#./;?&]/, '').replace(/\*$/, '').trim()
    const val = templateParamValues[clean]?.trim()
    return val ? encodeURIComponent(val) : `{${clean}}`
  })
}

const toggleTemplateForm = (tpl: McpResourceTemplateDescriptor) => {
  const key = `${tpl.serverId}::${tpl.uriTemplate}`
  if (expandedTemplateKey.value === key) {
    expandedTemplateKey.value = ''
    return
  }
  for (const k of Object.keys(templateParamValues)) delete templateParamValues[k]
  for (const p of extractTemplateParams(tpl.uriTemplate)) {
    templateParamValues[p] = ''
  }
  expandedTemplateKey.value = key
}

const handleReadTemplate = async (tpl: McpResourceTemplateDescriptor) => {
  const params = extractTemplateParams(tpl.uriTemplate)
  const missing = params.filter((p) => !templateParamValues[p]?.trim())
  if (missing.length > 0) {
    message.warning(`请先填写模板参数：${missing.join(', ')}`)
    return
  }
  const resolvedUri = resolveTemplateUri(tpl.uriTemplate)
  const key = `${tpl.serverId}::${tpl.uriTemplate}`
  loadingKey.value = key
  try {
    const res = await ecosystemStore.readMcpResource(tpl.serverId, resolvedUri)
    resourcePreview.value = res
    activeResourcePreviewKey.value = key
  } catch (err) {
    message.error(err instanceof Error ? err.message : '读取模板资源失败')
  } finally {
    if (loadingKey.value === key) loadingKey.value = ''
  }
}

const togglePromptForm = (prompt: McpPromptDescriptor) => {
  const key = `${prompt.serverId}::${prompt.name}`
  if (expandedPromptKey.value === key) {
    expandedPromptKey.value = ''
    return
  }
  for (const k of Object.keys(promptArgValues)) delete promptArgValues[k]
  for (const arg of prompt.arguments) {
    promptArgValues[arg.name] = ''
  }
  expandedPromptKey.value = key
  activePromptPreviewKey.value = ''
  promptPreview.value = null
}

const applyRenderedPrompt = (rendered: McpPromptRenderedResult) => {
  emit('apply-prompt', rendered.combinedText, rendered.name)
}

const handleRenderPrompt = async (
  prompt: McpPromptDescriptor,
  applyImmediately: boolean,
) => {
  const key = `${prompt.serverId}::${prompt.name}`
  if (prompt.arguments.length > 0 && expandedPromptKey.value !== key) {
    togglePromptForm(prompt)
    const hasRequired = prompt.arguments.some((a) => a.required)
    if (hasRequired) {
      message.info(`请先填写提示词「${prompt.name}」的必填参数`)
      return
    }
  }

  const argsPayload: Record<string, string> = {}
  for (const arg of prompt.arguments) {
    const val = promptArgValues[arg.name]?.trim() || ''
    if (arg.required && !val) {
      message.warning(`请填写必填参数：${arg.name}`)
      return
    }
    if (val) argsPayload[arg.name] = val
  }

  loadingKey.value = key
  try {
    const rendered = await ecosystemStore.renderMcpPrompt(
      prompt.serverId,
      prompt.name,
      argsPayload,
    )
    if (applyImmediately) {
      applyRenderedPrompt(rendered)
    } else {
      promptPreview.value = rendered
      activePromptPreviewKey.value = key
    }
  } catch (err) {
    message.error(err instanceof Error ? err.message : '渲染 MCP 提示词失败')
  } finally {
    if (loadingKey.value === key) loadingKey.value = ''
  }
}
</script>

<style scoped>
.panel-root {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.header-copy {
  min-width: 0;
}

.section-title {
  margin: 0 0 4px;
  font-family: var(--erj-font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--erj-ink-primary);
}

.section-subtitle {
  margin: 0;
  font-size: var(--erj-font-size-sm, 12.5px);
  color: var(--erj-ink-muted);
}

.seg-group {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-rail-bg);
  gap: 2px;
  flex-shrink: 0;
}

.seg-btn {
  height: 26px;
  padding: 0 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.seg-btn.active {
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

.seg-count {
  font-size: 11px;
  color: var(--erj-ink-subtle);
}

.filter-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.filter-select {
  height: 30px;
  max-width: 190px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.search-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 9px;
  color: var(--erj-ink-subtle);
  pointer-events: none;
}

.search-input {
  width: 100%;
  height: 30px;
  padding: 0 10px 0 28px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.search-input:focus,
.filter-select:focus,
.param-input:focus {
  border-color: var(--erj-accent);
}

.ghost-btn {
  height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
}

.ghost-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.ghost-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.spinning {
  animation: erj-spin 0.9s linear infinite;
}

@keyframes erj-spin {
  to {
    transform: rotate(360deg);
  }
}

.content-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.group-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.group-caption {
  font-size: 11px;
  font-weight: 500;
  color: var(--erj-ink-subtle);
}

.item-list {
  border-top: 1px solid var(--erj-border-hairline);
}

.item-block {
  border-bottom: 1px solid var(--erj-border-hairline);
  padding: 10px 2px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.item-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.item-copy {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.item-head {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.item-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
}

.meta-tag,
.mime-tag {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.item-uri {
  font-size: 11.5px;
  color: var(--erj-ink-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-uri.inline {
  max-width: 220px;
}

.item-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--erj-ink-muted);
}

.arg-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.arg-pill {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-muted);
}

.arg-pill.required {
  border: 1px solid var(--erj-border-default);
  background: var(--erj-bg-well);
  color: var(--erj-ink-primary);
}

.item-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.row-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: transparent;
  color: var(--erj-ink-secondary);
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  white-space: nowrap;
}

.row-btn:hover:not(:disabled) {
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-primary);
}

.row-btn.accent {
  border-color: var(--erj-border-default);
  color: var(--erj-ink-primary);
}

.row-btn.accent:hover:not(:disabled) {
  border-color: var(--erj-border-strong);
  background: var(--erj-bg-hover);
}

.row-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.text-btn {
  border: none;
  background: transparent;
  color: var(--erj-ink-muted);
  font-size: 11.5px;
  cursor: pointer;
  padding: 2px 4px;
}

.text-btn:hover {
  color: var(--erj-ink-primary);
}

.param-drawer,
.preview-drawer {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-rail-bg);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-drawer.nested {
  background: var(--erj-stage-bg);
}

.param-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 8px;
}

.param-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.param-label {
  font-size: 11px;
  color: var(--erj-ink-muted);
}

.param-input {
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--erj-border);
  background: var(--erj-stage-bg);
  color: var(--erj-ink-primary);
  font-size: 12px;
  outline: none;
}

.param-footer,
.preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.resolved-uri,
.param-hint,
.preview-title {
  font-size: 11.5px;
  color: var(--erj-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.preview-pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface-code);
  color: var(--erj-ink-primary);
  font-size: 11.5px;
  line-height: 1.5;
  max-height: 210px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.empty-state {
  padding: 28px 18px;
  border-radius: 10px;
  border: 1px dashed var(--erj-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.empty-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--erj-ink-primary);
}

.empty-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--erj-ink-muted);
}
</style>
