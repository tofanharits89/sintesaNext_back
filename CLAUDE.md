# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**SintesaNEx Backend** is the Node.js/Express backend server for the Indonesian government finance dashboard system built for the Ministry of Finance (Kementerian Keuangan Republik Indonesia). It provides RESTful APIs, real-time Socket.IO connections, and secure session-based authentication for the financial data monitoring and reporting system.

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
npm run test:coverage    # Coverage report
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
- **Language**: TypeScript
- **Database**: PostgreSQL (dual database setup)
- **ORM**: Sequelize
- **Caching**: Redis (sessions, caching, rate limiting)
- **Authentication**: Session-based with Redis store
- **Real-time**: Socket.IO
- **Testing**: Jest with Supertest
- **Security**: Helmet, CSRF protection, rate limiting

## Architecture

### Directory Structure
```
src/
├── config/                # Configuration files (database, auth, CORS)
├── middleware/            # Express middleware (auth, security, validation)
├── modules/               # Business modules by feature
│   ├── auth/             # Authentication, sessions, users
│   ├── dashboard/        # Financial dashboard data
│   ├── messaging/        # Real-time messaging
│   ├── inquiry-data/     # SQL execution with MySQL to PG conversion
│   ├── saved-queries/    # Query management
│   ├── transfer-daerah/  # Regional transfers
│   └── epa/              # EPA reporting
├── services/              # Service layer
│   ├── business/         # Business logic services
│   ├── infrastructure/   # Infrastructure services (cache, compression)
│   ├── security/         # Security services
│   └── monitoring/       # System monitoring
├── shared/                # Shared utilities, types, database
├── models/                # Sequelize data models
├── routes/                # Express route definitions
├── socket/                # Socket.IO real-time features
├── utils/                 # Utility functions
├── validators/            # Input validation schemas
└── setup/                 # Application setup and initialization
```

### Key Patterns

#### Modular Architecture
- Each business module contains its own controllers, services, routes, and types
- Services are organized by layer (business, infrastructure, security)
- Shared utilities and types promote code reuse

#### Database Layer
- **Dual Database Setup**:
  - `v3_next`: Main application database (users, sessions, messages)
  - `monev`: Analytics and reporting database (financial data, monitoring)
- Connection pooling with high-traffic optimization
- Sequelize models with associations

#### Authentication & Authorization
- Session-based authentication with Redis backing
- Role-based access control (RBAC) with hierarchical permissions
- Single session per user enforcement
- CSRF protection across all endpoints

#### API Design
- RESTful APIs with `/api/v1` prefix
- Modular routing by feature
- Comprehensive input validation with express-validator
- Rate limiting with Redis storage

## Database Configuration

### Connection Setup
- PostgreSQL with connection pooling optimized for high traffic
- Database-specific configurations for development vs production
- Automatic connection health monitoring

### Key Models
- **User**: User accounts with RBAC roles and locations
- **Session**: Database-backed sessions with TTL
- **Message/Conversation**: Modern messaging system
- **SavedQuery**: SQL query management with permissions
- **Notification**: System notifications

## Security Implementation

### Authentication System
- Session-based with secure HTTP-only cookies
- Configurable session timeouts (inactivity and absolute)
- Redis-backed session storage for scalability

### Security Middleware
- Helmet.js with comprehensive security headers
- CSRF protection with configurable exemptions
- Express-rate-limit with Redis storage
- Input sanitization and validation

### Authorization
- Hierarchical roles: super_admin → co_admin → kantor_pusat → kanwil_djpb → kppn → lainnya
- Permission-based access control per module
- Route-level and resource-level authorization checks

## Testing Strategy

### Test Organization
- **Unit Tests**: Individual function and class testing
- **Integration Tests**: API endpoint and database interaction testing
- **End-to-End Tests**: Complete user workflow testing
- Coverage thresholds: 80% global, higher for critical components

### Test Database
- In-memory SQLite for isolated testing
- Test fixtures and mocks for external services
- Database cleanup and isolation between tests

## Performance Features

### Caching Strategy
- Redis-backed caching with configurable TTL
- Intelligent cache warming and invalidation
- Response compression based on content type

### Monitoring & Health
- Database connection health monitoring
- System metrics collection (CPU, memory, disk)
- Request/response logging with Winston
- Error tracking and alerting

### Real-time Features
- Socket.IO for real-time messaging and notifications
- Connection management with user-based limits
- Event-driven architecture for live updates

## Environment Configuration

### Required Environment Variables
- Database connections (both v3_next and monev)
- Redis configuration for sessions and caching
- Session secrets and security keys
- External API integrations (WhatsApp, Google Maps)

### Development Setup
- Use `.env.local` for local development
- TypeScript compilation with source maps
- Hot reloading with tsx watch
- Comprehensive error logging

## Common Development Patterns

### Service Layer Usage
- Inject services into controllers via dependency injection
- Separate business logic from infrastructure concerns
- Use repository pattern for data access

### Error Handling
- Consistent error response format across APIs
- Detailed error logging with context
- Graceful degradation for external service failures

### Input Validation
- Use express-validator for all API inputs
- Custom sanitizers for security-sensitive data
- Validation schemas organized by module

## Production Deployment

### Docker Configuration
- Multi-stage builds for optimized production images
- Environment-specific configurations
- Health checks and monitoring endpoints

### Performance Optimization
- Connection pooling for database efficiency
- Compression middleware for response size reduction
- Intelligent rate limiting based on user behavior