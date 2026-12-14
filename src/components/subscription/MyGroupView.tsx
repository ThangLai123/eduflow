import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle, Check, ChevronDown, Copy, Link2, Loader2, LogOut, Mail, Pencil, RefreshCw, UserMinus, UserPlus, Users, X,
} from 'lucide-react';
import {
  acceptGroupInvitation,
  acceptGroupInvitationById,
  buildInviteLink,
  clearPendingInviteToken,
  createGroupInvitation,
  declineGroupInvitation,
  declineGroupInvitationById,
  describeHistoryItem,
  getMyGroup,
  getMyGroupInvitations,
  invitableSeats,
  leaveMyGroup,
  previewGroupInvitation,
  readInviteTokenFromUrl,
  readPendingInviteToken,
  reissueGroupInvitation,
  removeGroupMember,
  renameMyGroup,
  respondGroupJoinRequest,
  revokeGroupInvitation,
  stripInviteFromAddressBar,
  usagePercent,
  PRICING_SCOPE_HINT_KEY,
  type GroupInvitationView,
  type GroupMemberView,
  type IncomingGroupInvitation,
  type InvitationPreview,
  type MyGroupView as MyGroupData,
} from '../../services/groupSubscriptionService';
import { listMyPaymentOrders } from '../../services/paymentOrderService';
import type { PaymentOrderRecord } from '../../types/paymentOrder';
import { useSubscription } from '../../context/SubscriptionContext';
import type { NavTab } from '../../types';

interface MyGroupViewProps {
  onNavigate?: (tab: NavTab) => void;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}
const fmtVnd = (n: number) => `${new Intl.NumberFormat('vi-VN').format(n)}đ`;

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const last = parts[parts.length - 1];
  return (parts.length > 1 ? parts[0][0] + last[0] : last.slice(0, 2)).toUpperCase();
}
const AVATAR_COLORS = ['bg-blue-100 text-blue-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-800'];

const Avatar: React.FC<{ name: string; idx: number; muted?: boolean }> = ({ name, idx, muted }) => (
  <span className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-xs font-extrabold ${muted ? 'bg-slate-100 text-slate-400 border border-dashed border-slate-300' : AVATAR_COLORS[idx % 3]}`} aria-hidden="true">
    {muted ? <UserPlus className="h-4 w-4" /> : initialsOf(name)}
  </span>
);

const QuotaBar: React.FC<{ label: string; used: number; limit: number; resetLabel?: string }> = ({ label, used, limit, resetLabel }) => {
  const pct = usagePercent(used, limit);
  const remaining = Math.max(0, limit - used);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700">{label}</span>
        <span className="text-slate-600"><strong className="text-slate-900">{used}</strong>/{limit} · còn {remaining}</span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`h-full rounded-full ${pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
      </div>
      {resetLabel && <p className="text-[11px] text-slate-500">{resetLabel}</p>}
    </div>
  );
};

const INVITE_CODE_TEXT: Record<string, string> = {
  INVITE_NOT_FOUND: 'Lời mời không hợp lệ hoặc đã được thay bằng liên kết mới.',
  INVITE_ALREADY_USED: 'Lời mời đã được sử dụng.',
  INVITE_REVOKED: 'Lời mời đã bị hủy.',
  INVITE_DECLINED: 'Lời mời đã bị từ chối.',
  INVITE_EXPIRED: 'Lời mời đã hết hạn. Hãy nhờ chủ nhóm gửi lời mời mới.',
  GROUP_NOT_ACTIVE: 'Gói nhóm đã hết hạn.',
  CANNOT_JOIN_OWN_GROUP: 'Bạn là chủ nhóm này.',
  ALREADY_MEMBER: 'Bạn đã là thành viên nhóm này.',
  ALREADY_IN_OTHER_GROUP: 'Bạn đang thuộc một nhóm khác. Hãy rời nhóm đó trước.',
  INVITE_EMAIL_MISMATCH: 'Lời mời dành cho email khác. Hãy đăng nhập đúng tài khoản được mời.',
  EMAIL_NOT_VERIFIED: 'Vui lòng xác minh email của bạn trước khi tham gia nhóm.',
  JOIN_ALREADY_REQUESTED: 'Bạn đã gửi yêu cầu. Hãy chờ chủ nhóm duyệt.',
  GROUP_FULL: 'Nhóm đã đủ 3 tài khoản.',
};

type Issued = { link: string; email: string | null; expiresAt: string };

export const MyGroupView: React.FC<MyGroupViewProps> = ({ onNavigate }) => {
  const subscriptionCtx = useSubscription();
  const [group, setGroup] = useState<MyGroupData | null>(null);
  const [incoming, setIncoming] = useState<IncomingGroupInvitation[]>([]);
  const [orders, setOrders] = useState<PaymentOrderRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [inviteToken, setInviteToken] = useState<string | null>(() => readInviteTokenFromUrl() || readPendingInviteToken());
  const [invitePreview, setInvitePreview] = useState<InvitationPreview | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [copied, setCopied] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [res, inc] = await Promise.all([getMyGroup(), getMyGroupInvitations()]);
    setLoading(false);
    if (inc.ok) setIncoming(inc.data);
    if (!res.ok) {
      setError(res.message);
      setGroup(null);
      return;
    }
    setGroup(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Lịch sử thanh toán nhóm: chỉ chủ nhóm (người thanh toán) – lấy từ đơn của chính mình
  useEffect(() => {
    if (!group || group.role !== 'owner' || orders !== null) return;
    void listMyPaymentOrders({ limit: 30 }).then((r) => setOrders(r.ok ? r.data.filter((o) => o.subscriptionScope === 'group') : []));
  }, [group, orders]);

  useEffect(() => {
    if (!inviteToken) return;
    stripInviteFromAddressBar();
    let cancelled = false;
    void previewGroupInvitation(inviteToken).then((res) => {
      if (cancelled) return;
      if (res.ok) setInvitePreview(res.data);
      else setInvitePreview({
        valid: false, code: res.code, groupName: null, ownerName: null, planCode: null, planName: null, expiresAt: null,
        seatsUsed: 0, seatLimit: 3, hasPersonalPaidPlan: false, requiresApproval: false, emailRestricted: false,
        leavesInactiveGroup: false, inviteExpiresAt: null,
      });
    });
    return () => { cancelled = true; };
  }, [inviteToken]);

  const closeInvite = () => {
    clearPendingInviteToken();
    setInviteToken(null);
    setInvitePreview(null);
  };

  const run = async (key: string, fn: () => Promise<{ ok: true } | { ok: false; message: string }>, success: string) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    const res = await fn();
    setBusy(null);
    if (!res.ok) {
      setError(res.message);
      return false;
    }
    setNotice(success);
    await Promise.all([load(), subscriptionCtx.refresh()]);
    return true;
  };

  const handleAcceptToken = async () => {
    if (!inviteToken) return;
    setBusy('accept');
    setError(null);
    const r = await acceptGroupInvitation(inviteToken);
    setBusy(null);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    closeInvite();
    setNotice(r.data.status === 'requested' ? 'Đã gửi yêu cầu. Bạn sẽ được thông báo khi chủ nhóm duyệt.' : 'Đã tham gia nhóm.');
    await Promise.all([load(), subscriptionCtx.refresh()]);
  };

  const createInvite = async (withEmail: boolean) => {
    setBusy(withEmail ? 'invite-email' : 'invite-link');
    setError(null);
    setNotice(null);
    setCopied(false);
    const email = withEmail ? inviteEmail.trim() : null;
    const res = await createGroupInvitation(email);
    setBusy(null);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setIssued({ link: buildInviteLink(window.location.origin, res.data.token), email: res.data.invitedEmail, expiresAt: res.data.expiresAt });
    setInviteEmail('');
    await load();
  };

  const reissue = async (inv: GroupInvitationView) => {
    setBusy(`reissue-${inv.id}`);
    setError(null);
    setCopied(false);
    const res = await reissueGroupInvitation(inv.id);
    setBusy(null);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setIssued({ link: buildInviteLink(window.location.origin, res.data.token), email: res.data.invitedEmail, expiresAt: res.data.expiresAt });
    setDialogOpen(true);
    await load();
  };

  const copyLink = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const goPricing = () => {
    try {
      sessionStorage.setItem(PRICING_SCOPE_HINT_KEY, 'group');
    } catch {
      /* ignore */
    }
    onNavigate?.('pricing');
  };

  const banner = (error || notice) && (
    <div className={`rounded-xl border px-3 py-2 text-xs flex items-center gap-2 ${error ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`} role={error ? 'alert' : 'status'}>
      {error ? <AlertCircle className="h-4 w-4 shrink-0" /> : <Check className="h-4 w-4 shrink-0" />}
      <span className="flex-1">{error || notice}</span>
      <button type="button" aria-label="Đóng thông báo" onClick={() => { setError(null); setNotice(null); }} className="p-0.5 cursor-pointer"><X className="h-3.5 w-3.5" /></button>
    </div>
  );

  // ------- Lời mời từ liên kết -------
  const invitationCard = inviteToken && invitePreview && (
    <div className="rounded-2xl border border-primary/30 bg-blue-50/60 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-slate-900">Lời mời tham gia nhóm</p>
          {invitePreview.groupName && (
            <p className="text-xs text-slate-600 mt-0.5">
              {invitePreview.groupName} · {(invitePreview.planCode || '').toUpperCase()} nhóm · {invitePreview.seatsUsed}/{invitePreview.seatLimit} tài khoản
            </p>
          )}
        </div>
        <button type="button" onClick={closeInvite} aria-label="Đóng lời mời" className="p-1 rounded-lg hover:bg-white cursor-pointer">
          <X className="h-4 w-4 text-slate-500" />
        </button>
      </div>
      {invitePreview.valid ? (
        <>
          <p className="text-xs text-slate-700">
            Chủ nhóm: <strong>{invitePreview.ownerName}</strong> · Quyền lợi đến {fmtDate(invitePreview.expiresAt)}
          </p>
          {invitePreview.hasPersonalPaidPlan && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Gói cá nhân của bạn được giữ nguyên. Hệ thống dùng gói có quyền lợi cao hơn.
            </p>
          )}
          {invitePreview.leavesInactiveGroup && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Nhóm cũ của bạn đã hết hạn. Khi tham gia nhóm này, bạn sẽ rời nhóm cũ.
            </p>
          )}
          <p className="text-[11px] text-slate-500">Mỗi thành viên có dữ liệu riêng. Nhóm chỉ dùng chung quyền lợi gói và hạn mức AI.</p>
          {invitePreview.requiresApproval && (
            <p className="text-[11px] text-slate-600">Đây là liên kết chung: chủ nhóm cần duyệt trước khi bạn vào nhóm.</p>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={busy === 'accept'} onClick={handleAcceptToken} className="min-h-[40px] px-4 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">
              {busy === 'accept' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {invitePreview.requiresApproval ? 'Gửi yêu cầu tham gia' : 'Chấp nhận lời mời'}
            </button>
            <button type="button" onClick={() => { void declineGroupInvitation(inviteToken); closeInvite(); }} className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer">
              Từ chối
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs font-semibold text-rose-700">{INVITE_CODE_TEXT[invitePreview.code] || 'Lời mời không hợp lệ.'}</p>
      )}
    </div>
  );

  // ------- Lời mời trong ứng dụng (gửi tới email đã xác minh của tôi) -------
  const incomingCard = incoming.length > 0 && (
    <div className="rounded-2xl border border-primary/30 bg-white p-4 space-y-2">
      <p className="text-sm font-bold text-slate-900">Lời mời đang chờ bạn</p>
      {incoming.map((inv) => (
        <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{inv.groupName} · {inv.planCode.toUpperCase()} nhóm</p>
            <p className="text-[11px] text-slate-500">Từ {inv.ownerName} · hết hạn lời mời {fmtDate(inv.inviteExpiresAt)}</p>
          </div>
          <div className="flex gap-1.5">
            <button type="button" disabled={busy === `in-${inv.id}`} onClick={() => run(`in-${inv.id}`, async () => {
              const r = await acceptGroupInvitationById(inv.id);
              return r.ok ? { ok: true } : r;
            }, 'Đã tham gia nhóm.')} className="h-9 px-3 rounded-lg bg-primary text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer">
              {busy === `in-${inv.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Chấp nhận
            </button>
            <button type="button" onClick={() => run(`dec-${inv.id}`, async () => {
              const r = await declineGroupInvitationById(inv.id);
              return r.ok ? { ok: true } : r;
            }, 'Đã từ chối lời mời.')} className="h-9 px-3 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer">Từ chối</button>
          </div>
        </div>
      ))}
    </div>
  );

  if (loading && !group) {
    return (
      <div className="max-w-3xl mx-auto py-10 flex items-center justify-center text-xs text-slate-600 gap-2">
        <Loader2 className="h-4 w-4 animate-spin" /> Đang tải nhóm...
      </div>
    );
  }

  if (!group) {
    return (
      <div className="max-w-3xl mx-auto space-y-3 pb-6">
        {invitationCard}
        {incomingCard}
        {banner}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3">
          <Users className="h-8 w-8 text-slate-400 mx-auto" />
          <div>
            <p className="text-sm font-bold text-slate-900">Bạn chưa tham gia nhóm nào</p>
            <p className="text-xs text-slate-600 mt-1">Gói nhóm dùng chung cho tối đa 3 giáo viên, mỗi người một tài khoản và dữ liệu riêng.</p>
          </div>
          <button type="button" onClick={goPricing} className="min-h-[40px] px-4 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer">
            Xem gói nhóm
          </button>
        </div>
      </div>
    );
  }

  const isOwner = group.role === 'owner';
  const q = group.quota;
  const openSeats = invitableSeats(group.seatLimit, group.seatsUsed, group.seatsReserved);
  const canInvite = isOwner && group.isActive && openSeats > 0;
  const me = group.members.find((m) => m.isMe);
  const pending = group.invitations.filter((i) => i.status === 'pending');
  const requests = group.invitations.filter((i) => i.status === 'requested');
  const emptySlots = isOwner ? openSeats : Math.max(0, group.seatLimit - group.seatsUsed);

  const memberRow = (m: GroupMemberView, idx: number) => (
    <li key={m.userId || `m-${idx}`} className="py-2.5 flex items-center gap-2.5">
      <Avatar name={m.displayName} idx={idx} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-900 truncate">
          {m.displayName}
          {m.isMe && <span className="text-slate-500 font-normal"> (bạn)</span>}
          {m.role === 'owner' && <span className="ml-1.5 px-1.5 py-px rounded bg-slate-100 text-[10px] text-slate-600">Chủ nhóm</span>}
        </p>
        <p className="text-[11px] text-slate-500 truncate">
          {m.email ? `${m.email} · ` : ''}{m.monthlyUsed !== null ? `${m.monthlyUsed} lượt AI tháng này` : 'Thành viên'}
        </p>
      </div>
      {isOwner && m.role === 'member' && m.userId && (
        confirmRemove === m.userId ? (
          <span className="flex items-center gap-1 shrink-0">
            <button type="button" disabled={busy === 'remove'} onClick={async () => {
              const uid = m.userId!;
              await run('remove', async () => {
                const r = await removeGroupMember(uid);
                return r.ok ? { ok: true } : r;
              }, 'Đã xóa thành viên. Dữ liệu của họ được giữ nguyên.');
              setConfirmRemove(null);
            }} className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer">Xóa khỏi nhóm</button>
            <button type="button" onClick={() => setConfirmRemove(null)} className="h-8 px-2 text-[11px] text-slate-600 cursor-pointer">Hủy</button>
          </span>
        ) : (
          <button type="button" aria-label={`Xóa ${m.displayName} khỏi nhóm`} onClick={() => setConfirmRemove(m.userId)} className="p-2 rounded-lg hover:bg-rose-50 cursor-pointer shrink-0">
            <UserMinus className="h-4 w-4 text-rose-600" />
          </button>
        )
      )}
    </li>
  );

  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-6">
      {invitationCard}
      {!isOwner && !group.isActive && incomingCard}
      {banner}

      {/* Thông tin nhóm */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {renaming ? (
              <form className="flex items-center gap-1.5" onSubmit={async (e) => {
                e.preventDefault();
                const ok = await run('rename', async () => {
                  const r = await renameMyGroup(nameDraft);
                  return r.ok ? { ok: true } : r;
                }, 'Đã đổi tên nhóm.');
                if (ok) setRenaming(false);
              }}>
                <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={80} aria-label="Tên nhóm" className="h-9 px-2.5 rounded-lg border border-slate-300 text-sm w-56 max-w-full" autoFocus />
                <button type="submit" disabled={busy === 'rename'} className="h-9 px-3 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">Lưu</button>
                <button type="button" onClick={() => setRenaming(false)} className="h-9 px-2 rounded-lg text-xs text-slate-600 cursor-pointer">Hủy</button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-extrabold text-slate-900 truncate">{group.name}</h2>
                {isOwner && (
                  <button type="button" aria-label="Đổi tên nhóm" onClick={() => { setNameDraft(group.name); setRenaming(true); }} className="p-1 rounded hover:bg-slate-100 cursor-pointer">
                    <Pencil className="h-3.5 w-3.5 text-slate-500" />
                  </button>
                )}
              </div>
            )}
            <p className="text-xs text-slate-600 mt-0.5">{isOwner ? 'Bạn là chủ nhóm' : `Chủ nhóm: ${group.ownerName}`}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${group.planCode === 'plus' ? 'bg-primary text-white' : 'bg-blue-50 text-primary border border-blue-200'}`}>
              {group.planCode.toUpperCase()} NHÓM
            </span>
            <button type="button" onClick={() => void load()} aria-label="Làm mới" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
              <RefreshCw className={`h-4 w-4 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            <p className="text-[11px] text-slate-500">Trạng thái</p>
            <p className={`font-bold mt-0.5 ${group.isActive ? 'text-emerald-700' : 'text-rose-700'}`}>
              {group.groupStatus === 'suspended' ? 'Tạm khóa' : group.isActive ? 'Đang hoạt động' : 'Đã hết hạn'}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            <p className="text-[11px] text-slate-500">Hết hạn</p>
            <p className="font-bold text-slate-900 mt-0.5">{fmtDate(group.expiresAt)}</p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            <p className="text-[11px] text-slate-500">Thành viên</p>
            <p className="font-bold text-slate-900 mt-0.5">{group.seatsUsed}/{group.seatLimit}</p>
          </div>
        </div>

        {isOwner && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={goPricing} className="min-h-[40px] px-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer">
              {group.isActive ? 'Gia hạn' : 'Gia hạn nhóm'}
            </button>
            {group.planCode === 'basic' && group.isActive && (
              <button type="button" onClick={goPricing} className="min-h-[40px] px-3.5 rounded-xl border border-primary/40 text-primary bg-white text-xs font-bold cursor-pointer">
                Nâng cấp lên PLUS nhóm
              </button>
            )}
          </div>
        )}
      </div>

      {/* Thành viên & chỗ trống */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-slate-900">Thành viên</p>
          {isOwner && (canInvite
            ? <button type="button" onClick={() => { setIssued(null); setDialogOpen(true); }} className="h-9 px-3 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"><UserPlus className="h-4 w-4" /> Mời thành viên</button>
            : <span className="text-[11px] font-semibold text-slate-500">{!group.isActive ? 'Gia hạn để mời thêm' : group.seatsUsed >= group.seatLimit ? 'Đã đủ thành viên' : 'Các chỗ trống đang chờ phản hồi'}</span>)}
        </div>
        <ul className="divide-y divide-slate-100">
          {group.members.map(memberRow)}

          {isOwner && requests.map((inv) => (
            <li key={inv.id} className="py-2.5 flex items-center gap-2.5">
              <Avatar name={inv.requesterName || '?'} idx={2} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 truncate">{inv.requesterName || 'Giáo viên'}</p>
                <p className="text-[11px] text-amber-700">Xin tham gia qua liên kết · chờ bạn duyệt</p>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button type="button" disabled={busy === `ap-${inv.id}`} onClick={() => run(`ap-${inv.id}`, async () => {
                  const r = await respondGroupJoinRequest(inv.id, true);
                  return r.ok ? { ok: true } : r;
                }, 'Đã duyệt thành viên mới.')} className="h-8 px-2.5 rounded-lg bg-primary text-white text-[11px] font-bold cursor-pointer">Duyệt</button>
                <button type="button" onClick={() => run(`rj-${inv.id}`, async () => {
                  const r = await respondGroupJoinRequest(inv.id, false);
                  return r.ok ? { ok: true } : r;
                }, 'Đã từ chối yêu cầu.')} className="h-8 px-2.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer">Từ chối</button>
              </div>
            </li>
          ))}

          {isOwner && pending.map((inv) => (
            <li key={inv.id} className="py-2.5 flex items-center gap-2.5">
              <span className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center bg-slate-50 border border-dashed border-slate-300 text-slate-400" aria-hidden="true">
                {inv.invitedEmail ? <Mail className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-700 truncate">{inv.invitedEmail || 'Liên kết mời chung'}</p>
                <p className="text-[11px] text-slate-500">Đang chờ · gửi {fmtDate(inv.createdAt)} · hết hạn {fmtDate(inv.expiresAt)}</p>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button type="button" disabled={busy === `reissue-${inv.id}`} onClick={() => void reissue(inv)} className="h-8 px-2.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer" title="Liên kết cũ sẽ mất hiệu lực">Tạo lại liên kết</button>
                <button type="button" disabled={busy === `revoke-${inv.id}`} onClick={() => run(`revoke-${inv.id}`, async () => {
                  const r = await revokeGroupInvitation(inv.id);
                  return r.ok ? { ok: true } : r;
                }, 'Đã hủy lời mời.')} className="h-8 px-2.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-rose-700 cursor-pointer">Hủy</button>
              </div>
            </li>
          ))}

          {Array.from({ length: emptySlots }).map((_, i) => (
            <li key={`empty-${i}`} className="py-2.5 flex items-center gap-2.5">
              <Avatar name="" idx={0} muted />
              <p className="flex-1 text-xs text-slate-500">Chỗ trống</p>
              {canInvite && (
                <button type="button" onClick={() => { setIssued(null); setDialogOpen(true); }} className="h-8 px-2.5 rounded-lg border border-primary/40 text-primary text-[11px] font-bold cursor-pointer">Mời</button>
              )}
            </li>
          ))}
        </ul>

        {!isOwner && (
          <div className="pt-2 border-t border-slate-100">
            {confirmLeave ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-700">Rời nhóm? Bạn sẽ về gói của riêng mình, dữ liệu giữ nguyên.</span>
                <button type="button" disabled={busy === 'leave'} onClick={() => run('leave', async () => {
                  const r = await leaveMyGroup();
                  return r.ok ? { ok: true } : r;
                }, 'Bạn đã rời nhóm.')} className="h-8 px-3 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer">Xác nhận rời nhóm</button>
                <button type="button" onClick={() => setConfirmLeave(false)} className="h-8 px-2 text-[11px] text-slate-600 cursor-pointer">Hủy</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmLeave(true)} className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer">
                <LogOut className="h-4 w-4" /> Rời nhóm
              </button>
            )}
          </div>
        )}
      </div>

      {/* Hạn mức AI */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-sm font-bold text-slate-900">Hạn mức AI dùng chung</p>
        <QuotaBar label="Cả nhóm · tháng này" used={q.groupMonthlyUsed} limit={q.groupMonthlyLimit} resetLabel={`Làm mới ${fmtDate(q.monthlyResetsAt)}`} />
        <QuotaBar label="Cả nhóm · hôm nay" used={q.groupDailyUsed} limit={q.groupDailyLimit} />
        {me && me.monthlyUsed !== null && (
          <QuotaBar label="Của bạn trong nhóm · tháng này" used={me.monthlyUsed} limit={q.memberMonthlyLimit} />
        )}
        <p className="text-[11px] text-slate-500">Mỗi người tối đa {q.memberDailyLimit} lượt/ngày, {q.memberMonthlyLimit} lượt/tháng trong hạn mức chung.</p>
      </div>

      {/* Chủ nhóm: lịch sử & thanh toán */}
      {isOwner && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="w-full flex items-center justify-between text-sm font-bold text-slate-900 cursor-pointer" aria-expanded={showHistory}>
            Lịch sử nhóm & thanh toán
            <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform ${showHistory ? 'rotate-180' : ''}`} />
          </button>
          {showHistory && (
            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 mb-1">Thành viên</p>
                {group.history.length === 0 ? <p className="text-xs text-slate-500">Chưa có thay đổi.</p> : (
                  <ul className="space-y-1">
                    {group.history.map((h, i) => (
                      <li key={i} className="text-xs text-slate-700 flex justify-between gap-2">
                        <span className="truncate">{describeHistoryItem(h)}</span>
                        <span className="text-slate-400 shrink-0">{fmtDate(h.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500 mb-1">Thanh toán</p>
                {orders === null ? <p className="text-xs text-slate-500">Đang tải...</p> : orders.length === 0 ? <p className="text-xs text-slate-500">Chưa có giao dịch.</p> : (
                  <ul className="space-y-1">
                    {orders.map((o) => (
                      <li key={o.id} className="text-xs text-slate-700 flex justify-between gap-2">
                        <span className="truncate">{o.planCode.toUpperCase()} nhóm · {o.status === 'paid' ? 'Đã thanh toán' : o.status === 'pending' ? 'Chờ thanh toán' : 'Không thành công'}</span>
                        <span className="shrink-0">{fmtVnd(o.paidAmountVnd ?? o.amountVnd)} · {fmtDate(o.paidAt || o.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Hộp thoại mời thành viên (bottom sheet trên điện thoại) */}
      {dialogOpen && isOwner && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Mời thành viên" onClick={(e) => { if (e.target === e.currentTarget) setDialogOpen(false); }}>
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white p-4 space-y-3 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">Mời thành viên</p>
              <button type="button" aria-label="Đóng" onClick={() => setDialogOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="h-4 w-4 text-slate-500" /></button>
            </div>
            {issued ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-700">
                  {issued.email
                    ? <>Đã tạo lời mời cho <strong>{issued.email}</strong>. Nếu email này đã có tài khoản EduFlow, người nhận sẽ thấy lời mời trong ứng dụng. Hãy gửi thêm liên kết bên dưới qua Zalo, Messenger hoặc email.</>
                    : <>Gửi liên kết này cho người bạn muốn mời. Bạn sẽ duyệt trước khi họ vào nhóm.</>}
                </p>
                <div className="flex gap-1.5">
                  <input readOnly value={issued.link} aria-label="Liên kết mời" className="h-10 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] flex-1 min-w-0" onFocus={(e) => e.currentTarget.select()} />
                  <button type="button" onClick={copyLink} className="h-10 px-3 rounded-lg bg-primary text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Đã sao chép' : 'Sao chép'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">Dùng một lần · hết hạn {fmtDate(issued.expiresAt)}. EduFlow không tự gửi email.</p>
                <button type="button" onClick={() => setDialogOpen(false)} className="w-full h-10 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">Xong</button>
              </div>
            ) : (
              <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); void createInvite(true); }}>
                <p className="text-[11px] text-slate-500">Còn {openSeats} chỗ trống. Người được mời dùng tài khoản EduFlow riêng của họ.</p>
                <label className="block text-xs font-semibold text-slate-700">Email người được mời
                  <input type="email" required value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="ten@truong.edu.vn" autoComplete="off" className="mt-1 h-10 w-full px-3 rounded-xl border border-slate-300 text-sm" />
                </label>
                <button type="submit" disabled={busy === 'invite-email' || !inviteEmail.trim()} className="w-full h-10 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer">
                  {busy === 'invite-email' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Tạo lời mời
                </button>
                <button type="button" disabled={busy === 'invite-link'} onClick={() => void createInvite(false)} className="w-full h-10 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer">
                  {busy === 'invite-link' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Tạo liên kết chung (bạn duyệt người vào)
                </button>
                {error && <p className="text-[11px] text-rose-700" role="alert">{error}</p>}
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default MyGroupView;
