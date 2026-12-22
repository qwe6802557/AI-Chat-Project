import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CheckpointService } from '../../checkpoint/checkpoint.service'
import { DocumentParserService, isStructuredDocumentPath } from '../../files/document-parser.service'
import { PermissionPolicyEngine } from '../../security/permission-policy'
import { WorkspaceGuard } from '../../security/workspace-guard'
import { TerminalManagerService } from '../../terminal/terminal-manager.service'
import { exportFileArtifactTool } from '../export-file-artifact.tool'
import { readAttachmentFileTool } from '../read-attachment-file.tool'
import { readFileTool } from '../read-file.tool'
import type { ILocalFileAttachmentService, LocalToolContext } from '../tool.interface'
import { ToolRegistryService } from '../tool-registry.service'

describe('Attachment & Artifact Tools', () => {
  const parser = new DocumentParserService()
  let tempDir = ''

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'erj-att-tools-'))
  })

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('read_attachment_file 与 export_file_artifact 在独立会话与工具注册表中按条件正确暴露与放行', async () => {
    const registry = new ToolRegistryService()
    const policy = new PermissionPolicyEngine()

    expect(registry.requiresWorkspace(readAttachmentFileTool)).toBe(false)
    expect(registry.requiresWorkspace(exportFileArtifactTool)).toBe(false)

    // 无附件且有工作区时不注入冗余附件工具 Schema
    const plainWsTools = registry
      .getToolDefinitions('agent', { hasWorkspace: true, hasFileAttachments: false })
      .map((t) => t.function.name)
    expect(plainWsTools).not.toContain('read_attachment_file')
    expect(plainWsTools).not.toContain('export_file_artifact')

    // 独立会话默认支持产物导出，有附件时同时开放按需深读
    const standaloneWithFiles = registry
      .getToolDefinitions('agent', { hasWorkspace: false, hasFileAttachments: true })
      .map((t) => t.function.name)
    expect(standaloneWithFiles).toContain('read_attachment_file')
    expect(standaloneWithFiles).toContain('export_file_artifact')

    // 权限策略：只读附件工具始终自动放行；独立导出产物在默认模式下自动放行，严格模式下询问
    expect(policy.evaluate('read_attachment_file', { fileId: 'f1' }).decision).toBe('auto')
    expect(
      policy.evaluate('export_file_artifact', { fileName: 'out.xlsx', format: 'xlsx' }).decision,
    ).toBe('auto')
    expect(
      policy.evaluate(
        'export_file_artifact',
        { fileName: 'out.xlsx', format: 'xlsx' },
        { permissionMode: 'strict' },
      ).decision,
    ).toBe('ask')
  })

  it('read_file 读取工作区 xlsx 文档时委托给结构化解析器，export_file_artifact 回调推送交付产物', async () => {
    const xlsxBuf = parser.buildExportBuffer({
      format: 'xlsx',
      sheets: [
        {
          name: 'Q4',
          headers: ['项目', '金额'],
          rows: [['测试项', 999]],
        },
      ],
    }).buffer
    const xlsxFile = path.join(tempDir, 'report.xlsx')
    await fs.writeFile(xlsxFile, xlsxBuf)

    const onArtifactCreated = vi.fn()
    const service: ILocalFileAttachmentService = {
      isStructuredDocumentPath,
      readAttachmentSlice: async ({ fileId, sheet }) => {
        const res = await parser.readDocumentSlice(xlsxFile, fileId, { sheet })
        return { ok: true, ...res }
      },
      readStructuredWorkspaceDocument: (filePath, displayName, params) =>
        parser.readDocumentSlice(filePath, displayName, params),
      exportArtifact: async ({ fileName, format, content, sheets }) => {
        const built = parser.buildExportBuffer({ format, content, sheets })
        const outPath = path.join(tempDir, fileName)
        await fs.writeFile(outPath, built.buffer)
        return {
          id: 'art_test_1',
          name: fileName,
          ext: built.ext,
          category: built.category,
          sizeBytes: built.buffer.byteLength,
          summaryLabel: built.summaryLabel,
          absolutePath: outPath,
          createdAt: Date.now(),
        }
      },
    }

    const ctx: LocalToolContext = {
      turnId: 'turn_1',
      workspaceGuard: new WorkspaceGuard(tempDir),
      checkpointService: new CheckpointService(),
      terminalManager: new TerminalManagerService(),
      fileAttachmentService: service,
      abortSignal: new AbortController().signal,
      onArtifactCreated,
    }

    const readWsRes = await readFileTool.execute({ path: 'report.xlsx' }, ctx)
    expect(readWsRes.ok).toBe(true)
    expect(readWsRes.content).toContain('测试项')
    expect(readWsRes.content).toContain('999')

    const readAttRes = await readAttachmentFileTool.execute({ fileId: 'report.xlsx' }, ctx)
    expect(readAttRes.ok).toBe(true)
    expect(readAttRes.content).toContain('Q4')

    const exportRes = await exportFileArtifactTool.execute(
      {
        fileName: 'summary.xlsx',
        format: 'xlsx',
        sheets: [{ name: '结果', headers: ['项', '值'], rows: [['总计', 999]] }],
      },
      ctx,
    )
    expect(exportRes.ok).toBe(true)
    expect(onArtifactCreated).toHaveBeenCalledTimes(1)
    expect(onArtifactCreated.mock.calls[0]?.[0]?.name).toBe('summary.xlsx')
  })
})
