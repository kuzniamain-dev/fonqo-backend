import type { AuthenticatedUser } from '../../common/auth/auth.types';

export class SessionPartnerDto {
  code: string;
}

export class SessionUserDto {
  id: string;
  name: string;
  telegramUsername: string | null;
  avatarVersion: number | null;
  role: 'user' | 'admin';
  createdAt: string;
  partner: SessionPartnerDto | null;
}

export class SessionResponseDto {
  user: SessionUserDto | null;
}

export function toSessionUser(user: AuthenticatedUser): SessionUserDto {
  return {
    id: user.id,
    name: user.name,
    telegramUsername: user.telegramUsername,
    avatarVersion: user.avatarUpdatedAt ? user.avatarUpdatedAt.getTime() : null,
    role: user.role === 'ADMIN' ? 'admin' : 'user',
    createdAt: user.createdAt.toISOString(),
    partner: user.partnerCode ? { code: user.partnerCode } : null,
  };
}
