import request from 'supertest';
import { app } from '../src/app.js';
import sequelize from '../src/config/sequelize.js';

describe('Carisatker API', () => {
  let authToken;

  beforeAll(async () => {
    // Connect to test database
    await sequelize.authenticate();
    
    // You would typically create a test user and get auth token here
    // For now, we'll assume you have a valid token
    authToken = 'your-test-jwt-token';
  });

  afterAll(async () => {
    await sequelize.close();
  });

  describe('GET /api/v1/carisatker', () => {
    test('should return carisatker data with valid auth token', async () => {
      const response = await request(app)
        .get('/api/v1/carisatker')
        .set('Authorization', `Bearer ${authToken}`)
        .expect('Content-Type', /json/);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('data');
      expect(Array.isArray(response.body.data)).toBe(true);
    });

    test('should return filtered results with search parameter', async () => {
      const response = await request(app)
        .get('/api/v1/carisatker?search=SEKRETARIAT')
        .set('Authorization', `Bearer ${authToken}`)
        .expect('Content-Type', /json/);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('data');
    });

    test('should return 401 without auth token', async () => {
      await request(app)
        .get('/api/v1/carisatker')
        .expect(401);
    });
  });

  describe('GET /api/v1/carisatker/:kdsatker', () => {
    test('should return specific carisatker data', async () => {
      const response = await request(app)
        .get('/api/v1/carisatker/000017')
        .set('Authorization', `Bearer ${authToken}`)
        .expect('Content-Type', /json/);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('data');
    });

    test('should return 400 for invalid kdsatker format', async () => {
      const response = await request(app)
        .get('/api/v1/carisatker/invalid@code')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(400);

      expect(response.body).toHaveProperty('success', false);
      expect(response.body).toHaveProperty('message', 'Validation failed');
    });
  });
});