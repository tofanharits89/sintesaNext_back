# Enhanced Logging & Monitoring Guide

## Overview

Your backend now has enhanced logging and monitoring capabilities that help you track errors and system health **without needing external services like Sentry**.

### What's New ✨

- **Structured JSON logging** - Easy to parse and analyze
- **Global error handlers** - Catches unhandled errors automatically
- **Request correlation IDs** - Track requests across the system
- **Security event logging** - Monitor authentication failures
- **Performance tracking** - Detect slow operations
- **Real-time monitoring** - PowerShell dashboard
- **Admin API endpoints** - Query logs programmatically

---

## Features

### 1. **Enhanced Winston Logger** 📝

Located: `src/config/logger.ts`

#### New Capabilities:
- ✅ Structured JSON format in log files
- ✅ Full stack trace capture
- ✅ Automatic error metadata
- ✅ Global error handlers (unhandled rejections, uncaught exceptions)
- ✅ Graceful shutdown with log flushing

#### Usage in Your Code:

```typescript
import logger, { logError, logSecurityEvent, logSlowOperation } from './config/logger.js';

// Standard logging (unchanged)
logger.info('User logged in');
logger.error('Database connection failed');

// Enhanced error logging with context
logError(error, {
  userId: user.id,
  action: 'payment_processing',
  amount: 1000,
});

// Security events
logSecurityEvent('failed_login', {
  username: 'test',
  ip: req.ip,
  attempts: 3,
});

// Performance tracking
const start = Date.now();
// ... do something ...
const duration = Date.now() - start;
logSlowOperation('database_query', duration, {
  query: 'SELECT * FROM users',
});
```

---

### 2. **Request Correlation IDs** 🔗

Track individual requests through your entire system.

#### Setup (in `app.ts` or `server.ts`):

```typescript
import { requestLogger } from './config/logger.js';

// Add BEFORE your routes
app.use(requestLogger);
```

#### Usage in Route Handlers:

```typescript
app.get('/api/users', (req, res) => {
  // Use request-specific logger
  req.logger.info('Fetching users', { 
    userId: req.user.id,
  });
  
  // Request ID is automatically included in all logs
  // and returned in X-Request-ID response header
});
```

#### Benefits:
- Track user actions across multiple API calls
- Debug issues by searching for specific request ID
- Better troubleshooting in production

---

### 3. **Admin Monitoring API** 📊

Located: `src/routes/admin-monitoring.ts`

#### Setup (in `app.ts` or `server.ts`):

```typescript
import adminMonitoring from './routes/admin-monitoring.js';
import { authenticate, authorize } from './middleware/auth.js';

// Protect with admin authentication
app.use('/admin/monitoring', authenticate, authorize(['super_admin']), adminMonitoring);
```

#### Available Endpoints:

**Get Recent Errors:**
```http
GET /admin/monitoring/errors?limit=100
```

Response:
```json
{
  "success": true,
  "stats": {
    "total": 25,
    "lastHour": 5,
    "lastDay": 25,
    "byType": {
      "DatabaseError": 10,
      "ValidationError": 15
    }
  },
  "errors": [...]
}
```

**System Health:**
```http
GET /admin/monitoring/health
```

Response:
```json
{
  "success": true,
  "status": "healthy",
  "uptime": 86400,
  "errors": {
    "lastHour": 2,
    "lastDay": 15
  },
  "memory": {
    "used": 125,
    "total": 256,
    "unit": "MB"
  }
}
```

**Search Logs:**
```http
GET /admin/monitoring/search?q=authentication&limit=50
```

**Get All Logs:**
```http
GET /admin/monitoring/logs?level=error&limit=50
```

---

### 4. **PowerShell Monitoring Dashboard** 💻

Located: `scripts/monitor-errors.ps1`

#### Basic Usage:

```powershell
# Navigate to backend directory
cd D:\sint\backendNEx

# Run with defaults (check every 60 seconds)
.\scripts\monitor-errors.ps1

# Custom interval (check every 30 seconds)
.\scripts\monitor-errors.ps1 -Interval 30

# Custom alert threshold
.\scripts\monitor-errors.ps1 -AlertThreshold 5
```

#### Dashboard Display:

```
╔════════════════════════════════════════════════════════════════╗
║       SINTESA BACKEND - ERROR MONITORING DASHBOARD             ║
╚════════════════════════════════════════════════════════════════╝

Status:        ✓ HEALTHY
Uptime:        02:15:30
Monitoring:    D:\sint\backendNEx\logs\error-2025-10-01.log
Interval:      60 seconds
Threshold:     10 errors

─────────────────────────────────────────────────────────────────

✓ No errors detected

─────────────────────────────────────────────────────────────────

Press Ctrl+C to stop monitoring...
```

---

## Log Files

### Location:
```
D:\sint\backendNEx\logs\
├── error-2025-10-01.log      # Today's errors only
├── combined-2025-10-01.log   # All logs (info, warn, error)
├── error-2025-09-30.log.gz   # Compressed old logs
└── combined-2025-09-30.log.gz
```

### Format:
```json
{
  "message": "Database connection failed",
  "level": "error",
  "timestamp": "2025-10-01 10:00:00:123",
  "service": "sintesa-backend",
  "environment": "production",
  "version": "1.0.0",
  "metadata": {
    "stack": "Error: Connection timeout\n    at Database.connect (...)",
    "code": "ECONNREFUSED",
    "requestId": "req_1696147200123_abc123"
  }
}
```

---

## Quick Commands (PowerShell)

### View Today's Errors:
```powershell
Get-Content D:\sint\backendNEx\logs\error-$(Get-Date -Format "yyyy-MM-dd").log -Tail 50
```

### Count Errors by Hour:
```powershell
$errors = Get-Content D:\sint\backendNEx\logs\error-$(Get-Date -Format "yyyy-MM-dd").log | 
  ConvertFrom-Json

$errors | Group-Object { ([datetime]$_.timestamp).Hour } | 
  Select-Object Name, Count | 
  Sort-Object Name
```

### Search for Specific Error:
```powershell
Get-Content D:\sint\backendNEx\logs\combined-$(Get-Date -Format "yyyy-MM-dd").log | 
  Select-String "authentication" -Context 0,2
```

### Watch Errors in Real-time:
```powershell
Get-Content D:\sint\backendNEx\logs\error-$(Get-Date -Format "yyyy-MM-dd").log -Wait -Tail 10
```

---

## Configuration

### Environment Variables

Add to your `.env` file:

```env
# Logging configuration
LOG_LEVEL=info                          # debug, info, warn, error
SLOW_OPERATION_THRESHOLD_MS=1000        # Log operations slower than 1000ms
```

### Adjust in Code:

```typescript
// src/config/logger.ts

// Change log retention
maxFiles: "30d",  // Keep logs for 30 days instead of 14

// Change file size limits
maxSize: "50m",   // Larger files before rotation

// Add custom metadata
defaultMeta: {
  service: "sintesa-backend",
  version: process.env.APP_VERSION,
  region: "asia-southeast-1",
}
```

---

## Behavior Changes ✅

### What Changed:
1. **Log format** - Now JSON in files (easier parsing)
2. **More metadata** - Richer error context
3. **Global handlers** - Catches unhandled errors

### What DIDN'T Change:
- ✅ All existing `logger.info()` calls still work
- ✅ Console output unchanged in development
- ✅ No performance impact
- ✅ No breaking changes to your code
- ✅ Backward compatible with all existing logs

---

## Troubleshooting

### Problem: Log files too large

**Solution:**
Reduce retention period:
```typescript
// src/config/logger.ts
maxFiles: "7d",  // Keep only 7 days
```

### Problem: Too much logging

**Solution:**
Increase log level:
```env
LOG_LEVEL=warn  # Only warnings and errors
```

### Problem: Can't find logs

**Solution:**
Check logs directory exists:
```powershell
Test-Path D:\sint\backendNEx\logs
```

If missing, create it:
```powershell
New-Item -ItemType Directory -Path D:\sint\backendNEx\logs
```

---

## Best Practices 📚

### ✅ DO:
- Use request-specific logger: `req.logger.info()`
- Add context to errors: `logError(err, { userId, action })`
- Log security events: `logSecurityEvent('failed_login', details)`
- Monitor slow operations: `logSlowOperation()`

### ❌ DON'T:
- Log sensitive data (passwords, tokens)
- Log in tight loops (floods logs)
- Use `console.log()` in production
- Ignore error return values

---

## Next Steps

### When to Add Sentry:
- ✅ You have external users
- ✅ You get >50 errors/day
- ✅ You need automatic alerts
- ✅ You want error grouping/deduplication

### How to Add Later:
```bash
npm install @sentry/node

# Add to app.ts
import * as Sentry from '@sentry/node';

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV,
});
```

---

## Summary

You now have **production-grade error monitoring** without external dependencies:

✅ **Structured logging** - JSON format for easy parsing  
✅ **Global error handling** - Never miss an error  
✅ **Request tracking** - Follow requests through your system  
✅ **Real-time monitoring** - PowerShell dashboard  
✅ **Admin API** - Programmatic access to logs  
✅ **Zero breaking changes** - Backward compatible  

**Total setup time:** Already done! Just use it.  
**Cost:** FREE  
**Maintenance:** Minimal  

Happy monitoring! 🎉
