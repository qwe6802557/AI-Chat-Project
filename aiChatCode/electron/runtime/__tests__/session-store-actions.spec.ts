import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SessionStoreService } from '../persistence/session-store.service'

const tempDirs: string[] = []

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('SessionStoreService 右键菜单持久化能力', () => {
  it('支持重命名、未读标记、归档自动取消置顶、真实文件路径与分支深拷贝（含附件隔离复制）', async () => {
    const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-session-menu-'))
    tempDirs.push(baseDir)

    const store = new SessionStoreService(baseDir)
    const workspaceRoot = 'D:/demo/repo-alpha'
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

    const savedAttachments = await store.saveImageAttachments(workspaceRoot, 'sess-origin', [
      {
        id: 'img_1',
        name: 'shot.png',
        mimeType: 'image/png',
        sizeBytes: 68,
        width: 1,
        height: 1,
        source: 'paste',
        dataBase64: pngBase64,
      },
    ])

    await store.saveSession({
      id: 'sess-origin',
      title: '原始会话',
      workspaceRoot,
      updatedAt: 1_700_000_000_000,
      messageCount: 1,
      pinned: true,
      messages: [
        {
          id: 'm1',
          turnId: 't1',
          role: 'user',
          content: '带图提问',
          timestamp: 1_700_000_000_000,
          status: 'done',
          images: savedAttachments,
        },
      ],
    })

    const filePath = store.getSessionFilePath(workspaceRoot, 'sess-origin')
    expect(filePath.endsWith('sess-origin.json')).toBe(true)
    await expect(fs.access(filePath)).resolves.toBeUndefined()

    const renamed = await store.renameSession(workspaceRoot, 'sess-origin', '重命名后的标题')
    expect(renamed?.title).toBe('重命名后的标题')

    await store.setSessionUnread(workspaceRoot, 'sess-origin', true)
    let list = await store.listSessions(workspaceRoot)
    expect(list[0].unread).toBe(true)

    await store.setSessionArchived(workspaceRoot, 'sess-origin', true)
    list = await store.listSessions(workspaceRoot)
    expect(list[0].archived).toBe(true)
    expect(list[0].pinned).toBe(false)

    const forked = await store.forkSession(workspaceRoot, 'sess-origin')
    expect(forked).not.toBeNull()
    expect(forked!.id).not.toBe('sess-origin')
    expect(forked!.title).toBe('重命名后的标题 · 分支')
    expect(forked!.archived).toBe(false)
    expect(forked!.unread).toBe(false)
    expect(forked!.messages).toHaveLength(1)

    const copiedImg = await store.readImageAttachmentDataUrl(
      workspaceRoot,
      forked!.id,
      savedAttachments[0].attachmentFileName,
      'image/png',
    )
    expect(copiedImg).toMatch(/^data:image\/png;base64,/)
  })

  it('rewindSession 原子截断至目标消息之前并同步更新消息数与未读标记，不存在目标 ID 时显式报错', async () => {
    const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-session-rewind-'))
    tempDirs.push(baseDir)

    const store = new SessionStoreService(baseDir)
    const workspaceRoot = 'D:/demo/repo-beta'
    await store.saveSession({
      id: 'sess-rw',
      title: '撤回测试',
      workspaceRoot,
      updatedAt: 1_700_000_000_000,
      messageCount: 4,
      unread: true,
      messages: [
        { id: 'u1', turnId: 't1', role: 'user', content: '首轮', timestamp: 1, status: 'done' },
        { id: 'a1', turnId: 't1', role: 'assistant', content: '首轮回复', timestamp: 2, status: 'done' },
        { id: 'u2', turnId: 't2', role: 'user', content: '二轮', timestamp: 3, status: 'done' },
        { id: 'a2', turnId: 't2', role: 'assistant', content: '二轮回复', timestamp: 4, status: 'done' },
      ],
    })

    const res = await store.rewindSession(workspaceRoot, 'sess-rw', 'u2')
    expect(res?.removedCount).toBe(2)
    expect(res?.messages.map((m) => m.id)).toEqual(['u1', 'a1'])

    const reloaded = await store.loadSession(workspaceRoot, 'sess-rw')
    expect(reloaded?.messageCount).toBe(2)
    expect(reloaded?.unread).toBe(false)
    expect(reloaded?.messages.map((m) => m.id)).toEqual(['u1', 'a1'])

    await expect(store.rewindSession(workspaceRoot, 'sess-rw', 'missing-id')).rejects.toThrow(
      '目标消息不存在',
    )
  })
})
