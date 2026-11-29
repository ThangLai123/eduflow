// ==============================================================================
// EDUFLOW V2 – PHASE 06C – CHUẨN HÓA THÔNG BÁO LỖI XÁC THỰC (TIẾNG VIỆT)
// ==============================================================================
// - Không hiển thị nguyên văn lỗi kỹ thuật của Supabase Auth cho giáo viên.
// - Thông báo ngắn gọn, rõ hướng xử lý.
// ==============================================================================

export function formatAuthErrorVi(rawMessage: unknown, fallback = 'Không thể thực hiện thao tác xác thực lúc này.'): string {
  if (typeof rawMessage !== 'string') return fallback;
  const msg = rawMessage.trim();
  if (!msg) return fallback;
  const lower = msg.toLowerCase();

  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return 'Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email chưa được xác thực. Vui lòng mở hộp thư (hoặc thư mục Spam) để bấm liên kết xác nhận.';
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'Email này đã được đăng ký tài khoản EduFlow. Vui lòng đăng nhập hoặc chọn Quên mật khẩu.';
  }
  if (lower.includes('password should be at least') || lower.includes('weak_password')) {
    return 'Mật khẩu cần có tối thiểu 6 ký tự và nên kết hợp chữ và số.';
  }
  if (lower.includes('new password should be different') || lower.includes('same_password')) {
    return 'Mật khẩu mới cần khác với mật khẩu hiện tại.';
  }
  if (lower.includes('rate limit') || lower.includes('for security purposes') || lower.includes('too many requests')) {
    return 'Bạn vừa thao tác nhiều lần liên tiếp. Vui lòng đợi khoảng 60 giây rồi thử lại.';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Địa chỉ email chưa đúng định dạng. Vui lòng kiểm tra lại.';
  }
  if (lower.includes('session_not_found') || lower.includes('jwt expired') || lower.includes('invalid refresh token')) {
    return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('load failed')) {
    return 'Không thể kết nối máy chủ xác thực. Vui lòng kiểm tra kết nối mạng và thử lại.';
  }
  if (lower.includes('signup is disabled')) {
    return 'Chức năng đăng ký tài khoản mới hiện đang tạm khóa.';
  }

  // Không lộ tên bảng hay stack nội bộ nếu message dài hoặc chứa ký tự kỹ thuật
  if (msg.length > 220 || /[{}\[\]]|Postgrest|AuthApiError|supabase/i.test(msg)) {
    return fallback;
  }
  return msg;
}
