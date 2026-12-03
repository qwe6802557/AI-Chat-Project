import { PassThrough } from 'node:stream';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { Repository } from 'typeorm';
import ExcelJS from 'exceljs';
import { FilesService } from './files.service';
import { ChatAttachment } from '../chat/entities/chat-attachment.entity';
import type { PresentationSpec } from '../tools/types/presentation.types';

class MockStreamResponse extends PassThrough {
  statusCodeValue?: number;
  headers: Record<string, string> = {};

  status(code: number) {
    this.statusCodeValue = code;
    return this;
  }

  setHeader(name: string, value: string) {
    this.headers[name] = value;
  }
}

describe('FilesService', () => {
  const findOneMock = jest.fn();
  const findMock = jest.fn();
  const createMock = jest.fn((dto) => ({ id: 'doc-1', ...dto }));
  const saveMock = jest.fn(async (entity) => entity);

  const attachmentRepository = {
    findOne: findOneMock,
    find: findMock,
    create: createMock,
    save: saveMock,
  } as unknown as Repository<ChatAttachment>;

  const configService = {
    get: jest.fn((key: string) => {
      const values: Record<string, string> = {
        FILE_URL_SIGN_SECRET: 'signed-secret',
        FILE_URL_TTL_SECONDS: '3600',
      };
      return values[key];
    }),
  } as unknown as ConfigService;

  const uploadsRoot = path.resolve(process.cwd(), 'uploads');

  let service: FilesService;

  beforeEach(async () => {
    jest.clearAllMocks();
    service = new FilesService(attachmentRepository, configService);
    await rm(uploadsRoot, { recursive: true, force: true });
  });

  afterAll(async () => {
    await rm(uploadsRoot, { recursive: true, force: true });
  });

  it('builds signed file urls with expires and signature', () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

    const url = service.buildSignedFileUrl('file-1');

    expect(url).toMatch(
      /^\/files\/file-1\?expires=\d+&signature=[a-f0-9]{64}$/,
    );

    jest.restoreAllMocks();
  });

  it('rejects file access when signature is invalid', async () => {
    const res = new MockStreamResponse() as unknown as Response;

    await service.streamFileById('file-1', res, {
      expires: `${Math.floor(Date.now() / 1000) + 3600}`,
      signature: 'invalid-signature',
    });

    expect((res as unknown as MockStreamResponse).statusCodeValue).toBe(403);
    expect(findOneMock).not.toHaveBeenCalled();
  });

  it('streams file when signature is valid', async () => {
    const storagePath = 'chat/2099/01/demo.webp';
    const absolutePath = path.join(
      uploadsRoot,
      'chat',
      '2099',
      '01',
      'demo.webp',
    );
    await mkdir(path.dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, 'signed-file-content', 'utf8');

    findOneMock.mockResolvedValue({
      id: 'file-1',
      storagePath,
      storageMime: 'image/webp',
      sizeBytes: Buffer.byteLength('signed-file-content'),
    });

    const signedUrl = service.buildSignedFileUrl('file-1');
    const url = new URL(`http://localhost${signedUrl}`);

    const res = new MockStreamResponse();
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));

    await service.streamFileById('file-1', res as unknown as Response, {
      expires: url.searchParams.get('expires') || undefined,
      signature: url.searchParams.get('signature') || undefined,
    });

    await new Promise<void>((resolve) => res.on('finish', () => resolve()));

    expect(res.statusCodeValue).toBeUndefined();
    expect(res.headers['Content-Type']).toBe('image/webp');
    expect(Buffer.concat(chunks).toString('utf8')).toBe('signed-file-content');
  });

  it('throws when ttl config is invalid', () => {
    const invalidConfigService = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          FILE_URL_SIGN_SECRET: 'signed-secret',
          FILE_URL_TTL_SECONDS: '0',
        };
        return values[key];
      }),
    } as unknown as ConfigService;

    expect(
      () => new FilesService(attachmentRepository, invalidConfigService),
    ).toThrow('FILE_URL_TTL_SECONDS 必须是大于 0 的整数秒数');
  });

  it('requires dedicated sign secret in production', () => {
    const productionConfigService = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          NODE_ENV: 'production',
          JWT_SECRET: 'jwt-secret',
        };
        return values[key];
      }),
    } as unknown as ConfigService;

    expect(
      () => new FilesService(attachmentRepository, productionConfigService),
    ).toThrow('生产环境必须配置 FILE_URL_SIGN_SECRET');
  });

  it('identifies supported images, PDFs, Word docs, and code/text files accurately', () => {
    expect(FilesService.resolveUploadFileKind('image/png', 'a.png')).toBe(
      'image',
    );
    expect(
      FilesService.resolveUploadFileKind('application/pdf', 'spec.pdf'),
    ).toBe('pdf');
    expect(
      FilesService.resolveUploadFileKind(
        'application/octet-stream',
        'report.docx',
      ),
    ).toBe('docx');
    expect(
      FilesService.resolveUploadFileKind('video/mp2t', 'service.ts'),
    ).toBe('text');
    expect(
      FilesService.resolveUploadFileKind('application/octet-stream', 'note.md'),
    ).toBe('text');
    expect(
      FilesService.isSupportedUploadFile(
        'application/x-msdownload',
        'virus.exe',
      ),
    ).toBe(false);
  });

  it('truncates extracted text exceeding 30,000 characters by preserving head and tail', () => {
    const longText = 'A'.repeat(25000) + 'B'.repeat(10000);
    const result = service.truncateExtractedText(longText);

    expect(result.charCount).toBe(35000);
    expect(result.truncated).toBe(true);
    expect(result.text).toContain('中间已省略 5000 字符');
    expect(result.text.startsWith('A'.repeat(100))).toBe(true);
    expect(result.text.endsWith('B'.repeat(100))).toBe(true);
  });

  it('saves uploaded markdown/code documents and caches extractedText and charCount', async () => {
    const content = '# 架构设计文档\n这是核心实现逻辑。';
    const file = {
      originalname: 'architecture.md',
      mimetype: 'text/markdown',
      size: Buffer.byteLength(content),
      buffer: Buffer.from(content, 'utf8'),
    } as Express.Multer.File;

    const results = await service.saveUploadedImages('user-1', [file]);

    expect(results).toHaveLength(1);
    expect(results[0]?.category).toBe('document');
    expect(results[0]?.charCount).toBe(content.length);
    expect(results[0]?.extractedText).toBe(content);
    expect(results[0]?.truncated).toBe(false);
  });

  it('returns cached extractedText for document attachments in getImageDataForAIByIds', async () => {
    findMock.mockResolvedValueOnce([
      {
        id: 'doc-1',
        userId: 'user-1',
        messageId: null,
        originalName: 'main.ts',
        storageMime: 'text/plain; charset=utf-8',
        storagePath: 'chat/2026/10/main.ts',
        extractedText: 'export const answer = 42;',
        charCount: 25,
      },
    ]);

    const prepared = await service.getImageDataForAIByIds('user-1', ['doc-1']);

    expect(prepared.attachmentIds).toEqual(['doc-1']);
    expect(prepared.fileDataForAI).toEqual([
      {
        base64: '',
        type: 'text/plain; charset=utf-8',
        name: 'main.ts',
        extractedText: 'export const answer = 42;',
        charCount: 25,
      },
    ]);
  });

  it('allows up to 6 files and extracts lightweight schema summary from .xlsx uploads', async () => {
    expect(FilesService.MAX_FILES).toBe(6);
    expect(
      FilesService.resolveUploadFileKind(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'q3_sales.xlsx',
      ),
    ).toBe('spreadsheet');

    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('区域销售');
    sheet.addRow(['区域', '销售额', '同比增长']);
    sheet.addRow(['华东', 1280000, '18.5%']);
    sheet.addRow(['华南', 940000, '12.1%']);
    const xlsxBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const results = await service.saveUploadedImages('user-1', [
      {
        originalname: 'q3_sales.xlsx',
        mimetype:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: xlsxBuffer.length,
        buffer: xlsxBuffer,
      } as Express.Multer.File,
    ]);

    expect(results).toHaveLength(1);
    expect(results[0]?.category).toBe('document');
    expect(results[0]?.extractedText).toContain('工作表: 区域销售');
    expect(results[0]?.extractedText).toContain('华东');
  });

  it('persists generated presentation artifacts and enforces HMAC signature + user ownership', async () => {
    const spec: PresentationSpec = {
      title: 'Q3经营复盘报告',
      theme: 'editorial_cobalt',
      slides: [{ layout: 'cover', title: 'Q3经营复盘报告' }],
    };
    const saved = await service.saveGeneratedPresentation({
      presentationId: 'ppt_test_001',
      artifactId: 'ppt_test_001',
      userId: 'user-1',
      sessionId: 'sess-1',
      spec,
      pptxBuffer: Buffer.from('PK\x03\x04mock-pptx-content'),
      previewHtml: '<html><body>Slide 1</body></html>',
      version: 1,
    });

    expect(saved.downloadUrl).toMatch(/^\/files\/generated\/ppt_test_001\/download\?/);
    expect(saved.previewUrl).toMatch(/^\/files\/generated\/ppt_test_001\/preview\?/);

    await expect(
      service.loadGeneratedPresentationSpec('ppt_test_001', 'user-2'),
    ).rejects.toThrow('无权访问或修改该演示文稿');

    const loaded = await service.loadGeneratedPresentationSpec(
      'ppt_test_001',
      'user-1',
    );
    expect(loaded.meta.title).toBe('Q3经营复盘报告');
    expect(loaded.spec.slides).toHaveLength(1);

    const parsedDownload = new URL(`http://localhost${saved.downloadUrl}`);
    const downloadRes = new MockStreamResponse();
    const chunks: Buffer[] = [];
    downloadRes.on('data', (c: Buffer) => chunks.push(c));
    await service.streamGeneratedPresentationPptx(
      'ppt_test_001',
      downloadRes as unknown as Response,
      {
        expires: parsedDownload.searchParams.get('expires') || undefined,
        signature: parsedDownload.searchParams.get('signature') || undefined,
      },
    );
    await new Promise<void>((resolve) => downloadRes.on('finish', () => resolve()));
    expect(downloadRes.headers['Content-Type']).toContain('presentationml.presentation');
    expect(Buffer.concat(chunks).toString('utf8')).toBe('PK\x03\x04mock-pptx-content');
  });
});
