import 'dotenv/config';

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is not set. Run `npm run db:up` or set it in .env (see .env.example).');
  }
  if (!/\/[^/?]*test[^/?]*(\?|$)/i.test(url)) {
    throw new Error('Refusing to run tests: TEST_DATABASE_URL must point to a database whose name contains "test".');
  }
  return url;
}
