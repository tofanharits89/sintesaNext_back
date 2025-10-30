# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**SintesaNEx Backend** - Production-grade TypeScript backend for Indonesian Government Finance Dashboard (Sintesa). Features RESTful API with Socket.IO real-time messaging, multi-database analytics, JWT authentication, and comprehensive security middleware.

**Tech Stack:**
- Node.js 20 LTS + TypeScript 5.x (ES2022 modules)
- Express 5.x + Socket.IO 4.x
- Sequelize 6.x ORM (PostgreSQL + MySQL)
- Redis (sessions & caching)
- Jest 30.x + Supertest (testing)
- Winston (logging) + Puppeteer (PDF generation)

---

## Common Development Commands

### Development
```bash
npm run dev                    # Start dev server with watch mode (tsx)
npm run dev:local              # Use .env.local environment
npm run dev:monitored          # Dev server + monitoring in parallel
npm run dev:monitor:tab        # Dev server + monitor in background tab
```

### Production
```bash
npm run build                  # Compile TypeScript (tsc)
npm run build:prod             # Webpack production build
npm run start                  # Start compiled server (dist/server.js)
npm run start:prod             # Validate secrets + start production
npm run start:monitored        # Production server + monitoring
```

### Testing
```bash
npm test                       # Run all tests
npm run test:unit              # Saved Query unit tests only
npm run test:integration       # Saved Query integration tests
npm run test:e2e               # Saved Query e2e tests
npm run test:saved-queries     # All Saved Query tests
npm run test:coverage          # Saved Query tests with coverage
npm run test:auth              # Authentication tests
npm run test:domains           # Domain-specific tests
npm run test:security          # Security tests + audit
```

**Run specific test file:**
```bash
npm test -- --testPathPattern="file-name"
npm test -- --testNamePattern="test description"
npm test -- --watch             # Watch mode
npm test -- --verbose          # Verbose output
npm test -- --detectOpenHandles # Debug hanging tests
```

### Code Quality
```bash
npm run lint                   # ESLint
npm run lint:fix               # ESLint + auto-fix
npm run format                 # Prettier format
npm run format:check           # Prettier check
npm run typecheck              # TypeScript compiler check
```

### Database & Migrations
```bash
npm run migrate                # Run database migrations
npm run migrate:saved-queries  # Run saved queries migration
npm run migrate:saved-queries:scope  # Scope migration
npm run migrate:backfill:last-message-at:dry  # Dry run backfill
npm run migrate:backfill:last-message-at     # Execute backfill
```

### Utilities & Scripts
```bash
npm run generate:secrets       # Generate secret keys
npm run validate:secrets       # Validate required secrets
npm run fetch-admin-data       # Import admin data
npm run build-wilayah          # Transform wilayah data
npm run seed:saved-queries     # Seed saved queries
npm run monitor                # Start error monitoring
```

---

## Architecture

### Directory Structure

```
src/
├── config/              # Centralized configuration
│   ├── auth.ts          # JWT & session config
│   ├── database.ts      # Sequelize config (PostgreSQL, MySQL, Redis)
│   ├── logger.ts        # Winston logging setup
│   ├── cacheConfig.ts   # Redis & cache config
│   ├── security.ts      # Helmet, CORS, CSP
│   └── sessionConfig.ts # Session management

├── modules/             # Feature modules (modular architecture)
│   ├── auth/            # Authentication & sessions
│   ├── analytics/       # Analytics & reporting
│   ├── dashboard/       # Dashboard data services
│   ├── inquiry-data/    # Secure SQL query execution
│   ├── messaging/       # Real-time chat (Socket.IO)
│   ├── saved-queries/   # Query management & RBAC
│   ├── users/           # User management
│   ├── carisatker/      # Work unit queries
│   ├── notifications/   # Notification system
│   ├── whatsapp/        # WhatsApp integration
│   ├── transfer-daerah/ # Regional transfer data
│   └── satker/          # Satker management

├── models/              # Sequelize data models
│   ├── User.ts          # User model
│   ├── Conversation.ts  # Messaging models
│   ├── Message.ts       # Message model
│   ├── SavedQuery.ts    # Query model with encryption
│   └── ...

├── routes/              # Express route definitions
│   ├── authRoutes.ts    # Authentication routes
│   ├── dashboardRoutes.ts
│   └── ...
├── middleware/          # Custom middleware
│   ├── auth.ts          # JWT authentication
│   ├── authorize.ts     # RBAC authorization
│   ├── rateLimitMiddleware.ts
│   ├── inputSanitizationMiddleware.ts
│   └── ...
├── services/            # Shared services
│   ├── SecureQueryService.ts
│   ├── sessionStore.ts  # Database-backed sessions
│   ├── rateLimitService.ts
│   └── ...
├── utils/               # Utility functions
│   ├── responseHelpers.ts    # Standardized API responses
│   ├── controllerHelpers.ts  # Controller patterns
│   ├── databaseHelpers.ts    # Query helpers
│   ├── cacheHelpers.ts       # Cache utilities
│   ├── validationHelpers.ts  # Validation patterns
│   └── ...

migrations/              # Database migration files (SQL)
tests/                   # Test suites (unit, integration, e2e)
scripts/                 # Maintenance & migration scripts
```

### Architecture Pattern

**Layered Modular Architecture:**
```
HTTP Request → Routes → Controller → Service → Model/Repository → Database
                    ↓
               Middleware (auth, validation, rate-limit)
                    ↓
               Response Helpers → Standardized JSON Response
```

**Key Architectural Features:**
1. **Modular Design**: Each feature in `/modules` has its own controllers, services, routes
2. **Separation of Concerns**: Controllers thin, business logic in services
3. **Utility-Driven**: Shared utilities in `/src/utils` (response helpers, cache helpers, etc.)
4. **Migration-Based**: Database schema managed via SQL migrations
5. **Multi-Database**: PostgreSQL (main), MySQL (tkd25), Redis (cache/sessions)

---

## Database Configuration

**Three Database Connections:**
- **PostgreSQL (v3_next)**: Main application data
- **PostgreSQL (monev)**: Analytics/monitoring data
- **MySQL (tkd25)**: Transfer daerah (regional transfer) data
- **Redis**: Session storage, rate limiting, caching

**Models Location**: `/src/models` (Sequelize v6)

**Migrations**: `/migrations` directory - SQL-based migrations

---

## API Structure

**Base Path**: `/api/v1`

**Major Endpoints:**
- `POST /api/v1/auth/*` - Authentication (login, refresh, session)
- `POST /api/v1/users/*` - User management
- `GET /api/v1/dashboard/*` - Dashboard data
- `POST /api/v1/inquiry-data/query` - Secure SQL queries (encrypted, RBAC)
- `GET /api/v1/saved-queries/*` - Query management
- `GET/POST /api/v1/messaging/*` - Real-time messaging (Socket.IO)
- `GET /api/v1/analytics/*` - Analytics data
- `GET /api/v1/carisatker/*` - Satker management
- `GET /api/v1/notifications/*` - Notifications
- `GET /api/v1/transfer-daerah/*` - Regional transfer data
- `GET /api/v1/monitoring/*` - System monitoring & health
- `GET /api/v1/cache/*` - Cache management & debugging

**Real-time Features** (Socket.IO):
- Messaging system with typing indicators
- Delivery receipts & read status
- Online presence tracking

---

## Security Features

**Authentication & Authorization:**
- JWT tokens with refresh mechanism
- Single-session enforcement (prevents concurrent logins)
- Database-backed session management
- Role-based access control (RBAC) per query

**Security Middleware:**
- CSRF protection (unified `csrf-csrf` implementation)
- Rate limiting (Redis-backed, tiered per endpoint)
- IP blocking & spam detection
- Security headers (Helmet + custom CSP)
- Input sanitization (DOMPurify + express-validator)
- CORS configuration
- Device fingerprinting

**Query Security** (Inquiry Data module):
- Only SELECT queries allowed
- Blocked keywords: DROP, DELETE, INSERT, UPDATE, ALTER, CREATE, TRUNCATE
- No system catalog access (pg_catalog, information_schema)
- Query encryption in transit (base64 encoded)
- RBAC enforcement at SQL level

---

## Key Modules

### 1. **Inquiry Data Module** (`/src/modules/inquiry-data/`)
**Secure SQL query execution with PostgreSQL optimization.**

**Services:**
- `InquiryExecutionService` - Main orchestrator
- `QueryEncryptionService` - Encrypt/decrypt queries
- `QueryValidationService` - Security validation
- `SqlOptimizationService` - MySQL → PostgreSQL conversion
- `RbacQueryService` - Role-based access control
- `ExportService` - CSV/Excel export

**Strategies:**
- `MySqlToPostgresStrategy` - Convert MySQL syntax to PostgreSQL
- `GroupByFixerStrategy` - Fix PostgreSQL GROUP BY compliance

**API:** `POST /api/v1/inquiry-data/query` (JSON/CSV/Excel export)

### 2. **Saved Queries Module** (`/src/modules/saved-queries/`)
**Encrypted query storage with RBAC.**

**Features:**
- Encrypted query storage
- User-scoped access
- Bulk operations
- Pagination & search
- Role-based restrictions

**See:** `/src/modules/saved-queries/README.md`

### 3. **Messaging Module** (`/src/modules/messaging/`)
**Real-time Socket.IO chat system.**

**Features:**
- Conversations & participants
- Message delivery & read receipts
- Typing indicators
- Online status
- Notification integration

### 4. **Dashboard Services** (`/src/modules/dashboard/services/`)
**Financial analytics & reporting.**

**Services:**
- `quickStats.service.ts` - Quick dashboard metrics
- `jenisBelanja.service.ts` - Expense type analytics
- `kl.service.ts` - Ministry-level data
- `programData.service.ts` - Program analytics

---

## Testing Strategy

**177+ tests** with comprehensive coverage:

**Test Structure:**
- **Unit Tests**: Models, Services, Controllers, Middleware
- **Integration Tests**: Full workflow testing
- **E2E Tests**: Complete user journeys
- **Security Tests**: Authentication & authorization
- **Domain Tests**: Feature-specific test suites

**Coverage Thresholds:**
- Global: 80% (branches, functions, lines, statements)
- SavedQueryService: 90%
- SavedQueryController: 85%
- SavedQuery Middleware: 85%

**See:** `/tests/README.md` - Comprehensive testing documentation

**Test Database:**
- Uses existing test database
- Test isolation (cleanup after each test)
- Test users pre-configured in DB

---

## Utility Patterns

### Response Helpers (`/src/utils/responseHelpers.ts`)
Standardized API response format:
```typescript
sendSuccess(res, data, message?, status?, meta?)
sendError(res, message, status?, code?)
sendCreated(res, data, message?)
sendNoContent(res)
```

### Controller Helpers (`/src/utils/controllerHelpers.ts`)
Error handling wrapper:
```typescript
withErrorHandling(async (req, res) => {
  // Controller logic
}, "controllerName")
```

### Cache Helpers (`/src/utils/cacheHelpers.ts`)
Cache patterns:
```typescript
withCache(cache, key, fn, ttl)
generateCacheKey(prefix, params)
invalidateCache(cache, patterns)
```

### Database Helpers (`/src/utils/databaseHelpers.ts`)
Query helpers:
```typescript
executeQueryWithLogging(sequelize, sql, replacements, context)
buildWhereClause(conditions, defaultCondition?)
validateQueryParams(params, rules)
```

**See:** `/src/utils/README.md` - Detailed utility documentation

---

## Development Patterns

### Creating a New Module

1. Create directory: `/src/modules/{module-name}/`
2. Add files:
   - `index.ts` - Module exports
   - `routes.ts` - Express routes
   - `controllers/` - Request handlers
   - `services/` - Business logic
   - `types/` - TypeScript interfaces
3. Register routes in `/src/setup/registerApiRoutes.ts`
4. Add tests in `/tests/`

### Adding a New Utility

Utilities live in `/src/utils/`. Follow existing patterns:
- Use named exports
- Include TypeScript types
- Add JSDoc comments
- Include tests in `__tests__/utils/`

### Query Development

**For inquiry-data module:**
- Write queries in MySQL first
- Service auto-converts to PostgreSQL
- Add LIMIT clause (auto-added if missing)
- Consider RBAC restrictions
- Test with `previewConvertedQuery` endpoint

---

## Environment Configuration

**Files:**
- `.env.example` - Template
- `.env.local` - Local development (git-ignored)
- `.env.production` - Production (git-ignored)

**Required Environment:**
- Database credentials (PostgreSQL, MySQL, Redis)
- JWT secrets (auto-generated with `npm run generate:secrets`)
- Session secrets
- WhatsApp credentials (if using integration)

**Validate secrets before production:**
```bash
npm run validate:secrets
```

---

## Common Development Tasks

### Running Full Test Suite
```bash
npm test                    # All tests
npm run test:coverage       # With coverage report
```

### Adding a New Test
1. Unit tests: `/tests/{module}.test.js`
2. Integration: `/tests/{module}Integration.test.js`
3. E2E: `/tests/{module}E2E.test.js`
4. Follow patterns in existing tests

### Working with Migrations
```bash
# Check migration status
npm run migrate

# Run specific migration
node scripts/run-migration.js

# Backfill data
npm run migrate:backfill:last-message-at:dry  # Preview
npm run migrate:backfill:last-message-at      # Execute
```

### Debugging Cache Issues
```bash
# Clear all cache
GET /api/v1/cache/clear

# View cache status
GET /api/v1/cache/status
```

---

## Performance Considerations

**Query Timeouts:**
- Inquiry data queries: 240 seconds max
- JSON pagination: 100 rows per page
- CSV export: 50,000 rows max
- Grand totals calculated across all rows

**Caching:**
- Redis-backed rate limiting
- In-memory cache for frequently accessed data
- Cache invalidation patterns in `/src/utils/cacheHelpers.ts`

---

## Logging

**Winston Logger** configured in `/src/config/logger.ts`:
- Console output (development)
- Daily rotate file (production)
- Structured logging with metadata
- Request logging via Morgan

**Log Levels:** error, warn, info, http, verbose, debug, silly

---

## Docker Support

**Files:**
- `Dockerfile` - Production image
- `Dockerfile.dev` - Development image

**Build & Run:**
```bash
docker build -t sintesa-backend .
docker run -p 3000:3000 sintesa-backend
```

---

## Migration History

**Recent Migrations:**
- 20241210000001 - Message ordering fields
- 20241210000002 - Messaging performance optimization
- 20251002000001 - Password history (security)

**Migration Scripts:**
- `/migrations/` - SQL-based schema management
- `/scripts/` - Data migration & backfill scripts

---

## WhatsApp Integration

**Feature:** Send notifications via WhatsApp Web
**Library:** `whatsapp-web.js`
**Controller:** `/src/routes/whatsappRoutes.ts`
**Service:** `/src/services/whatsappService.ts`

**Setup:**
1. Generate QR code
2. Scan with WhatsApp
3. Send messages via API

---

## Additional Resources

**Documentation:**
- `/src/utils/README.md` - Utility functions guide
- `/tests/README.md` - Testing documentation
- `/src/modules/inquiry-data/README.md` - Inquiry data module guide

**Monitoring:**
- Health checks: `/health`, `/api/v1/monitoring/*`
- Error monitoring: PowerShell scripts in `/scripts/`
- Cache debugging: `/api/v1/cache/*`

---

## Best Practices

1. **Use utility functions** from `/src/utils` instead of duplicating code
2. **Always validate inputs** using `express-validator` patterns
3. **Handle errors** with `withErrorHandling` wrapper
4. **Write tests** for new features (unit, integration, e2e)
5. **Maintain coverage** above thresholds
6. **Use standardized responses** (`sendSuccess`, `sendError`)
7. **Cache expensive operations** with cache helpers
8. **Follow RBAC** for inquiry-data queries
9. **Log appropriately** with context metadata
10. **Validate secrets** before production deployment

---

## Troubleshooting

**Database Connection Issues:**
- Check credentials in environment file
- Ensure databases are running
- Verify network connectivity

**Test Failures:**
- Check database is running
- Verify test isolation (cleanup issues)
- Review timing issues with async operations
- Use `--detectOpenHandles` for debugging

**Cache Issues:**
- Check Redis connection
- Clear cache via `/api/v1/cache/clear`
- Review cache TTL settings

**Migration Failures:**
- Check migration status
- Verify database schema compatibility
- Review error logs in migrations/

**Performance Issues:**
- Check query execution time
- Review cache hit rates
- Monitor database connection pool
- Analyze slow query logs

---

*This guide provides essential information for developing in the SintesaNEx backend. Refer to module-specific READMEs for detailed documentation on individual features.*