import request from 'supertest';
import { app } from '../../src/app.js';
import sequelize from '../../src/config/sequelize.js';
import { User } from '../../src/models/index.js';

describe('Auth: ensure no tokens are present in JSON responses', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await sequelize.sync({ force: true });
  });
  afterAll(async () => {
    await sequelize.close();
  });

  function toCookieHeader(cookiesArr) {
    const arr = Array.isArray(cookiesArr) ? cookiesArr : [cookiesArr].filter(Boolean);
    return arr.map((c) => String(c).split(';')[0]).join('; ');
  }

  async function getCsrf(agent) {
    const res = await agent.get('/api/v1/csrf-token').expect(200);
    const token = res.body?.token;
    const cookies = res.headers['set-cookie'] || [];
    return { token, cookies, cookieHeader: toCookieHeader(cookies) };
  }

  test('login and refresh responses never include tokens in body', async () => {
    const agent = request.agent(app);

    await User.create({
      name: 'Test User NoJSON',
      username: 'testuser_nojson',
      email: 'test_nojson@example.com',
      password: 'Aa!234567890',
      role: 'lainnya',
      status: 'active',
    });

    const { token: csrfToken, cookieHeader: csrfCookieHeader } = await getCsrf(agent);

    const loginRes = await agent
      .post('/api/v1/auth/login')
      .set('Cookie', csrfCookieHeader)
      .set('X-CSRF-Token', csrfToken)
      .send({ username: 'testuser_nojson', password: 'Aa!234567890' })
      .expect(200);

    // Assert tokens absent in JSON
    expect(loginRes.body?.data?.accessToken).toBeUndefined();
    expect(loginRes.body?.data?.refreshToken).toBeUndefined();

    const cookies = loginRes.headers['set-cookie'] || [];

    const { token: csrfToken2, cookieHeader: csrfCookieHeader2 } = await getCsrf(agent);
    const refreshRes = await agent
      .post('/api/v1/auth/refresh-token')
      .set('Cookie', `${toCookieHeader(cookies)}; ${csrfCookieHeader2}`)
      .set('X-CSRF-Token', csrfToken2)
      .expect(200);

    expect(refreshRes.body?.data?.accessToken).toBeUndefined();
    expect(refreshRes.body?.data?.refreshToken).toBeUndefined();
  });
});

