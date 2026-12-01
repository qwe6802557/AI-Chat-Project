import { ValueTransformer } from 'typeorm';
import * as crypto from 'crypto';

const ENCRYPTED_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';

/**
 * 供应商 API Key 脱敏展示工具，避免完整密钥回传或落入日志
 */
export function maskApiKey(apiKey?: string | null): string | null {
  const normalized = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!normalized) {
    return null;
  }

  if (normalized.length <= 8) {
    return `${normalized.slice(0, 2)}****${normalized.slice(-2)}`;
  }

  return `${normalized.slice(0, 5)}****${normalized.slice(-5)}`;
}

/**
 * 敏感字符串对称加解密转换器 (AES-256-GCM)
 * 落库格式为 enc:v1:<ivHex>:<tagHex>:<cipherHex>
 */
export class EncryptedStringTransformer implements ValueTransformer {
  private readonly key: Buffer;

  constructor(customSecret?: string) {
    const rawSecret =
      customSecret ||
      process.env.AI_PROVIDER_ENCRYPTION_KEY ||
      process.env.CHANNEL_ENCRYPTION_KEY ||
      process.env.JWT_SECRET ||
      'aichat-provider-secret-salt-2026';
    this.key = crypto.scryptSync(rawSecret, 'aichat-provider-salt', 32);
  }

  to(value: string | null | undefined): string | null {
    if (typeof value !== 'string') {
      return null;
    }

    const normalized = value.trim();
    if (!normalized) {
      return null;
    }

    if (normalized.startsWith(ENCRYPTED_PREFIX)) {
      return normalized;
    }

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, this.key, iv);
    const encrypted = Buffer.concat([
      cipher.update(normalized, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    return `${ENCRYPTED_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  from(value: string | null | undefined): string | null {
    if (typeof value !== 'string') {
      return null;
    }

    const normalized = value.trim();
    if (!normalized) {
      return null;
    }

    if (!normalized.startsWith(ENCRYPTED_PREFIX)) {
      return normalized;
    }

    const payload = normalized.slice(ENCRYPTED_PREFIX.length);
    const parts = payload.split(':');
    if (parts.length !== 3 || parts.some((part) => !part)) {
      throw new Error('供应商 API Key 密文格式无效，请重新配置密钥');
    }

    try {
      const [ivHex, tagHex, dataHex] = parts;
      const decipher = crypto.createDecipheriv(
        ALGORITHM,
        this.key,
        Buffer.from(ivHex, 'hex'),
      );
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
      ]);

      return decrypted.toString('utf8');
    } catch {
      throw new Error(
        '供应商 API Key 解密失败，请检查服务端加密密钥配置或重新保存密钥',
      );
    }
  }
}
