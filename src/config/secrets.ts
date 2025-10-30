// Secure configuration management
export const getSecrets = () => ({
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306'),
    username: process.env.DB_USER || process.env.DB_USERNAME || '',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || '',
  },
  jwt: {
    secret: process.env.JWT_SECRET || '',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || '',
  }
});

// Validate required environment variables
export const validateSecrets = () => {
  const requiresJwt = process.env.USE_JWT === 'true';
  const required = [
    'DB_HOST', 'DB_PASSWORD', 'DB_NAME',
    ...(requiresJwt ? ['JWT_SECRET'] : []), 'REDIS_HOST'
  ];
  
  // Check for DB_USER or DB_USERNAME
  if (!process.env.DB_USER && !process.env.DB_USERNAME) {
    required.push('DB_USER');
  }
  
  const missing = required.filter(key => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
};