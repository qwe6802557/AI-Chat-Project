import request, { type ResponseData } from '@/utils/request'

export type CloudNotesStorageType = 'temp' | 'permanent'

export interface CloudNotesBindingView {
  baseUrl: string
  patPrefix: string
  defaultNotebookId: string | null
  defaultStorageType: CloudNotesStorageType
  isEnabled: boolean
  distillEnabled: boolean
  distillNotebookId: string | null
  distillFolderName: string
  distillWeekday: number
  lastDistilledAt: string | null
  lastDistilledNoteId: string | null
  lastDistilledTitle: string | null
  lastVerifiedAt: string | null
  lastSyncedAt: string | null
}

export interface CloudNotesNotebookOption {
  id: string
  name: string
  isDefault: boolean
}

export interface CloudNotesBindingStatusResponse {
  bound: boolean
  binding: CloudNotesBindingView | null
  suggestedBaseUrl: string
}

export interface UpsertCloudNotesBindingPayload {
  baseUrl: string
  patToken?: string
  defaultNotebookId?: string | null
  defaultStorageType?: CloudNotesStorageType
  isEnabled?: boolean
  distillEnabled?: boolean
  distillNotebookId?: string | null
  distillFolderName?: string
  distillWeekday?: number
}

export interface TriggerCloudNotesDistillPayload {
  days?: number
  notebookId?: string
  folderName?: string
  dryRun?: boolean
  title?: string
  markdown?: string
}

export interface TriggerCloudNotesDistillResult {
  skipped?: boolean
  reason?: string
  preview: boolean
  weekKey: string
  title: string
  markdown: string
  noteId?: string
  action?: 'created' | 'appended' | 'overwritten'
  notebookName?: string
  folderName?: string
  stats: {
    days: number
    dailyMemoryCount: number
    chatTurnCount: number
    hasCoreProfile: boolean
  }
}

export interface UpsertCloudNotesBindingResponse {
  bound: boolean
  binding: CloudNotesBindingView
  notebooks: CloudNotesNotebookOption[]
}

export interface PushToCloudNotesPayload {
  target?: 'quick_memo' | 'note'
  content: string
  title?: string
  notebookId?: string
  storageType?: CloudNotesStorageType
  clientId?: string
  sourceMeta?: {
    source?: string
    sessionId?: string
    messageId?: string
    model?: string
    channelType?: string
  }
}

export interface PushToCloudNotesResult {
  target: 'quick_memo' | 'note'
  id: string
  title?: string
  storageType?: CloudNotesStorageType
}

export function getCloudNotesBinding() {
  return request.get<never, ResponseData<CloudNotesBindingStatusResponse>>(
    '/integrations/cloud-notes',
  )
}

export function saveCloudNotesBinding(payload: UpsertCloudNotesBindingPayload) {
  return request.put<never, ResponseData<UpsertCloudNotesBindingResponse>>(
    '/integrations/cloud-notes',
    payload,
  )
}

export function unbindCloudNotes() {
  return request.delete<never, ResponseData<{ bound: boolean }>>(
    '/integrations/cloud-notes',
  )
}

export function listCloudNotesNotebooks() {
  return request.get<never, ResponseData<{ notebooks: CloudNotesNotebookOption[] }>>(
    '/integrations/cloud-notes/notebooks',
  )
}

export function pushToCloudNotes(payload: PushToCloudNotesPayload) {
  return request.post<never, ResponseData<PushToCloudNotesResult>>(
    '/integrations/cloud-notes/push',
    payload,
  )
}

export function triggerCloudNotesDistill(
  payload: TriggerCloudNotesDistillPayload = {},
) {
  return request.post<never, ResponseData<TriggerCloudNotesDistillResult>>(
    '/integrations/cloud-notes/distill',
    payload,
    { timeout: 60000 },
  )
}
