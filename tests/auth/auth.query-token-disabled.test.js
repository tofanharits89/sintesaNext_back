import request from "supertest";
import { app } from "../../src/app.js";
import sequelize from "../../src/config/sequelize.js";
import { User } from "../../src/models/index.js";

describe("Auth: query token disabled in production", () => {
  const prevEnv = process.env.NODE_ENV;
  beforeAll(async () => {
    process.env.NODE_ENV = "production";
    await sequelize.sync();
  });
  afterAll(async () => {
    process.env.NODE_ENV = prevEnv;
    await sequelize.close();
  });

  test("token in query is ignored in production", async () => {
    const agent = request.agent(app);

    await User.create({
      name: "Test User Query",
      username: "testuser_query",
      email: "test_query@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    // No auth setup; directly hit an authenticated endpoint with token in query
    const res = await agent.get("/api/v1/auth/status?token=fake.jwt.here");
    // Should be rejected by authenticate middleware (since token from query not accepted)
    expect([401, 403]).toContain(res.status);
  });
});
