/**
 * Field mapping utilities for converting between database and frontend formats
 * Maintains existing field mapping behavior
 */

// Standard field mappings from snake_case to camelCase
export const STANDARD_USER_FIELD_MAPPINGS = {
  kd_kanwil: "kdkanwil",
  nm_kanwil: "nmkanwil", 
  kd_kppn: "kdkppn",
  nm_kppn: "nmkppn",
  limit_kode_ba: "limitKodeBA",
  last_login: "lastLogin",
  login_attempts: "loginAttempts",
  locked_until: "lockedUntil",
  created_at: "createdAt",
  updated_at: "updatedAt",
};

// Reverse mappings from camelCase to snake_case
export const REVERSE_USER_FIELD_MAPPINGS = {
  kdkanwil: "kd_kanwil",
  nmkanwil: "nm_kanwil",
  kdkppn: "kd_kppn", 
  nmkppn: "nm_kppn",
  limitKodeBA: "limit_kode_ba",
  lastLogin: "last_login",
  loginAttempts: "login_attempts",
  lockedUntil: "locked_until",
  createdAt: "created_at",
  updatedAt: "updated_at",
};

/**
 * Generic field mapper function
 * Maintains existing mapping behavior with improved reusability
 */
export const mapFields = (obj, mappings) => {
  if (!obj || typeof obj !== "object") {
    return obj;
  }

  const mapped = { ...obj };

  Object.entries(mappings).forEach(([oldKey, newKey]) => {
    if (Object.prototype.hasOwnProperty.call(mapped, oldKey)) {
      mapped[newKey] = mapped[oldKey];
      delete mapped[oldKey];
    }
  });

  return mapped;
};

/**
 * Map user fields from database format to frontend format
 * Maintains existing mapUserFieldsToFrontend behavior
 */
export const mapUserFieldsToFrontend = (userData) => {
  return mapFields(userData, STANDARD_USER_FIELD_MAPPINGS);
};

/**
 * Map user fields from frontend format to database format
 * Maintains existing reverse mapping behavior
 */
export const mapUserFieldsToDatabase = (userData) => {
  return mapFields(userData, REVERSE_USER_FIELD_MAPPINGS);
};

/**
 * Map array of user objects to frontend format
 * Maintains existing array mapping behavior
 */
export const mapUserArrayToFrontend = (userArray) => {
  if (!Array.isArray(userArray)) {
    return userArray;
  }

  return userArray.map((user) => mapUserFieldsToFrontend(user));
};

/**
 * Map user object with toJSON() method to frontend format
 * Maintains existing toJSON() behavior
 */
export const mapUserWithToJSON = (user) => {
  if (!user) {
    return user;
  }

  const userData = typeof user.toJSON === "function" ? user.toJSON() : user;
  return mapUserFieldsToFrontend(userData);
};

/**
 * Create custom field mapper for specific use cases
 * Allows for domain-specific mappings while maintaining consistency
 */
export const createFieldMapper = (mappings) => {
  return (obj) => mapFields(obj, mappings);
};

/**
 * Validate field mappings to ensure no conflicts
 * Helps prevent mapping errors during development
 */
export const validateFieldMappings = (mappings) => {
  const values = Object.values(mappings);
  const uniqueValues = new Set(values);
  
  if (values.length !== uniqueValues.size) {
    throw new Error("Field mappings contain duplicate target fields");
  }
  
  return true;
};

// Validate standard mappings on module load
validateFieldMappings(STANDARD_USER_FIELD_MAPPINGS);
validateFieldMappings(REVERSE_USER_FIELD_MAPPINGS);