import type { UserRole } from '../../generated/prisma/client';

export interface AuthenticatedUser {
  id: string;
  telegramId: bigint;
  telegramUsername: string | null;
  name: string;
  role: UserRole;
  avatarUpdatedAt: Date | null;
  partnerCode: string | null;
  createdAt: Date;
}

export interface AuthContext {
  user: AuthenticatedUser;
  sessionId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}
