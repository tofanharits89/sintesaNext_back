/**
 * Unified RBAC Configuration - Backend
 * Uses shared configuration to ensure frontend/backend consistency
 */

// Import all shared RBAC configuration
export type { 
  Role, 
  ModuleName, 
  PermissionMap, 
  RolePermissions,
  MinimalUser 
} from '../shared/rbac';

export { 
  PERMISSIONS,
  hasPermission,
  hasPermissionFrontend,
  getRoleDisplayName,
  getRoleDisplayNameFrontend,
  canAccessUserManagement,
  canEditRoleAndLocation,
  canManageUsers,
  canAccessSettings,
  filterDataByRole,
  normalizeRole,
  getAllRoles
} from '../shared/rbac';