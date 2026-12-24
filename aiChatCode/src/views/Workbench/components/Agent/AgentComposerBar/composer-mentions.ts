import { computed, ref, watch, type Ref } from 'vue'
import {
  BookOpen,
  Braces,
  ChevronsDownUp,
  ClipboardList,
  Database,
  FileCode2,
  FileText,
  Folder,
  GitCompare,
  Globe,
  Image as ImageIcon,
  MessageSquare,
  Palette,
  ShieldCheck,
  SquareTerminal,
  Terminal,
  Wrench,
} from 'lucide-vue-next'
import type {
  ContextMentionPayload,
  WorkspaceSymbolMatch,
} from '../../../../../../electron/ipc/protocol'
import { useAgentTaskStore } from '@/stores/agentTask'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useDiffReviewStore } from '@/stores/diffReview'
import { useEcosystemStore } from '@/stores/ecosystem'
import { useTerminalStore } from '@/stores/terminal'
import { BUILTIN_SLASH_SKILLS, type SlashSkillItem } from '@/stores/workbenchLayout'
import { useWorkspaceStore } from '@/stores/workspace'
import { isWorkspaceImagePath } from '@/utils/image-attachment'

export interface MentionOptionItem extends ContextMentionPayload {
  hint?: string
}

export interface UnifiedSlashOption extends SlashSkillItem {
  source: 'builtin' | 'skill'
  skillName?: string
}

export interface CaretTriggerToken {
  start: number
  end: number
  query: string
}

/**
 * 按技能/内置指令语义解析左侧线性图标
 */
export function resolveSlashIcon(skill: UnifiedSlashOption) {
  const key = skill.command.replace(/^\//, '').toLowerCase()
  if (key === 'compact') return ChevronsDownUp
  if (key === 'plan') return ClipboardList
  if (key === 'review-diff') return GitCompare
  if (key === 'fix-tests') return Wrench
  if (key === 'security-audit') return ShieldCheck
  if (key.includes('chrome') || key.includes('browser') || key.includes('devtools')) return Globe
  if (key.includes('design') || key.includes('taste') || key.includes('stitch')) return Palette
  if (key.includes('grill') || key.includes('chat')) return MessageSquare
  if (key.includes('note') || key.includes('read') || key.includes('save')) return FileText
  if (key.includes('guideline') || key.includes('audit') || key.includes('karpathy')) return BookOpen
  return Terminal
}

export function formatSlashName(command: string): string {
  return command.replace(/^\//, '')
}

export function resolveMentionIcon(item: MentionOptionItem) {
  switch (item.kind) {
    case 'diff':
      return GitCompare
    case 'terminal':
      return SquareTerminal
    case 'folder':
      return Folder
    case 'symbol':
      return Braces
    case 'mcp-resource':
      return Database
    case 'kb':
      return item.value.startsWith('kbdoc:') ? FileText : Database
    default:
      return isWorkspaceImagePath(item.value) ? ImageIcon : FileCode2
  }
}

export function formatMentionName(item: MentionOptionItem): string {
  if (item.kind === 'diff') return 'diff'
  if (item.kind === 'terminal') return 'terminal'
  if (item.kind === 'symbol') return item.label.replace(/^@symbol:/, '')
  if (item.kind === 'mcp-resource') return item.label.replace(/^@mcp:/, '')
  if (item.kind === 'kb') return item.label.replace(/^KB:/i, '').replace(/^@kb:/i, '')
  if (item.kind === 'folder') {
    const clean = item.value.replace(/\\/g, '/').replace(/\/+$/, '')
    return clean.split('/').pop() || clean
  }
  const clean = item.value.replace(/\\/g, '/')
  return clean.split('/').pop() || clean
}

export function formatMentionDesc(item: MentionOptionItem): string {
  if (item.hint) return item.hint
  if (item.kind === 'folder') {
    const clean = item.value.replace(/\\/g, '/').replace(/\/+$/, '')
    return clean ? `${clean}/` : ''
  }
  if (item.kind === 'file') {
    return item.value.replace(/\\/g, '/')
  }
  return ''
}

/**
 * 输入舱 `/` 技能指令与 `@` 多维上下文引用联想逻辑
 */
export function useComposerMentions(params: {
  draft: Ref<string>
  caretIndex: Ref<number | null>
  contextMentions: Ref<ContextMentionPayload[]>
  popoverDismissed: Ref<boolean>
}) {
  const { draft, caretIndex, contextMentions, popoverDismissed } = params
  const agentStore = useAgentTaskStore()
  const cloudSyncStore = useCloudSyncStore()
  const workspaceStore = useWorkspaceStore()
  const diffStore = useDiffReviewStore()
  const ecosystemStore = useEcosystemStore()
  const terminalStore = useTerminalStore()

  const symbolMatches = ref<WorkspaceSymbolMatch[]>([])
  let symbolSearchTimer: ReturnType<typeof setTimeout> | null = null

  const getEffectiveCaret = (): number => {
    const len = draft.value.length
    if (caretIndex.value === null) return len
    return Math.max(0, Math.min(caretIndex.value, len))
  }

  const activeSlashToken = computed<CaretTriggerToken | null>(() => {
    const caret = getEffectiveCaret()
    const before = draft.value.slice(0, caret)
    const match = before.match(/(?:^|[^A-Za-z0-9._~:\\/-])(\/[^\s/]*)$/)
    if (!match) return null
    const tokenText = match[1]
    const start = before.length - tokenText.length
    const after = draft.value.slice(caret)
    const tailMatch = after.match(/^[^\s/，。；;!?！？)）]*/)
    const end = caret + (tailMatch ? tailMatch[0].length : 0)
    return {
      start,
      end,
      query: tokenText.toLowerCase(),
    }
  })

  const activeSlashQuery = computed(() => activeSlashToken.value?.query ?? null)

  const builtinSlashOptions = computed<UnifiedSlashOption[]>(() =>
    BUILTIN_SLASH_SKILLS.map((item) => ({
      ...item,
      source: 'builtin',
    })),
  )

  const discoveredSlashOptions = computed<UnifiedSlashOption[]>(() =>
    ecosystemStore.workspaceSkills
      .filter((skill) =>
        agentStore.isActiveSessionStandalone ? skill.scope === 'global' : true,
      )
      .map((skill) => ({
        command: `/${skill.name}`,
        title: skill.scope === 'workspace' ? '工作区技能' : '全局技能',
        description: skill.description,
        template: `/${skill.name} `,
        recommendedMode: skill.mode,
        source: 'skill',
        skillName: skill.name,
      })),
  )

  const slashMatches = computed<UnifiedSlashOption[]>(() => {
    if (activeSlashQuery.value === null) return []
    const keyword = activeSlashQuery.value.slice(1)
    const merged = [...discoveredSlashOptions.value, ...builtinSlashOptions.value]
    if (!keyword) return merged

    const scored: Array<{ item: UnifiedSlashOption; score: number }> = []
    for (const item of merged) {
      const name = item.command.slice(1).toLowerCase()
      const title = item.title.toLowerCase()
      const desc = item.description.toLowerCase()
      let score = 0
      if (name === keyword) score = 400
      else if (name.startsWith(keyword)) score = 300
      else if (name.includes(keyword)) score = 200
      else if (title.includes(keyword) || desc.includes(keyword)) score = 100
      if (score > 0) {
        scored.push({ item, score: score + (item.source === 'skill' ? 10 : 0) })
      }
    }
    scored.sort((a, b) => b.score - a.score || a.item.command.localeCompare(b.item.command))
    return scored.map((entry) => entry.item)
  })

  const isSlashPrefixMatch = (skill: UnifiedSlashOption): boolean => {
    const q = activeSlashQuery.value
    if (!q || q.length <= 1) return false
    return skill.command.slice(1).toLowerCase().startsWith(q.slice(1))
  }

  const visibleSlashMatches = computed(() =>
    popoverDismissed.value ? [] : slashMatches.value,
  )

  const activeMentionToken = computed<CaretTriggerToken | null>(() => {
    const caret = getEffectiveCaret()
    const before = draft.value.slice(0, caret)
    const match = before.match(/(?:^|[^A-Za-z0-9._-])@([^\s@]*)$/)
    if (!match) return null
    const query = match[1]
    const start = before.length - query.length - 1
    const after = draft.value.slice(caret)
    const tailMatch = after.match(/^[^\s@，。；;!?！？)）]*/)
    const end = caret + (tailMatch ? tailMatch[0].length : 0)
    return {
      start,
      end,
      query,
    }
  })

  const activeMentionQuery = computed(() => activeMentionToken.value?.query ?? null)

  watch(activeMentionQuery, (query) => {
    if (query !== null && cloudSyncStore.knowledgeBases.length === 0) {
      void cloudSyncStore.loadKnowledgeBases().catch(() => undefined)
    }
    if (symbolSearchTimer) {
      clearTimeout(symbolSearchTimer)
      symbolSearchTimer = null
    }
    if (query === null || agentStore.isActiveSessionStandalone || !workspaceStore.workspaceRoot) {
      symbolMatches.value = []
      return
    }
    const lower = query.toLowerCase()
    const isExplicitSymbol = lower.startsWith('symbol:')
    const symKeyword = isExplicitSymbol ? query.slice(7).trim() : query.trim()
    if (!isExplicitSymbol && symKeyword.length < 2) {
      symbolMatches.value = []
      return
    }
    symbolSearchTimer = setTimeout(() => {
      void workspaceStore
        .searchWorkspaceSymbols(symKeyword)
        .then((res) => {
          symbolMatches.value = res.slice(0, 5)
        })
        .catch(() => {
          symbolMatches.value = []
        })
    }, 160)
  })

  const mentionOptions = computed<MentionOptionItem[]>(() => {
    if (activeMentionQuery.value === null) return []
    const raw = activeMentionQuery.value.trim()
    const q = raw.toLowerCase()
    const alreadyPicked = new Set(
      contextMentions.value.map((item) => `${item.kind}:${item.value}`),
    )
    const list: MentionOptionItem[] = []
    const hasProjectContext =
      !agentStore.isActiveSessionStandalone && Boolean(workspaceStore.workspaceRoot)

    if (hasProjectContext && (!q || 'diff'.includes(q)) && !alreadyPicked.has('diff:working-tree')) {
      const diffSummary = diffStore.changedFiles
        .map((f) => `${f.relativePath} (+${f.additions}/-${f.deletions})`)
        .join('\n')
      list.push({
        kind: 'diff',
        label: '@diff',
        value: 'working-tree',
        hint:
          diffStore.changedFiles.length > 0
            ? `${diffStore.changedFiles.length} 个未提交变更`
            : '引用当前 Git 工作树差异',
        inlineContent: diffSummary || undefined,
      })
    }
    if ((!q || 'terminal'.includes(q)) && !alreadyPicked.has('terminal:recent')) {
      list.push({
        kind: 'terminal',
        label: '@terminal',
        value: 'recent',
        hint:
          terminalStore.recentLines.length > 0
            ? `最近 ${terminalStore.recentLines.length} 行输出`
            : '引用终端输出日志',
        inlineContent: terminalStore.getRecentTerminalSnapshot(),
      })
    }

    const folderQuery = q.startsWith('folder:') ? q.slice(7) : q
    if (hasProjectContext && !q.startsWith('symbol:')) {
      for (const dir of workspaceStore.flattenedFolders) {
        if (alreadyPicked.has(`folder:${dir}`)) continue
        if (!folderQuery || dir.toLowerCase().includes(folderQuery) || 'folder'.startsWith(q)) {
          list.push({
            kind: 'folder',
            label: `@folder:${dir}`,
            value: dir,
          })
          if (list.length >= 5 && !q.startsWith('folder:')) break
        }
      }
    }

    if (hasProjectContext) {
      for (const sym of symbolMatches.value) {
        const val = `${sym.relativePath}:${sym.line}`
        if (alreadyPicked.has(`symbol:${val}`)) continue
        list.push({
          kind: 'symbol',
          label: `@symbol:${sym.name}`,
          value: val,
          hint: `${sym.kind} · ${sym.relativePath}:${sym.line}`,
          inlineContent: sym.preview,
        })
      }
    }

    if (!q.startsWith('folder:') && !q.startsWith('symbol:')) {
      const mcpQuery = q.startsWith('mcp:') ? q.slice(4) : q
      for (const res of ecosystemStore.allMcpResources) {
        const val = `${res.serverId}::${res.uri}`
        if (alreadyPicked.has(`mcp-resource:${val}`)) continue
        const haystack =
          `${res.name} ${res.title || ''} ${res.uri} ${res.serverName} ${res.description || ''}`.toLowerCase()
        if (!mcpQuery || 'mcp'.startsWith(q) || haystack.includes(mcpQuery)) {
          list.push({
            kind: 'mcp-resource',
            label: `@mcp:${res.title || res.name}`,
            value: val,
            hint: `${res.serverName} · ${res.uri}`,
          })
        }
      }
    }

    if (!q.startsWith('folder:') && !q.startsWith('symbol:') && !q.startsWith('mcp:')) {
      const kbQuery = q.startsWith('kb:') ? q.slice(3) : q
      for (const kb of cloudSyncStore.knowledgeBases) {
        const kbVal = `kb:${kb.id}`
        if (!alreadyPicked.has(`kb:${kbVal}`)) {
          const kbHay = `${kb.name} ${kb.description || ''}`.toLowerCase()
          if (!kbQuery || 'kb'.startsWith(q) || kbHay.includes(kbQuery)) {
            list.push({
              kind: 'kb',
              label: `KB:${kb.name}`,
              value: kbVal,
              hint: `知识库 · ${kb.documentCount ?? 0} 文档`,
            })
          }
        }
        const docs = cloudSyncStore.documentsByKb[kb.id] || []
        for (const doc of docs) {
          const docVal = `kbdoc:${kb.id}::${doc.id}`
          if (alreadyPicked.has(`kb:${docVal}`)) continue
          const docLabel = doc.title || doc.fileName
          const docHay = `${kb.name} ${docLabel}`.toLowerCase()
          if (kbQuery && docHay.includes(kbQuery)) {
            list.push({
              kind: 'kb',
              label: `KB:${docLabel}`,
              value: docVal,
              hint: `${kb.name} · 文档`,
            })
          }
        }
      }
    }

    if (hasProjectContext && !q.startsWith('folder:') && !q.startsWith('symbol:')) {
      for (const file of workspaceStore.flattenedFiles) {
        if (alreadyPicked.has(`file:${file}`)) continue
        if (!q || file.toLowerCase().includes(q)) {
          list.push({
            kind: 'file',
            label: `@${file}`,
            value: file,
            hint: isWorkspaceImagePath(file) ? `视觉图片 · ${file}` : undefined,
          })
          if (list.length >= 10) break
        }
      }
    }

    return list.slice(0, 12)
  })

  const visibleMentionOptions = computed(() =>
    popoverDismissed.value ? [] : mentionOptions.value,
  )

  const disposeMentions = () => {
    if (symbolSearchTimer) {
      clearTimeout(symbolSearchTimer)
      symbolSearchTimer = null
    }
  }

  const resetMentionState = () => {
    symbolMatches.value = []
  }

  return {
    getEffectiveCaret,
    activeSlashToken,
    builtinSlashOptions,
    discoveredSlashOptions,
    visibleSlashMatches,
    isSlashPrefixMatch,
    activeMentionToken,
    visibleMentionOptions,
    disposeMentions,
    resetMentionState,
  }
}
