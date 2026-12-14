// ==============================================================================
// EDUFLOW V2 – Thông báo trong ứng dụng (bảng trial_notifications: dùng thử + gói nhóm).
// RLS: người dùng chỉ đọc và đánh dấu đã đọc thông báo của chính mình. Không có email tự động.
// ==============================================================================
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { NavTab } from '../types';

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

function client(custom?: SupabaseClient | null): SupabaseClient | null {
  if (custom !== undefined) return custom;
  return isSupabaseConfigured() ? supabase : null;
}

export function mapNotificationRow(row: Record<string, unknown>): AppNotification {
  return {
    id: String(row.id),
    type: String(row.notification_type || ''),
    title: String(row.title || ''),
    body: String(row.body || ''),
    isRead: Boolean(row.is_read),
    createdAt: String(row.created_at || ''),
  };
}

/** Mục cần mở khi bấm thông báo. */
export function notificationTarget(type: string): NavTab | null {
  if (type.startsWith('group_')) return 'my_group';
  if (type.startsWith('trial_')) return 'pricing';
  return null;
}

export function countUnread(items: AppNotification[]): number {
  return items.reduce((n, i) => n + (i.isRead ? 0 : 1), 0);
}

export async function listMyNotifications(limit = 20, custom?: SupabaseClient | null): Promise<AppNotification[]> {
  const db = client(custom);
  if (!db) return [];
  try {
    const { data, error } = await db
      .from('trial_notifications')
      .select('id, notification_type, title, body, is_read, created_at')
      .order('created_at', { ascending: false })
      .limit(Math.max(1, Math.min(50, limit)));
    if (error || !Array.isArray(data)) return [];
    return data.map((r) => mapNotificationRow(r as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function markNotificationsRead(ids: string[], custom?: SupabaseClient | null): Promise<boolean> {
  const db = client(custom);
  if (!db || ids.length === 0) return false;
  try {
    const { error } = await db.from('trial_notifications').update({ is_read: true }).in('id', ids);
    return !error;
  } catch {
    return false;
  }
}
