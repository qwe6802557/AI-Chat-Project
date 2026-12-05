<template>
  <div
    :data-role-card="role.id"
    class="role-card-item"
    :class="{ 'is-default': role.isDefault, 'is-team': role.isTeam }"
  >
    <div class="role-card-main">
      <div class="role-icon-box" :class="{ 'is-team-icon': role.isTeam }">
        <TeamOutlined v-if="role.isTeam" class="role-svg-icon" />
        <RobotOutlined v-else class="role-svg-icon" />
      </div>

      <div class="role-content-col">
        <div class="role-title-row">
          <span class="role-name">{{ role.name }}</span>
          <span v-if="role.isDefault" class="role-pill pill-accent">默认助理</span>
          <span v-if="role.isTeam" class="role-pill pill-accent">Swarm 协同</span>
          <span
            v-if="collapsedDuplicates > 0"
            class="role-pill pill-slate mono-pill"
            :title="`已自动归并 ${collapsedDuplicates} 条同配置历史迁移角色`"
          >
            已归并 {{ collapsedDuplicates + 1 }} 项
          </span>
          <span v-else-if="isMigrated" class="role-pill pill-slate">自动迁移</span>

          <span v-if="role.boundModelId" class="role-pill pill-slate mono-pill">
            {{ role.boundModelId }}
          </span>
          <span v-else class="role-pill pill-amber">跟随系统默认模型</span>

          <a-tooltip
            v-if="role.knowledgeBaseIds && role.knowledgeBaseIds.length > 0"
            :title="knowledgeBaseTooltip"
          >
            <span class="role-pill pill-mint">
              <BookOutlined />
              <span>知识库 ({{ role.knowledgeBaseIds.length }})</span>
            </span>
          </a-tooltip>

          <a-tooltip
            v-if="role.enabledTools && role.enabledTools.length > 0"
            :title="toolsTooltip"
          >
            <span class="role-pill pill-accent">
              <ToolOutlined />
              <span>工具 ({{ role.enabledTools.length }})</span>
            </span>
          </a-tooltip>
        </div>

        <p class="role-desc">{{ role.description || '暂无描述' }}</p>

        <div v-if="role.systemPrompt" class="prompt-preview-box">
          <span class="prompt-label">人设 Prompt：</span>
          <span class="prompt-text">{{ role.systemPrompt }}</span>
        </div>
      </div>

      <div class="role-actions-col">
        <button
          type="button"
          class="card-action-btn"
          @click="emit('edit', role)"
        >
          <EditOutlined />
          <span>编辑</span>
        </button>

        <a-popconfirm
          v-if="!role.isDefault"
          title="确定删除此角色吗？关联的通道将重置为人设未绑定。"
          ok-text="确认删除"
          cancel-text="取消"
          @confirm="emit('delete', role.id)"
        >
          <button type="button" class="card-action-btn is-danger">
            <DeleteOutlined />
            <span>删除</span>
          </button>
        </a-popconfirm>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  BookOutlined,
  DeleteOutlined,
  EditOutlined,
  RobotOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons-vue'
import type { AgentRole } from '@/api/channel'

defineOptions({
  name: 'AgentRoleCard',
})

withDefaults(
  defineProps<{
    role: AgentRole
    isMigrated?: boolean
    collapsedDuplicates?: number
    knowledgeBaseTooltip?: string
    toolsTooltip?: string
  }>(),
  {
    isMigrated: false,
    collapsedDuplicates: 0,
    knowledgeBaseTooltip: '',
    toolsTooltip: '',
  },
)

const emit = defineEmits<{
  edit: [role: AgentRole]
  delete: [roleId: string]
}>()
</script>

<style scoped lang="scss">
.role-card-item {
  border: 1px solid var(--erj-border, #e2e8f0);
  border-radius: 12px;
  background: var(--erj-surface, #ffffff);
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
  overflow: hidden;
  flex-shrink: 0;

  &:hover {
    border-color: #cbd5e1;
    background: #fcfdff;
  }

  &.is-default {
    border-color: #bfdbfe;
    background: #f8fbff;
  }
}

.role-card-main {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
}

.role-icon-box {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--erj-surface-subtle, #f1f5f9);
  color: #475569;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  &.is-team-icon {
    background: var(--erj-accent-soft, #eff6ff);
    color: var(--erj-accent, #2563eb);
  }
}

.role-svg-icon {
  font-size: 16px;
}

.role-content-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.role-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.role-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--erj-ink-primary, #0f172a);
}

.role-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  padding: 0 7px;
  border-radius: 999px;
  white-space: nowrap;

  &.mono-pill {
    font-family: var(--erj-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    font-size: 10.5px;
  }

  &.pill-accent {
    background: #eff6ff;
    color: #1d4ed8;
    border: 1px solid #bfdbfe;
  }

  &.pill-slate {
    background: #f1f5f9;
    color: #475569;
    border: 1px solid #e2e8f0;
  }

  &.pill-mint {
    background: #ecfdf5;
    color: #047857;
    border: 1px solid #a7f3d0;
  }

  &.pill-amber {
    background: #fffbeb;
    color: #b45309;
    border: 1px solid #fde68a;
  }
}

.role-desc {
  margin: 0;
  font-size: 12px;
  color: var(--erj-ink-muted, #64748b);
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.prompt-preview-box {
  display: flex;
  align-items: baseline;
  gap: 4px;
  padding: 6px 9px;
  border-radius: 7px;
  background: var(--erj-canvas, #f8fafc);
  border: 1px solid var(--erj-border, #e2e8f0);
  font-size: 11.5px;
  line-height: 1.45;
}

.prompt-label {
  color: #475569;
  font-weight: 600;
  flex-shrink: 0;
}

.prompt-text {
  color: var(--erj-ink-muted, #64748b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.role-actions-col {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.card-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 27px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--erj-border, #e2e8f0);
  background: var(--erj-surface, #ffffff);
  color: #334155;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.14s ease;

  &:hover {
    border-color: var(--erj-accent, #2563eb);
    color: var(--erj-accent, #2563eb);
    background: #eff6ff;
  }

  &.is-danger {
    color: #b91c1c;

    &:hover {
      border-color: #fca5a5;
      color: #dc2626;
      background: #fef2f2;
    }
  }
}
</style>
