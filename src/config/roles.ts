/**
 * Centralized Role Configuration
 * Single source of truth for roles, permissions, and hierarchy
 */

export type Role =
  | "super_admin"
  | "co_admin"
  | "kantor_pusat"
  | "kanwil_djpb"
  | "kppn"
  | "lainnya";

export type ModuleName = "users" | "profile" | "dashboard" | "settings" | "messages" | "notifications";
export type PermissionMap = Record<string, boolean>;
export type RolePermissions = Record<ModuleName, PermissionMap>;

// Define role hierarchy (for role-based access control)
export const ROLE_HIERARCHY: Record<Role, number> = {
  super_admin: 5,
  co_admin: 4,
  kantor_pusat: 3,
  kanwil_djpb: 2,
  kppn: 1,
  lainnya: 0,
};

// Define permissions for each role
export const PERMISSIONS: Record<Role, RolePermissions> = {
  super_admin: {
    users: { view: true, create: true, edit: true, delete: true, editRole: true, editLocation: true },
    profile: { editOwn: true, editOthers: true, editRole: true, editLocation: true },
    dashboard: { viewAll: true, viewKanwil: true, viewKPPN: true, exportData: true },
    settings: { view: true, edit: true },
    messages: { viewAll: true, send: true, delete: true },
    notifications: { viewAll: true, create: true, delete: true },
  },
  co_admin: {
    users: { view: true, create: true, edit: true, delete: true, editRole: true, editLocation: true },
    profile: { editOwn: true, editOthers: false, editRole: true, editLocation: true },
    dashboard: { viewAll: true, viewKanwil: true, viewKPPN: true, exportData: true },
    settings: { view: true, edit: false },
    messages: { viewAll: false, send: true, delete: false },
    notifications: { viewAll: true, create: true, delete: false },
  },
  kantor_pusat: {
    users: { view: false, create: false, edit: false, delete: false, editRole: false, editLocation: false },
    profile: { editOwn: true, editOthers: false, editRole: false, editLocation: false },
    dashboard: { viewAll: true, viewKanwil: true, viewKPPN: true, exportData: true },
    settings: { view: false, edit: false },
    messages: { viewAll: false, send: false, delete: false },
    notifications: { viewAll: false, create: false, delete: false },
  },
  kanwil_djpb: {
    users: { view: false, create: false, edit: false, delete: false, editRole: false, editLocation: false },
    profile: { editOwn: true, editOthers: false, editRole: false, editLocation: false },
    dashboard: { viewAll: false, viewKanwil: true, viewKPPN: true, exportData: true },
    settings: { view: false, edit: false },
    messages: { viewAll: false, send: false, delete: false },
    notifications: { viewAll: false, create: false, delete: false },
  },
  kppn: {
    users: { view: false, create: false, edit: false, delete: false, editRole: false, editLocation: false },
    profile: { editOwn: true, editOthers: false, editRole: false, editLocation: false },
    dashboard: { viewAll: false, viewKanwil: false, viewKPPN: true, exportData: true },
    settings: { view: false, edit: false },
    messages: { viewAll: false, send: false, delete: false },
    notifications: { viewAll: false, create: false, delete: false },
  },
  lainnya: {
    users: { view: false, create: false, edit: false, delete: false, editRole: false, editLocation: false },
    profile: { editOwn: true, editOthers: false, editRole: false, editLocation: false },
    dashboard: { viewAll: false, viewKanwil: false, viewKPPN: false, exportData: false },
    settings: { view: false, edit: false },
    messages: { viewAll: false, send: true, delete: false },
    notifications: { viewAll: false, create: false, delete: false },
  },
};

/**
 * Check if user has permission
 */
export const hasPermission = (userRole: Role | string, module: ModuleName | string, action: string): boolean => {
  if (!userRole || !module || !action) return false;
  const rolePermissions = PERMISSIONS[userRole as Role];
  if (!rolePermissions) return false;
  const modulePermissions = rolePermissions[module as ModuleName] as PermissionMap | undefined;
  if (!modulePermissions) return false;
  return modulePermissions[action] === true;
};

/**
 * Get role display name
 */
export const getRoleDisplayName = (role: Role | string): string => {
  const roleNames: Record<string, string> = {
    super_admin: "Super Admin",
    co_admin: "Co-Admin",
    kantor_pusat: "Kantor Pusat",
    kanwil_djpb: "Kanwil DJPb",
    kppn: "KPPN",
    lainnya: "User Lainnya",
  };
  return roleNames[role] || (role as string);
};

/**
 * Get all available roles
 */
export const getAllRoles = (): Array<{ value: Role; label: string }> => {
  return [
    { value: "super_admin", label: "Super Admin" },
    { value: "co_admin", label: "Co-Admin" },
    { value: "kantor_pusat", label: "Kantor Pusat" },
    { value: "kanwil_djpb", label: "Kanwil DJPb" },
    { value: "kppn", label: "KPPN" },
    { value: "lainnya", label: "User Lainnya" },
  ];
};
