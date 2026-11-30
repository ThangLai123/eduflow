// ==============================================================================
// EDUFLOW – MOBILE & PWA STANDALONE ACCESSIBILITY PREFERENCES
// ==============================================================================
// Cho phép giáo viên chủ động bật lại phóng to bằng hai ngón tay trong chế độ
// PWA Standalone khi cần hỗ trợ trợ năng (accessibility).
// Trong trình duyệt thông thường, trình duyệt luôn giữ quyền phóng to mặc định.
// ==============================================================================

const A11Y_ALLOW_ZOOM_KEY = 'eduflow_a11y_allow_zoom_v1';

type Listener = (allowZoom: boolean) => void;
const listeners = new Set<Listener>();

export function getAllowPinchZoomPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(A11Y_ALLOW_ZOOM_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAllowPinchZoomPreference(allow: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(A11Y_ALLOW_ZOOM_KEY, allow ? 'true' : 'false');
  } catch {
    // Ignore restricted storage modes
  }
  listeners.forEach((fn) => fn(allow));
}

export function subscribeAllowPinchZoomPreference(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
