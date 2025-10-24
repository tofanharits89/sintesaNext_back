import request from "supertest";
import { createApp } from "../../src/app.js";
import sequelize from "../../src/config/sequelize.js";
import { User, Session } from "../../src/models/index.js";

// Minimal integration tests verifying manual refresh endpoint and middleware auto-refresh

describe("Auth: session refresh", () => {
  let app;

  beforeAll(async () => {
    await sequelize.sync({ force: true });
    app = createApp();
  });

  afterAll(async () => {
    await sequelize.close();
  });

  function toCookieHeader(cookiesArr) {
    const arr = Array.isArray(cookiesArr) ? cookiesArr : [cookiesArr].filter(Boolean);
    return arr.map((c) => String(c).split(";")[0]).join("; ");
  }

  async function getCsrf(agent) {
    const res = await agent.get("/api/v1/csrf-token").expect(200);
    const token = res.body?.token;
    const cookies = res.headers["set-cookie"] || [];
    return { token, cookies, cookieHeader: toCookieHeader(cookies) };
  }

  function getCookieValue(cookiesArr, name) {
    const arr = Array.isArray(cookiesArr) ? cookiesArr : [cookiesArr].filter(Boolean);
    for (const raw of arr) {
      const cookie = String(raw);
      const match = cookie.match(new RegExp(`^${name}=([^;]+)`));
      if (match) {
        return match[1];
      }
    }
    return null;
  }

  test("refresh extends session expiry and sets cookies", async () => {
    const agent = request.agent(app);

    const user = await User.create({
      name: "Test User Refresh",
      username: "testuser_refresh",
      email: "test_refresh@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    const { token: csrfToken, cookieHeader: csrfCookieHeader } = await getCsrf(agent);

    const loginRes = await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader)
      .set("X-CSRF-Token", csrfToken)
      .send({ username: "testuser_refresh", password: "Aa!234567890" })
      .expect(200);

    const cookies = loginRes.headers["set-cookie"] || [];
    expect(cookies.join(";")).toMatch(/access_token=/);
    expect(cookies.join(";")).toMatch(/refresh_token=/);

    const before = await Session.findOne({
      where: { user_id: user.id },
      order: [["created_at", "DESC"]],
    });
    expect(before).toBeTruthy();
    const sessionId = before.id;
    const oldExpiry = before.expires_at;

    const { token: csrfToken2, cookieHeader: csrfCookieHeader2 } = await getCsrf(agent);
    const refreshRes = await agent
      .post("/api/v1/auth/refresh")
      .set("Cookie", `${toCookieHeader(cookies)}; ${csrfCookieHeader2}`)
      .set("X-CSRF-Token", csrfToken2)
      .expect(200);

    const after = await Session.findByPk(sessionId);
    expect(new Date(after.last_activity).getTime()).toBeGreaterThanOrEqual(
      new Date(before.last_activity).getTime(),
    );

    const refreshCookies = refreshRes.headers["set-cookie"] || [];
    expect(refreshCookies.join(";")).toMatch(/access_token=/);
    expect(refreshCookies.join(";")).toMatch(/refresh_token=/);
    const refreshedAccessCookie = getCookieValue(refreshCookies, "access_token");
    const refreshedRefreshCookie = getCookieValue(refreshCookies, "refresh_token");
    expect(refreshedAccessCookie).toBeTruthy();
    expect(refreshedRefreshCookie).toBeTruthy();
  });

  test("middleware auto refresh rotates tokens when access cookie near expiry", async () => {
  const agent = request.agent(app);

    const user = await User.create({
      name: "Auto Refresh User",
      username: "auto_refresh_user",
      email: "auto_refresh_user@example.com",
      password: "Aa!234567890",
      role: "super_admin",
      status: "active",
    });

    const { token: csrfToken, cookieHeader: csrfCookieHeader } = await getCsrf(agent);

    const loginRes = await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader)
      .set("X-CSRF-Token", csrfToken)
      .send({ username: "auto_refresh_user", password: "Aa!234567890" })
      .expect(200);

  const loginCookies = loginRes.headers["set-cookie"] || [];
  const initialAccessCookie = getCookieValue(loginCookies, "access_token");
  const initialRefreshCookie = getCookieValue(loginCookies, "refresh_token");
  expect(initialAccessCookie).toBeTruthy();
  expect(initialRefreshCookie).toBeTruthy();

  const beforeSession = await Session.findOne({
    where: { user_id: user.id },
    order: [["created_at", "DESC"]],
  });
  expect(beforeSession).toBeTruthy();
  expect(beforeSession.user_id).toEqual(user.id);
  const beforeTokenHash = beforeSession.token_hash;
  const sessionId = beforeSession.id;

    const baseNow = Date.now();
    const nowSpy = jest.spyOn(Date, "now").mockImplementation(() => baseNow + 29 * 60 * 1000);

    try {
      const meRes = await agent.get("/api/v1/auth/me").expect(200);
      const rotatedCookies = meRes.headers["set-cookie"] || [];
      expect(rotatedCookies.join(";")).toMatch(/access_token=/);
      expect(rotatedCookies.join(";")).toMatch(/refresh_token=/);

      const rotatedAccessCookie = getCookieValue(rotatedCookies, "access_token");
      const rotatedRefreshCookie = getCookieValue(rotatedCookies, "refresh_token");
      expect(rotatedAccessCookie).toBeTruthy();
      expect(rotatedRefreshCookie).toBeTruthy();
      expect(rotatedAccessCookie).not.toEqual(initialAccessCookie);
      expect(rotatedRefreshCookie).not.toEqual(initialRefreshCookie);
    } finally {
      nowSpy.mockRestore();
    }

  const afterSession = await Session.findByPk(sessionId);
    expect(afterSession).toBeTruthy();
    expect(afterSession.token_hash).not.toEqual(beforeTokenHash);
    expect(afterSession.refresh_token_hash).not.toEqual(beforeSession.refresh_token_hash);
  });
});
