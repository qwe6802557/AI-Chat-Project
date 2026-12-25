import { h, ref } from 'vue'
import type { Router } from 'vue-router'
import { Button, message, notification } from 'ant-design-vue'
import {
  listCloudNotesNotebooks,
  pushToCloudNotes,
  type CloudNotesNotebookOption,
  type CloudNotesStorageType,
} from '@/api/cloud-notes'
import type { Message } from '@/interface/conversation'

const deriveDefaultTitle = (content: string): string => {
  const firstLine = (content || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s+/, '').trim())
    .find(Boolean)
  if (!firstLine) return '来自 ERJ Chat 的笔记'
  return firstLine.length > 48 ? `${firstLine.slice(0, 48)}...` : firstLine
}

const isBindingRequiredError = (errMsg: string): boolean => {
  return (
    errMsg.includes('尚未绑定') ||
    errMsg.includes('未启用囧人云笔记') ||
    errMsg.includes('访问令牌已失效') ||
    errMsg.includes('吊销')
  )
}

/** 封装对话消息一键沉淀至囧人云笔记（随心记与正式笔记弹窗）的状态与交互逻辑 */
export function useSaveToCloudNotes(router: Router | null) {
  const savingCloudNoteMessageId = ref<string | null>(null)
  const savedCloudNoteMessageIds = ref<Record<string, true>>({})

  const noteModalOpen = ref(false)
  const noteModalSubmitting = ref(false)
  const noteModalTitle = ref('')
  const noteModalNotebookId = ref<string | undefined>(undefined)
  const noteModalNotebooks = ref<CloudNotesNotebookOption[]>([])
  const noteModalNotebooksLoading = ref(false)
  const noteModalTargetMessage = ref<Message | null>(null)

  const navigateToCloudNotesBinding = () => {
    if (router) {
      void router.push({ path: '/account', query: { tab: 'cloud-notes' } })
    } else {
      window.location.assign('/account?tab=cloud-notes')
    }
  }

  const notifyBindingGuide = (errMsg: string) => {
    const noticeKey = 'cloud-notes-binding-guide'
    notification.warning({
      key: noticeKey,
      message: '请先绑定囧人云笔记',
      description: errMsg,
      duration: 5,
      btn: () =>
        h(
          Button,
          {
            type: 'primary',
            size: 'small',
            onClick: () => {
              notification.close(noticeKey)
              navigateToCloudNotesBinding()
            },
          },
          () => '前往绑定',
        ),
    })
  }

  const handleQuickSaveToCloudNotes = async (
    msg: Message,
    storageType?: CloudNotesStorageType,
  ) => {
    if (!msg.content?.trim() || savingCloudNoteMessageId.value) return
    savingCloudNoteMessageId.value = msg.id
    try {
      const clientId =
        storageType === 'temp'
          ? `erj_msg_${msg.id}_temp`
          : `erj_msg_${msg.id}`
      const res = await pushToCloudNotes({
        target: 'quick_memo',
        content: msg.content,
        storageType,
        clientId,
        sourceMeta: {
          source: 'ERJ Chat',
          messageId: msg.id,
          model: msg.model,
        },
      })
      savedCloudNoteMessageIds.value = {
        ...savedCloudNoteMessageIds.value,
        [msg.id]: true,
      }
      const modeText =
        res.data?.storageType === 'temp' ? '临时随心记（20分钟）' : '永久随心记'
      message.success(`已存入云笔记 · ${modeText}`)
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : '存入云笔记失败'
      if (isBindingRequiredError(errMsg)) {
        notifyBindingGuide(errMsg)
      } else {
        message.error(errMsg)
      }
    } finally {
      savingCloudNoteMessageId.value = null
    }
  }

  const handleOpenSaveAsNoteModal = async (msg: Message) => {
    if (!msg.content?.trim()) return
    noteModalTargetMessage.value = msg
    noteModalTitle.value = deriveDefaultTitle(msg.content)
    noteModalNotebookId.value = undefined
    noteModalOpen.value = true
    noteModalNotebooksLoading.value = true

    try {
      const res = await listCloudNotesNotebooks()
      const list = res.data?.notebooks || []
      noteModalNotebooks.value = list
      const def = list.find((nb) => nb.isDefault) || list[0]
      if (def) {
        noteModalNotebookId.value = def.id
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : '加载云笔记笔记本失败'
      noteModalOpen.value = false
      if (isBindingRequiredError(errMsg)) {
        notifyBindingGuide(errMsg)
      } else {
        message.error(errMsg)
      }
    } finally {
      noteModalNotebooksLoading.value = false
    }
  }

  const handleConfirmSaveAsNote = async () => {
    const targetMsg = noteModalTargetMessage.value
    if (!targetMsg?.content?.trim()) return
    const cleanTitle = noteModalTitle.value.trim()
    if (!cleanTitle) {
      message.warning('请输入笔记标题')
      return
    }

    noteModalSubmitting.value = true
    try {
      const res = await pushToCloudNotes({
        target: 'note',
        title: cleanTitle,
        notebookId: noteModalNotebookId.value,
        content: targetMsg.content,
        clientId: `erj_note_${targetMsg.id}`,
        sourceMeta: {
          source: 'ERJ Chat',
          messageId: targetMsg.id,
          model: targetMsg.model,
        },
      })
      savedCloudNoteMessageIds.value = {
        ...savedCloudNoteMessageIds.value,
        [targetMsg.id]: true,
      }
      noteModalOpen.value = false
      message.success(`已存为云笔记《${res.data?.title || cleanTitle}》`)
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : '保存正式笔记失败'
      if (isBindingRequiredError(errMsg)) {
        noteModalOpen.value = false
        notifyBindingGuide(errMsg)
      } else {
        message.error(errMsg)
      }
    } finally {
      noteModalSubmitting.value = false
    }
  }

  const handleCloseSaveAsNoteModal = () => {
    if (noteModalSubmitting.value) return
    noteModalOpen.value = false
  }

  return {
    savingCloudNoteMessageId,
    savedCloudNoteMessageIds,
    noteModalOpen,
    noteModalSubmitting,
    noteModalTitle,
    noteModalNotebookId,
    noteModalNotebooks,
    noteModalNotebooksLoading,
    handleQuickSaveToCloudNotes,
    handleOpenSaveAsNoteModal,
    handleConfirmSaveAsNote,
    handleCloseSaveAsNoteModal,
  }
}
