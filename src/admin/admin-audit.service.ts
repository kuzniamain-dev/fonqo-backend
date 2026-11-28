import { Injectable, Logger } from '@nestjs/common';

export type AdminAction =
  | 'partner.grant'
  | 'partner.code'
  | 'partner.revoke'
  | 'broadcast.create'
  | 'broadcast.cancel'
  | 'broadcast.resume'
  | 'broadcast.test';

@Injectable()
export class AdminAudit {
  private readonly logger = new Logger('AdminAudit');

  record(action: AdminAction, adminId: string, targetId: string): void {
    this.logger.log(JSON.stringify({ action, adminId, targetId }));
  }
}
