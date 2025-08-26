import request from 'supertest';
import { app } from '../src/app.js';
import { SavedQuery, User } from '../src/models/index.js';
import sequelize from '../src/config/sequelize.js';
import jwt from 'jsonwebtoken';

describe('Saved Query End-to-End Tests', () => {
  let testUser;
  let authToken;
  let API_PREFIX;

  beforeAll(async () => {
    await sequelize.authenticate();
    API_PREFIX = process.env.API_PREFIX || '/api/v1';
    
    // Use existing test user
    testUser = await User.findByPk('39469013-df11-4d72-9f9c-6caa89fb70e5');
    
    // Generate auth token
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

  afterEach(async () => {
    // Clean up test data after each test
    await SavedQuery.destroy({ where: { user_id: testUser.id }, force: true });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe('Complete User Journey: Save, Load, and Manage Queries', () => {
    test('should handle complete user workflow from query creation to management', async () => {
      const timestamp = Date.now();
      
      // Step 1: User creates their first saved query
      const firstQueryData = {
        name: `My First Query ${timestamp}`,
        description: 'This is my first saved query for monthly reports',
        reportParams: {
          tahun: '2024',
          tipeLaporan: 'bulanan',
          pembulatan: 'ribuan'
        },
        activeFilters: ['wilayah', 'kategori'],
        filterValues: {
          wilayah: 'DKI Jakarta',
          kategori: 'Belanja Modal'
        }
      };

      const createFirstResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(firstQueryData)
        .expect(201);

      expect(createFirstResponse.body.success).toBe(true);
      const firstQueryId = createFirstResponse.body.data.id;

      // Step 2: User creates a second query with different parameters
      const secondQueryData = {
        name: `Annual Report Query ${timestamp}`,
        description: 'Query for annual financial reports',
        reportParams: {
          tahun: '2024',
          tipeLaporan: 'tahunan',
          pembulatan: 'jutaan'
        },
        activeFilters: ['periode', 'jenis_belanja'],
        filterValues: {
          periode: '2024',
          jenis_belanja: 'Belanja Pegawai'
        }
      };

      const createSecondResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(secondQueryData)
        .expect(201);

      expect(createSecondResponse.body.success).toBe(true);
      const secondQueryId = createSecondResponse.body.data.id;

      // Step 3: User views their saved queries list
      const listResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(listResponse.body.success).toBe(true);
      expect(listResponse.body.data.queries).toHaveLength(2);
      expect(listResponse.body.data.pagination.total).toBe(2);

      // Verify queries are ordered by creation date (newest first)
      const queries = listResponse.body.data.queries;
      expect(queries[0].name).toBe(secondQueryData.name);
      expect(queries[1].name).toBe(firstQueryData.name);

      // Step 4: User searches for specific query
      const searchResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries?search=Annual`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(searchResponse.body.data.queries).toHaveLength(1);
      expect(searchResponse.body.data.queries[0].name).toBe(secondQueryData.name);

      // Step 5: User loads a specific query to view details
      const loadResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/${firstQueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(loadResponse.body.success).toBe(true);
      expect(loadResponse.body.data.reportParams).toEqual(firstQueryData.reportParams);
      expect(loadResponse.body.data.activeFilters).toEqual(firstQueryData.activeFilters);
      expect(loadResponse.body.data.filterValues).toEqual(firstQueryData.filterValues);

      // Step 6: User updates query name and description
      const updateData = {
        name: `Updated Monthly Query ${timestamp}`,
        description: 'Updated description for monthly reports with new filters'
      };

      const updateResponse = await request(app)
        .put(`${API_PREFIX}/saved-queries/${firstQueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(updateData)
        .expect(200);

      expect(updateResponse.body.success).toBe(true);
      expect(updateResponse.body.data.name).toBe(updateData.name);
      expect(updateResponse.body.data.description).toBe(updateData.description);

      // Verify the update persisted
      const verifyUpdateResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/${firstQueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(verifyUpdateResponse.body.data.name).toBe(updateData.name);
      expect(verifyUpdateResponse.body.data.description).toBe(updateData.description);

      // Step 7: User checks query statistics
      const statsResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/stats`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(statsResponse.body.success).toBe(true);
      expect(statsResponse.body.data.totalQueries).toBe(2);
      expect(statsResponse.body.data.recentQueries).toHaveLength(2);

      // Step 8: User deletes one query
      await request(app)
        .delete(`${API_PREFIX}/saved-queries/${secondQueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(204);

      // Step 9: Verify deletion and final state
      const finalListResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(finalListResponse.body.data.queries).toHaveLength(1);
      expect(finalListResponse.body.data.queries[0].id).toBe(firstQueryId);
      expect(finalListResponse.body.data.queries[0].name).toBe(updateData.name);

      // Step 10: Verify deleted query is not accessible
      await request(app)
        .get(`${API_PREFIX}/saved-queries/${secondQueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);
    });
  });

  describe('Complex Query Management Scenarios', () => {
    test('should handle complex filter configurations and bulk operations', async () => {
      const timestamp = Date.now();
      const queries = [];

      // Create multiple queries with complex filter configurations
      for (let i = 1; i <= 10; i++) {
        const complexQueryData = {
          name: `Complex Query ${i} ${timestamp}`,
          description: `Complex query ${i} with multiple filters and nested data`,
          reportParams: {
            tahun: '2024',
            tipeLaporan: i % 2 === 0 ? 'bulanan' : 'tahunan',
            pembulatan: i % 3 === 0 ? 'jutaan' : 'ribuan',
            additionalParams: {
              region: `Region ${i}`,
              department: `Dept ${i}`,
              nested: {
                level1: {
                  level2: `Deep value ${i}`
                }
              }
            }
          },
          activeFilters: [
            `filter_${i}_1`,
            `filter_${i}_2`,
            `filter_${i}_3`,
            'common_filter'
          ],
          filterValues: {
            [`filter_${i}_1`]: `value_${i}_1`,
            [`filter_${i}_2`]: {
              type: 'range',
              min: i * 100,
              max: i * 1000,
              selected: [`option_${i}_1`, `option_${i}_2`]
            },
            [`filter_${i}_3`]: {
              dateRange: {
                start: '2024-01-01',
                end: '2024-12-31'
              },
              categories: [`cat_${i}_1`, `cat_${i}_2`, `cat_${i}_3`]
            },
            common_filter: 'common_value'
          }
        };

        const response = await request(app)
          .post(`${API_PREFIX}/saved-queries`)
          .set('Authorization', `Bearer ${authToken}`)
          .send(complexQueryData)
          .expect(201);

        queries.push(response.body.data);
      }

      // Test pagination with complex data
      const page1Response = await request(app)
        .get(`${API_PREFIX}/saved-queries?page=1&limit=3`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(page1Response.body.data.queries).toHaveLength(3);
      expect(page1Response.body.data.pagination.totalPages).toBe(4);

      // Test search with complex names
      const searchResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries?search=Complex Query 5`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(searchResponse.body.data.queries).toHaveLength(1);
      expect(searchResponse.body.data.queries[0].name).toContain('Complex Query 5');

      // Verify complex data integrity
      const complexQuery = searchResponse.body.data.queries[0];
      expect(complexQuery.reportParams.additionalParams.nested.level1.level2).toBe('Deep value 5');
      expect(complexQuery.filterValues.filter_5_2.type).toBe('range');
      expect(complexQuery.filterValues.filter_5_3.categories).toHaveLength(3);

      // Test bulk delete with subset of queries
      const queriesToDelete = queries.slice(0, 5).map(q => q.id);
      
      const bulkDeleteResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: queriesToDelete })
        .expect(200);

      expect(bulkDeleteResponse.body.data.deletedCount).toBe(5);

      // Verify remaining queries
      const remainingResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(remainingResponse.body.data.queries).toHaveLength(5);
      expect(remainingResponse.body.data.pagination.total).toBe(5);

      // Verify deleted queries are not accessible
      for (const queryId of queriesToDelete) {
        await request(app)
          .get(`${API_PREFIX}/saved-queries/${queryId}`)
          .set('Authorization', `Bearer ${authToken}`)
          .expect(404);
      }
    });
  });

  describe('Error Recovery and Edge Cases', () => {
    test('should handle error scenarios and recovery gracefully', async () => {
      const timestamp = Date.now();

      // Test duplicate name handling
      const queryData = {
        name: `Duplicate Test Query ${timestamp}`,
        description: 'First query with this name',
        reportParams: { tahun: '2024', tipeLaporan: 'bulanan', pembulatan: 'ribuan' },
        activeFilters: ['filter1'],
        filterValues: { filter1: 'value1' }
      };

      // Create first query
      const firstResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(queryData)
        .expect(201);

      const firstQueryId = firstResponse.body.data.id;

      // Try to create duplicate - should fail
      await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(queryData)
        .expect(400);

      // Test name checking functionality
      const checkExistingResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/check-name?name=${encodeURIComponent(queryData.name)}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(checkExistingResponse.body.data.exists).toBe(true);

      // Test updating to duplicate name (should fail)
      const secondQueryData = {
        name: `Second Query ${timestamp}`,
        description: 'Second query',
        reportParams: { tahun: '2024', tipeLaporan: 'tahunan', pembulatan: 'jutaan' },
        activeFilters: ['filter2'],
        filterValues: { filter2: 'value2' }
      };

      const secondResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(secondQueryData)
        .expect(201);

      const secondQueryId = secondResponse.body.data.id;

      // Try to update second query to have same name as first
      await request(app)
        .put(`${API_PREFIX}/saved-queries/${secondQueryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: queryData.name })
        .expect(400);

      // Test validation edge cases
      const invalidUpdates = [
        { name: '' }, // Empty name
        { name: 'a'.repeat(256) }, // Too long name
        { description: 'a'.repeat(1001) } // Too long description
      ];

      for (const invalidUpdate of invalidUpdates) {
        await request(app)
          .put(`${API_PREFIX}/saved-queries/${firstQueryId}`)
          .set('Authorization', `Bearer ${authToken}`)
          .send(invalidUpdate)
          .expect(400);
      }

      // Test operations on non-existent queries
      const nonExistentId = '12345678-1234-4234-a234-123456789012';
      
      await request(app)
        .get(`${API_PREFIX}/saved-queries/${nonExistentId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      await request(app)
        .put(`${API_PREFIX}/saved-queries/${nonExistentId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ name: 'New Name' })
        .expect(404);

      await request(app)
        .delete(`${API_PREFIX}/saved-queries/${nonExistentId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      // Test bulk delete with mix of valid and invalid IDs
      const mixedIds = [firstQueryId, nonExistentId, secondQueryId];
      
      const bulkDeleteResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: mixedIds })
        .expect(200);

      // Should delete only the valid queries
      expect(bulkDeleteResponse.body.data.deletedCount).toBe(2);
      expect(bulkDeleteResponse.body.data.requestedCount).toBe(3);

      // Verify all queries are deleted
      const finalListResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(finalListResponse.body.data.queries).toHaveLength(0);
    });
  });

  describe('Performance and Scalability', () => {
    test('should handle large datasets efficiently', async () => {
      const timestamp = Date.now();
      const queryCount = 50;
      const queries = [];

      // Create many queries to test performance
      const createPromises = [];
      for (let i = 1; i <= queryCount; i++) {
        const queryData = {
          name: `Performance Test Query ${i} ${timestamp}`,
          description: `Performance test query ${i} with large data set`,
          reportParams: {
            tahun: '2024',
            tipeLaporan: i % 2 === 0 ? 'bulanan' : 'tahunan',
            pembulatan: 'ribuan',
            largeData: 'x'.repeat(1000) // 1KB of data per query
          },
          activeFilters: Array.from({ length: 20 }, (_, idx) => `filter_${i}_${idx}`),
          filterValues: Object.fromEntries(
            Array.from({ length: 20 }, (_, idx) => [
              `filter_${i}_${idx}`,
              `value_${i}_${idx}_${'y'.repeat(50)}`
            ])
          )
        };

        createPromises.push(
          request(app)
            .post(`${API_PREFIX}/saved-queries`)
            .set('Authorization', `Bearer ${authToken}`)
            .send(queryData)
        );
      }

      // Execute all creates and measure time
      const startTime = Date.now();
      const results = await Promise.all(createPromises);
      const createTime = Date.now() - startTime;

      // Verify all queries were created successfully
      results.forEach(result => {
        expect(result.status).toBe(201);
        queries.push(result.body.data);
      });

      console.log(`Created ${queryCount} queries in ${createTime}ms (${createTime/queryCount}ms per query)`);

      // Test list performance with large dataset
      const listStartTime = Date.now();
      const listResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);
      const listTime = Date.now() - listStartTime;

      expect(listResponse.body.data.queries).toHaveLength(20); // Default limit
      expect(listResponse.body.data.pagination.total).toBe(queryCount);
      
      console.log(`Listed queries in ${listTime}ms`);

      // Test search performance
      const searchStartTime = Date.now();
      const searchResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries?search=Performance Test Query 25`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);
      const searchTime = Date.now() - searchStartTime;

      expect(searchResponse.body.data.queries).toHaveLength(1);
      console.log(`Search completed in ${searchTime}ms`);

      // Test bulk delete performance
      const bulkDeleteIds = queries.slice(0, 25).map(q => q.id);
      
      const bulkDeleteStartTime = Date.now();
      const bulkDeleteResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries/bulk-delete`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ queryIds: bulkDeleteIds })
        .expect(200);
      const bulkDeleteTime = Date.now() - bulkDeleteStartTime;

      expect(bulkDeleteResponse.body.data.deletedCount).toBe(25);
      console.log(`Bulk deleted 25 queries in ${bulkDeleteTime}ms`);

      // Verify remaining count
      const finalCountResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(finalCountResponse.body.data.pagination.total).toBe(25);

      // Performance assertions (adjust thresholds as needed)
      expect(createTime).toBeLessThan(30000); // 30 seconds for 50 queries
      expect(listTime).toBeLessThan(1000); // 1 second for listing
      expect(searchTime).toBeLessThan(500); // 500ms for search
      expect(bulkDeleteTime).toBeLessThan(5000); // 5 seconds for bulk delete
    });
  });

  describe('Data Consistency and Integrity', () => {
    test('should maintain data consistency across operations', async () => {
      const timestamp = Date.now();
      
      // Create a query with complex nested data
      const complexData = {
        name: `Consistency Test Query ${timestamp}`,
        description: 'Testing data consistency and integrity',
        reportParams: {
          tahun: '2024',
          tipeLaporan: 'bulanan',
          pembulatan: 'ribuan',
          metadata: {
            version: '1.0',
            author: 'test-user',
            tags: ['important', 'monthly', 'financial'],
            settings: {
              autoRefresh: true,
              notifications: {
                email: true,
                sms: false,
                webhook: 'https://example.com/webhook'
              }
            }
          }
        },
        activeFilters: ['region', 'category', 'dateRange'],
        filterValues: {
          region: {
            type: 'multiselect',
            values: ['Jakarta', 'Surabaya', 'Medan'],
            operator: 'IN'
          },
          category: {
            type: 'hierarchy',
            selected: {
              'level1': 'Belanja',
              'level2': 'Belanja Modal',
              'level3': 'Infrastruktur'
            }
          },
          dateRange: {
            type: 'range',
            start: '2024-01-01T00:00:00Z',
            end: '2024-12-31T23:59:59Z',
            timezone: 'Asia/Jakarta'
          }
        }
      };

      // Create the query
      const createResponse = await request(app)
        .post(`${API_PREFIX}/saved-queries`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(complexData)
        .expect(201);

      const queryId = createResponse.body.data.id;

      // Verify data integrity immediately after creation
      const getResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/${queryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      const retrievedData = getResponse.body.data;

      // Deep comparison of complex nested structures
      expect(retrievedData.reportParams.metadata.settings.notifications.webhook)
        .toBe(complexData.reportParams.metadata.settings.notifications.webhook);
      expect(retrievedData.filterValues.region.values)
        .toEqual(complexData.filterValues.region.values);
      expect(retrievedData.filterValues.category.selected.level3)
        .toBe(complexData.filterValues.category.selected.level3);
      expect(retrievedData.filterValues.dateRange.timezone)
        .toBe(complexData.filterValues.dateRange.timezone);

      // Update the query and verify data consistency
      const updateData = {
        name: `Updated Consistency Test ${timestamp}`,
        description: 'Updated description for consistency testing'
      };

      const updateResponse = await request(app)
        .put(`${API_PREFIX}/saved-queries/${queryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(updateData)
        .expect(200);

      // Verify that only name and description changed, other data remained intact
      expect(updateResponse.body.data.name).toBe(updateData.name);
      expect(updateResponse.body.data.description).toBe(updateData.description);
      expect(updateResponse.body.data.reportParams.metadata.version).toBe('1.0');
      expect(updateResponse.body.data.filterValues.region.operator).toBe('IN');

      // Test data consistency after multiple operations
      const operations = [];
      
      // Perform multiple concurrent reads
      for (let i = 0; i < 5; i++) {
        operations.push(
          request(app)
            .get(`${API_PREFIX}/saved-queries/${queryId}`)
            .set('Authorization', `Bearer ${authToken}`)
        );
      }

      const readResults = await Promise.all(operations);
      
      // Verify all reads return consistent data
      readResults.forEach(result => {
        expect(result.status).toBe(200);
        expect(result.body.data.name).toBe(updateData.name);
        expect(result.body.data.filterValues.dateRange.timezone).toBe('Asia/Jakarta');
      });

      // Final verification of data integrity
      const finalResponse = await request(app)
        .get(`${API_PREFIX}/saved-queries/${queryId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      const finalData = finalResponse.body.data;
      
      // Verify timestamps
      expect(new Date(finalData.createdAt)).toBeInstanceOf(Date);
      expect(new Date(finalData.updatedAt)).toBeInstanceOf(Date);
      expect(new Date(finalData.updatedAt).getTime())
        .toBeGreaterThanOrEqual(new Date(finalData.createdAt).getTime());

      // Verify user association
      expect(finalData.userId).toBe(testUser.id);

      // Verify complex data structures are preserved
      expect(finalData.reportParams.metadata.tags).toHaveLength(3);
      expect(finalData.activeFilters).toHaveLength(3);
      expect(Object.keys(finalData.filterValues)).toHaveLength(3);
    });
  });
});