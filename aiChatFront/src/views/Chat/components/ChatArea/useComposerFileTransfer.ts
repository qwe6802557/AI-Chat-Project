import { ref } from 'vue'

/**
 * 聊天输入区文件拖拽、选择与剪贴板粘贴逻辑
 */
export function useComposerFileTransfer(
  addFiles: (files: FileList | File[]) => void,
  removeFile: (id: string) => void,
) {
  const fileInputRef = ref<HTMLInputElement | null>(null)
  const isDragging = ref(false)
  let dragCounter = 0

  const triggerFileInput = () => {
    fileInputRef.value?.click()
  }

  const handleFileInputChange = (event: Event) => {
    const target = event.target as HTMLInputElement
    if (target.files && target.files.length > 0) {
      addFiles(target.files)
      target.value = ''
    }
  }

  const handleRemoveFile = (id: string) => {
    removeFile(id)
  }

  const handleDragOver = (event: DragEvent) => {
    if (event.dataTransfer?.types.includes('Files')) {
      dragCounter++
      isDragging.value = true
    }
  }

  const handleDragLeave = () => {
    dragCounter--
    if (dragCounter <= 0) {
      dragCounter = 0
      isDragging.value = false
    }
  }

  const handleDrop = (event: DragEvent) => {
    dragCounter = 0
    isDragging.value = false

    const files = event.dataTransfer?.files
    if (files && files.length > 0) {
      addFiles(files)
    }
  }

  const handlePaste = (event: ClipboardEvent) => {
    const items = event.clipboardData?.items
    if (!items) return

    const files: File[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (!item) continue
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) {
          files.push(file)
        }
      }
    }

    if (files.length > 0) {
      event.preventDefault()
      addFiles(files)
    }
  }

  return {
    fileInputRef,
    isDragging,
    triggerFileInput,
    handleFileInputChange,
    handleRemoveFile,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handlePaste,
  }
}
