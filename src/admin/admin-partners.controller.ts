import { Body, Controller, Delete, Get, HttpCode, Param, Put } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../common/auth/auth.types';
import { CurrentUser, Roles } from '../common/auth/decorators';
import { UserRole } from '../generated/prisma/client';
import { AdminPartnersService } from './admin-partners.service';
import { AdminPartnerDto, AdminPartnerListDto, SavePartnerDto } from './dto/partners.dto';
import { UuidPipe } from './pipes/uuid.pipe';

@ApiTags('admin')
@ApiCookieAuth()
@Roles(UserRole.ADMIN)
@Controller('admin/partners')
export class AdminPartnersController {
  constructor(private readonly partners: AdminPartnersService) {}

  @Get()
  list(): Promise<AdminPartnerListDto> {
    return this.partners.list();
  }

  @Put(':userId')
  save(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('userId', UuidPipe) userId: string,
    @Body() dto: SavePartnerDto,
  ): Promise<AdminPartnerDto> {
    return this.partners.save(admin.id, userId, dto);
  }

  @Delete(':userId')
  @HttpCode(204)
  async revoke(@CurrentUser() admin: AuthenticatedUser, @Param('userId', UuidPipe) userId: string): Promise<void> {
    await this.partners.revoke(admin.id, userId);
  }
}
