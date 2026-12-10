<template>
  <div class="voice-task-stream">
    <!-- 页面标题行与右侧轻量筛选胶囊 -->
    <header class="stream-header">
      <div class="studio-title-group">
        <h1 class="studio-title">语音工坊</h1>
        <span class="studio-subtitle">语音合成 TTS · 语音识别 STT</span>
      </div>

      <div class="filter-pills">
        <button
          type="button"
          class="filter-pill"
          :class="{ active: props.currentFilter === 'all' }"
          @click="emit('filter-change', 'all')"
        >
          全部 ({{ totalCount }})
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ active: props.currentFilter === 'tts' }"
          @click="emit('filter-change', 'tts')"
        >
          TTS ({{ ttsCount }})
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ active: props.currentFilter === 'stt' }"
          @click="emit('filter-change', 'stt')"
        >
          STT ({{ sttCount }})
        </button>
      </div>
    </header>

    <!-- 生成/转写中动态占位卡片 -->
    <div v-if="props.isGenerating" class="generating-card">
      <div class="equalizer-animation">
        <span class="eq-bar bar-1"></span>
        <span class="eq-bar bar-2"></span>
        <span class="eq-bar bar-3"></span>
        <span class="eq-bar bar-4"></span>
        <span class="eq-bar bar-5"></span>
      </div>
      <div class="generating-info">
        <div class="generating-title">
          <Loader2 class="spinner is-spinning" :size="15" :stroke-width="1.8" />
          <span>{{ props.generatingType === 'tts' ? '正在合成高保真语音' : '正在解析音频转写文字' }} · 已耗时 {{ formatSeconds(props.generatingElapsedSeconds) }}</span>
        </div>
        <p v-if="props.generatingText" class="generating-preview">
          {{ props.generatingType === 'tts' ? `“${props.generatingText}”` : `待识别音频：${props.generatingText}` }}
        </p>
        <p class="generating-tip">神经语音模型实时渲染中，请稍候...</p>
      </div>
    </div>

    <!-- 首次历史加载中展示语音条骨架屏，防止首次切换 Tab 短暂闪出空状态提示 -->
    <div v-if="props.initialLoading && !props.isGenerating && filteredTasks.length === 0" class="tasks-container voice-skeleton-list" aria-busy="true">
      <div v-for="idx in 3" :key="idx" class="task-card voice-skeleton-card">
        <div class="voice-sk-line short" />
        <div class="voice-sk-line long" />
        <div class="voice-sk-bar" />
      </div>
    </div>

    <!-- 任务瀑布流卡片列表 -->
    <div v-else-if="filteredTasks.length > 0" class="tasks-container">
      <div
        v-for="task in filteredTasks"
        :key="task.id"
        class="task-card"
        :class="[`type-${task.type}`, `status-${task.status}`]"
      >
        <!-- 头部元数据行 -->
        <div class="card-header">
          <span v-if="task.type === 'tts'" class="type-tag tts-tag">TTS 合成</span>
          <span v-else class="type-tag stt-tag">STT 转写</span>

          <span class="meta-summary-line">{{ formatTaskMeta(task) }}</span>

          <div
            v-if="!(task.status === 'success' && task.audioUrl) && task.status !== 'failed'"
            class="header-inline-actions"
          >
            <a-tooltip title="复制文本">
              <button
                type="button"
                class="icon-action-btn"
                aria-label="复制文本"
                @click="handleCopyText(task.text)"
              >
                <Copy :size="14" :stroke-width="1.6" />
              </button>
            </a-tooltip>
            <a-tooltip v-if="task.type === 'tts'" title="复用参数">
              <button
                type="button"
                class="icon-action-btn"
                aria-label="复用参数"
                @click="emit('reuse', task)"
              >
                <RotateCcw :size="14" :stroke-width="1.6" />
              </button>
            </a-tooltip>
          </div>
        </div>

        <!-- 文本内容区域 -->
        <div class="card-content">
          <p class="content-text">
            {{ task.type === 'stt' && task.text ? `「${task.text}」` : (task.text || '(无文字内容)') }}
          </p>
        </div>

        <!-- 音频波形播放器与快捷动作统一行 -->
        <div v-if="task.status === 'success' && task.audioUrl" class="card-player-row">
          <div class="player-host">
            <VoiceAudioPlayer
              :src="task.audioUrl"
              :duration="task.duration"
              :title="task.text.slice(0, 20)"
            />
          </div>

          <div class="card-inline-actions">
            <a-tooltip title="复制文本">
              <button
                type="button"
                class="icon-action-btn"
                aria-label="复制文本"
                @click="handleCopyText(task.text)"
              >
                <Copy :size="14" :stroke-width="1.6" />
              </button>
            </a-tooltip>
            <a-tooltip v-if="task.type === 'tts'" title="复用参数">
              <button
                type="button"
                class="icon-action-btn"
                aria-label="复用参数"
                @click="emit('reuse', task)"
              >
                <RotateCcw :size="14" :stroke-width="1.6" />
              </button>
            </a-tooltip>
          </div>
        </div>

        <!-- 失败提示 -->
        <div v-else-if="task.status === 'failed'" class="card-error">
          <AlertCircle class="err-icon" :size="15" :stroke-width="1.75" />
          <span>任务处理失败：{{ task.errorMessage || '未知异常，已自动为您返还积分' }}</span>
        </div>
      </div>
    </div>

    <!-- 空状态提示 -->
    <div v-else-if="!props.isGenerating" class="empty-state">
      <div class="empty-icon-circle">
        <AudioLines :size="28" :stroke-width="1.5" />
      </div>
      <h3 class="empty-title">开启您的 AI 语音创作</h3>
      <p class="empty-desc">
        输入文字即可一键合成自然流畅的多国语言音频，或录入语音进行精准转写
      </p>

      <div class="preset-suggestions">
        <span class="suggest-label">快速试听体验：</span>
        <div class="pills-grid">
          <button
            v-for="s in samplePrompts"
            :key="s"
            type="button"
            class="preset-pill"
            @click="emit('apply-prompt', s)"
          >
            {{ s }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { AlertCircle, AudioLines, Copy, Loader2, RotateCcw } from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import VoiceAudioPlayer from './VoiceAudioPlayer.vue'
import type { VoiceTask } from '@/interface/voice'

defineOptions({
  name: 'VoiceTaskStream',
})

const props = withDefaults(
  defineProps<{
    tasks: VoiceTask[]
    initialLoading?: boolean
    isGenerating?: boolean
    generatingType?: 'tts' | 'stt'
    generatingText?: string
    generatingElapsedSeconds?: number
    currentFilter?: 'all' | 'tts' | 'stt'
  }>(),
  {
    initialLoading: false,
    isGenerating: false,
    generatingType: 'tts',
    generatingText: '',
    generatingElapsedSeconds: 0,
    currentFilter: 'all',
  },
)

const emit = defineEmits<{
  'filter-change': [filter: 'all' | 'tts' | 'stt']
  'reuse': [task: VoiceTask]
  'apply-prompt': [text: string]
}>()

const samplePrompts = [
  '你好！欢迎使用 ERJ Chat，体验前沿神经语音生成技术。',
  '人工智能正在重塑人机交互，让声音更有温度、更懂人心。',
  'Welcome to ERJ Chat! Experience the natural and expressive voice generation.',
  '明月出天山，苍茫云海间。长风几万里，吹度玉门关。',
]

const totalCount = computed(() => props.tasks.length)
const ttsCount = computed(() => props.tasks.filter((t) => t.type === 'tts').length)
const sttCount = computed(() => props.tasks.filter((t) => t.type === 'stt').length)

const filteredTasks = computed(() => {
  if (props.currentFilter === 'tts') {
    return props.tasks.filter((t) => t.type === 'tts')
  }
  if (props.currentFilter === 'stt') {
    return props.tasks.filter((t) => t.type === 'stt')
  }
  return props.tasks
})

const formatSeconds = (sec: number = 0): string => {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

const formatDateTime = (dateStr: string): string => {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleString([], {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const VOICE_DISPLAY_LABELS: Record<string, string> = {
  'zh-CN-XiaoxiaoNeural': '晓晓 · 普通话女声',
  'zh-CN-YunxiNeural': '云希 · 普通话男声',
  'zh-CN-YunjianNeural': '云健 · 浑厚男声',
  'zh-CN-XiaoyiNeural': '晓伊 · 活泼女声',
  'zh-CN-YunyangNeural': '云扬 · 专业播报',
  'en-US-AvaMultilingualNeural': 'Ava · 多语种女声',
  'en-US-AndrewMultilingualNeural': 'Andrew · 多语种男声',
  'x4_xiaoyan': '小燕 · 讯飞女声',
  'x4_yezi': '小露 · 讯飞主播',
}

const formatTaskMeta = (task: VoiceTask): string => {
  const parts: string[] = []
  if (task.voiceId) {
    parts.push(VOICE_DISPLAY_LABELS[task.voiceId] || task.voiceId)
  } else if (task.model) {
    parts.push(task.model)
  }
  if (task.speed) {
    parts.push(`${task.speed}x`)
  }
  if (task.language) {
    parts.push(task.language === 'en' ? 'English' : '中文')
  }
  if (task.createdAt) {
    parts.push(formatDateTime(task.createdAt))
  }
  return parts.join(' · ')
}

const handleCopyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('文本已复制到剪贴板')
  } catch {
    message.warning('无法复制到剪贴板，请手动选中文本')
  }
}
</script>

<style scoped lang="scss">
.voice-skeleton-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 18px;
  pointer-events: none;
}

.voice-sk-line {
  height: 12px;
  border-radius: 6px;
  background: #f1f5f9;

  &.short {
    width: 34%;
  }

  &.long {
    width: 82%;
  }
}

.voice-sk-bar {
  height: 36px;
  width: 100%;
  border-radius: 8px;
  background: linear-gradient(90deg, #f1f5f9 25%, #e8eef5 50%, #f1f5f9 75%);
  background-size: 200% 100%;
  animation: voice-sk-pulse 1.4s ease-in-out infinite;
}

@keyframes voice-sk-pulse {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.voice-task-stream {
  width: 100%;
  max-width: 900px;
  margin: 0 auto;
  padding: 28px 28px 36px;
  display: flex;
  flex-direction: column;
  gap: 20px;

  .is-spinning {
    animation: voice-lucide-spin 1s linear infinite;
  }

  :deep(.task-card:has(.play-toggle-btn.playing)),
  .task-card:has(.play-toggle-btn.playing) {
    border-color: #93c5fd;
    box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.12), var(--erj-shadow-card);
  }

  .stream-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;

    .studio-title-group {
      display: flex;
      align-items: baseline;
      gap: 12px;
    }

    .studio-title {
      margin: 0;
      font-family: var(--erj-font-display);
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--erj-ink-primary);
      line-height: 1.25;
    }

    .studio-subtitle {
      font-size: 13px;
      color: var(--erj-ink-muted);
    }

    .filter-pills {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px;
      background: var(--erj-surface);
      border: 1px solid var(--erj-border);
      border-radius: 9px;

      .filter-pill {
        border: none;
        background: transparent;
        color: var(--erj-ink-secondary);
        font-family: var(--erj-font-body);
        font-variant-numeric: tabular-nums;
        font-size: 12px;
        font-weight: 500;
        border-radius: 6px;
        padding: 4px 10px;
        cursor: pointer;
        transition: all 0.16s ease;

        &:hover {
          color: var(--erj-ink-primary);
        }

        &.active {
          background: var(--erj-accent-soft);
          color: var(--erj-accent-hover);
          font-weight: 600;
        }
      }
    }
  }

  .generating-card {
    background: var(--erj-surface);
    border: 1px solid var(--erj-accent-border);
    border-radius: 14px;
    padding: 18px 22px;
    display: flex;
    align-items: center;
    gap: 18px;
    box-shadow: 0 4px 14px rgba(37, 99, 235, 0.06);

    .equalizer-animation {
      display: flex;
      align-items: center;
      gap: 4px;
      height: 32px;
      flex-shrink: 0;

      .eq-bar {
        width: 4px;
        background: var(--erj-accent);
        border-radius: 2px;
        animation: eqPulse 1s ease-in-out infinite alternate;

        &.bar-1 { height: 14px; animation-delay: 0.1s; }
        &.bar-2 { height: 26px; animation-delay: 0.3s; }
        &.bar-3 { height: 32px; animation-delay: 0.2s; }
        &.bar-4 { height: 20px; animation-delay: 0.4s; }
        &.bar-5 { height: 16px; animation-delay: 0.15s; }
      }
    }

    .generating-info {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      flex: 1;

      .generating-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-family: var(--erj-font-mono);
        font-variant-numeric: tabular-nums;
        font-size: 14px;
        font-weight: 600;
        color: var(--erj-accent);

        .spinner {
          font-size: 15px;
        }
      }

      .generating-preview {
        margin: 2px 0 0;
        font-size: 13px;
        color: var(--erj-ink-secondary);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .generating-tip {
        margin: 0;
        font-size: 12px;
        color: var(--erj-ink-muted);
      }
    }
  }

  .tasks-container {
    display: flex;
    flex-direction: column;
    gap: 16px;

    .task-card {
      background: var(--erj-surface);
      border: 1px solid var(--erj-border);
      border-radius: 14px;
      padding: 18px 22px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: var(--erj-shadow-card);
      transition: all 0.2s var(--erj-ease-spring);

      &:hover {
        border-color: var(--erj-border-strong);
        box-shadow: var(--erj-shadow-card-hover);
      }

      &.status-failed {
        border-color: #fecaca;
        background: var(--erj-coral-soft);
      }

      .card-header {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;

        .type-tag {
          display: inline-flex;
          align-items: center;
          font-size: 12px;
          font-weight: 600;
          padding: 3px 9px;
          border-radius: 6px;
          line-height: 1.2;

          &.tts-tag {
            background: var(--erj-accent-soft);
            color: var(--erj-accent);
          }

          &.stt-tag {
            background: var(--erj-mint-soft);
            color: var(--erj-mint);
          }
        }

        .meta-summary-line {
          font-size: 13px;
          color: var(--erj-ink-muted);
          font-variant-numeric: tabular-nums;
        }

        .header-inline-actions {
          margin-left: auto;
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
      }

      .card-content {
        .content-text {
          margin: 0;
          font-size: 14px;
          line-height: 1.65;
          color: var(--erj-ink-primary);
          word-break: break-word;
        }
      }

      .card-player-row {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 2px;

        .player-host {
          flex: 1;
          min-width: 0;
        }

        .card-inline-actions {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
      }

      .card-fallback-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
      }

      .icon-action-btn {
        width: 28px;
        height: 28px;
        border: none;
        background: transparent;
        color: var(--erj-ink-secondary);
        font-size: 15px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 7px;
        transition: color 0.16s ease, background-color 0.16s ease;

        &:hover {
          color: var(--erj-ink-primary);
          background: var(--erj-surface-subtle);
        }
      }

      .card-error {
        display: flex;
        align-items: center;
        gap: 8px;
        background: var(--erj-coral-soft);
        border: 1px solid #fecaca;
        color: #991b1b;
        padding: 10px 14px;
        border-radius: var(--erj-radius-sm);
        font-size: 13px;

        .err-icon {
          font-size: 16px;
          color: var(--erj-error);
        }
      }
    }
  }

  .empty-state {
    text-align: center;
    padding: 60px 20px;
    background: var(--erj-surface);
    border: 1px dashed var(--erj-border-strong);
    border-radius: var(--erj-radius-xl);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;

    .empty-icon-circle {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: var(--erj-accent-soft);
      border: 1px solid var(--erj-accent-border);
      color: var(--erj-accent);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
    }

    .empty-title {
      font-family: var(--erj-font-display);
      font-size: 18px;
      font-weight: 600;
      color: var(--erj-ink-primary);
      margin: 0;
    }

    .empty-desc {
      font-size: 14px;
      color: var(--erj-ink-muted);
      max-width: 440px;
      margin: 0;
    }

    .preset-suggestions {
      margin-top: 14px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;

      .suggest-label {
        font-size: 12px;
        color: var(--erj-ink-subtle);
      }

      .pills-grid {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
        max-width: 620px;

        .preset-pill {
          border: 1px solid var(--erj-border);
          background: var(--erj-surface-subtle);
          border-radius: var(--erj-radius-full);
          padding: 6px 14px;
          font-size: 13px;
          color: var(--erj-ink-secondary);
          cursor: pointer;
          transition: all 0.2s var(--erj-ease-spring);

          &:hover {
            border-color: var(--erj-accent-border);
            background: var(--erj-accent-soft);
            color: var(--erj-accent);
            box-shadow: 0 2px 6px rgba(37, 99, 235, 0.1);
          }
        }
      }
    }
  }
}

@keyframes eqPulse {
  0% { transform: scaleY(0.4); }
  100% { transform: scaleY(1.2); }
}

@keyframes voice-lucide-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
