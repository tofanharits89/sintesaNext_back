# Security Policy

## 🔒 Security Best Practices

### Environment Variables

**NEVER commit the following files to git:**
- `.env`
- `.env.production`
- `.env.local`
- Any file containing actual credentials

**Safe to commit:**
- `.env.example` (with placeholder values only)
- `.env.docker.example` (with placeholder values only)

### Credential Management

1. **Development**: Use `.env` (not tracked in git)
2. **Production**: Use `.env.production` (not tracked in git)
3. **CI/CD**: Use environment variables or secrets management

### Secret Rotation Schedule

- **JWT Secrets**: Every 90 days
- **Database Passwords**: Every 180 days
- **API Keys**: When compromised or annually
- **Session Secrets**: Every 90 days

### Reporting Security Issues

If you discover a security vulnerability, please email: security@yourdomain.com

**DO NOT** create a public GitHub issue for security vulnerabilities.

## 🛡️ Security Checklist for Production

- [ ] All secrets rotated from development values
- [ ] `.env` files not tracked in git
- [ ] HTTPS enabled with valid SSL certificate
- [ ] COOKIE_SECURE=true
- [ ] CORS restricted to production domains only
- [ ] Google Maps API key restricted
- [ ] Database passwords are strong (20+ characters)
- [ ] Rate limiting enabled
- [ ] Security headers configured
- [ ] Audit logging enabled
- [ ] Backup strategy implemented
- [ ] Monitoring and alerting configured

## 🔐 Secrets Management

### For Small Teams
Use a password manager (1Password, LastPass, Bitwarden) to share secrets securely.

### For Production
Consider using:
- AWS Secrets Manager
- HashiCorp Vault
- Azure Key Vault
- Google Cloud Secret Manager

## 📝 Incident Response

If credentials are compromised:

1. **Immediate**: Rotate all affected credentials
2. **Within 1 hour**: Review access logs for unauthorized access
3. **Within 24 hours**: Conduct security audit
4. **Within 1 week**: Implement additional security measures

## 🔍 Security Audit Log

| Date | Action | Performed By |
|------|--------|--------------|
| 2025-02-10 | Initial security audit | Security Team |
| 2025-02-10 | Removed .env.dev from git | Security Team |
| 2025-02-10 | Rotated all secrets | Security Team |

---

Last Updated: 2025-02-10
