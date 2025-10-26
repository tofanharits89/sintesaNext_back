# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a **Node.js/TypeScript Express.js backend application** for the Sintesa Finance Dashboard. It features:

- **Authentication & Authorization**: JWT-based auth with role-based access control (super_admin, co_admin, kantor_pusat, kanwil_djpb, kppn, user)
- **Real-time Communication**: Socket.IO for messaging and notifications
- **Database**: Sequelize ORM with PostgreSQL/MySQL support
- **Caching & Performance**: Redis for caching, rate limiting, and request optimization
- **Logging**: Winston with daily rotation
- **WhatsApp Integration**: whatsapp-web.js for messaging features
- **Security**: CSRF protection, Helmet security headers, rate limiting, query encryption

## Development Commands

### Development
```bash
npm run dev                    # Start development server with tsx watch
npm run dev:local              # Start with .env.local
npm run dev:monitored          # Run dev server with error monitoring
```

### Building
```bash
npm run build                  # Compile TypeScript to dist/
npm run build:prod             # Production webpack bundle
npm run typecheck              # Run TypeScript type checking
```

### Running
```bash
npm start                      # Run compiled server
npm run start:prod             # Run production with secret validation
npm run start:monitored        # Run with error monitoring
```

### Testing
```bash
npm test                       # Run all Jest tests
npm run test:auth             # Run auth tests only
npm run test:unit             # Run unit tests (saved queries)
npm run test:integration      # Run integration tests
npm run test:e2e              # Run end-to-end tests
npm run test:saved-queries    # Run all saved query tests
npm run test:coverage         # Run with coverage report
COVERAGE=true npm test        # Enable global coverage (80% threshold)
```

### Linting & Formatting
```bash
npm run lint                  # Run ESLint
npm run lint:fix              # Fix ESLint issues
npm run format                # Format with Prettier
npm run format:check          # Check Prettier formatting
```

### Database & Scripts
```bash
npm run validate:secrets      # Validate required environment variables
npm run migrate               # Run database migrations
npm run migrate:saved-queries # Run saved queries migration
npm run seed:saved-queries    # Seed saved queries data
```

## Code Architecture & Structure

### High-Level Architecture

The application follows a **modular, layered architecture**:

```
┌─────────────────────────────────────────────────────────────┐
│                    Express Application                       │
├─────────────────────────────────────────────────────────────┤
│  Route Layer (src/routes/, src/modules/*/routes/)           │
│  → Controllers (src/modules/*/controllers/)                 │
│    → Services (src/modules/*/services/)                     │
│      → Repositories (src/repositories/)                     │
│        → Models (src/models/)                               │
│          → Database (PostgreSQL/MySQL + Sequelize)          │
├─────────────────────────────────────────────────────────────┤
│  Shared Layer (src/shared/)                                 │
│  → Utilities, Cache, Database helpers                       │
├─────────────────────────────────────────────────────────────┤
│  Infrastructure (src/config/, src/middleware/)              │
│  → Security, CORS, Rate Limiting, CSRF, Logging             │
├─────────────────────────────────────────────────────────────┤
│  Real-time (src/socket/)                                    │
│  → Socket.IO handlers and events                            │
└─────────────────────────────────────────────────────────────┘
```

### Key Directories

**Entry Points:**
- `src/server.ts` - Application bootstrap and initialization
- `src/app.ts` - Express app factory with middleware composition

**Configuration:**
- `src/config/` - Centralized configuration (env, database, security, logger)

**Module Organization:**
- `src/modules/` - Feature modules with self-contained structure
  - `auth/` - Authentication & authorization
  - `users/` - User management
  - `messaging/` - Messaging system with Socket.IO
  - `analytics/` - Analytics and reporting
  - `dashboard/` - Dashboard data and widgets
  - `inquiry-data/` - SQL query execution with RBAC
  - `saved-queries/` - User-saved query management
  - `satker/` - Government entity management
  - `transfer-daerah/` - Regional transfer data
  - `epa/` - Budget execution reporting

**Additional Layers:**
- `src/controllers/` - HTTP request handlers (legacy)
- `src/services/` - Business logic layer
- `src/repositories/` - Data access layer
- `src/models/` - Sequelize models
- `src/middleware/` - Express middleware (auth, rate limiting, etc.)
- `src/routes/` - Express route definitions
- `src/socket/` - Socket.IO event handlers
- `src/shared/` - Shared utilities and services

### Inquiry-Data Module Architecture

The `inquiry-data` module demonstrates the service-oriented architecture used throughout the codebase:

```
inquiry-data/
├── controllers/       # Thin HTTP layer (110 lines vs legacy 894)
├── services/
│   ├── InquiryExecutionService      # Main orchestrator
│   ├── QueryEncryptionService       # Base64 encryption
│   ├── QueryValidationService       # Security validation
│   ├── SqlOptimizationService       # MySQL→PostgreSQL conversion
│   ├── RbacQueryService             # Role-based access control
│   ├── PaginationService            # Query pagination
│   └── ExportService                # CSV/Excel export
├── strategies/
│   ├── MySqlToPostgresStrategy      # Syntax conversion
│   └── GroupByFixerStrategy         # PostgreSQL compliance
├── validators/        # express-validator rules
└── __tests__/         # Comprehensive test suite
```

**Security Features:**
- Only SELECT queries allowed
- Blocked keywords: DROP, DELETE, INSERT, UPDATE, ALTER, CREATE, TRUNCATE
- No system catalog access
- RBAC enforcement at SQL level
- Query encryption in transit
- 240s query timeout, 50k row CSV cap

### Middleware Stack (app.ts:84-200)

The application applies middleware in this order:
1. **Early Injection** - Trust proxy, health endpoints
2. **Core Middleware** - Body parsing, compression, CORS
3. **Rate Limiting** - Redis-backed with tiered limits
4. **CSRF Protection** - Unified implementation (disabled in test)
5. **CSRF Exemptions** - refresh-token, login endpoints
6. **API Routes** - Module registration with caching
7. **Error Handlers** - CSRF, rate limit, JWT, upload, 404, global

## Environment Configuration

**Configuration Flow:**
- Environment variables loaded in `src/server.ts:9` BEFORE other imports
- Config validated in `src/config/index.ts:55-64`

**Environment Files:**
- `.env.local` - Development
- `.env.production` - Production
- `.env.example` - Template
- `.env.production.template` - Production template

**Required Environment Variables:**
- `DB_NAME`, `DB_USER`, `DB_PASSWORD` - Database connection
- `JWT_SECRET` - JWT signing key
- Additional vars validated by `npm run validate:secrets`

## Database & Migrations

**Database:**
- PostgreSQL/MySQL via Sequelize ORM
- Connection pooling configured in `src/config/index.ts:25-30`
- Test users auto-initialized in `src/server.ts:189`

**Migrations:**
- `migrations/` - SQL migration files (001-016+)
- `src/migrations/` - Sequelize migration scripts
- Run with `npm run migrate`

## API Structure

**Base URL:** `/api/v1` (configurable via `API_PREFIX`)

**Key Endpoints:**
```
/api/v1/auth/*          - Authentication (login, refresh, register)
/api/v1/users/*         - User management
/api/v1/messaging/*     - Messaging system
/api/v1/analytics/*     - Analytics data
/api/v1/dashboard/*     - Dashboard widgets
/api/v1/inquiry-data/*  - SQL query execution
/api/v1/saved-queries/* - Saved query management
/api/v1/carisatker/*    - Government entity queries
/api/v1/transfer-daerah/* - Regional transfer data
/api/v1/epa/rekap/*     - Budget execution reports
/api/v1/notifications/* - Notification system
```

**Rate Limiting:**
- Auth endpoints: 60s/15 requests (login), 60s/30 requests (refresh)
- General API: 15min/450 requests (production)
- Redis-backed distributed rate limiting

## Testing Structure

**Framework:** Jest with `@swc/jest` for performance

**Test Organization:**
- `tests/` - Integration and E2E tests
- `src/**/__tests__/` - Unit tests
- `tests/auth/` - Authentication tests
- Named `*.test.ts` or `*.test.js`

**Coverage Thresholds:**
- Global: 80% (branches, functions, lines, statements)
- Specific components may have higher thresholds (e.g., SavedQueryService: 90%)

**Running Specific Tests:**
```bash
npm test -- --testPathPattern="savedQuery"
npm test -- --testNamePattern="should create"
npm test -- --watch  # Watch mode
```

## Security Features

**Authentication & Authorization:**
- JWT with configurable expiration (`JWT_EXPIRES_IN`)
- Token versioning for security (`src/services/initServices.ts`)
- Session management with database-backed sessions
- Role-based access control across all modules

**Request Security:**
- Helmet for security headers with CSP
- CSRF protection (unified implementation, disabled in test)
- Rate limiting (Redis-backed, tiered by endpoint type)
- CORS with configurable allowlist
- Input validation with express-validator
- Query encryption for inquiry-data module

**Database Security:**
- Parameterized queries via Sequelize
- Connection SSL support
- Prepared statements for raw SQL

## Caching Strategy

**Redis Caching:**
- Request caching for API responses
- Session storage
- Rate limiting counters
- Cache disabled in test environment (`NODE_ENV === "test"`)

**HTTP Caching:**
- ETag support for static endpoints
- Compression with configurable levels
- Custom compression for large JSON responses (level 3)

## Socket.IO Configuration

**Setup:** `src/socket/index.ts` initialized in `src/server.ts:139`

**CORS:** Configured with private network support
- Base origins from config
- Optional private network access (`CORS_ALLOW_PRIVATE_NETWORK=true`)
- Supports office/internal deployments

**Handlers:** Event-based messaging system
- Real-time notifications
- Message delivery status
- Integration with messaging module

## Logging

**Framework:** Winston with daily rotation

**Configuration:** `src/config/logger.ts`

**Logs Location:** `logs/`
- `combined-YYYY-MM-DD.log` - All logs
- `error-YYYY-MM-DD.log` - Errors only
- Audit logs for security events

**Structured Logging:** JSON format with metadata

## WhatsApp Integration

**Library:** whatsapp-web.js (`package.json:95`)

**Features:**
- QR code authentication
- Message sending/receiving
- File attachments
- Contact management

**Session Storage:** `.wwebjs_auth/` (gitignored)

## Build & Deployment

**Development Build:**
```bash
npm run build          # TypeScript compilation to dist/
```

**Production Build:**
```bash
npm run build:prod     # Webpack bundle with optimizations
```

**Docker Support:**
- `Dockerfile` - Production container
- `Dockerfile.dev` - Development container
- `.dockerignore` configured

**Production Deployment:**
```bash
npm run start:prod     # Validates secrets before starting
```

## Code Style & Conventions

**TypeScript:**
- Strict mode enabled
- ESM modules (`"type": "module"` in package.json)
- 2-space indentation, semicolons, 100 print width (Prettier)
- Double quotes enforced

**File Naming:**
- kebab-case: `query-validation.service.ts`
- PascalCase allowed for class files: `CacheService.ts`
- Suffixes: `.routes.ts`, `.service.ts`, `.controller.ts`

**Naming Conventions:**
- Classes/Interfaces: PascalCase
- Functions/variables: camelCase
- Constants: UPPER_SNAKE_CASE

**Linting & Formatting:**
- ESLint flat config (`.eslint.config.mjs`)
- Prettier integration (`.prettier.config.mjs`)
- Treat warnings as issues to fix before PR

## Commit Conventions

**Format:** Conventional Commits
```
<type>(<scope>): <subject>
```

**Types:**
- `feat:` - New feature
- `fix:` - Bug fix
- `chore:` - Maintenance
- `docs:` - Documentation
- `refactor:` - Code refactoring
- `test:` - Test changes

**Examples:**
```
feat(auth): add device fingerprint checks
fix(saved-queries): resolve pagination issue
chore: update database migration scripts
```

## Migration & Data Management

**Database Migrations:**
```bash
# Run migrations
npm run migrate

# Saved queries specific
npm run migrate:saved-queries
npm run migrate:saved-queries:scope

# Backfill operations
npm run migrate:backfill:last-message-at:dry  # Preview
npm run migrate:backfill:last-message-at      # Execute
```

**Data Scripts:**
- `scripts/validate-secrets.js` - Validate environment
- `scripts/generate-secrets.js` - Generate secrets
- `scripts/seed-saved-queries.js` - Seed test data

## Troubleshooting

**Port Already in Use:**
- Server auto-finds available port starting from configured `PORT`
- Logs warning if alternative port used

**Database Connection:**
- Test connection in `src/server.ts:174-183`
- Requires both main and monev2025 databases
- Check `DB_*` environment variables

**Redis Connection:**
- Required for rate limiting and caching
- Check `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`

**Secret Validation:**
- Run `npm run validate:secrets` to check all required vars
- Required: DB_NAME, DB_USER, DB_PASSWORD, JWT_SECRET

## Additional Resources

**Project Documentation:**
- `AGENTS.md` - Detailed project guidelines
- `src/modules/inquiry-data/README.md` - Inquiry module architecture
- `tests/README.md` - Testing documentation

**Health Check:**
- `/health` - Basic health check with uptime
- `/api/v1/health` - API health with environment info
- Includes cache status and database connectivity
