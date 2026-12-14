import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Loader2,
  MessageSquareHeart,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getMyRewards, type RewardItem } from '../services/growthService';
import {
  createTeacherFeedback,
  listMyFeedback,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  type FeedbackCategory,
  type TeacherFeedback,
} from '../services/teacherFeedbackService';
import { PolicyCenterModal, type PolicyDocumentId } from './legal/PolicyCenterModal';
import {
  fetchDynamicFaqItems,
  fetchPublicSystemSettings,
  type PublicSystemSettings,
} from '../services/promotionAndCmsService';

const HELP_FAQ_ITEMS = [
  {
    q: 'Khi gói BASIC hoặc PLUS hết hạn, giáo án và bảng điểm đã tạo có bị mất không?',
    a: 'Không. Toàn bộ lớp học, điểm số, giáo án, kế hoạch tuần, bài thuyết giảng và đề thi đã lưu đều được bảo toàn. Bạn vẫn có thể xem và xuất tài liệu cũ; chỉ không tạo mới bằng AI vượt ngoài quyền FREE.',
  },
  {
    q: 'Hạn mức AI được tính và làm mới như thế nào?',
    a: 'BASIC có 8 lượt/ngày (40 lượt/tháng); PLUS có 25 lượt/ngày (180 lượt/tháng). Lượt ngày làm mới lúc 00:00 (giờ VN), lượt tháng làm mới ngày 01 hàng tháng. Nếu AI gặp lỗi kỹ thuật, hệ thống tự hoàn lại lượt sử dụng.',
  },
  {
    q: 'Tôi đã chuyển khoản thanh toán nhưng gói chưa kích hoạt ngay thì làm sao?',
    a: 'Vào Cài đặt → Gói của tôi → Lịch sử đơn hàng để bấm kiểm tra lại trạng thái. Nếu vẫn chưa đồng bộ, hãy gửi yêu cầu hỗ trợ tại biểu mẫu bên cạnh kèm mã đơn hàng EduFlow (ví dụ: EDF-...) để đội ngũ đối soát.',
  },
  {
    q: 'EduFlow có tự động trừ tiền gia hạn mỗi tháng không?',
    a: 'Không. EduFlow không lưu thông tin thẻ/tài khoản ngân hàng và không tự động trừ tiền. Việc gia hạn luôn do giáo viên chủ động thực hiện.',
  },
];

function dateTime(value: string) {
  return new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
}

export const TeacherFeedbackView: React.FC = () => {
  const { user, profile } = useAuth();
  const [category, setCategory] = useState<FeedbackCategory>('feature');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [items, setItems] = useState<TeacherFeedback[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [policyModal, setPolicyModal] = useState<{ open: boolean; id: PolicyDocumentId }>({
    open: false,
    id: 'terms',
  });
  const [dynamicFaq, setDynamicFaq] = useState<Array<{ q: string; a: string }>>([]);
  const [publicSettings, setPublicSettings] = useState<PublicSystemSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchDynamicFaqItems(), fetchPublicSystemSettings()]).then(([rows, cfg]) => {
      if (!cancelled && rows.length > 0) {
        setDynamicFaq(rows.map((r) => ({ q: r.question, a: r.answer })));
      }
      if (!cancelled && cfg) {
        setPublicSettings(cfg);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const displayedHelpFaq = dynamicFaq.length > 0 ? dynamicFaq : HELP_FAQ_ITEMS;

  const applyPaymentSupportPreset = () => {
    setCategory('other');
    setTitle('Yêu cầu hỗ trợ đối soát thanh toán gói EduFlow');
    setContent('Mã đơn hàng EduFlow (EDF-...): \nThời gian chuyển khoản: \nMô tả vấn đề cần hỗ trợ: ');
  };

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      setItems(await listMyFeedback());
      // Trạng thái thưởng góp ý (Admin duyệt) – bỏ qua nếu máy chủ chưa có tính năng
      const rw = await getMyRewards();
      setFeedbackRewards(rw.ok ? rw.data.filter((r) => r.rewardType === 'feedback_plus_days') : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải góp ý.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  const [feedbackRewards, setFeedbackRewards] = useState<RewardItem[]>([]);
  useEffect(() => { void load(); }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    setSuccess('');
    setError('');
    setSending(true);
    try {
      await createTeacherFeedback({
        category, title, content,
        teacherName: profile?.full_name,
      });
      setTitle('');
      setContent('');
      setSuccess('Đã gửi góp ý đến EduFlow. Cảm ơn thầy/cô!');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi góp ý.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="mx-auto max-w-5xl space-y-3.5 pb-6">
      <div className="rounded-[10px] border border-border bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquareHeart className="h-4 w-4 text-primary shrink-0" />
          <div>
            <h2 className="text-[17px] font-bold text-textPrimary">Trung tâm Hỗ trợ &amp; Phản hồi</h2>
            <p className="text-xs text-textSecondary">Câu hỏi thường gặp, báo lỗi, hỗ trợ thanh toán và góp ý cải tiến.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={applyPaymentSupportPreset}
            className="h-8 px-2.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-primary text-xs font-semibold cursor-pointer"
          >
            Hỗ trợ thanh toán
          </button>
          <button
            type="button"
            onClick={() => setPolicyModal({ open: true, id: 'refund' })}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-textPrimary text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            <span>Chính sách &amp; Điều khoản</span>
          </button>
        </div>
      </div>

      {/* Thông tin liên hệ hỗ trợ đồng bộ từ EduFlow Admin (nếu đã cấu hình) */}
      {publicSettings && (publicSettings.supportEmail || publicSettings.contactInfo) && (
        <div className="rounded-lg border border-blue-200/80 bg-blue-50/60 px-3 py-2 text-xs text-blue-950 flex flex-wrap items-center gap-x-4 gap-y-1">
          {publicSettings.supportEmail && (
            <span>
              <strong>Email hỗ trợ:</strong> {publicSettings.supportEmail}
            </span>
          )}
          {publicSettings.contactInfo && (
            <span>
              <strong>Liên hệ:</strong> {publicSettings.contactInfo}
            </span>
          )}
        </div>
      )}

      {/* Câu hỏi thường gặp (Compact accordion/cards) */}
      <div className="rounded-[10px] border border-border bg-surface p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold text-textPrimary">
          <HelpCircle className="h-4 w-4 text-primary" />
          <span>Câu hỏi thường gặp &amp; Hướng dẫn nhanh</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {displayedHelpFaq.map((faq) => (
            <div key={faq.q} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-1">
              <p className="text-xs font-bold text-textPrimary flex items-start gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                <span>{faq.q}</span>
              </p>
              <p className="text-[11px] text-textSecondary leading-relaxed pl-5">{faq.a}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)]">
        <form onSubmit={submit} className="min-w-0 space-y-3 rounded-[10px] border border-border bg-surface p-3.5 sm:p-4">
          <h3 className="text-sm font-bold text-textPrimary">Gửi góp ý</h3>
          <div>
            <label htmlFor="feedback-category" className="mb-1 block text-xs font-semibold text-textSecondary">Loại góp ý</label>
            <select id="feedback-category" value={category} onChange={e => setCategory(e.target.value as FeedbackCategory)}
              className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-[13px] text-textPrimary focus:border-primary focus:outline-none">
              {(Object.entries(FEEDBACK_CATEGORIES) as [FeedbackCategory, string][]).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="feedback-title" className="mb-1 block text-xs font-semibold text-textSecondary">Tiêu đề <span className="text-rose-500">*</span></label>
            <input id="feedback-title" required minLength={5} maxLength={150} value={title} onChange={e => setTitle(e.target.value)}
              placeholder="Ví dụ: Cần thêm bộ lọc đề thi" className="h-9 w-full rounded-lg border border-border px-2.5 text-[13px] text-textPrimary focus:border-primary focus:outline-none" />
          </div>
          <div>
            <label htmlFor="feedback-content" className="mb-1 block text-xs font-semibold text-textSecondary">Nội dung <span className="text-rose-500">*</span></label>
            <textarea id="feedback-content" required minLength={10} maxLength={5000} rows={4} value={content} onChange={e => setContent(e.target.value)}
              placeholder="Mô tả tình huống, mong muốn hoặc lỗi cần cải thiện..." className="w-full resize-y rounded-lg border border-border p-2.5 text-[13px] text-textPrimary focus:border-primary focus:outline-none" />
            <p className="mt-0.5 text-right text-[11px] text-textSecondary">{content.length}/5000</p>
          </div>

          {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</div>}
          {success && <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />{success}</div>}
          <button type="submit" disabled={sending || !user || title.trim().length < 5 || content.trim().length < 10}
            className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-[13px] font-semibold text-white transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer">
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {sending ? 'Đang gửi...' : 'Gửi góp ý'}
          </button>
        </form>

        <div className="min-w-0 rounded-[10px] border border-border bg-surface p-3.5 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-textPrimary">Góp ý của tôi ({items.length})</h3>
            <button type="button" onClick={() => void load()} disabled={loading} title="Làm mới"
              className="h-8 w-8 flex items-center justify-center rounded-lg border border-border text-textSecondary hover:text-primary hover:bg-slate-50 disabled:opacity-50 cursor-pointer">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          {loading && items.length === 0 ? <p className="py-6 text-center text-xs text-textSecondary">Đang tải góp ý...</p>
          : items.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-center text-xs text-textSecondary">Chưa có góp ý nào được gửi.</p>
          : <div className="max-h-[580px] space-y-2.5 overflow-y-auto pr-1">
            {items.map(item => <article key={item.id} className="rounded-lg border border-slate-200 p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-textSecondary">{dateTime(item.created_at)}</span>
                <span className="flex items-center gap-1.5">
                  {(() => {
                    const rw = feedbackRewards.find((r) => r.sourceId === item.id);
                    if (!rw) return null;
                    return (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        {rw.status === 'granted' ? `Đã cấp ${rw.days} ngày PLUS` : rw.status === 'pending' ? `Được thưởng ${rw.days} ngày PLUS` : 'Thưởng không còn hiệu lực'}
                      </span>
                    );
                  })()}
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{FEEDBACK_STATUSES[item.status] ?? item.status}</span>
                </span>
              </div>
              <p className="text-[11px] font-semibold text-primary">{FEEDBACK_CATEGORIES[item.category] ?? item.category}</p>
              <h4 className="mt-0.5 break-words text-[13px] font-bold text-textPrimary">{item.title}</h4>
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-textSecondary">{item.message}</p>
              {item.admin_reply && <div className="mt-2.5 rounded-lg border border-emerald-100 bg-emerald-50 p-2.5">
                <p className="text-xs font-bold text-emerald-800">Phản hồi từ EduFlow</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] text-emerald-900">{item.admin_reply}</p>
                {item.admin_replied_at && <p className="mt-1 text-[11px] text-emerald-700">{dateTime(item.admin_replied_at)}</p>}
              </div>}
            </article>)}
          </div>}
        </div>
      </div>

      <PolicyCenterModal
        isOpen={policyModal.open}
        initialPolicyId={policyModal.id}
        onClose={() => setPolicyModal((prev) => ({ ...prev, open: false }))}
      />
    </section>
  );
};
