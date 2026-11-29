# ==============================================================================
# EDUFLOW V2 – PHASE 05D.1 – DEPLOY 3 PAYOS EDGE FUNCTIONS (FULL _shared BUNDLE)
# Chạy sau khi đã chạy `npx supabase login` trên máy cục bộ.
# ==============================================================================
$ErrorActionPreference = 'Stop'
$ProjectRef = 'xjwzlynfkjnzuwuwgvgt'

Set-Location 'D:\ToolNhapDiem\eduflow-web'

Write-Host "1/4 Kiểm tra đăng nhập Supabase CLI..."
npx supabase projects list | Out-Null

Write-Host "2/4 Triển khai payment-checkout (kèm _shared/payment/payosClient.ts & cors.ts)..."
npx supabase functions deploy payment-checkout --project-ref $ProjectRef --no-verify-jwt

Write-Host "3/4 Triển khai payment-webhook (xác minh HMAC-SHA256 nội bộ)..."
npx supabase functions deploy payment-webhook --project-ref $ProjectRef --no-verify-jwt

Write-Host "4/4 Triển khai payment-status (xác thực JWT & đối soát payOS)..."
npx supabase functions deploy payment-status --project-ref $ProjectRef --no-verify-jwt

Write-Host "`nKiểm tra danh sách tên Secrets (KHÔNG in giá trị):"
npx supabase secrets list --project-ref $ProjectRef

Write-Host "`nHOÀN TẤT DEPLOY 3 EDGE FUNCTIONS THANH TOÁN PAYOS!"
Write-Host "Webhook URL: https://$ProjectRef.supabase.co/functions/v1/payment-webhook"
