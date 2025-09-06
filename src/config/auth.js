// Authentication-related configuration with environment overrides

const toInt = (v, d) => {
  const n = parseInt(String(v), 10);
  return Number.isFinite(n) ? n : d;
};

export const LOCKOUT_START_ATTEMPTS = toInt(process.env.AUTH_LOCKOUT_START_ATTEMPTS, 5);
export const LOCKOUT_BASE_MINUTES = toInt(process.env.AUTH_LOCKOUT_BASE_MINUTES, 1);
export const LOCKOUT_MULTIPLIER = toInt(process.env.AUTH_LOCKOUT_MULTIPLIER, 2);
export const LOCKOUT_MAX_MINUTES = toInt(process.env.AUTH_LOCKOUT_MAX_MINUTES, 60);

export default {
  LOCKOUT_START_ATTEMPTS,
  LOCKOUT_BASE_MINUTES,
  LOCKOUT_MULTIPLIER,
  LOCKOUT_MAX_MINUTES,
};

