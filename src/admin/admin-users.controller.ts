import { Controller, Get, Param, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AvatarService } from '../avatars/avatar.service';
import { Roles } from '../common/auth/decorators';
import { AppError } from '../common/errors/app-error';
import { UserRole } from '../generated/prisma/client';
import { AdminUsersService } from './admin-users.service';
import { AdminUserPageDto, AdminUserStatsDto, ListUsersQueryDto } from './dto/users.dto';
import { UuidPipe } from './pipes/uuid.pipe';

@ApiTags('admin')
@ApiCookieAuth()
@Roles(UserRole.ADMIN)
@Controller('admin/users')
export class AdminUsersController {
  constructor(
    private readonly users: AdminUsersService,
    private readonly avatars: AvatarService,
  ) {}

  @Get()
  list(@Query() query: ListUsersQueryDto): Promise<AdminUserPageDto> {
    return this.users.list(query);
  }

  @Get('stats')
  stats(): Promise<AdminUserStatsDto> {
    return this.users.stats();
  }

  @Get(':id/avatar')
  async avatar(
    @Param('id', UuidPipe) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | undefined> {
    const avatar = await this.avatars.find(id);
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
