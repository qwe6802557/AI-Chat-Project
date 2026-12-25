import type { TriggerCloudNotesDistillResult } from '@/api/cloud-notes'

export interface CloudNotesDistillPreviewModalProps {
  open: boolean
  submitting: boolean
  result: TriggerCloudNotesDistillResult | null
}
