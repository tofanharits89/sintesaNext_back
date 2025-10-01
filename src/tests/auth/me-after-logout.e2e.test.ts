import request from "supertest";
import { Session, User } from "../../models/index.js";
import { generateAccessToken, generateRefreshToken } from "../../utils/jwt.js";
import SessionService from "../../services/sessionService.js";
import { createApp as createAppFactory } from "../../app.js";

const API_PREFIX = process.env.API_PREFIX || "/api/v1";

describe("E2E: /auth/me returns 401 after logout", () => {
  let app: any;
  let server: any;
  let user: any;
  let accessToken: string;
  let refreshToken: string;
  let session: any;

  beforeAll(async () => {
    app = (createAppFactory as any).default?.() || (createAppFactory as any)();
    server = app.listen();
  });

  afterAll(async () => {
    if (server) server.close();
  });

  beforeEach(async () => {
    SessionService.clearCache?.();

    user = await (User as any).create({
      username: "e2e_me_logout_user",
      name: "E2E Me Logout User",
      email: "e2e-me-logout@example.com",
      password: "Aa!234567890",
      role: "lainnya",
      status: "active",
    });

    const payload = { id: user.id, userId: user.id, username: user.username, role: user.role } as any;
    const access = await generateAccessToken(payload);
    const refresh = await generateRefreshToken(payload);
    accessToken = access.token;
    refreshToken = refresh.token;

    const crypto = await import("crypto");
    session = await (Session as any).create({
      user_id: user.id,
      token_hash: crypto.createHash("sha256").update(accessToken).digest("hex"),
      refresh_token_hash: crypto.createHash("sha256").update(refreshToken).digest("hex"),
      user_agent: "jest",
      ip_address: "127.0.0.1",
      expires_at: new Date(Date.now() + 60 * 60 * 1000),
      is_active: true,
      last_activity: new Date(),
    });
  });

  afterEach(async () => {
    try { if (session) await (Session as any).destroy({ where: { id: session.id } }); } catch {}
    try { if (user) await (User as any).destroy({ where: { id: user.id } }); } catch {}
  });

  it("returns 200 before logout and 401 after logout", async () => {
    // Should be authenticated
    await request(server)
      .get(`${API_PREFIX}/auth/me`)
      .set("Cookie", [`accessToken=${accessToken}; Path=/`, `refreshToken=${refreshToken}; Path=/`])
      .set("User-Agent", "jest")
      .expect(200);

    // Logout including Authorization to deactivate that exact session
    await request(server)
      .post(`${API_PREFIX}/auth/logout`)
      .set("Cookie", [`accessToken=${accessToken}; Path=/`, `refreshToken=${refreshToken}; Path=/`])
      .set("Authorization", `Bearer ${accessToken}`)
      .set("X-CSRF-Token", "test-csrf-token")
      .send({})
      .expect(200);

    // Now me should be unauthorized
    await request(server)
      .get(`${API_PREFIX}/auth/me`)
      .set("Cookie", [`accessToken=${accessToken}; Path=/`])
      .set("User-Agent", "jest")
      .expect(401);
  });
});
