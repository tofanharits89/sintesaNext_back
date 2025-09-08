import { SavedQueryService } from "../src/services/savedQueryService.js";
import { SavedQuery } from "../src/models/index.js";
import sequelize from "../src/config/sequelize.js";

describe("SavedQueryService", () => {
  let testUserId;
  let testQueryData;

  beforeAll(async () => {
    // Connect to test database
    await sequelize.authenticate();
  });

  beforeEach(() => {
    // Reset test data before each test - using existing user ID
    testUserId = "39469013-df11-4d72-9f9c-6caa89fb70e5"; // 'user' from database
    testQueryData = {
      name: "Test Query",
      description: "Test query description",
      reportParams: {
        tahun: "2024",
        tipeLaporan: "bulanan",
        pembulatan: "ribuan",
      },
      activeFilters: ["filter1", "filter2"],
      filterValues: {
        filter1: "value1",
        filter2: "value2",
      },
      userId: testUserId,
    };
  });

  afterEach(async () => {
    // Clean up test data after each test
    await SavedQuery.destroy({ where: { user_id: testUserId }, force: true });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe("createQuery", () => {
    test("should create a new saved query successfully", async () => {
      const result = await SavedQueryService.createQuery(testQueryData);

      expect(result).toBeDefined();
      expect(result.id).toBeDefined();
      expect(result.name).toBe(testQueryData.name);
      expect(result.description).toBe(testQueryData.description);
      expect(result.user_id).toBe(testUserId);
    });

    test("should throw error when required fields are missing", async () => {
      const invalidData = { ...testQueryData };
      delete invalidData.name;

      await expect(SavedQueryService.createQuery(invalidData)).rejects.toThrow();
    });

    test("should throw error when report params are invalid", async () => {
      const invalidData = {
        ...testQueryData,
        reportParams: { tahun: "2024" }, // Missing required fields
      };

      await expect(SavedQueryService.createQuery(invalidData)).rejects.toThrow();
    });

    test("should throw error when active filters is not an array", async () => {
      const invalidData = {
        ...testQueryData,
        activeFilters: "not-an-array",
      };

      await expect(SavedQueryService.createQuery(invalidData)).rejects.toThrow();
    });

    test("should throw error when filter values is not an object", async () => {
      const invalidData = {
        ...testQueryData,
        filterValues: "not-an-object",
      };

      await expect(SavedQueryService.createQuery(invalidData)).rejects.toThrow();
    });
  });

  describe("getUserQueries", () => {
    beforeEach(async () => {
      // Create test queries with unique names using timestamp
      const timestamp = Date.now();
      await SavedQuery.create({
        name: `Query 1 ${timestamp}`,
        description: "First query",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUserId,
      });

      await SavedQuery.create({
        name: `Query 2 ${timestamp}`,
        description: "Second query",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUserId,
      });

      // Create query for different user (using existing user ID)
      await SavedQuery.create({
        name: `Other User Query ${timestamp}`,
        description: "Query from other user",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab", // 'coadmin' user
      });
    });

    test("should return user queries with pagination", async () => {
      const result = await SavedQueryService.getUserQueries(testUserId);

      expect(result.queries).toHaveLength(2);
      expect(result.pagination.total).toBe(2);
      expect(result.pagination.page).toBe(1);
      expect(result.pagination.limit).toBe(20);
      expect(result.pagination.totalPages).toBe(1);
    });

    test("should filter queries by search term", async () => {
      const result = await SavedQueryService.getUserQueries(testUserId, {
        search: "Query 1",
      });

      expect(result.queries).toHaveLength(1);
      expect(result.queries[0].name).toContain("Query 1");
    });

    test("should handle pagination correctly", async () => {
      const result = await SavedQueryService.getUserQueries(testUserId, {
        page: 1,
        limit: 1,
      });

      expect(result.queries).toHaveLength(1);
      expect(result.pagination.total).toBe(2);
      expect(result.pagination.totalPages).toBe(2);
    });

    test("should return empty result for non-existent user", async () => {
      const result = await SavedQueryService.getUserQueries("non-existent-user");

      expect(result.queries).toHaveLength(0);
      expect(result.pagination.total).toBe(0);
    });
  });

  describe("getQueryById", () => {
    let testQuery;

    beforeEach(async () => {
      testQuery = await SavedQuery.create({
        name: "Test Query",
        description: "Test description",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUserId,
      });
    });

    test("should return query when found and user owns it", async () => {
      const result = await SavedQueryService.getQueryById(testQuery.id, testUserId);

      expect(result).toBeDefined();
      expect(result.id).toBe(testQuery.id);
      expect(result.name).toBe("Test Query");
    });

    test("should return null when query not found", async () => {
      const result = await SavedQueryService.getQueryById("non-existent-id", testUserId);

      expect(result).toBeNull();
    });

    test("should return null when user does not own the query", async () => {
      const result = await SavedQueryService.getQueryById(
        testQuery.id,
        "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab",
      );

      expect(result).toBeNull();
    });
  });

  describe("updateQuery", () => {
    let testQuery;

    beforeEach(async () => {
      testQuery = await SavedQuery.create({
        name: "Original Name",
        description: "Original description",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUserId,
      });
    });

    test("should update query successfully", async () => {
      const updateData = {
        name: "Updated Name",
        description: "Updated description",
      };

      const result = await SavedQueryService.updateQuery(testQuery.id, testUserId, updateData);

      expect(result).toBeDefined();
      expect(result.name).toBe("Updated Name");
      expect(result.description).toBe("Updated description");
    });

    test("should return null when query not found", async () => {
      const result = await SavedQueryService.updateQuery("non-existent-id", testUserId, {
        name: "New Name",
      });

      expect(result).toBeNull();
    });

    test("should return null when user does not own the query", async () => {
      const result = await SavedQueryService.updateQuery(
        testQuery.id,
        "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab",
        {
          name: "New Name",
        },
      );

      expect(result).toBeNull();
    });

    test("should validate updated data", async () => {
      await expect(
        SavedQueryService.updateQuery(testQuery.id, testUserId, {
          name: "", // Empty name should fail validation
        }),
      ).rejects.toThrow();
    });
  });

  describe("deleteQuery", () => {
    let testQuery;

    beforeEach(async () => {
      testQuery = await SavedQuery.create({
        name: "Query to Delete",
        description: "This will be deleted",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUserId,
      });
    });

    test("should delete query successfully", async () => {
      const result = await SavedQueryService.deleteQuery(testQuery.id, testUserId);

      expect(result).toBe(true);

      // Verify query is deleted
      const deletedQuery = await SavedQuery.findByPk(testQuery.id);
      expect(deletedQuery).toBeNull();
    });

    test("should return false when query not found", async () => {
      const result = await SavedQueryService.deleteQuery("non-existent-id", testUserId);

      expect(result).toBe(false);
    });

    test("should return false when user does not own the query", async () => {
      const result = await SavedQueryService.deleteQuery(
        testQuery.id,
        "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab",
      );

      expect(result).toBe(false);
    });
  });

  describe("isNameExists", () => {
    beforeEach(async () => {
      await SavedQuery.create({
        name: "Existing Query",
        description: "Already exists",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUserId,
      });
    });

    test("should return true when name exists for user", async () => {
      const result = await SavedQueryService.isNameExists(testUserId, "Existing Query");

      expect(result).toBe(true);
    });

    test("should return false when name does not exist for user", async () => {
      const result = await SavedQueryService.isNameExists(testUserId, "Non-existent Query");

      expect(result).toBe(false);
    });

    test("should return false when name exists for different user", async () => {
      const result = await SavedQueryService.isNameExists(
        "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab",
        "Existing Query",
      );

      expect(result).toBe(false);
    });

    test("should exclude specified ID from check", async () => {
      const existingQuery = await SavedQuery.findOne({
        where: { name: "Existing Query", user_id: testUserId },
      });

      const result = await SavedQueryService.isNameExists(
        testUserId,
        "Existing Query",
        existingQuery.id,
      );

      expect(result).toBe(false);
    });
  });

  describe("getUserQueryStats", () => {
    beforeEach(async () => {
      // Create multiple queries for testing
      for (let i = 1; i <= 7; i++) {
        await SavedQuery.create({
          name: `Query ${i}`,
          description: `Query ${i} description`,
          report_params: testQueryData.reportParams,
          active_filters: testQueryData.activeFilters,
          filter_values: testQueryData.filterValues,
          user_id: testUserId,
        });
      }
    });

    test("should return correct query statistics", async () => {
      const result = await SavedQueryService.getUserQueryStats(testUserId);

      expect(result.totalQueries).toBe(7);
      expect(result.recentQueries).toHaveLength(5);
      // Check that we have recent queries (order may vary due to timing)
      expect(result.recentQueries[0].name).toMatch(/^Query \d+$/);
    });

    test("should return zero stats for user with no queries", async () => {
      const result = await SavedQueryService.getUserQueryStats("user-with-no-queries");

      expect(result.totalQueries).toBe(0);
      expect(result.recentQueries).toHaveLength(0);
    });
  });

  describe("bulkDeleteQueries", () => {
    let queryIds;

    beforeEach(async () => {
      // Clean up any existing data first
      await SavedQuery.destroy({
        where: {
          user_id: [testUserId, "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab"],
        },
        force: true,
      });

      const queries = [];
      for (let i = 1; i <= 3; i++) {
        const query = await SavedQuery.create({
          name: `Bulk Query ${i}`,
          description: `Bulk query ${i} description`,
          report_params: testQueryData.reportParams,
          active_filters: testQueryData.activeFilters,
          filter_values: testQueryData.filterValues,
          user_id: testUserId,
        });
        queries.push(query);
      }
      queryIds = queries.map((q) => q.id);

      // Create query for different user with unique name
      await SavedQuery.create({
        name: `Other User Query ${Date.now()}`,
        description: "Should not be deleted",
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab",
      });
    });

    test("should delete multiple queries successfully", async () => {
      const result = await SavedQueryService.bulkDeleteQueries(queryIds, testUserId);

      expect(result).toBe(3);

      // Verify queries are deleted
      const remainingQueries = await SavedQuery.findAll({
        where: { user_id: testUserId },
      });
      expect(remainingQueries).toHaveLength(0);

      // Verify other user's query is not deleted
      const otherUserQueries = await SavedQuery.findAll({
        where: { user_id: "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab" },
      });
      expect(otherUserQueries).toHaveLength(1);
    });

    test("should return 0 when no queries match", async () => {
      const result = await SavedQueryService.bulkDeleteQueries(["non-existent-id"], testUserId);

      expect(result).toBe(0);
    });

    test("should only delete queries owned by the user", async () => {
      const result = await SavedQueryService.bulkDeleteQueries(
        queryIds,
        "51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab",
      );

      expect(result).toBe(0);

      // Verify original queries still exist
      const remainingQueries = await SavedQuery.findAll({
        where: { user_id: testUserId },
      });
      expect(remainingQueries).toHaveLength(3);
    });
  });
});
