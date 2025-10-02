# 🔒 Enable HTTPS for Production

## When to Enable HTTPS

**Enable HTTPS when:**
- Deploying to production server
- Using a public domain
- Handling sensitive data (which you are - authentication tokens!)

**Current Status**: HTTP only (development mode)

---

## Quick Enable HTTPS Checklist

### Step 1: Update Backend `.env.production`

```bash
# Change these three lines:
COOKIE_SECURE=true          # Was: false
COOKIE_SAME_SITE=strict     # Was: lax
HTTPS=true                  # Was: false

# Update CORS to use https://
CORS_ALLOWLIST=https://yourdomain.com
FRONTEND_URL=https://yourdomain.com
```

### Step 2: Update Frontend `.env.production`

```bash
# Change all URLs to https://
NEXT_PUBLIC_BACKEND_URL=https://yourdomain.com/api/v1
NEXT_PUBLIC_API_URL=https://yourdomain.com/api/v1
NEXT_PUBLIC_SOCKET_URL=https://yourdomain.com
```

### Step 3: Configure Reverse Proxy (Choose One)

#### Option A: Nginx (Recommended)

Create `/etc/nginx/sites-available/sintesa`:

```nginx
# Redirect HTTP to HTTPS
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;
    return 301 https://$server_name$request_uri;
}

# HTTPS Server
server {
    listen 443 ssl http2;
    server_name yourdomain.com www.yourdomain.com;

    # SSL Configuration
    ssl_certificate /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # Security Headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;

    # Frontend (Next.js)
    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }

    # Backend API
    location /api/ {
        proxy_pass http://localhost:88;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Socket.IO
    location /socket.io/ {
        proxy_pass http://localhost:88;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable and restart:
```bash
sudo ln -s /etc/nginx/sites-available/sintesa /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

#### Option B: Caddy (Easiest - Auto HTTPS)

Create `Caddyfile`:

```caddy
yourdomain.com {
    # Automatic HTTPS with Let's Encrypt
    
    # Frontend
    reverse_proxy localhost:3000
    
    # Backend API
    handle /api/* {
        reverse_proxy localhost:88
    }
    
    # Socket.IO
    handle /socket.io/* {
        reverse_proxy localhost:88
    }
}
```

Start Caddy:
```bash
caddy run --config Caddyfile
```

#### Option C: Traefik (Docker-native)

Update `docker-compose.prod.yml`:

```yaml
services:
  traefik:
    image: traefik:v2.10
    command:
      - "--providers.docker=true"
      - "--entrypoints.web.address=:80"
      - "--entrypoints.websecure.address=:443"
      - "--certificatesresolvers.letsencrypt.acme.email=your-email@domain.com"
      - "--certificatesresolvers.letsencrypt.acme.storage=/letsencrypt/acme.json"
      - "--certificatesresolvers.letsencrypt.acme.httpchallenge.entrypoint=web"
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./letsencrypt:/letsencrypt
    networks:
      - app-network

  frontend:
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.frontend.rule=Host(`yourdomain.com`)"
      - "traefik.http.routers.frontend.entrypoints=websecure"
      - "traefik.http.routers.frontend.tls.certresolver=letsencrypt"

  backend:
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.backend.rule=Host(`yourdomain.com`) && PathPrefix(`/api`)"
      - "traefik.http.routers.backend.entrypoints=websecure"
      - "traefik.http.routers.backend.tls.certresolver=letsencrypt"
```

### Step 4: Obtain SSL Certificate

#### Using Let's Encrypt (Free):

```bash
# Install certbot
sudo apt-get update
sudo apt-get install certbot python3-certbot-nginx

# Get certificate (Nginx)
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com

# Or for standalone (if not using Nginx)
sudo certbot certonly --standalone -d yourdomain.com -d www.yourdomain.com

# Auto-renewal (already set up by certbot)
sudo certbot renew --dry-run
```

### Step 5: Test HTTPS Configuration

```bash
# Test SSL configuration
curl -I https://yourdomain.com

# Test API
curl https://yourdomain.com/api/v1/health

# Test WebSocket
wscat -c wss://yourdomain.com/socket.io/?transport=websocket

# Check SSL rating
# Visit: https://www.ssllabs.com/ssltest/analyze.html?d=yourdomain.com
```

### Step 6: Restart Services

```bash
# Restart Docker containers
docker-compose -f docker-compose.prod.yml down
docker-compose -f docker-compose.prod.yml up -d

# Or restart individual services
docker-compose -f docker-compose.prod.yml restart backend frontend
```

---

## Troubleshooting

### Issue: Cookies not working after enabling HTTPS

**Cause**: `COOKIE_SECURE=true` but accessing via HTTP

**Solution**: 
- Access site via HTTPS only
- Or temporarily set `COOKIE_SECURE=false` for testing

### Issue: Mixed content warnings

**Cause**: Frontend making HTTP requests from HTTPS page

**Solution**: Update all URLs in frontend to use HTTPS

### Issue: WebSocket connection fails

**Cause**: WSS (WebSocket Secure) not configured

**Solution**: Ensure reverse proxy handles WebSocket upgrade headers

### Issue: "NET::ERR_CERT_AUTHORITY_INVALID"

**Cause**: Self-signed certificate or certificate not trusted

**Solution**: Use Let's Encrypt or proper CA-signed certificate

---

## Security Best Practices

### 1. HSTS (HTTP Strict Transport Security)

Add to Nginx config:
```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
```

### 2. Certificate Monitoring

Set up alerts for certificate expiration:
```bash
# Check expiration
echo | openssl s_client -servername yourdomain.com -connect yourdomain.com:443 2>/dev/null | openssl x509 -noout -dates
```

### 3. Regular Updates

```bash
# Update certbot
sudo apt-get update && sudo apt-get upgrade certbot

# Renew certificates (automatic with Let's Encrypt)
sudo certbot renew
```

---

## Quick Reference

| Setting | Development | Production |
|---------|-------------|------------|
| COOKIE_SECURE | false | true |
| COOKIE_SAME_SITE | lax | strict |
| HTTPS | false | true |
| Protocol | http:// | https:// |
| WebSocket | ws:// | wss:// |

---

**Remember**: After enabling HTTPS, you MUST update:
1. Backend `.env.production` (COOKIE_SECURE, HTTPS, CORS)
2. Frontend `.env.production` (all URLs to https://)
3. Google Maps API key restrictions (update to HTTPS referrer)

---

**Last Updated**: 2025-02-10
