import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, MessageSquareHeart, RefreshCw, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  createTeacherFeedback, listMyFeedback, FEEDBACK_CATEGORIES, FEEDBACK_STATUSES,
  type FeedbackCategory, type TeacherFeedback,
} from '../services/teacherFeedbackService';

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

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      setItems(await listMyFeedback());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải góp ý.');
    } finally {
      setLoading(false);
    }
  }, [user]);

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
    <section className="mx-auto max-w-5xl space-y-5">
      <div className="rounded-2xl border border-border bg-surface p-5">
        <div className="flex items-center gap-2">
          <MessageSquareHeart className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-bold text-textPrimary">Góp ý & Phản hồi</h2>
        </div>
        <p className="mt-1 text-sm text-textSecondary">Chia sẻ lỗi, đề xuất và những điều thầy/cô muốn EduFlow cải thiện.</p>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)]">
        <form onSubmit={submit} className="min-w-0 space-y-4 rounded-2xl border border-border bg-surface p-5">
          <h3 className="font-bold text-textPrimary">Gửi góp ý</h3>
          <div>
            <label htmlFor="feedback-category" className="mb-1.5 block text-xs font-semibold text-textSecondary">Loại góp ý</label>
            <select id="feedback-category" value={category} onChange={e => setCategory(e.target.value as FeedbackCategory)}
              className="h-10 w-full rounded-xl border border-border bg-white px-3 text-sm text-textPrimary focus:border-primary focus:outline-none">
              {(Object.entries(FEEDBACK_CATEGORIES) as [FeedbackCategory, string][]).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="feedback-title" className="mb-1.5 block text-xs font-semibold text-textSecondary">Tiêu đề <span className="text-rose-500">*</span></label>
            <input id="feedback-title" required minLength={5} maxLength={150} value={title} onChange={e => setTitle(e.target.value)}
              placeholder="Ví dụ: Cần thêm bộ lọc đề thi" className="h-10 w-full rounded-xl border border-border px-3 text-sm text-textPrimary focus:border-primary focus:outline-none" />
          </div>
          <div>
            <label htmlFor="feedback-content" className="mb-1.5 block text-xs font-semibold text-textSecondary">Nội dung <span className="text-rose-500">*</span></label>
            <textarea id="feedback-content" required minLength={10} maxLength={5000} rows={5} value={content} onChange={e => setContent(e.target.value)}
              placeholder="Mô tả tình huống, mong muốn hoặc lỗi cần cải thiện..." className="w-full resize-y rounded-xl border border-border p-3 text-sm text-textPrimary focus:border-primary focus:outline-none" />
            <p className="mt-1 text-right text-[11px] text-textSecondary">{content.length}/5000</p>
          </div>

          {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
          {success && <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
            <CheckCircle2 className="h-4 w-4" />{success}</div>}
          <button type="submit" disabled={sending || !user || title.trim().length < 5 || content.trim().length < 10}
            className="flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? 'Đang gửi...' : 'Gửi góp ý'}
          </button>
        </form>

        <div className="min-w-0 rounded-2xl border border-border bg-surface p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="font-bold text-textPrimary">Góp ý của tôi ({items.length})</h3>
            <button type="button" onClick={() => void load()} disabled={loading} title="Làm mới"
              className="rounded-lg border border-border p-2 text-textSecondary hover:text-primary disabled:opacity-50">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          {loading && items.length === 0 ? <p className="py-8 text-center text-sm text-textSecondary">Đang tải góp ý...</p>
          : items.length === 0 ? <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-textSecondary">Chưa có góp ý nào được gửi.</p>
          : <div className="max-h-[640px] space-y-3 overflow-y-auto pr-1">
            {items.map(item => <article key={item.id} className="rounded-xl border border-border p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-textSecondary">{dateTime(item.created_at)}</span>
                <span className="rounded-full bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700">{FEEDBACK_STATUSES[item.status] ?? item.status}</span>
              </div>
              <p className="text-[11px] font-semibold text-primary">{FEEDBACK_CATEGORIES[item.category] ?? item.category}</p>
              <h4 className="mt-1 break-words text-sm font-bold text-textPrimary">{item.title}</h4>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-textSecondary">{item.message}</p>
              {item.admin_reply && <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 p-3">
                <p className="text-xs font-bold text-emerald-800">Phản hồi từ EduFlow</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-emerald-900">{item.admin_reply}</p>
                {item.admin_replied_at && <p className="mt-2 text-[11px] text-emerald-700">{dateTime(item.admin_replied_at)}</p>}
              </div>}
            </article>)}
          </div>}
        </div>
      </div>
    </section>
  );
};
