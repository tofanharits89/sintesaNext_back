# SintesaNEx Backend

<div align="center">

Backend server for the Indonesian government finance dashboard system built for the Ministry of Finance (Kementerian Keuangan Republik Indonesia). This Node.js/Express application provides secure RESTful APIs, real-time Socket.IO connections, and comprehensive session-based authentication for financial data monitoring and reporting.

[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/Express-5.2.1-white)](https://expressjs.com/)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

</div>

---

## Table of Contents

- [Technology Stack](#-technology-stack)
- [Architecture Overview](#-architecture-overview)
- [Project Structure](#-project-structure)
- [Quick Start](#-quick-start)
- [Environment Configuration](#-environment-configuration)
- [Available Scripts](#-available-scripts)
- [Core Features](#-core-features)
- [Security Implementation](#-security-implementation)
- [Database Configuration](#-database-configuration)
- [API Documentation](#-api-documentation)
- [Testing Strategy](#-testing-strategy)
- [Deployment](#-deployment)
- [Contributing](#-contributing)

---

## Technology Stack

### Core Runtime & Framework

| Package | Version | Description |
|---------|---------|-------------|
| ![Node.js](https://img.shields.io/badge/Node.js-18+-green) | `18+` | JavaScript runtime |
| ![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue) | `^5.9.3` | Typed JavaScript |
| ![Express](https://img.shields.io/badge/Express-5.2-white) | `^5.2.1` | Web framework |
| ![ESM](https://img.shields.io/badge/Modules-ES2022-yellow) | `ES2022` | ES Modules |

### Database & ORM

| Package | Version | Description |
|---------|---------|-------------|
| ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14+-336791) | `^8.16.3` | Primary database |
| ![Sequelize](https://img.shields.io/badge/Sequelize-6.37-blue) | `^6.37.7` | ORM |
| ![pg-hstore](https://img.shields.io/badge/pg--hstore-2.3-informational) | `^2.3.4` | HStore for PostgreSQL |
| ![MySQL2](https://img.shields.io/badge/MySQL2-3.16-orange) | `^3.16.0` | MySQL driver (legacy) |

### Caching & Sessions

| Package | Version | Description |
|---------|---------|-------------|
| ![Redis](https://img.shields.io/badge/Redis-6+-dc382d) | `^5.8.2` | Caching & sessions |
| ![node-cache](https://img.shields.io/badge/node--cache-5.1-green) | `^5.1.2` | In-memory cache |
| ![redlock](https://img.shields.io/badge/redlock-5.0-orange) | `^5.0.0-beta.2` | Distributed locking |

### Authentication & Security

| Package | Version | Description |
|---------|---------|-------------|
| ![bcryptjs](https://img.shields.io/badge/bcryptjs-3.0-green) | `^3.0.3` | Password hashing |
| ![csrf-csrf](https://img.shields.io/badge/csrf--csrf-4.0-red) | `^4.0.3` | CSRF protection |
| ![speakeasy](https://img.shields.io/badge/speakeasy-2.0-purple) | `^2.0.0` | TOTP 2FA |
| ![helmet](https://img.shields.io/badge/helmet-8.1-informational) | `^8.1.0` | Security headers |
| ![express-validator](https://img.shields.io/badge/express--validator-7.3-blue) | `^7.3.1` | Input validation |
| ![express-rate-limit](https://img.shields.io/badge/express--rate--limit-8.2-orange) | `^8.2.1` | Rate limiting |
| ![isomorphic-dompurify](https://img.shields.io/badge/DOMPurify-2.34-informational) | `^2.34.0` | XSS sanitization |

### Real-time & Messaging

| Package | Version | Description |
|---------|---------|-------------|
| ![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-black) | `^4.8.1` | Real-time communication |
| ![whatsapp-web.js](https://img.shields.io/badge/whatsapp--web-1.34-green) | `^1.34.2` | WhatsApp integration |

### HTTP & API

| Package | Version | Description |
|---------|---------|-------------|
| ![axios](https://img.shields.io/badge/axios-1.13-blue) | `^1.13.2` | HTTP client |
| ![node-fetch](https://img.shields.io/badge/node--fetch-3.3-blue) | `^3.3.2` | Fetch polyfill |
| ![cors](https://img.shields.io/badge/cors-2.8-green) | `2.8.5` | CORS middleware |
| ![cookie-parser](https://img.shields.io/badge/cookie--parser-1.4-yellow) | `^1.4.7` | Cookie parsing |

### Middleware & Utilities

| Package | Version | Description |
|---------|---------|-------------|
| ![compression](https://img.shields.io/badge/compression-1.8-blue) | `^1.8.1` | Response compression |
| ![morgan](https://img.shields.io/badge/morgan-1.10-green) | `^1.10.1` | HTTP logging |
| ![multer](https://img.shields.io/badge/multer-2.0-blue) | `^2.0.2` | File uploads |
| ![etag](https://img.shields.io/badge/etag-1.8-informational) | `^1.8.1` | ETag handling |
| ![express-cache-controller](https://img.shields.io/badge/cache--controller-1.1-blue) | `^1.1.0` | Cache headers |

### Data Processing & Export

| Package | Version | Description |
|---------|---------|-------------|
| ![ExcelJS](https://img.shields.io/badge/ExcelJS-4.4-green) | `^4.4.0` | Excel generation |
| ![XLSX](https://img.shields.io/badge/XLSX-0.18-green) | `^0.18.5` | Excel parsing |
| ![puppeteer](https://img.shields.io/badge/puppeteer-24.34-green) | `^24.34.0` | Headless browser |
| ![qrcode-terminal](https://img.shields.io/badge/qrcode--terminal-0.12-blue) | `^0.12.0` | QR codes |

### Monitoring & System

| Package | Version | Description |
|---------|---------|-------------|
| ![Winston](https://img.shields.io/badge/Winston-3.19-blue) | `^3.19.0` | Logging |
| ![winston-daily-rotate-file](https://img.shields.io/badge/rotate-5.0-blue) | `^5.0.0` | Log rotation |
| ![systeminformation](https://img.shields.io/badge/systeminfo-5.27-orange) | `^5.27.14` | System monitoring |
| ![pidusage](https://img.shields.io/badge/pidusage-4.0-green) | `^4.0.1` | Process monitoring |
| ![node-cron](https://img.shields.io/badge/node--cron-4.2-blue) | `^4.2.1` | Scheduled jobs |

### Utilities

| Package | Version | Description |
|---------|---------|-------------|
| ![UUID](https://img.shields.io/badge/UUID-13.0-green) | `^13.0.0` | UUID generation |
| ![validator](https://img.shields.io/badge/validator-13.15-blue) | `^13.15.26` | String validation |
| ![dotenv](https://img.shields.io/badge/dotenv-17.2-yellow) | `^17.2.3` | Env variables |

### Development Tools

| Package | Version | Description |
|---------|---------|-------------|
| ![Jest](https://img.shields.io/badge/Jest-30.2-red) | `^30.2.0` | Testing framework |
| ![Supertest](https://img.shields.io/badge/Supertest-7.1-blue) | `^7.1.4` | HTTP testing |
| ![SWC](https://img.shields.io/badge/SWC-1.15-orange) | `^1.15.7` | Fast transpiler |
| ![ESLint](https://img.shields.io/badge/ESLint-9.39-purple) | `^9.39.2` | Linting |
| ![Prettier](https://img.shields.io/badge/Prettier-3.7-pink) | `^3.7.4` | Code formatting |
| ![Webpack](https://img.shields.io/badge/Webpack-5.104-blue) | `^5.104.1` | Bundler |
| ![tsx](https://img.shields.io/badge/tsx-4.21-blue) | `^4.21.0` | TypeScript exec |

---

## Architecture Overview

### System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              Frontend Layer                                   │
│                           (Next.js Application)                                │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │ HTTPS / WebSocket
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                            API Gateway / Nginx                                │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                           SintesaNEx Backend                                 │
│                        (Express.js + TypeScript)                             │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │   Routes     │  │ Middleware   │  │ Controllers  │  │   Services    │    │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘    │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │   Socket.IO  │  │   Security   │  │   Rate Limit │  │    Cache     │    │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘    │
└─────────────────────────┬───────────────────────┬────────────────────────────┘
                          │                       │
            ┌─────────────┴─────────────┐ ┌──────┴──────┐
            ▼                           ▼ ▼             ▼
┌──────────────────┐      ┌──────────────────┐  ┌──────────────────┐
│  PostgreSQL:     │      │  PostgreSQL:     │  │                  │
│  v3_next (Main)  │      │  monev (Analytics)│  │     Redis        │
│  - Users         │      │  - Financial Data │  │  - Sessions      │
│  - Sessions      │      │  - Monitoring     │  │  - Cache         │
│  - Messages      │      │  - Historical     │  │  - Rate Limits   │
└──────────────────┘      └──────────────────┘  └──────────────────┘
```

### Application Bootstrap Pattern

The app uses a factory pattern with `createApp()` in `src/app.ts`:

```typescript
// Accepts three middleware injection hooks
interface AppOptions {
  prepend?: RequestHandler[];      // Pre-security middleware
  beforeSecurity?: RequestHandler[]; // Before security middleware
  append?: RequestHandler[];        // Post-route middleware
}

// Factory function returns configured Express app
const app = createApp(options);
```

**Entry Point**: `src/server.ts` → loads env vars → creates app → initializes Socket.IO → starts server

---

## Project Structure

```
backendNEx/
├── src/                          # Main source directory
│   ├── __tests__/               # Unit tests
│   ├── config/                   # Configuration files (14 files)
│   │   ├── index.ts              # Central configuration export
│   │   ├── env.ts                # Environment variable loader
│   │   ├── auth.ts               # Authentication configuration
│   │   ├── database.ts           # Database connection config
│   │   ├── databaseConnections.ts # Multi-database management
│   │   ├── cache.ts              # Cache configuration
│   │   ├── cacheConfig.ts        # TTL configuration
│   │   ├── cors.ts               # CORS options
│   │   ├── logger.ts             # Winston logging
│   │   ├── sessionConfig.ts      # Session timeout config
│   │   ├── security.ts           # Helmet.js + CSP
│   │   ├── secrets.ts            # Secret validation
│   │   ├── monitoring.ts         # Monitoring config
│   │   ├── cookies.ts            # Cookie management
│   │   ├── sequelize.ts         # Main Sequelize (v3_next, nadine)
│   │   └── sequelizeMonev.ts     # Monev database connection
│   │
│   ├── middleware/                # Express middleware (11 files)
│   │   ├── auth.ts               # Session auth, RBAC
│   │   ├── cacheMiddleware.ts     # Redis-backed caching
│   │   ├── errorHandler.ts        # Global error handling
│   │   ├── inputSanitizationMiddleware.ts
│   │   ├── ipBlocker.ts          # IP blocking
│   │   ├── rateLimitMiddleware.ts # Redis-backed rate limiting
│   │   ├── redisRequestCache.ts  # Request-level caching
│   │   ├── securityHeaders.ts     # Security headers, CSP
│   │   ├── simpleCsrf.ts          # CSRF protection
│   │   └── validationErrorHandler.ts
│   │
│   ├── models/                   # Sequelize data models (13 files)
│   │   ├── User.ts               # User accounts with RBAC roles
│   │   ├── Session.ts            # Database-backed sessions
│   │   ├── SavedQuery.ts         # SQL query management
│   │   ├── Message.ts            # Messaging system
│   │   ├── Conversation.ts       # Conversation management
│   │   ├── Notification.ts       # System notifications
│   │   ├── PasswordHistory.ts    # Password change tracking
│   │   ├── UserLoginHistory.ts   # Login tracking
│   │   ├── MenuUsage.ts          # Menu usage analytics
│   │   ├── Carisatker.ts         # Satker search
│   │   ├── TokenNadine.ts        # Nadine tokens
│   │   ├── SettingNadine.ts      # Nadine settings
│   │   └── index.ts              # Model associations
│   │
│   ├── modules/                  # Business modules (10 modules)
│   │   ├── auth/                 # Authentication, sessions, users
│   │   │   ├── controllers/      # csrf, login, session, user
│   │   │   ├── middleware/       # internalAuth, saved-query-auth
│   │   │   └── routes/           # auth routes
│   │   ├── dashboard/            # Financial dashboard data
│   │   │   ├── controllers/      # dashboard
│   │   │   ├── services/          # jenisBelanja, kl, programData, quickStats
│   │   │   └── helpers/          # kanwilWhere
│   │   ├── messaging/            # Real-time messaging
│   │   │   ├── controllers/      # message, messaging, notification, participant
│   │   │   ├── services/          # messageService, UnreadCountService
│   │   │   └── routes/           # messaging routes
│   │   ├── inquiry-data/         # SQL execution & management
│   │   │   ├── controllers/      # inquiry-data
│   │   │   ├── services/          # execution, encryption, validation,
│   │   │   │                     # rbac-query, sql-optimization, export
│   │   │   ├── strategies/        # group-by-fixer, mysql-to-postgres
│   │   │   ├── utils/            # sql-analyzer
│   │   │   ├── __tests__/        # 4 test files
│   │   │   └── routes/           # inquiry-data routes
│   │   ├── saved-queries/        # Query management
│   │   ├── analytics/            # Data analytics endpoints
│   │   ├── epa/                  # EPA reporting
│   │   ├── rag/                  # RAG AI functionality
│   │   ├── satker/               # Satker workstation data
│   │   ├── track-nadine/         # Nadine tracking
│   │   ├── transfer-daerah/      # Regional transfer data
│   │   └── users/                # User management
│   │
│   ├── routes/                   # Express route definitions (23 files)
│   │   ├── authRoutes.ts         # /api/v1/auth
│   │   ├── userRoutes.ts         # /api/v1/users
│   │   ├── messagingRoutes.ts    # /api/v1/messaging
│   │   ├── notificationRoutes.ts # /api/v1/notifications
│   │   ├── dashboardRoutes.ts    # /api/v1/dashboard
│   │   ├── analytics.ts          # /api/v1/analytics
│   │   ├── supplierAnalyticsRoutes.ts # /api/v1/supplier-analytics
│   │   ├── inquiryDataRoutes.ts  # /api/v1/inquiry-data
│   │   ├── savedQueryRoutes.ts   # /api/v1/saved-queries
│   │   ├── carisatkerRoutes.ts   # /api/v1/carisatker
│   │   ├── transferDaerahRoutes.ts # /api/v1/transfer-daerah
│   │   ├── trackNadineRoutes.ts  # /api/v1/track-nadine
│   │   ├── whatsappRoutes.ts     # /api/v1/whatsapp
│   │   ├── ragRoutes.ts          # /api/v1/rag
│   │   ├── epaRoutes.ts          # /api/v1/epa/rekap
│   │   ├── monitoringRoutes.ts   # /api/v1/monitoring
│   │   ├── cacheRoutes.ts        # /api/v1/cache
│   │   ├── cache-debug.routes.ts # /api/v1/debug/cache
│   │   ├── diagnostics.routes.ts # /api/v1/admin/diagnostics
│   │   ├── health.ts             # /api/v1/health
│   │   ├── settingsRoutes.ts     # /api/v1/settings
│   │   └── auth-health.ts        # /api/v1/auth/health
│   │
│   ├── services/                 # Service layer
│   │   ├── infrastructure/       # Infrastructure services
│   │   │   ├── cache/cache.ts    # Redis singleton wrapper
│   │   │   ├── session/sessionStore.ts # Hybrid session store
│   │   │   └── cacheWarmingService.ts
│   │   ├── business/             # Business logic services
│   │   │   ├── external/whatsappService.ts
│   │   │   └── messaging/UnreadCountService.ts
│   │   ├── monitoring/           # System monitoring
│   │   │   ├── MetricsService.ts # Request metrics, trends
│   │   │   ├── HealthService.ts  # System health checks
│   │   │   ├── HistoricalDataService.ts
│   │   │   └── SystemMonitor.ts # CPU, memory, disk
│   │   ├── rate-limiting/        # Advanced rate limiting
│   │   │   ├── RateLimitCore.ts
│   │   │   ├── AdvancedRateLimiter.ts
│   │   │   ├── BlockManager.ts
│   │   │   ├── SpamDetectionService.ts
│   │   │   └── rateLimitService.ts
│   │   ├── security/             # Security services
│   │   │   └── SecureQueryService.ts
│   │   └── core/                 # Core services
│   │       └── initServices.ts   # Token versioning init
│   │
│   ├── socket/                   # Socket.IO real-time features (3 files)
│   │   ├── index.ts              # Socket.IO initialization
│   │   ├── handlers.ts           # Socket event handlers
│   │   └── simpleAcknowledgment.ts
│   │
│   ├── utils/                    # Utility functions (24 files)
│   │   ├── authResponses.ts
│   │   ├── cache-monitor.ts
│   │   ├── cacheHelpers.ts
│   │   ├── cacheSignature.ts
│   │   ├── controllerHelpers.ts
│   │   ├── csrfSecurityEvents.ts
│   │   ├── databaseHelpers.ts
│   │   ├── databaseOptimization.ts
│   │   ├── date-format.ts
│   │   ├── errorHandling.ts
│   │   ├── fieldMapper.ts
│   │   ├── initDatabase.ts
│   │   ├── inputSanitization.ts
│   │   ├── ip-location.ts
│   │   ├── lockManager.ts
│   │   ├── password.ts
│   │   ├── responseHelpers.ts
│   │   ├── responseUtils.ts
│   │   ├── standardErrors.ts
│   │   ├── tokenHash.ts
│   │   ├── transactionUtils.ts
│   │   ├── ttlValidator.ts
│   │   ├── unreadCountManager.ts
│   │   ├── userContext.ts
│   │   └── validationHelpers.ts
│   │
│   ├── validators/               # Input validation schemas (2 files)
│   │   ├── savedQuery.validators.ts
│   │   └── inquiryData.validators.ts
│   │
│   ├── setup/                    # Application setup (4 files)
│   │   ├── applyCoreMiddleware.ts
│   │   ├── registerApiRoutes.ts
│   │   ├── registerHealthEndpoints.ts
│   │   └── initializeMonitoring.ts
│   │
│   ├── shared/                   # Shared utilities, types
│   │   ├── rbac.ts               # Single source of truth for RBAC
│   │   ├── cache/
│   │   ├── database/
│   │   ├── services/
│   │   ├── types/
│   │   └── utils/
│   │
│   ├── migrations/               # Database migration scripts (56 files)
│   ├── repositories/             # Data access layer
│   │
│   ├── app.ts                    # Express app factory
│   └── server.ts                 # Main entry point
│
├── tests/                        # Integration/e2e tests
│   └── __mocks__/               # Test mocks
│
├── scripts/                      # Utility scripts (16 files)
│   ├── generate-secrets.js       # Generate SESSION_SECRET & CSRF_SECRET
│   ├── validate-secrets.js       # Validate required secrets
│   ├── fetch-indonesia-admin.js  # Fetch Indonesian admin data
│   ├── transform-wilayah.js     # Transform wilayah data
│   ├── copy-js-to-dist.js        # Copy JS files to dist
│   ├── run-saved-queries-migration.js
│   ├── seed-saved-queries.js
│   ├── backfill-last-message-at.js
│   └── ...monitoring scripts...
│
├── logs/                         # Application logs
├── ssl/                          # SSL certificates
├── migrations/                   # SQL migration files (79 files)
├── dist/                         # Compiled JavaScript output
│
├── Config files:
│   ├── package.json              # NPM scripts, dependencies
│   ├── tsconfig.json             # TypeScript config
│   ├── jest.config.js            # Jest test config
│   ├── eslint.config.mjs         # ESLint config
│   ├── prettier.config.mjs       # Prettier config
│   ├── webpack.config.js          # Webpack build config
│   ├── nodemon.json              # Nodemon config
│   ├── .env.example              # Environment template
│   ├── Dockerfile                # Production Docker image
│   ├── Dockerfile.dev            # Development Docker image
│   └── .gitignore                # Git ignore patterns
│
└── .wwebjs_auth/                # WhatsApp WebJS auth
```

---

## Quick Start

### Prerequisites

- **Node.js** 18 or higher
- **PostgreSQL** 14 or higher
- **Redis** 6 or higher
- **npm** or **yarn**

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd backendNEx

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local
# Edit .env.local with your configuration

# Generate secrets
npm run generate:secrets
```

### Development

```bash
# Start development server with hot reload
npm run dev

# Start with local environment file
npm run dev:local

# Run with monitoring (Windows PowerShell)
npm run dev:monitored
```

### Production

```bash
# Build TypeScript to JavaScript
npm run build

# Start production server
npm run start

# Start production with secrets validation
npm run start:prod
```

---

## Environment Configuration

### Required Environment Variables

```bash
# Database Configuration
DB_HOST=localhost
DB_PORT=5432
DB_NAME=v3_next
DB_USER=your_username
DB_PASSWORD=your_password

# Secondary Database (Analytics - Monev)
MONEV_DB_HOST=localhost
MONEV_DB_PORT=5432
MONEV_DB_NAME=monev
MONEV_DB_USER=your_username
MONEV_DB_PASSWORD=your_password

# Redis Configuration
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=your_redis_password

# Session Security
SESSION_SECRET=your_session_secret_here
CSRF_SECRET=your_csrf_secret_here

# Server Configuration
PORT=88
NODE_ENV=development
TRUST_PROXY=1
CORS_ALLOWLIST=http://localhost:3000,http://localhost:3001
CORS_ALLOW_PRIVATE_NETWORK=false

# Additional Config
LOG_LEVEL=info
RATE_LIMIT_WINDOW_MS=60000
```

### Secret Validation

```bash
# Generate new secrets
npm run generate:secrets

# Validate required secrets are set
npm run validate:secrets
```

---

## Available Scripts

### Core Development

| Script | Description |
|--------|-------------|
| `npm run dev` | Start development server with tsx watch |
| `npm run dev:local` | Development with local env file |
| `npm run dev:monitored` | Dev with PowerShell monitoring |
| `npm run build` | TypeScript compilation to dist/ |
| `npm run start` | Start production server |
| `npm run start:prod` | Production with secrets validation |

### Testing

| Script | Description |
|--------|-------------|
| `npm test` | Run Jest test suite |
| `npm run test:auth` | Authentication-specific tests |
| `npm run test:security` | Security tests with npm audit |
| `npm run test:unit` | Unit tests for saved queries |
| `npm run test:integration` | Integration tests |
| `npm run test:e2e` | End-to-end tests |
| `npm run test:coverage` | Coverage report |

### Code Quality

| Script | Description |
|--------|-------------|
| `npm run lint` | ESLint checking |
| `npm run lint:fix` | ESLint with auto-fix |
| `npm run typecheck` | TypeScript type checking |
| `npm run format` | Prettier formatting |
| `npm run format:check` | Check Prettier formatting |

### Database & Migration

| Script | Description |
|--------|-------------|
| `npm run migrate` | Database migrations |
| `npm run migrate:saved-queries` | Saved queries migration |
| `npm run seed:saved-queries` | Seed saved queries |

### Utilities

| Script | Description |
|--------|-------------|
| `npm run generate:secrets` | Generate new secrets |
| `npm run validate:secrets` | Validate required secrets |
| `npm run fetch-admin-data` | Fetch Indonesia administrative data |
| `npm run build-wilayah` | Build wilayah data |

---

## Core Features

### 1. Authentication & Authorization

- **Session-based Authentication**: Secure HTTP-only cookies with database storage
- **Hybrid Session Store**: Database as source of truth, Redis as verification cache
- **Hierarchical RBAC**: 6-level role hierarchy with fine-grained permissions
- **CSRF Protection**: Double-submit cookie pattern with token versioning
- **Rate Limiting**: Redis-backed rate limiting with tiered limits
- **Session Management**: Configurable timeouts, single session enforcement

#### User Roles

| Role | Level | Description |
|------|-------|-------------|
| `super_admin` | 6 | Full system access |
| `co_admin` | 5 | Administrative access |
| `kantor_pusat` | 4 | Central office access |
| `kanwil_djpb` | 3 | Regional office access |
| `kppn` | 2 | Local office access |
| `lainnya` | 1 | Basic user access |

### 2. Financial Data Dashboard

- **Real-time Monitoring**: Live financial data updates via Socket.IO
- **Multi-level Views**: Role-based dashboard configurations
- **Performance Metrics**: System health and performance tracking
- **Data Visualization**: Comprehensive charts and reports

#### Dashboard Services

- `jenisBelanja.service.ts` - Expenditure type data
- `kl.service.ts` - Kementerian/Lembaga data
- `programData.service.ts` - Program data aggregation
- `quickStats.service.ts` - Quick statistics

### 3. Inquiry & Reporting System

- **Advanced SQL Execution**: Secure query execution with MySQL to PostgreSQL conversion
- **Query Management**: Save, organize, and share frequently used queries
- **Export Capabilities**: Multiple format support (Excel, CSV)
- **Data Validation**: Comprehensive input sanitization and validation

#### Inquiry Data Services

| Service | Purpose |
|---------|---------|
| `inquiry-execution.service.ts` | SQL query execution |
| `query-encryption.service.ts` | Query encryption/decryption |
| `query-validation.service.ts` | SQL validation |
| `rbac-query.service.ts` | Role-based query filtering |
| `sql-optimization.service.ts` | MySQL to PG conversion |
| `export.service.ts` | Excel/CSV export |
| `pagination.service.ts` | Result pagination |

### 4. Real-time Messaging

- **Socket.IO Integration**: Real-time messaging and notifications
- **WhatsApp Integration**: Connect with external messaging systems
- **Conversation Management**: Modern messaging interface with threading
- **Delivery Tracking**: Message read receipts and delivery status

#### Socket.IO Events

| Event | Description |
|-------|-------------|
| `user_connected` | User connects to real-time service |
| `new_message` | New message received |
| `message_read` | Message marked as read |
| `notification` | System notification |
| `users:online` | Online users list |
| `typing:start` | User starts typing |
| `typing:stop` | User stops typing |

### 5. Analytics & Monitoring

- **System Monitoring**: CPU, memory, disk usage tracking
- **Database Health**: Connection monitoring and performance metrics
- **Error Tracking**: Comprehensive logging and alerting
- **Historical Data**: Trend analysis and reporting

#### Monitoring Services

| Service | Purpose |
|---------|---------|
| `MetricsService.ts` | Request metrics, trends, endpoint tracking |
| `HealthService.ts` | System health checks |
| `HistoricalDataService.ts` | Historical data storage |
| `SystemMonitor.ts` | CPU, memory, disk monitoring |

### 6. Rate Limiting & Security

- **Advanced Rate Limiting**: Redis-backed with spam detection
- **IP Blocking**: Automatic blocking of suspicious IPs
- **CSRF Protection**: Token-based CSRF protection
- **Security Headers**: Helmet.js with CSP configuration

---

## Security Implementation

### Authentication System

```typescript
// Session Configuration
const sessionConfig = {
  inactivityTimeout: 2 * 60 * 60 * 1000,    // 2 hours inactivity
  absoluteTimeout: 8 * 60 * 60 * 1000,      // 8 hours absolute
  redisTTL: 8.5 * 60 * 60 * 1000,          // 8.5 hours Redis cache
};

// Features:
// - HTTP-only cookies with secure flags
// - Database-backed sessions with TTL
// - Redis verification cache (15s TTL)
// - Single session per user enforcement
// - CSRF token with versioning
```

### Security Headers

- **Helmet.js**: Comprehensive security header configuration
- **Content Security Policy**: XSS and injection attack prevention
- **CORS Configuration**: Configurable origin allowlist
- **Input Sanitization**: DOMPurify for XSS prevention

### Rate Limiting Configuration

| Endpoint Type | Window | Max Requests |
|---------------|--------|--------------|
| Login | 60 seconds | 15 requests |
| Register | 300 seconds | 15 requests |
| General API | Configurable | Configurable |

---

## Database Configuration

### Dual Database Setup

#### 1. v3_next (Main Database)
- Users and authentication
- Sessions and access control
- Messages and conversations
- Saved queries
- Notifications
- Application configuration

#### 2. monev (Analytics Database)
- Financial data and metrics
- Monitoring and performance data
- Historical analytics
- EPA reporting data

#### 3. nadine (Tokens Database)
- Nadine tracking tokens
- Nadine settings

### Connection Pooling

```typescript
const poolConfig = {
  min: 2,
  max: 10,
  acquire: 30000,
  idle: 10000,
};
```

### Key Models

| Model | Purpose | Key Fields |
|-------|---------|------------|
| **User** | User accounts with RBAC | id, name, username, email, role, kdkanwil, kdkppn |
| **Session** | Database-backed sessions | sid, userId, expiresAt, absoluteExpiresAt, csrfTokenHash |
| **SavedQuery** | SQL query management | id, name, description, user_id, scope |
| **Message** | Messaging system | conversation_id, sender_id, content, read_status |
| **Conversation** | Conversation management | participant1_id, participant2_id, last_message_at |
| **Notification** | System notifications | title, message, type, priority, recipients |
| **PasswordHistory** | Password change tracking | user_id, hashed_password, changed_at |
| **UserLoginHistory** | Login tracking | user_id, ip_address, user_agent, location |

---

## API Documentation

### Base URL

- Development: `http://localhost:88`
- Production: `https://your-domain.com`

### API Endpoints

#### Authentication
```
POST   /api/v1/auth/login                    # User login
POST   /api/v1/auth/logout                   # User logout
GET    /api/v1/auth/profile                  # Get user profile
POST   /api/v1/auth/change-password          # Change password
GET    /api/v1/auth/csrf-token               # Get CSRF token
```

#### Users
```
GET    /api/v1/users                         # Get users (admin)
GET    /api/v1/users/:id                     # Get user by ID
PUT    /api/v1/users/:id                     # Update user
```

#### Dashboard
```
GET    /api/v1/dashboard/stats               # Dashboard statistics
GET    /api/v1/dashboard/quick-stats         # Quick statistics
GET    /api/v1/dashboard/program-data        # Program data
```

#### Inquiry Data
```
POST   /api/v1/inquiry-data/execute          # Execute SQL query
GET    /api/v1/inquiry-data/saved            # Get saved queries
POST   /api/v1/inquiry-data/save             # Save query
PUT    /api/v1/inquiry-data/:id              # Update query
DELETE /api/v1/inquiry-data/:id              # Delete query
POST   /api/v1/inquiry-data/export           # Export data
```

#### Saved Queries
```
GET    /api/v1/saved-queries                 # List saved queries
POST   /api/v1/saved-queries                 # Create saved query
GET    /api/v1/saved-queries/:id             # Get saved query
PUT    /api/v1/saved-queries/:id             # Update saved query
DELETE /api/v1/saved-queries/:id             # Delete saved query
```

#### Messaging
```
GET    /api/v1/messaging/conversations       # Get conversations
POST   /api/v1/messaging/send               # Send message
GET    /api/v1/messaging/conversations/:id  # Get conversation details
GET    /api/v1/messaging/unread-count       # Get unread count
```

#### Notifications
```
GET    /api/v1/notifications                # Get notifications
PUT    /api/v1/notifications/:id/read        # Mark as read
PUT    /api/v1/notifications/read-all       # Mark all as read
```

#### Analytics
```
GET    /api/v1/analytics/supplier            # Supplier analytics
```

#### Transfer Daerah
```
GET    /api/v1/transfer-daerah              # Regional transfer data
```

#### EPA
```
GET    /api/v1/epa/rekap                    # EPA rekap data
```

#### Monitoring
```
GET    /api/v1/monitoring/health            # Health check
GET    /api/v1/monitoring/metrics           # System metrics
GET    /api/v1/monitoring/history           # Historical metrics
```

#### Cache
```
GET    /api/v1/cache/stats                   # Cache statistics
DELETE /api/v1/cache                         # Clear cache
```

#### Satker (Carisatker)
```
GET    /api/v1/carisatker                    # Search satker
GET    /api/v1/satker                        # Alternative endpoint
```

#### WhatsApp
```
POST   /api/v1/whatsapp/send                 # Send WhatsApp message
GET    /api/v1/whatsapp/status              # WhatsApp status
```

#### RAG
```
POST   /api/v1/rag/query                    # RAG query endpoint
```

#### Health & Diagnostics
```
GET    /health                              # Health check
GET    /api/v1/health                       # API health
GET    /api/v1/admin/diagnostics            # Admin diagnostics
```

---

## Testing Strategy

### Test Organization

- **Unit Tests**: Individual function and class testing (`src/__tests__/`)
- **Integration Tests**: API endpoint and database interaction testing (`tests/`)
- **End-to-End Tests**: Complete user workflow testing
- **Security Tests**: Vulnerability scanning and penetration testing

### Coverage Requirements

| Component | Coverage Threshold |
|-----------|-------------------|
| Global | 80% |
| Saved Query Models | 90% |
| Saved Query Services | 90% |
| Saved Query Controllers | 90% |
| Authentication | High priority |

### Test Configuration

```javascript
// jest.config.js
{
  testEnvironment: 'node',
  preset: 'ts-jest',
  transform: { '^.+\\.tsx?$': ['@swc/jest', {}] },
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  coverageThreshold: { global: { branches: 80, functions: 80, lines: 80 } },
  testTimeout: 30000,
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js']
}
```

### Test Users

| ID | Role | Purpose |
|----|------|---------|
| `39469013-df11-4d72-9f9c-6caa89fb70e5` | `lainnya` | Primary test user |
| `51bf1410-d592-4ec0-b5a5-ce1bbb6e20ab` | `co_admin` | Secondary test user |

### Important: Caching in Tests

- Redis caching middleware is **disabled in test environment** (`NODE_ENV === "test"`)
- This prevents stale cache reads when tests mutate data and immediately verify
- Production/dev keep caching enabled for performance

---

## Deployment

### Docker Configuration

```bash
# Build production image
docker build -t sintesa-backend .

# Run with docker-compose
docker-compose -f docker-compose.prod.yml up -d
```

### Dockerfile

The project includes:
- `Dockerfile` - Production-optimized image
- `Dockerfile.dev` - Development image with hot reload
- `docker-compose.prod.yml` - Production compose file

### Production Setup

- **Environment**: Production-optimized configuration
- **Monitoring**: Health checks and system metrics
- **Logging**: Structured logging with Winston daily rotation
- **Performance**: Connection pooling and caching

### Health Check Endpoint

```
GET /health
```

Response:
```json
{
  "status": "ok",
  "timestamp": "2025-12-23T00:00:00.000Z",
  "uptime": 123456,
  "database": "connected",
  "redis": "connected",
  "version": "1.0.0"
}
```

---

## Development Guidelines

### Code Style

- **TypeScript**: Strict type checking enabled (`tsconfig.json`)
- **ESLint**: Flat config with Prettier integration
- **Import Order**: React/Next → external libs → aliases → relative paths
- **Naming Conventions**:
  - Components: `PascalCase.ts`
  - Services: `camelCase.service.ts`
  - Controllers: `camelCase.controller.ts`
  - Utilities: `camelCase.ts`
  - Types: `camelCase.types.ts`

### Best Practices

1. Use dependency injection for services
2. Separate business logic from infrastructure concerns
3. Implement comprehensive error handling
4. Follow RESTful API design principles
5. Use repository pattern for data access
6. Write tests for new features
7. Use TypeScript for all new code

### RBAC Permissions

All permissions are defined in `src/shared/rbac.ts` (single source of truth):

```typescript
// Role hierarchy
const ROLE_LEVELS: Record<Role, number> = {
  super_admin: 6,
  co_admin: 5,
  kantor_pusat: 4,
  kanwil_djpb: 3,
  kppn: 2,
  lainnya: 1,
};

// Use this file for all permission checks
```

---

## Government Context

This system is specifically designed for the Indonesian Ministry of Finance and includes:

- **Regional Data**: Complete Indonesia administrative data (provinces, regencies, districts)
- **Government Standards**: Compliance with Indonesian government IT standards
- **Security Requirements**: Meeting government security protocols
- **Localization**: Indonesian language support and regional formatting
- **Role-based Access**: Hierarchical access based on organizational structure

### Organizational Structure

```
Kementerian Keuangan (Ministry of Finance)
├── Kantor Pusat (Central Office)
├── Kantor Wilayah DJPB (Regional Offices)
│   └── Kanwil DJPB [01-33]
└── KPPN (Local Offices)
    └── KPPN [001-900+]
```

---

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## Support

For support and questions:
- Create an issue in the GitHub repository
- Contact the development team
- Check the API documentation

---

**SintesaNEx** - Modernizing Indonesian Government Financial Management

<div align="center">

Built with ![Node.js](https://img.shields.io/badge/Node.js-18+-green) ![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue) ![Express](https://img.shields.io/badge/Express-5.2.1-white)

</div>
