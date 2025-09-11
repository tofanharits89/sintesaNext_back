# Install Redis on Windows

## Option 1: Using Chocolatey (Recommended)
```powershell
# Install Chocolatey if not already installed
Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))

# Install Redis
choco install redis-64

# Start Redis service
redis-server
```

## Option 2: Using Windows Subsystem for Linux (WSL)
```bash
# Install WSL if not already installed
wsl --install

# In WSL terminal:
sudo apt update
sudo apt install redis-server

# Start Redis
sudo service redis-server start

# Test connection
redis-cli ping
```

## Option 3: Docker (Easiest for development)
```powershell
# Install Docker Desktop first, then:
docker run -d --name redis -p 6379:6379 redis:alpine

# Test connection
docker exec -it redis redis-cli ping
```

## Option 4: Manual Installation
1. Download Redis from: https://github.com/microsoftarchive/redis/releases
2. Extract to C:\Redis
3. Run redis-server.exe
4. Test with redis-cli.exe ping

## Verify Installation
```powershell
redis-cli ping
# Should return: PONG
```