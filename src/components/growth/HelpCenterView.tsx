import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ExternalLink, Loader2, Search } from 'lucide-react';
import { filterHelpArticles, getHelpArticles, HELP_CATEGORY_LABELS, type HelpArticle } from '../../services/growthService';
import type { NavTab } from '../../types';

export const HelpCenterView: React.FC<{ onNavigate?: (tab: NavTab) => void }> = ({ onNavigate }) => {
  const [items, setItems] = useState<HelpArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getHelpArticles().then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.ok) setItems(res.data);
      else setError(res.message);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = useMemo(() => Array.from(new Set(items.map((i) => i.category))), [items]);
  const visible = filterHelpArticles(items, query, category);
  const guides = visible.filter((i) => i.kind === 'guide');
  const faqs = visible.filter((i) => i.kind === 'faq');

  const renderItem = (a: HelpArticle) => (
    <li key={a.id} className="border-b border-slate-100 last:border-0">
      <button type="button" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}
        className="w-full py-3 flex items-center justify-between gap-2 text-left text-sm font-semibold text-slate-900 cursor-pointer">
        <span>{a.title}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition ${open === a.id ? 'rotate-180' : ''}`} />
      </button>
      {open === a.id && (
        <div className="pb-3 space-y-2 text-xs text-slate-700 leading-relaxed">
          {a.imageUrl && <img src={a.imageUrl} alt="" loading="lazy" className="rounded-lg border border-slate-200 max-h-64" />}
          <p className="whitespace-pre-line">{a.body}</p>
          {a.videoUrl && (
            <a href={a.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary font-semibold">
              Xem video hướng dẫn <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
    </li>
  );

  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-6">
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="h-4 w-4 absolute left-3 top-3 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm hướng dẫn..." aria-label="Tìm hướng dẫn"
            className="h-10 w-full pl-9 pr-3 rounded-xl border border-slate-300 text-sm" />
        </div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Danh mục" className="h-10 px-3 rounded-xl border border-slate-300 text-sm bg-white">
          <option value="all">Tất cả danh mục</option>
          {categories.map((c) => <option key={c} value={c}>{HELP_CATEGORY_LABELS[c] || c}</option>)}
        </select>
      </div>

      {loading ? (
        <div className="py-10 flex justify-center gap-2 text-xs text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải...</div>
      ) : error ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{error}</p>
      ) : visible.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-600">
          {items.length === 0 ? 'Nội dung hướng dẫn đang được cập nhật.' : 'Không tìm thấy hướng dẫn phù hợp.'}
        </p>
      ) : (
        <>
          {guides.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white px-4">
              <h2 className="pt-3 text-xs font-extrabold text-slate-500 uppercase">Hướng dẫn sử dụng</h2>
              <ul>{guides.map(renderItem)}</ul>
            </section>
          )}
          {faqs.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white px-4">
              <h2 className="pt-3 text-xs font-extrabold text-slate-500 uppercase">Câu hỏi thường gặp</h2>
              <ul>{faqs.map(renderItem)}</ul>
            </section>
          )}
        </>
      )}
      <p className="text-xs text-slate-600">
        Chưa tìm thấy câu trả lời?{' '}
        <button type="button" onClick={() => onNavigate?.('feedback')} className="text-primary font-semibold underline cursor-pointer">Gửi góp ý cho EduFlow</button>
      </p>
    </div>
  );
};

export default HelpCenterView;
