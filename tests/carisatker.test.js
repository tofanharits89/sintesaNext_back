import request from "supertest";
import { app } from "../src/app.js";
import sequelize from "../src/config/sequelize.js";
import Carisatker from "../src/models/Carisatker.js";

describe("Carisatker API", () => {
  let authToken;

  beforeAll(async () => {
    // Connect to test database
    await sequelize.authenticate();

    // Ensure a known Carisatker record exists for lookup tests
    await Carisatker.findOrCreate({
      where: { kdsatker: "000017" },
      defaults: {
        nmsatker: "SEKRETARIAT JENDERAL",
        kddept: "015",
        nmdept: "KEMENTERIAN KEUANGAN",
      },
    });

    // Issue a valid JWT for the seeded test user
    authToken = global.testUtils.issueToken({
      id: "39469013-df11-4d72-9f9c-6caa89fb70e5",
      userId: "39469013-df11-4d72-9f9c-6caa89fb70e5",
      username: "user",
      role: "lainnya",
    });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe("GET /api/v1/carisatker", () => {
    test("should return 401 without auth token", async () => {
      const response = await request(app)
        .get("/api/v1/carisatker")
        .expect(401);

      // Check the actual response structure
      expect(response.body).toHaveProperty("error");
      expect(response.body.error).toHaveProperty("code", "AUTHENTICATION_ERROR");
      expect(response.body.error).toHaveProperty("message", "No token provided");
    });

    test("should return carisatker data with valid auth token", async () => {
      const response = await request(app)
        .get("/api/v1/carisatker")
        .set("Authorization", `Bearer ${authToken}`)
        .expect("Content-Type", /json/);

      expect(response.body).toHaveProperty("success", true);
      expect(response.body).toHaveProperty("data");
      expect(Array.isArray(response.body.data)).toBe(true);
    });

    test("should return filtered results with search parameter", async () => {
      const response = await request(app)
        .get("/api/v1/carisatker?search=SEKRETARIAT")
        .set("Authorization", `Bearer ${authToken}`)
        .expect("Content-Type", /json/);

      expect(response.body).toHaveProperty("success", true);
      expect(response.body).toHaveProperty("data");
    });
  });

  describe("GET /api/v1/carisatker/:kdsatker", () => {
    test("should return specific carisatker data", async () => {
      const response = await request(app)
        .get("/api/v1/carisatker/000017")
        .set("Authorization", `Bearer ${authToken}`)
        .expect("Content-Type", /json/);

      expect(response.body).toHaveProperty("success", true);
      expect(response.body).toHaveProperty("data");
    });

    test("should return 400 for invalid kdsatker format", async () => {
      const response = await request(app)
        .get("/api/v1/carisatker/invalid@code")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(400);

      expect(response.body).toHaveProperty("success", false);
      expect(response.body).toHaveProperty("message", "Validation failed");
    });
  });
});
