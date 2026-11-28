import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { UserRole } from '../../generated/prisma/client';
import { UuidPipe } from '../pipes/uuid.pipe';
import type { BroadcastMedia } from './broadcast-content';
import {
  BroadcastAudienceCountDto,
  BroadcastAudienceDto,
  BroadcastDto,
  BroadcastPageDto,
  CreateBroadcastDto,
  ListBroadcastsQueryDto,
  TestBroadcastDto,
  UploadBroadcastMediaDto,
} from './broadcasts.dto';
import { BroadcastsService, MEDIA_LIMIT_BYTES, type UploadedMediaFile } from './broadcasts.service';

@ApiTags('admin')
@ApiCookieAuth()
@Roles(UserRole.ADMIN)
@Controller('admin/broadcasts')
export class AdminBroadcastsController {
  constructor(private readonly broadcasts: BroadcastsService) {}

  @Get('audience')
  audience(@Query() query: BroadcastAudienceDto): Promise<BroadcastAudienceCountDto> {
    return this.broadcasts.audience(query);
  }

  @Post('media')
  @Throttle({ default: { limit: 60, ttl: 60 * 1000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MEDIA_LIMIT_BYTES, files: 1 } }))
  upload(
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: UploadBroadcastMediaDto,
    @UploadedFile() file: UploadedMediaFile | undefined,
  ): Promise<BroadcastMedia> {
    return this.broadcasts.upload(admin.telegramId, dto.kind, file);
  }

  @Post('test')
  @HttpCode(204)
  @Throttle({ default: { limit: 20, ttl: 60 * 1000 } })
  async test(@CurrentUser() admin: AuthenticatedUser, @Body() dto: TestBroadcastDto): Promise<void> {
    await this.broadcasts.sendTest(admin.id, admin.telegramId, dto.content);
  }

  @Get()
  list(@Query() query: ListBroadcastsQueryDto): Promise<BroadcastPageDto> {
    return this.broadcasts.list(query);
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60 * 1000 } })
  create(@CurrentUser() admin: AuthenticatedUser, @Body() dto: CreateBroadcastDto): Promise<BroadcastDto> {
    return this.broadcasts.create(admin.id, dto);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() admin: AuthenticatedUser, @Param('id', UuidPipe) id: string): Promise<BroadcastDto> {
    return this.broadcasts.cancel(admin.id, id);
  }

  @Post(':id/resume')
  @HttpCode(200)
  resume(@CurrentUser() admin: AuthenticatedUser, @Param('id', UuidPipe) id: string): Promise<BroadcastDto> {
    return this.broadcasts.resume(admin.id, id);
  }
}
