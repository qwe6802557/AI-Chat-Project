import { BadRequestException, Injectable } from '@nestjs/common';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type { PresentationSpec } from '../../tools/types/presentation.types';
import type { GeneratedPresentationMeta } from '../types/files.types';
import { FileUrlSignerService } from './file-url-signer.service';

/**
 * AI 生成演示文稿（.pptx / HTML 预览 / Spec）磁盘存储与签名分发服务
 */
@Injectable()
export class FilePresentationStorageService {
  constructor(private readonly urlSigner: FileUrlSignerService) {}

  private getPresentationDir(presentationId: string): string {
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(presentationId)) {
      throw new BadRequestException('非法的演示文稿标识符');
    }
    return path.join(
      this.urlSigner.getUploadRoot(),
      'generated',
      'presentations',
      presentationId,
    );
  }

  /** 持久化保存生成的原生 .pptx、16:9 放映 HTML 与结构化 Spec */
  async saveGeneratedPresentation(params: {
    presentationId: string;
    artifactId: string;
    userId: string;
    sessionId?: string;
    spec: PresentationSpec;
    pptxBuffer: Buffer;
    previewHtml: string;
    version: number;
  }): Promise<{
    meta: GeneratedPresentationMeta;
    downloadUrl: string;
    previewUrl: string;
  }> {
    const dir = this.getPresentationDir(params.presentationId);
    await fs.mkdir(dir, { recursive: true });

    const safeTitle = (params.spec.title || 'AI演示文稿')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim()
      .slice(0, 80);
    const fileName = `${safeTitle || 'presentation'}.pptx`;
    const nowIso = new Date().toISOString();

    const meta: GeneratedPresentationMeta = {
      presentationId: params.presentationId,
      artifactId: params.artifactId,
      userId: params.userId,
      sessionId: params.sessionId ?? null,
      title: params.spec.title,
      subtitle: params.spec.subtitle,
      theme: params.spec.theme,
      ...(params.spec.customAccentHex
        ? { customAccentHex: params.spec.customAccentHex }
        : {}),
      slideCount: params.spec.slides.length,
      sizeBytes: params.pptxBuffer.length,
      fileName,
      version: params.version,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await Promise.all([
      fs.writeFile(path.join(dir, 'deck.pptx'), params.pptxBuffer),
      fs.writeFile(path.join(dir, 'preview.html'), params.previewHtml, 'utf8'),
      fs.writeFile(
        path.join(dir, 'spec.json'),
        JSON.stringify(params.spec, null, 2),
        'utf8',
      ),
      fs.writeFile(
        path.join(dir, 'meta.json'),
        JSON.stringify(meta, null, 2),
        'utf8',
      ),
    ]);

    const urls = this.urlSigner.signPresentationUrls(params.presentationId);
    return { meta, ...urls };
  }

  /** 按用户归属安全读取已落盘的 PPT Spec 与元数据 */
  async loadGeneratedPresentationSpec(
    presentationId: string,
    userId: string,
  ): Promise<{ meta: GeneratedPresentationMeta; spec: PresentationSpec }> {
    const dir = this.getPresentationDir(presentationId);
    try {
      const [metaRaw, specRaw] = await Promise.all([
        fs.readFile(path.join(dir, 'meta.json'), 'utf8'),
        fs.readFile(path.join(dir, 'spec.json'), 'utf8'),
      ]);
      const meta = JSON.parse(metaRaw) as GeneratedPresentationMeta;
      if (meta.userId !== userId) {
        throw new BadRequestException('无权访问或修改该演示文稿');
      }
      const spec = JSON.parse(specRaw) as PresentationSpec;
      return { meta, spec };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        `未找到演示文稿或文件已过期: ${presentationId}`,
      );
    }
  }

  /** 按用户归属列出已落盘的演示文稿摘要并附带最新签名链接 */
  async listGeneratedPresentations(
    userId: string,
    limit = 50,
  ): Promise<
    Array<
      GeneratedPresentationMeta & {
        downloadUrl: string;
        previewUrl: string;
      }
    >
  > {
    const rootDir = path.join(
      this.urlSigner.getUploadRoot(),
      'generated',
      'presentations',
    );
    let entries: string[];
    try {
      entries = await fs.readdir(rootDir);
    } catch {
      return [];
    }

    const items: Array<
      GeneratedPresentationMeta & {
        downloadUrl: string;
        previewUrl: string;
      }
    > = [];

    for (const entry of entries) {
      if (!/^[a-zA-Z0-9_-]{8,80}$/.test(entry)) continue;
      const metaPath = path.join(rootDir, entry, 'meta.json');
      try {
        const meta = JSON.parse(
          await fs.readFile(metaPath, 'utf8'),
        ) as GeneratedPresentationMeta;
        if (meta.userId !== userId) continue;
        const urls = this.urlSigner.signPresentationUrls(
          meta.presentationId || entry,
        );
        items.push({ ...meta, ...urls });
      } catch {
        continue;
      }
    }

    items.sort((a, b) => {
      const timeA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const timeB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return timeB - timeA;
    });

    const cappedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    return items.slice(0, cappedLimit);
  }

  /** 按用户归属删除已落盘的演示文稿目录 */
  async deleteGeneratedPresentation(
    presentationId: string,
    userId: string,
  ): Promise<{ deleted: boolean; presentationId: string }> {
    const dir = this.getPresentationDir(presentationId);
    let meta: GeneratedPresentationMeta;
    try {
      meta = JSON.parse(
        await fs.readFile(path.join(dir, 'meta.json'), 'utf8'),
      ) as GeneratedPresentationMeta;
    } catch {
      throw new BadRequestException(`未找到演示文稿: ${presentationId}`);
    }
    if (meta.userId !== userId) {
      throw new BadRequestException('无权删除该演示文稿');
    }
    await fs.rm(dir, { recursive: true, force: true });
    return { deleted: true, presentationId };
  }

  /** 以签名 URL 校验后流式输出原生 .pptx 文件 */
  async streamGeneratedPresentationPptx(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ): Promise<void> {
    if (
      !this.urlSigner.verifyFileSignature(
        `ppt:${id}`,
        access?.expires,
        access?.signature,
      )
    ) {
      res.status(403).end();
      return;
    }

    let dir: string;
    try {
      dir = this.getPresentationDir(id);
    } catch {
      res.status(400).end();
      return;
    }

    const pptxPath = path.join(dir, 'deck.pptx');
    const metaPath = path.join(dir, 'meta.json');
    try {
      await fs.access(pptxPath);
    } catch {
      res.status(404).end();
      return;
    }

    let downloadName = `${id}.pptx`;
    try {
      const meta = JSON.parse(
        await fs.readFile(metaPath, 'utf8'),
      ) as GeneratedPresentationMeta;
      if (meta.fileName) downloadName = meta.fileName;
    } catch {
      // 忽略元信息缺失，回退 ID 文件名
    }

    const stat = await fs.stat(pptxPath);
    const encodedName = encodeURIComponent(downloadName);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="presentation.pptx"; filename*=UTF-8''${encodedName}`,
    );
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const stream = createReadStream(pptxPath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  }

  /** 以签名 URL 校验后输出演示文稿 HTML 预览页 */
  async serveGeneratedPresentationPreview(
    id: string,
    res: Response,
    access?: { expires?: string; signature?: string },
  ): Promise<void> {
    if (
      !this.urlSigner.verifyFileSignature(
        `ppt:${id}`,
        access?.expires,
        access?.signature,
      )
    ) {
      res.status(403).end();
      return;
    }

    let dir: string;
    try {
      dir = this.getPresentationDir(id);
    } catch {
      res.status(400).end();
      return;
    }

    const htmlPath = path.join(dir, 'preview.html');
    try {
      const html = await fs.readFile(htmlPath, 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(html);
    } catch {
      res.status(404).end();
    }
  }
}
