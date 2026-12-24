import { computed, ref, type Ref } from 'vue'
import { message } from 'ant-design-vue'
import type {
  LocalFilePreviewPayload,
  WorkspaceImageFilePayload,
} from '../../../../../../electron/ipc/protocol'
import { runtimeBridge } from '@/services/runtime-bridge'
import { useAgentTaskStore } from '@/stores/agentTask'
import {
  buildDraftFileFromBrowserFile,
  mergeInspectionIntoDraft,
  partitionIncomingFiles,
  validateDraftFileQuota,
  type DraftFileAttachment,
} from '@/utils/file-attachment'
import {
  processImageBlobToAttachment,
  processWorkspaceImagePayload,
  validateDraftImageQuota,
  type DraftImageAttachment,
} from '@/utils/image-attachment'
import { parseErjClipboardPayload } from '@/utils/message-clipboard'
import type { LightboxImageItem } from '../MessageImageGallery.vue'

/**
 * 输入舱图片/通用文件草稿管理：处理拖拽、剪贴板粘贴、文件选择、工作区图片拉取与预览弹窗
 */
export function useComposerAttachments(textareaRef: Ref<HTMLTextAreaElement | null>) {
  const agentStore = useAgentTaskStore()

  const draftImages = ref<DraftImageAttachment[]>([])
  const draftFiles = ref<DraftFileAttachment[]>([])
  const draftPreviewOpen = ref(false)
  const draftPreviewLoading = ref(false)
  const draftPreviewError = ref('')
  const draftPreviewPayload = ref<LocalFilePreviewPayload | null>(null)
  const draftPreviewTarget = ref<DraftFileAttachment | null>(null)
  const isDragOver = ref(false)
  let dragDepth = 0
  const composerLightboxOpen = ref(false)
  const composerLightboxIndex = ref(0)

  const draftFilesEstimatedTokens = computed(() =>
    draftFiles.value.reduce((sum, item) => sum + (item.estimatedTokens || 0), 0),
  )

  const composerLightboxItems = computed<LightboxImageItem[]>(() =>
    draftImages.value.map((img) => ({
      id: img.id,
      name: img.name,
      src: img.previewDataUrl,
      width: img.width,
      height: img.height,
      sizeBytes: img.sizeBytes,
      workspaceRelativePath: img.workspaceRelativePath,
    })),
  )

  const appendImageBlobs = async (
    blobs: Array<{ blob: Blob; name?: string }>,
    source: 'paste' | 'drop' | 'picker',
  ) => {
    for (const entry of blobs) {
      try {
        const processed = await processImageBlobToAttachment(entry.blob, {
          name: entry.name,
          source,
        })
        const quota = validateDraftImageQuota(draftImages.value, processed)
        if (!quota.ok) {
          message.warning(quota.reason)
          break
        }
        draftImages.value = [...draftImages.value, processed]
      } catch (err) {
        message.warning(err instanceof Error ? err.message : '添加图片失败')
      }
    }
  }

  const appendDocumentFiles = async (
    files: File[],
    source: 'paste' | 'drop' | 'picker',
  ) => {
    for (const file of files) {
      const quota = validateDraftFileQuota(draftFiles.value, 1)
      if (!quota.ok) {
        message.warning(quota.reason)
        break
      }
      try {
        const initialDraft = await buildDraftFileFromBrowserFile(file, source)
        draftFiles.value = [...draftFiles.value, initialDraft]
        if (runtimeBridge.isElectronRuntimeAvailable()) {
          void agentStore
            .inspectDraftFile({
              sourcePath: initialDraft.sourcePath,
              name: initialDraft.name,
              dataBase64: initialDraft.dataBase64,
            })
            .then((inspected) => {
              if (!inspected) return
              draftFiles.value = draftFiles.value.map((item) =>
                item.id === initialDraft.id ? mergeInspectionIntoDraft(item, inspected) : item,
              )
            })
            .catch((err) => {
              const errText = err instanceof Error ? err.message : '文件解析失败'
              draftFiles.value = draftFiles.value.map((item) =>
                item.id === initialDraft.id
                  ? { ...item, inspecting: false, parseError: errText }
                  : item,
              )
            })
        } else {
          draftFiles.value = draftFiles.value.map((item) =>
            item.id === initialDraft.id ? { ...item, inspecting: false } : item,
          )
        }
      } catch (err) {
        message.warning(err instanceof Error ? err.message : `添加文件 ${file.name} 失败`)
      }
    }
  }

  const appendMixedFiles = async (
    files: File[],
    source: 'paste' | 'drop' | 'picker',
  ) => {
    const { imageFiles, documentFiles, rejected } = partitionIncomingFiles(files)
    if (imageFiles.length > 0) {
      await appendImageBlobs(
        imageFiles.map((file) => ({ blob: file, name: file.name })),
        source,
      )
    }
    if (documentFiles.length > 0) {
      await appendDocumentFiles(documentFiles, source)
    }
    for (const bad of rejected.slice(0, 2)) {
      message.warning(`${bad.name}：${bad.reason}`)
    }
  }

  const handleFileInputChange = async (event: Event) => {
    const input = event.target as HTMLInputElement | null
    const files = input?.files ? Array.from(input.files) : []
    if (input) input.value = ''
    if (files.length === 0) return
    await appendMixedFiles(files, 'picker')
    textareaRef.value?.focus()
  }

  const handlePaste = async (event: ClipboardEvent) => {
    const html = event.clipboardData?.getData('text/html') || ''
    const erjPayload = parseErjClipboardPayload(html)
    if (erjPayload && (erjPayload.images.length > 0 || erjPayload.files.length > 0)) {
      const plainText = event.clipboardData?.getData('text/plain') || ''
      if (!plainText.trim()) {
        event.preventDefault()
      }
      for (const img of erjPayload.images) {
        const quota = validateDraftImageQuota(draftImages.value, img)
        if (!quota.ok) {
          message.warning(quota.reason)
          break
        }
        draftImages.value = [...draftImages.value, img]
      }
      for (const fileItem of erjPayload.files) {
        const quota = validateDraftFileQuota(draftFiles.value, 1)
        if (!quota.ok) {
          message.warning(quota.reason)
          break
        }
        draftFiles.value = [...draftFiles.value, fileItem]
      }
      return
    }

    const items = event.clipboardData?.items
    if (!items || items.length === 0) return
    const pastedFiles: File[] = []
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) pastedFiles.push(file)
      }
    }
    if (pastedFiles.length === 0) return
    const plainText = event.clipboardData?.getData('text/plain') || ''
    if (!plainText.trim()) {
      event.preventDefault()
    }
    await appendMixedFiles(pastedFiles, 'paste')
  }

  const hasFileTransfer = (event: DragEvent): boolean => {
    const types = event.dataTransfer?.types
    return Boolean(types && Array.from(types).includes('Files'))
  }

  const handleDragEnter = (event: DragEvent) => {
    if (!hasFileTransfer(event)) return
    event.preventDefault()
    dragDepth += 1
    isDragOver.value = true
  }

  const handleDragOver = (event: DragEvent) => {
    if (!hasFileTransfer(event)) return
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy'
    }
  }

  const handleDragLeave = (event: DragEvent) => {
    if (!isDragOver.value) return
    event.preventDefault()
    dragDepth = Math.max(0, dragDepth - 1)
    if (dragDepth === 0) {
      isDragOver.value = false
    }
  }

  const handleDrop = async (event: DragEvent) => {
    if (!isDragOver.value && !hasFileTransfer(event)) return
    event.preventDefault()
    dragDepth = 0
    isDragOver.value = false

    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : []
    if (files.length === 0) return
    await appendMixedFiles(files, 'drop')
    textareaRef.value?.focus()
  }

  const attachWorkspaceImageFromMention = async (relativePath: string) => {
    if (
      draftImages.value.some(
        (img) => img.source === 'workspace' && img.workspaceRelativePath === relativePath,
      )
    ) {
      return
    }
    if (!runtimeBridge.isElectronRuntimeAvailable()) return
    try {
      const raw = await runtimeBridge.invoke<WorkspaceImageFilePayload>({
        type: 'workspace:read-image-file',
        relativePath,
      })
      const processed = await processWorkspaceImagePayload(raw)
      const quota = validateDraftImageQuota(draftImages.value, processed)
      if (!quota.ok) {
        message.warning(quota.reason)
        return
      }
      draftImages.value = [...draftImages.value, processed]
    } catch (err) {
      message.warning(err instanceof Error ? err.message : '加载工作区图片失败')
    }
  }

  const removeDraftImage = (id: string) => {
    draftImages.value = draftImages.value.filter((item) => item.id !== id)
  }

  const removeDraftFile = (id: string) => {
    draftFiles.value = draftFiles.value.filter((item) => item.id !== id)
  }

  const loadDraftPreview = async (item: DraftFileAttachment, sheet?: string) => {
    draftPreviewTarget.value = item
    draftPreviewOpen.value = true
    draftPreviewLoading.value = true
    draftPreviewError.value = ''
    try {
      draftPreviewPayload.value = await agentStore.resolveFilePreview({
        sessionId: item.existingSessionId,
        workspaceRoot: item.existingWorkspaceRoot,
        attachmentFileName: item.existingAttachmentFileName,
        sourcePath: item.sourcePath,
        dataBase64: item.dataBase64,
        workspaceRelativePath: item.workspaceRelativePath,
        name: item.name,
        sheet,
      })
    } catch (err) {
      draftPreviewPayload.value = null
      draftPreviewError.value = err instanceof Error ? err.message : '预览文件失败'
    } finally {
      draftPreviewLoading.value = false
    }
  }

  const openDraftFilePreview = (item: DraftFileAttachment) => {
    void loadDraftPreview(item)
  }

  const handleSwitchDraftPreviewSheet = (sheetName: string) => {
    if (!draftPreviewTarget.value) return
    void loadDraftPreview(draftPreviewTarget.value, sheetName)
  }

  const openComposerLightbox = (index: number) => {
    composerLightboxIndex.value = index
    composerLightboxOpen.value = true
  }

  const resetAttachmentState = () => {
    draftImages.value = []
    draftFiles.value = []
    composerLightboxOpen.value = false
    draftPreviewOpen.value = false
    isDragOver.value = false
    dragDepth = 0
  }

  return {
    draftImages,
    draftFiles,
    draftPreviewOpen,
    draftPreviewLoading,
    draftPreviewError,
    draftPreviewPayload,
    draftPreviewTarget,
    isDragOver,
    composerLightboxOpen,
    composerLightboxIndex,
    draftFilesEstimatedTokens,
    composerLightboxItems,
    handleFileInputChange,
    handlePaste,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    attachWorkspaceImageFromMention,
    removeDraftImage,
    removeDraftFile,
    openDraftFilePreview,
    handleSwitchDraftPreviewSheet,
    openComposerLightbox,
    resetAttachmentState,
  }
}
