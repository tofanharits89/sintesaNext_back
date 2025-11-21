/**
 * User Context Utility
 * Standardized user object creation across all middleware
 *
 * IMPORTANT: Database Schema Uses snake_case (kd_kanwil, nm_kanwil, kd_kppn, nm_kppn)
 * This utility converts them to camelCase for frontend compatibility.
 *
 * Naming Convention:
 * - Database fields: kd_kanwil, nm_kanwil, kd_kppn, nm_kppn, limit_kode_ba
 * - User context: kdkanwil, nmkanwil, kdkppn, nmkppn, limitKodeBA
 *
 * This conversion happens automatically in createUserContext().
 */

import { normalizeRole } from "../shared/rbac.js";

export interface AuthUser {
  id: string;
  username: string;
  name: string;
  email: string;
  role: string;
  status: string;
  kdkanwil: string | null;    // camelCase: from db kd_kanwil
  kdkppn: string | null;      // camelCase: from db kd_kppn
  nmkanwil: string | null;    // camelCase: from db nm_kanwil
  nmkppn: string | null;      // camelCase: from db nm_kppn
  limitKodeBA: string | null; // camelCase: from db limit_kode_ba
}

/**
 * Create standardized user context object
 * Converts database snake_case fields to camelCase for frontend compatibility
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
    kdkanwil: user.kd_kanwil,      // db: kd_kanwil → context: kdkanwil
    kdkppn: user.kd_kppn,          // db: kd_kppn → context: kdkppn
    nmkanwil: user.nm_kanwil,      // db: nm_kanwil → context: nmkanwil
    nmkppn: user.nm_kppn,          // db: nm_kppn → context: nmkppn
    limitKodeBA: user.limit_kode_ba, // db: limit_kode_ba → context: limitKodeBA
  };
}
