import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

export const APP_ORIGIN = 'http://localhost:3000';

type Agent = ReturnType<typeof request.agent>;

export class TestClient {
  readonly agent: Agent;

  constructor(
    app: NestExpressApplication,
    private readonly origin: string = APP_ORIGIN,
  ) {
    this.agent = request.agent(app.getHttpServer());
  }

  get(url: string) {
    return this.agent.get(url).set('Origin', this.origin);
  }

  post(url: string) {
    return this.agent.post(url).set('Origin', this.origin);
  }

  put(url: string) {
    return this.agent.put(url).set('Origin', this.origin);
  }

  patch(url: string) {
    return this.agent.patch(url).set('Origin', this.origin);
  }

  delete(url: string) {
    return this.agent.delete(url).set('Origin', this.origin);
  }
}
