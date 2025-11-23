import { loadEnv } from './env.js';

// Ensure environment variables are loaded once for any entry point
loadEnv();

export const config = {
  app: {
    port: parseInt(process.env.PORT || '88'),
    env: process.env.NODE_ENV || 'development',
    apiPrefix: process.env.API_PREFIX || '/api/v1',
  },
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    name: process.env.DB_NAME,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    dialect: (() => {
      const value = process.env.DB_DIALECT || 'postgres';
      const allowed = ['postgres', 'sqlite'] as const;
      if (!allowed.includes(value as any)) {
        throw new Error(`Invalid DB_DIALECT "${value}". Allowed: ${allowed.join(', ')}`);
      }
      return value as (typeof allowed)[number];
    })(),
    pool: {
      min: parseInt(process.env.DB_POOL_MIN || '2'),
      max: parseInt(process.env.DB_POOL_MAX || '10'),
      acquire: 30000,
      idle: 10000,
    },
  },
  auth: {
    sessionSecret: process.env.SESSION_SECRET,
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS || '12'),
  },
  cors: {
    origins: process.env.CORS_ALLOWLIST?.split(',').map(s => s.trim()) || ['http://localhost:3000'],
    credentials: true,
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD,
    db: parseInt(process.env.REDIS_DB || '0'),
  },
  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'), // 15 minutes
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '450'),
  },
};

// Validation
const requiredEnvVars = ['DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const missing = requiredEnvVars.filter(key => !process.env[key]);
if (missing.length > 0) {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}
