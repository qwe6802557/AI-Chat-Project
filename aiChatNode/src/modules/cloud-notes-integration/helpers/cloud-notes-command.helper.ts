import type { CloudNotesStorageType } from '../entities/user-cloud-notes-binding.entity';

export interface ParsedChannelNoteCommand {
  target: 'quick_memo' | 'note';
  title?: string;
  content: string;
  storageTypeOverride?: CloudNotesStorageType;
}

const CHANNEL_DISPLAY_NAMES: Record<string, string> = {
  weixin: '微信',
  wecom: '企业微信',
  qq: 'QQ',
  feishu: '飞书',
  dingtalk: '钉钉',
};

/**
 * 解析 5 大 IM 渠道的云笔记速记指令（支持 /memo、/memo-temp、/速记、/note、/笔记）
 */
export function parseChannelCloudNotesCommand(
  rawContent: string,
): ParsedChannelNoteCommand | null {
  const trimmed = String(rawContent || '').trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }

  const tempMemoMatch = trimmed.match(/^\/memo-temp(?:\s+([\s\S]+))?$/i);
  if (tempMemoMatch) {
    const body = (tempMemoMatch[1] || '').trim();
    if (!body) return null;
    return {
      target: 'quick_memo',
      content: body,
      storageTypeOverride: 'temp',
    };
  }

  const memoMatch = trimmed.match(/^\/(?:memo|速记)(?:\s+([\s\S]+))?$/i);
  if (memoMatch) {
    const body = (memoMatch[1] || '').trim();
    if (!body) return null;
    return {
      target: 'quick_memo',
      content: body,
    };
  }

  const noteMatch = trimmed.match(/^\/(?:note|笔记)(?:\s+([\s\S]+))?$/i);
  if (noteMatch) {
    const body = (noteMatch[1] || '').trim();
    if (!body) return null;
    const lines = body.split(/\r?\n/);
    const firstLine = lines[0]
      .replace(/^#{1,6}\s+/, '')
      .trim()
      .slice(0, 80);
    const restBody = lines.slice(1).join('\n').trim();

    return {
      target: 'note',
      title: firstLine || deriveTitleFromContent(body),
      content: restBody || body,
    };
  }

  return null;
}

export function deriveTitleFromContent(content: string): string {
  const clean = String(content || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`~>#[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    return '来自 ERJ Chat 的沉淀笔记';
  }
  return clean.length > 36 ? `${clean.slice(0, 36)}...` : clean;
}

export function formatChannelDisplayName(channelType?: string): string {
  if (!channelType) return 'ERJ Chat';
  const key = channelType.toLowerCase();
  return CHANNEL_DISPLAY_NAMES[key] || channelType;
}

/**
 * 为推送至云笔记的内容追加简洁来源脚注，便于后续溯源
 */
export function appendSourceFootnote(
  content: string,
  sourceMeta?: {
    source?: string;
    model?: string;
    channelType?: string;
  },
): string {
  const body = String(content || '').trim();
  if (!sourceMeta) return body;

  const parts: string[] = [];
  if (sourceMeta.channelType) {
    parts.push(
      `ERJ Chat · ${formatChannelDisplayName(sourceMeta.channelType)}`,
    );
  } else {
    parts.push(sourceMeta.source || 'ERJ Chat');
  }
  if (sourceMeta.model) {
    parts.push(sourceMeta.model);
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  parts.push(stamp);

  return `${body}\n\n---\n> 来源：${parts.join(' · ')}`;
}
