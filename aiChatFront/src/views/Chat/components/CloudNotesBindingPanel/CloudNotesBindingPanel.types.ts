import type { CloudNotesStorageType } from '@/api/cloud-notes'

export interface CloudNotesBindingPanelProps {
  visible: boolean
}

export interface CloudNotesBindingFormState {
  baseUrl: string
  patToken: string
  defaultStorageType: CloudNotesStorageType
  defaultNotebookId: string | undefined
  isEnabled: boolean
  distillEnabled: boolean
  distillNotebookId: string | undefined
  distillFolderName: string
}
