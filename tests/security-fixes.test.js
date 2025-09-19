/**
 * Security Fixes Verification Tests (Jest)
 * Verifies three critical security issues:
 * 1. Token exposure risk (cookies only, no JSON tokens)
 * 2. Query parameter tokens disabled
 * 3. Session expiry extension on refresh
 */

import request from "supertest";
import { app } from "../src/app.ts";
import sequelize from "../src/config/sequelize.ts";
import { User } from "../src/models/index.ts";
import { extractHttpToken } from "../src/utils/jwt.ts";
import { extractHttpToken as extractFromTokenExtractor } from "../src/utils/tokenExtractor.ts";

const testUser = {
  name: "Security Test User",
  username: "sectest",
  email: "sectest@example.com",
  password: "SecurePass123!",
  role: "lainnya",
  status: "active",
};

describe("Security fixes", () => {
  beforeAll(async () => {
    // Ensure clean DB state specific to this suite
    await sequelize.sync({ force: true });
    await User.create(testUser);
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test("does not expose tokens in JSON and sets them in cookies on login", async () => {
    const agent = request.agent(app);

    // CSRF route returns a stub token in test; header is harmless either way
    const csrfRes = await agent.get("/api/v1/csrf-token");
    const csrfToken = csrfRes.body?.token;

    const loginRes = await agent
      .post("/api/v1/auth/login")
      .set("X-CSRF-Token", csrfToken)
      .send({ username: testUser.username, password: testUser.password })
      .expect(200);

    const hasTokenInJson = Boolean(
      loginRes.body.data?.accessToken ||
        loginRes.body.data?.refreshToken ||
        loginRes.body.accessToken ||
        loginRes.body.refreshToken,
    );

    const cookies = loginRes.headers["set-cookie"] || [];
    const hasAccessTokenCookie = cookies.some((c) => c.includes("accessToken="));
    const hasRefreshTokenCookie = cookies.some((c) => c.includes("refreshToken="));

    expect(hasTokenInJson).toBe(false);
    expect(hasAccessTokenCookie).toBe(true);
    expect(hasRefreshTokenCookie).toBe(true);
  });

  test("rejects query parameter tokens across utilities and API", async () => {
    const mockReqWithQuery = { headers: {}, cookies: {}, query: { token: "fake.jwt.token" } };

    const jwtResult = extractHttpToken(mockReqWithQuery);
    const extractorResult = extractFromTokenExtractor(mockReqWithQuery);

    expect(jwtResult.token).toBeNull();
    expect(extractorResult.token).toBeNull();

    const agent = request.agent(app);
    const res = await agent.get("/api/v1/auth/me?token=fake.jwt.token");
    expect(res.status).toBe(401);
  });

  test("extends session expiry on refresh by issuing new cookies", async () => {
    const agent = request.agent(app);

    const csrfRes = await agent.get("/api/v1/csrf-token");
    const csrfToken = csrfRes.body?.token;

    await agent
      .post("/api/v1/auth/login")
      .set("X-CSRF-Token", csrfToken)
      .send({ username: testUser.username, password: testUser.password })
      .expect(200);

    await new Promise((r) => setTimeout(r, 500));

    const refreshRes = await agent
      .post("/api/v1/auth/refresh-token")
      .set("X-CSRF-Token", csrfToken)
      .expect(200);

    const newCookies = refreshRes.headers["set-cookie"] || [];
    const hasNewAccessToken = newCookies.some((c) => c.includes("accessToken="));
    const hasNewRefreshToken = newCookies.some((c) => c.includes("refreshToken="));

    expect(refreshRes.body.success).toBe(true);
    expect(hasNewAccessToken).toBe(true);
    expect(hasNewRefreshToken).toBe(true);
  });
});