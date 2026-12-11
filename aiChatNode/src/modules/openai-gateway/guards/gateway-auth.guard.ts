import {
  Injectable,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

interface RateBucket {
  count: number;
  resetAt: number;
}

interface GatewayRequest extends Request {
  user?: {
    username: string;
    role: string;
    isGatewayClient: boolean;
  };
}

/**
 * OpenAI 兼容网关专属服务鉴权与滑动窗口限流守卫
 * 强制要求显式配置 GATEWAY_API_KEY（无硬编码回退密钥），并采用 SHA-256 常量时间比对防御时序侧信道探测
 */
@Injectable()
export class GatewayAuthGuard implements CanActivate {
  private static readonly RATE_WINDOW_MS = 60 * 1000;
  private static readonly DEFAULT_MAX_RPM = 120;
  private readonly ipBuckets = new Map<string, RateBucket>();

  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<GatewayRequest>();
    const configuredKey = (
      this.configService.get<string>('GATEWAY_API_KEY') || ''
    ).trim();

    if (!configuredKey) {
      throw new ServiceUnavailableException({
        error: {
          message:
            'OpenAI compatible gateway is disabled because GATEWAY_API_KEY is not configured.',
          type: 'server_error',
          code: 'gateway_not_configured',
        },
      });
    }

    const rawAuth =
      request.headers['authorization'] || request.headers['Authorization'];
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;

    if (!authHeader || typeof authHeader !== 'string') {
      throw new UnauthorizedException({
        error: {
          message:
            "You didn't provide an API key. You need to provide your API key in an Authorization header using Bearer auth (i.e. Authorization: Bearer YOUR_KEY).",
          type: 'invalid_request_error',
          code: 'missing_api_key',
        },
      });
    }

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token || !this.isConstantTimeMatch(token, configuredKey)) {
      throw new UnauthorizedException({
        error: {
          message:
            'Incorrect API key provided: ' +
            (token ? `${token.slice(0, 7)}***` : 'empty') +
            '. You can find or configure your API key in GATEWAY_API_KEY.',
          type: 'invalid_request_error',
          code: 'invalid_api_key',
        },
      });
    }

    this.enforceRateLimit(this.extractClientIp(request));

    request.user = {
      username: 'admin',
      role: 'admin',
      isGatewayClient: true,
    };

    return true;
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

  private enforceRateLimit(clientIp: string): void {
    const configuredLimit = Number(
      this.configService.get<string | number>('GATEWAY_RATE_LIMIT_PER_MIN') ??
        GatewayAuthGuard.DEFAULT_MAX_RPM,
    );
    const maxRpm =
      Number.isFinite(configuredLimit) && configuredLimit > 0
        ? Math.floor(configuredLimit)
        : GatewayAuthGuard.DEFAULT_MAX_RPM;

    const now = Date.now();
    if (this.ipBuckets.size > 512) {
      for (const [ip, b] of this.ipBuckets.entries()) {
        if (b.resetAt <= now) this.ipBuckets.delete(ip);
      }
    }

    const existing = this.ipBuckets.get(clientIp);
    if (!existing || existing.resetAt <= now) {
      this.ipBuckets.set(clientIp, {
        count: 1,
        resetAt: now + GatewayAuthGuard.RATE_WINDOW_MS,
      });
      return;
    }

    existing.count += 1;
    if (existing.count > maxRpm) {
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
}
