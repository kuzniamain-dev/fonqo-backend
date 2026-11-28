import express from 'express';
import request from 'supertest';
import { requireOriginSecret } from './app.setup';

const secret = 's'.repeat(40);

function build() {
  const app = express();
  app.use(requireOriginSecret(secret));
  app.get('/ping', (_request, response) => {
    response.json({ ok: true });
  });
  return app;
}

describe('requireOriginSecret', () => {
  it('lets a request with the right secret through', async () => {
    await request(build()).get('/ping').set('x-origin-secret', secret).expect(200, { ok: true });
  });

  it('rejects a missing header', async () => {
    const response = await request(build()).get('/ping').expect(403);
    expect(response.body.code).toBe('origin_forbidden');
  });

  it('rejects a wrong secret, including one of the same length', async () => {
    await request(build()).get('/ping').set('x-origin-secret', 'x'.repeat(40)).expect(403);
    await request(build()).get('/ping').set('x-origin-secret', 'x').expect(403);
  });
});
