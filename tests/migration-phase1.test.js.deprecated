/**
 * Migration Phase 1 Tests
 *
 * Tests to ensure TypeScript migration doesn't break existing functionality.
 * These tests verify the behavior before and after migration.
 */

import { jest } from "@jest/globals";
import sequelize from "../src/config/sequelize.js";
import { User, Session } from "../src/models/index.js";

describe("Migration Phase 1 - Models & Database Config", () => {
  beforeAll(async () => {
    // Ensure clean state
    await sequelize.sync({ force: true });
  });

  afterEach(async () => {
    // Clean up after each test
    await Session.destroy({ where: {}, force: true });
    await User.destroy({ where: {}, force: true });
  });

  describe("Sequelize Configuration", () => {
    test("should connect to database successfully", async () => {
      await expect(sequelize.authenticate()).resolves.not.toThrow();
    });

    test("should use correct dialect for test environment", () => {
      expect(sequelize.getDialect()).toBe("sqlite");
    });

    test("should have correct configuration options", () => {
      const options = sequelize.options;
      expect(options.define.timestamps).toBe(true);
      expect(options.define.underscored).toBe(true);
      expect(options.define.freezeTableName).toBe(true);
    });
  });

  describe("User Model", () => {
    test("should create user with all required fields", async () => {
      const userData = {
        name: "Test User",
        username: "testuser",
        email: "test@example.com",
        password: "plainpassword",
        role: "lainnya",
      };

      const user = await User.create(userData);

      expect(user.id).toBeDefined();
      expect(user.name).toBe(userData.name);
      expect(user.username).toBe(userData.username);
      expect(user.email).toBe(userData.email);
      expect(user.role).toBe(userData.role);
      expect(user.status).toBe("active"); // default value
      expect(user.login_attempts).toBe(0); // default value

      // Password should be hashed
      expect(user.password).not.toBe("plainpassword");
      expect(user.password).toMatch(/^\$2[ab]\$/);
    });

    test("should enforce unique constraints", async () => {
      const userData = {
        name: "Test User",
        username: "testuser",
        email: "test@example.com",
        password: "password123",
        role: "lainnya",
      };

      await User.create(userData);

      // Try to create another user with same username
      await expect(User.create({ ...userData, email: "different@example.com" })).rejects.toThrow();

      // Try to create another user with same email
      await expect(
        User.create({ ...userData, username: "different", email: userData.email }),
      ).rejects.toThrow();
    });

    test("should validate email format", async () => {
      const userData = {
        name: "Test User",
        username: "testuser",
        email: "invalid-email",
        password: "password123",
        role: "lainnya",
      };

      await expect(User.create(userData)).rejects.toThrow();
    });

    test("should exclude password from JSON output", async () => {
      const userData = {
        name: "Test User",
        username: "testuser",
        email: "test@example.com",
        password: "password123",
        role: "lainnya",
      };

      const user = await User.create(userData);
      const json = user.toJSON();

      expect(json.password).toBeUndefined();
      expect(json.name).toBe(userData.name);
      expect(json.username).toBe(userData.username);
    });

    test("should support all role types", async () => {
      const roles = ["super_admin", "co_admin", "kantor_pusat", "kanwil_djpb", "kppn", "lainnya"];

      for (let i = 0; i < roles.length; i++) {
        const role = roles[i];
        const userData = {
          name: `Test User ${i}`,
          username: `testuser${i}`,
          email: `test${i}@example.com`,
          password: "password123",
          role: role,
        };

        const user = await User.create(userData);
        expect(user.role).toBe(role);
      }
    });

    test("should handle optional fields correctly", async () => {
      const userData = {
        name: "Test User",
        username: "testuser",
        email: "test@example.com",
        password: "password123",
        role: "kanwil_djpb",
        kd_kanwil: "010",
        nm_kanwil: "Kanwil Jakarta I",
        kd_kppn: "001",
        nm_kppn: "KPPN Jakarta I",
        limit_kode_ba: "BA001,BA002",
      };

      const user = await User.create(userData);

      expect(user.kd_kanwil).toBe(userData.kd_kanwil);
      expect(user.nm_kanwil).toBe(userData.nm_kanwil);
      expect(user.kd_kppn).toBe(userData.kd_kppn);
      expect(user.nm_kppn).toBe(userData.nm_kppn);
      expect(user.limit_kode_ba).toBe(userData.limit_kode_ba);
    });
  });

  describe("Session Model", () => {
    let testUser;

    beforeEach(async () => {
      testUser = await User.create({
        name: "Test User",
        username: "testuser",
        email: "test@example.com",
        password: "password123",
        role: "lainnya",
      });
    });

    test("should create session with required fields", async () => {
      const sessionData = {
        user_id: testUser.id,
        token_hash: "a".repeat(64),
        refresh_token_hash: "b".repeat(64),
        user_agent: "Test Browser",
        ip_address: "127.0.0.1",
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
      };

      const session = await Session.create(sessionData);

      expect(session.id).toBeDefined();
      expect(session.user_id).toBe(testUser.id);
      expect(session.token_hash).toBe(sessionData.token_hash);
      expect(session.refresh_token_hash).toBe(sessionData.refresh_token_hash);
      expect(session.user_agent).toBe(sessionData.user_agent);
      expect(session.ip_address).toBe(sessionData.ip_address);
      expect(session.is_active).toBe(true); // default value
      expect(session.last_activity).toBeDefined();
    });

    test("should enforce foreign key constraint", async () => {
      const sessionData = {
        user_id: "non-existent-user-id",
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      };

      await expect(Session.create(sessionData)).rejects.toThrow();
    });

    test("should cascade delete when user is deleted", async () => {
      const session = await Session.create({
        user_id: testUser.id,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      expect(await Session.findByPk(session.id)).toBeTruthy();

      await testUser.destroy();

      expect(await Session.findByPk(session.id)).toBeNull();
    });
  });

  describe("Model Associations", () => {
    let testUser;

    beforeEach(async () => {
      testUser = await User.create({
        name: "Test User",
        username: "testuser",
        email: "test@example.com",
        password: "password123",
        role: "lainnya",
      });
    });

    test("should establish User -> Session association", async () => {
      const session1 = await Session.create({
        user_id: testUser.id,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const session2 = await Session.create({
        user_id: testUser.id,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const userWithSessions = await User.findByPk(testUser.id, {
        include: [{ model: Session, as: "sessions" }],
      });

      expect(userWithSessions.sessions).toHaveLength(2);
      expect(userWithSessions.sessions[0].user_id).toBe(testUser.id);
      expect(userWithSessions.sessions[1].user_id).toBe(testUser.id);
    });

    test("should establish Session -> User association", async () => {
      const session = await Session.create({
        user_id: testUser.id,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      const sessionWithUser = await Session.findByPk(session.id, {
        include: [{ model: User, as: "user" }],
      });

      expect(sessionWithUser.user.id).toBe(testUser.id);
      expect(sessionWithUser.user.username).toBe(testUser.username);
    });
  });

  describe("Model Export Compatibility", () => {
    test("should export User model correctly", () => {
      expect(User).toBeDefined();
      expect(typeof User.create).toBe("function");
      expect(typeof User.findByPk).toBe("function");
      expect(typeof User.findOne).toBe("function");
    });

    test("should export Session model correctly", () => {
      expect(Session).toBeDefined();
      expect(typeof Session.create).toBe("function");
      expect(typeof Session.findByPk).toBe("function");
      expect(typeof Session.findOne).toBe("function");
    });

    test("should maintain model associations", () => {
      expect(User.associations.sessions).toBeDefined();
      expect(Session.associations.user).toBeDefined();
    });
  });

  describe("Database Sync Functions", () => {
    test("should export testConnection function", async () => {
      const { testConnection } = await import("../src/config/sequelize.js");
      expect(typeof testConnection).toBe("function");

      const result = await testConnection();
      expect(result).toBe(true);
    });

    test("should export syncDatabase function", async () => {
      const { syncDatabase } = await import("../src/config/sequelize.js");
      expect(typeof syncDatabase).toBe("function");

      const result = await syncDatabase();
      expect(result).toBe(true);
    });
  });
});
