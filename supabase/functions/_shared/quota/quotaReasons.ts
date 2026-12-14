// ==============================================================================
// EDUFLOW V2 – Ánh xạ mã từ chối của rpc_reserve_ai_quota sang phản hồi HTTP tiếng Việt
// Dùng chung cho ai-teaching-assistant và generate-exam (Migration 17: quota nhóm, rate limit).
// Thông báo ngắn gọn, không lộ thông tin kỹ thuật.
// ==============================================================================

export interface QuotaDenial {
  status: number;
  errorCode: string;
  message: string;
}

export interface QuotaReserveRow {
  reason_code?: string | null;
  daily_used?: number | null;
  daily_limit?: number | null;
  monthly_used?: number | null;
  monthly_limit?: number | null;
}

/**
 * Trả về phản hồi chuẩn cho các mã từ chối quota/rate-limit mới (nhóm & cá nhân).
 * Trả `null` khi mã không thuộc nhóm này để caller giữ nguyên xử lý riêng (FEATURE_NOT_IN_PLAN, trial...).
 */
export function mapQuotaDenial(row: QuotaReserveRow | null | undefined): QuotaDenial | null {
  const code = String(row?.reason_code || '');
  switch (code) {
    case 'DAILY_QUOTA_EXCEEDED':
      return { status: 429, errorCode: code, message: 'Bạn đã đạt giới hạn sử dụng hôm nay.' };
    case 'MONTHLY_QUOTA_EXCEEDED':
      return { status: 429, errorCode: code, message: 'Bạn đã hết hạn mức AI.' };
    case 'GROUP_DAILY_QUOTA_EXCEEDED':
      return { status: 429, errorCode: code, message: 'Nhóm đã đạt giới hạn AI hôm nay.' };
    case 'GROUP_MONTHLY_QUOTA_EXCEEDED':
      return { status: 429, errorCode: code, message: 'Nhóm đã hết hạn mức AI.' };
    case 'FEATURE_QUOTA_EXCEEDED':
      return { status: 429, errorCode: code, message: 'Công cụ này đã hết hạn mức trong tháng.' };
    case 'RATE_LIMITED':
    case 'GROUP_RATE_LIMITED':
      return { status: 429, errorCode: code, message: 'Có quá nhiều yêu cầu. Vui lòng thử lại sau 1 phút.' };
    case 'TOO_MANY_CONCURRENT':
    case 'GROUP_TOO_MANY_CONCURRENT':
      return {
        status: 429,
        errorCode: code,
        message: 'Đang có tác vụ AI khác chạy. Vui lòng đợi tác vụ đó hoàn tất rồi thử lại.',
      };
    default:
      return null;
  }
}

/** Retry-After (giây) gợi ý cho client khi bị giới hạn tần suất. */
export function retryAfterSeconds(code: string): number | null {
  if (code === 'RATE_LIMITED' || code === 'GROUP_RATE_LIMITED') return 60;
  if (code === 'TOO_MANY_CONCURRENT' || code === 'GROUP_TOO_MANY_CONCURRENT') return 30;
  return null;
}
