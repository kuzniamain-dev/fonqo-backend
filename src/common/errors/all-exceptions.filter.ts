import { ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../../generated/prisma/client';
import { AppError, Errors } from './app-error';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}

const HTTP_MESSAGES: Record<number, { code: string; message: string }> = {
  400: { code: 'bad_request', message: 'Не вдалося обробити запит.' },
  401: { code: 'unauthorized', message: 'Увійдіть, щоб продовжити.' },
  403: { code: 'forbidden', message: 'У вас немає доступу до цієї дії.' },
  404: { code: 'not_found', message: 'Не вдалося знайти потрібний ресурс.' },
  405: { code: 'method_not_allowed', message: 'Цей метод не підтримується.' },
  413: { code: 'payload_too_large', message: 'Запит занадто великий.' },
  429: { code: 'rate_limited', message: 'Забагато запитів. Спробуйте трохи пізніше.' },
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const body = this.toBody(exception);
    if (response.headersSent) return;
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ErrorBody {
    if (exception instanceof AppError) {
      return { statusCode: exception.status, code: exception.code, message: exception.message, details: exception.details };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const known = HTTP_MESSAGES[status];
      if (known) return { statusCode: status, ...known };
      if (status >= 500) return this.internal(exception);
      return { statusCode: status, code: `http_${status}`, message: HTTP_MESSAGES[400].message };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2025') return { statusCode: 404, ...HTTP_MESSAGES[404] };
      if (exception.code === 'P2002') {
        return { statusCode: 409, code: 'conflict', message: 'Такий запис уже існує.' };
      }
    }

    return this.internal(exception);
  }

  private internal(exception: unknown): ErrorBody {
    const error = Errors.internal();
    const name = exception instanceof Error ? exception.name : 'UnknownError';
    const stack = exception instanceof Error ? exception.stack : undefined;
    this.logger.error(`Unhandled ${name}`, stack);
    return { statusCode: error.status, code: error.code, message: error.message };
  }
}
