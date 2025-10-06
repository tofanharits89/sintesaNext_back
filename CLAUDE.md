# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture Overview

This is the backend for Sintesa Finance Dashboard, a comprehensive Indonesian government financial management system built with Node.js, TypeScript, Express.js, and MySQL. The system features real-time messaging via Socket.IO, WhatsApp integration, JWT-based authentication with role-based access control, and sophisticated financial data analytics.

### Project Structure
- **Backend**: `backendNEx/` - Node.js API with TypeScript, Express.js, Socket.IO
- **Frontend**: `frontendNEx/` - Next.js 15 app (separate repository)
- **Database**: MySQL with multiple databases (v3_next, monev2025, tkd25)
- **Cache**: Redis for session storage and performance optimization

### Core Technologies
- Node.js with TypeScript (ES2022, NodeNext modules)
- Express.js framework with comprehensive middleware
- MySQL with Sequelize ORM (multiple database connections)
- Socket.IO for real-time messaging and notifications
- JWT-based authentication with device fingerprinting
- Winston logging with daily rotation
- Jest testing framework with SWC transformer

## Development Commands

### Backend Development
```bash
# Development with hot reload
npm run dev                    # Start with tsx watch
npm run dev:local             # Use .env.local configuration
npm run dev:monitored         # Start with error monitoring

# Building & Production
npm run build                 # TypeScript compilation
npm run build:prod            # Production webpack build
npm start                     # Start production server
npm run start:prod            # Start with secret validation
npm run start:monitored       # Start with error monitoring

# Code Quality
npm run lint                  # ESLint check
npm run lint:fix              # Auto-fix ESLint issues
npm run typecheck             # TypeScript type checking
npm run format                # Prettier formatting
npm run format:check          # Check formatting

# Testing
npm test                      # Run all tests
npm run test:auth            # Authentication-specific tests
npm run test:domains         # Domain module tests
npm run test:security        # Security-focused tests
npm run test:unit            # Unit tests for saved queries
npm run test:integration     # Integration tests
npm run test:e2e             # End-to-end tests
npm run test:coverage        # Generate coverage report

# Utilities
npm run migrate               # Database migrations
npm run generate:secrets     # Generate JWT secrets
npm run validate:secrets     # Validate secret configuration
npm run build-wilayah        # Build administrative region data
```

## Key Architectural Patterns

### Domain-Driven Design
The codebase uses domain-driven design with three main domains:
- **messaging**: Real-time messaging system in `src/domains/messaging/`
- **socket**: Socket.IO real-time features in `src/domains/socket/`
- **transfer-daerah**: Regional financial data transfer

### Authentication & Security System
- **JWT-based auth** with device fingerprinting and session management
- **Single session enforcement** - one active session per user
- **Role-based access control** (super_admin, co_admin, kantor_pusat, kanwil_djpb, kppn, lainnya)
- **Session middleware** in `src/middleware/sessionMiddleware.ts`
- **Security configuration** in `src/config/security.ts`

### Socket.IO Real-time Architecture
- **Socket handlers** in `src/socket/socket.handlers.ts`
- **Auth handler** in `src/domains/socket/services/SocketAuthService.ts`
- **Middleware integration** for session management
- **Event-based messaging** for notifications and real-time updates

### Database Architecture
- **Multi-database setup**: v3_next (primary), monev2025 (monitoring), tkd25 (financial data)
- **Sequelize ORM** with connection pooling
- **Migration system** for schema updates
- **Model definitions** in `src/models/`

### Configuration Management
- **Environment-first approach** with priority: .env.local > .env.dev > .env
- **Modular configuration** in `src/config/`
- **Secret validation** and generation utilities
- **Production-ready** environment handling

## Development Patterns

### Module Organization
- **Core**: Express app setup and server initialization
- **Domains**: Business logic organized by domain (DDD)
- **Controllers**: Request handlers in `src/controllers/`
- **Services**: Business logic in `src/services/`
- **Middleware**: Cross-cutting concerns in `src/middleware/`
- **Utils**: Shared utilities in `src/utils/`

### Error Handling & Logging
- **Winston logger** with daily rotation in `src/config/logger.ts`
- **Global error handler** in `src/middleware/errorHandler.ts`
- **Structured logging** with request correlation
- **PowerShell monitoring scripts** for production error tracking

### Testing Strategy
- **Jest with SWC** for fast TypeScript compilation
- **Domain-specific test suites** for major features
- **Integration and E2E tests** for critical paths
- **Security-focused testing** for authentication and authorization

### Session Management
- **Redis-based session storage** with cache invalidation
- **Device fingerprinting** for session security
- **Automatic session cleanup** and timeout management
- **Session monitoring** and analytics

## Important Files to Understand

- `src/server.ts` - Server initialization and startup logic
- `src/app.ts` - Express app configuration and middleware setup
- `src/config/` - All configuration files (auth, database, security, logging)
- `src/domains/` - Domain-driven design modules (messaging, socket, transfer-daerah)
- `src/socket/socket.handlers.ts` - Socket.IO initialization and event handling
- `src/middleware/sessionMiddleware.ts` - Session management middleware
- `src/utils/jwt.ts` - JWT token management utilities

## Environment Configuration

### Development Environment Files
- `.env.local` - Local development (highest priority)
- `.env.dev` - Development environment
- `.env` - Default environment

### Key Environment Variables
```env
# Server
PORT=88
NODE_ENV=development
API_PREFIX=/api/v1

# Database (Primary)
DB_HOST=localhost
DB_PORT=3306
DB_NAME=v3_next
DB_USER=username
DB_PASSWORD=password

# Additional Databases
MONEV_DB_NAME=monev2025
TKD25_DB_NAME=tkd25

# Authentication
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=24h
SESSION_SECRET=session-secret

# External Services
REDIS_URL=redis://localhost:6379
FRONTEND_URL=http://localhost:3000
```

## Common Development Tasks

### Database Operations
```bash
# Run migrations
npm run migrate

# Test database connection
npm run migrate

# Build administrative data
npm run build-wilayah
```

### Security Management
```bash
# Generate new secrets
npm run generate:secrets

# Validate secret configuration
npm run validate:secrets

# Run security tests
npm run test:security
```

### Error Monitoring
```powershell
# Start monitoring in production
.\scripts\monitor-errors.ps1

# Monitor with custom interval
.\scripts\monitor-errors.ps1 -Interval 30
```

## Performance Considerations

- **Redis caching** for sessions and frequently accessed data
- **Database connection pooling** for efficient database access
- **Response compression** with gzip
- **ETag support** for conditional requests
- **Query optimization** for financial data reporting

## Security Features

- **CSRF protection** with token validation
- **Rate limiting** for API endpoints
- **Input validation** with express-validator
- **SQL injection prevention** via Sequelize ORM
- **XSS protection** with security headers
- **Device fingerprinting** for session security

## API Patterns

### Standard Response Format
```json
{
  "success": true,
  "data": {},
  "message": "Operation successful",
  "timestamp": "2025-01-01T00:00:00.000Z"
}
```

### Authentication Headers
```http
Authorization: Bearer <jwt-token>
X-CSRF-Token: <csrf-token>
Content-Type: application/json
```

### Socket Events
- `notification:new` - Real-time notifications
- `message:received` - New message delivery
- `session:expired` - Session expiration events
- `user:online` - User presence updates

## Testing Guidelines

### Running Specific Tests
```bash
# Authentication tests only
npm run test:auth

# Domain module tests
npm run test:domains

# Security-focused tests
npm run test:security

# Coverage for saved queries
npm run test:coverage
```

### Test Structure
- Unit tests: `**/*.test.ts` or `**/*.spec.ts`
- Integration tests: `**/Integration*.test.ts`
- E2E tests: `**/E2E*.test.ts`
- Test files excluded from TypeScript compilation

## Deployment Notes

### Production Checklist
- Environment variables configured and validated
- Database migrations applied
- Redis server running and accessible
- JWT secrets generated and secure
- SSL certificates configured
- Monitoring scripts deployed
- Log rotation configured

### Docker Support
- Dockerfile for containerization
- Support for development and production builds
- Environment-based configuration