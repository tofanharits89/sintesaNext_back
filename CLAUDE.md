# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Running the Application
```bash
# Development with hot reload
npm run dev

# Development with monitoring (includes PowerShell error monitor)
npm run dev:monitored

# Production build and start
npm run build
npm run start:prod

# Start with local environment file
npm run dev:local
```

### Testing
```bash
# Run all tests
npm test

# Run specific test suites
npm run test:auth                    # Authentication tests
npm run test:unit                    # Unit tests for saved-queries
npm run test:integration            # Integration tests
npm run test:e2e                    # End-to-end tests
npm run test:saved-queries          # All saved-query tests
npm run test:coverage              # With coverage report
npm run test:security              # Security tests + npm audit
npm run test:domains               # Domain-specific tests

# Run specific test file
npm test -- path/to/test/file.test.ts
```

### Linting & Formatting
```bash
# Lint code
npm run lint
npm run lint:fix

# Format code
npm run format
npm run format:check
```

### Type Checking
```bash
# Type check without building
npm run typecheck
```

### Database Operations
```bash
# Run migrations
npm run migrate

# Generate secrets
npm run generate:secrets

# Validate secrets
npm run validate:secrets

# Saved query specific migrations
npm run migrate:saved-queries
npm run migrate:saved-queries:scope
npm run seed:saved-queries

# Backfill data
npm run migrate:backfill:last-message-at:dry
npm run migrate:backfill:last-message-at
```

### Build Commands
```bash
# Standard TypeScript build
npm run build

# Production webpack build
npm run build:prod
```

## High-Level Architecture

### Core Technologies
- **Runtime**: Node.js with TypeScript (ES2022 modules)
- **Web Framework**: Express.js v5 with Socket.IO
- **Databases**: PostgreSQL (primary), MySQL (TKD25), additional PostgreSQL (monev2025)
- **Cache & Session Store**: Redis
- **Authentication**: JWT with HTTP-only cookies, no session middleware
- **ORM**: Sequelize
- **Testing**: Jest with SWC transformer
- **Build**: TypeScript compiler + Webpack for production

### Application Structure

```
src/
├── server.ts              # Application entry point - initializes HTTP server, Socket.IO,
                          # database connections, security services, and starts listening

├── app.ts                 # Express app factory - configures middleware stack, CSRF,
                          # rate limiting, caching, and route registration

├── config/                # Centralized configuration management
│   ├── index.ts          # Main config with environment variable parsing
│   ├── logger.ts         # Winston logging configuration
│   ├── cors.ts           # CORS allowlist and options
│   ├── security.ts       # Helmet CSP and security headers
│   ├── sequelize.ts      # Primary PostgreSQL connection
│   ├── sequelizeMonev2025.ts  # Secondary DB connection
│   └── sequelizeTKD25.ts # MySQL connection
│
├── models/               # Sequelize models with defined associations
│   ├── index.ts         # Model associations and sync function
│   ├── User.ts
│   ├── Session.ts
│   ├── Conversation.ts
│   ├── Message.ts
│   ├── SavedQuery.ts
│   └── ...
│
├── middleware/           # Express middleware stack
│   ├── auth.ts          # JWT authentication & role-based authorization
│   ├── errorHandler.ts  # Comprehensive error handling
│   ├── rateLimitMiddleware.ts  # Redis-backed rate limiting
│   ├── unifiedCsrf.ts   # CSRF protection (synchronizer token pattern)
│   └── ...
│
├── modules/              # Feature modules with MVC structure
│   ├── auth/            # JWT auth, login/logout, session management
│   ├── analytics/       # Analytics endpoints
│   ├── dashboard/       # Dashboard data aggregation
│   ├── inquiry-data/    # SQL query execution with validation
│   ├── messaging/       # Real-time messaging (Socket.IO)
│   ├── saved-queries/   # User-saved query management
│   ├── users/           # User management
│   └── ...
│
├── services/            # Business logic and external integrations
│   ├── cache.ts         # Redis cache client
│   ├── rate-limiting/   # Advanced rate limiting with block manager
│   ├── session/         # Session storage and cleanup
│   └── ...
│
├── routes/              # Express route handlers (legacy, migrating to modules/)
│   ├── authRoutes.ts
│   ├── userRoutes.ts
│   └── ...
│
├── setup/               # App initialization helpers
│   ├── registerApiRoutes.ts  # Mounts all API routes with middleware
│   └── ...
│
├── socket/              # Socket.IO handlers
│   └── handlers.ts
│
└── utils/               # Shared utilities
    ├── rbac.ts         # Role-based access control
    ├── validationHelpers.ts
    └── ...
```

### Key Architectural Patterns

**1. Module Organization**
- Each feature lives in `/src/modules/{name}/` with controllers, routes, services, and types
- Routes are registered in `src/setup/registerApiRoutes.ts` with appropriate middleware
- Controllers handle HTTP concerns, services contain business logic

**2. Authentication Flow**
- Single-session model: one HTTP-only cookie containing JWT
- No express-session middleware (database-only sessions)
- CSRF protection enabled in all environments except tests
- Token versioning for security (invalidate all sessions on password change)

**3. Database Strategy**
- Three database connections:
  - Primary PostgreSQL: main application data
  - Monev2025 PostgreSQL: dashboard/analytics data
  - TKD25 MySQL: transfer daerah data
- Models use Sequelize ORM with defined associations
- Migrations in `/migrations/` directory

**4. Security Middleware Stack** (applied in order)
1. Trust proxy configuration
2. Compression
3. Security headers (Helmet + CSP)
4. CORS validation
5. Rate limiting (Redis-backed)
6. CSRF protection (except auth endpoints)
7. Redis request caching (disabled in tests)
8. Route handlers

**5. Real-time Messaging**
- Socket.IO with JWT authentication
- Separate rate limiting for messaging events
- Message delivery tracking with read receipts
- Conversation and participant management

**6. Rate Limiting**
- Tiered approach: different limits for auth vs API routes
- Redis-backed for distributed deployments
- Login: 5 attempts/minute (prod), 100 (dev)
- General API: 450 requests/15 minutes (prod), unlimited (dev)
- Messaging-specific limits to prevent spam

**7. Error Handling**
- Centralized error handlers in `src/middleware/errorHandler.ts`
- Specific handlers for: CSRF, rate limiting, JWT, file uploads, 404
- Structured error responses with appropriate HTTP codes

### Database Migrations

Migrations are SQL files in `/migrations/` directory:
- `001-014`: Core messaging system tables
- `004`: Saved queries table creation
- `005-006`: Indexes for sessions and tokens
- `009-016`: Message performance and status fields

Key migration scripts:
- `npm run migrate:saved-queries` - Initialize saved queries
- `npm run migrate:backfill:last-message-at` - Populate conversation timestamps

### Environment Configuration

Critical environment variables (see `.env.example`):
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` - Primary DB
- `MONEV_DB_*` - Secondary database
- `TKD25_DB_*` - MySQL database
- `JWT_SECRET` - Authentication secret (REQUIRED)
- `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` - Cache layer
- `CORS_ALLOWLIST` - Comma-separated list of allowed origins
- `API_PREFIX` - Versioned API path (default: `/api/v1`)

Development uses `.env.local`, production uses `.env.production`.

### Testing Strategy

- Jest configuration in `jest.config.js`
- SWC transformer for fast test execution
- Coverage threshold: 80% global, 90% for saved query services
- Test suites organized by module and type (unit/integration/e2e)
- Tests disable caching to avoid stale reads
- Special rate limiting for test environment

### Build System

- TypeScript compilation with ES2022 module target
- `tsc` for development builds
- Webpack for production builds (with terser minification)
- Post-build script copies JS files
- Output directory: `dist/`

### Docker Support

- `Dockerfile` - Production image
- `Dockerfile.dev` - Development image with hot reload
- Binds to `0.0.0.0` for container networking
- Port 88 by default (configurable)

### Logging

- Winston logger with daily rotation
- Console logging in development (colorized)
- File logging in production (rotated daily)
- Log levels: error, warn, info, http, debug
- Structured metadata support

## Working with Specific Features

### Adding a New Module
1. Create directory: `src/modules/{name}/`
2. Add routes: `src/modules/{name}/routes/{name}.routes.ts`
3. Add controllers: `src/modules/{name}/controllers/*.ts`
4. Add services: `src/modules/{name}/services/*.ts`
5. Register routes in `src/setup/registerApiRoutes.ts`
6. Add authentication middleware if needed
7. Add tests in `src/__tests__/` or `tests/`

### Database Changes
1. Create SQL migration file in `/migrations/`
2. Use descriptive naming: `XXX-descriptive-name.sql`
3. Test migration with: `npm run migrate`
4. Add model changes to `src/models/` if using ORM
5. Update associations in `src/models/index.ts`

### Authentication Changes
- JWT handling: `src/middleware/auth.ts`
- Session storage: `src/services/session/`
- Cookie configuration: `src/config/cookies.ts`
- CSRF protection: `src/middleware/unifiedCsrf.ts`

### Rate Limiting
- Configuration: `src/config/index.ts` (`rateLimit` section)
- Middleware: `src/middleware/rateLimitMiddleware.ts`
- Advanced features: `src/services/rate-limiting/`

### Caching
- Redis client: `src/services/cache.ts`
- Request caching: `src/middleware/redisRequestCache.ts`
- Cache warming: `src/services/cacheWarmingService.ts`

## Common Development Tasks

### Running with Different Environments
```bash
# Use local .env.local
npm run dev:local

# Production mode
NODE_ENV=production npm run dev

# Test environment (for Jest)
NODE_ENV=test npm test
```

### Database Operations
```bash
# Check connection
node -e "import('./src/config/sequelize.js').then(m => m.testConnection().then(r => console.log(r)))"

# Sync models (dev only - creates tables)
# Update src/server.ts to call syncDatabase(true) temporarily
```

### Monitoring & Debugging
```bash
# Monitor errors (PowerShell script)
npm run monitor

# Generate secrets
npm run generate:secrets

# Validate environment
npm run validate:secrets
```

### Redis Operations
```bash
# Redis is required for:
# - Rate limiting
# - Session storage
# - Request caching
# - Cache invalidation

# Connect to Redis
redis-cli -h localhost -p 6379 -a defaultpassword

# Clear cache (requires CACHE_INVALIDATE_SECRET)
curl -X POST http://localhost:88/api/v1/cache/invalidate \
  -H "X-Cache-Invalidate-Secret: YOUR_SECRET"
```
