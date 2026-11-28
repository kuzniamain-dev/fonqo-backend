import type { PrismaService } from '../../src/prisma/prisma.service';

export async function resetUserData(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "TelegramLogin", "TelegramLoginLink", "Session", "BroadcastDelivery", "Broadcast", "ReferralVisit", "Partner", "UserAvatar", "User" RESTART IDENTITY CASCADE',
  );
}
