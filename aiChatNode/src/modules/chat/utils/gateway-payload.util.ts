import { BadRequestException } from '@nestjs/common';
import type { ChatMessage } from '../types/completion.types';

export interface GatewayPayloadStats {
  textChars: number;
  imageCount: number;
  totalImageBase64Chars: number;
}

export const GATEWAY_PAYLOAD_LIMITS = {
  MAX_IMAGES_PER_REQUEST: 8,
  MAX_SINGLE_IMAGE_BASE64_CHARS: 2 * 1024 * 1024,
  MAX_TOTAL_IMAGE_BASE64_CHARS: 4.2 * 1024 * 1024,
  ESTIMATED_TOKENS_PER_IMAGE: 1200,
  ALLOWED_IMAGE_DATA_URI_RE:
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i,
} as const;

/**
 * 统一校验开放网关与编码网关消息体内的多模态图片，并统计纯文本字符与图像数量
 */
export function inspectGatewayMessagesPayload(
  messages: ChatMessage[],
  tools?: Array<Record<string, unknown>>,
): GatewayPayloadStats {
  let textChars = tools ? JSON.stringify(tools).length : 0;
  let imageCount = 0;
  let totalImageBase64Chars = 0;

  for (const msg of messages) {
    if (msg.tool_calls) {
      textChars += JSON.stringify(msg.tool_calls).length;
    }

    if (typeof msg.content === 'string') {
      textChars += msg.content.length;
      continue;
    }

    if (!Array.isArray(msg.content)) {
      continue;
    }

    for (const rawPart of msg.content) {
      if (!rawPart || typeof rawPart !== 'object') {
        continue;
      }
      const part = rawPart as unknown as Record<string, unknown>;
      if (part.type === 'text' && typeof part.text === 'string') {
        textChars += part.text.length;
        continue;
      }
      if (part.type === 'image_url') {
        const imageObj = part.image_url as
          | { url?: unknown; detail?: unknown }
          | undefined;
        const url =
          typeof imageObj?.url === 'string' ? imageObj.url.trim() : '';
        if (!url) {
          throw new BadRequestException('图片消息块缺少有效的 image_url.url');
        }

        imageCount += 1;
        if (imageCount > GATEWAY_PAYLOAD_LIMITS.MAX_IMAGES_PER_REQUEST) {
          throw new BadRequestException(
            `单次推理最多支持携带 ${GATEWAY_PAYLOAD_LIMITS.MAX_IMAGES_PER_REQUEST} 张图片`,
          );
        }

        if (url.startsWith('data:')) {
          if (!GATEWAY_PAYLOAD_LIMITS.ALLOWED_IMAGE_DATA_URI_RE.test(url)) {
            throw new BadRequestException(
              '仅支持 PNG、JPEG、WebP 或 GIF 格式的 Base64 图片输入',
            );
          }
          if (
            url.length > GATEWAY_PAYLOAD_LIMITS.MAX_SINGLE_IMAGE_BASE64_CHARS
          ) {
            throw new BadRequestException(
              '单张图片体积超过网关限制，请压缩后再发送',
            );
          }
          totalImageBase64Chars += url.length;
          if (
            totalImageBase64Chars >
            GATEWAY_PAYLOAD_LIMITS.MAX_TOTAL_IMAGE_BASE64_CHARS
          ) {
            throw new BadRequestException(
              '本次携带的图片总体积超过网关限制，请减少张数或压缩后再发送',
            );
          }
        } else if (!/^https?:\/\//i.test(url)) {
          throw new BadRequestException(
            '不支持的图片地址协议，仅允许 Data URI 或 HTTP(S)',
          );
        }
        continue;
      }

      textChars += JSON.stringify(part).length;
    }
  }

  return {
    textChars,
    imageCount,
    totalImageBase64Chars,
  };
}
