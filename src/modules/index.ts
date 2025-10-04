// Central module registry
// This file will export all modules for easy importing

// Re-export all modules
export * from './auth/index.js';
export * from './messaging/index.js';
export * from './analytics/index.js';
export * from './transfer-daerah/index.js';
export * from './dashboard/index.js';
export * from './users/index.js';
export * from './satker/index.js';
export * from './inquiry-data/index.js';
export * from './saved-queries/index.js';

// Module registry for dynamic loading
export const modules = {
  auth: () => import('./auth/index.js'),
  messaging: () => import('./messaging/index.js'),
  analytics: () => import('./analytics/index.js'),
  'transfer-daerah': () => import('./transfer-daerah/index.js'),
  dashboard: () => import('./dashboard/index.js'),
  users: () => import('./users/index.js'),
  satker: () => import('./satker/index.js'),
  'inquiry-data': () => import('./inquiry-data/index.js'),
  'saved-queries': () => import('./saved-queries/index.js')
};

// Module metadata
export const moduleMetadata = {
  auth: {
    name: 'Authentication & Authorization',
    description: 'Handles user authentication, sessions, and authorization',
    version: '1.0.0'
  },
  messaging: {
    name: 'Messaging & Notifications',
    description: 'Real-time messaging and notification system',
    version: '1.0.0'
  },
  analytics: {
    name: 'Analytics & Reporting',
    description: 'Data analytics and supplier analytics',
    version: '1.0.0'
  },
  'transfer-daerah': {
    name: 'Transfer Daerah',
    description: 'Regional transfer management',
    version: '1.0.0'
  },
  dashboard: {
    name: 'Dashboard',
    description: 'Main dashboard functionality',
    version: '1.0.0'
  },
  users: {
    name: 'User Management',
    description: 'User profile and management',
    version: '1.0.0'
  },
  satker: {
    name: 'Satker Management',
    description: 'Satuan Kerja (Work Unit) management',
    version: '1.0.0'
  },
  'inquiry-data': {
    name: 'Data Inquiry',
    description: 'Data inquiry and search functionality',
    version: '1.0.0'
  },
  'saved-queries': {
    name: 'Saved Queries',
    description: 'Query saving and management',
    version: '1.0.0'
  }
};
