# Performance Fix Implementation Checklist

## ✅ COMPLETED

- [x] Added query timeout (30 seconds) in tayangDispensasi controller
- [x] Separated data query and count query execution (no blocking)
- [x] Added performance logging with timestamps
- [x] Increased connection pool: min 5 → max 30 (from 2 → 10)
- [x] Added pool eviction and validation
- [x] Created database index creation script

## 🔄 NEXT STEPS - EXECUTE IN ORDER

### 1. UPDATE Environment Variables

Location: `c:\sintesaNext\backendNEx\.env`

Add/Update these variables:

```
DB_POOL_MIN=5
DB_POOL_MAX=30
DB_ACQUIRE_TIMEOUT=30000
DB_IDLE_TIMEOUT=10000
NODE_OPTIONS=--max-old-space-size=2048
```

### 2. Execute Database Indexes

Location: `c:\sintesaNext\backendNEx\sql\dispensasi_indexes.sql`

Run on PostgreSQL database (laporan_2023 schema):

```sql
-- Run as database admin
PSQL -U postgres -d laporan_2023 -f dispensasi_indexes.sql
```

Or execute via your database client:

- Copy contents of dispensasi_indexes.sql
- Paste into PostgreSQL query editor
- Execute

### 3. Rebuild Backend

```bash
cd c:\sintesaNext\backendNEx
npm run build
# or
pnpm build
```

### 4. Restart Node Server

```bash
# Kill existing process
taskkill /PID <pid> /F

# Restart backend
npm start
# or
pnpm start
```

### 5. Test Performance

Run queries and monitor:

- Response times should drop from 20-57s to <5s
- Memory usage should normalize to 70-80%
- CPU usage should drop to <50%

Test endpoints:

```bash
# Example dispensasi query
curl "http://localhost:88/api/v1/dispensasi/U0VMRUNUIEBGRO..." \
  -H "Content-Type: application/json"
```

### 6. Monitor System

Check logs for:

- Query execution times
- Connection pool utilization
- Any timeout errors
- Memory heap usage

## 🔧 ADDITIONAL OPTIMIZATION OPTIONS

### If still slow after above:

1. Add Redis caching layer for frequently accessed queries
2. Implement query result pagination limits (max 10,000 rows)
3. Break large queries into smaller chunks
4. Use database connection pooler (PgBouncer) if many concurrent connections

### If still high memory:

1. Profile heap usage: `node --prof app.js`
2. Check for memory leaks in socket.io connections
3. Verify event listeners are properly removed
4. Monitor garbage collection: `node --trace-gc app.js`

## 📊 Performance Targets

- Query response time: < 5 seconds
- Memory usage: 70-80% (< 90%)
- CPU usage: 30-50% (< 80%)
- Connection pool utilization: 5-20 connections
- No ECONNRESET errors

## 📝 CRITICAL FILES MODIFIED

1. `c:\sintesaNext\backendNEx\src\modules\dispensasi\controllers\dispensasi-kppn.ts` - tayangDispensasi function (timeout + logging)
2. `c:\sintesaNext\backendNEx\src\config\index.ts` - Connection pool configuration
3. NEW: `c:\sintesaNext\backendNEx\sql\dispensasi_indexes.sql` - Database indexes
4. NEW: `c:\sintesaNext\backendNEx\.env.optimization` - Environment variable reference
