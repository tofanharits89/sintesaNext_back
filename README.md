# Sintesa Backend API

A robust Node.js backend API with JWT authentication, real-time messaging via Socket.IO, and comprehensive logging.

## Features

- 🔐 **JWT Authentication**: Secure token-based authentication with access and refresh tokens
- 👥 **RBAC (Role-Based Access Control)**: Fine-grained permissions system
- 📊 **Winston Logging**: Comprehensive logging with daily rotation
- ⚡ **Socket.IO**: Real-time WebSocket communication
- 🛡️ **Security**: Helmet, CORS, rate limiting, and password hashing
- 📝 **RESTful API**: Clean and organized API structure
- 🚀 **ES6 Modules**: Modern JavaScript with import/export syntax
- 💬 **Real-time Messaging**: Complete messaging system with conversations
- 🗄️ **MySQL Database**: Sequelize ORM for database operations

## Tech Stack

- **Node.js**: JavaScript runtime
- **Express.js**: Web framework
- **JWT**: JSON Web Tokens for authentication
- **Socket.IO**: Real-time bidirectional communication
- **Winston**: Logging library
- **Bcrypt**: Password hashing
- **Helmet**: Security headers
- **CORS**: Cross-Origin Resource Sharing
- **Rate Limiting**: API request throttling
- **MySQL**: Database with Sequelize ORM

## Prerequisites

- Node.js (v18 or higher)
- npm, yarn, or pnpm
- MySQL database
- Running Sintesa Frontend (optional, for full functionality)

## Installation

1. **Clone and navigate to the backend directory:**

   ```bash
   git clone <repository-url>
   cd sintesa-backend
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Set up environment variables:**

   ```bash
   cp .env.example .env
   ```

   Edit `.env` with your configuration:

   ```env
   PORT=88
   DB_HOST=localhost
   DB_NAME=v3_next
   DB_USER=root
   DB_PASSWORD=your-password
   JWT_SECRET=your-super-secure-secret
   FRONTEND_URL=http://localhost:3000
   ```

4. **Set up the database:**

   - Create a MySQL database
   - Run migrations (if available)
   - Initialize with sample data (optional)

5. **Start the development server:**
   ```bash
   npm run dev
   ```

The server will start on [http://localhost:88](http://localhost:88)

**Production mode:**

```bash
npm start
```

## API Endpoints

### Authentication

- `POST /api/v1/auth/login` - User login
- `POST /api/v1/auth/logout` - User logout
- `POST /api/v1/auth/refresh-token` - Refresh access token
- `GET /api/v1/auth/me` - Get current user info
- `GET /api/v1/auth/verify` - Verify token validity

### Users

- `GET /api/v1/users` - Get all users (requires permission)
- `GET /api/v1/users/:id` - Get user by ID
- `POST /api/v1/users` - Create new user
- `PUT /api/v1/users/:id` - Update user
- `DELETE /api/v1/users/:id` - Delete user
- `GET /api/v1/users/profile/me` - Get own profile
- `PUT /api/v1/users/profile/me` - Update own profile

### Health Check

- `GET /health` - Server health status

## User Roles and Permissions

### Super Admin (X)

- Full system access
- User management (CRUD)
- System settings
- All data access

### Co-Admin (0)

- User management (CRUD)
- All data access
- Limited system settings

### Kantor Pusat (1)

- View all dashboard data
- No user management
- Profile management

### Kanwil DJPb (2)

- View own kanwil data
- Limited dashboard access
- Profile management

### KPPN (3)

- View own KPPN data
- Limited dashboard access
- Profile management

### User Lainnya (4)

- Basic profile access
- Minimal permissions

## Test Accounts

| Username    | Password | Role         |
| ----------- | -------- | ------------ |
| superadmin  | admin123 | Super Admin  |
| coadmin     | admin123 | Co-Admin     |
| kantorpusat | user123  | Kantor Pusat |
| kanwil      | user123  | Kanwil DJPb  |
| kppn        | user123  | KPPN         |
| user        | user123  | User Lainnya |

## Socket.IO Events

### Client -> Server

- `users:get-online` - Get online users list
- `message:send` - Send a message
- `notification:create` - Create notification (admin only)
- `data:subscribe` - Subscribe to data updates
- `typing:start` - Start typing indicator
- `typing:stop` - Stop typing indicator

### Server -> Client

- `users:online` - Online users update
- `message:new` - New message received
- `notification:new` - New notification
- `data:update` - Real-time data update
- `typing:user` - User typing status

## Security Features

1. **JWT Authentication**

   - Access tokens (8 hours expiry)
   - Refresh tokens (7 days expiry)
   - Token rotation on refresh

2. **Password Security**

   - Bcrypt hashing with salt rounds
   - Password strength validation

3. **Rate Limiting**

   - 100 requests per 15 minutes per IP
   - Configurable via environment variables

4. **CORS Protection**

   - Whitelist allowed origins
   - Credentials support

5. **Security Headers**
   - Helmet.js for various security headers
   - XSS protection
   - Content Security Policy

## Logging

Logs are stored in the `logs` directory with daily rotation:

- `combined-YYYY-MM-DD.log` - All logs
- `error-YYYY-MM-DD.log` - Error logs only

Log levels:

- error (0)
- warn (1)
- info (2)
- http (3)
- debug (4)

## Project Structure

```
backend/
├── src/
│   ├── config/          # Configuration files
│   │   ├── database.js  # In-memory database
│   │   └── logger.js    # Winston logger config
│   ├── controllers/     # Route controllers
│   │   ├── authController.js
│   │   └── userController.js
│   ├── middleware/      # Express middleware
│   │   ├── auth.js      # Authentication
│   │   └── authorize.js # Authorization/RBAC
│   ├── routes/          # API routes
│   │   ├── authRoutes.js
│   │   └── userRoutes.js
│   ├── socket/          # Socket.IO handlers
│   │   └── socketHandlers.js
│   ├── utils/           # Utility functions
│   │   ├── initDatabase.js
│   │   ├── jwt-optimized.js
│   │   ├── password.js
│   │   └── rbac.js
│   └── server.js        # Main server file
├── .env                 # Environment variables
├── package.json         # Dependencies
└── README.md           # Documentation
```

## Environment Variables

```env
# Server
PORT=88
NODE_ENV=development

# Database (MySQL)
DB_HOST=localhost
DB_PORT=3399
DB_NAME=v3_next
DB_USER=root
DB_PASSWORD=<your-password>
DB_DIALECT=mysql

# (Optional) Additional databases
MONEV_DB_HOST=localhost
MONEV_DB_PORT=3399
MONEV_DB_NAME=monev2025
MONEV_DB_USER=root
MONEV_DB_PASSWORD=<your-password>
MONEV_DB_DIALECT=mysql

TKD25_DB_HOST=localhost
TKD25_DB_PORT=3399
TKD25_DB_NAME=tkd25
TKD25_DB_USER=root
TKD25_DB_PASSWORD=<your-password>
TKD25_DB_DIALECT=mysql

# JWT
JWT_SECRET=<secure-secret>
JWT_EXPIRES_IN=8h
JWT_REFRESH_SECRET=<secure-refresh-secret>
JWT_REFRESH_EXPIRES_IN=7d
JWT_ISSUER=sintesa-backend
JWT_AUDIENCE=sintesa-frontend

# CORS
FRONTEND_URL=http://localhost:3000
FRONTEND_URL_ALT=http://localhost:3001

# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100

# Logging
LOG_LEVEL=info
LOG_DIR=logs

# Socket.IO
SOCKET_IO_PATH=/socket.io

# API
API_PREFIX=/api/v1
```

## Scripts

- `npm run dev` - Start dev server (tsx watch src/server.ts)
- `npm start` - Start server (node dist/server.js)
- `npm run build` - TypeScript build
- `npm run typecheck` - TypeScript type checking
- `npm run lint` - ESLint for src/

Testing
- `npm test` - Run Jest (ESM via --experimental-vm-modules)
- `npm run test:auth` - Test only auth/ folder
- `npm run test:unit` - Saved Query unit tests
- `npm run test:integration` - Saved Query integration tests
- `npm run test:e2e` - Saved Query E2E tests
- `npm run test:saved-queries` - All Saved Query tests
- `npm run test:coverage` - Coverage for Saved Query tests

Data/scripts
- `npm run fetch-admin-data` - Fetch Indonesia admin data
- `npm run build-wilayah` - Transform wilayah data
- `npm run migrate:saved-queries` - Run saved queries migration
- `npm run migrate:saved-queries:scope` - Run scope migration (005)
- `npm run seed:saved-queries` - Seed data
- `npm run migrate:backfill:last-message-at:dry` - Backfill dry-run
- `npm run migrate:backfill:last-message-at` - Backfill commit

## Ports

- API server: 88 by default (override with `PORT` in .env)

## Development

1. Run in development mode with auto-reload:

```bash
npm run dev
```

2. Check code quality:

```bash
npm run lint
```

3. Run tests:

```bash
npm test
```

## Production Deployment

1. Set `NODE_ENV=production`
2. Use a process manager like PM2
3. Set up reverse proxy (Nginx/Apache)
4. Configure SSL/TLS certificates
5. Set strong JWT secrets
6. Configure proper CORS origins
7. Set up log monitoring

## Troubleshooting

### Port already in use

Change the PORT in `.env` file or kill the process using the port.

### CORS errors

Add your frontend URL to the allowed origins in `server.js`.

### JWT errors

Ensure JWT_SECRET is set and consistent across server restarts.

### Socket.IO connection issues

Check that the client is using the correct WebSocket path and authentication token.

## License

MIT

## Support

For issues or questions, please contact the development team.
