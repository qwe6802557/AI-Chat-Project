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
import { AtSign, Copy, CornerDownLeft, Eye, RefreshCw, Search } from 'lucide-vue-next'
import type { ContextMentionPayload } from '../../../../../../electron/ipc/protocol'
import { useMcpResourcesPromptsPanel } from './McpResourcesPromptsPanel'

const props = defineProps<{
  initialServerId?: string
}>()

const emit = defineEmits<{
  'attach-resource': [mention: ContextMentionPayload]
  'apply-prompt': [promptText: string, promptName: string]
}>()

const {
  ecosystemStore,
  subTab,
  selectedServerId,
  keyword,
  refreshing,
  loadingKey,
  activeResourcePreviewKey,
  resourcePreview,
  expandedTemplateKey,
  templateParamValues,
  expandedPromptKey,
  promptArgValues,
  activePromptPreviewKey,
  promptPreview,
  connectedServers,
  filteredResources,
  filteredTemplates,
  filteredPrompts,
  formatResourcePreviewText,
  clearResourcePreview,
  handleRefreshCapabilities,
  handlePreviewResource,
  handleAttachDirectResource,
  handleAttachPreviewedResource,
  handleCopyResourcePreview,
  extractTemplateParams,
  resolveTemplateUri,
  toggleTemplateForm,
  handleReadTemplate,
  togglePromptForm,
  applyRenderedPrompt,
  handleRenderPrompt,
} = useMcpResourcesPromptsPanel(props, emit)
</script>

<style scoped lang="scss" src="./McpResourcesPromptsPanel.scss"></style>
