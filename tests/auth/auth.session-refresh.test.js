import request from "supertest";
import { app } from "../../src/app.js";
import sequelize from "../../src/config/sequelize.js";
import { User, Session } from "../../src/models/index.js";

// Minimal integration test for session refresh extending expires_at

describe("Auth: session refresh", () => {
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

  test("refresh extends session expiry and sets cookies", async () => {
    const agent = request.agent(app);

    // Create user
    await User.create({
      name: "Test User Refresh",
      username: "testuser_refresh",
      email: "test_refresh@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    // Get CSRF token
    const { token: csrfToken, cookieHeader: csrfCookieHeader } = await getCsrf(
      agent
    );

    // Login
    const loginRes = await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader)
      .set("X-CSRF-Token", csrfToken)
      .send({ username: "testuser_refresh", password: "Aa!234567890" })
      .expect(200);

    const cookies = loginRes.headers["set-cookie"] || [];
    expect(cookies.join(";")).toMatch(/accessToken=/);
    expect(cookies.join(";")).toMatch(/refreshToken=/);

    const sessionId = loginRes.body?.data?.sessionId;
    expect(sessionId).toBeTruthy();

    const before = await Session.findByPk(sessionId);
    const oldExpiry = before.expires_at;

    // Call refresh endpoint (include CSRF as well for POST)
    const { token: csrfToken2, cookieHeader: csrfCookieHeader2 } =
      await getCsrf(agent);
    const refreshRes = await agent
      .post("/api/v1/auth/refresh-token")
      .set("Cookie", `${toCookieHeader(cookies)}; ${csrfCookieHeader2}`)
      .set("X-CSRF-Token", csrfToken2)
      .expect(200);

    const after = await Session.findByPk(sessionId);
    expect(new Date(after.expires_at).getTime()).toBeGreaterThan(
      new Date(oldExpiry).getTime()
    );

    const refreshCookies = refreshRes.headers["set-cookie"] || [];
    expect(refreshCookies.join(";")).toMatch(/accessToken=/);
    expect(refreshCookies.join(";")).toMatch(/refreshToken=/);
  });
});
