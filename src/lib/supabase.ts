import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Thống nhất hỗ trợ cả VITE_SUPABASE_ANON_KEY và VITE_SUPABASE_PUBLISHABLE_KEY
const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

/**
 * Kiểm tra xem khóa có phải là service_role key hay không.
 * TUYỆT ĐỐI KHÔNG sử dụng service_role key ở frontend vì sẽ bypass toàn bộ RLS.
 */
export const isServiceRoleKey = (key: string): boolean => {
  try {
    if (!key || !key.includes('.')) return false;
    const parts = key.split('.');
    if (parts.length >= 2) {
      const base64Url = parts[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      const payload = JSON.parse(jsonPayload);
      return payload.role === 'service_role';
    }
  } catch {
    return false;
  }
  return false;
};

/**
 * Kiểm tra xem người dùng đã cấu hình đầy đủ biến môi trường Supabase chưa.
 */
export const isSupabaseConfigured = (): boolean => {
  if (!supabaseUrl || !supabaseAnonKey) return false;
  // Loại trừ các giá trị mẫu từ file .env.example
  if (
    supabaseUrl.includes('your-project-ref') || 
    supabaseUrl.includes('your-project-id') ||
    supabaseAnonKey.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...') ||
    supabaseAnonKey.includes('your-anon-key-here')
  ) {
    return false;
  }

  // Cảnh báo nếu dùng nhầm service_role key
  if (isServiceRoleKey(supabaseAnonKey)) {
    console.error(
      '[BẢO MẬT NGUY HIỂM] Phát hiện khóa service_role trong biến môi trường frontend! Hãy thay bằng anon key hoặc publishable key để bảo vệ cơ sở dữ liệu.'
    );
    return false;
  }

  return true;
};

/**
 * Khởi tạo client Supabase với tính năng tự động duy trì phiên đăng nhập (persistSession)
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
