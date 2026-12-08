<template>
  <div class="voice-task-stream">
    <!-- 顶部筛选胶囊与任务计数 -->
    <div class="stream-header">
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
          语音合成 TTS ({{ ttsCount }})
        </button>
        <button
          type="button"
          class="filter-pill"
          :class="{ active: props.currentFilter === 'stt' }"
          @click="emit('filter-change', 'stt')"
        >
          语音识别 STT ({{ sttCount }})
        </button>
      </div>
    </div>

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
          <LoadingOutlined class="spinner" />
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
          <div class="left-badges">
            <span v-if="task.type === 'tts'" class="type-tag tts-tag">
              <SoundOutlined />
              <span>语音合成</span>
            </span>
            <span v-else class="type-tag stt-tag">
              <AudioOutlined />
              <span>语音识别</span>
            </span>

            <span class="model-tag">{{ task.model }}</span>
            <span v-if="task.voiceId" class="param-tag">音色: {{ task.voiceId }}</span>
            <span v-if="task.speed && task.speed !== 1" class="param-tag">{{ task.speed }}x</span>
            <span v-if="task.duration" class="param-tag duration-tag">{{ task.duration.toFixed(1) }}s</span>
          </div>

          <div class="right-info">
            <span class="time-str">{{ formatDateTime(task.createdAt) }}</span>
          </div>
        </div>

        <!-- 文本内容区域 -->
        <div class="card-content">
          <div class="text-box">
            <p class="content-text">{{ task.text || '(无文字内容)' }}</p>
          </div>
        </div>

        <!-- 音频播放器区域 -->
        <div v-if="task.status === 'success' && task.audioUrl" class="card-player">
          <VoiceAudioPlayer
            :src="task.audioUrl"
            :duration="task.duration"
            :title="task.text.slice(0, 20)"
          />
        </div>

        <!-- 失败提示 -->
        <div v-else-if="task.status === 'failed'" class="card-error">
          <ExclamationCircleOutlined class="err-icon" />
          <span>任务处理失败：{{ task.errorMessage || '未知异常，已自动为您返还积分' }}</span>
        </div>

        <!-- 底部快捷动作行 -->
        <div class="card-footer">
          <button
            type="button"
            class="card-action-btn"
            @click="handleCopyText(task.text)"
            title="复制文本"
          >
            <CopyOutlined />
            <span>复制文本</span>
          </button>

          <button
            v-if="task.type === 'tts'"
            type="button"
            class="card-action-btn reuse-btn"
            @click="emit('reuse', task)"
            title="复用此条配置"
          >
            <RedoOutlined />
            <span>复用参数</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 空状态提示 -->
    <div v-else-if="!props.isGenerating" class="empty-state">
      <div class="empty-icon-circle">
        <CustomerServiceOutlined />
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
import {
  SoundOutlined,
  AudioOutlined,
  LoadingOutlined,
  CopyOutlined,
  RedoOutlined,
  CustomerServiceOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons-vue'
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
  max-width: 860px;
  margin: 0 auto;
  padding: 24px 16px 40px;
  display: flex;
  flex-direction: column;
  gap: 20px;

  .stream-header {
    display: flex;
    align-items: center;
    justify-content: space-between;

    .filter-pills {
      display: flex;
      gap: 8px;

      .filter-pill {
        border: 1px solid var(--erj-border);
        background: var(--erj-surface);
        color: var(--erj-ink-secondary);
        font-family: var(--erj-font-body);
        font-variant-numeric: tabular-nums;
        font-size: 13px;
        font-weight: 500;
        border-radius: var(--erj-radius-full);
        padding: 5px 14px;
        cursor: pointer;
        transition: all 0.2s var(--erj-ease-spring);

        &:hover {
          border-color: var(--erj-accent-border);
          color: var(--erj-accent);
        }

        &.active {
          background: var(--erj-accent);
          color: var(--erj-surface);
          border-color: var(--erj-accent);
          box-shadow: 0 2px 6px rgba(37, 99, 235, 0.22);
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
      padding: 18px 20px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
      transition: all 0.2s var(--erj-ease-spring);

      &:hover {
        border-color: var(--erj-border-strong);
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.06);
      }

      &.status-failed {
        border-color: #fecaca;
        background: var(--erj-coral-soft);
      }

      .card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;

        .left-badges {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;

          .type-tag {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 12px;
            font-weight: 600;
            padding: 3px 8px;
            border-radius: 6px;

            &.tts-tag {
              background: var(--erj-accent-soft);
              border: 1px solid var(--erj-accent-border);
              color: var(--erj-accent);
            }

            &.stt-tag {
              background: var(--erj-mint-soft);
              border: 1px solid #a7f3d0;
              color: var(--erj-mint-ink);
            }
          }

          .model-tag {
            font-size: 11px;
            font-family: var(--erj-font-mono);
            color: var(--erj-ink-secondary);
            background: var(--erj-surface-subtle);
            border: 1px solid var(--erj-border);
            padding: 2px 8px;
            border-radius: 6px;
          }

          .param-tag {
            font-family: var(--erj-font-mono);
            font-variant-numeric: tabular-nums;
            font-size: 11px;
            color: var(--erj-ink-muted);
            background: var(--erj-surface-subtle);
            border: 1px solid var(--erj-border);
            padding: 2px 6px;
            border-radius: 4px;
          }
        }

        .time-str {
          font-family: var(--erj-font-mono);
          font-variant-numeric: tabular-nums;
          font-size: 12px;
          color: var(--erj-ink-subtle);
        }
      }

      .card-content {
        .text-box {
          background: var(--erj-surface-subtle);
          border-left: 3px solid var(--erj-accent);
          padding: 10px 14px;
          border-radius: 0 var(--erj-radius-sm) var(--erj-radius-sm) 0;

          .content-text {
            margin: 0;
            font-size: 14px;
            line-height: 1.6;
            color: var(--erj-ink-primary);
            word-break: break-word;
          }
        }
      }

      .card-player {
        margin-top: 2px;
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

      .card-footer {
        display: flex;
        align-items: center;
        gap: 12px;
        padding-top: 8px;
        border-top: 1px solid var(--erj-border);

        .card-action-btn {
          border: none;
          background: transparent;
          color: var(--erj-ink-muted);
          font-size: 12px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 4px 8px;
          border-radius: 6px;
          transition: all 0.2s ease;

          &:hover {
            color: var(--erj-accent);
            background: var(--erj-accent-soft);
          }

          &.reuse-btn:hover {
            color: var(--erj-mint-ink);
            background: var(--erj-mint-soft);
          }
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
</style>
