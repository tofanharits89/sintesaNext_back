declare namespace NodeJS {
  interface ProcessEnv {
    NODE_ENV?: "development" | "test" | "production";
    PORT?: string;
    API_PREFIX?: string;
    FRONTEND_URL?: string;
    FRONTEND_URL_ALT?: string;
    JWT_SECRET?: string;
    JWT_REFRESH_SECRET?: string;
    JWT_ISSUER?: string;
    JWT_AUDIENCE?: string;
    DB_HOST?: string;
    DB_PORT?: string;
    DB_NAME?: string;
    DB_USER?: string;
    DB_PASSWORD?: string;
    SOCKET_IO_PATH?: string;
    TRUST_PROXY?: "true" | "false";
    RATE_LIMIT_WINDOW_MS?: string;
    RATE_LIMIT_MAX_REQUESTS?: string;
  }
}

export {};

