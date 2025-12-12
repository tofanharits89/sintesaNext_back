/**
 * User Context Utility
 * Standardized user object creation across all middleware
 *
 * IMPORTANT: Database Schema Uses camelCase (kdkanwil, nmkanwil, kdkppn, nmkppn)
 * No conversion needed - fields match between DB and context.
 *
 * Naming Convention:
 * - Database fields: kdkanwil, nmkanwil, kdkppn, nmkppn, limit_kode_ba
 * - User context: kdkanwil, nmkanwil, kdkppn, nmkppn, limitKodeBA
 *
 * Only limit_kode_ba is converted to limitKodeBA for camelCase consistency.
 */

import { normalizeRole } from "../shared/rbac.js";

export interface AuthUser {
  id: string;
  username: string;
  name: string;
  email: string;
  role: string;
  status: string;
  kdkanwil: string | null;    // Direct from db kdkanwil
  kdkppn: string | null;      // Direct from db kdkppn
  nmkanwil: string | null;    // Direct from db nmkanwil
  nmkppn: string | null;      // Direct from db nmkppn
  limitKodeBA: string | null; // camelCase: from db limit_kode_ba
}

/**
 * Create standardized user context object
 * Fields already in camelCase from database - no conversion needed
 *
 * @param user - User model instance or plain object with db field names
 * @returns Standardized user object with camelCase properties
 */
export function createUserContext(user: any): AuthUser {
  const normalizedRole = normalizeRole(user.role) || user.role;
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    email: user.email,
    role: normalizedRole,
    status: user.status,
    kdkanwil: user.kdkanwil,           // Direct from db kdkanwil
    kdkppn: user.kdkppn,               // Direct from db kdkppn
    nmkanwil: user.nmkanwil,           // Direct from db nmkanwil
    nmkppn: user.nmkppn,               // Direct from db nmkppn
    limitKodeBA: user.limit_kode_ba,   // Only conversion: limit_kode_ba → limitKodeBA
  };
}
