# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Sintesa Backend** - TypeScript-based Node.js backend for a Finance Dashboard application with real-time messaging. Built for the Indonesian Ministry of Finance (Kemenkeu). The system uses Express 5.x, PostgreSQL, Redis, and Socket.IO with a strong focus on security and enterprise-grade patterns.

## Common Commands

### Development
```bash
npm run dev              # Start development server (tsx watch mode)
npm run dev:local        # Use .env.local for local development
npm run dev:server       # Development server only
npm run build            # Compile TypeScript to dist/
npm run start            # Run production build (node dist/server.js)
```

### Testing
```bash
npm test                 # Run all Jest tests
npm run test:auth        # Run authentication tests only
npm run test:unit        # Run unit tests
npm run test:integration # Run integration tests
npm run test:e2e         # Run end-to-end tests
npm run test:coverage    # Generate coverage report
```

### Database
```bash
npm run migrate          # Run all database migrations
npm run migrate:saved-queries  # Run specific migration
npm run seed:saved-queries     # Seed test data
```

### Code Quality
```bash
npm run lint             # Run ESLint
npm run lint:fix         # Fix ESLint issues
npm run format           # Format with Prettier
npm run format:check     # Check Prettier formatting
npm run typecheck        # TypeScript type checking only
```

### Environment & Security
```bash
npm run generate:secrets # Generate secrets for .env
npm run validate:secrets # Validate environment variables
```

## Architecture Overview

### Core Structure

**Entry Points:**
- `src/server.ts` - Main bootstrap (loads env, creates app, initializes Socket.IO, connects to databases)
- `src/app.ts` - Express app factory (`createApp()`) with configurable middleware hooks

**Key Directories:**
- `src/modules/` - Feature modules (auth, messaging, analytics, dashboard) with MVC pattern
- `src/config/` - Centralized configuration (15+ config files)
- `src/middleware/` - Express middleware stack (auth, CSRF, rate limiting, etc.)
- `src/services/` - Business logic (20+ services)
- `src/socket/` - Socket.IO handlers and authentication
- `src/models/` - Sequelize database models
- `src/migrations/` - Database schema migrations

### Authentication & Session Model

**Single HTTP-Only Cookie Architecture:**
- **No JWT tokens** - Sessions stored in database with Redis cache
- HTTP-only, Secure cookie named `sid` (session ID)
- XSS-safe by design (no tokens accessible to JavaScript)
- **Single-session enforcement** - users can only have ONE active session
- Login from Device B disconnects Device A

**Session Configuration:**
- 2 hours inactivity timeout
- 8 hours absolute timeout (configurable)
- Remember Me extends by 2 hours (max 24 hours)
- CSRF tokens bound to session ID

**Roles:** `super_admin`, `co_admin`, `kantor_pusat`, `kanwil_djpb`, `kppn`, `lainnya`

### Database Architecture

**Primary Database:** PostgreSQL (Sequelize ORM v6.37.7)
- Connection pooling: min 2, max 10
- SSL enabled in production
- Health checks via `mainDbHealthCheck`

**Hybrid Cache Strategy:**
- **PostgreSQL** - Source of truth, all data persisted
- **Redis** - Session storage, rate limiting, CSRF tokens, caching
- Cache automatically invalidated on writes
- **Cache disabled in tests** to prevent stale reads

**Key Models:**
- `User.ts` - User accounts with roles
- `Session.ts` - Database-backed sessions
- `Message.ts`, `Conversation.ts` - Messaging system
- `Notification.ts` - Notification system
- `PasswordHistory.ts` - Password change history (recent migration)

### Real-Time Features (Socket.IO)

**Setup:** `src/socket/index.ts`
- Version: Socket.IO v4.8.1
- Path: `/socket.io`
- WebSocket + polling transports
- Middleware-based authentication

**Key Features:**
- Socket authentication validates session cookie on handshake
- Single socket enforcement per user
- Real-time messaging, typing indicators, presence tracking
- Room-based messaging for targeted communication

### Middleware Stack (Applied in Order)

1. **Helmet** - Security headers
2. **CORS** - Origin validation
3. **Compression** - Response compression
4. **Cookie Parser** & **Body Parsers** - Parse cookies and request bodies
5. **Input Sanitization** - XSS protection
6. **Request ID** - Unique ID per request
7. **IP Blocker** - Block malicious IPs
8. **CSRF Protection** - Unified CSRF middleware
9. **Rate Limiting** - Redis-backed (450 req/15min general, 15 req/60sec auth)
10. **Authentication** - Session validation
11. **Metrics & Logging** - Request tracking

### API Structure

**Base Prefix:** `/api/v1` (configurable via `API_PREFIX`)

**Key Routes:**
- `/api/v1/auth/*` - Authentication (login, logout, session, csrf, captcha)
- `/api/v1/users` - User management
- `/api/v1/messaging` - Chat system
- `/api/v1/notifications` - Notifications
- `/api/v1/analytics` - Finance analytics
- `/api/v1/dashboard` - Dashboard data
- `/api/v1/saved-queries` - Query management
- `/api/v1/carisatker` - Institution data
- `/api/v1/monitoring` - System metrics

**Route Registration:** Centralized in `src/setup/registerApiRoutes.ts` with CSRF protection, rate limiting, and caching.

### Environment Configuration

**Configuration File:** `src/config/index.ts`
- Centralized config with environment variable fallbacks
- Validates required vars at startup
- Pattern: `process.env.VAR || config.default`

**Environment Files:**
- `.env.local` - Local development
- `.env.production` - Production
- `.env` - Default fallback

**Key Environment Variables:**
- `NODE_ENV`, `PORT`, `API_PREFIX`
- `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`, `DB_PORT`
- `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`
- `SESSION_SECRET`, `CSRF_SECRET`
- `CORS_ORIGIN`

**Generate secrets:** `npm run generate:secrets`

### Security Model

**Multiple Security Layers:**
- **Session Security:** HTTP-only, Secure, SameSite=strict cookies
- **CSRF Protection:** Tokens bound to session ID
- **Rate Limiting:** Redis-backed sliding window
- **Input Sanitization:** XSS prevention
- **IP Blocking:** Malicious IP prevention
- **Password Hashing:** bcrypt with 12 rounds (configurable)
- **CSP:** Content Security Policy via Helmet

**Rate Limiting Configuration:**
- Auth endpoints: 15 requests/60sec (login), 15/300sec (register)
- General API: 450 requests/15min
- Socket.IO: Connection throttling

### Build System

**Development:**
- `tsx` - TypeScript execution for hot-reload development
- TypeScript compiler for type checking

**Production:**
- `tsc` - TypeScript compilation
- Optional webpack bundling
- Output: `dist/` directory

**Testing:**
- Jest with SWC transformer for fast test execution

### Key Architectural Patterns

**1. Factory Pattern for App Creation**
`createApp()` in `app.ts` accepts hooks: `prepend`, `beforeSecurity`, `append` for custom middleware injection

**2. Setup Modules Pattern**
Bootstrap split into:
- `applyCoreMiddleware.ts`
- `registerApiRoutes.ts`
- `registerHealthEndpoints.ts`
- `initializeMonitoring.ts`

**3. Module-Based MVC**
Each feature in `src/modules/{name}/` with:
- `controllers/` - Request handlers
- `routes/` - Route definitions
- `services/` - Business logic

**4. Environment-Aware Operations**
- Caching disabled in tests
- SSL configuration per environment
- Database connection pooling per environment
- Different rate limits per environment

**5. Comprehensive Error Handling**
- `src/middleware/errorHandler.ts` handles:
  - CSRF errors
  - Rate limit errors
  - JWT errors
  - File upload errors
  - Global 500 errors
  - 404 not found

**6. Graceful Shutdown**
- SIGTERM/SIGINT handlers in `server.ts`
- Closes HTTP, Socket.IO, database connections cleanly

**7. Port Availability Detection**
- Checks if configured port is available
- Auto-finds alternative port if needed
- Binds to `0.0.0.0` for production

### Development Tips

**Adding a New Feature:**
1. Create module in `src/modules/{feature}/` with MVC structure
2. Define routes in `src/modules/{feature}/routes/`
3. Add controllers in `src/modules/{feature}/controllers/`
4. Add business logic in `src/modules/{feature}/services/`
5. Register routes in `src/setup/registerApiRoutes.ts`
6. Add model in `src/models/` if database needed
7. Create migration in `src/migrations/`

**Authentication Flow:**
- User logs in → credentials validated → existing session destroyed → new session created → HTTP-only cookie set → CSRF token generated
- All subsequent requests validated via session cookie
- WebSocket connections authenticated via same session cookie

**Database Changes:**
- Create migration file in `src/migrations/`
- Follow naming: `{timestamp}-{description}.js`
- Use `npm run migrate` to apply
- Models auto-sync in development (not in production)

**Cache Invalidation:**
- Redis cache invalidated automatically on writes
- For manual cache operations: use `src/services/cache.ts`
- Check environment (cache disabled in tests)

**Logging & Monitoring:**
- Winston logger in `src/config/logger.ts`
- Morgan HTTP logger for requests
- SystemMonitor service for metrics
- Health checks: `/api/v1/health/*` endpoints

## Important Notes

- **ES2022 with Native ES Modules** - Uses `.mjs` extension, not CommonJS
- **TypeScript Strict Mode** - All code uses strict TypeScript
- **Production-Ready** - Includes graceful shutdown, monitoring, security layers
- **Indonesian Finance Context** - Many features tailored for Kemenkeu finance dashboard
- **Session-Centric** - No JWT flow; everything based on database-backed sessions
- **Single-Session Enforcement** - Users cannot have multiple concurrent sessions
- **Test Environment Isolation** - Separate test database, disabled caching
- **Real-Time First** - Socket.IO integral to architecture, not an add-on
