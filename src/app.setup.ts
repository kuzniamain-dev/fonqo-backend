import { createHash, timingSafeEqual } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { validationExceptionFactory } from './common/errors/validation';
import { AppConfig } from './config/app-config';

export const API_PREFIX = 'api/v1';

export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  if (config.originSharedSecret) app.use(requireOriginSecret(config.originSharedSecret));

  const swaggerActive = config.swaggerEnabled && !config.isTest;
  app.use(helmet({ contentSecurityPolicy: swaggerActive ? false : undefined }));
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(cookieParser());

  app.useBodyParser('json', { limit: '200kb' });
  app.enableCors({
    origin: config.appOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    maxAge: 600,
  });

  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  if (swaggerActive) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Fonqo API')
        .setDescription('REST API for the Fonqo shop. Sign in through the Telegram bot flow under /auth/telegram.')
        .setVersion('1.0')
        .addCookieAuth(config.sessionCookieName)
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document);
  }
}

export function requireOriginSecret(secret: string) {
  const expected = createHash('sha256').update(secret).digest();
  return (request: Request, response: Response, next: NextFunction): void => {
    const provided = request.header('x-origin-secret');
    const digest = createHash('sha256')
      .update(provided ?? '')
      .digest();
    if (provided && timingSafeEqual(digest, expected)) {
      next();
      return;
    }
    response.status(403).json({ statusCode: 403, code: 'origin_forbidden', message: 'Доступ заборонено.' });
  };
}
