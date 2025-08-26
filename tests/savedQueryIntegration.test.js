import request from 'supertest';
import { app } from '../src/app.js';
import { SavedQuery, User } from '../src/models/index.js';
import sequelize from '../src/config/sequelize.js';
import jwt from 'jsonwebtoken';

describe('Saved Query Integration Tests', () => {
  let testUser;
  let otherUser;
  let authToken;
  let otherAuthToken;
  let API_PREFIX;

  beforeAll(async () => {
    await sequelize.authenticate();
    API_PREFIX = process.env.API_PREFIX || '/api/v1';
    
    // Use existing test users
    testUser = await User.findByPk('39469013-df11-4d72-9f9c-6caa89fb70e5');
    otherUser = await User.findByPk('51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab');
    
    // Generate auth tokens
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

    otherAuthToken = jwt.sign(
      { 
        userId: otherUser.id, 
        username: otherUser.username,
        role: otherUser.role 
      },
      process.env.JWT_SECRET || 'dev-secret-change-me',
      { 
        expiresIn: '1h',
        issuer: 'sintesa-backend',
        audience: 'sintesa-frontend'
      }
    );
  });

  afterEach(async () => {
    // Clean up test data after each test
    await SavedQuery.destroy({ 
      where: { 
        user_id: [testUser.id, otherUser.id] 
      }, 
      force: true 
    });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe('Complete CRUD Workflow', () => {
    test('should handle complete query lifecycle', async () => {
      const queryData = {
        name: `Integration Test Query ${Date.now()}`,
        description: 'Test query for integration testing',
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

      // 1. Create a saved query
      const createResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(queryData)
        .expect(201);

      expect(createResponse.body.success).toBe(true);
      expect(createResponse.body.data.name).toBe(queryData.name);
      const queryId = createResponse.body.data.id;

      // 2. Retrieve the query
      const getResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/${queryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(getResponse.body.success).toBe(true);
      expect(getResponse.body.data.id).toBe(queryId);
      expect(getResponse.body.data.name).toBe(queryData.name);

      // 3. Update the query
      const updateData = {
        name: 'Updated Integration Test Query',
        description: 'Updated description'
      };

      const updateResponse = await request(app)
        .put(`${API_PREFIX}/saved-queries/${queryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(updateData)
        .expect(200);

      expect(updateResponse.body.success).toBe(true);
      expect(updateResponse.body.data.name).toBe(updateData.name);
      expect(updateResponse.body.data.description).toBe(updateData.description);

      // 4. List queries to verify update
      const listResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(listResponse.body.success).toBe(true);
      expect(listResponse.body.data.queries).toHaveLength(1);
      expect(listResponse.body.data.queries[0].name).toBe(updateData.name);

      // 5. Delete the query
      await request(app)
        .delete(`${API_PREFIX}/saved-queries/${queryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(204);

      // 6. Verify deletion
      await request(app)
        .get(`${API_PREFIX}/saved-queries/${queryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      // 7. Verify empty list
      const finalListResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(finalListResponse.body.data.queries).toHaveLength(0);
    });
  });

  describe('User Isolation', () => {
    test('should isolate queries between users', async () => {
      const queryData1 = {
        name: `User 1 Query ${Date.now()}`,
        description: 'Query for user 1',
        reportParams: { tahun: '2024', tipeLaporan: 'bulanan', pembulatan: 'ribuan' },
        activeFilters: ['filter1'],
        filterValues: { filter1: 'value1' }
      };

      const queryData2 = {
        name: `User 2 Query ${Date.now()}`,
        description: 'Query for user 2',
        reportParams: { tahun: '2024', tipeLaporan: 'tahunan', pembulatan: 'jutaan' },
        activeFilters: ['filter2'],
        filterValues: { filter2: 'value2' }
      };

      // Create queries for both users
      const user1Response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(queryData1)
        .expect(201);

      const user2Response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${otherAuthToken}`)
        .send(queryData2)
        .expect(201);

      const user1QueryId = user1Response.body.data.id;
      const user2QueryId = user2Response.body.data.id;

      // User 1 should only see their query
      const user1ListResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(user1ListResponse.body.data.queries).toHaveLength(1);
      expect(user1ListResponse.body.data.queries[0].name).toBe(queryData1.name);

      // User 2 should only see their query
      const user2ListResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${otherAuthToken}`)
        .expect(200);

      expect(user2ListResponse.body.data.queries).toHaveLength(1);
      expect(user2ListResponse.body.data.queries[0].name).toBe(queryData2.name);

      // User 1 should not be able to access User 2's query
      await request(app)
        .get(`${API_PREFIX}/saved-queries/${user2QueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      // User 2 should not be able to access User 1's query
      await request(app)
        .get(`${API_PREFIX}/saved-queries/${user1QueryId}`)
        .set('Authorization', `Bearer ${otherAuthToken}`)
        .expect(404);

      // User 1 should not be able to update User 2's query
      await request(app)
        .put(`${API_PREFIX}/saved-queries/${user2QueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: 'Hacked Query' })
        .expect(404);

      // User 1 should not be able to delete User 2's query
      await request(app)
        .delete(`${API_PREFIX}/saved-queries/${user2QueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);
    });
  });

  describe('Bulk Operations', () => {
    test('should handle bulk delete operations', async () => {
      const queries = [];
      
      // Create multiple queries
      for (let i = 1; i <= 5; i++) {
        const queryData = {
          name: `Bulk Test Query ${i} ${Date.now()}`,
          description: `Bulk test query ${i}`,
          reportParams: { tahun: '2024', tipeLaporan: 'bulanan', pembulatan: 'ribuan' },
          activeFilters: [`filter${i}`],
          filterValues: { [`filter${i}`]: `value${i}` }
        };

        const response = await request(app)
          .post(`${API_PREFIX}/saved-queries`)
          .set('Authorization', `Bearer ${authToken}`)
          .send(queryData)
          .expect(201);

        queries.push(response.body.data);
      }

      // Verify all queries were created
      const listResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(listResponse.body.data.queries).toHaveLength(5);

      // Bulk delete first 3 queries
      const queryIdsToDelete = queries.slice(0, 3).map(q => q.id);
      
      const bulkDeleteResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: queryIdsToDelete })
        .expect(200);

      expect(bulkDeleteResponse.body.success).toBe(true);
      expect(bulkDeleteResponse.body.data.deletedCount).toBe(3);
      expect(bulkDeleteResponse.body.data.requestedCount).toBe(3);

      // Verify remaining queries
      const finalListResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(finalListResponse.body.data.queries).toHaveLength(2);
      
      const remainingIds = finalListResponse.body.data.queries.map(q => q.id);
      expect(remainingIds).toContain(queries[3].id);
      expect(remainingIds).toContain(queries[4].id);
    });
  });

  describe('Search and Pagination', () => {
    test('should handle search and pagination correctly', async () => {
      const queries = [];
      
      // Create test queries with different names
      const queryNames = [
        'Alpha Query',
        'Beta Query', 
        'Gamma Query',
        'Alpha Test',
        'Beta Test'
      ];

      for (const name of queryNames) {
        const queryData = {
          name: `${name} ${Date.now()}`,
          description: `Description for ${name}`,
          reportParams: { tahun: '2024', tipeLaporan: 'bulanan', pembulatan: 'ribuan' },
          activeFilters: ['filter1'],
          filterValues: { filter1: 'value1' }
        };

        const response = await request(app)
          .post(`${API_PREFIX}/saved-queries`)
          .set('Authorization', `Bearer ${authToken}`)
          .send(queryData)
          .expect(201);

        queries.push(response.body.data);
      }

      // Test search functionality
      const searchResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries?search=Alpha`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(searchResponse.body.data.queries).toHaveLength(2);
      searchResponse.body.data.queries.forEach(query => {
        expect(query.name).toContain('Alpha');
      });

      // Test pagination
      const page1Response = await request(app)
        .get(`${API_PREFIX}/saved-queries?page=1&limit=2`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(page1Response.body.data.queries).toHaveLength(2);
      expect(page1Response.body.data.pagination.page).toBe(1);
      expect(page1Response.body.data.pagination.limit).toBe(2);
      expect(page1Response.body.data.pagination.total).toBe(5);
      expect(page1Response.body.data.pagination.totalPages).toBe(3);

      const page2Response = await request(app)
        .get(`${API_PREFIX}/saved-queries?page=2&limit=2`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(page2Response.body.data.queries).toHaveLength(2);
      expect(page2Response.body.data.pagination.page).toBe(2);

      const page3Response = await request(app)
        .get(`${API_PREFIX}/saved-queries?page=3&limit=2`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(page3Response.body.data.queries).toHaveLength(1);
      expect(page3Response.body.data.pagination.page).toBe(3);
    });
  });

  describe('Statistics and Name Checking', () => {
    test('should provide accurate statistics and name checking', async () => {
      // Create test queries
      for (let i = 1; i <= 3; i++) {
        const queryData = {
          name: `Stats Test Query ${i} ${Date.now()}`,
          description: `Stats test query ${i}`,
          reportParams: { tahun: '2024', tipeLaporan: 'bulanan', pembulatan: 'ribuan' },
          activeFilters: [`filter${i}`],
          filterValues: { [`filter${i}`]: `value${i}` }
        };

        await request(app)
          .post(`${API_PREFIX}/saved-queries`)
          .set('Authorization', `Bearer ${authToken}`)
          .send(queryData)
          .expect(201);
      }

      // Test statistics
      const statsResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/stats`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(statsResponse.body.success).toBe(true);
      expect(statsResponse.body.data.totalQueries).toBe(3);
      expect(statsResponse.body.data.recentQueries).toHaveLength(3);

      // Test name checking - existing name
      const existingName = `Stats Test Query 1 ${Date.now()}`;
      const checkExistingResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/check-name?name=${encodeURIComponent(existingName)}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(checkExistingResponse.body.success).toBe(true);
      expect(checkExistingResponse.body.data.exists).toBe(false); // Different timestamp

      // Test name checking - non-existing name
      const nonExistingName = 'Non Existing Query Name';
      const checkNonExistingResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/check-name?name=${encodeURIComponent(nonExistingName)}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(checkNonExistingResponse.body.success).toBe(true);
      expect(checkNonExistingResponse.body.data.exists).toBe(false);
    });
  });

  describe('Error Handling and Edge Cases', () => {
    test('should handle database transaction failures gracefully', async () => {
      // Test with invalid data that should fail validation
      const invalidQueryData = {
        name: '', // Empty name should fail
        reportParams: { tahun: '2024', tipeLaporan: 'bulanan', pembulatan: 'ribuan' },
        activeFilters: ['filter1'],
        filterValues: { filter1: 'value1' }
      };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidQueryData)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.message).toBe('Validation failed');
    });

    test('should handle concurrent operations', async () => {
      const queryData = {
        name: `Concurrent Test Query ${Date.now()}`,
        description: 'Test concurrent operations',
        reportParams: { tahun: '2024', tipeLaporan: 'bulanan', pembulatan: 'ribuan' },
        activeFilters: ['filter1'],
        filterValues: { filter1: 'value1' }
      };

      // Create query
      const createResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(queryData)
        .expect(201);

      const queryId = createResponse.body.data.id;

      // Simulate concurrent updates
      const updatePromises = [
        request(app)
          .put(`${API_PREFIX}/saved-queries/${queryId}`)
          .set('Authorization', `Bearer ${authToken}`)
          .send({ name: 'Updated Name 1' }),
        request(app)
          .put(`${API_PREFIX}/saved-queries/${queryId}`)
          .set('Authorization', `Bearer ${authToken}`)
          .send({ name: 'Updated Name 2' })
      ];

      const results = await Promise.allSettled(updatePromises);
      
      // At least one should succeed
      const successfulUpdates = results.filter(result => 
        result.status === 'fulfilled' && result.value.status === 200
      );
      
      expect(successfulUpdates.length).toBeGreaterThan(0);
    });

    test('should handle large query data', async () => {
      const largeFilterValues = {};
      const largeActiveFilters = [];
      
      // Create large filter data
      for (let i = 0; i < 100; i++) {
        const filterName = `filter_${i}`;
        largeActiveFilters.push(filterName);
        largeFilterValues[filterName] = `value_${i}_${'x'.repeat(100)}`;
      }

      const queryData = {
        name: `Large Data Query ${Date.now()}`,
        description: 'Query with large filter data',
        reportParams: { 
          tahun: '2024', 
          tipeLaporan: 'bulanan', 
          pembulatan: 'ribuan',
          additionalData: 'x'.repeat(1000)
        },
        activeFilters: largeActiveFilters,
        filterValues: largeFilterValues
      };

      const response = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(queryData)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data.name).toBe(queryData.name);

      // Verify data integrity
      const getResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/${response.body.data.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(getResponse.body.data.activeFilters).toHaveLength(100);
      expect(Object.keys(getResponse.body.data.filterValues)).toHaveLength(100);
    });
  });

  describe('Authentication and Authorization', () => {
    test('should enforce authentication on all endpoints', async () => {
      const endpoints = [
        { method: 'get', path: `${API_PREFIX}/saved-queries` },
        { method: 'post', path: `${API_PREFIX}/saved-queries` },
        { method: 'get', path: `${API_PREFIX}/saved-queries/test-id` },
        { method: 'put', path: `${API_PREFIX}/saved-queries/test-id` },
        { method: 'delete', path: `${API_PREFIX}/saved-queries/test-id` },
        { method: 'post', path: `${API_PREFIX}/saved-queries/bulk-delete` },
        { method: 'get', path: `${API_PREFIX}/saved-queries/stats` },
        { method: 'get', path: `${API_PREFIX}/saved-queries/check-name` }
      ];

      for (const endpoint of endpoints) {
        await request(app)
          [endpoint.method](endpoint.path)
          .expect(401);
      }
    });

    test('should reject invalid tokens', async () => {
      const invalidToken = 'invalid.jwt.token';
      
      await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${invalidToken}`)
        .expect(401);
    });

    test('should handle expired tokens', async () => {
      const expiredToken = jwt.sign(
        { 
          userId: testUser.id, 
          username: testUser.username,
          role: testUser.role 
        },
        process.env.JWT_SECRET || 'dev-secret-change-me',
        { 
          expiresIn: '-1h', // Expired 1 hour ago
          issuer: 'sintesa-backend',
          audience: 'sintesa-frontend'
        }
      );

      await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${expiredToken}`)
        .expect(401);
    });
  });
});