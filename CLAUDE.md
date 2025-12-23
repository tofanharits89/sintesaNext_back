# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**SintesaNEx Backend** is the Node.js/Express backend server for the Indonesian government finance dashboard system built for the Ministry of Finance (Kementerian Keuangan Republik Indonesia). It provides RESTful APIs, real-time Socket.IO connections, and secure session-based authentication for financial data monitoring and reporting.

## Development Commands

### Core Development
```bash
npm run dev              # Start development server with tsx watch
npm run dev:local        # Development with local env file
npm run build            # TypeScript compilation to dist/
npm run start            # Start production server
npm run start:prod       # Production with secrets validation
```

### Testing
```bash
npm test                 # Run Jest test suite
npm run test:auth        # Authentication-specific tests
npm run test:security    # Security tests with npm audit
npm run test:unit        # Unit tests for saved queries
npm run test:integration # Integration tests
npm run test:e2e         # End-to-end tests
npm run test:coverage    # Coverage report (set COVERAGE=true env var)

# Run specific test file
npm test -- --testPathPattern="savedQueryModel"
```

### Code Quality
```bash
npm run lint             # ESLint checking
npm run lint:fix         # ESLint with auto-fix
npm run typecheck        # TypeScript type checking
npm run format           # Prettier formatting
npm run format:check     # Check Prettier formatting
```

### Database & Migration
```bash
npm run migrate          # Database migrations
npm run migrate:saved-queries     # Saved queries migration
npm run seed:saved-queries        # Seed saved queries
```

### Scripts & Utilities
```bash
npm run generate:secrets  # Generate new secrets
npm run validate:secrets  # Validate required secrets
npm run fetch-admin-data  # Fetch Indonesia administrative data
```

## Technology Stack

- **Runtime**: Node.js with ES2022 modules
- **Framework**: Express.js 5
- **Language**: TypeScript (ES2022 target, strict mode)
- **Database**: PostgreSQL (dual database setup: v3_next, monev)
- **ORM**: Sequelize
- **Caching**: Redis (sessions, caching, rate limiting)
- **Authentication**: Session-based with Redis store
- **Real-time**: Socket.IO
- **Testing**: Jest with Supertest, SWC for transpilation
- **Security**: Helmet, CSRF protection, rate limiting

## Architecture

### Application Bootstrap Pattern
The app uses a factory pattern with `createApp()` in `src/app.ts`:
- Accepts three middleware injection hooks: `prepend`, `beforeSecurity`, `append`
- `createApp()` returns Express app; `server.ts` calls it to inject server-specific middleware
- Entry point is `src/server.ts` which loads env vars first, then builds app with socket

### Directory Structure
```
src/
├── config/                # Configuration files (database, auth, CORS, caching)
├── middleware/            # Express middleware (auth, security, validation)
├── modules/               # Business modules by feature (auth, dashboard, messaging, inquiry-data, saved-queries, epa)
├── services/              # Service layer
│   ├── business/         # Business logic services (whatsapp, messaging)
│   ├── infrastructure/   # Infrastructure services (cache, compression, session)
│   ├── monitoring/       # System monitoring (health, metrics, history)
│   ├── rate-limiting/    # Advanced rate limiting (detection, blocking, core)
│   └── security/         # Security services
├── shared/                # Shared utilities, types, database, RBAC
├── models/                # Sequelize data models
├── routes/                # Express route definitions
├── socket/                # Socket.IO real-time features
├── utils/                 # Utility functions
├── validators/            # Input validation schemas
└── setup/                 # Application setup and initialization
    ├── applyCoreMiddleware.ts   # Core middleware stack
    ├── registerApiRoutes.ts       # Route registration
    ├── registerHealthEndpoints.ts
    └── initializeMonitoring.ts
```

### Key Patterns

#### Modular Architecture
- Each business module (`src/modules/*`) contains its own controllers, services, routes, and types
- Routes are registered centrally in `src/setup/registerApiRoutes.ts`
- Services are organized by layer (business, infrastructure, security, monitoring, rate-limiting)

#### Database Layer
- **Dual Database Setup**:
  - `v3_next`: Main application database (users, sessions, messages)
  - `monev`: Analytics and reporting database (financial data, monitoring)
- Connection pooling with configurable min/max connections (default: 2-10)
- Sequelize models with associations

#### Session System
- **Database-only sessions** with Redis for verification cache only
- Session stored in `v3_next.sessions` table with TTL fields (`absoluteExpiresAt`, `inactivityExpiresAt`)
- Redis used for auth verification cache with configurable TTL
- CSRF protection with token hash stored in session
- Single session per user enforcement
- Hourly cleanup job removes expired sessions from DB

#### Authentication & Authorization
- Session-based authentication with HTTP-only cookies
- **Hierarchical RBAC roles**: super_admin → co_admin → kantor_pusat → kanwil_djpb → kppn → lainnya
- Permission-based access control defined in `src/shared/rbac.ts` (single source of truth)
- Route-level and resource-level authorization checks via `authenticate` and `requireAdmin` middleware

#### API Design
- RESTful APIs with `/api/v1` prefix
- Modular routing by feature in `src/routes/`
- Comprehensive input validation with express-validator
- Rate limiting with Redis storage (tiered limits per endpoint type)

#### Caching Strategy
- Redis-backed caching with TTL configuration in `src/config/cacheConfig.ts`
- ETag-based conditional requests for health/static endpoints
- Response compression (gzip, configurable level 6)
- Cache disabled in test environment to prevent stale reads in suites

## Security Implementation

### CSRF Protection
- Global CSRF middleware from `src/middleware/simpleCsrf.ts`
- Exempt paths: `/csp-report`, `/health`, `/auth/login`
- CSRF token hash stored in session
- Token validation on state-changing requests

### Security Headers
- Helmet.js with CSP configuration
- Content Security Policy in `src/config/security.ts`
- Trust proxy configuration for rate limiting accuracy
- CORS allowlist via `CORS_ALLOWLIST` env var

### Rate Limiting
- Redis-backed rate limiting from `src/middleware/rateLimitMiddleware.ts`
- Advanced rate limiting service in `src/services/rate-limiting/`
- Spam detection and IP blocking
- Tiered limits: login (60s/15req), register (300s/15req), general (configurable)

## Testing

### Test Configuration
- Jest with SWC transpilation for TypeScript
- Coverage thresholds: 80% global; higher for saved query components (90%)
- Test database: Uses existing test database, cleans up after each test
- Key test users: `39469013-df11-4d72-9f9c-6caa89fb70e5` (primary), `51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab` (secondary)

### Important: Caching in Tests
- Redis caching middleware is **disabled in test environment** (`NODE_ENV === "test"`)
- This prevents stale cache reads when tests mutate data and immediately verify
- Production/dev keep caching enabled for performance
- To simulate production caching locally, start server with `NODE_ENV=development` outside Jest

### Running Tests
```bash
# All tests
npm test

# With coverage
COVERAGE=true npm test

# Specific test patterns
npm test -- --testPathPattern="savedQuery"
npm test -- --testNamePattern="should create a saved query"
```

## Database Models

Key models in `src/models/`:
- **User**: User accounts with RBAC roles (role, kdkanwil, kdkppn)
- **Session**: Database-backed sessions with TTL (absoluteExpiresAt, inactivityExpiresAt)
- **Message/Conversation**: Messaging system with participants
- **SavedQuery**: SQL query management with permissions
- **Notification/NotificationRead**: System notifications
- **PasswordHistory**: Password change tracking

## Environment Configuration

### Required Environment Variables
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` - Main database
- `MONEV_DB_HOST`, `MONEV_DB_PORT`, `MONEV_DB_NAME`, etc. - Monev database
- `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` - Redis connection
- `SESSION_SECRET`, `CSRF_SECRET` - Security keys
- `CORS_ALLOWLIST` - Comma-separated origins
- `PORT` - Server port (default: 88)
- `TRUST_PROXY` - Proxy trust level (1 for single proxy, true for all)
- `CORS_ALLOW_PRIVATE_NETWORK` - Allow private network IPs (true/false)

### Development Setup
- Use `.env.local` for local development
- TypeScript compilation with source maps
- Hot reloading with tsx watch

## Common Patterns

### Service Layer Usage
- Services are injected into controllers (typically as direct imports)
- Business logic separated from infrastructure concerns
- Use repository pattern for data access (Sequelize models)

### Error Handling
- Consistent error response format via `src/middleware/errorHandler.ts`
- Specific handlers: csrfErrorHandler, rateLimitErrorHandler, fileUploadErrorHandler
- Detailed error logging with Winston

### Input Validation
- Use express-validator for all API inputs
- Validation schemas organized by module in `src/validators/`
- Custom sanitizers for security-sensitive data

### Adding a New Module
1. Create module folder: `src/modules/<module-name>/`
2. Add controller, service, routes, types, index.ts
3. Register routes in `src/setup/registerApiRoutes.ts`
4. Add RBAC permissions if needed in `src/shared/rbac.ts`
5. Create tests in `src/modules/<module-name>/__tests__/` or `tests/`

## Socket.IO Real-time Features

- Initialized in `src/socket/index.ts`
- Handlers in `src/socket/handlers.ts`
- Events: `user_connected`, `new_message`, `message_read`, `notification`
- CORS validation matches API allowlist
- Connection management with user-based limits
