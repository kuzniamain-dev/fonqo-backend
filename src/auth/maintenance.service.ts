import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { SessionService } from './session.service';
import { TelegramLoginService } from './telegram-login.service';

const INTERVAL_MS = 60 * 60 * 1000;

@Injectable()
export class MaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Maintenance');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly config: AppConfig,
    private readonly sessions: SessionService,
    private readonly logins: TelegramLoginService,
  ) {}

  onModuleInit(): void {
    if (this.config.isTest) return;
    this.timer = setInterval(() => void this.run(), INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    try {
      const [sessions, logins] = await Promise.all([this.sessions.purgeExpired(), this.logins.purgeExpired()]);
      if (sessions + logins > 0) this.logger.log(`Purged ${sessions} sessions and ${logins} login attempts`);
    } catch (error) {
      this.logger.warn(`Cleanup failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    }
  }
}
