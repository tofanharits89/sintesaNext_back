---
trigger: manual
---

# Sintesa Project Rules & Guidelines

> **Project Context**: Indonesian Financial Multipurpose Application  
> **Architecture**: Separate Backend (Node.js/TypeScript) + Frontend (Next.js/TypeScript)  
> **Industry Standard**: Enterprise-grade financial application with real-time messaging

## 🏗️ Project Architecture Overview

### Backend Architecture (backendNEx/)

- **Framework**: Node.js with Express.js
- **Language**: TypeScript (ESM + NodeNext module resolution)
- **Module System**: ES Modules with `.js` import specifiers in TypeScript
- **Database**: MySQL with Sequelize ORM
- **Authentication**: JWT with refresh tokens, HTTP-only cookies
- **Real-time**: Socket.IO for messaging and notifications
- **Security**: Helmet, CORS, rate limiting, CSRF protection
- **Logging**: Winston with daily rotation
- **Testing**: Jest with SWC transform for TypeScript
- **Build**: TypeScript compilation with post-build JS file copying

### Frontend Architecture (frontendNEx/)

- **Framework**: Next.js 15 with App Router and Turbopack
- **Language**: TypeScript with strict configuration
- **Styling**: Tailwind CSS v4 + shadcn/ui components
- **State Management**: React Query v5 + Zustand (hybrid approach)
- **Real-time**: Socket.io-client integration
- **Authentication**: Cookie-based sessions with middleware
- **Testing**: Vitest with React Testing Library
- **Build**: Next.js with bundle analysis and performance optimizations

## 📁 Directory Structure Standards

### Backend Structure

```
src/
├── app.ts                 # Express app configuration
├── server.ts              # Server entry point
├── config/                # Configuration files
│   ├── sequelize.ts       # Primary database configuration
│   ├── logger.ts          # Winston logger setup
│   ├── auth.ts            # Authentication configuration
│   ├── cors.ts            # CORS configuration
│   ├── security.ts        # Security headers configuration
│   └── database.ts        # Database connection helpers
├── controllers/           # Route controllers (TypeScript)
├── middleware/            # Express middleware (TypeScript)
├── models/                # Sequelize models (TypeScript with InferAttributes)
├── routes/                # API route definitions
├── services/              # Business logic layer
│   └── messaging/         # Messaging-specific services
├── socket/                # Socket.IO handlers
│   ├── core/             # Core socket functionality
│   └── handlers/         # Event handlers
├── utils/                 # Utility functions
├── validators/            # Request validation
├── types/                 # TypeScript type definitions
│   └── express/          # Express type extensions
├── shared/                # Shared constants and types
└── migrations/            # Database migrations
```

### Frontend Structure

```
src/
├── app/                   # Next.js App Router pages
│   ├── (routes)/         # Route groups
│   ├── api/              # API routes
│   ├── dashboard/        # Dashboard pages
│   ├── inquiry-data/     # Data inquiry pages
│   ├── messages/         # Messaging pages
│   └── [feature]/        # Feature-specific pages
├── components/            # React components
│   ├── ui/               # shadcn/ui base components
│   ├── auth/             # Authentication components
│   ├── messaging/        # Real-time messaging
│   ├── layout/           # Layout components
│   ├── providers/        # Context providers
│   └── [feature]/        # Feature-specific components
├── hooks/                 # Custom React hooks
│   ├── messaging-rq/     # React Query messaging hooks
│   └── __tests__/        # Hook tests
├── lib/                   # Utility libraries
│   └── __tests__/        # Library tests
├── stores/                # Zustand state stores
├── services/              # API service functions
├── features/              # Feature-based organization
│   ├── messaging/        # Messaging feature
│   └── mbg/              # MBG feature
├── shared/                # Shared types and constants
├── types/                 # TypeScript definitions
├── utils/                 # Utility functions
│   └── __tests__/        # Utility tests
└── data/                  # Static data files
    └── indonesia/        # Indonesian administrative data
```

## 🔧 Technology Stack Standards

### Backend Dependencies

- **Core**: Express.js 4.21+, TypeScript 5.9+, Node.js 18+
- **Module System**: ES Modules with NodeNext resolution
- **Database**: MySQL 8+, Sequelize ORM 6.37+
- **Authentication**: jsonwebtoken 9.0+, bcryptjs 3.0+, cookie-parser
- **Security**: helmet 8.1+, cors 2.8+, express-rate-limit 8.1+, csurf 1.11+
- **Real-time**: socket.io 4.8+
- **Logging**: winston 3.17+ with daily rotation
- **Testing**: jest 30.1+ with @swc/jest transform
- **Validation**: express-validator 7.2+
- **Compression**: compression 1.8+ (brotli + gzip)
- **Caching**: ioredis 5.3+, node-cache 5.1+
- **Build**: tsx 4.20+ for development, tsc for production

### Frontend Dependencies

- **Core**: Next.js 15.5+, React 19.1+, TypeScript 5+
- **UI**: Tailwind CSS 4.1+, shadcn/ui, Radix UI primitives
- **State**: @tanstack/react-query 5.86+, zustand 5.0+
- **Real-time**: socket.io-client 4.8+
- **Forms**: react-hook-form 7.62+, @hookform/resolvers 5.2+
- **Utils**: axios 1.11+, date-fns 4.1+, clsx 2.1+, class-variance-authority 0.7+
- **Testing**: vitest 3.2+, @testing-library/react 16.3+
- **Charts**: recharts 3.1+
- **PDF**: react-pdf 10.1+, pdfjs-dist 5.4+
- **QR**: react-qr-code 2.0+
- **Validation**: zod 4.1+

## 🎯 Coding Standards

### TypeScript Standards

- **Strict Mode**: Enable strict TypeScript compilation
- **Interface Naming**: Use descriptive names (e.g., `UserModel`, `MessageInputState`)
- **Type Exports**: Export types from dedicated files
- **Model Types**: Use Sequelize's `InferAttributes` and `InferCreationAttributes`
- **API Types**: Define request/response interfaces

## 🔐 Security Standards

### Authentication Flow

1. **JWT Tokens**: Access token (15min) + Refresh token (7 days)
2. **HTTP-Only Cookies**: Secure token storage
3. **CSRF Protection**: Enabled for all state-changing operations
4. **Rate Limiting**: Applied per IP and per user
5. **Session Validation**: Cached validation with 60s TTL

### Security Headers

- Helmet.js for security headers
- CORS with specific origin allowlist
- Content Security Policy
- HTTPS enforcement in production

### Input Validation

- Server-side validation using express-validator
- Client-side validation using react-hook-form + zod
- SQL injection prevention via Sequelize ORM
- XSS protection via proper escaping

## 🔄 Real-time Communication

### Socket.IO Standards

- **Architecture**: SocketCore class with specialized handlers
- **Namespace**: Use default namespace with room-based separation
- **Authentication**: JWT validation via middleware on connection
- **Event Naming**: Use SCREAMING_SNAKE_CASE (e.g., `MESSAGE_SENT`, `USER_PRESENCE_CHANGED`)
- **Error Handling**: Structured error events with error codes
- **Reconnection**: Automatic with exponential backoff
- **Connection Management**: Centralized via ConnectionManager class

## 🗄️ Database Standards

### Naming Conventions

- **Tables**: snake_case (e.g., `user_login_history`)
- **Columns**: snake_case (e.g., `created_at`, `user_id`)
- **Indexes**: Descriptive names (e.g., `idx_messages_conv_sequence`)
- **Foreign Keys**: `{table}_id` format

### Migration Standards

- **Sequential Naming**: `YYYYMMDDHHMMSS-description.js`
- **Reversible**: Always include `up` and `down` methods
- **Atomic**: Each migration should be a single logical change
- **Indexed**: Add indexes for foreign keys and query patterns

### Model Standards

- **Timestamps**: Always include `created_at` and `updated_at`
- **UUIDs**: Use UUID v4 for primary keys
- **Soft Deletes**: Implement where appropriate
- **Validation**: Define at model level

## 🧪 Testing Standards

### Backend Testing (Jest + SWC)

- **Framework**: Jest 30.1+ with @swc/jest transform for TypeScript
- **Unit Tests**: Individual functions and methods
- **Integration Tests**: API endpoints with database
- **Socket Tests**: Real-time communication flows
- **Migration Tests**: Verify schema changes
- **Coverage**: Aim for >80% code coverage (90% for critical components)

### Frontend Testing (Vitest + React Testing Library)

- **Framework**: Vitest 3.2+ with React Testing Library 16.3+
- **Component Tests**: Individual component behavior and accessibility
- **Hook Tests**: Custom hook functionality with renderHook
- **Integration Tests**: User workflows and API interactions
- **E2E Tests**: Critical user paths (planned)

## 📝 Documentation Standards

### Code Documentation

- **JSDoc**: For public APIs and complex functions
- **Inline Comments**: For business logic explanations
- **README Files**: For each major module/feature
- **API Documentation**: OpenAPI/Swagger specs

### Git Standards

- **Commit Messages**: Conventional commits format
- **Branch Naming**: `feature/description`, `fix/description`, `chore/description`
- **PR Requirements**: Code review + tests passing
- **Merge Strategy**: Squash and merge for features

## 🚀 Performance Standards

### Backend Performance

- **Response Time**: < 200ms for simple queries, < 1s for complex operations
- **Database**: Use indexes, avoid N+1 queries, connection pooling
- **Caching**: Redis (ioredis) for session data, node-cache for static data
- **Compression**: Brotli + gzip for responses
- **Memory Management**: Proper cleanup in Socket.IO connections
- **Rate Limiting**: Per-IP and per-user limits with express-rate-limit

### Frontend Performance

- **Bundle Size**: Monitor with webpack-bundle-analyzer
- **Code Splitting**: Route-based and component-based with Next.js
- **Image Optimization**: Next.js Image component with WebP/AVIF
- **Caching**: React Query for server state with stale-while-revalidate
- **Lazy Loading**: React.lazy for non-critical components
- **Turbopack**: Development mode acceleration
- **Tree Shaking**: Optimized imports for large libraries

## 🌐 Internationalization (Future)

### Preparation Standards

- **Text Extraction**: Use translation keys instead of hardcoded text
- **Date/Number Formatting**: Use locale-aware formatting
- **Currency**: Support Indonesian Rupiah (IDR)
- **Time Zones**: Handle WIB (UTC+7) properly

## 🔍 Monitoring & Logging

### Logging Standards

- **Levels**: error, warn, info, debug
- **Structure**: JSON format with consistent fields
- **Rotation**: Daily log rotation
- **Sensitive Data**: Never log passwords, tokens, or PII

### Error Handling

- **Global Error Handler**: Catch all unhandled errors
- **User-Friendly Messages**: Don't expose internal errors
- **Error Tracking**: Log with context and stack traces
- **Graceful Degradation**: Handle service failures gracefully

## 🚦 Environment Configuration

### Environment Variables

- **Naming**: SCREAMING_SNAKE_CASE
- **Validation**: Validate required variables on startup
- **Defaults**: Provide sensible defaults for development
- **Security**: Never commit secrets to version control