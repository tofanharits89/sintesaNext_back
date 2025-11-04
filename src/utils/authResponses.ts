/**
 * Unified User Response Helper
 *
 * Standardizes user response format across all auth endpoints
 * Ensures consistent data structure for frontend consumption
 */

import { User } from '../models/index.js';

export interface UserResponse {
  id: string | number;
  username: string;
  name: string;
  email: string;
  role: string;
  limitKodeBA?: number;
  kdkanwil?: string;
  kdkppn?: string;
  nmkanwil?: string;
  nmkppn?: string;
  status: string;
  createdAt: Date | string;
}

/**
 * Create standardized user response object
 * Handles both Sequelize model instances and plain objects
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
    limitKodeBA: isModel ? user.limit_kode_ba : user.limit_kode_ba,
    kdkanwil: isModel ? user.kd_kanwil : user.kd_kanwil,
    kdkppn: isModel ? user.kd_kppn : user.kd_kppn,
    nmkanwil: isModel ? user.nm_kanwil : user.nm_kanwil,
    nmkppn: isModel ? user.nm_kppn : user.nm_kppn,
    status: isModel ? user.status : user.status,
    createdAt: isModel ? (user.createdAt || user.created_at) : (user.createdAt || user.created_at),
  };
}
