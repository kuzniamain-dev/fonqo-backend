import { execSync } from 'node:child_process';
import { testDatabaseUrl } from './test-env';

export default function globalSetup(): void {
  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'ignore',
  });
}
