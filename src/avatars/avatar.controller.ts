import { Controller, Get, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/auth/decorators';
import type { AuthenticatedUser } from '../common/auth/auth.types';
import { AppError } from '../common/errors/app-error';
import { AvatarService } from './avatar.service';

@ApiTags('account')
@ApiCookieAuth()
@Controller('account/avatar')
export class AvatarController {
  constructor(private readonly avatars: AvatarService) {}

  @Get()
  async get(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | undefined> {
    const avatar = await this.avatars.find(user.id);
    if (!avatar) throw new AppError('avatar_not_found', 'Фото профілю не знайдено.', 404);

    const etag = `W/"${avatar.updatedAt.getTime()}"`;
    response.setHeader('ETag', etag);
    response.setHeader('Cache-Control', 'private, max-age=86400');
    if (request.get('if-none-match') === etag) {
      response.status(304);
      return undefined;
    }
    return new StreamableFile(avatar.data, { type: avatar.contentType });
  }
}
