# Sintesa Backend

A comprehensive Node.js backend application built with TypeScript, Express.js, and MySQL for the Sintesa Finance Dashboard system. This backend provides secure authentication, real-time messaging, analytics, and financial data management capabilities.

## 🏗️ Architecture Overview

### Core Technologies
- **Runtime**: Node.js with TypeScript (ES2022, NodeNext modules)
- **Framework**: Express.js with comprehensive middleware stack
- **Database**: MySQL with Sequelize ORM (multiple database connections)
- **Authentication**: JWT-based with secure session management
- **Real-time**: Socket.IO for live messaging and notifications
- **Caching**: Redis for session storage and performance optimization
- **Testing**: Jest with SWC transformer
- **Logging**: Winston with daily log rotation

### Key Features
- 🔐 **Enterprise Authentication**: JWT tokens with device fingerprinting and session management
- 💬 **Real-time Messaging**: WhatsApp integration and internal messaging system
- 📊 **Financial Analytics**: APBN budget monitoring and realization tracking
- 🔔 **Notification System**: Real-time notifications with Socket.IO
- 📈 **Dashboard Analytics**: Comprehensive financial reporting and visualization
- 🛡️ **Security**: CSRF protection, rate limiting, input validation, and audit logging
- 🚀 **Performance**: Redis caching, query optimization, and response compression
- 📱 **WhatsApp Integration**: Message sending and media handling capabilities

## 📁 Project Structure

```
src/
├── app.ts                    # Express app configuration and middleware setup
├── server.ts                 # Server initialization and startup logic
├── config/                   # Configuration files
│   ├── auth.ts              # Authentication configuration
│   ├── database.ts          # Database connection settings
│   ├── logger.ts            # Winston logging configuration
│   ├── security.ts          # Security middleware (Helmet, CSP)
│   ├── sequelize.ts         # Sequelize ORM configuration
│   └── sessionConfig.ts     # Session management settings
├── controllers/             # Request handlers and business logic
│   ├── auth.controller.ts   # Authentication endpoints
│   ├── dashboard.controller.ts # Financial dashboard data
│   ├── analytics.controller.ts # User analytics and reporting
│   ├── messaging.controller.ts # Messaging system
│   └── notification.controller.ts # Notification management
├── middleware/              # Express middleware
│   ├── auth.ts             # JWT authentication middleware
│   ├── errorHandler.ts     # Global error handling
│   ├── rateLimitMiddleware.ts # Rate limiting
│   └── cacheMiddleware.ts  # Response caching
├── models/                 # Sequelize models
│   ├── User.ts            # User model with roles and permissions
│   ├── Session.ts         # Session management
│   ├── Message.ts         # Messaging system
│   ├── Conversation.ts    # Conversation management
│   └── Notification.ts    # Notification system
├── services/              # Business logic services
│   ├── sessionService.ts  # Session management
│   ├── whatsappService.ts # WhatsApp integration
│   ├── redisCache.ts     # Redis caching service
│   └── messaging/        # Messaging services
├── routes/               # API route definitions
│   ├── authRoutes.ts    # Authentication routes
│   ├── dashboardRoutes.ts # Dashboard API
│   ├── messagingRoutes.ts # Messaging API
│   └── analyticsRoutes.ts # Analytics API
├── socket/              # Socket.IO implementation
│   ├── socket.handlers.ts # Socket initialization
│   ├── core/           # Core socket functionality
│   └── handlers/       # Specialized socket handlers
├── utils/              # Utility functions
│   ├── jwt.ts         # JWT token management
│   ├── password.ts    # Password hashing utilities
│   ├── deviceFingerprint.ts # Device identification
│   └── responseHelpers.ts # Standardized API responses
├── validators/        # Input validation
├── domains/          # Domain-driven design modules
│   ├── messaging/   # Messaging domain
│   └── socket/      # Socket domain
└── types/           # TypeScript type definitions
```

## 🚀 Getting Started

### Prerequisites
- Node.js 18+ with npm
- MySQL 8.0+
- Redis 6.0+
- PowerShell (for Windows monitoring scripts)

### Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd sintesa-backend
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Environment Configuration**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

4. **Database Setup**
   - Create MySQL databases: `v3_next`, `monev2025`, `tkd25`
   - Configure database connections in `.env`
   - Run migrations: `npm run migrate`

5. **Redis Setup**
   - Install and start Redis server
   - Configure Redis connection in `.env`

### Development

```bash
# Start development server with hot reload
npm run dev

# Start with error monitoring
npm run dev:monitored

# Build TypeScript
npm run build

# Run tests
npm test

# Run specific test suites
npm run test:auth
npm run test:domains
npm run test:security
```

### Production

```bash
# Build the application
npm run build

# Start production server
npm start

# Start with monitoring
npm run start:monitored
```

## 🔧 Configuration

### Environment Variables

#### Server Configuration
```env
PORT=88                    # Server port
NODE_ENV=production       # Environment mode
API_PREFIX=/api/v1        # API route prefix
```

#### Database Configuration
```env
# Primary Database
DB_HOST=localhost
DB_PORT=3306
DB_NAME=v3_next
DB_USER=username
DB_PASSWORD=password

# Monitoring Database
MONEV_DB_HOST=localhost
MONEV_DB_NAME=monev2025

# TKD Database
TKD25_DB_HOST=localhost
TKD25_DB_NAME=tkd25
```

#### Authentication & Security
```env
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=24h
JWT_REFRESH_SECRET=refresh-secret
SESSION_SECRET=session-secret
```

#### External Services
```env
REDIS_URL=redis://localhost:6379
FRONTEND_URL=http://localhost:3000
CORS_ALLOWLIST=http://localhost:3000
```

## 🔐 Authentication System

### Features
- **JWT-based Authentication**: Secure token-based authentication
- **Device Fingerprinting**: Prevents session hijacking across devices
- **Single Session Enforcement**: One active session per user
- **Automatic Token Refresh**: Background token renewal
- **Session Timeout Management**: Configurable inactivity and absolute timeouts
- **Rate Limiting**: Protection against brute force attacks

### User Roles
- `super_admin`: Full system access
- `co_admin`: Administrative privileges
- `kantor_pusat`: Central office access
- `kanwil_djpb`: Regional office access
- `kppn`: Local office access
- `lainnya`: General user access

### API Endpoints
```
POST /api/v1/auth/login          # User login
POST /api/v1/auth/logout         # User logout
POST /api/v1/auth/refresh        # Token refresh
GET  /api/v1/auth/me            # Current user info
GET  /api/v1/auth/verify        # Token verification
```

## 💬 Messaging System

### Features
- **Real-time Messaging**: Socket.IO-based instant messaging
- **WhatsApp Integration**: Send messages and media via WhatsApp Web
- **Message Status Tracking**: Delivery and read receipts
- **Conversation Management**: Organized message threads
- **File Attachments**: Support for media messages
- **Message Deduplication**: Prevents duplicate messages

### WhatsApp Integration
```typescript
// Send text message
await sendTextMessage(phoneNumber, message);

// Send media message
await sendBufferAsMedia({
  phone: phoneNumber,
  buffer: fileBuffer,
  mimetype: 'image/jpeg',
  filename: 'image.jpg',
  caption: 'Optional caption'
});
```

## 📊 Dashboard & Analytics

### Financial Dashboard
- **Quick Statistics**: APBN budget overview
- **Realization Tracking**: Budget vs actual spending
- **Expense Analysis**: Breakdown by expense types
- **Ministry Comparison**: Top performing ministries
- **Monthly Trends**: Time-series analysis

### User Analytics
- **Login Statistics**: User activity tracking
- **Menu Usage**: Feature utilization metrics
- **Session Analytics**: User behavior insights

### API Endpoints
```
GET /api/v1/dashboard/quick-stats              # Budget overview
GET /api/v1/dashboard/realisasi-per-jenis      # Expense breakdown
GET /api/v1/dashboard/tren-bulanan             # Monthly trends
GET /api/v1/analytics/login-stats              # Login analytics
GET /api/v1/analytics/menu-usage               # Feature usage
```

## 🔔 Notification System

### Features
- **Real-time Notifications**: Instant delivery via Socket.IO
- **Multi-recipient Support**: Broadcast to multiple users
- **Read Status Tracking**: Track notification acknowledgments
- **Priority Levels**: Different notification priorities
- **Persistent Storage**: Database-backed notification history

### Socket Events
```javascript
// Client-side Socket.IO events
socket.on('notification:new', (notification) => {
  // Handle new notification
});

socket.on('message:received', (message) => {
  // Handle new message
});

socket.on('session:expired', (data) => {
  // Handle session expiration
});
```

## 🛡️ Security Features

### Authentication Security
- **JWT Token Security**: Signed tokens with expiration
- **Device Fingerprinting**: Hardware-based session binding
- **Session Invalidation**: Immediate logout on security events
- **Rate Limiting**: Brute force protection
- **CSRF Protection**: Cross-site request forgery prevention

### Data Protection
- **Input Validation**: Comprehensive request validation
- **SQL Injection Prevention**: Parameterized queries
- **XSS Protection**: Content Security Policy headers
- **Secure Headers**: Helmet.js security headers
- **Audit Logging**: Security event tracking

### Network Security
- **CORS Configuration**: Controlled cross-origin access
- **HTTPS Enforcement**: Secure transport in production
- **Cookie Security**: HttpOnly and Secure flags
- **IP-based Restrictions**: Geographic access control

## 🚀 Performance Optimization

### Caching Strategy
- **Redis Caching**: Session and data caching
- **Response Caching**: HTTP response optimization
- **Database Query Caching**: Reduced database load
- **Cache Invalidation**: Smart cache management

### Database Optimization
- **Connection Pooling**: Efficient database connections
- **Query Optimization**: Indexed queries and joins
- **Transaction Management**: ACID compliance
- **Read Replicas**: Scalable read operations

### Response Optimization
- **Compression**: Gzip response compression
- **ETag Support**: Conditional request handling
- **Pagination**: Large dataset handling
- **Field Selection**: Minimal data transfer

## 🧪 Testing

### Test Structure
```bash
# Unit Tests
npm run test:unit

# Integration Tests
npm run test:integration

# End-to-End Tests
npm run test:e2e

# Security Tests
npm run test:security

# Coverage Report
npm run test:coverage
```

### Test Configuration
- **Jest Framework**: Modern testing framework
- **SWC Transformer**: Fast TypeScript compilation
- **Supertest**: HTTP endpoint testing
- **Test Database**: Isolated test environment
- **Mock Services**: External service mocking

## 📊 Monitoring & Logging

### Logging System
- **Winston Logger**: Structured logging
- **Daily Rotation**: Automatic log rotation
- **Multiple Transports**: Console and file logging
- **Log Levels**: Configurable verbosity
- **Request Correlation**: Request ID tracking

### Error Monitoring
```powershell
# Start error monitoring
.\scripts\monitor-errors.ps1

# Monitor with custom settings
.\scripts\monitor-errors.ps1 -Interval 30 -AlertThreshold 5
```

### Health Checks
```
GET /health          # Basic health check
GET /healthz         # Liveness probe
GET /readyz          # Readiness probe (DB + Redis)
```

## 🔄 Database Schema

### Core Tables
- **users**: User accounts and profiles
- **sessions**: Active user sessions
- **messages**: Messaging system data
- **conversations**: Message threads
- **notifications**: System notifications
- **user_login_history**: Authentication audit trail
- **menu_usage**: Feature usage analytics

### Financial Data Tables
- **pagu_real_detail_harian_dipa_apbn_2025**: Budget and realization data
- **t_dept_2025**: Ministry/department reference
- **t_program_2025**: Program reference data
- **t_fungsi_2025**: Function classification

## 🚀 Deployment

### Docker Support
```dockerfile
# Build image
docker build -t sintesa-backend .

# Run container
docker run -p 88:88 sintesa-backend
```

### Production Checklist
- [ ] Environment variables configured
- [ ] Database migrations applied
- [ ] Redis server running
- [ ] SSL certificates installed
- [ ] Monitoring configured
- [ ] Backup strategy implemented
- [ ] Log rotation configured

## 🤝 API Documentation

### Response Format
```json
{
  "success": true,
  "data": {},
  "message": "Operation successful",
  "timestamp": "2025-01-01T00:00:00.000Z"
}
```

### Error Response
```json
{
  "success": false,
  "message": "Error description",
  "error": {
    "code": "ERROR_CODE",
    "details": {}
  }
}
```

### Authentication Headers
```http
Authorization: Bearer <jwt-token>
X-CSRF-Token: <csrf-token>
Content-Type: application/json
```

## 📝 Development Guidelines

### Code Style
- **TypeScript**: Strict type checking enabled
- **ESLint**: Code linting and formatting
- **Prettier**: Code formatting
- **Conventional Commits**: Standardized commit messages

### Best Practices
- **Error Handling**: Comprehensive error management
- **Input Validation**: All inputs validated
- **Security First**: Security considerations in all features
- **Performance**: Optimized database queries and caching
- **Testing**: High test coverage requirements
- **Documentation**: Inline code documentation

## 🔧 Troubleshooting

### Common Issues

#### Database Connection
```bash
# Check database connectivity
npm run migrate

# Verify database structure
mysql -u username -p database_name
```

#### Redis Connection
```bash
# Test Redis connection
redis-cli ping

# Check Redis configuration
redis-cli config get "*"
```

#### Authentication Issues
```bash
# Clear Redis cache
redis-cli flushall

# Regenerate JWT secrets
# Update JWT_SECRET in .env
```

### Debug Mode
```bash
# Enable debug logging
LOG_LEVEL=debug npm run dev

# Enable SQL query logging
DB_LOGGING=true npm run dev
```

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 👥 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests for new functionality
5. Ensure all tests pass
6. Submit a pull request

## 📞 Support

For support and questions:
- Create an issue in the repository
- Contact the development team
- Check the documentation and troubleshooting guide

---

**Sintesa Backend** - A comprehensive financial management system backend built with modern Node.js technologies.