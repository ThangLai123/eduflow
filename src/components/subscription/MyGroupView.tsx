import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Copy, Loader2, LogOut, Pencil, RefreshCw, UserMinus, UserPlus, Users, X } from 'lucide-react';
import {
  acceptGroupInvitation,
  buildInviteLink,
  clearPendingInviteToken,
  createGroupInvitation,
  declineGroupInvitation,
  getMyGroup,
  leaveMyGroup,
  previewGroupInvitation,
  readInviteTokenFromUrl,
  readPendingInviteToken,
  removeGroupMember,
  renameMyGroup,
  revokeGroupInvitation,
  usagePercent,
  PRICING_SCOPE_HINT_KEY,
  type InvitationPreview,
  type MyGroupView as MyGroupData,
} from '../../services/groupSubscriptionService';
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

const QuotaBar: React.FC<{ label: string; used: number; limit: number; resetLabel?: string }> = ({ label, used, limit, resetLabel }) => {
  const pct = usagePercent(used, limit);
  const remaining = Math.max(0, limit - used);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700">{label}</span>
        <span className="text-slate-600">
          <strong className="text-slate-900">{used}</strong>/{limit} · còn {remaining}
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`h-full rounded-full ${pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
      </div>
      {resetLabel && <p className="text-[11px] text-slate-500">{resetLabel}</p>}
    </div>
  );
};

const INVITE_CODE_TEXT: Record<string, string> = {
  INVITE_NOT_FOUND: 'Lời mời không hợp lệ.',
  INVITE_ALREADY_USED: 'Lời mời đã được sử dụng.',
  INVITE_REVOKED: 'Lời mời đã bị hủy.',
  INVITE_DECLINED: 'Lời mời đã bị từ chối.',
  INVITE_EXPIRED: 'Lời mời đã hết hạn.',
  GROUP_NOT_ACTIVE: 'Gói nhóm đã hết hạn.',
  CANNOT_JOIN_OWN_GROUP: 'Bạn là chủ nhóm này.',
  ALREADY_MEMBER: 'Bạn đã là thành viên nhóm này.',
  ALREADY_IN_OTHER_GROUP: 'Bạn đang thuộc một nhóm khác. Hãy rời nhóm đó trước.',
  INVITE_EMAIL_MISMATCH: 'Lời mời dành cho tài khoản khác.',
  GROUP_FULL: 'Nhóm đã đủ 3 tài khoản.',
};

export const MyGroupView: React.FC<MyGroupViewProps> = ({ onNavigate }) => {
  const subscriptionCtx = useSubscription();
  const [group, setGroup] = useState<MyGroupData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [inviteToken, setInviteToken] = useState<string | null>(() => readInviteTokenFromUrl() || readPendingInviteToken());
  const [invitePreview, setInvitePreview] = useState<InvitationPreview | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await getMyGroup();
    setLoading(false);
    if (!res.ok) {
      setError(res.message);
      setGroup(null);
      return;
    }
    setError(null);
    setGroup(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    void previewGroupInvitation(inviteToken).then((res) => {
      if (cancelled) return;
      if (res.ok) setInvitePreview(res.data);
      else setInvitePreview({ valid: false, code: res.code, groupName: null, ownerName: null, planCode: null, planName: null, expiresAt: null, seatsUsed: 0, seatLimit: 3, hasPersonalPaidPlan: false });
    });
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const clearInviteFromUrl = () => {
    clearPendingInviteToken();
    setInviteToken(null);
    setInvitePreview(null);
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete('group_invite');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const afterChange = async (message: string) => {
    setNotice(message);
    await Promise.all([load(), subscriptionCtx.refresh()]);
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
    await afterChange(success);
    return true;
  };

  const handleAccept = async () => {
    if (!inviteToken) return;
    const ok = await run('accept', async () => {
      const r = await acceptGroupInvitation(inviteToken);
      return r.ok ? { ok: true } : r;
    }, 'Đã tham gia nhóm.');
    if (ok) clearInviteFromUrl();
  };

  const handleDecline = async () => {
    if (!inviteToken) return;
    await declineGroupInvitation(inviteToken);
    clearInviteFromUrl();
  };

  const handleCreateInvite = async () => {
    setBusy('invite');
    setError(null);
    setNotice(null);
    setCopied(false);
    const res = await createGroupInvitation(inviteEmail.trim() || null);
    setBusy(null);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setCreatedLink(buildInviteLink(window.location.origin, res.data.token));
    setInviteEmail('');
    await load();
  };

  const handleCopy = async () => {
    if (!createdLink) return;
    try {
      await navigator.clipboard.writeText(createdLink);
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

  const invitationCard = inviteToken && invitePreview && (
    <div className="rounded-2xl border border-primary/30 bg-blue-50/60 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-slate-900">Lời mời tham gia nhóm</p>
          {invitePreview.groupName && (
            <p className="text-xs text-slate-600 mt-0.5">
              {invitePreview.groupName} · {invitePreview.planName} · {invitePreview.seatsUsed}/{invitePreview.seatLimit} tài khoản
            </p>
          )}
        </div>
        <button type="button" onClick={clearInviteFromUrl} aria-label="Đóng" className="p-1 rounded-lg hover:bg-white cursor-pointer">
          <X className="h-4 w-4 text-slate-500" />
        </button>
      </div>
      {invitePreview.valid ? (
        <>
          {invitePreview.ownerName && <p className="text-xs text-slate-700">Chủ nhóm: <strong>{invitePreview.ownerName}</strong> · Hết hạn gói: {fmtDate(invitePreview.expiresAt)}</p>}
          {invitePreview.hasPersonalPaidPlan && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Gói cá nhân của bạn vẫn giữ nguyên. Hệ thống dùng gói có quyền lợi cao hơn.
            </p>
          )}
          <p className="text-[11px] text-slate-500">Nhóm chỉ dùng chung quyền lợi gói và hạn mức AI. Lớp học, học sinh, tài liệu của bạn vẫn riêng tư.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy === 'accept'} onClick={handleAccept} className="min-h-[40px] px-4 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">
              {busy === 'accept' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Tham gia nhóm
            </button>
            <button type="button" onClick={handleDecline} className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer">
              Từ chối
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs font-semibold text-rose-700">{INVITE_CODE_TEXT[invitePreview.code] || 'Lời mời không hợp lệ.'}</p>
      )}
    </div>
  );

  if (loading && !group) {
    return (
      <div className="max-w-3xl mx-auto py-10 flex items-center justify-center text-xs text-slate-600 gap-2">
        <Loader2 className="h-4 w-4 animate-spin" /> Đang tải nhóm...
      </div>
    );
  }

  const banner = (error || notice) && (
    <div className={`rounded-xl border px-3 py-2 text-xs flex items-center gap-2 ${error ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`} role={error ? 'alert' : 'status'}>
      {error ? <AlertCircle className="h-4 w-4 shrink-0" /> : <Check className="h-4 w-4 shrink-0" />}
      <span>{error || notice}</span>
    </div>
  );

  if (!group) {
    return (
      <div className="max-w-3xl mx-auto space-y-3 pb-6">
        {invitationCard}
        {banner}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3">
          <Users className="h-8 w-8 text-slate-400 mx-auto" />
          <div>
            <p className="text-sm font-bold text-slate-900">Bạn chưa thuộc nhóm nào</p>
            <p className="text-xs text-slate-600 mt-1">Gói nhóm cho tối đa 3 giáo viên, mỗi người một tài khoản riêng.</p>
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
  const freeSeats = Math.max(0, group.seatLimit - group.seatsUsed);
  const canInvite = isOwner && group.isActive && freeSeats > group.invitations.length;
  const me = group.members.find((m) => m.isMe);

  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-6">
      {invitationCard}
      {banner}

      {/* Thông tin nhóm */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {renaming ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await run('rename', async () => {
                    const r = await renameMyGroup(nameDraft);
                    return r.ok ? { ok: true } : r;
                  }, 'Đã đổi tên nhóm.');
                  if (ok) setRenaming(false);
                }}
              >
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
            <p className="text-xs text-slate-600 mt-0.5">
              {isOwner ? 'Bạn là chủ nhóm' : `Chủ nhóm: ${group.ownerName}`}
            </p>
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

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            <p className="text-[11px] text-slate-500">Trạng thái</p>
            <p className={`font-bold mt-0.5 ${group.isActive ? 'text-emerald-700' : 'text-rose-700'}`}>
              {group.groupStatus === 'suspended' ? 'Tạm khóa' : group.isActive ? 'Đang hoạt động' : 'Gói nhóm đã hết hạn'}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            <p className="text-[11px] text-slate-500">Bắt đầu</p>
            <p className="font-bold text-slate-900 mt-0.5">{fmtDate(group.startedAt)}</p>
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

      {/* Hạn mức AI */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-sm font-bold text-slate-900">Hạn mức AI</p>
        <QuotaBar label="Nhóm · tháng này" used={q.groupMonthlyUsed} limit={q.groupMonthlyLimit} resetLabel={`Làm mới ${fmtDate(q.monthlyResetsAt)}`} />
        <QuotaBar label="Nhóm · hôm nay" used={q.groupDailyUsed} limit={q.groupDailyLimit} />
        {me && me.monthlyUsed !== null && (
          <QuotaBar label="Của bạn · tháng này" used={subscriptionCtx.aiMonthlyUsed} limit={q.memberMonthlyLimit} />
        )}
        <p className="text-[11px] text-slate-500">Mỗi thành viên tối đa {q.memberDailyLimit} lượt/ngày, {q.memberMonthlyLimit} lượt/tháng trong hạn mức chung của nhóm.</p>
      </div>

      {/* Thành viên */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-sm font-bold text-slate-900">Thành viên</p>
        <ul className="divide-y divide-slate-100">
          {group.members.map((m, idx) => (
            <li key={m.userId || `m-${idx}`} className="py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {m.displayName}
                  {m.isMe && <span className="text-slate-500 font-normal"> (bạn)</span>}
                  {m.role === 'owner' && <span className="ml-1.5 px-1.5 py-px rounded bg-slate-100 text-[10px] text-slate-600">Chủ nhóm</span>}
                </p>
                {m.email && <p className="text-[11px] text-slate-500 truncate">{m.email}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {m.monthlyUsed !== null && <span className="text-[11px] text-slate-600">{m.monthlyUsed} lượt/tháng</span>}
                {isOwner && m.role === 'member' && m.userId && (
                  confirmRemove === m.userId ? (
                    <span className="flex items-center gap-1">
                      <button type="button" disabled={busy === 'remove'} onClick={async () => {
                        const uid = m.userId!;
                        await run('remove', async () => {
                          const r = await removeGroupMember(uid);
                          return r.ok ? { ok: true } : r;
                        }, 'Đã xóa thành viên.');
                        setConfirmRemove(null);
                      }} className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer">Xác nhận xóa</button>
                      <button type="button" onClick={() => setConfirmRemove(null)} className="h-8 px-2 text-[11px] text-slate-600 cursor-pointer">Hủy</button>
                    </span>
                  ) : (
                    <button type="button" aria-label={`Xóa ${m.displayName}`} onClick={() => setConfirmRemove(m.userId)} className="p-1.5 rounded-lg hover:bg-rose-50 cursor-pointer">
                      <UserMinus className="h-4 w-4 text-rose-600" />
                    </button>
                  )
                )}
              </div>
            </li>
          ))}
        </ul>

        {isOwner && group.invitations.length > 0 && (
          <div className="pt-1 space-y-1">
            <p className="text-[11px] font-semibold text-slate-500">Lời mời đang chờ</p>
            {group.invitations.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-700 truncate">{inv.invitedEmail || 'Liên kết mời'} · hết hạn {fmtDate(inv.expiresAt)}</span>
                <button type="button" disabled={busy === `revoke-${inv.id}`} onClick={() => run(`revoke-${inv.id}`, async () => {
                  const r = await revokeGroupInvitation(inv.id);
                  return r.ok ? { ok: true } : r;
                }, 'Đã hủy lời mời.')} className="h-8 px-2.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer">Hủy lời mời</button>
              </div>
            ))}
          </div>
        )}

        {isOwner && (
          <div className="pt-2 border-t border-slate-100 space-y-2">
            {canInvite ? (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Email tài khoản EduFlow (không bắt buộc)"
                  aria-label="Email người được mời"
                  className="h-10 px-3 rounded-xl border border-slate-300 text-xs flex-1 min-w-0"
                />
                <button type="button" disabled={busy === 'invite'} onClick={handleCreateInvite} className="h-10 px-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer">
                  {busy === 'invite' ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  Tạo liên kết mời
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                {!group.isActive ? 'Gia hạn để mời thêm thành viên.' : freeSeats === 0 ? 'Nhóm đã đủ 3 tài khoản.' : 'Các chỗ trống đã có lời mời đang chờ.'}
              </p>
            )}
            {createdLink && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 space-y-1.5">
                <p className="text-[11px] text-emerald-800">Gửi liên kết này cho người được mời. Liên kết dùng một lần, hết hạn sau 72 giờ.</p>
                <div className="flex gap-1.5">
                  <input readOnly value={createdLink} aria-label="Liên kết mời" className="h-9 px-2.5 rounded-lg border border-emerald-200 bg-white text-[11px] flex-1 min-w-0" onFocus={(e) => e.currentTarget.select()} />
                  <button type="button" onClick={handleCopy} className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Đã sao chép' : 'Sao chép'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {!isOwner && (
          <div className="pt-2 border-t border-slate-100">
            {confirmLeave ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-700">Rời nhóm? Dữ liệu cá nhân của bạn được giữ nguyên.</span>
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
    </div>
  );
};

export default MyGroupView;
