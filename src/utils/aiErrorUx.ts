// ==============================================================================
// EDUFLOW V2 – PHASE 06B – CHUẨN HÓA THÔNG BÁO LỖI AI CHO GIÁO VIÊN
// ==============================================================================
// - Không hiển thị raw JSON, stack trace, mã HTTP nội bộ hay tên bảng DB cho giáo viên.
// - Không tự khẳng định "đã hoàn lượt" trừ khi backend đã xác nhận hoàn quota.
// - Tuyệt đối không khẳng định Google hoàn chi phí API.
// ==============================================================================

const INTERNAL_LEAK_PATTERNS = [
  /^\s*[\[{][\s\S]*[\]}]\s*$/,
  /\b(stack|TypeError|SyntaxError|ReferenceError|PostgrestError|EdgeFunction)\b/i,
  /\b(ai_usage|teacher_materials|user_subscriptions|payment_orders|service_role)\b/i,
  /https?:\/\/(?:generativelanguage\.googleapis\.com|api\.openai\.com)/i,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{12,}\b/,
];

const FALLBACK_MESSAGES: Record<string, string> = {
  INVALID_INPUT: 'Thông tin đầu vào chưa hợp lệ. Vui lòng kiểm tra lại các trường bắt buộc.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.',
  DEMO_ACCOUNT: 'Tài khoản trải nghiệm cục bộ không hỗ trợ gọi trợ lý AI. Vui lòng đăng nhập tài khoản giáo viên thật.',
  FEATURE_LOCKED: 'Tính năng này chưa nằm trong gói sử dụng hiện tại của bạn.',
  DAILY_QUOTA_EXCEEDED: 'Bạn đã dùng hết hạn mức AI trong ngày hôm nay. Hạn mức sẽ tự động làm mới vào ngày mai.',
  MONTHLY_QUOTA_EXCEEDED: 'Bạn đã dùng hết hạn mức AI trong tháng này.',
  AI_NOT_CONFIGURED: 'Dịch vụ trợ lý AI hiện đang bảo trì cấu hình. Vui lòng thử lại sau.',
  AI_TIMEOUT: 'Hệ thống AI phản hồi quá thời gian chờ. Vui lòng thử lại sau ít phút.',
  AI_INVALID_OUTPUT: 'Hệ thống AI trả về dữ liệu chưa đúng cấu trúc mong muốn. Vui lòng thử lại.',
  AI_PROVIDER_ERROR: 'Dịch vụ AI tạm thời gián đoạn. Vui lòng thử lại sau ít phút.',
  AI_PROVIDER_BUDGET: 'Dịch vụ AI đã chạm giới hạn ngân sách.',
  AI_RATE_LIMIT: 'Máy chủ AI đang bận. Vui lòng thử lại sau.',
  AI_INCOMPLETE_OUTPUT: 'AI chưa hoàn thành nội dung. Hãy thử yêu cầu ngắn hơn.',
  AI_REFUSAL: 'AI không thể xử lý nội dung đã gửi.',
  DUPLICATE_REQUEST_IN_PROGRESS: 'Yêu cầu trước đó đang được xử lý. Vui lòng đợi hoàn tất.',
  IDEMPOTENCY_CONFLICT: 'Yêu cầu có mã trùng với một tác vụ trước đó. Vui lòng bấm tạo mới lại.',
  PREVIOUS_ATTEMPT_FAILED: 'Lần tạo trước chưa thành công. Vui lòng thử tạo lại với yêu cầu mới.',
  NETWORK_ERROR: 'Không thể kết nối tới máy chủ EduFlow. Vui lòng kiểm tra kết nối mạng và thử lại.',
  SOURCE_NOT_FOUND: 'Không tìm thấy học liệu nguồn đã chọn. Vui lòng chọn lại học liệu.',
  SOURCE_FORBIDDEN: 'Bạn không có quyền truy cập học liệu nguồn này.',
  UNKNOWN_ERROR: 'Không thể xử lý yêu cầu AI lúc này. Vui lòng thử lại sau.',
};

export function sanitizeAiUserMessage(
  rawMessage: unknown,
  errorCode?: string
): string {
  const fallback =
    (errorCode && FALLBACK_MESSAGES[errorCode]) || FALLBACK_MESSAGES.UNKNOWN_ERROR;

  if (typeof rawMessage !== 'string') return fallback;
  const trimmed = rawMessage.trim();
  if (!trimmed) return fallback;

  // Chặn raw JSON, stack trace, URL nội bộ hoặc thông báo kỹ thuật dài bất thường
  if (trimmed.length > 360 || INTERNAL_LEAK_PATTERNS.some((re) => re.test(trimmed))) {
    return fallback;
  }

  // Chuẩn hóa lỗi mạng mặc định của trình duyệt (Failed to fetch / Load failed / NetworkError)
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('failed to send a request') ||
    lower.includes('networkerror') ||
    lower === 'load failed'
  ) {
    return FALLBACK_MESSAGES.NETWORK_ERROR;
  }

  return trimmed;
}
