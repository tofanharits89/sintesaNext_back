/**
 * Field mapping utilities for converting between database and frontend formats
 * Maintains existing field mapping behavior
 */

// Type definitions for field mappings
export type FieldMappings = Record<string, string>;
export type MappableObject = Record<string, any> | null | undefined;

// Standard field mappings from snake_case to camelCase
// Note: kdkanwil, nmkanwil, kdkppn, nmkppn now use camelCase in DB - no conversion needed
export const STANDARD_USER_FIELD_MAPPINGS: FieldMappings = {
  limit_kode_ba: 'limitKodeBA',
  last_login: 'lastLogin',
  login_attempts: 'loginAttempts',
  locked_until: 'lockedUntil',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  allow_multi_session: 'allowMultiSession',
};

// Reverse mappings from camelCase to snake_case
// Note: kdkanwil, nmkanwil, kdkppn, nmkppn now use camelCase in DB - no conversion needed
export const REVERSE_USER_FIELD_MAPPINGS: FieldMappings = {
  limitKodeBA: 'limit_kode_ba',
  lastLogin: 'last_login',
  loginAttempts: 'login_attempts',
  lockedUntil: 'locked_until',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  allowMultiSession: 'allow_multi_session',
};

/**
 * Generic field mapper function
 * Maintains existing mapping behavior with improved reusability
 */
export const mapFields = <T extends Record<string, any>>(
  obj: T | null | undefined,
  mappings: FieldMappings
): T | null | undefined => {
  if (!obj || typeof obj !== 'object') {
    return obj;
  }

  const mapped = { ...obj } as Record<string, any>;

  Object.entries(mappings).forEach(([oldKey, newKey]) => {
    if (Object.prototype.hasOwnProperty.call(mapped, oldKey)) {
      mapped[newKey] = mapped[oldKey];
      delete mapped[oldKey];
    }
  });

  return mapped as T;
};

/**
 * Map user fields from database format to frontend format
 * Maintains existing mapUserFieldsToFrontend behavior
 */
export const mapUserFieldsToFrontend = <T extends Record<string, any>>(
  userData: T | null | undefined
): T | null | undefined => {
  return mapFields(userData, STANDARD_USER_FIELD_MAPPINGS);
};

/**
 * Map user fields from frontend format to database format
 * Maintains existing reverse mapping behavior
 */
export const mapUserFieldsToDatabase = <T extends Record<string, any>>(
  userData: T | null | undefined
): T | null | undefined => {
  return mapFields(userData, REVERSE_USER_FIELD_MAPPINGS);
};

/**
 * Map array of user objects to frontend format
 * Maintains existing array mapping behavior
 */
export const mapUserArrayToFrontend = <T extends Record<string, any>>(
  userArray: T[] | null | undefined
): T[] | null | undefined => {
  if (!Array.isArray(userArray)) {
    return userArray;
  }

  const mapped = userArray
    .map((user) => mapUserFieldsToFrontend(user))
    .filter((u): u is T => !!u);
  return mapped;
};

/**
 * Map user object with toJSON() method to frontend format
 * Maintains existing toJSON() behavior
 */
export const mapUserWithToJSON = <T extends Record<string, any>>(
  user: (T & { toJSON?(): T }) | null | undefined
): T | null | undefined => {
  if (!user) {
    return user;
  }

  const userData = typeof user.toJSON === 'function' ? user.toJSON() : user;
  return mapUserFieldsToFrontend(userData);
};

/**
 * Create custom field mapper for specific use cases
 * Allows for domain-specific mappings while maintaining consistency
 */
export const createFieldMapper = <T extends Record<string, any>>(
  mappings: FieldMappings
) => {
  return (obj: T | null | undefined): T | null | undefined => mapFields(obj, mappings);
};

/**
 * Validate field mappings to ensure no conflicts
 * Helps prevent mapping errors during development
 */
export const validateFieldMappings = (mappings: FieldMappings): boolean => {
  const values = Object.values(mappings);
  const uniqueValues = new Set(values);
  
  if (values.length !== uniqueValues.size) {
    throw new Error('Field mappings contain duplicate target fields');
  }
  
  return true;
};

// Validate standard mappings on module load
validateFieldMappings(STANDARD_USER_FIELD_MAPPINGS);
validateFieldMappings(REVERSE_USER_FIELD_MAPPINGS);