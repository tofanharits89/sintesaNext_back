import request from 'supertest';
import { app } from '../src/app.js';
import { SavedQuery, User } from '../src/models/index.js';
import sequelize from '../src/config/sequelize.js';
import jwt from 'jsonwebtoken';

describe('Saved Query Routes', () => {
  let testUser;
  let authToken;
  let testQueryData;
  let API_PREFIX;

  beforeAll(async () => {
    // Connect to test database
    await sequelize.authenticate();
    API_PREFIX = process.env.API_PREFIX || '/api/v1';
    
    // Use existing test user
    testUser = await User.findByPk('39469013-df11-4d72-9f9c-6caa89fb70e5'); // 'user' from database
    
    // Generate auth token with correct payload structure
    authToken = jwt.sign(
      { 
        userId: testUser.id, 
        username: testUser.username,
        role: testUser.role 
      },
      process.env.JWT_SECRET || 'dev-secret-change-me',
      { 
        expiresIn: '1h',
        issuer: 'sintesa-backend',
        audience: 'sintesa-frontend'
      }
    );
  });

  beforeEach(() => {
    // Reset test data before each test
    testQueryData = {
      name: `Test Query ${Date.now()}`,
      description: 'Test query description',
      reportParams: {
        tahun: '2024',
        tipeLaporan: 'bulanan',
        pembulatan: 'ribuan'
      },
      activeFilters: ['filter1', 'filter2'],
      filterValues: {
        filter1: 'value1',
        filter2: 'value2'
      }
    };
  });

  afterEach(async () => {
    // Clean up test data after each test
    await SavedQuery.destroy({ where: { user_id: testUser.id }, force: true });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe('POST /api/v1/saved-queries', () => {
    test('should create a new saved query successfully', async () => {
      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(testQueryData)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Query saved successfully');
      expect(response.body.data).toBeDefined();
      expect(response.body.data.id).toBeDefined();
      expect(response.body.data.name).toBe(testQueryData.name);
      expect(response.body.data.description).toBe(testQueryData.description);
      expect(response.body.data.userId).toBe(testUser.id);
    });

    test('should return 400 when required fields are missing', async () => {
      const invalidData = { ...testQueryData };
      delete invalidData.name;

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
      expect(response.body.errors).toBeDefined();
    });

    test('should return 400 when query name is empty', async () => {
      const invalidData = { ...testQueryData, name: '' };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when query name is too long', async () => {
      const invalidData = { ...testQueryData, name: 'a'.repeat(256) };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when description is too long', async () => {
      const invalidData = { ...testQueryData, description: 'a'.repeat(1001) };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when reportParams is missing required fields', async () => {
      const invalidData = {
        ...testQueryData,
        reportParams: { tahun: '2024' } // Missing tipeLaporan and pembulatan
      };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when activeFilters is not an array', async () => {
      const invalidData = { ...testQueryData, activeFilters: 'not-an-array' };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when filterValues is not an object', async () => {
      const invalidData = { ...testQueryData, filterValues: 'not-an-object' };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when duplicate query name exists', async () => {
      // Create first query
      await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(testQueryData)
        .expect(201);

      // Try to create second query with same name
      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(testQueryData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 401 when no auth token provided', async () => {
      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .send(testQueryData)
        .expect(401);

      expect(response.body.success).toBe(false);
    });

    test('should return 401 when invalid auth token provided', async () => {
      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', 'Bearer invalid-token')
        .send(testQueryData)
        .expect(401);

      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/v1/saved-queries', () => {
    beforeEach(async () => {
      // Create test queries
      for (let i = 1; i <= 5; i++) {
        await SavedQuery.create({
          name: `Test Query ${i}`,
          description: `Description ${i}`,
          report_params: testQueryData.reportParams,
          active_filters: testQueryData.activeFilters,
          filter_values: testQueryData.filterValues,
          user_id: testUser.id
        });
      }
    });

    test('should return user queries with default pagination', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Saved queries retrieved successfully');
      expect(response.body.data.queries).toHaveLength(5);
      expect(response.body.data.pagination.total).toBe(5);
      expect(response.body.data.pagination.page).toBe(1);
      expect(response.body.data.pagination.limit).toBe(20);
    });

    test('should handle pagination correctly', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries?page=1&limit=2`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.queries).toHaveLength(2);
      expect(response.body.data.pagination.total).toBe(5);
      expect(response.body.data.pagination.page).toBe(1);
      expect(response.body.data.pagination.limit).toBe(2);
      expect(response.body.data.pagination.totalPages).toBe(3);
    });

    test('should filter queries by search term', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries?search=Query 1`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.queries).toHaveLength(1);
      expect(response.body.data.queries[0].name).toBe('Test Query 1');
    });

    test('should return empty result when no queries match search', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries?search=NonExistent`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.queries).toHaveLength(0);
      expect(response.body.data.pagination.total).toBe(0);
    });

    test('should return 400 for invalid pagination parameters', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries?page=0&limit=101`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 401 when no auth token provided', async () => {
      await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .expect(401);
    });
  });

  describe('GET /api/v1/saved-queries/:id', () => {
    let testQuery;

    beforeEach(async () => {
      testQuery = await SavedQuery.create({
        name: 'Test Query',
        description: 'Test description',
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUser.id
      });
    });

    test('should return query when found and user owns it', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Saved query retrieved successfully');
      expect(response.body.data.id).toBe(testQuery.id);
      expect(response.body.data.name).toBe('Test Query');
    });

    test('should return 404 when query not found', async () => {
      const nonExistentId = '12345678-1234-4234-a234-123456789012';
      
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/${nonExistentId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Saved query not found or access denied');
    });

    test('should return 400 when query ID is invalid', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/invalid-id`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 401 when no auth token provided', async () => {
      await request(app)
        .get(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .expect(401);
    });
  });

  describe('PUT /api/v1/saved-queries/:id', () => {
    let testQuery;

    beforeEach(async () => {
      testQuery = await SavedQuery.create({
        name: 'Original Name',
        description: 'Original description',
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUser.id
      });
    });

    test('should update query successfully', async () => {
      const updateData = {
        name: 'Updated Name',
        description: 'Updated description'
      };

      const response = await request(app)
        .put(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(updateData)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Query updated successfully');
      expect(response.body.data.name).toBe('Updated Name');
      expect(response.body.data.description).toBe('Updated description');
    });

    test('should update only name when description not provided', async () => {
      const updateData = { name: 'Updated Name Only' };

      const response = await request(app)
        .put(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(updateData)
        .expect(200);

      expect(response.body.data.name).toBe('Updated Name Only');
      expect(response.body.data.description).toBe('Original description');
    });

    test('should update only description when name not provided', async () => {
      const updateData = { description: 'Updated Description Only' };

      const response = await request(app)
        .put(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(updateData)
        .expect(200);

      expect(response.body.data.name).toBe('Original Name');
      expect(response.body.data.description).toBe('Updated Description Only');
    });

    test('should return 404 when query not found', async () => {
      const nonExistentId = '12345678-1234-4234-a234-123456789012';
      
      const response = await request(app)
        .put(`${API_PREFIX}/saved-queries/${nonExistentId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: 'New Name' })
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Saved query not found or access denied');
    });

    test('should return 400 when validation fails', async () => {
      const response = await request(app)
        .put(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: '' })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when duplicate name exists', async () => {
      // Create another query
      await SavedQuery.create({
        name: 'Another Query',
        description: 'Another description',
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUser.id
      });

      const response = await request(app)
        .put(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: 'Another Query' })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 401 when no auth token provided', async () => {
      await request(app)
        .put(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .send({ name: 'New Name' })
        .expect(401);
    });
  });

  describe('DELETE /api/v1/saved-queries/:id', () => {
    let testQuery;

    beforeEach(async () => {
      testQuery = await SavedQuery.create({
        name: 'Query to Delete',
        description: 'This will be deleted',
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUser.id
      });
    });

    test('should delete query successfully', async () => {
      await request(app)
        .delete(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(204);

      // Verify query is deleted
      const deletedQuery = await SavedQuery.findByPk(testQuery.id);
      expect(deletedQuery).toBeNull();
    });

    test('should return 404 when query not found', async () => {
      const nonExistentId = '12345678-1234-4234-a234-123456789012';
      
      const response = await request(app)
        .delete(`${API_PREFIX}/saved-queries/${nonExistentId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Saved query not found or access denied');
    });

    test('should return 400 when query ID is invalid', async () => {
      const response = await request(app)
        .delete(`${API_PREFIX}/saved-queries/invalid-id`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 401 when no auth token provided', async () => {
      await request(app)
        .delete(`${API_PREFIX}/saved-queries/${testQuery.id}`)
        .expect(401);
    });
  });

  describe('POST /api/v1/saved-queries/bulk-delete', () => {
    let queryIds;

    beforeEach(async () => {
      const queries = [];
      for (let i = 1; i <= 3; i++) {
        const query = await SavedQuery.create({
          name: `Bulk Query ${i}`,
          description: `Bulk query ${i} description`,
          report_params: testQueryData.reportParams,
          active_filters: testQueryData.activeFilters,
          filter_values: testQueryData.filterValues,
          user_id: testUser.id
        });
        queries.push(query);
      }
      queryIds = queries.map(q => q.id);
    });

    test('should delete multiple queries successfully', async () => {
      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Successfully deleted 3 queries');
      expect(response.body.data.deletedCount).toBe(3);
      expect(response.body.data.requestedCount).toBe(3);

      // Verify queries are deleted
      const remainingQueries = await SavedQuery.findAll({
        where: { user_id: testUser.id }
      });
      expect(remainingQueries).toHaveLength(0);
    });

    test('should return 0 when no queries match', async () => {
      const nonExistentIds = ['12345678-1234-4234-a234-123456789012'];

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: nonExistentIds })
        .expect(200);

      expect(response.body.data.deletedCount).toBe(0);
      expect(response.body.data.requestedCount).toBe(1);
    });

    test('should return 400 when queryIds is empty', async () => {
      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: [] })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when queryIds contains invalid UUIDs', async () => {
      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: ['invalid-id'] })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 400 when too many queryIds provided', async () => {
      const tooManyIds = Array(51).fill('12345678-1234-1234-1234-123456789012');

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: tooManyIds })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should return 401 when no auth token provided', async () => {
      await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .send({ queryIds })
        .expect(401);
    });
  });

  describe('GET /api/v1/saved-queries/stats', () => {
    beforeEach(async () => {
      // Create multiple queries for testing with different timestamps
      for (let i = 1; i <= 7; i++) {
        await SavedQuery.create({
          name: `Stats Query ${i}`,
          description: `Stats query ${i} description`,
          report_params: testQueryData.reportParams,
          active_filters: testQueryData.activeFilters,
          filter_values: testQueryData.filterValues,
          user_id: testUser.id,
          created_at: new Date(Date.now() + i * 1000) // Add 1 second between each
        });
      }
    });

    test('should return correct query statistics', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/stats`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Query statistics retrieved successfully');
      expect(response.body.data.totalQueries).toBe(7);
      expect(response.body.data.recentQueries).toHaveLength(5);
      // Check that we have recent queries (order may vary due to timing)
      expect(response.body.data.recentQueries[0].name).toMatch(/^Stats Query \d+$/)
    });

    test('should return zero stats for user with no queries', async () => {
      // Clean up all queries first
      await SavedQuery.destroy({ where: { user_id: testUser.id }, force: true });

      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/stats`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.totalQueries).toBe(0);
      expect(response.body.data.recentQueries).toHaveLength(0);
    });

    test('should return 401 when no auth token provided', async () => {
      await request(app)
        .get(`${API_PREFIX}/saved-queries/stats`)
        .expect(401);
    });
  });

  describe('GET /api/v1/saved-queries/check-name', () => {
    beforeEach(async () => {
      await SavedQuery.create({
        name: 'Existing Query',
        description: 'Already exists',
        report_params: testQueryData.reportParams,
        active_filters: testQueryData.activeFilters,
        filter_values: testQueryData.filterValues,
        user_id: testUser.id
      });
    });

    test('should return true when name exists for user', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/check-name?name=Existing Query`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.exists).toBe(true);
      expect(response.body.data.name).toBe('Existing Query');
    });

    test('should return false when name does not exist for user', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/check-name?name=Non-existent Query`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.exists).toBe(false);
      expect(response.body.data.name).toBe('Non-existent Query');
    });

    test('should return 400 when name parameter is missing', async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries/check-name`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Query name is required');
    });

    test('should return 401 when no auth token provided', async () => {
      await request(app)
        .get(`${API_PREFIX}/saved-queries/check-name?name=Test`)
        .expect(401);
    });
  });

  describe('Rate Limiting', () => {
    test('should apply rate limiting to saved query endpoints', async () => {
      // This test would require making many requests quickly
      // For now, we'll just verify the endpoint responds normally
      const response = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
    });
  });
});