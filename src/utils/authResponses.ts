/**
 * Unified User Response Helper
 *
 * Standardizes user response format across all auth endpoints
 * Ensures consistent data structure for frontend consumption
 *
 * IMPORTANT: Database Schema Uses snake_case (kd_kanwil, nm_kanwil, etc.)
 * This helper returns camelCase properties for frontend compatibility:
 * - kd_kanwil (db) → kdkanwil (response)
 * - nm_kanwil (db) → nmkanwil (response)
 * - kd_kppn (db) → kdkppn (response)
 * - nm_kppn (db) → nmkppn (response)
 * - limit_kode_ba (db) → limitKodeBA (response)
 */

import { User } from '../models/index.js';

export interface UserResponse {
  id: string | number;
  username: string;
  name: string;
  email: string;
  role: string;
  limitKodeBA?: number;  // camelCase: from db limit_kode_ba
  kdkanwil?: string;     // camelCase: from db kd_kanwil
  kdkppn?: string;       // camelCase: from db kd_kppn
  nmkanwil?: string;     // camelCase: from db nm_kanwil
  nmkppn?: string;       // camelCase: from db nm_kppn
  status: string;
  createdAt: Date | string;
}

/**
 * Create standardized user response object
 * Handles both Sequelize model instances and plain objects
 * Converts database snake_case to camelCase for frontend
 *
 * @param user - User model instance or plain object with db field names
 * @returns Standardized response with camelCase properties
 */
export function createUserResponse(user: any): UserResponse {
  // Handle Sequelize model instance
  const isModel = typeof user.get === 'function';

  return {
    id: isModel ? user.id : user.id,
    username: isModel ? user.username : user.username,
    name: isModel ? (user.name || user.username) : (user.name || user.username),
    email: isModel ? (user.email || `${user.username}@example.com`) : (user.email || `${user.username}@example.com`),
    role: isModel ? user.role : user.role,
    limitKodeBA: isModel ? user.limit_kode_ba : user.limit_kode_ba,       // db → camelCase
    kdkanwil: isModel ? user.kd_kanwil : user.kd_kanwil,                  // db → camelCase
    kdkppn: isModel ? user.kd_kppn : user.kd_kppn,                        // db → camelCase
    nmkanwil: isModel ? user.nm_kanwil : user.nm_kanwil,                  // db → camelCase
    nmkppn: isModel ? user.nm_kppn : user.nm_kppn,                        // db → camelCase
    status: isModel ? user.status : user.status,
    createdAt: isModel ? (user.createdAt || user.created_at) : (user.createdAt || user.created_at),
  };
}
