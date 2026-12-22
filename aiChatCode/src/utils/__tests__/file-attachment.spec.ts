import { describe, expect, it } from 'vitest'
import {
  createDraftFromPersistedFile,
  MAX_FILES_PER_TURN,
  partitionIncomingFiles,
  toRuntimeFileInput,
  validateDraftFileQuota,
} from '../file-attachment'

describe('file-attachment utils', () => {
  it('按文件扩展名与 MIME 将混合输入分流为图片、文档与拦截列表', () => {
    const png = new File(['png'], 'shot.png', { type: 'image/png' })
    const xlsx = new File(['xlsx'], 'sales.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const txt = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    const legacyDoc = new File(['doc'], 'old.doc', { type: 'application/msword' })
    const exe = new File(['exe'], 'installer.exe', { type: 'application/octet-stream' })

    const res = partitionIncomingFiles([png, xlsx, txt, legacyDoc, exe])
    expect(res.imageFiles.map((f) => f.name)).toEqual(['shot.png'])
    expect(res.documentFiles.map((f) => f.name)).toEqual(['sales.xlsx', 'notes.txt'])
    expect(res.rejected).toHaveLength(2)
    expect(res.rejected[0]?.reason).toContain('.docx')
    expect(res.rejected[1]?.reason).toContain('.exe')
  })

  it('校验单轮文件数量上限并正确转换持久化文件为 Runtime 输入载荷', () => {
    const sample = createDraftFromPersistedFile(
      {
        id: 'file_1',
        name: 'data.xlsx',
        ext: '.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        category: 'spreadsheet',
        sizeBytes: 2048,
        attachmentFileName: 'file_1.xlsx',
        source: 'drop',
        summaryLabel: '2 Sheet · 120 行',
        estimatedTokens: 320,
      },
      { sessionId: 'sess_1', workspaceRoot: '' },
    )

    expect(validateDraftFileQuota(Array(MAX_FILES_PER_TURN).fill(sample), 1).ok).toBe(false)
    expect(validateDraftFileQuota([sample], 1).ok).toBe(true)

    const runtimeInput = toRuntimeFileInput(sample)
    expect(runtimeInput).toMatchObject({
      id: 'file_1',
      name: 'data.xlsx',
      existingSessionId: 'sess_1',
      existingWorkspaceRoot: '',
      existingAttachmentFileName: 'file_1.xlsx',
    })
  })
})
