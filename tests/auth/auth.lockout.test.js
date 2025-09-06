import request from "supertest";
import { app } from "../../src/app.js";
import sequelize from "../../src/config/sequelize.js";
import { User } from "../../src/models/index.js";

describe("Auth: lockout/backoff", () => {
  beforeAll(async () => {
    // override lockout config for test
    process.env.AUTH_LOCKOUT_START_ATTEMPTS = "1"; // lock after the very next failure
    process.env.AUTH_LOCKOUT_BASE_MINUTES = "10"; // ensure non-zero backoff to trigger 429
    process.env.AUTH_LOCKOUT_MULTIPLIER = "1";
    process.env.AUTH_LOCKOUT_MAX_MINUTES = "10";
  });

  beforeAll(async () => {
    await sequelize.sync({ force: true });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  function toCookieHeader(cookiesArr) {
    const arr = Array.isArray(cookiesArr)
      ? cookiesArr
      : [cookiesArr].filter(Boolean);
    return arr.map((c) => String(c).split(";")[0]).join("; ");
  }

  async function getCsrf(agent) {
    const res = await agent.get("/api/v1/csrf-token").expect(200);
    const token = res.body?.token;
    const cookies = res.headers["set-cookie"] || [];
    return { token, cookies, cookieHeader: toCookieHeader(cookies) };
  }

  test("locks out after threshold and resets on success", async () => {
    const agent = request.agent(app);

    await User.create({
      name: "Test User Lock",
      username: "testuser_lock",
      email: "test_lock@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    const { token: csrfToken, cookieHeader: csrfCookieHeader } = await getCsrf(
      agent
    );

    // 1st wrong attempt
    await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader)
      .set("X-CSRF-Token", csrfToken)
      .send({ username: "testuser_lock", password: "wrongpass1" })
      .expect(401);

    // 2nd wrong attempt triggers lockout immediately (start attempts=1)
    await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader)
      .set("X-CSRF-Token", csrfToken)
      .send({ username: "testuser_lock", password: "wrongpass2" })
      .expect(429);

    // Account should remain locked even with correct password
    const lockedRes = await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader)
      .set("X-CSRF-Token", csrfToken)
      .send({ username: "testuser_lock", password: "Aa!234567890" })
      .expect(429);

    expect(lockedRes.body?.retryAfter).toBeDefined();

    // Manually clear lock for test to continue (simulate waiting)
    const reloaded = await User.findOne({
      where: { username: "testuser_lock" },
    });
    await reloaded.update({
      locked_until: new Date(Date.now() - 1000),
      login_attempts: 0,
    });

    // Successful login should reset attempts/lock
    // Get a fresh CSRF token after state change
    const { token: csrfToken3, cookieHeader: csrfCookieHeader3 } =
      await getCsrf(agent);

    const successRes = await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader3)
      .set("X-CSRF-Token", csrfToken3)
      .send({ username: "testuser_lock", password: "Aa!234567890" })
      .expect(200);

    expect(successRes.body?.success).toBe(true);
  });
});
