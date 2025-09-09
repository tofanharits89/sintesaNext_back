import { SavedQuery, User } from "../src/models/index.js";
import sequelize from "../src/config/sequelize.js";

describe("SavedQuery Model", () => {
  let testUser;

  beforeAll(async () => {
    await sequelize.authenticate();
    testUser = await User.findByPk("39469013-df11-4d72-9f9c-6caa89fb70e5");
  });

  afterEach(async () => {
    await SavedQuery.destroy({ where: { user_id: testUser.id }, force: true });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe("Model Creation", () => {
    test("should create a saved query with valid data", async () => {
      const queryData = {
        name: "Test Query",
        description: "Test description",
        report_params: {
          tahun: "2024",
          tipeLaporan: "bulanan",
          pembulatan: "ribuan",
        },
        active_filters: ["filter1", "filter2"],
        filter_values: { filter1: "value1", filter2: "value2" },
        user_id: testUser.id,
      };

      const savedQuery = await SavedQuery.create(queryData);

      expect(savedQuery.id).toBeDefined();
      expect(savedQuery.name).toBe("Test Query");
      expect(savedQuery.description).toBe("Test description");
      expect(savedQuery.report_params).toEqual(queryData.report_params);
      expect(savedQuery.active_filters).toEqual(queryData.active_filters);
      expect(savedQuery.filter_values).toEqual(queryData.filter_values);
      expect(savedQuery.user_id).toBe(testUser.id);
      expect(savedQuery.createdAt).toBeDefined();
      expect(savedQuery.updatedAt).toBeDefined();
    });

    test("should fail to create query without required name", async () => {
      const queryData = {
        description: "Test description",
        report_params: { tahun: "2024" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      };

      await expect(SavedQuery.create(queryData)).rejects.toThrow();
    });

    test("should fail to create query without user_id", async () => {
      const queryData = {
        name: "Test Query",
        description: "Test description",
        report_params: { tahun: "2024" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
      };

      await expect(SavedQuery.create(queryData)).rejects.toThrow();
    });

    test("should fail to create query with invalid user_id", async () => {
      const queryData = {
        name: "Test Query",
        description: "Test description",
        report_params: { tahun: "2024" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: "invalid-user-id",
      };

      await expect(SavedQuery.create(queryData)).rejects.toThrow();
    });
  });

  describe("Model Validation", () => {
    test("should enforce unique constraint on name per user", async () => {
      const queryData = {
        name: "Duplicate Query",
        description: "First query",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      };

      await SavedQuery.create(queryData);

      // Try to create another query with same name for same user
      await expect(SavedQuery.create(queryData)).rejects.toThrow();
    });

    test("should allow same name for different users", async () => {
      const otherUser = await User.findByPk("51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab");

      const queryData1 = {
        name: "Same Name Query",
        description: "First user query",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      };

      const queryData2 = {
        name: "Same Name Query",
        description: "Second user query",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: otherUser.id,
      };

      const query1 = await SavedQuery.create(queryData1);
      const query2 = await SavedQuery.create(queryData2);

      expect(query1.name).toBe(query2.name);
      expect(query1.user_id).not.toBe(query2.user_id);

      // Clean up
      await SavedQuery.destroy({ where: { user_id: otherUser.id }, force: true });
    });

    test("should validate name length", async () => {
      const queryData = {
        name: "a".repeat(256), // 256 characters
        description: "Test description",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      };

      await expect(SavedQuery.create(queryData)).rejects.toThrow();
    });

    test("should validate description length", async () => {
      const queryData = {
        name: "Test Query",
        description: "a".repeat(1001), // 1001 characters
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      };

      await expect(SavedQuery.create(queryData)).rejects.toThrow();
    });
  });

  describe("Model Updates", () => {
    test("should update query successfully", async () => {
      const savedQuery = await SavedQuery.create({
        name: "Original Name",
        description: "Original description",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      });

      const updatedQuery = await savedQuery.update({
        name: "Updated Name",
        description: "Updated description",
      });

      expect(updatedQuery.name).toBe("Updated Name");
      expect(updatedQuery.description).toBe("Updated description");
      // updatedAt is verified in the next test; here we avoid comparing the same instance reference
    });

    test("should trigger updated_at on update", async () => {
      const savedQuery = await SavedQuery.create({
        name: "Test Query",
        description: "Test description",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      });

      const originalUpdatedAt = savedQuery.updatedAt;

      // Wait a moment to ensure timestamp difference
      await new Promise((resolve) => setTimeout(resolve, 10));

      await savedQuery.update({ name: "Updated Name" });

      expect(savedQuery.updatedAt).not.toEqual(originalUpdatedAt);
    });
  });

  describe("Model Associations", () => {
    test("should have association with User model", async () => {
      const savedQuery = await SavedQuery.create({
        name: "Test Query",
        description: "Test description",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: testUser.id,
      });

      const queryWithUser = await SavedQuery.findByPk(savedQuery.id, {
        include: [{ model: User, as: "user" }],
      });

      expect(queryWithUser.user).toBeDefined();
      expect(queryWithUser.user.id).toBe(testUser.id);
    });

    test("should cascade delete when user is deleted", async () => {
      // Create a temporary user for this test
      const tempUser = await User.create({
        username: `tempuser_${Date.now()}`,
        name: "Temp User",
        email: `temp_${Date.now()}@example.com`,
        password: "hashedpassword",
        role: "user",
      });

      const savedQuery = await SavedQuery.create({
        name: "Test Query",
        description: "Test description",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: ["filter1"],
        filter_values: { filter1: "value1" },
        user_id: tempUser.id,
      });

      // Delete the user
      await tempUser.destroy();

      // Check that the saved query is also deleted
      const deletedQuery = await SavedQuery.findByPk(savedQuery.id);
      expect(deletedQuery).toBeNull();
    });
  });

  describe("JSON Field Handling", () => {
    test("should properly store and retrieve JSON fields", async () => {
      const complexReportParams = {
        tahun: "2024",
        tipeLaporan: "bulanan",
        pembulatan: "ribuan",
        nested: {
          level1: {
            level2: "deep value",
          },
        },
      };

      const complexFilterValues = {
        dateRange: {
          start: "2024-01-01",
          end: "2024-12-31",
        },
        categories: ["cat1", "cat2", "cat3"],
        settings: {
          includeZero: true,
          sortOrder: "desc",
        },
      };

      const savedQuery = await SavedQuery.create({
        name: "Complex Query",
        description: "Query with complex JSON data",
        report_params: complexReportParams,
        active_filters: ["dateRange", "categories", "settings"],
        filter_values: complexFilterValues,
        user_id: testUser.id,
      });

      const retrievedQuery = await SavedQuery.findByPk(savedQuery.id);

      expect(retrievedQuery.report_params).toEqual(complexReportParams);
      expect(retrievedQuery.filter_values).toEqual(complexFilterValues);
      expect(retrievedQuery.active_filters).toEqual(["dateRange", "categories", "settings"]);
    });

    test("should handle empty JSON objects", async () => {
      const savedQuery = await SavedQuery.create({
        name: "Empty JSON Query",
        description: "Query with empty JSON fields",
        report_params: { tahun: "2024", tipeLaporan: "bulanan", pembulatan: "ribuan" },
        active_filters: [],
        filter_values: {},
        user_id: testUser.id,
      });

      const retrievedQuery = await SavedQuery.findByPk(savedQuery.id);
      const json = retrievedQuery.toJSON();

      expect(json.reportParams).toEqual({
        tahun: "2024",
        tipeLaporan: "bulanan",
        pembulatan: "ribuan",
      });
      expect(json.activeFilters).toEqual([]);
      expect(json.filterValues).toEqual({});
    });
  });

  describe("Query Operations", () => {
    beforeEach(async () => {
      // Create test data
      for (let i = 1; i <= 5; i++) {
        await SavedQuery.create({
          name: `Query ${i}`,
          description: `Description ${i}`,
          report_params: {
            tahun: "2024",
            tipeLaporan: "bulanan",
            pembulatan: "ribuan",
            sequence: i,
          },
          active_filters: [`filter${i}`],
          filter_values: { [`filter${i}`]: `value${i}` },
          user_id: testUser.id,
        });
      }
    });

    test("should find queries by user", async () => {
      const queries = await SavedQuery.findAll({
        where: { user_id: testUser.id },
        order: [["created_at", "ASC"]],
      });

      expect(queries).toHaveLength(5);
      expect(queries[0].name).toBe("Query 1");
      expect(queries[4].name).toBe("Query 5");
    });

    test("should search queries by name", async () => {
      const queries = await SavedQuery.findAll({
        where: {
          user_id: testUser.id,
          name: { [sequelize.Sequelize.Op.like]: "%Query 3%" },
        },
      });

      expect(queries).toHaveLength(1);
      expect(queries[0].name).toBe("Query 3");
    });

    test("should count queries for user", async () => {
      const count = await SavedQuery.count({
        where: { user_id: testUser.id },
      });

      expect(count).toBe(5);
    });

    test("should order queries by creation date", async () => {
      const queries = await SavedQuery.findAll({
        where: { user_id: testUser.id },
        order: [["created_at", "DESC"]],
      });

      expect(queries).toHaveLength(5);
      // Most recent first (by creation order, not name)
      expect(queries[0].name).toBe("Query 5");
      expect(queries[4].name).toBe("Query 1");
    });
  });
});
