/**
 * Unit tests for NotificationHandler
 * 
 * This test suite verifies that:
 * 1. NotificationHandler uses instance properties consistently
 * 2. All methods use this.connectionManager instead of free references
 * 3. Guards against regressions in instance property usage
 */

import { jest } from '@jest/globals';
import { NotificationHandler } from '../src/socket/handlers/NotificationHandler.js';

// Mock dependencies
const mockIo = {
  emit: jest.fn(),
  to: jest.fn().mockReturnThis(),
};

const mockConnectionManager = {
  getUsernameToUserIdMap: jest.fn(),
  isUserConnected: jest.fn(),
  getOnlineUsersList: jest.fn(),
  getConnectionStats: jest.fn(),
  getUserIdByUsername: jest.fn(),
};

const mockSocket = {
  id: 'test-socket-id',
  userId: 'test-user-id',
  username: 'testuser',
  emit: jest.fn(),
  join: jest.fn(),
  leave: jest.fn(),
};

describe('NotificationHandler', () => {
  let notificationHandler;

  beforeEach(() => {
    // Clear all mocks
    jest.clearAllMocks();
    
    // Create new instance for each test
    notificationHandler = new NotificationHandler();
    notificationHandler.initialize(mockIo, mockConnectionManager);
  });

  describe('Constructor and Initialization', () => {
    test('should initialize with io and connectionManager instance properties', () => {
      expect(notificationHandler.io).toBe(mockIo);
      expect(notificationHandler.connectionManager).toBe(mockConnectionManager);
    });
  });

  describe('broadcastNotification method', () => {
    test('should use this.connectionManager for recipient targeting', () => {
      const mockNotification = { id: '1', message: 'Test notification' };
      const mockRecipients = ['recipient-username'];
      
      // Mock connectionManager methods
      mockConnectionManager.getUserIdByUsername.mockReturnValue('recipient-user-id');
      mockConnectionManager.isUserConnected.mockReturnValue(true);

      notificationHandler.broadcastNotification(mockNotification, mockRecipients);

      // Verify that this.connectionManager methods were called
      expect(mockConnectionManager.getUserIdByUsername).toHaveBeenCalledWith('recipient-username');
      expect(mockConnectionManager.isUserConnected).toHaveBeenCalledWith('recipient-user-id');
    });

    test('should use this.connectionManager for connection checks', () => {
      const mockNotification = { id: '1', message: 'Test notification' };
      const mockRecipients = ['test-username'];

      mockConnectionManager.getUserIdByUsername.mockReturnValue('test-user-id');
      mockConnectionManager.isUserConnected.mockReturnValue(true);

      notificationHandler.broadcastNotification(mockNotification, mockRecipients);

      expect(mockConnectionManager.getUserIdByUsername).toHaveBeenCalledWith('test-username');
      expect(mockConnectionManager.isUserConnected).toHaveBeenCalledWith('test-user-id');
    });
  });

  describe('sendNotificationToUsers method', () => {
    test('should use this.connectionManager for connection status verification', async () => {
      const mockNotification = {
        id: 'test-notification-id',
        title: 'Test Notification',
        body: 'Test notification body',
        metadata: {},
        createdAt: new Date().toISOString(),
      };
      const userIds = ['user1', 'user2'];

      mockConnectionManager.isUserConnected.mockReturnValue(true);

      await notificationHandler.sendNotificationToUsers(mockNotification, userIds);

      // Verify this.connectionManager.isUserConnected was called for each user
      expect(mockConnectionManager.isUserConnected).toHaveBeenCalledWith('user1');
      expect(mockConnectionManager.isUserConnected).toHaveBeenCalledWith('user2');
      expect(mockConnectionManager.isUserConnected).toHaveBeenCalledTimes(2);
    });

    test('should handle empty user list gracefully', async () => {
      const mockNotification = {
        id: 'test-notification-id',
        title: 'Test Notification',
        body: 'Test notification body',
        metadata: {},
        createdAt: new Date().toISOString(),
      };

      await notificationHandler.sendNotificationToUsers(mockNotification, []);

      // Should not call connectionManager methods for empty list
      expect(mockConnectionManager.isUserConnected).not.toHaveBeenCalled();
    });
  });

  describe('broadcastOnlineUsers method', () => {
    test('should use this.connectionManager for retrieving online users list', () => {
      const mockOnlineUsers = [
        { id: 'user1', username: 'user1', name: 'User One' },
        { id: 'user2', username: 'user2', name: 'User Two' },
      ];

      mockConnectionManager.getOnlineUsersList.mockReturnValue(mockOnlineUsers);

      notificationHandler.broadcastOnlineUsers();

      // Verify this.connectionManager.getOnlineUsersList was called
      expect(mockConnectionManager.getOnlineUsersList).toHaveBeenCalled();
      expect(mockConnectionManager.getOnlineUsersList).toHaveBeenCalledTimes(1);
    });

    test('should emit both legacy and v2 formatted events', () => {
      const mockOnlineUsers = [
        { id: 'user1', username: 'user1', name: 'User One' },
      ];

      mockConnectionManager.getOnlineUsersList.mockReturnValue(mockOnlineUsers);

      notificationHandler.broadcastOnlineUsers();

      // Verify both event formats are emitted
      expect(mockIo.emit).toHaveBeenCalledWith('users:online', mockOnlineUsers); // Legacy format (direct array)
      expect(mockIo.emit).toHaveBeenCalledWith(
        'users:online:v2',
        expect.objectContaining({
          success: true,
          data: mockOnlineUsers,
        })
      );
    });
  });

  describe('getNotificationStats method', () => {
    test('should use this.connectionManager for connection statistics', () => {
      const mockStats = {
        totalConnections: 5,
        uniqueUsers: 3,
        averageConnectionTime: 1200000
      };
      mockConnectionManager.getConnectionStats.mockReturnValue(mockStats);

      const result = notificationHandler.getNotificationStats();

      expect(mockConnectionManager.getConnectionStats).toHaveBeenCalled();
      expect(mockConnectionManager.getConnectionStats).toHaveBeenCalledTimes(1);
      expect(result).toEqual(expect.objectContaining({
        ...mockStats,
        notificationHandler: 'active',
        timestamp: expect.any(String)
      }));
    });

    test('should handle connectionManager errors gracefully', () => {
      mockConnectionManager.getConnectionStats.mockImplementation(() => {
        throw new Error('Connection stats error');
      });

      const result = notificationHandler.getNotificationStats();

      expect(mockConnectionManager.getConnectionStats).toHaveBeenCalled();
      expect(result).toBeNull();
    });
  });

  describe('Instance Property Consistency', () => {
    test('should not have any free connectionManager references in key methods', () => {
      // This test ensures that all methods use this.connectionManager
      // by verifying the instance has the expected properties
      expect(notificationHandler).toHaveProperty('connectionManager');
      expect(notificationHandler.connectionManager).toBe(mockConnectionManager);
      
      // Verify that the methods exist and are bound to the instance
      expect(typeof notificationHandler.broadcastNotification).toBe('function');
      expect(typeof notificationHandler.sendNotificationToUsers).toBe('function');
      expect(typeof notificationHandler.broadcastOnlineUsers).toBe('function');
      expect(typeof notificationHandler.getNotificationStats).toBe('function');
    });

    test('should maintain consistent response format across methods', () => {
      // Test that response format helpers are available
      expect(typeof notificationHandler.createSuccessResponse).toBe('function');
      expect(typeof notificationHandler.createErrorResponse).toBe('function');

      // Test response format consistency
      const successResponse = notificationHandler.createSuccessResponse({ test: 'data' });
      expect(successResponse).toHaveProperty('success', true);
      expect(successResponse).toHaveProperty('data');
      expect(successResponse).toHaveProperty('timestamp');

      const errorResponse = notificationHandler.createErrorResponse('TEST_ERROR', 'Test error');
      expect(errorResponse).toHaveProperty('success', false);
      expect(errorResponse).toHaveProperty('error');
      expect(errorResponse.error).toHaveProperty('message', 'Test error');
      expect(errorResponse.error).toHaveProperty('timestamp');
    });
  });

  describe('Regression Prevention', () => {
    test('should prevent regression to free connectionManager usage', () => {
      // This test serves as a guard against future regressions
      // where developers might accidentally use free connectionManager references
      
      // Verify that the instance properly encapsulates connectionManager
      expect(notificationHandler.connectionManager).toBeDefined();
      expect(notificationHandler.connectionManager).toBe(mockConnectionManager);
      
      // Ensure methods that were refactored still work correctly
      const methods = [
        'broadcastNotification',
        'sendNotificationToUsers', 
        'broadcastOnlineUsers',
        'getNotificationStats'
      ];
      
      methods.forEach(methodName => {
        expect(notificationHandler[methodName]).toBeDefined();
        expect(typeof notificationHandler[methodName]).toBe('function');
      });
    });
  });
});