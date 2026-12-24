import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type {
  GitDiffScope,
  GitWorktreeMergeConflict,
  GitWorktreeMergeStrategy,
} from '../../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useTerminalStore } from '@/stores/terminal'
import {
  type SplitRightTab,
  useWorkbenchLayoutStore,
} from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import type WorktreeMergeModal from '../WorktreeMergeModal.vue'

/** 根据文件扩展名返回标签栏紧凑类型徽标 */
export function fileTypeBadge(relPath: string): { label: string; cls: string } {
  const lower = relPath.toLowerCase()
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return { label: 'TS', cls: 'ft-ts' }
  if (lower.endsWith('.vue')) return { label: 'VUE', cls: 'ft-vue' }
  if (lower.endsWith('.json')) return { label: '{}', cls: 'ft-json' }
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return { label: 'CSS', cls: 'ft-css' }
  if (lower.endsWith('.md')) return { label: 'MD', cls: 'ft-md' }
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return { label: 'JS', cls: 'ft-js' }
  }
  return { label: '·', cls: 'ft-other' }
}

/**
 * 分屏审查舞台核心逻辑
 * 统一编排多文件标签溢出滚动、真实 Git Diff / Checkpoint 审阅、Worktree 回流合并与 AI 提交拟稿
 */
export function useSplitReviewStage() {
  const workspaceStore = useWorkspaceStore()
  const diffStore = useDiffReviewStore()
  const agentStore = useAgentTaskStore()
  const terminalStore = useTerminalStore()
  const layoutStore = useWorkbenchLayoutStore()
  const cloudSyncStore = useCloudSyncStore()

  const stageRootRef = ref<HTMLElement | null>(null)
  const tabsScrollRef = ref<HTMLElement | null>(null)
  const tabsHasLeftOverflow = ref(false)
  const tabsHasRightOverflow = ref(false)
  const stageWidth = ref(680)
  const manualRightCol = ref<boolean | null>(null)
  const rightColumnOpen = ref(true)
  const isNarrowStage = computed(() => stageWidth.value < 560)
  const isCompactDeliveryBar = computed(() => stageWidth.value < 520)
  let stageResizeObserver: ResizeObserver | null = null

  const filterOpen = ref(false)
  const fileFilter = ref('')
  const commitDrawerOpen = ref(false)
  const commitMessageInput = ref('')
  const committing = ref(false)
  const generatingCommitMsg = ref(false)
  const worktreeMergeOpen = ref(false)
  const mergeModalRef = ref<InstanceType<typeof WorktreeMergeModal> | null>(null)

  const syncTabsOverflow = () => {
    const el = tabsScrollRef.value
    if (!el) return
    tabsHasLeftOverflow.value = el.scrollLeft > 2
    tabsHasRightOverflow.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
  }

  const scrollActiveTabIntoView = () => {
    const container = tabsScrollRef.value
    const activeEl = container?.querySelector<HTMLElement>('.stage-tab.active')
    if (!container || !activeEl) {
      syncTabsOverflow()
      return
    }
    const cRect = container.getBoundingClientRect()
    const aRect = activeEl.getBoundingClientRect()
    if (aRect.left < cRect.left + 14) {
      container.scrollLeft -= cRect.left + 14 - aRect.left
    } else if (aRect.right > cRect.right - 14) {
      container.scrollLeft += aRect.right - (cRect.right - 14)
    }
    syncTabsOverflow()
  }

  watch(
    isNarrowStage,
    (narrow) => {
      if (manualRightCol.value === null) {
        rightColumnOpen.value = !narrow
      }
    },
    { immediate: true },
  )

  watch(
    () => [
      workspaceStore.activeTabPath,
      layoutStore.splitCenterMode,
      workspaceStore.openTabs.length,
    ],
    () => {
      scrollActiveTabIntoView()
    },
    { flush: 'post' },
  )

  const handleTabsWheel = (e: WheelEvent) => {
    const el = tabsScrollRef.value
    if (!el || el.scrollWidth <= el.clientWidth || e.deltaY === 0) return
    el.scrollLeft += e.deltaY
    syncTabsOverflow()
    e.preventDefault()
  }

  const toggleRightColumn = () => {
    const next = !rightColumnOpen.value
    rightColumnOpen.value = next
    manualRightCol.value = next
  }

  onMounted(() => {
    const rootEl = stageRootRef.value
    if (!rootEl) return
    stageWidth.value = Math.round(rootEl.getBoundingClientRect().width) || 680
    scrollActiveTabIntoView()
    requestAnimationFrame(() => scrollActiveTabIntoView())
    if (typeof ResizeObserver !== 'undefined') {
      stageResizeObserver = new ResizeObserver((entries) => {
        let rootResized = false
        for (const entry of entries) {
          if (entry.target === rootEl && entry.contentRect.width > 0) {
            const nextWidth = Math.round(entry.contentRect.width)
            if (nextWidth !== stageWidth.value) {
              stageWidth.value = nextWidth
              rootResized = true
            }
          }
        }
        if (rootResized) {
          scrollActiveTabIntoView()
        } else {
          syncTabsOverflow()
        }
      })
      stageResizeObserver.observe(rootEl)
      if (tabsScrollRef.value) stageResizeObserver.observe(tabsScrollRef.value)
    }
  })

  onBeforeUnmount(() => {
    stageResizeObserver?.disconnect()
    stageResizeObserver = null
  })

  const activeTab = computed(() => workspaceStore.activeTab)
  const activeCommitDiff = computed(() => workspaceStore.activeCommitDiff)
  const activeCheckpointDiff = computed(() =>
    activeTab.value ? diffStore.getDiffByPath(activeTab.value.relativePath) : null,
  )
  const activeGitDiff = computed(() =>
    activeTab.value ? workspaceStore.gitFileDiffs[activeTab.value.relativePath] || null : null,
  )
  const activeResolvedDiff = computed(() => activeGitDiff.value || activeCheckpointDiff.value)
  const hasActiveDiff = computed(() => Boolean(activeResolvedDiff.value))
  const activeDiffMode = computed<'checkpoint' | 'git-working'>(() =>
    activeGitDiff.value ? 'git-working' : 'checkpoint',
  )
  const isActiveTabStaged = computed(() =>
    Boolean(
      activeTab.value &&
        (workspaceStore.gitSummary.stagedPaths || []).includes(activeTab.value.relativePath),
    ),
  )

  const displayTotalAdditions = computed(() =>
    workspaceStore.gitSummary.isGitRepo
      ? workspaceStore.gitSummary.totalAdditions ?? diffStore.totalAdditions
      : diffStore.totalAdditions,
  )

  const displayTotalDeletions = computed(() =>
    workspaceStore.gitSummary.isGitRepo
      ? workspaceStore.gitSummary.totalDeletions ?? diffStore.totalDeletions
      : diffStore.totalDeletions,
  )

  const activeRevealTarget = computed(() => {
    const reveal = workspaceStore.pendingReveal
    if (!reveal || !activeTab.value) return null
    return reveal.relativePath === activeTab.value.relativePath ? reveal : null
  })

  const stagedPaths = computed(() => workspaceStore.gitSummary.stagedPaths || [])

  const unstagedPaths = computed(() => {
    const fromGit = workspaceStore.gitSummary.unstagedPaths || []
    if (workspaceStore.gitSummary.isGitRepo) {
      return fromGit
    }
    const stagedSet = new Set(stagedPaths.value)
    const merged = new Set<string>(fromGit)
    for (const item of diffStore.changedFiles) {
      if (!stagedSet.has(item.relativePath)) {
        merged.add(item.relativePath)
      }
    }
    return Array.from(merged)
  })

  const verification = computed(() => agentStore.latestCommandVerification)

  const verificationStatusClass = computed(() => {
    const st = verification.value?.status
    if (st === 'success') return 'ok'
    if (st === 'pending_approval' || st === 'executing' || st === 'calling') return 'warn'
    if (st === 'error' || st === 'rejected') return 'err'
    return 'idle'
  })

  const verificationBadgeText = computed(() => {
    const st = verification.value?.status
    if (st === 'success') return '通过'
    if (st === 'pending_approval') return '待授权'
    if (st === 'executing' || st === 'calling') return '运行中'
    if (st === 'error' || st === 'rejected') return '未通过'
    return '就绪'
  })

  const verificationDetailText = computed(() => {
    const v = verification.value
    if (!v) return ''
    const dur = v.durationMs !== undefined && v.durationMs > 0 ? ` · ${v.durationMs}ms` : ''
    return `${v.outputPreview || v.command}${dur}`
  })

  const switchRightTab = (tab: SplitRightTab) => {
    layoutStore.splitRightTab = tab
    if (tab === 'history') {
      void workspaceStore.refreshGitLog().catch(() => undefined)
    }
  }

  watch(
    () => workspaceStore.workspaceRoot,
    () => {
      if (layoutStore.splitRightTab === 'history') {
        void workspaceStore.refreshGitLog().catch(() => undefined)
      }
    },
  )

  watch(
    () => [
      workspaceStore.activeTabPath,
      workspaceStore.activeCommitDiff,
      workspaceStore.pendingReveal?.seq,
    ],
    () => {
      if (cloudSyncStore.activeKnowledgePreview) {
        cloudSyncStore.clearKnowledgePreview()
      }
    },
  )

  const toggleFilterBox = () => {
    if (!rightColumnOpen.value || layoutStore.splitRightTab !== 'changes') {
      rightColumnOpen.value = true
      manualRightCol.value = true
      layoutStore.splitRightTab = 'changes'
      filterOpen.value = true
      return
    }
    filterOpen.value = !filterOpen.value
    if (!filterOpen.value) fileFilter.value = ''
  }

  const selectEditorTab = (relPath: string) => {
    cloudSyncStore.clearKnowledgePreview()
    workspaceStore.clearActiveCommitDiff()
    layoutStore.splitCenterMode = 'editor'
    workspaceStore.activeTabPath = relPath
  }

  const openChangedPath = async (relPath: string, scope: GitDiffScope = 'head') => {
    cloudSyncStore.clearKnowledgePreview()
    layoutStore.splitCenterMode = 'editor'
    try {
      if (workspaceStore.gitSummary.isGitRepo) {
        await workspaceStore.openGitChangedFile(relPath, scope)
        return
      }
      const hasDiff = Boolean(diffStore.getDiffByPath(relPath))
      await workspaceStore.openFile(relPath, hasDiff ? 'diff' : 'code')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '打开变更文件失败')
    }
  }

  const toggleActiveTabMode = () => {
    if (!activeTab.value) return
    workspaceStore.setTabViewMode(
      activeTab.value.relativePath,
      activeTab.value.viewMode === 'diff' ? 'code' : 'diff',
    )
  }

  /** 保存当前活动标签文件并在 Git 仓库中同步刷新工作区 Diff */
  const handleSave = async () => {
    if (!activeTab.value) return
    const relPath = activeTab.value.relativePath
    try {
      await workspaceStore.saveTab(relPath)
      if (workspaceStore.gitSummary.isGitRepo && workspaceStore.gitSummary.fileStatuses[relPath]) {
        await workspaceStore.loadGitFileDiff(relPath, 'head').catch(() => undefined)
      }
      message.success(`已保存 ${activeTab.value.name}`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存文件失败')
    }
  }

  const handleAcceptFile = async () => {
    if (!activeTab.value) return
    try {
      if (activeTab.value.isDirty) {
        await workspaceStore.saveTab(activeTab.value.relativePath)
      }
      diffStore.acceptFileDiff(activeTab.value.relativePath)
      message.success(`已接受 ${activeTab.value.name} 的改动`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存并接受改动失败')
    }
  }

  const handleRevertFile = async () => {
    if (!activeTab.value) return
    try {
      await diffStore.revertFile(activeTab.value.relativePath)
      message.success(`已撤回 ${activeTab.value.name} 的改动`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '撤回失败')
    }
  }

  const handleRevertTurn = async () => {
    try {
      await diffStore.revertTurn()
      message.success('已通过 Checkpoint 回滚整轮改动')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '回滚失败')
    }
  }

  const handleStage = async (paths: string[], stage: boolean): Promise<boolean> => {
    try {
      await workspaceStore.stageFiles(paths, stage)
      if (activeTab.value && paths.includes(activeTab.value.relativePath)) {
        await workspaceStore
          .loadGitFileDiff(activeTab.value.relativePath, stage ? 'staged' : 'unstaged')
          .catch(() => undefined)
      }
      return true
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Git 暂存操作失败')
      return false
    }
  }

  const handleDiscard = async (paths: string[]) => {
    try {
      await workspaceStore.discardFiles(paths)
      message.success(`已丢弃 ${paths.length} 个文件的未提交修改`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '丢弃修改失败')
    }
  }

  const handleRefreshHistory = async () => {
    try {
      await workspaceStore.refreshGitLog()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '刷新提交历史失败')
    }
  }

  const handleSelectCommitFile = async (hash: string, relativePath: string) => {
    layoutStore.splitCenterMode = 'editor'
    try {
      await workspaceStore.openCommitFileDiff(hash, relativePath)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载历史提交差异失败')
    }
  }

  const handleGitFetch = async () => {
    try {
      const res = await workspaceStore.fetchGitRemote()
      message.success(res.output || '远端引用已同步')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '远端同步失败')
    }
  }

  const handleGitPull = async () => {
    try {
      const res = await workspaceStore.pullGitRemote()
      message.success(res.output || '拉取成功')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '拉取失败')
    }
  }

  const handleGitPush = async () => {
    try {
      const res = await workspaceStore.pushGitRemote()
      message.success(res.output || '推送成功')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '推送失败')
    }
  }

  const openWorktreeMergeModal = async () => {
    await workspaceStore.refreshGitBranches().catch(() => undefined)
    worktreeMergeOpen.value = true
  }

  /** 执行隔离 Worktree 回流合并；遇到冲突时回传结构化冲突清单 */
  const handleWorktreeMerge = async (payload: {
    worktreePath: string
    targetBranch: string
    strategy: GitWorktreeMergeStrategy
    commitMessage: string
    cleanupAfterMerge: boolean
  }) => {
    mergeModalRef.value?.setSubmitting(true)
    try {
      const res = await workspaceStore.mergeWorktreeBack(payload)
      if (!res.merged) {
        mergeModalRef.value?.setConflict(res.conflict)
        return
      }
      if (res.cleanedUp) {
        agentStore.activeWorktree = null
        await agentStore.refreshSessions()
      }
      worktreeMergeOpen.value = false
      message.success(
        res.cleanedUp
          ? `已将 ${res.sourceBranch} 合入 ${res.targetBranch} (${res.commitHash}) 并清理 Worktree`
          : `已将 ${res.sourceBranch} 合入 ${res.targetBranch} (${res.commitHash})`,
      )
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '回流合并失败'
      mergeModalRef.value?.setSubmitting(false, errMsg)
    }
  }

  const handleOpenConflictFile = async (relativePath: string) => {
    worktreeMergeOpen.value = false
    layoutStore.splitCenterMode = 'editor'
    await workspaceStore.openFile(relativePath, 'code')
  }

  const handleOpenConflictTerminal = () => {
    worktreeMergeOpen.value = false
    layoutStore.splitCenterMode = 'terminal'
  }

  /** 将 Worktree 合并冲突委派给当前会话的 Agent 模式自动同步并消解 */
  const handleDelegateConflictToAgent = (conflict: GitWorktreeMergeConflict) => {
    if (agentStore.isRunning) {
      message.warning('当前会话有任务正在执行，请等待完成后再派发冲突解决')
      return
    }
    worktreeMergeOpen.value = false
    agentStore.mode = 'agent'
    const fileListText = conflict.files.map((file) => `- ${file}`).join('\n')
    const prompt = [
      `当前隔离分支 \`${conflict.sourceBranch}\` 尝试合并回 \`${conflict.targetBranch}\` 时检测到合并冲突（主仓库已自动回滚并保持干净）。`,
      '请在当前 Worktree 工作区中执行 `git merge ' +
        conflict.targetBranch +
        '` 同步基线并逐一解决以下冲突文件，确认无冲突标记、运行必要校验后提交变更，以便随后重新执行回流合并：',
      fileListText,
    ].join('\n')
    void agentStore.startTask(prompt, conflict.files)
  }

  const handleWorktreeRemoveOnly = async (payload: { worktreePath: string }) => {
    mergeModalRef.value?.setSubmitting(true)
    try {
      await workspaceStore.removeWorktreeDirectory({
        worktreePath: payload.worktreePath,
        deleteBranch: false,
        forceRemove: true,
      })
      agentStore.activeWorktree = null
      await agentStore.refreshSessions()
      worktreeMergeOpen.value = false
      message.success('已卸载并清理 Worktree，已切回主仓库')
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '删除 Worktree 失败'
      mergeModalRef.value?.setSubmitting(false, errMsg)
    }
  }

  const handleExitWorktree = async () => {
    try {
      await agentStore.exitWorktreeToMainRepo()
      message.success('已切换回主仓库工作区')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '切回主仓库失败')
    }
  }

  /** 调用当前活动模型基于真实 Git diff 生成中文提交说明 */
  const handleGenerateCommitMsg = async () => {
    if (generatingCommitMsg.value) return
    commitDrawerOpen.value = true
    generatingCommitMsg.value = true
    try {
      const generated = await workspaceStore.generateAiCommitMessage({
        modelId: agentStore.effectiveModelId,
        byokConfig: layoutStore.byokConfig.enabled
          ? {
              enabled: true,
              baseUrl: layoutStore.byokConfig.baseUrl,
              apiKey: layoutStore.byokConfig.apiKey,
              modelId: layoutStore.byokConfig.modelId,
            }
          : undefined,
      })
      commitMessageInput.value = generated
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'AI 提交说明拟稿失败')
    } finally {
      generatingCommitMsg.value = false
    }
  }

  const toggleCommitDrawer = () => {
    commitDrawerOpen.value = !commitDrawerOpen.value
  }

  /** 提交暂存区变更（若暂存区为空但存在未暂存修改，自动全量暂存后再提交） */
  const handleCommitSubmit = async () => {
    if (!commitMessageInput.value.trim() || committing.value) return
    if (stagedPaths.value.length === 0 && unstagedPaths.value.length > 0) {
      const stagedOk = await handleStage(unstagedPaths.value, true)
      if (!stagedOk) return
    }
    committing.value = true
    try {
      const out = await workspaceStore.commitChanges(commitMessageInput.value)
      message.success(`提交成功：${out}`)
      commitMessageInput.value = ''
      commitDrawerOpen.value = false
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Git 提交失败')
    } finally {
      committing.value = false
    }
  }

  return {
    workspaceStore,
    diffStore,
    agentStore,
    terminalStore,
    layoutStore,
    cloudSyncStore,
    stageRootRef,
    tabsScrollRef,
    mergeModalRef,
    tabsHasLeftOverflow,
    tabsHasRightOverflow,
    rightColumnOpen,
    isNarrowStage,
    isCompactDeliveryBar,
    filterOpen,
    fileFilter,
    commitDrawerOpen,
    commitMessageInput,
    committing,
    generatingCommitMsg,
    worktreeMergeOpen,
    activeTab,
    activeCommitDiff,
    activeGitDiff,
    activeResolvedDiff,
    hasActiveDiff,
    activeDiffMode,
    isActiveTabStaged,
    displayTotalAdditions,
    displayTotalDeletions,
    activeRevealTarget,
    stagedPaths,
    unstagedPaths,
    verification,
    verificationStatusClass,
    verificationBadgeText,
    verificationDetailText,
    fileTypeBadge,
    syncTabsOverflow,
    handleTabsWheel,
    toggleRightColumn,
    switchRightTab,
    toggleFilterBox,
    selectEditorTab,
    openChangedPath,
    toggleActiveTabMode,
    handleSave,
    handleAcceptFile,
    handleRevertFile,
    handleRevertTurn,
    handleStage,
    handleDiscard,
    handleRefreshHistory,
    handleSelectCommitFile,
    handleGitFetch,
    handleGitPull,
    handleGitPush,
    openWorktreeMergeModal,
    handleWorktreeMerge,
    handleOpenConflictFile,
    handleOpenConflictTerminal,
    handleDelegateConflictToAgent,
    handleWorktreeRemoveOnly,
    handleExitWorktree,
    handleGenerateCommitMsg,
    toggleCommitDrawer,
    handleCommitSubmit,
  }
}
