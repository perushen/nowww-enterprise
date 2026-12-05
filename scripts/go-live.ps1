# nowww go-live helper (run from project root)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..

Write-Host "`n=== nowww go-live ===" -ForegroundColor Cyan
Write-Host "Project: $(Get-Location)"
Write-Host "Git: $(git rev-parse --short HEAD 2>$null)"

Write-Host "`n1) Env check" -ForegroundColor Yellow
npm run env:check

Write-Host "`n2) Build" -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) { throw "Build failed" }

Write-Host "`n3) Next steps (manual accounts)" -ForegroundColor Yellow
Write-Host @"

A. Production DB
   - Create Neon/Supabase Postgres
   - Set DATABASE_URL
   - npx prisma db push
   - npm run db:seed

B. Vercel
   - vercel login
   - vercel link
   - vercel env add ... (see scripts/go-live.md)
   - vercel --prod

C. Optional: Supabase Auth, Stripe, EAS
   - docs/OPS.md + scripts/go-live.md

"@

Write-Host "Opening dashboards..." -ForegroundColor Green
Start-Process "https://console.neon.tech"
Start-Process "https://vercel.com/new"
Start-Process "https://supabase.com/dashboard"

Write-Host "`nDone prep. Full guide: scripts/go-live.md" -ForegroundColor Cyan
