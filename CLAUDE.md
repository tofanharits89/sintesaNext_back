# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Sintesa Finance Dashboard Backend - A Node.js/Express.js backend service for financial data management with JWT authentication, real-time messaging, and comprehensive caching. Built with TypeScript, Sequelize ORM, and Socket.IO for real-time features.

## Common Development Commands

### Development
```bash
# Start development server with hot reload
npm run dev

# Start with local environment file
npm run dev:local

# Start with monitoring (Windows PowerShell)
npm run dev:monitored
```

### Production
```bash
# Build for production
npm run build

# Start production server
npm run start:prod

# Start with monitoring
npm run start:monitored
```

### Testing
```bash
# Run all tests
npm test

# Run saved query tests (comprehensive suite)
npm run test:saved-queries

# Run unit tests only
npm run test:unit

# Run integration tests
npm run test:integration

# Run e2e tests
npm run test:e2e

# Run with coverage
npm run test:coverage

# Run authentication tests
npm run test:auth
```

### Database & Migration
```bash
# Run database migrations
npm run migrate

# Migrate saved queries system
npm run migrate:saved-queries

# Build wilayah (regional) data
npm run build-wilayah
```

### Code Quality
```bash
# Lint code
npm run lint

# Fix linting issues
npm run lint:fix

# Format code
npm run format

# Type checking
npm run typecheck
```

### Security & Utilities
```bash
# Generate secrets for development
npm run generate:secrets

# Validate secrets configuration
npm run validate:secrets
```

## Architecture Overview

### Database Architecture
- **Primary Database**: PostgreSQL for main application data
- **Analytics Database**: PostgreSQL (monev2025) for dashboard analytics
- **Legacy Database**: MySQL (tkd25) for backward compatibility
- **Session Management**: Database-driven sessions with Redis caching
- **ORM**: Sequelize with comprehensive model associations

### Core Systems

#### 1. Authentication & Security
- JWT-based authentication with refresh tokens
- Database-driven session management
- CSRF protection with unified middleware
- Rate limiting with Redis backing
- Device fingerprinting for session security
- Password history and complexity requirements

#### 2. Real-time Messaging
- Socket.IO-based real-time messaging system
- Conversation management with participant handling
- Message sequencing and ordering
- Unread count tracking and synchronization
- Typing indicators and read receipts
- Spam detection and rate limiting

#### 3. Caching Strategy
- Redis-backed request caching
- Cache invalidation with security tokens
- Cache warming for frequently accessed data
- Performance monitoring and statistics

#### 4. Modular Architecture
- **Domains**: Business logic separation (messaging, transfer-daerah)
- **Modules**: Feature-based organization (auth, dashboard, analytics)
- **Services**: Reusable business logic layer
- **Middleware**: Security, validation, and request processing

### Key Directories

- **`src/config/`** - Configuration files (database, auth, security)
- **`src/models/`** - Sequelize models with comprehensive associations
- **`src/controllers/`** - API request handlers
- **`src/services/`** - Business logic and data processing
- **`src/middleware/`** - Security, validation, and request processing
- **`src/routes/`** - API route definitions
- **`src/socket/`** - Socket.IO real-time handlers
- **`src/utils/`** - Shared utilities and helper functions
- **`src/domains/`** - Domain-specific business logic
- **`src/modules/`** - Feature-based modules
- **`migrations/`** - Database schema migrations
- **`tests/`** - Comprehensive test suites

## Development Environment Setup

### Database Configuration
The application uses multiple databases:
- **Main DB**: PostgreSQL for primary data
- **Analytics DB**: PostgreSQL for dashboard features
- **Legacy DB**: MySQL for backward compatibility

Update `.env.local` with appropriate database connection details.

### Redis Configuration
Redis is used for caching and session management. Default configuration:
- Host: localhost:6379
- Password: defaultpassword

### Environment Variables
Key environment variables to configure:
- `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` - Primary database
- `JWT_SECRET`, `JWT_REFRESH_SECRET` - Authentication secrets
- `REDIS_URL` - Redis connection
- `CORS_ALLOWLIST` - Frontend origins
- `PORT` - Server port (default: 88)

## Testing Strategy

### Test Organization
- **Unit Tests**: Individual component testing
- **Integration Tests**: Workflow and API testing
- **E2E Tests**: Complete user journey testing
- **Security Tests**: Authentication and authorization testing

### Coverage Requirements
- Global coverage: 80% across all metrics
- Service layer: 90% coverage for critical services
- Controller layer: 85% coverage

### Test Database
Tests use SQLite in-memory database for isolation and speed.

## Saved Queries System

A comprehensive query management system with:
- CRUD operations for saved queries
- User isolation and permissions
- Search and pagination
- Bulk operations
- Export functionality

Key files:
- `src/modules/saved-queries/` - Complete implementation
- `tests/savedQuery*.test.js` - Comprehensive test coverage

## Common Patterns

### Error Handling
Use centralized error handling:
```javascript
import { handleControllerError } from "../utils/controllerHelpers.js";
import { sendError, sendSuccess } from "../utils/responseHelpers.js";
```

### Caching
Use Redis caching helpers:
```javascript
import { withCache, generateCacheKey } from "../utils/cacheHelpers.js";
```

### Validation
Use express-validator with custom validation rules:
```javascript
import { validateRequest } from "../utils/validationHelpers.js";
```

### Database Operations
Use Sequelize models with proper associations and transaction support.

## Security Considerations

- CSRF protection enabled in production
- Rate limiting on all API endpoints
- Input sanitization and validation
- SQL injection prevention through Sequelize ORM
- Session security with device fingerprinting
- Cache invalidation security tokens

## Performance Monitoring

- Request/response time tracking
- Cache hit/miss monitoring
- Database query performance logging
- Socket.IO connection monitoring
- Error rate tracking

## Deployment Notes

### Port Configuration
Default port is 88. The server will automatically find alternative ports if the default is occupied.

### SSL Configuration
SSL certificates are stored in `ssl/` directory for HTTPS deployment.

### Process Management
Use PM2 or similar process manager for production deployment.

## Troubleshooting

### Common Issues
1. **Database Connection**: Ensure all databases are running and accessible
2. **Redis Connection**: Check Redis service status and configuration
3. **Port Conflicts**: Server will automatically find alternative ports
4. **Authentication Failures**: Verify JWT secrets are properly configured
5. **Cache Issues**: Check Redis connection and invalidation tokens

### Debug Commands
```bash
# Check database connections
node scripts/test-db-connection.js

# Verify security configuration
node scripts/verify-security.js

# Monitor application logs
tail -f logs/combined-$(date +%Y-%m-%d).log
tail -f logs/error-$(date +%Y-%m-%d).log
```

## Development Best Practices

1. **Use TypeScript** for type safety and better IDE support
2. **Follow modular architecture** - keep business logic in services
3. **Write comprehensive tests** - maintain coverage thresholds
4. **Use utility functions** - avoid code duplication across controllers
5. **Implement proper error handling** - use centralized error handling
6. **Cache appropriately** - use Redis caching for frequently accessed data
7. **Follow security best practices** - validate inputs, use CSRF protection
8. **Monitor performance** - track response times and error rates