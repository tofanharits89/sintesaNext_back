/**
 * User Context Utility
 * Standardized user object creation across all middleware
 */

export interface AuthUser {
  id: string;
  username: string;
  name: string;
  email: string;
  role: string;
  status: string;
  kdkanwil: string | null;
  kdkppn: string | null;
  nmkanwil: string | null;
  nmkppn: string | null;
  limitKodeBA: string | null;
}

/**
 * Create standardized user context object
 * Ensures consistent camelCase property names across all middleware
 */
export function createUserContext(user: any): AuthUser {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    kdkanwil: user.kd_kanwil,
    kdkppn: user.kd_kppn,
    nmkanwil: user.nm_kanwil,
    nmkppn: user.nm_kppn,
    limitKodeBA: user.limit_kode_ba,
  };
}
