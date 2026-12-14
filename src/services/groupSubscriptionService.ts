// ==============================================================================
// EDUFLOW V2 – Gói nhóm (1–3 tài khoản): bảng giá nhóm, nhóm của tôi, lời mời, thành viên, quota.
// Mọi quyền được kiểm tra phía máy chủ (RPC SECURITY DEFINER). Frontend chỉ hiển thị.
// ==============================================================================
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type GroupPlanCode = 'basic' | 'plus';

export interface GroupPlanRecord {
  planCode: GroupPlanCode;
  name: string;
  priceMonthlyVnd: number;
  priceQuarterlyVnd: number;
  priceYearlyVnd: number;
  seatLimit: number;
  isPurchasable: boolean;
  purchasableCycles: Array<'monthly' | 'quarterly' | 'yearly'>;
  groupAiDailyLimit: number;
  groupAiMonthlyLimit: number;
  memberAiDailyLimit: number;
  memberAiMonthlyLimit: number;
  quotaStatus: 'pending_approval' | 'approved';
}

export interface GroupMemberView {
  userId: string | null;
  displayName: string;
  email: string | null;
  role: 'owner' | 'member';
  isMe: boolean;
  joinedAt: string;
  monthlyUsed: number | null;
  dailyUsed: number | null;
}

export interface GroupInvitationView {
  id: string;
  invitedEmail: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface MyGroupView {
  hasGroup: boolean;
  role: 'owner' | 'member';
  groupId: string;
  name: string;
  groupStatus: 'active' | 'suspended' | 'archived';
  planCode: GroupPlanCode;
  planName: string;
  isActive: boolean;
  subscriptionState: string;
  billingCycle: string | null;
  startedAt: string | null;
  expiresAt: string | null;
  seatLimit: number;
  seatsUsed: number;
  ownerName: string;
  members: GroupMemberView[];
  invitations: GroupInvitationView[];
  quota: {
    groupDailyLimit: number;
    groupDailyUsed: number;
    groupMonthlyLimit: number;
    groupMonthlyUsed: number;
    memberDailyLimit: number;
    memberMonthlyLimit: number;
    monthlyResetsAt: string | null;
    dailyResetsAt: string | null;
  };
}

export interface InvitationPreview {
  valid: boolean;
  code: string;
  groupName: string | null;
  ownerName: string | null;
  planCode: GroupPlanCode | null;
  planName: string | null;
  expiresAt: string | null;
  seatsUsed: number;
  seatLimit: number;
  hasPersonalPaidPlan: boolean;
}

export type GroupServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

/** Thông điệp tiếng Việt ngắn gọn cho mọi mã lỗi nhóm trả từ máy chủ. */
export const GROUP_ERROR_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: 'Vui lòng đăng nhập để tiếp tục.',
  GROUP_OWNER_REQUIRED: 'Chỉ chủ nhóm được thực hiện thao tác này.',
  GROUP_NOT_ACTIVE: 'Gói nhóm đã hết hạn.',
  GROUP_FULL: 'Nhóm đã đủ 3 tài khoản.',
  PENDING_INVITES_FILL_SEATS: 'Các chỗ trống đã có lời mời đang chờ. Hãy hủy lời mời cũ trước.',
  INVALID_EMAIL: 'Email không hợp lệ.',
  CANNOT_INVITE_SELF: 'Không thể mời chính mình.',
  RATE_LIMITED: 'Có quá nhiều yêu cầu. Vui lòng thử lại sau.',
  INVITE_NOT_FOUND: 'Lời mời không hợp lệ.',
  INVITE_ALREADY_USED: 'Lời mời đã được sử dụng.',
  INVITE_REVOKED: 'Lời mời đã bị hủy.',
  INVITE_DECLINED: 'Lời mời đã bị từ chối.',
  INVITE_EXPIRED: 'Lời mời đã hết hạn.',
  INVITE_EMAIL_MISMATCH: 'Lời mời dành cho tài khoản khác.',
  CANNOT_JOIN_OWN_GROUP: 'Bạn là chủ nhóm này.',
  ALREADY_MEMBER: 'Bạn đã là thành viên nhóm này.',
  ALREADY_IN_OTHER_GROUP: 'Bạn đang thuộc một nhóm khác. Hãy rời nhóm đó trước.',
  JOIN_LIMIT_REACHED: 'Tài khoản đã tham gia nhóm quá số lần cho phép trong 30 ngày.',
  REJOIN_COOLDOWN: 'Bạn vừa rời nhóm này. Vui lòng thử lại sau.',
  REMOVAL_LIMIT_REACHED: 'Nhóm đã xóa thành viên quá số lần cho phép trong 30 ngày.',
  MEMBER_NOT_FOUND: 'Không tìm thấy thành viên.',
  CANNOT_REMOVE_OWNER: 'Không thể xóa chủ nhóm.',
  NOT_IN_GROUP: 'Bạn chưa thuộc nhóm nào.',
  OWNER_CANNOT_LEAVE: 'Chủ nhóm không thể rời nhóm.',
  INVALID_GROUP_NAME: 'Tên nhóm cần từ 2 đến 80 ký tự.',
  RPC_NOT_DEPLOYED: 'Tính năng gói nhóm chưa được kích hoạt trên máy chủ.',
  NETWORK_ERROR: 'Lỗi kết nối. Vui lòng thử lại.',
};

export function classifyGroupError(raw: string | null | undefined, pgCode?: string | null): { code: string; message: string } {
  const text = String(raw || '');
  if (pgCode === 'PGRST202' || pgCode === '42883' || /could not find the function/i.test(text)) {
    return { code: 'RPC_NOT_DEPLOYED', message: GROUP_ERROR_MESSAGES.RPC_NOT_DEPLOYED };
  }
  const upper = text.toUpperCase();
  // Mã dài/cụ thể hơn trước (VD INVITE_ALREADY_USED trước ALREADY_*)
  const codes = Object.keys(GROUP_ERROR_MESSAGES).sort((a, b) => b.length - a.length);
  for (const code of codes) {
    if (upper.includes(code)) return { code, message: GROUP_ERROR_MESSAGES[code] };
  }
  return { code: 'UNKNOWN_ERROR', message: 'Không thể thực hiện lúc này. Vui lòng thử lại.' };
}

const INVITE_TOKEN_REGEX = /^[0-9a-f]{64}$/;

export function isValidInviteToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && INVITE_TOKEN_REGEX.test(token.trim());
}

export function buildInviteLink(origin: string, token: string): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/?group_invite=${encodeURIComponent(token)}`;
}

export function readInviteTokenFromUrl(search?: string): string | null {
  const raw = typeof search === 'string' ? search : typeof window !== 'undefined' ? window.location.search : '';
  try {
    const value = new URLSearchParams(raw).get('group_invite');
    return isValidInviteToken(value) ? value!.trim() : null;
  } catch {
    return null;
  }
}

const PENDING_INVITE_KEY = 'eduflow_pending_group_invite';
/** Gợi ý giao diện: mở bảng giá ở chế độ Nhóm (chỉ là tùy chọn hiển thị, không liên quan quyền lợi). */
export const PRICING_SCOPE_HINT_KEY = 'eduflow_pricing_scope_hint';

/** Lưu tạm token (sessionStorage) để xử lý sau khi đăng nhập. Không dùng để xác định quyền. */
export function savePendingInviteToken(token: string): void {
  try {
    if (isValidInviteToken(token)) sessionStorage.setItem(PENDING_INVITE_KEY, token);
  } catch {
    /* ignore */
  }
}
export function readPendingInviteToken(): string | null {
  try {
    const v = sessionStorage.getItem(PENDING_INVITE_KEY);
    return isValidInviteToken(v) ? v : null;
  } catch {
    return null;
  }
}
export function clearPendingInviteToken(): void {
  try {
    sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    /* ignore */
  }
}

function client(custom?: SupabaseClient | null): SupabaseClient | null {
  if (custom !== undefined) return custom;
  return isSupabaseConfigured() ? supabase : null;
}

async function callRpc<T>(
  name: string,
  args: Record<string, unknown> | undefined,
  map: (raw: unknown) => T,
  custom?: SupabaseClient | null
): Promise<GroupServiceResult<T>> {
  const db = client(custom);
  if (!db) return { ok: false, code: 'NETWORK_ERROR', message: GROUP_ERROR_MESSAGES.NETWORK_ERROR };
  try {
    const { data, error } = args ? await db.rpc(name, args) : await db.rpc(name);
    if (error) {
      const c = classifyGroupError(error.message, (error as { code?: string }).code);
      return { ok: false, code: c.code, message: c.message };
    }
    return { ok: true, data: map(data) };
  } catch (err) {
    return { ok: false, code: 'NETWORK_ERROR', message: err instanceof Error ? GROUP_ERROR_MESSAGES.NETWORK_ERROR : 'Lỗi kết nối.' };
  }
}

const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || d);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function mapGroupPlanRow(row: Record<string, unknown>): GroupPlanRecord {
  return {
    planCode: row.plan_code === 'plus' ? 'plus' : 'basic',
    name: String(row.name || ''),
    priceMonthlyVnd: num(row.price_monthly_vnd),
    priceQuarterlyVnd: num(row.price_quarterly_vnd),
    priceYearlyVnd: num(row.price_yearly_vnd),
    seatLimit: num(row.seat_limit, 3),
    isPurchasable: Boolean(row.is_purchasable),
    purchasableCycles: Array.isArray(row.purchasable_cycles)
      ? (row.purchasable_cycles as unknown[]).filter(
          (c): c is 'monthly' | 'quarterly' | 'yearly' => c === 'monthly' || c === 'quarterly' || c === 'yearly'
        )
      : [],
    groupAiDailyLimit: num(row.group_ai_daily_limit),
    groupAiMonthlyLimit: num(row.group_ai_monthly_limit),
    memberAiDailyLimit: num(row.member_ai_daily_limit),
    memberAiMonthlyLimit: num(row.member_ai_monthly_limit),
    quotaStatus: row.quota_status === 'approved' ? 'approved' : 'pending_approval',
  };
}

/** Bảng giá nhóm công khai (bảng subscription_group_plans, RLS chỉ cho đọc). Trả [] nếu chưa triển khai. */
export async function getPublicGroupPlans(custom?: SupabaseClient | null): Promise<GroupServiceResult<GroupPlanRecord[]>> {
  const db = client(custom);
  if (!db) return { ok: false, code: 'NETWORK_ERROR', message: GROUP_ERROR_MESSAGES.NETWORK_ERROR };
  try {
    const { data, error } = await db
      .from('subscription_group_plans')
      .select(
        'plan_code, name, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd, seat_limit, is_purchasable, purchasable_cycles, group_ai_daily_limit, group_ai_monthly_limit, member_ai_daily_limit, member_ai_monthly_limit, quota_status'
      )
      .order('plan_code', { ascending: true });
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return { ok: false, code: 'RPC_NOT_DEPLOYED', message: GROUP_ERROR_MESSAGES.RPC_NOT_DEPLOYED };
      }
      return { ok: false, code: 'NETWORK_ERROR', message: GROUP_ERROR_MESSAGES.NETWORK_ERROR };
    }
    return { ok: true, data: (Array.isArray(data) ? data : []).map((r) => mapGroupPlanRow(r as Record<string, unknown>)) };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', message: GROUP_ERROR_MESSAGES.NETWORK_ERROR };
  }
}

export function mapMyGroup(raw: unknown): MyGroupView | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (!r.has_group) return null;
  const q = (r.quota && typeof r.quota === 'object' ? r.quota : {}) as Record<string, unknown>;
  return {
    hasGroup: true,
    role: r.role === 'owner' ? 'owner' : 'member',
    groupId: String(r.group_id || ''),
    name: String(r.name || ''),
    groupStatus: r.group_status === 'suspended' ? 'suspended' : r.group_status === 'archived' ? 'archived' : 'active',
    planCode: r.plan_code === 'plus' ? 'plus' : 'basic',
    planName: String(r.plan_name || ''),
    isActive: Boolean(r.is_active),
    subscriptionState: String(r.subscription_state || ''),
    billingCycle: str(r.billing_cycle),
    startedAt: str(r.started_at),
    expiresAt: str(r.expires_at),
    seatLimit: num(r.seat_limit, 3),
    seatsUsed: num(r.seats_used),
    ownerName: String(r.owner_name || 'Chủ nhóm'),
    members: (Array.isArray(r.members) ? r.members : []).map((m) => {
      const x = m as Record<string, unknown>;
      return {
        userId: str(x.user_id),
        displayName: String(x.display_name || 'Giáo viên'),
        email: str(x.email),
        role: x.role === 'owner' ? 'owner' : 'member',
        isMe: Boolean(x.is_me),
        joinedAt: String(x.joined_at || ''),
        monthlyUsed: x.monthly_used === null || x.monthly_used === undefined ? null : num(x.monthly_used),
        dailyUsed: x.daily_used === null || x.daily_used === undefined ? null : num(x.daily_used),
      } as GroupMemberView;
    }),
    invitations: (Array.isArray(r.invitations) ? r.invitations : []).map((i) => {
      const x = i as Record<string, unknown>;
      return { id: String(x.id), invitedEmail: str(x.invited_email), expiresAt: String(x.expires_at || ''), createdAt: String(x.created_at || '') };
    }),
    quota: {
      groupDailyLimit: num(q.group_daily_limit),
      groupDailyUsed: num(q.group_daily_used),
      groupMonthlyLimit: num(q.group_monthly_limit),
      groupMonthlyUsed: num(q.group_monthly_used),
      memberDailyLimit: num(q.member_daily_limit),
      memberMonthlyLimit: num(q.member_monthly_limit),
      monthlyResetsAt: str(q.monthly_resets_at),
      dailyResetsAt: str(q.daily_resets_at),
    },
  };
}

export const getMyGroup = (c?: SupabaseClient | null) => callRpc('get_my_group', undefined, mapMyGroup, c);

export const renameMyGroup = (name: string, c?: SupabaseClient | null) =>
  callRpc('rename_my_group', { p_name: name }, () => true, c);

export const createGroupInvitation = (email: string | null, c?: SupabaseClient | null) =>
  callRpc(
    'create_group_invitation',
    { p_email: email && email.trim() ? email.trim().toLowerCase() : null },
    (raw) => {
      const r = (raw || {}) as Record<string, unknown>;
      return { token: String(r.token || ''), expiresAt: String(r.expires_at || ''), invitationId: String(r.invitation_id || '') };
    },
    c
  );

export const revokeGroupInvitation = (invitationId: string, c?: SupabaseClient | null) =>
  callRpc('revoke_group_invitation', { p_invitation_id: invitationId }, () => true, c);

export const previewGroupInvitation = (token: string, c?: SupabaseClient | null) =>
  callRpc(
    'preview_group_invitation',
    { p_token: token },
    (raw): InvitationPreview => {
      const r = (raw || {}) as Record<string, unknown>;
      return {
        valid: Boolean(r.valid),
        code: String(r.code || 'INVITE_NOT_FOUND'),
        groupName: str(r.group_name),
        ownerName: str(r.owner_name),
        planCode: r.plan_code === 'plus' ? 'plus' : r.plan_code === 'basic' ? 'basic' : null,
        planName: str(r.plan_name),
        expiresAt: str(r.expires_at),
        seatsUsed: num(r.seats_used),
        seatLimit: num(r.seat_limit, 3),
        hasPersonalPaidPlan: Boolean(r.has_personal_paid_plan),
      };
    },
    c
  );

export const acceptGroupInvitation = (token: string, c?: SupabaseClient | null) =>
  callRpc('accept_group_invitation', { p_token: token }, () => true, c);

export const declineGroupInvitation = (token: string, c?: SupabaseClient | null) =>
  callRpc('decline_group_invitation', { p_token: token }, () => true, c);

export const removeGroupMember = (userId: string, c?: SupabaseClient | null) =>
  callRpc('remove_group_member', { p_member_user_id: userId }, () => true, c);

export const leaveMyGroup = (c?: SupabaseClient | null) => callRpc('leave_my_group', undefined, () => true, c);

export function usagePercent(used: number, limit: number): number {
  if (!limit || limit <= 0) return used > 0 ? 100 : 0;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}
