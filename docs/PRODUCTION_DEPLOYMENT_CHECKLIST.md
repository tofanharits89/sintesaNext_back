# 🚀 Production Deployment Checklist

## ✅ Pre-Deployment Security Checklist

### 1. Environment Configuration
- [x] `.env.production` created with secure secrets
- [x] JWT secrets rotated (128 characters each)
- [x] Session secret rotated (128 characters)
- [x] Redis password changed from default
- [x] Cache invalidation secret generated
- [ ] **TODO**: Update `CORS_ALLOWLIST` with production domain
- [ ] **TODO**: Update `FRONTEND_URL` with production domain
- [ ] **TODO**: Set `COOKIE_SECURE=true` (requires HTTPS)
- [ ] **TODO**: Set `HTTPS=true` (when behind reverse proxy)

### 2. Database Security
- [x] Database password configured: `pdpsipa2025`
- [ ] **RECOMMENDED**: Change MySQL password if possible
  ```sql
  ALTER USER 'root'@'%' IDENTIFIED BY 'new-strong-password';
  FLUSH PRIVILEGES;
  ```
- [ ] Verify database firewall rules (only allow backend server)
- [ ] Enable MySQL audit logging
- [ ] Configure automated database backups

### 3. API Keys & External Services
- [ ] **CRITICAL**: Restrict Google Maps API key in Google Cloud Console
  - Go to: https://console.cloud.google.com/apis/credentials
  - Key: `AIzaSyBOHko3D60vJgH-FU4K548NmscYbL0wZtw`
  - Add HTTP referrer restrictions
  - Limit to Maps JavaScript API only
  - Set usage quotas
- [ ] Consider regenerating API key (since it was exposed in git)

### 4. Git Security
- [x] `.env.dev` removed from git tracking
- [x] `.gitignore` updated to prevent future leaks
- [ ] **IMPORTANT**: If you've pushed to remote, purge git history:
  ```powershell
  cd backendNEx
  git filter-branch --force --index-filter "git rm --cached --ignore-unmatch .env.dev" --prune-empty --tag-name-filter cat -- --all
  git push origin --force --all
  ```
- [ ] Review all team members' access to repository
- [ ] Enable branch protection rules

### 5. Docker & Infrastructure
- [x] Redis password updated in docker-compose files
- [ ] Update Docker health check IP from `10.0.8.42` to `localhost`
- [ ] Configure Docker secrets (instead of env vars)
- [ ] Set up Docker log rotation
- [ ] Configure container resource limits

### 6. HTTPS & SSL/TLS
- [ ] Obtain SSL certificate (Let's Encrypt, CloudFlare, etc.)
- [ ] Configure reverse proxy (Nginx/Caddy/Traefik)
- [ ] Enable HTTPS redirect
- [ ] Set `COOKIE_SECURE=true` in `.env.production`
- [ ] Set `HTTPS=true` in `.env.production`
- [ ] Test SSL configuration: https://www.ssllabs.com/ssltest/

### 7. Security Headers
- [x] Helmet.js configured
- [ ] Add HSTS header (after HTTPS is working)
- [ ] Configure CSP properly for your domain
- [ ] Test headers: https://securityheaders.com/

### 8. Monitoring & Logging
- [ ] Set up error monitoring (Sentry, Rollbar, etc.)
- [ ] Configure log aggregation (ELK, Datadog, etc.)
- [ ] Set up uptime monitoring (UptimeRobot, Pingdom, etc.)
- [ ] Configure security alerts
- [ ] Set up performance monitoring (New Relic, AppDynamics, etc.)

### 9. Backup & Recovery
- [ ] Configure automated database backups
- [ ] Test database restore procedure
- [ ] Document disaster recovery plan
- [ ] Set up Redis persistence
- [ ] Configure backup retention policy

### 10. Testing
- [ ] Run security audit: `npm audit`
- [ ] Test authentication flow
- [ ] Test session expiration
- [ ] Test rate limiting
- [ ] Test CSRF protection
- [ ] Load testing
- [ ] Penetration testing (if required)

---

## 🔧 Deployment Steps

### Step 1: Update Environment Variables

**On your production server**, create `/path/to/app/backendNEx/.env.production`:

```bash
# Copy from your local .env.production file
# Make sure to update:
# - CORS_ALLOWLIST (production domain)
# - FRONTEND_URL (production domain)
# - COOKIE_SECURE=true (after HTTPS is configured)
# - HTTPS=true (if behind reverse proxy)
```

### Step 2: Update Frontend Environment

Create `frontendNEx/.env.production`:

```bash
NODE_ENV=production
NEXT_PUBLIC_BACKEND_URL=https://yourdomain.com/api/v1
NEXT_PUBLIC_API_URL=https://yourdomain.com/api/v1
NEXT_PUBLIC_SOCKET_URL=https://yourdomain.com
BACKEND_URL=http://backend:88/api/v1
API_URL=http://backend:88/api/v1
NEXT_PUBLIC_SOCKET_PATH=/socket.io

# Use restricted API key
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=YOUR_RESTRICTED_KEY_HERE
GOOGLE_MAPS_API_KEY=YOUR_RESTRICTED_KEY_HERE
```

### Step 3: Deploy with Docker

```bash
# Pull latest code
git pull origin main

# Build and start containers
docker-compose -f docker-compose.prod.yml up -d --build

# Check logs
docker-compose -f docker-compose.prod.yml logs -f

# Verify health
curl http://localhost:88/health
curl http://localhost:3000/api/health
```

### Step 4: Post-Deployment Verification

```bash
# Check backend health
curl http://localhost:88/health

# Check frontend health
curl http://localhost:3000/api/health

# Test authentication
curl -X POST http://localhost:88/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"superadmin","password":"admin123"}'

# Check Redis connection
docker exec sintesa-redis-prod redis-cli -a VbsneCGRKP0T5RNok4K8pV5DRb8BZEay ping

# Check database connection
docker exec sintesa-backend-prod node -e "require('./dist/config/sequelize.js').testConnection()"
```

---

## 🔒 Security Hardening (Post-Deployment)

### 1. Server Hardening
- [ ] Disable root SSH login
- [ ] Configure firewall (UFW/iptables)
- [ ] Enable fail2ban
- [ ] Keep system updated
- [ ] Disable unnecessary services

### 2. Application Hardening
- [ ] Enable rate limiting on all endpoints
- [ ] Configure CORS strictly
- [ ] Implement request size limits
- [ ] Add request timeout limits
- [ ] Enable audit logging

### 3. Database Hardening
- [ ] Use separate database user (not root)
- [ ] Grant minimum required privileges
- [ ] Enable SSL for database connections
- [ ] Restrict database access by IP
- [ ] Regular security updates

### 4. Monitoring Setup
- [ ] Set up alerts for:
  - Failed login attempts (>5 in 5 minutes)
  - Rate limit violations
  - Server errors (5xx)
  - High CPU/Memory usage
  - Disk space warnings
  - SSL certificate expiration

---

## 📝 Maintenance Schedule

### Daily
- Monitor error logs
- Check system resources
- Review security alerts

### Weekly
- Review access logs
- Check backup integrity
- Update dependencies (if needed)

### Monthly
- Security audit
- Performance review
- Backup restore test

### Quarterly (Every 90 Days)
- Rotate JWT secrets
- Rotate session secrets
- Review and update security policies
- Penetration testing

### Annually
- Rotate database passwords
- Rotate API keys
- Full security audit
- Disaster recovery drill

---

## 🆘 Emergency Contacts

| Role | Contact | Responsibility |
|------|---------|----------------|
| System Admin | your-email@domain.com | Infrastructure |
| Security Lead | security@domain.com | Security incidents |
| Database Admin | dba@domain.com | Database issues |
| DevOps | devops@domain.com | Deployment issues |

---

## 📞 Incident Response

### If Credentials Are Compromised:

1. **Immediate (0-15 minutes)**
   - Rotate all affected credentials
   - Invalidate all active sessions
   - Enable maintenance mode if needed

2. **Short-term (15-60 minutes)**
   - Review access logs
   - Identify unauthorized access
   - Block suspicious IPs
   - Notify affected users

3. **Follow-up (1-24 hours)**
   - Conduct security audit
   - Document incident
   - Implement additional security measures
   - Update security policies

---

## ✅ Final Checklist Before Going Live

- [ ] All secrets rotated from development values
- [ ] HTTPS enabled and tested
- [ ] CORS restricted to production domain only
- [ ] Google Maps API key restricted
- [ ] Database backups configured and tested
- [ ] Monitoring and alerting configured
- [ ] Error tracking enabled
- [ ] Load testing completed
- [ ] Security headers verified
- [ ] Rate limiting tested
- [ ] Session management tested
- [ ] CSRF protection tested
- [ ] Documentation updated
- [ ] Team trained on deployment process
- [ ] Rollback plan documented
- [ ] Emergency contacts updated

---

**Last Updated**: 2025-02-10  
**Next Review**: 2025-05-10 (90 days)
