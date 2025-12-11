# SintesaNEx Backend

Backend server for the Indonesian government finance dashboard system built for the Ministry of Finance (Kementerian Keuangan Republik Indonesia). This Node.js/Express application provides secure RESTful APIs, real-time Socket.IO connections, and comprehensive session-based authentication for financial data monitoring and reporting.

## 🏗️ Architecture Overview

### Technology Stack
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

### System Architecture
```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Frontend      │    │   Backend       │    │   Database      │
│   (Next.js)     │◄──►│   (Express)     │◄──►│  (PostgreSQL)   │
└─────────────────┘    └─────────────────┘    └─────────────────┘
                              │
                              ▼
                       ┌─────────────────┐
                       │   Redis         │
                       │ (Sessions/Ca    │
                       │   ching)        │
                       └─────────────────┘
```

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- PostgreSQL 14+
- Redis 6+
- npm or yarn

### Installation
```bash
# Clone the repository
git clone <repository-url>
cd sintesaNEx/backendNEx

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local
# Edit .env.local with your configuration
```

### Environment Configuration
Required environment variables:

```bash
# Database Configuration
DB_HOST=localhost
DB_PORT=5432
DB_NAME=v3_next
DB_USER=your_username
DB_PASSWORD=your_password

# Secondary Database (for analytics)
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
CORS_ORIGINS=http://localhost:3000,http://localhost:3001
```

### Development
```bash
# Start development server with hot reload
npm run dev

# Start with local environment file
npm run dev:local

# Run tests
npm test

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

## 📁 Project Structure

```
src/
├── config/                 # Configuration files
│   ├── database.js        # Database connection setup
│   ├── logger.js          # Winston logging configuration
│   ├── sessionConfig.js   # Session management
│   └── security.js        # Security headers and CSP
├── middleware/            # Express middleware
│   ├── auth.middleware.ts # Authentication middleware
│   ├── rbac.middleware.ts # Role-based access control
│   └── validation/        # Input validation middleware
├── modules/               # Business modules by feature
│   ├── auth/             # Authentication, sessions, users
│   ├── dashboard/        # Financial dashboard data
│   ├── messaging/        # Real-time messaging
│   ├── inquiry-data/     # SQL execution with MySQL to PG conversion
│   ├── saved-queries/    # Query management
│   ├── analytics/        # Data analytics endpoints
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

## 🔧 Available Scripts

### Core Development
- `npm run dev` - Start development server with tsx watch
- `npm run dev:local` - Development with local env file
- `npm run build` - TypeScript compilation to dist/
- `npm run start` - Start production server
- `npm run start:prod` - Production with secrets validation

### Testing
- `npm test` - Run Jest test suite
- `npm run test:auth` - Authentication-specific tests
- `npm run test:security` - Security tests with npm audit
- `npm run test:unit` - Unit tests for saved queries
- `npm run test:integration` - Integration tests
- `npm run test:e2e` - End-to-end tests
- `npm run test:coverage` - Coverage report

### Code Quality
- `npm run lint` - ESLint checking
- `npm run lint:fix` - ESLint with auto-fix
- `npm run typecheck` - TypeScript type checking
- `npm run format` - Prettier formatting
- `npm run format:check` - Check Prettier formatting

### Database & Migration
- `npm run migrate` - Database migrations
- `npm run migrate:saved-queries` - Saved queries migration
- `npm run seed:saved-queries` - Seed saved queries

### Utilities
- `npm run generate:secrets` - Generate new secrets
- `npm run validate:secrets` - Validate required secrets
- `npm run fetch-admin-data` - Fetch Indonesia administrative data

## 🏛️ Core Features

### 1. Authentication & Authorization
- **Session-based Authentication**: Secure HTTP-only cookies with Redis backing
- **Role-based Access Control**: Hierarchical permissions system
- **Multi-factor Security**: CSRF protection, rate limiting, input validation
- **Session Management**: Configurable timeouts, single session enforcement

#### User Roles
- `super_admin` - Full system access
- `co_admin` - Administrative access
- `kantor_pusat` - Central office access
- `kanwil_djpb` - Regional office access
- `kppn` - Local office access
- `lainnya` - Basic user access

### 2. Financial Data Dashboard
- **Real-time Monitoring**: Live financial data updates
- **Multi-level Views**: Role-based dashboard configurations
- **Performance Metrics**: System health and performance tracking
- **Data Visualization**: Comprehensive charts and reports

### 3. Inquiry & Reporting System
- **Advanced SQL Execution**: Secure query execution with MySQL to PostgreSQL conversion
- **Query Management**: Save, organize, and share frequently used queries
- **Export Capabilities**: Multiple format support (Excel, CSV, PDF)
- **Data Validation**: Comprehensive input sanitization and validation

### 4. Real-time Messaging
- **Socket.IO Integration**: Real-time messaging and notifications
- **WhatsApp Integration**: Connect with external messaging systems
- **Conversation Management**: Modern messaging interface with threading
- **Delivery Tracking**: Message read receipts and delivery status

### 5. Analytics & Monitoring
- **System Monitoring**: CPU, memory, disk usage tracking
- **Database Health**: Connection monitoring and performance metrics
- **Error Tracking**: Comprehensive logging and alerting
- **Historical Data**: Trend analysis and reporting

## 🔒 Security Implementation

### Authentication System
- **Secure Sessions**: HTTP-only cookies with secure flags
- **Redis Storage**: Scalable session storage with TTL
- **CSRF Protection**: Double-submit cookie pattern
- **Rate Limiting**: Redis-based request throttling

### Security Headers
- **Helmet.js**: Comprehensive security header configuration
- **Content Security Policy**: XSS and injection attack prevention
- **CORS Configuration**: Configurable origin allowlist
- **Input Sanitization**: Defense against injection attacks

### Data Protection
- **Query Encryption**: Sensitive query data encryption
- **Input Validation**: Express-validator for all API inputs
- **SQL Injection Prevention**: Parameterized queries with Sequelize
- **Access Control**: Route-level and resource-level authorization

## 🗄️ Database Configuration

### Dual Database Setup
1. **v3_next** - Main application database
   - Users, sessions, authentication
   - Messages, conversations
   - Application configuration

2. **monev** - Analytics and reporting database
   - Financial data and metrics
   - Monitoring and performance data
   - Historical analytics

### Key Models
- **User**: User accounts with RBAC roles and locations
- **Session**: Database-backed sessions with TTL
- **Message/Conversation**: Modern messaging system
- **SavedQuery**: SQL query management with permissions
- **Notification**: System notifications and alerts

## 🧪 Testing Strategy

### Test Organization
- **Unit Tests**: Individual function and class testing
- **Integration Tests**: API endpoint and database interaction testing
- **End-to-End Tests**: Complete user workflow testing
- **Security Tests**: Vulnerability scanning and penetration testing

### Coverage Requirements
- 80% global test coverage threshold
- Higher coverage for critical security components
- Focus on authentication and authorization flows

## 🚀 Deployment

### Docker Configuration
```bash
# Build production image
docker build -t sintesa-backend .

# Run with docker-compose
docker-compose -f docker-compose.prod.yml up -d
```

### Production Setup
- **Environment**: Production-optimized configuration
- **Monitoring**: Health checks and system metrics
- **Logging**: Structured logging with Winston
- **Performance**: Connection pooling and caching

## 📊 API Documentation

### Base URL
- Development: `http://localhost:88`
- Production: `https://your-domain.com`

### API Endpoints

#### Authentication
- `POST /api/v1/auth/login` - User login
- `POST /api/v1/auth/logout` - User logout
- `GET /api/v1/auth/profile` - Get user profile
- `POST /api/v1/auth/change-password` - Change password

#### Dashboard
- `GET /api/v1/dashboard/stats` - Dashboard statistics
- `GET /api/v1/dashboard/quick-stats` - Quick statistics
- `GET /api/v1/dashboard/program-data` - Program data

#### Inquiry Data
- `POST /api/v1/inquiry-data/execute` - Execute SQL query
- `GET /api/v1/inquiry-data/saved` - Get saved queries
- `POST /api/v1/inquiry-data/save` - Save query
- `POST /api/v1/inquiry-data/export` - Export data

#### Messaging
- `GET /api/v1/messaging/conversations` - Get conversations
- `POST /api/v1/messaging/send` - Send message
- `GET /api/v1/messaging/notifications` - Get notifications

### Socket.IO Events
- `user_connected` - User connects to real-time service
- `new_message` - New message received
- `message_read` - Message marked as read
- `notification` - System notification

## 🔧 Development Guidelines

### Code Style
- **TypeScript**: Strict type checking enabled
- **ESLint**: Extended from `eslint-config-next`
- **Import Order**: React/Next → external libs → aliases → relative paths
- **Naming Conventions**:
  - Components: `PascalCase.tsx`
  - Hooks: `useName.ts`
  - Utilities: `camelCase.ts`

### Best Practices
- Use dependency injection for services
- Separate business logic from infrastructure concerns
- Implement comprehensive error handling
- Follow RESTful API design principles
- Use repository pattern for data access

## 📈 Performance Features

### Caching Strategy
- **Redis-backed**: Configurable TTL caching
- **Response Compression**: gzip compression for API responses
- **Cache Warming**: Intelligent cache initialization
- **Cache Invalidation**: Automatic cache updates

### Database Optimization
- **Connection Pooling**: High-traffic optimized connections
- **Query Optimization**: MySQL to PostgreSQL query conversion
- **Index Management**: Optimized database indexes
- **Health Monitoring**: Connection health checks

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Development Setup
```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Run tests in watch mode
npm test -- --watch

# Check code quality
npm run lint
npm run typecheck
```

## 📝 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 📞 Support

For support and questions:
- Create an issue in the GitHub repository
- Contact the development team
- Check the API documentation

## 🏛️ Government Context

This system is specifically designed for the Indonesian Ministry of Finance and includes:
- **Regional Data**: Complete Indonesia administrative data (provinces, regencies, districts)
- **Government Standards**: Compliance with Indonesian government IT standards
- **Security Requirements**: Meeting government security protocols
- **Localization**: Indonesian language support and regional formatting

---

**SintesaNEx** - Modernizing Indonesian Government Financial Management