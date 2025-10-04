/**
 * Module Migration Verification Tests
 * These tests ensure that the module restructuring maintains backward compatibility
 */

import { describe, test, expect } from '@jest/globals';

describe('Module Migration - Backward Compatibility', () => {
  describe('Controllers', () => {
    test('should import auth controller from old path', async () => {
      const authController = await import('../controllers/auth.controller.js');
      expect(authController).toBeDefined();
      expect(authController.default).toBeDefined();
    });

    test('should import messaging controller from old path', async () => {
      const messagingController = await import('../controllers/messaging.controller.js');
      expect(messagingController).toBeDefined();
      expect(messagingController.default).toBeDefined();
    });

    test('should import dashboard controller from old path', async () => {
      const dashboardController = await import('../controllers/dashboard.controller.js');
      expect(dashboardController).toBeDefined();
      expect(dashboardController.default).toBeDefined();
    });
  });

  describe('Services', () => {
    test('should import session service from old path', async () => {
      const sessionService = await import('../services/sessionService.js');
      expect(sessionService).toBeDefined();
      expect(sessionService.default).toBeDefined();
    });

    test('should import login history service from old path', async () => {
      const loginHistoryService = await import('../services/loginHistoryService.js');
      expect(loginHistoryService).toBeDefined();
      expect(loginHistoryService.default).toBeDefined();
    });
  });

  describe('Routes', () => {
    test('should import auth routes from old path', async () => {
      const authRoutes = await import('../routes/authRoutes.js');
      expect(authRoutes).toBeDefined();
      expect(authRoutes.default).toBeDefined();
    });

    test('should import messaging routes from old path', async () => {
      const messagingRoutes = await import('../routes/messagingRoutes.js');
      expect(messagingRoutes).toBeDefined();
      expect(messagingRoutes.default).toBeDefined();
    });
  });

  describe('Middleware', () => {
    test('should import auth middleware from old path', async () => {
      const authMiddleware = await import('../middleware/auth.js');
      expect(authMiddleware).toBeDefined();
      expect(authMiddleware.default).toBeDefined();
    });

    test('should import authorize middleware from old path', async () => {
      const authorizeMiddleware = await import('../middleware/authorize.js');
      expect(authorizeMiddleware).toBeDefined();
      expect(authorizeMiddleware.default).toBeDefined();
    });
  });
});

describe('Module Migration - New Module Structure', () => {
  describe('Auth Module', () => {
    test('should import from auth module', async () => {
      const authModule = await import('../modules/auth/index.js');
      expect(authModule).toBeDefined();
      expect(authModule.AuthController).toBeDefined();
      expect(authModule.SessionService).toBeDefined();
      expect(authModule.authRoutes).toBeDefined();
    });

    test('should import auth controller directly from module', async () => {
      const authController = await import('../modules/auth/controllers/auth.controller.js');
      expect(authController).toBeDefined();
      expect(authController.default).toBeDefined();
    });
  });

  describe('Messaging Module', () => {
    test('should import from messaging module', async () => {
      const messagingModule = await import('../modules/messaging/index.js');
      expect(messagingModule).toBeDefined();
      expect(messagingModule.MessagingController).toBeDefined();
      expect(messagingModule.messagingRoutes).toBeDefined();
    });
  });

  describe('Analytics Module', () => {
    test('should import from analytics module', async () => {
      const analyticsModule = await import('../modules/analytics/index.js');
      expect(analyticsModule).toBeDefined();
      expect(analyticsModule.AnalyticsController).toBeDefined();
      expect(analyticsModule.analyticsRoutes).toBeDefined();
    });
  });

  describe('Dashboard Module', () => {
    test('should import from dashboard module', async () => {
      const dashboardModule = await import('../modules/dashboard/index.js');
      expect(dashboardModule).toBeDefined();
      expect(dashboardModule.DashboardController).toBeDefined();
      expect(dashboardModule.dashboardRoutes).toBeDefined();
    });
  });

  describe('Users Module', () => {
    test('should import from users module', async () => {
      const usersModule = await import('../modules/users/index.js');
      expect(usersModule).toBeDefined();
      expect(usersModule.UserController).toBeDefined();
      expect(usersModule.userRoutes).toBeDefined();
    });
  });
});

describe('Module Migration - Central Registry', () => {
  test('should import from central module registry', async () => {
    const modules = await import('../modules/index.js');
    expect(modules).toBeDefined();
    expect(modules.modules).toBeDefined();
    expect(modules.moduleMetadata).toBeDefined();
  });

  test('should have all expected modules in registry', async () => {
    const { modules, moduleMetadata } = await import('../modules/index.js');
    
    expect(modules.auth).toBeDefined();
    expect(modules.messaging).toBeDefined();
    expect(modules.analytics).toBeDefined();
    expect(modules.dashboard).toBeDefined();
    expect(modules.users).toBeDefined();
    
    expect(moduleMetadata.auth).toBeDefined();
    expect(moduleMetadata.messaging).toBeDefined();
    expect(moduleMetadata.analytics).toBeDefined();
  });
});

describe('Module Migration - Import Equivalence', () => {
  test('old and new auth controller imports should be equivalent', async () => {
    const oldImport = await import('../controllers/auth.controller.js');
    const newImport = await import('../modules/auth/controllers/auth.controller.js');
    
    expect(oldImport.default).toBe(newImport.default);
  });

  test('old and new session service imports should be equivalent', async () => {
    const oldImport = await import('../services/sessionService.js');
    const newImport = await import('../modules/auth/services/session.service.js');
    
    expect(oldImport.default).toBe(newImport.default);
  });

  test('old and new auth routes imports should be equivalent', async () => {
    const oldImport = await import('../routes/authRoutes.js');
    const newImport = await import('../modules/auth/routes/auth.routes.js');
    
    expect(oldImport.default).toBe(newImport.default);
  });
});
