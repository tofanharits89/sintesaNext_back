// Define permissions for each role
export const PERMISSIONS = {
  // Super Admin - has all permissions
  super_admin: {
    users: {
      view: true,
      create: true,
      edit: true,
      delete: true,
      editRole: true,
      editLocation: true,
    },
    profile: {
      editOwn: true,
      editOthers: true,
      editRole: true,
      editLocation: true,
    },
    dashboard: {
      viewAll: true,
      viewKanwil: true,
      viewKPPN: true,
      exportData: true,
    },
    settings: {
      view: true,
      edit: true,
    },
    messages: {
      viewAll: true,
      send: true,
      delete: true,
    },
    notifications: {
      viewAll: true,
      create: true,
      delete: true,
    },
  },

  // Co-Admin - almost all permissions except system settings
  co_admin: {
    users: {
      view: true,
      create: true,
      edit: true,
      delete: true,
      editRole: true,
      editLocation: true,
    },
    profile: {
      editOwn: true,
      editOthers: false,
      editRole: true,
      editLocation: true,
    },
    dashboard: {
      viewAll: true,
      viewKanwil: true,
      viewKPPN: true,
      exportData: true,
    },
    settings: {
      view: true,
      edit: false,
    },
    messages: {
      viewAll: false,
      send: true,
      delete: false,
    },
    notifications: {
      viewAll: true,
      create: true,
      delete: false,
    },
  },

  // Kantor Pusat - can view all data but NO user management
  kantor_pusat: {
    users: {
      view: false,
      create: false,
      edit: false,
      delete: false,
      editRole: false,
      editLocation: false,
    },
    profile: {
      editOwn: true,
      editOthers: false,
      editRole: false,
      editLocation: false,
    },
    dashboard: {
      viewAll: true,
      viewKanwil: true,
      viewKPPN: true,
      exportData: true,
    },
    settings: {
      view: false,
      edit: false,
    },
    messages: {
      viewAll: false,
      send: false,
      delete: false,
    },
    notifications: {
      viewAll: false,
      create: false,
      delete: false,
    },
  },

  // Kanwil DJPb - can view own kanwil data
  kanwil_djpb: {
    users: {
      view: false,
      create: false,
      edit: false,
      delete: false,
      editRole: false,
      editLocation: false,
    },
    profile: {
      editOwn: true,
      editOthers: false,
      editRole: false,
      editLocation: false,
    },
    dashboard: {
      viewAll: false,
      viewKanwil: true,
      viewKPPN: true,
      exportData: true,
    },
    settings: {
      view: false,
      edit: false,
    },
    messages: {
      viewAll: false,
      send: false,
      delete: false,
    },
    notifications: {
      viewAll: false,
      create: false,
      delete: false,
    },
  },

  // KPPN - can view own KPPN data
  kppn: {
    users: {
      view: false,
      create: false,
      edit: false,
      delete: false,
      editRole: false,
      editLocation: false,
    },
    profile: {
      editOwn: true,
      editOthers: false,
      editRole: false,
      editLocation: false,
    },
    dashboard: {
      viewAll: false,
      viewKanwil: false,
      viewKPPN: true,
      exportData: true,
    },
    settings: {
      view: false,
      edit: false,
    },
    messages: {
      viewAll: false,
      send: false,
      delete: false,
    },
    notifications: {
      viewAll: false,
      create: false,
      delete: false,
    },
  },

  // User Lainnya - basic user with minimal permissions
  lainnya: {
    users: {
      view: false,
      create: false,
      edit: false,
      delete: false,
      editRole: false,
      editLocation: false,
    },
    profile: {
      editOwn: true,
      editOthers: false,
      editRole: false,
      editLocation: false,
    },
    dashboard: {
      viewAll: false,
      viewKanwil: false,
      viewKPPN: false,
      exportData: false,
    },
    settings: {
      view: false,
      edit: false,
    },
    messages: {
      viewAll: false,
      send: true, // Allow regular users to send messages (to admins)
      delete: false,
    },
    notifications: {
      viewAll: false,
      create: false,
      delete: false,
    },
  },
};

/**
 * Check if user has permission
 */
export const hasPermission = (userRole, module, action) => {
  if (!userRole || !module || !action) return false;

  const rolePermissions = PERMISSIONS[userRole];
  if (!rolePermissions) return false;

  const modulePermissions = rolePermissions[module];
  if (!modulePermissions) return false;

  return modulePermissions[action] === true;
};

/**
 * Check if user can access user management
 */
export const canAccessUserManagement = (userRole) => {
  return hasPermission(userRole, "users", "view");
};

/**
 * Check if user can edit roles and locations
 */
export const canEditRoleAndLocation = (userRole) => {
  return (
    hasPermission(userRole, "profile", "editRole") &&
    hasPermission(userRole, "profile", "editLocation")
  );
};

/**
 * Check if user can manage other users
 */
export const canManageUsers = (userRole) => {
  return (
    hasPermission(userRole, "users", "create") ||
    hasPermission(userRole, "users", "edit") ||
    hasPermission(userRole, "users", "delete")
  );
};

/**
 * Check if user can access settings
 */
export const canAccessSettings = (userRole) => {
  return hasPermission(userRole, "settings", "view");
};

/**
 * Get role display name with code
 */
export const getRoleDisplayName = (role) => {
  const roleNames = {
    super_admin: "Super Admin (X)",
    co_admin: "Co-Admin (0)",
    kantor_pusat: "Kantor Pusat (1)",
    kanwil_djpb: "Kanwil DJPb (2)",
    kppn: "KPPN (3)",
    lainnya: "User Lainnya (4)",
  };

  return roleNames[role] || role;
};

/**
 * Get all available roles
 */
export const getAllRoles = () => {
  return [
    { value: "super_admin", label: "Super Admin (X)" },
    { value: "co_admin", label: "Co-Admin (0)" },
    { value: "kantor_pusat", label: "Kantor Pusat (1)" },
    { value: "kanwil_djpb", label: "Kanwil DJPb (2)" },
    { value: "kppn", label: "KPPN (3)" },
    { value: "lainnya", label: "User Lainnya (4)" },
  ];
};
