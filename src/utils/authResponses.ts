/**
 * Unified User Response Helper
 *
 * Standardizes user response format across all auth endpoints
 * Ensures consistent data structure for frontend consumption
 *
 * IMPORTANT: Database Schema Uses camelCase (kdkanwil, nmkanwil, etc.)
 * This helper returns camelCase properties for frontend compatibility:
 * - kdkanwil (db) → kdkanwil (response) [no conversion needed]
 * - nmkanwil (db) → nmkanwil (response) [no conversion needed]
 * - kdkppn (db) → kdkppn (response) [no conversion needed]
 * - nmkppn (db) → nmkppn (response) [no conversion needed]
 * - limit_kode_ba (db) → limitKodeBA (response) [conversion needed]
 */

import { User } from '../models/index.js';

export interface UserResponse {
  id: string | number;
  username: string;
  name: string;
  email: string;
  role: string;
  limitKodeBA?: number;  // camelCase: from db limit_kode_ba
  kdkanwil?: string;     // Direct from db kdkanwil
  kdkppn?: string;       // Direct from db kdkppn
  nmkanwil?: string;     // Direct from db nmkanwil
  nmkppn?: string;       // Direct from db nmkppn
  status: string;
  createdAt: Date | string;
  allowMultiSession?: boolean;
  avatar?: string | null;
}

/**
 * Create standardized user response object
 * Handles both Sequelize model instances and plain objects
 * Direct mapping from database (camelCase fields) to response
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
    limitKodeBA: isModel ? user.limit_kode_ba : user.limit_kode_ba,   // db → camelCase (limit_kode_ba → limitKodeBA)
    kdkanwil: isModel ? user.kdkanwil : user.kdkanwil,                // Direct from db kdkanwil
    kdkppn: isModel ? user.kdkppn : user.kdkppn,                      // Direct from db kdkppn
    nmkanwil: isModel ? user.nmkanwil : user.nmkanwil,                // Direct from db nmkanwil
    nmkppn: isModel ? user.nmkppn : user.nmkppn,                      // Direct from db nmkppn
    status: isModel ? user.status : user.status,
    createdAt: isModel ? (user.createdAt || user.created_at) : (user.createdAt || user.created_at),
    allowMultiSession: isModel ? user.allow_multi_session : user.allow_multi_session,
    avatar: isModel ? user.avatar : user.avatar,
  };
}
