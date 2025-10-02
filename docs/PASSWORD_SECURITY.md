# Password Security Guide

## Overview

This application implements comprehensive password security measures to protect user accounts from common attacks and compromised credentials.

---

## Password Requirements

### Minimum Requirements (All Required)

- ✅ **Length**: At least 12 characters
- ✅ **Uppercase**: At least one uppercase letter (A-Z)
- ✅ **Lowercase**: At least one lowercase letter (a-z)
- ✅ **Number**: At least one digit (0-9)
- ✅ **Special Character**: At least one special character (!@#$%^&*()_+-=[]{}...)

### Additional Security Checks

- ❌ **No Common Patterns**: Sequential characters (123, abc), repeated characters (aaa, 111)
- ❌ **No Common Words**: password, admin, qwerty, letmein, etc.
- ❌ **Not Breached**: Cannot be found in >100 data breaches
- ❌ **No Reuse**: Cannot reuse last 5 passwords

---

## Password Strength Scoring

Passwords are scored from 0-100:

| Score | Strength | Status |
|-------|----------|--------|
| 0-40 | Weak | ❌ Rejected |
| 41-70 | Moderate | ⚠️ Accepted with warnings |
| 71-100 | Strong | ✅ Accepted |

**Bonus Points:**
- +10 for passwords ≥16 characters
- +10 for passwords ≥20 characters

**Penalties:**
- -20 for common patterns or words

---

## Breach Detection

### How It Works

1. Password is hashed using SHA-1
2. First 5 characters of hash are sent to Have I Been Pwned API
3. API returns all matching hash suffixes
4. Local comparison determines if password is breached

### Privacy Protection

- **k-anonymity model**: Only 5 characters of hash are sent
- **No password transmitted**: Original password never leaves the server
- **Fail-safe**: If API is unavailable, validation continues

### Breach Thresholds

- **>100 breaches**: Password is rejected
- **1-100 breaches**: Warning issued but password accepted
- **0 breaches**: Password accepted

---

## Password History

### Purpose

Prevents users from cycling through passwords by reusing old ones.

### Implementation

- Stores last 5 password hashes per user
- Automatic cleanup of older entries
- Cascade delete when user is deleted

### Storage

- Table: `password_history`
- Per user: ~1.3KB (5 entries × 255 bytes)
- Indexed for performance

---

## API Integration

### Creating a User

```typescript
POST /api/v1/users
{
  "username": "john.doe",
  "password": "MyStr0ng!P@ssw0rd2025",
  "name": "John Doe",
  "email": "john@example.com",
  "role": "user"
}
```

**Success Response:**
```json
{
  "success": true,
  "data": {
    "id": 123,
    "username": "john.doe",
    "name": "John Doe",
    ...
  },
  "message": "User created successfully"
}
```

**Error Response:**
```json
{
  "success": false,
  "error": {
    "message": "Password does not meet security requirements",
    "code": "VALIDATION_ERROR",
    "details": [
      "Password must contain at least one special character",
      "This password has been exposed in 5,234 data breaches and cannot be used"
    ],
    "warnings": [],
    "strength": 40
  }
}
```

### Updating Password

```typescript
PUT /api/v1/users/:id
{
  "password": "NewStr0ng!P@ssw0rd2025"
}
```

Same validation applies. Additionally checks password history.

---

## Frontend Integration

### Password Strength Meter

```typescript
interface PasswordStrength {
  strength: number; // 0-100
  label: string; // 'Weak', 'Moderate', 'Strong'
  color: string; // 'red', 'orange', 'green'
}

const getPasswordStrength = (strength: number): PasswordStrength => {
  if (strength < 40) {
    return { strength, label: 'Weak', color: 'red' };
  }
  if (strength < 70) {
    return { strength, label: 'Moderate', color: 'orange' };
  }
  return { strength, label: 'Strong', color: 'green' };
};
```

### Real-time Validation

```typescript
const validatePassword = (password: string) => {
  const checks = {
    length: password.length >= 12,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password),
  };
  
  return checks;
};
```

### Example UI Component

```tsx
<PasswordInput
  value={password}
  onChange={setPassword}
  requirements={[
    { label: '12+ characters', met: password.length >= 12 },
    { label: 'Uppercase letter', met: /[A-Z]/.test(password) },
    { label: 'Lowercase letter', met: /[a-z]/.test(password) },
    { label: 'Number', met: /[0-9]/.test(password) },
    { label: 'Special character', met: /[!@#$%^&*]/.test(password) },
  ]}
  strength={calculateStrength(password)}
/>
```

---

## Testing

### Test Cases

#### 1. Weak Password (Rejected)
```
Input: "password123"
Expected: Rejected
Reason: Common word, no special character
```

#### 2. Breached Password (Rejected)
```
Input: "P@ssw0rd123!"
Expected: Rejected
Reason: Found in data breaches
```

#### 3. Sequential Pattern (Rejected)
```
Input: "Abc123!@#$%^"
Expected: Rejected
Reason: Sequential abc, 123
```

#### 4. Password Reuse (Rejected)
```
Input: <previous password>
Expected: Rejected
Reason: Used in last 5 passwords
```

#### 5. Strong Password (Accepted)
```
Input: "Xk9$mP2#vL8@qR5!"
Expected: Accepted
Reason: Meets all requirements
```

### Manual Testing

```bash
# Test password validation
curl -X POST http://localhost:5000/api/v1/users \
  -H "Content-Type: application/json" \
  -d '{
    "username": "testuser",
    "password": "TestPassword123!",
    "name": "Test User",
    "email": "test@example.com",
    "role": "user"
  }'
```

---

## Performance

### Validation Times

| Check | Average Time | Notes |
|-------|--------------|-------|
| Strength validation | <1ms | Local regex checks |
| Pattern detection | <1ms | Local regex checks |
| Breach check | 100-300ms | External API call |
| History check | <10ms | Database query (indexed) |
| **Total** | **~100-310ms** | Acceptable for user creation |

### Optimization

- Breach check is async and non-blocking
- History check uses indexed queries
- Fail-safe: If external API fails, validation continues

---

## Configuration

### Environment Variables

```bash
# Optional: Disable breach checking (not recommended)
PASSWORD_BREACH_CHECK_ENABLED=true

# Optional: Adjust history limit
PASSWORD_HISTORY_LIMIT=5

# Optional: Adjust breach threshold
PASSWORD_BREACH_THRESHOLD=100
```

### Code Configuration

Edit `backendNEx/src/utils/password.ts`:

```typescript
// Adjust minimum length
const minLength = 12;

// Adjust history limit
const historyLimit = 5;

// Adjust breach threshold
const breachThreshold = 100;
```

---

## Database Migration

### Run Migration

```bash
cd backendNEx
npm run migrate
```

### Migration Details

Creates `password_history` table:
```sql
CREATE TABLE password_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_password_history_user_created (user_id, created_at)
);
```

---

## Monitoring

### Logs

```typescript
// Password warnings
logger.warn(`Password warnings for user ${username}:`, warnings);

// Breach detection
logger.warn(`Password found in ${breachCount} data breaches`);

// History violations
logger.debug(`Password history updated for user: ${username}`);
```

### Metrics to Track

- Password strength distribution
- Breach detection hits
- Password reuse attempts
- Common pattern violations
- Average validation time

---

## Security Best Practices

### For Developers

1. ✅ **Never log passwords** - Even in debug mode
2. ✅ **Always hash passwords** - Use bcrypt with 12 rounds
3. ✅ **Validate on server** - Never trust client-side validation
4. ✅ **Use HTTPS** - Passwords must be transmitted securely
5. ✅ **Implement rate limiting** - Prevent brute force attacks

### For Users

1. ✅ **Use unique passwords** - Don't reuse across sites
2. ✅ **Use password manager** - Generate and store strong passwords
3. ✅ **Enable 2FA** - Add extra layer of security
4. ✅ **Change compromised passwords** - If notified of breach
5. ✅ **Avoid personal info** - Don't use names, birthdays, etc.

---

## Troubleshooting

### Issue: Breach check always fails

**Solution:** Check internet connectivity and HIBP API status
```bash
curl https://api.pwnedpasswords.com/range/21BD1
```

### Issue: Password history not working

**Solution:** Verify migration ran successfully
```bash
cd backendNEx
npm run migrate:status
```

### Issue: Validation too slow

**Solution:** Consider caching breach check results (with TTL)

---

## References

- [Have I Been Pwned API](https://haveibeenpwned.com/API/v3)
- [NIST Password Guidelines](https://pages.nist.gov/800-63-3/sp800-63b.html)
- [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [Troy Hunt's Blog](https://www.troyhunt.com/)

---

**Last Updated:** October 2, 2025
