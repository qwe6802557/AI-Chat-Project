import type { CloudNotesNotebookOption } from '@/api/cloud-notes'

export interface SaveToCloudNoteModalProps {
  open: boolean
  title: string
  notebookId: string | undefined
  notebooks: CloudNotesNotebookOption[]
  notebooksLoading: boolean
  submitting: boolean
}
