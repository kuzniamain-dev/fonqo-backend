import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AppConfig } from '../../config/app-config';
import { AppError } from '../errors/app-error';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: Set<string>;

  constructor(private readonly config: AppConfig) {
    this.allowed = new Set(config.appOrigins);
    if (config.swaggerEnabled && !config.isProduction) this.allowed.add(new URL(config.publicApiUrl).origin);
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;

    const cookies = request.cookies ?? {};
    const hasAmbientCredentials = Boolean(cookies[this.config.sessionCookieName] || cookies[this.config.loginCookieName]);
    if (!hasAmbientCredentials) return true;

    const origin = request.get('origin') ?? this.originOf(request.get('referer'));
    if (origin && this.allowed.has(origin)) return true;

    throw new AppError('origin_not_allowed', 'Запит відхилено з міркувань безпеки.', 403);
  }

  private originOf(value: string | undefined): string | undefined {
    if (!value) return undefined;
    try {
      return new URL(value).origin;
    } catch {
      return undefined;
    }
  }
}
