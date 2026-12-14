import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Gift, Loader2, Tag, Users, Wallet } from 'lucide-react';
import {
  applyAffiliate,
  buildReferralLink,
  claimMyReward,
  getMyAffiliateDashboard,
  getMyOffers,
  getMyReferralCenter,
  getMyRewards,
  type AffiliateDashboard,
  type OfferItem,
  type ReferralCenter,
  type RewardItem,
} from '../../services/growthService';
import { useSubscription } from '../../context/SubscriptionContext';
import type { NavTab } from '../../types';

type Tab = 'offers' | 'referral' | 'rewards' | 'affiliate';

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
};
const vnd = (v: number) => `${new Intl.NumberFormat('vi-VN').format(v)}đ`;

const REWARD_STATUS: Record<RewardItem['status'], string> = { pending: 'Chờ sử dụng', granted: 'Đã cấp', revoked: 'Đã thu hồi', expired: 'Hết hạn' };

export const OffersCenterView: React.FC<{ onNavigate?: (tab: NavTab) => void }> = ({ onNavigate }) => {
  const subscriptionCtx = useSubscription();
  const [tab, setTab] = useState<Tab>('offers');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [center, setCenter] = useState<ReferralCenter | null>(null);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [aff, setAff] = useState<AffiliateDashboard | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [payoutName, setPayoutName] = useState('');
  const [payoutDetails, setPayoutDetails] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [o, c, r, a] = await Promise.all([getMyOffers(), getMyReferralCenter(), getMyRewards(), getMyAffiliateDashboard()]);
    setLoading(false);
    if (o.ok) setOffers(o.data);
    if (c.ok) setCenter(c.data);
    if (r.ok) setRewards(r.data);
    if (a.ok) setAff(a.data);
    const firstErr = [o, c, r, a].find((x) => !x.ok);
    setError(firstErr && !firstErr.ok ? firstErr.message : null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const link = center?.code ? buildReferralLink(window.location.origin, center.code) : '';
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode; show: boolean }> = [
    { id: 'offers', label: 'Ưu đãi của tôi', icon: <Tag className="h-4 w-4" />, show: true },
    { id: 'referral', label: 'Giới thiệu bạn bè', icon: <Users className="h-4 w-4" />, show: true },
    { id: 'rewards', label: 'Phần thưởng', icon: <Gift className="h-4 w-4" />, show: true },
    { id: 'affiliate', label: 'Cộng tác viên', icon: <Wallet className="h-4 w-4" />, show: Boolean(center?.affiliateEnabled || (aff && aff.status !== 'none')) },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-6">
      <div role="tablist" aria-label="Ưu đãi và giới thiệu" className="flex flex-wrap gap-1.5">
        {tabs.filter((t) => t.show).map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} type="button" onClick={() => setTab(t.id)}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${tab === t.id ? 'bg-primary text-white border-primary' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {(notice || error) && (
        <div role={error ? 'alert' : 'status'} className={`rounded-xl border px-3 py-2 text-xs ${error ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
          {error || notice}
        </div>
      )}

      {loading ? (
        <div className="py-10 flex justify-center text-xs text-slate-600 gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải...</div>
      ) : tab === 'offers' ? (
        <div className="space-y-2">
          {offers.length === 0 && <p className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-600">Hiện chưa có ưu đãi phù hợp với tài khoản của bạn.</p>}
          {offers.map((o) => (
            <div key={o.id} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900">{o.name}</p>
                <p className="text-xs text-slate-600">{o.discountLabel} · {o.plans.map((p) => p.toUpperCase()).join(', ')}{o.scopes.includes('group') && !o.scopes.includes('personal') ? ' · gói nhóm' : ''} · đến {fmtDate(o.endsAt)}</p>
              </div>
              {o.code ? (
                <button type="button" onClick={() => copy(o.code!)} className="h-9 px-3 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-bold font-mono inline-flex items-center gap-1.5 cursor-pointer">
                  {o.code} <Copy className="h-3.5 w-3.5" />
                </button>
              ) : (
                <span className="text-[11px] font-semibold text-emerald-700">Tự động áp dụng</span>
              )}
            </div>
          ))}
          <p className="text-[11px] text-slate-500 px-1">Mỗi đơn hàng chỉ áp dụng một ưu đãi có lợi nhất. Nhập mã tại bước thanh toán.</p>
          <button type="button" onClick={() => onNavigate?.('pricing')} className="h-9 px-3 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">Xem bảng giá</button>
        </div>
      ) : tab === 'referral' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          {!center?.referralEnabled ? (
            <p className="text-xs text-slate-600">Chương trình giới thiệu hiện chưa mở.</p>
          ) : (
            <>
              <p className="text-xs text-slate-700">Đồng nghiệp đăng ký qua liên kết của bạn được ưu đãi lần mua đầu. Khi họ thanh toán gói, bạn nhận <strong>{center.referrerRewardDays} ngày</strong> cộng vào gói cá nhân trả phí.</p>
              <div className="flex gap-1.5">
                <input readOnly value={link} aria-label="Liên kết giới thiệu" onFocus={(e) => e.currentTarget.select()} className="h-10 px-3 rounded-xl border border-slate-300 text-xs flex-1 min-w-0" />
                <button type="button" onClick={() => copy(link)} className="h-10 px-3 rounded-xl bg-primary text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Đã sao chép' : 'Sao chép'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">Mã của bạn: <span className="font-mono font-bold text-slate-700">{center.code}</span></p>
            </>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {[['Đã giới thiệu', center?.invitedCount ?? 0], ['Thành công', center?.qualifiedCount ?? 0], ['Ngày đã cộng', center?.rewardDaysGranted ?? 0], ['Ngày chờ cộng', center?.rewardDaysPending ?? 0]].map(([k, v]) => (
              <div key={String(k)} className="rounded-xl bg-slate-50 border border-slate-200 p-2.5"><p className="text-[11px] text-slate-500">{k}</p><p className="font-bold text-slate-900">{v}</p></div>
            ))}
          </div>
        </div>
      ) : tab === 'rewards' ? (
        <div className="space-y-2">
          {rewards.length === 0 && <p className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-600">Bạn chưa có phần thưởng.</p>}
          {rewards.map((r) => (
            <div key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-900">{r.rewardType === 'feedback_plus_days' ? `${r.days} ngày PLUS – góp ý hữu ích` : `${r.days} ngày – giới thiệu thành công`}</p>
                <p className="text-xs text-slate-600">{REWARD_STATUS[r.status]}{r.status === 'pending' && r.claimDeadline ? ` · dùng trước ${fmtDate(r.claimDeadline)}` : ''}{r.grantedAt ? ` · cấp ${fmtDate(r.grantedAt)}` : ''}</p>
                {r.status === 'pending' && r.rewardType === 'referral_days' && <p className="text-[11px] text-slate-500">Tự cộng khi bạn có gói cá nhân trả phí.</p>}
              </div>
              {r.status === 'pending' && r.rewardType === 'feedback_plus_days' && (
                <button type="button" disabled={busy === r.id} onClick={async () => {
                  setBusy(r.id); setNotice(null); setError(null);
                  const res = await claimMyReward(r.id);
                  setBusy(null);
                  if (!res.ok) { setError(res.message); return; }
                  setNotice('Đã kích hoạt phần thưởng.');
                  await Promise.all([load(), subscriptionCtx.refresh()]);
                }} className="h-9 px-3 rounded-lg bg-primary text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
                  {busy === r.id ? 'Đang kích hoạt...' : 'Kích hoạt'}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
          {(!aff || aff.status === 'none' || aff.status === 'rejected') ? (
            <form className="space-y-2" onSubmit={async (e) => {
              e.preventDefault(); setBusy('apply'); setNotice(null); setError(null);
              const res = await applyAffiliate(payoutName, payoutDetails, note);
              setBusy(null);
              if (!res.ok) { setError(res.message); return; }
              setNotice('Đã gửi đăng ký. EduFlow sẽ xét duyệt.');
              await load();
            }}>
              <p className="text-slate-700">Cộng tác viên được duyệt nhận hoa hồng trên số tiền khách thực trả. Đối soát và chi trả thủ công theo điều khoản chương trình.</p>
              <input required value={payoutName} onChange={(e) => setPayoutName(e.target.value)} placeholder="Tên người nhận hoa hồng" aria-label="Tên người nhận" className="h-10 w-full px-3 rounded-xl border border-slate-300" />
              <input value={payoutDetails} onChange={(e) => setPayoutDetails(e.target.value)} maxLength={500} placeholder="Ngân hàng & số tài khoản (chỉ EduFlow Admin xem)" aria-label="Thông tin nhận hoa hồng" className="h-10 w-full px-3 rounded-xl border border-slate-300" />
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Giới thiệu ngắn (không bắt buộc)" aria-label="Ghi chú" className="h-10 w-full px-3 rounded-xl border border-slate-300" />
              <button type="submit" disabled={busy === 'apply'} className="h-10 px-4 rounded-xl bg-primary text-white font-bold disabled:opacity-60 cursor-pointer">Đăng ký cộng tác viên</button>
            </form>
          ) : (
            <>
              <p className="font-semibold text-slate-900">
                Trạng thái: {aff.status === 'approved' ? 'Đã duyệt' : aff.status === 'applied' ? 'Chờ xét duyệt' : 'Tạm dừng'}
                {aff.status === 'approved' && ` · hoa hồng ${aff.commissionRatePercent}%`}
              </p>
              {aff.status === 'approved' && aff.code && (
                <div className="flex gap-1.5">
                  <input readOnly value={buildReferralLink(window.location.origin, aff.code)} aria-label="Liên kết cộng tác viên" className="h-10 px-3 rounded-xl border border-slate-300 flex-1 min-w-0" />
                  <button type="button" onClick={() => copy(buildReferralLink(window.location.origin, aff.code!))} className="h-10 px-3 rounded-xl bg-primary text-white font-bold cursor-pointer">{copied ? 'Đã sao chép' : 'Sao chép'}</button>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[['Đăng ký', aff.signups], ['Khách trả phí', aff.payingCustomers], ['Đơn hợp lệ', aff.orders], ['Doanh thu', vnd(aff.revenueVnd)],
                  ['HH chờ duyệt', vnd(aff.pendingVnd)], ['HH đã duyệt', vnd(aff.approvedVnd)], ['HH đã chi trả', vnd(aff.paidVnd)]].map(([k, v]) => (
                  <div key={String(k)} className="rounded-xl bg-slate-50 border border-slate-200 p-2.5"><p className="text-[11px] text-slate-500">{k}</p><p className="font-bold text-slate-900">{v}</p></div>
                ))}
              </div>
              {aff.payouts.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-slate-900">Lịch sử chi trả</p>
                  {aff.payouts.map((p, i) => <p key={i} className="text-slate-600">{fmtDate(p.paidAt)} · {vnd(p.totalVnd)} · {p.reference}</p>)}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default OffersCenterView;
