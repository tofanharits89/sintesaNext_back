import request from "supertest";
import { app } from "../../src/app.js";
import sequelize from "../../src/config/sequelize.js";
import { User } from "../../src/models/index.js";

describe("Auth: cookie-only transport", () => {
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

  test("login does not return tokens in JSON but sets cookies", async () => {
    const agent = request.agent(app);

    await User.create({
      name: "Test User Cookie",
      username: "testuser_cookie",
      email: "test_cookie@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    const { token: csrfToken, cookieHeader: csrfCookieHeader } = await getCsrf(
      agent
    );

    const res = await agent
      .post("/api/v1/auth/login")
      .set("Cookie", csrfCookieHeader)
      .set("X-CSRF-Token", csrfToken)
      .send({ username: "testuser_cookie", password: "Aa!234567890" })
      .expect(200);

    expect(res.body?.data?.accessToken).toBeUndefined();
    expect(res.body?.data?.refreshToken).toBeUndefined();

    const cookies = res.headers["set-cookie"] || [];
    expect(cookies.join(";")).toMatch(/accessToken=/);
    expect(cookies.join(";")).toMatch(/refreshToken=/);
  });
});
