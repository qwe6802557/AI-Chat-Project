import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { RedisService } from '../../../common/redis/redis.service';
import { ApiKeysService } from '../../api-keys/api-keys.service';

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface GatewayClientPrincipal {
  id: string;
  username: string;
  role: string;
  isGatewayClient: true;
  isLegacyKey: boolean;
  apiKeyId: string | null;
  keyPrefix: string | null;
  allowedModels: string[] | null;
  rpmLimit: number;
  creditLimit: number | null;
  creditsUsed: number;
  clientIp: string;
}

export interface GatewayRequest extends Request {
  user?: GatewayClientPrincipal;
}

/**
 * OpenAI 兼容网关多租户鉴权与限流守卫
 * - 优先识别个人 API Key（sk-erj-*），校验哈希、有效期、模型范围、预算及单 Key RPM 滑窗
 * - 兼容保留 .env GATEWAY_API_KEY 系统兜底密钥，确保既有外部服务零中断平滑过渡
 */
@Injectable()
export class GatewayAuthGuard implements CanActivate {
  private static readonly RATE_WINDOW_SECONDS = 60;
  private static readonly RATE_WINDOW_MS = 60 * 1000;
  private static readonly DEFAULT_MAX_RPM = 120;
  private readonly memoryBuckets = new Map<string, RateBucket>();

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly apiKeysService?: ApiKeysService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<GatewayRequest>();
    const clientIp = this.extractClientIp(request);
    const token = this.extractBearerOrApiKey(request);

    if (!token) {
      throw new UnauthorizedException({
        error: {
          message:
            "You didn't provide an API key. You need to provide your API key in an Authorization header using Bearer auth (i.e. Authorization: Bearer YOUR_KEY).",
          type: 'invalid_request_error',
          code: 'missing_api_key',
        },
      });
    }

    if (token.startsWith(ApiKeysService.KEY_PREFIX) && this.apiKeysService) {
      const authResult = await this.apiKeysService.authenticateRawKey(token);
      if (!authResult) {
        throw new UnauthorizedException({
          error: {
            message: `Incorrect API key provided: ${ApiKeysService.buildMaskedPrefix(token)}.`,
            type: 'invalid_request_error',
            code: 'invalid_api_key',
          },
        });
      }

      const { key, user } = authResult;
      if (!user.isActive) {
        throw new ForbiddenException({
          error: {
            message:
              'The account associated with this API key has been disabled.',
            type: 'invalid_request_error',
            code: 'account_disabled',
          },
        });
      }

      if (key.revokedAt || !key.isActive) {
        throw new UnauthorizedException({
          error: {
            message: 'This API key has been disabled or revoked.',
            type: 'invalid_request_error',
            code: 'api_key_revoked',
          },
        });
      }

      if (key.expiresAt && key.expiresAt.getTime() <= Date.now()) {
        throw new UnauthorizedException({
          error: {
            message: 'This API key has expired.',
            type: 'invalid_request_error',
            code: 'api_key_expired',
          },
        });
      }

      if (
        key.creditLimit !== null &&
        key.creditLimit !== undefined &&
        key.creditsUsed >= key.creditLimit
      ) {
        throw new ForbiddenException({
          error: {
            message:
              'This API key has exceeded its configured credit budget limit.',
            type: 'insufficient_quota',
            code: 'insufficient_key_quota',
          },
        });
      }

      const rpmLimit =
        key.rpmLimit > 0 ? key.rpmLimit : ApiKeysService.DEFAULT_RPM_LIMIT;
      await this.enforceRateLimit(`key:${key.id}`, rpmLimit);

      request.user = {
        id: user.id,
        username: user.username,
        role: user.role,
        isGatewayClient: true,
        isLegacyKey: false,
        apiKeyId: key.id,
        keyPrefix: key.keyPrefix,
        allowedModels: key.allowedModels ?? null,
        rpmLimit,
        creditLimit: key.creditLimit ?? null,
        creditsUsed: key.creditsUsed,
        clientIp,
      };
      return true;
    }

    const allowLegacy =
      this.configService.get<string>('GATEWAY_ALLOW_LEGACY_KEY') !== 'false';
    const configuredKey = (
      this.configService.get<string>('GATEWAY_API_KEY') || ''
    ).trim();

    if (!configuredKey) {
      throw new ServiceUnavailableException({
        error: {
          message:
            'Legacy gateway key is not configured. Please authenticate with a personal sk-erj-* API key.',
          type: 'server_error',
          code: 'gateway_not_configured',
        },
      });
    }

    if (!allowLegacy || !this.isConstantTimeMatch(token, configuredKey)) {
      throw new UnauthorizedException({
        error: {
          message:
            'Incorrect API key provided: ' +
            `${token.slice(0, 7)}***` +
            '. You can generate a personal API key in your account center.',
          type: 'invalid_request_error',
          code: 'invalid_api_key',
        },
      });
    }

    const legacyMaxRpm = this.resolveLegacyMaxRpm();
    await this.enforceRateLimit(`legacy_ip:${clientIp}`, legacyMaxRpm);

    const configuredSystemUserId = (
      this.configService.get<string>('GATEWAY_SYSTEM_USER_ID') || ''
    ).trim();

    request.user = {
      id: configuredSystemUserId,
      username: 'admin',
      role: 'admin',
      isGatewayClient: true,
      isLegacyKey: true,
      apiKeyId: null,
      keyPrefix: null,
      allowedModels: null,
      rpmLimit: legacyMaxRpm,
      creditLimit: null,
      creditsUsed: 0,
      clientIp,
    };

    return true;
  }

  private extractBearerOrApiKey(request: GatewayRequest): string {
    const rawAuth =
      request.headers['authorization'] || request.headers['Authorization'];
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    if (authHeader && typeof authHeader === 'string') {
      const stripped = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (stripped) return stripped;
    }

    const rawApiKey =
      request.headers['x-api-key'] || request.headers['X-API-Key'];
    const apiKeyHeader = Array.isArray(rawApiKey) ? rawApiKey[0] : rawApiKey;
    if (apiKeyHeader && typeof apiKeyHeader === 'string') {
      return apiKeyHeader.trim();
    }

    return '';
  }

  private resolveLegacyMaxRpm(): number {
    const configuredLimit = Number(
      this.configService.get<string | number>('GATEWAY_RATE_LIMIT_PER_MIN') ??
        GatewayAuthGuard.DEFAULT_MAX_RPM,
    );
    return Number.isFinite(configuredLimit) && configuredLimit > 0
      ? Math.floor(configuredLimit)
      : GatewayAuthGuard.DEFAULT_MAX_RPM;
  }

  private isConstantTimeMatch(provided: string, expected: string): boolean {
    const providedDigest = createHash('sha256')
      .update(provided, 'utf8')
      .digest();
    const expectedDigest = createHash('sha256')
      .update(expected, 'utf8')
      .digest();
    return timingSafeEqual(providedDigest, expectedDigest);
  }

  private extractClientIp(request: GatewayRequest): string {
    const forwarded = request.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0]?.trim() || 'unknown';
    }
    const realIp = request.headers?.['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim();
    }
    return request.ip || request.socket?.remoteAddress || 'unknown';
  }

  private async enforceRateLimit(
    bucketKey: string,
    maxRpm: number,
  ): Promise<void> {
    if (this.redisService?.isReady()) {
      try {
        const minuteSlot = Math.floor(
          Date.now() / GatewayAuthGuard.RATE_WINDOW_MS,
        );
        const redisKey = `erj:gw_rl:${bucketKey}:${minuteSlot}`;
        const count = await this.redisService.incrWithTtl(
          redisKey,
          GatewayAuthGuard.RATE_WINDOW_SECONDS + 5,
        );
        if (count > maxRpm) {
          this.throwRateLimitError(maxRpm);
        }
        return;
      } catch (err) {
        if (err instanceof HttpException) {
          throw err;
        }
        // Redis 异常时无缝降级至本地内存滑动窗，不中断鉴权
      }
    }

    const now = Date.now();
    if (this.memoryBuckets.size > 512) {
      for (const [k, b] of this.memoryBuckets.entries()) {
        if (b.resetAt <= now) this.memoryBuckets.delete(k);
      }
    }

    const existing = this.memoryBuckets.get(bucketKey);
    if (!existing || existing.resetAt <= now) {
      this.memoryBuckets.set(bucketKey, {
        count: 1,
        resetAt: now + GatewayAuthGuard.RATE_WINDOW_MS,
      });
      return;
    }

    existing.count += 1;
    if (existing.count > maxRpm) {
      this.throwRateLimitError(maxRpm);
    }
  }

  private throwRateLimitError(maxRpm: number): never {
    throw new HttpException(
      {
        error: {
          message: `Rate limit reached for gateway requests (${maxRpm} req/min). Please retry shortly.`,
          type: 'rate_limit_error',
          code: 'rate_limit_exceeded',
        },
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
