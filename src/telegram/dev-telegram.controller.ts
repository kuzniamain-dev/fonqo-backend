import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Public } from '../common/auth/decorators';
import { Errors } from '../common/errors/app-error';
import { AppConfig } from '../config/app-config';
import { TelegramLoginService } from '../auth/telegram-login.service';

export class SimulateTelegramConfirmDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,64}$/)
  startToken: string;

  @IsString()
  @Matches(/^\d{1,15}$/)
  telegramId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  firstName: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  lastName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  username?: string;
}

@ApiExcludeController()
@Controller('dev/telegram')
export class DevTelegramController {
  constructor(
    private readonly config: AppConfig,
    private readonly logins: TelegramLoginService,
  ) {}

  @Public()
  @Post('confirm')
  @HttpCode(200)
  async confirm(@Body() dto: SimulateTelegramConfirmDto): Promise<{ status: string }> {
    if (!this.config.telegramDevSimulator || this.config.isProduction) throw Errors.notFound();

    const sender = {
      id: BigInt(dto.telegramId),
      firstName: dto.firstName,
      lastName: dto.lastName ?? null,
      username: dto.username ?? null,
      languageCode: null,
    };
    const started = await this.logins.registerStart(dto.startToken, sender);
    if (started.kind !== 'ready') return { status: started.kind };
    const decision = await this.logins.decide(started.loginId, sender, true);
    return { status: decision.status };
  }
}
