# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Running the Application
- `npm run dev` - Start development server with hot reload
- `npm run dev:local` - Start with .env.local configuration
- `npm run start` - Start production server from compiled JS
- `npm run start:monitored` - Start server with error monitoring PowerShell script

### Building and Type Checking
- `npm run build` - Compile TypeScript to JavaScript
- `npm run typecheck` - Type check without emitting files
- `npm run lint` - Run ESLint on codebase
- `npm run lint:fix` - Run ESLint and auto-fix issues

### Testing
- `npm test` - Run Jest tests with experimental VM modules
- `npm run test:auth` - Run authentication-specific tests
- `npm run test:unit` - Run unit tests for saved query components
- `npm run test:integration` - Run saved query integration tests
- `npm run test:e2e` - Run end-to-end saved query tests
- `npm run test:coverage` - Run tests with coverage reporting

### Database Operations
- `npm run migrate` - Run database migrations
- `npm run validate:secrets` - Validate environment secrets
- `npm run generate:secrets` - Generate new environment secrets

## Architecture Overview

### Core Structure
This is a Node.js/Express backend using TypeScript with the following key architectural patterns:

**Database Layer**: Sequelize ORM with MySQL for production, SQLite in-memory for tests
- Models in `src/models/` with proper associations and cascades
- Multiple database configurations (main, analytics, monev2025, TKD25)
- Connection pooling and timezone configuration

**Authentication & Security**:
- JWT-based authentication with refresh tokens
- CSRF protection using unified middleware
- Redis-backed session management
- Comprehensive security headers (Helmet, CSP)
- Rate limiting with Redis storage (stricter limits for auth endpoints)

**Middleware Stack**:
- Security-first approach with input sanitization
- Compression middleware for response optimization
- Request ID tracking and duration monitoring
- Winston logging with daily rotation
- Cache middleware (static and API caching with ETags)

**Socket.IO Integration**:
- Real-time messaging system
- User presence tracking
- Conversation management
- Notification delivery

### Key Services
- **Redis Cache**: Session storage, rate limiting, and general caching
- **Messaging**: Real-time chat with conversation participants
- **Notifications**: System notifications with read tracking
- **Saved Queries**: User-saved database queries with scoping
- **Analytics**: Data analytics and reporting features
- **WhatsApp Integration**: WhatsApp Web.js integration

### Environment Configuration
Environment variables are loaded with priority: `.env.local` > `.env.dev` > `.env`. The application uses:

- Port 88 by default (configurable via PORT)
- API prefix `/api/v1` (configurable via API_PREFIX)
- Support for both versioned and unversioned auth routes for frontend compatibility

### Testing Strategy
- Uses Jest with SWC transform for fast TypeScript compilation
- SQLite in-memory database for isolated test runs
- Test-specific middleware configurations (CSRF disabled, caching disabled)
- Separate test suites for unit, integration, and e2e testing

### Security Features
- Input sanitization middleware for XSS prevention
- IP blocking middleware
- Comprehensive security headers and CSP
- Token versioning and session management
- Rate limiting with tiered restrictions (stricter for auth)

## Important Notes

- The application uses ES modules (`"type": "module"` in package.json)
- All imports use `.js` extensions due to TypeScript compilation
- Environment variables must be loaded before any other imports (handled in server.ts)
- Database connections are established before server starts
- Graceful shutdown handling for all services