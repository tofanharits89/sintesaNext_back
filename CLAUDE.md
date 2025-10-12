# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Building and Running
- `npm run dev` - Start development server with hot reload using tsx
- `npm run dev:local` - Start development server with .env.local configuration
- `npm run build` - Compile TypeScript to JavaScript in dist/ directory
- `npm start` - Run production server from compiled JavaScript
- `npm run start:prod` - Run production server with environment validation

### Testing
- `npm test` - Run all tests using Jest with SWC transform
- `npm run test:auth` - Run authentication-specific tests
- `npm run test:unit` - Run unit tests for saved query components
- `npm run test:integration` - Run integration tests
- `npm run test:e2e` - Run end-to-end tests
- `npm run test:coverage` - Run tests with coverage reporting (thresholds: 80% global, 85-90% for key components)

### Code Quality
- `npm run lint` - Run ESLint on JavaScript and TypeScript files
- `npm run lint:fix` - Auto-fix linting issues
- `npm run format` - Format code with Prettier
- `npm run typecheck` - Type check TypeScript without emitting files

### Database and Security
- `npm run validate:secrets` - Validate that all required secrets are properly configured
- `npm run generate:secrets` - Generate new cryptographically secure secrets
- `npm run migrate` - Run database migrations

## Architecture Overview

### Core Structure
This is a Node.js/Express backend built with TypeScript using ES modules (`"type": "module"`). The application follows a modular architecture with:

- **Server Entry**: `src/server.ts` - Initializes environment, database, Socket.IO, and starts HTTP server
- **App Factory**: `src/app.ts` - Creates Express app with middleware pipeline and route mounting
- **Database**: MySQL with Sequelize ORM, auto-switching to SQLite in test environment
- **Authentication**: JWT-based with refresh tokens, CSRF protection, and session management
- **Caching**: Redis-backed caching with TTL optimization and request-level caching
- **Logging**: Winston with daily rotate files and structured logging
- **Real-time**: Socket.IO for messaging and notifications

### Key Architectural Patterns

#### Environment Configuration
- Environment variables loaded in `server.ts` before any other imports
- Priority: `.env.local` > `.env.dev` > `.env`
- All secrets validated at startup via `validateSecrets()`

#### Database Layer
- Sequelize models with proper associations and cascade behavior
- Auto-provisioning: tables created on first run in development
- Test environment uses in-memory SQLite for isolation
- Connection pooling with timezone set to Jakarta time (+07:00)

#### Security Implementation
- Multi-layered security: Helmet, CORS, rate limiting, CSRF protection
- Input sanitization middleware to prevent XSS/injection attacks
- IP blocking after repeated rate limit violations
- JWT with refresh tokens and token versioning for session invalidation
- Rate limiting: strict limits for auth endpoints (always enabled), moderate limits for general API (production only)

#### Caching Strategy
- Redis-backed multi-level caching system
- Static cache for health endpoints and test data
- Request cache for API responses (disabled in tests to prevent stale reads)
- Cache invalidation secured with secret token

#### Module Organization
- Domain-driven structure in `src/domains/` for business logic
- Modular auth system in `src/modules/auth/` with token versioning
- Service layer in `src/services/` for cross-cutting concerns
- Middleware pipeline in `src/middleware/` for security and error handling

### Testing Architecture
- Jest with SWC transform for fast TypeScript compilation
- Three-tier testing: unit, integration, and e2e tests
- Coverage thresholds enforced for critical components
- Test environment uses isolated SQLite database
- Tests run with `--detectOpenHandles` and `--forceExit` for clean shutdown

### Socket.IO Implementation
- Real-time messaging and notifications
- Connection limits per user (max 5 concurrent connections)
- Automatic cleanup and session management
- CORS configured with explicit allowlist for security

### Key Services and Features
- **User Management**: Role-based access control with hierarchical permissions
- **Messaging System**: Real-time conversations with read receipts and notifications
- **Saved Queries**: User-specific query management with sharing capabilities
- **Analytics**: Dashboard data aggregation with caching optimization
- **Transfer Daerah**: Financial data processing with specialized repositories

## Development Notes

### Port Management
- Default port: 88, with automatic port finding if occupied
- Health endpoints: `/health`, `/healthz` (liveness), `/readyz` (readiness)
- API routes prefixed with `/api/v1`

### Error Handling
- Comprehensive error middleware stack with specific handlers
- Request ID tracking for correlation across logs
- Structured error responses with appropriate HTTP status codes

### Performance Optimizations
- Request compression with configurable thresholds
- Database connection pooling
- Response caching with ETag support
- Background cleanup services for sessions and expired data

### Security Considerations
- All secrets must be cryptographically secure (use provided generation scripts)
- CSRF protection enabled in development to catch issues early
- Rate limiting prevents brute force attacks even in development
- Input sanitization applied to all incoming data