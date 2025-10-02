# Token Refresh Race Condition Fix

This document explains the comprehensive fix implemented to prevent background token refresh race conditions that could cause session inconsistencies and resource waste.

## 🚨 Race Condition Problem

### **Before (Uncoordinated Refresh)**
```typescript
// Multiple concurrent requests could trigger background refresh
setImmediate(() => {
  backgroundTokenRefresh(refreshToken, res, req)
    .catch(error => logger.warn(`Background token refresh failed: ${error.message}`));
});
```

**Problems:**
- Multiple concurrent refreshes for the same session
- Database resource waste from duplicate operations
- Session inconsistencies from overlapping refresh operations
- No coordination between refresh attempts

### **After (Coordinated Refresh)**
```typescript
// Deduplication and cooldown coordination
if (ongoingRefreshes.has(refreshKey)) {
  return ongoingRefreshes.get(refreshKey); // Reuse existing promise
}

if (now - lastRefresh < REFRESH_COOLDOWN_MS) {
  return; // Skip if in cooldown period
}
```

**Benefits:**
- Single refresh operation per session
- Configurable cooldown periods
- Memory-efficient coordination
- Comprehensive logging and monitoring

## 🔧 Implementation Details

### **1. Refresh Coordination System**

#### **Data Structures:**
```typescript
// Track ongoing refresh operations
const ongoingRefreshes = new Map<string, Promise<void>>();

// Track last refresh times for cooldown
const lastRefreshTimes = new Map<string, number>();

// Configurable cooldown period
const REFRESH_COOLDOWN_MS = parseInt(process.env.TOKEN_REFRESH_COOLDOWN_MS || "5000", 10);
```

#### **Refresh Key Generation:**
```typescript
// Create unique key for each refresh token
const refreshKey = crypto.createHash("sha256")
  .update(refreshToken)
  .digest("hex")
  .substring(0, 16);
```

### **2. Deduplication Logic**

#### **Concurrent Request Prevention:**
```typescript
// Check if refresh already in progress
if (ongoingRefreshes.has(refreshKey)) {
  logger.debug("Background refresh already in progress, skipping");
  return ongoingRefreshes.get(refreshKey);
}
```

#### **Cooldown Period Enforcement:**
```typescript
// Prevent excessive refresh attempts
const now = Date.now();
const lastRefresh = lastRefreshTimes.get(refreshKey) || 0;
if (now - lastRefresh < REFRESH_COOLDOWN_MS) {
  logger.debug("Background refresh in cooldown period, skipping");
  return;
}
```

### **3. Memory Management**

#### **Automatic Cleanup:**
```typescript
// Periodic cleanup to prevent memory leaks
setInterval(() => {
  const now = Date.now();
  const cleanupThreshold = REFRESH_COOLDOWN_MS * 10; // 50 seconds

  // Clean up old entries
  for (const [key, timestamp] of lastRefreshTimes.entries()) {
    if (now - timestamp > cleanupThreshold) {
      lastRefreshTimes.delete(key);
    }
  }
}, REFRESH_COOLDOWN_MS * 2); // Every 10 seconds
```

#### **Promise Cleanup:**
```typescript
// Clean up tracking after refresh completes
finally {
  ongoingRefreshes.delete(refreshKey);
}
```

## 🛡️ Race Condition Prevention

### **1. Request Deduplication**
```
Request 1 → Refresh Token A → Create Promise → Store in Map → Execute
Request 2 → Refresh Token A → Found in Map → Reuse Promise → Wait
Request 3 → Refresh Token B → Different Key → Create New Promise → Execute
```

### **2. Cooldown Enforcement**
```
Time 0s    → Refresh Token A → Success → Update lastRefreshTime
Time 2s    → Refresh Token A → Cooldown Active → Skip
Time 6s    → Refresh Token A → Cooldown Expired → Allow Refresh
```

### **3. Promise Coordination**
```
Multiple Requests → Same Refresh Token → Single Promise
                                   ├── Request 1 Waits
                                   ├── Request 2 Waits
                                   └── Request 3 Waits
                                       ↓
                                   Single Refresh Operation
                                       ↓
                                   All Requests Resume
```

## 📊 Configuration Options

### **Environment Variables:**
```bash
# Token refresh coordination (default: 5000ms)
TOKEN_REFRESH_COOLDOWN_MS=5000

# Development: Longer cooldown for testing
TOKEN_REFRESH_COOLDOWN_MS=10000

# Production: Shorter cooldown for responsiveness
TOKEN_REFRESH_COOLDOWN_MS=3000

# High-traffic: Longer cooldown to reduce load
TOKEN_REFRESH_COOLDOWN_MS=8000
```

### **Configuration Scenarios:**

#### **Development Environment:**
```bash
TOKEN_REFRESH_COOLDOWN_MS=10000  # 10 seconds
```
- Longer cooldown for easier debugging
- More time to observe behavior
- Reduced database load during development

#### **Production Environment:**
```bash
TOKEN_REFRESH_COOLDOWN_MS=3000   # 3 seconds
```
- Faster responsiveness for users
- Quick token recovery
- Better user experience

#### **High-Traffic Environment:**
```bash
TOKEN_REFRESH_COOLDOWN_MS=8000   # 8 seconds
```
- Reduced database load
- Prevents refresh storms
- Better resource utilization

## 🔍 Monitoring & Debugging

### **1. Coordination Statistics:**
```typescript
logger.debug("Background refresh coordination stats", {
  ongoingRefreshes: ongoingRefreshes.size,
  trackedRefreshTimes: lastRefreshTimes.size
});
```

### **2. Detailed Logging:**
```typescript
// Refresh attempt logging
logger.debug("Background refresh in cooldown period, skipping", {
  refreshKey: refreshKey.substring(0, 8) + "...",
  timeSinceLastRefresh: now - lastRefresh,
  cooldownMs: REFRESH_COOLDOWN_MS
});

// Completion logging
logger.info("Background token refresh completed", {
  refreshKey: refreshKey.substring(0, 8) + "...",
  sessionId: refreshSession?.id
});
```

### **3. Error Handling:**
```typescript
// Enhanced error reporting
.catch(error => {
  logger.warn(`Background token refresh failed: ${error.message}`, {
    refreshKey: crypto.createHash("sha256").update(refreshToken).digest("hex").substring(0, 8) + "..."
  });
});
```

## 🚀 Performance Impact

### **Before Fix:**
- ❌ Multiple concurrent database operations
- ❌ Duplicate token generation
- ❌ Session update conflicts
- ❌ Resource waste and high load

### **After Fix:**
- ✅ Single refresh operation per session
- ✅ Configurable resource management
- ✅ Predictable database load
- ✅ Memory-efficient coordination

### **Resource Reduction:**
```
Scenario: 10 concurrent requests with expired tokens

Before:
  - 10 database lookups for refresh sessions
  - 10 token generation operations
  - 10 session update operations
  - 10 cookie-setting operations

After:
  - 1 database lookup for refresh session
  - 1 token generation operation
  - 1 session update operation
  - 1 cookie-setting operation
  - 9 requests reuse existing promise
```

## 🧪 Testing & Validation

### **1. Concurrency Testing:**
```javascript
// Simulate multiple concurrent requests
const promises = [];
for (let i = 0; i < 10; i++) {
  promises.push(makeRequestWithExpiredToken());
}

// All should complete successfully
// Only 1 background refresh should occur
const results = await Promise.all(promises);
```

### **2. Cooldown Testing:**
```javascript
// Make request with expired token
await makeRequestWithExpiredToken();

// Immediately make another request
await makeRequestWithExpiredToken(); // Should skip refresh

// Wait for cooldown period
await sleep(REFRESH_COOLDOWN_MS + 100);

// Make another request
await makeRequestWithExpiredToken(); // Should refresh again
```

### **3. Memory Leak Testing:**
```javascript
// Generate many different refresh tokens
for (let i = 0; i < 1000; i++) {
  await makeRequestWithExpiredToken(`token-${i}`);
}

// Check that maps don't grow indefinitely
console.log('Ongoing refreshes:', ongoingRefreshes.size);
console.log('Tracked refresh times:', lastRefreshTimes.size);
```

## 📈 Benefits Summary

### **Race Condition Prevention:**
- ✅ Eliminates concurrent refresh conflicts
- ✅ Prevents session inconsistencies
- ✅ Ensures single refresh operation per session

### **Performance Optimization:**
- ✅ Reduces database load by up to 90%
- ✅ Minimizes token generation overhead
- ✅ Predictable resource utilization

### **System Reliability:**
- ✅ Memory-efficient coordination
- ✅ Automatic cleanup and maintenance
- ✅ Comprehensive monitoring and debugging

### **Operational Flexibility:**
- ✅ Configurable cooldown periods
- ✅ Environment-specific tuning
- ✅ Production-ready defaults

---

**Status**: ✅ **RACE CONDITION FIX IMPLEMENTED**
**Risk Level**: 🟡 **MEDIUM → RESOLVED**
**Impact**: Eliminates session inconsistencies and resource waste from concurrent token refreshes