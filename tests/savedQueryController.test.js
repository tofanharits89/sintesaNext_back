import { jest } from '@jest/globals';
import { SavedQueryController } from '../src/controllers/savedQueryController.js';
import { SavedQueryService } from '../src/services/savedQueryService.js';

// Mock the SavedQueryService
jest.mock('../src/services/savedQueryService.js', () => ({
  SavedQueryService: {
    createQuery: jest.fn(),
    getUserQueries: jest.fn(),
    getQueryById: jest.fn(),
    updateQuery: jest.fn(),
    deleteQuery: jest.fn(),
    bulkDeleteQueries: jest.fn(),
    getUserQueryStats: jest.fn(),
    isNameExists: jest.fn()
  }
}));

describe('SavedQueryController', () => {
  let req, res;

  beforeEach(() => {
    req = {
      user: { id: 'user-123' },
      params: {},
      body: {},
      query: {}
    };
    
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
      send: jest.fn()
    };
    
    // Clear all mocks
    jest.clearAllMocks();
  });

  describe('createQuery', () => {
    beforeEach(() => {
      req.body = {
        name: 'Test Query',
        description: 'Test description',
        reportParams: { tahun: '2024' },
        activeFilters: ['filter1'],
        filterValues: { filter1: 'value1' }
      };
    });

    test('should create query successfully', async () => {
      const mockSavedQuery = {
        id: 'query-123',
        name: 'Test Query',
        description: 'Test description',
        user_id: 'user-123'
      };

      SavedQueryService.createQuery.mockResolvedValue(mockSavedQuery);

      await SavedQueryController.createQuery(req, res);

      expect(SavedQueryService.createQuery).toHaveBeenCalledWith({
        name: 'Test Query',
        description: 'Test description',
        reportParams: { tahun: '2024' },
        activeFilters: ['filter1'],
        filterValues: { filter1: 'value1' },
        userId: 'user-123'
      });

      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Query saved successfully",
        data: mockSavedQuery
      });
    });

    test('should trim whitespace from name and description', async () => {
      req.body.name = '  Test Query  ';
      req.body.description = '  Test description  ';

      const mockSavedQuery = { id: 'query-123' };
      SavedQueryService.createQuery.mockResolvedValue(mockSavedQuery);

      await SavedQueryController.createQuery(req, res);

      expect(SavedQueryService.createQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Test Query',
          description: 'Test description'
        })
      );
    });

    test('should handle undefined description', async () => {
      delete req.body.description;

      const mockSavedQuery = { id: 'query-123' };
      SavedQueryService.createQuery.mockResolvedValue(mockSavedQuery);

      await SavedQueryController.createQuery(req, res);

      expect(SavedQueryService.createQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          description: undefined
        })
      );
    });

    test('should handle service errors', async () => {
      const error = new Error('Database error');
      SavedQueryService.createQuery.mockRejectedValue(error);

      await SavedQueryController.createQuery(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to save query",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });

    test('should handle unique constraint errors', async () => {
      const error = new Error('Unique constraint violation');
      error.name = 'SequelizeUniqueConstraintError';
      SavedQueryService.createQuery.mockRejectedValue(error);

      await SavedQueryController.createQuery(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "A query with this name already exists",
        error: {
          code: "DUPLICATE_QUERY_NAME",
          field: "name"
        }
      });
    });

    test('should handle validation errors', async () => {
      const error = new Error('Validation error');
      error.name = 'SequelizeValidationError';
      error.errors = [
        { path: 'name', message: 'Name is required', value: '' }
      ];
      SavedQueryService.createQuery.mockRejectedValue(error);

      await SavedQueryController.createQuery(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Validation failed",
        errors: [
          { field: 'name', message: 'Name is required', value: '' }
        ]
      });
    });
  });

  describe('getUserQueries', () => {
    test('should get user queries with default pagination', async () => {
      const mockResult = {
        queries: [{ id: 'query-1' }, { id: 'query-2' }],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 }
      };

      SavedQueryService.getUserQueries.mockResolvedValue(mockResult);

      await SavedQueryController.getUserQueries(req, res);

      expect(SavedQueryService.getUserQueries).toHaveBeenCalledWith('user-123', {
        page: 1,
        limit: 20,
        search: undefined
      });

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Saved queries retrieved successfully",
        data: mockResult
      });
    });

    test('should handle custom pagination and search', async () => {
      req.query = { page: '2', limit: '10', search: 'test query' };

      const mockResult = {
        queries: [{ id: 'query-1' }],
        pagination: { page: 2, limit: 10, total: 1, totalPages: 1 }
      };

      SavedQueryService.getUserQueries.mockResolvedValue(mockResult);

      await SavedQueryController.getUserQueries(req, res);

      expect(SavedQueryService.getUserQueries).toHaveBeenCalledWith('user-123', {
        page: 2,
        limit: 10,
        search: 'test query'
      });
    });

    test('should trim search parameter', async () => {
      req.query = { search: '  test query  ' };

      SavedQueryService.getUserQueries.mockResolvedValue({
        queries: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 }
      });

      await SavedQueryController.getUserQueries(req, res);

      expect(SavedQueryService.getUserQueries).toHaveBeenCalledWith('user-123', {
        page: 1,
        limit: 20,
        search: 'test query'
      });
    });

    test('should handle service errors', async () => {
      const error = new Error('Database error');
      SavedQueryService.getUserQueries.mockRejectedValue(error);

      await SavedQueryController.getUserQueries(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to retrieve saved queries",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });
  });

  describe('getQueryById', () => {
    test('should return query from req.savedQuery', async () => {
      const mockQuery = {
        id: 'query-123',
        name: 'Test Query',
        user_id: 'user-123'
      };

      req.savedQuery = mockQuery;

      await SavedQueryController.getQueryById(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Saved query retrieved successfully",
        data: mockQuery
      });
    });

    test('should handle errors', async () => {
      // Simulate an error in the controller
      req.savedQuery = undefined;
      
      // Mock an error being thrown
      const originalGetQueryById = SavedQueryController.getQueryById;
      SavedQueryController.getQueryById = jest.fn().mockImplementation(() => {
        throw new Error('Unexpected error');
      });

      await SavedQueryController.getQueryById(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to retrieve saved query",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });

      // Restore original method
      SavedQueryController.getQueryById = originalGetQueryById;
    });
  });

  describe('updateQuery', () => {
    beforeEach(() => {
      req.params.id = 'query-123';
      req.body = {
        name: 'Updated Query',
        description: 'Updated description'
      };
    });

    test('should update query successfully', async () => {
      const mockUpdatedQuery = {
        id: 'query-123',
        name: 'Updated Query',
        description: 'Updated description',
        user_id: 'user-123'
      };

      SavedQueryService.updateQuery.mockResolvedValue(mockUpdatedQuery);

      await SavedQueryController.updateQuery(req, res);

      expect(SavedQueryService.updateQuery).toHaveBeenCalledWith(
        'query-123',
        'user-123',
        {
          name: 'Updated Query',
          description: 'Updated description'
        }
      );

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Query updated successfully",
        data: mockUpdatedQuery
      });
    });

    test('should handle partial updates', async () => {
      req.body = { name: 'Updated Name Only' };

      const mockUpdatedQuery = { id: 'query-123', name: 'Updated Name Only' };
      SavedQueryService.updateQuery.mockResolvedValue(mockUpdatedQuery);

      await SavedQueryController.updateQuery(req, res);

      expect(SavedQueryService.updateQuery).toHaveBeenCalledWith(
        'query-123',
        'user-123',
        { name: 'Updated Name Only' }
      );
    });

    test('should trim whitespace from updates', async () => {
      req.body = {
        name: '  Updated Query  ',
        description: '  Updated description  '
      };

      SavedQueryService.updateQuery.mockResolvedValue({ id: 'query-123' });

      await SavedQueryController.updateQuery(req, res);

      expect(SavedQueryService.updateQuery).toHaveBeenCalledWith(
        'query-123',
        'user-123',
        {
          name: 'Updated Query',
          description: 'Updated description'
        }
      );
    });

    test('should return 404 when query not found', async () => {
      SavedQueryService.updateQuery.mockResolvedValue(null);

      await SavedQueryController.updateQuery(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Saved query not found or access denied",
        error: {
          code: "QUERY_NOT_FOUND"
        }
      });
    });

    test('should handle service errors', async () => {
      const error = new Error('Database error');
      SavedQueryService.updateQuery.mockRejectedValue(error);

      await SavedQueryController.updateQuery(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to update query",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });
  });

  describe('deleteQuery', () => {
    beforeEach(() => {
      req.params.id = 'query-123';
    });

    test('should delete query successfully', async () => {
      SavedQueryService.deleteQuery.mockResolvedValue(true);

      await SavedQueryController.deleteQuery(req, res);

      expect(SavedQueryService.deleteQuery).toHaveBeenCalledWith('query-123', 'user-123');
      expect(res.status).toHaveBeenCalledWith(204);
      expect(res.send).toHaveBeenCalled();
    });

    test('should return 404 when query not found', async () => {
      SavedQueryService.deleteQuery.mockResolvedValue(false);

      await SavedQueryController.deleteQuery(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Saved query not found or access denied",
        error: {
          code: "QUERY_NOT_FOUND"
        }
      });
    });

    test('should handle service errors', async () => {
      const error = new Error('Database error');
      SavedQueryService.deleteQuery.mockRejectedValue(error);

      await SavedQueryController.deleteQuery(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to delete query",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });
  });

  describe('bulkDeleteQueries', () => {
    beforeEach(() => {
      req.body = {
        queryIds: ['query-1', 'query-2', 'query-3']
      };
    });

    test('should bulk delete queries successfully', async () => {
      SavedQueryService.bulkDeleteQueries.mockResolvedValue(3);

      await SavedQueryController.bulkDeleteQueries(req, res);

      expect(SavedQueryService.bulkDeleteQueries).toHaveBeenCalledWith(
        ['query-1', 'query-2', 'query-3'],
        'user-123'
      );

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Successfully deleted 3 queries",
        data: {
          deletedCount: 3,
          requestedCount: 3
        }
      });
    });

    test('should handle partial deletion', async () => {
      SavedQueryService.bulkDeleteQueries.mockResolvedValue(2);

      await SavedQueryController.bulkDeleteQueries(req, res);

      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Successfully deleted 2 queries",
        data: {
          deletedCount: 2,
          requestedCount: 3
        }
      });
    });

    test('should handle no deletions', async () => {
      SavedQueryService.bulkDeleteQueries.mockResolvedValue(0);

      await SavedQueryController.bulkDeleteQueries(req, res);

      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Successfully deleted 0 queries",
        data: {
          deletedCount: 0,
          requestedCount: 3
        }
      });
    });

    test('should handle service errors', async () => {
      const error = new Error('Database error');
      SavedQueryService.bulkDeleteQueries.mockRejectedValue(error);

      await SavedQueryController.bulkDeleteQueries(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to delete queries",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });
  });

  describe('getQueryStats', () => {
    test('should get query statistics successfully', async () => {
      const mockStats = {
        totalQueries: 10,
        recentQueries: [
          { id: 'query-1', name: 'Recent Query 1', created_at: '2024-01-01' },
          { id: 'query-2', name: 'Recent Query 2', created_at: '2024-01-02' }
        ]
      };

      SavedQueryService.getUserQueryStats.mockResolvedValue(mockStats);

      await SavedQueryController.getQueryStats(req, res);

      expect(SavedQueryService.getUserQueryStats).toHaveBeenCalledWith('user-123');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Query statistics retrieved successfully",
        data: mockStats
      });
    });

    test('should handle service errors', async () => {
      const error = new Error('Database error');
      SavedQueryService.getUserQueryStats.mockRejectedValue(error);

      await SavedQueryController.getQueryStats(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to retrieve query statistics",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });
  });

  describe('checkNameExists', () => {
    test('should check name existence successfully', async () => {
      req.query = { name: 'Test Query' };
      SavedQueryService.isNameExists.mockResolvedValue(true);

      await SavedQueryController.checkNameExists(req, res);

      expect(SavedQueryService.isNameExists).toHaveBeenCalledWith('user-123', 'Test Query', undefined);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        data: {
          exists: true,
          name: 'Test Query'
        }
      });
    });

    test('should handle excludeId parameter', async () => {
      req.query = { name: 'Test Query', excludeId: 'query-123' };
      SavedQueryService.isNameExists.mockResolvedValue(false);

      await SavedQueryController.checkNameExists(req, res);

      expect(SavedQueryService.isNameExists).toHaveBeenCalledWith('user-123', 'Test Query', 'query-123');
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        data: {
          exists: false,
          name: 'Test Query'
        }
      });
    });

    test('should trim query name', async () => {
      req.query = { name: '  Test Query  ' };
      SavedQueryService.isNameExists.mockResolvedValue(false);

      await SavedQueryController.checkNameExists(req, res);

      expect(SavedQueryService.isNameExists).toHaveBeenCalledWith('user-123', 'Test Query', undefined);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        data: {
          exists: false,
          name: 'Test Query'
        }
      });
    });

    test('should return 400 when name is missing', async () => {
      req.query = {};

      await SavedQueryController.checkNameExists(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Query name is required",
        error: {
          code: "MISSING_QUERY_NAME"
        }
      });
      expect(SavedQueryService.isNameExists).not.toHaveBeenCalled();
    });

    test('should handle service errors', async () => {
      req.query = { name: 'Test Query' };
      const error = new Error('Database error');
      SavedQueryService.isNameExists.mockRejectedValue(error);

      await SavedQueryController.checkNameExists(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Failed to check query name",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });
  });

  describe('handleError', () => {
    test('should handle foreign key constraint errors', async () => {
      const error = new Error('Foreign key constraint');
      error.name = 'SequelizeForeignKeyConstraintError';

      const result = SavedQueryController.handleError(res, error, 'Test operation failed');

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Invalid user reference",
        error: {
          code: "INVALID_USER_ID"
        }
      });
    });

    test('should handle database errors', async () => {
      const error = new Error('Database error');
      error.name = 'SequelizeDatabaseError';

      SavedQueryController.handleError(res, error, 'Test operation failed');

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Database operation failed",
        error: {
          code: "DATABASE_ERROR"
        }
      });
    });

    test('should handle express-validator errors', async () => {
      const error = {
        array: jest.fn().mockReturnValue([
          { path: 'name', msg: 'Name is required', value: '' }
        ])
      };

      SavedQueryController.handleError(res, error, 'Test operation failed');

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Validation failed",
        errors: [
          { field: 'name', message: 'Name is required', value: '' }
        ]
      });
    });

    test('should handle generic errors', async () => {
      const error = new Error('Generic error');

      SavedQueryController.handleError(res, error, 'Test operation failed');

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Test operation failed",
        error: {
          code: "INTERNAL_SERVER_ERROR"
        }
      });
    });
  });
});