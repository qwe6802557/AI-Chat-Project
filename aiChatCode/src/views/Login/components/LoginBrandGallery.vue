<template>
  <section class="login-gallery erj-dot-grid">
    <div class="gallery-inner">
      <div class="brand-lockup">
        <ErjBrandLogo size="md" badge="Desktop ADE" />
      </div>

      <h1 class="gallery-title">
        面向工程闭环的<br />本地 Agent 研发工作台
      </h1>
      <p class="gallery-desc">
        在本地工作区直接完成检索、精准补丁、统一 Diff 审阅与受控终端验证，云端无缝复用 ERJ 账号与透明积分账本。
      </p>

      <div class="optical-preview-card" aria-hidden="true">
        <div class="preview-head">
          <span class="preview-file mono-num">code-gateway.service.ts</span>
          <span class="preview-stats mono-num">
            <span class="st-add">+12</span>
            <span class="st-del">-4</span>
          </span>
        </div>
        <div class="preview-lines mono-num">
          <div class="p-line muted">  const hasOutput = ctx.hasPayload || ctx.toolCallCount &gt; 0</div>
          <div class="p-line del">- if (aborted) await this.creditsService.releaseChatCharge(id)</div>
          <div class="p-line add">+ if (aborted || !hasOutput) await this.creditsService.releaseChatCharge(id)</div>
        </div>
        <div class="preview-foot">
          <span class="foot-chip">Checkpoint 可回滚</span>
          <span class="foot-chip">WorkspaceGuard 沙箱</span>
          <span class="foot-chip accent">HITL 审批拦截</span>
        </div>
      </div>

      <div class="capability-list">
        <div class="capability-row">
          <span class="cap-icon"><GitCompare :size="15" :stroke-width="1.6" /></span>
          <div class="cap-copy">
            <div class="cap-title">CodeMirror 6 块级 Diff 审阅</div>
            <div class="cap-sub">每次写入自动留存基线快照，支持逐块接受或整轮一键还原</div>
          </div>
        </div>
        <div class="capability-row">
          <span class="cap-icon"><ShieldCheck :size="15" :stroke-width="1.6" /></span>
          <div class="cap-copy">
            <div class="cap-title">工作区沙箱与高危审批</div>
            <div class="cap-sub">基于 realpath 阻断路径越界，终端命令按风险分级授权</div>
          </div>
        </div>
        <div class="capability-row">
          <span class="cap-icon"><Cpu :size="15" :stroke-width="1.6" /></span>
          <div class="cap-copy">
            <div class="cap-title">独立 UtilityProcess 本地运行时</div>
            <div class="cap-sub">本地多步工具循环 + 云端统一模型路由与实时积分结算</div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Cpu, GitCompare, ShieldCheck } from 'lucide-vue-next'
import ErjBrandLogo from '@/components/ErjBrandLogo.vue'
</script>

<style scoped>
.login-gallery {
  position: relative;
  padding: 48px 56px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  border-right: 1px solid var(--erj-border);
  background-color: var(--erj-canvas);
  overflow: hidden;
}

.login-gallery::before {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--erj-canvas-skylight-strong);
  pointer-events: none;
}

.gallery-inner {
  position: relative;
  z-index: 1;
  max-width: 500px;
}

.brand-lockup {
  display: inline-flex;
  align-items: center;
  margin-bottom: 24px;
}

.gallery-title {
  margin: 0 0 12px;
  font-family: var(--erj-font-display);
  font-size: 32px;
  line-height: 1.24;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: var(--erj-ink-primary);
}

.gallery-desc {
  margin: 0 0 24px;
  color: var(--erj-ink-muted);
  font-size: 13.5px;
  line-height: 1.65;
}

.optical-preview-card {
  margin-bottom: 24px;
  border-radius: 12px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  box-shadow: var(--erj-shadow-card), var(--erj-highlight-inset);
  overflow: hidden;
}

.preview-head {
  height: 32px;
  padding: 0 12px;
  background: var(--erj-surface-code);
  border-bottom: 1px solid var(--erj-border-hairline);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
}

.preview-file {
  color: var(--erj-ink-secondary);
  font-weight: 500;
}

.preview-stats {
  display: inline-flex;
  gap: 6px;
  font-weight: 600;
}

.st-add {
  color: var(--erj-diff-add-ink);
}

.st-del {
  color: var(--erj-diff-del-ink);
}

.preview-lines {
  padding: 8px 0;
  font-size: 11px;
  line-height: 1.65;
}

.p-line {
  padding: 1px 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.p-line.muted {
  color: var(--erj-ink-muted);
}

.p-line.del {
  background: var(--erj-diff-del-bg);
  color: var(--erj-diff-del-ink);
}

.p-line.add {
  background: var(--erj-diff-add-bg);
  color: var(--erj-diff-add-ink);
}

.preview-foot {
  padding: 8px 12px;
  border-top: 1px solid var(--erj-border-hairline);
  background: var(--erj-surface);
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.foot-chip {
  font-size: 10.5px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 9999px;
  background: var(--erj-surface-subtle);
  color: var(--erj-ink-secondary);
}

.foot-chip.accent {
  background: var(--erj-accent-soft);
  color: var(--erj-link-ink);
}

.capability-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--erj-border);
}

.capability-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 2px;
  border-bottom: 1px solid var(--erj-border-hairline);
}

.cap-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--erj-surface);
  border: 1px solid var(--erj-border);
  color: var(--erj-link-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: var(--erj-shadow-subtle);
}

.cap-copy {
  min-width: 0;
}

.cap-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--erj-ink-primary);
  margin-bottom: 2px;
}

.cap-sub {
  font-size: 12px;
  color: var(--erj-ink-muted);
  line-height: 1.5;
}
</style>
