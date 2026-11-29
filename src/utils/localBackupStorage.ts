// ==============================================================================
// EDUFLOW V2 – PHASE 06B – BOUNDED LOCAL DRAFT BACKUP STORAGE
// ==============================================================================
// - Giới hạn số lượng bản sao lưu cục bộ theo cặp (prefix + userId) để tránh
//   phình LocalStorage gây QuotaExceededError khi giáo viên mở nhiều tài liệu.
// - Chống ghi trùng lặp (dedup) nếu nội dung material không thay đổi.
// - Không bao giờ tự xóa bản nháp mới hơn của người dùng đang soạn.
// - Cách ly tuyệt đối theo `userId` để tài khoản A không bao giờ đọc nhầm bản sao lưu của tài khoản B.
// ==============================================================================

const MAX_BACKUPS_PER_USER_SCOPE = 12;
const memoryFallbackStore: Record<string, string> = {};
const lastContentSignatureByKey: Record<string, string> = {};

interface StoredBackupEnvelope<T> {
  savedLocallyAt: string;
  material: T;
}

function buildKey(prefix: string, userId: string, materialId: string): string {
  return `${prefix}${userId}_${materialId}`;
}

function pruneOldBackupsForScope(prefix: string, userId: string, keepKey: string): void {
  if (typeof localStorage === 'undefined') return;
  const scopePrefix = `${prefix}${userId}_`;
  const entries: Array<{ key: string; savedAtMs: number }> = [];

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(scopePrefix)) continue;
      if (k === keepKey) {
        entries.push({ key: k, savedAtMs: Number.MAX_SAFE_INTEGER });
        continue;
      }
      let savedAtMs = 0;
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw) as { savedLocallyAt?: string };
          const ms = parsed?.savedLocallyAt ? Date.parse(parsed.savedLocallyAt) : 0;
          savedAtMs = Number.isFinite(ms) ? ms : 0;
        }
      } catch {
        savedAtMs = 0;
      }
      entries.push({ key: k, savedAtMs });
    }

    if (entries.length <= MAX_BACKUPS_PER_USER_SCOPE) return;

    entries.sort((a, b) => a.savedAtMs - b.savedAtMs);
    const excess = entries.length - MAX_BACKUPS_PER_USER_SCOPE;
    for (let i = 0; i < excess; i += 1) {
      const victim = entries[i];
      if (victim && victim.key !== keepKey) {
        localStorage.removeItem(victim.key);
        delete memoryFallbackStore[victim.key];
        delete lastContentSignatureByKey[victim.key];
      }
    }
  } catch {
    // ignore storage enumeration errors
  }
}

export function writeBoundedLocalBackup<T extends { id: string }>(
  prefix: string,
  userId: string,
  material: T
): void {
  const key = buildKey(prefix, userId, material.id);
  const materialJson = JSON.stringify(material);

  // Tránh ghi trùng lặp liên tục khi autosave không có thay đổi thực tế
  if (lastContentSignatureByKey[key] === materialJson) {
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
        if (localStorage.getItem(key)) return;
      }
    } catch {
      // ignore and fall through to memoryFallbackStore check
    }
    if (memoryFallbackStore[key]) return;
  }

  const serialized = JSON.stringify({
    savedLocallyAt: new Date().toISOString(),
    material,
  } satisfies StoredBackupEnvelope<T>);

  try {
    if (typeof localStorage !== 'undefined') {
      pruneOldBackupsForScope(prefix, userId, key);
      try {
        localStorage.setItem(key, serialized);
      } catch {
        // Nếu vẫn gặp QuotaExceededError, dọn thêm 1 lần nữa các bản cũ nhất cùng scope rồi thử lại
        pruneOldBackupsForScope(prefix, userId, key);
        localStorage.setItem(key, serialized);
      }
      lastContentSignatureByKey[key] = materialJson;
      return;
    }
  } catch {
    // fallback xuống bộ nhớ tạm
  }

  memoryFallbackStore[key] = serialized;
  lastContentSignatureByKey[key] = materialJson;
}

export function readBoundedLocalBackup<T extends { id: string }>(
  prefix: string,
  userId: string,
  materialId: string
): { savedLocallyAt: string; material: T } | null {
  const key = buildKey(prefix, userId, materialId);
  let raw: string | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      raw = localStorage.getItem(key);
    }
  } catch {
    raw = memoryFallbackStore[key] || null;
  }
  if (!raw) raw = memoryFallbackStore[key] || null;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredBackupEnvelope<T>;
    if (parsed?.material?.id === materialId) {
      return parsed;
    }
  } catch {
    // Tự dọn bản backup hỏng JSON để không báo khôi phục giả
    clearBoundedLocalBackup(prefix, userId, materialId);
  }
  return null;
}

export function clearBoundedLocalBackup(
  prefix: string,
  userId: string,
  materialId: string
): void {
  const key = buildKey(prefix, userId, materialId);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  delete memoryFallbackStore[key];
  delete lastContentSignatureByKey[key];
}

export function clearInMemoryBackupCache(): void {
  for (const key of Object.keys(memoryFallbackStore)) {
    delete memoryFallbackStore[key];
  }
  for (const key of Object.keys(lastContentSignatureByKey)) {
    delete lastContentSignatureByKey[key];
  }
}
