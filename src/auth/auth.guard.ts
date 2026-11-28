import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { UserRole } from '../generated/prisma/client';
import { AppConfig } from '../config/app-config';
import { Errors } from '../common/errors/app-error';
import { IS_OPTIONAL_KEY, IS_PUBLIC_KEY, ROLES_KEY } from '../common/auth/decorators';
import { SessionService } from './session.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfig,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const optional = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_KEY, targets) === true;
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, targets);

    const request = context.switchToHttp().getRequest<Request>();
    const token: unknown = request.cookies?.[this.config.sessionCookieName];
    const found = typeof token === 'string' && token.length > 0 ? await this.sessions.validate(token) : null;

    if (found) request.auth = { user: found.user, sessionId: found.sessionId };

    if (!found) {
      if (optional && !roles) return true;
      throw Errors.unauthorized();
    }
    if (roles && !roles.includes(found.user.role)) throw Errors.forbidden();
    return true;
  }
}
