$ErrorActionPreference = 'Stop'

# Maintain cookies across requests
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$base = 'http://localhost:88'
$api = $base + '/api/v1'

Write-Host "=== Fetch CSRF Token ==="
$csrfResp = Invoke-RestMethod -Method GET -Uri ($api + '/csrf-token') -WebSession $session
$csrf = $csrfResp.token
Write-Host ('CSRF Token: ' + $csrf)

$headers = @{ 'x-csrf-token' = $csrf; 'Content-Type' = 'application/json' }

Write-Host "=== Login ==="
$loginBody = @{ username='superadmin'; password='admin123' } | ConvertTo-Json
$loginResp = Invoke-RestMethod -Method POST -Uri ($api + '/auth/login') -Headers $headers -Body $loginBody -WebSession $session
Write-Host "Login OK"

Write-Host "=== Create Saved Query ==="
$savedCreateBody = @{ 
  name='Smoke Test Query'; 
  description='Created by smoke test'; 
  reportParams=@{ report='test'; tahun=2025; tipeLaporan='summary'; pembulatan='normal' }; 
  activeFilters=@('tahun'); 
  filterValues=@{ tahun=2025 }; 
  scope='general' 
} | ConvertTo-Json -Depth 5
$createResp = Invoke-RestMethod -Method POST -Uri ($api + '/saved-queries') -Headers $headers -Body $savedCreateBody -WebSession $session
$id = $createResp.data.id
Write-Host ('Created ID: ' + $id)

Write-Host "=== List Saved Queries ==="
$listResp = Invoke-RestMethod -Method GET -Uri ($api + '/saved-queries?page=1&limit=5') -WebSession $session
Write-Host ('List total: ' + $listResp.data.pagination.total)

Write-Host "=== Get Saved Query ==="
$getResp = Invoke-RestMethod -Method GET -Uri ($api + '/saved-queries/' + $id) -WebSession $session
Write-Host ('Get name: ' + $getResp.data.name)

Write-Host "=== Update Saved Query ==="
$updateBody = @{ name='Smoke Test Query Updated'; description='Updated by smoke test' } | ConvertTo-Json
$updateResp = Invoke-RestMethod -Method PUT -Uri ($api + '/saved-queries/' + $id) -Headers $headers -Body $updateBody -WebSession $session
Write-Host ('Updated name: ' + $updateResp.data.name)

Write-Host "=== Delete Saved Query ==="
$null = Invoke-RestMethod -Method DELETE -Uri ($api + '/saved-queries/' + $id) -Headers $headers -WebSession $session
Write-Host 'Deleted OK'
