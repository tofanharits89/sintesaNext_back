# 📝 Environment Files Guide

## Current Environment Files

### ✅ Files to Keep

#### 1. `.env` (Not tracked in git)
**Purpose**: Default environment file for local development  
**Loaded by**: `dotenv.config()` in `src/app.ts`  
**Usage**: 
```bash
npm run dev  # Uses .env by default
```

#### 2. `.env.production` (Not tracked in git)
**Purpose**: Production environment with secure secrets  
**Loaded by**: Set `NODE_ENV=production` and dotenv loads this  
**Usage**:
```bash
NODE_ENV=production npm start
```

#### 3. `.env.example` (Tracked in git)
**Purpose**: Template for team members to create their own `.env`  
**Usage**: 
```bash
cp .env.example .env
# Then edit .env with your local values
```

#### 4. `.env.production.template` (Tracked in git)
**Purpose**: Template for production deployment  
**Usage**:
```bash
cp .env.production.template .env.production
# Then edit .env.production with secure values
```

#### 5. `.env.docker.example` (Tracked in git)
**Purpose**: Example for Docker-specific configuration  
**Usage**:
```bash
cp .env.docker.example .env
# For Docker development
```

---

## ❌ Files to Remove

### `.env.dev` - REDUNDANT
**Why remove**: 
- Was tracked in git (security issue - now fixed)
- Redundant with `.env` file
- No longer needed after security fixes

**Safe to delete**: Yes, it's not used by the application

---

## 🔄 How Environment Loading Works

### Development
```bash
npm run dev
# Loads: .env (default)
```

### Production
```bash
NODE_ENV=production npm start
# Loads: .env.production (if exists), falls back to .env
```

### Docker
```bash
docker-compose up
# Uses: env_file directive in docker-compose.yml
# Points to: backendNEx/.env
```

---

## 🎯 Best Practices

### For Local Development
1. Copy `.env.example` to `.env`
2. Update with your local database credentials
3. Never commit `.env` to git

### For Production
1. Copy `.env.production.template` to `.env.production`
2. Generate secure secrets: `node scripts/generate-secrets.js`
3. Update with production values
4. Never commit `.env.production` to git

### For Team Onboarding
1. New team member clones repo
2. Copies `.env.example` to `.env`
3. Updates with their local settings
4. Starts development

---

## 🔒 Security Rules

### ✅ Safe to Track in Git
- `.env.example` - Contains placeholders only
- `.env.production.template` - Contains placeholders only
- `.env.docker.example` - Contains placeholders only

### ❌ NEVER Track in Git
- `.env` - Contains real credentials
- `.env.production` - Contains production secrets
- `.env.local` - Contains local overrides
- `.env.dev` - Contains development credentials
- Any file with actual passwords/secrets

---

## 🧹 Cleanup Commands

### Remove Redundant Files
```bash
# Remove .env.dev (redundant)
rm .env.dev

# Verify it's not tracked
git status
```

### Verify Current Setup
```bash
# List all .env files
ls -la .env*

# Check which are tracked in git
git ls-files | grep .env
```

---

## 📚 Quick Reference

| File | Tracked in Git | Purpose | When to Use |
|------|----------------|---------|-------------|
| `.env` | ❌ No | Local development | `npm run dev` |
| `.env.production` | ❌ No | Production | `NODE_ENV=production npm start` |
| `.env.example` | ✅ Yes | Template | Copy to `.env` |
| `.env.production.template` | ✅ Yes | Template | Copy to `.env.production` |
| `.env.docker.example` | ✅ Yes | Docker template | Copy to `.env` for Docker |
| `.env.dev` | ❌ No | **REMOVE** | Redundant |

---

## 🔧 Troubleshooting

### Issue: Environment variables not loading

**Check**:
1. File exists: `ls -la .env`
2. File has content: `cat .env | head -5`
3. No syntax errors: Check for missing quotes, newlines

### Issue: Wrong environment loaded

**Check**:
1. `NODE_ENV` value: `echo $NODE_ENV`
2. File priority: `.env.production` > `.env`
3. Docker override: Check `docker-compose.yml` env_file

---

**Last Updated**: 2025-02-10
