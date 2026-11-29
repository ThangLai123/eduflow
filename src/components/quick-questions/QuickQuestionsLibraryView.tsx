import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileText,
  PlayCircle,
  Search,
  Trash2,
} from 'lucide-react';
import type { LessonPlanMaterialStatus } from '../../types/lessonPlan';
import {
  QUICK_QUESTION_PURPOSE_META,
  QUICK_QUESTION_TYPE_META,
  type QuickQuestionPurpose,
  type QuickQuestionRequestedType,
  type TeacherQuickQuestionsMaterial,
} from '../../types/quickQuestions';
import { exportLessonMaterialToDocx } from '../../utils/lessonPlanDocxExporter';
import { exportLessonMaterialToPdf } from '../../utils/lessonPlanPdfExporter';

interface QuickQuestionsLibraryViewProps {
  items: TeacherQuickQuestionsMaterial[];
  loading: boolean;
  canCreateNew: boolean;
  onOpenEditor: (item: TeacherQuickQuestionsMaterial) => void;
  onOpenPresenter: (item: TeacherQuickQuestionsMaterial) => void;
  onDuplicate: (item: TeacherQuickQuestionsMaterial) => Promise<void>;
  onUpdateStatus: (item: TeacherQuickQuestionsMaterial, next: LessonPlanMaterialStatus) => Promise<void>;
  onDelete: (item: TeacherQuickQuestionsMaterial) => Promise<void>;
  onCreateNewClick: () => void;
}

export const QuickQuestionsLibraryView: React.FC<QuickQuestionsLibraryViewProps> = ({
  items,
  loading,
  canCreateNew,
  onOpenEditor,
  onOpenPresenter,
  onDuplicate,
  onUpdateStatus,
  onDelete,
  onCreateNewClick,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [purposeFilter, setPurposeFilter] = useState<QuickQuestionPurpose | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<QuickQuestionRequestedType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<LessonPlanMaterialStatus | 'all'>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'updated_desc' | 'updated_asc' | 'title_asc'>('updated_desc');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const grades = useMemo(
    () => Array.from(new Set(items.map((i) => i.grade).filter(Boolean) as string[])).sort(),
    [items]
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = items.filter((item) => {
      if (purposeFilter !== 'all' && item.structured_content.purpose !== purposeFilter) return false;
      if (typeFilter !== 'all' && item.structured_content.requestedQuestionType !== typeFilter)
        return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (gradeFilter !== 'all' && item.grade !== gradeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.lesson_title || '').toLowerCase().includes(q) ||
        (item.subject || '').toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'title_asc') return a.title.localeCompare(b.title, 'vi');
      const ta = new Date(a.updated_at).getTime();
      const tb = new Date(b.updated_at).getTime();
      return sortBy === 'updated_asc' ? ta - tb : tb - ta;
    });
    return list;
  }, [items, searchTerm, purposeFilter, typeFilter, statusFilter, gradeFilter, sortBy]);

  return (
    <div className="space-y-3">
      {/* Compact Filter Bar */}
      <div className="bg-white border border-slate-200/90 rounded-[10px] p-3 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-textPrimary">
            Câu hỏi của tôi ({filtered.length}/{items.length})
          </h3>
          {canCreateNew && (
            <button
              type="button"
              onClick={onCreateNewClick}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer"
            >
              + Tạo mới
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
          <div className="lg:col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm theo tên, bài học, môn..."
              className="ef-input sm:h-8 pl-8"
            />
          </div>

          <select
            aria-label="Lọc theo mục đích"
            value={purposeFilter}
            onChange={(e) => setPurposeFilter(e.target.value as QuickQuestionPurpose | 'all')}
            className="ef-select sm:h-8"
          >
            <option value="all">Tất cả mục đích</option>
            {Object.values(QUICK_QUESTION_PURPOSE_META).map((p) => (
              <option key={p.value} value={p.value}>
                {p.shortLabel}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo loại câu hỏi"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as QuickQuestionRequestedType | 'all')}
            className="ef-select sm:h-8"
          >
            <option value="all">Tất cả loại câu</option>
            {Object.values(QUICK_QUESTION_TYPE_META).map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo khối lớp"
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="ef-select sm:h-8"
          >
            <option value="all">Tất cả khối</option>
            {grades.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <div className="flex gap-1.5">
            <select
              aria-label="Lọc theo trạng thái"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as LessonPlanMaterialStatus | 'all')}
              className="flex-1 ef-select sm:h-8 px-2"
            >
              <option value="all">Trạng thái</option>
              <option value="draft">Bản nháp</option>
              <option value="confirmed">Đã xác nhận</option>
              <option value="archived">Lưu trữ</option>
            </select>
            <select
              aria-label="Sắp xếp"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'updated_desc' | 'updated_asc' | 'title_asc')
              }
              className="flex-1 ef-select sm:h-8 px-2"
            >
              <option value="updated_desc">Mới nhất</option>
              <option value="updated_asc">Cũ nhất</option>
              <option value="title_asc">Tên A-Z</option>
            </select>
          </div>
        </div>
      </div>

      {/* List */}
      {loading ? (
        <div className="bg-white border border-slate-200/90 rounded-[10px] p-6 text-center text-xs text-slate-500">
          Đang tải danh sách bộ câu hỏi...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-[10px] p-6 text-center space-y-1.5">
          <p className="text-[13px] font-semibold text-slate-700">Chưa có bộ câu hỏi nào khớp điều kiện.</p>
          <p className="text-xs text-slate-500">
            Tạo bộ câu hỏi mới từ giáo án, kế hoạch tuần, bài thuyết giảng hoặc nhập thủ công.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => {
            const purposeMeta = QUICK_QUESTION_PURPOSE_META[item.structured_content.purpose];
            const statusLabel =
              item.status === 'confirmed'
                ? 'Đã xác nhận'
                : item.status === 'archived'
                  ? 'Lưu trữ'
                  : 'Bản nháp';
            const statusClass =
              item.status === 'confirmed'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : item.status === 'archived'
                  ? 'bg-slate-100 text-slate-600 border-slate-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200';

            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200/90 rounded-[10px] p-3.5 shadow-2xs flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-primary text-[11px] font-semibold">
                      {purposeMeta?.shortLabel || item.structured_content.purpose}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusClass}`}>
                      {statusLabel}
                    </span>
                  </div>

                  <h4 className="font-bold text-textPrimary text-[14px] line-clamp-2 leading-snug">{item.title}</h4>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      {item.subject || item.structured_content.subject} • {item.grade || item.structured_content.grade} •{' '}
                      <strong className="text-slate-700">{item.structured_content.questions.length} câu</strong>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(item.updated_at).toLocaleString('vi-VN')}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => onOpenPresenter(item)}
                    className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <PlayCircle className="w-3.5 h-3.5" />
                    <span>Trình chiếu</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEditor(item)}
                    className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Sửa</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canCreateNew}
                    onClick={() => void onDuplicate(item)}
                    title={canCreateNew ? 'Nhân bản bộ câu hỏi' : 'Cần gói PLUS để tạo bản sao mới'}
                    aria-label="Nhân bản bộ câu hỏi"
                    className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportLessonMaterialToDocx(item, { exportVariant: 'student' })}
                    title="Xuất Word (Bản học sinh)"
                    aria-label="Xuất Word"
                    className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportLessonMaterialToPdf(item, { exportVariant: 'student' })}
                    title="Xuất PDF (Bản học sinh)"
                    aria-label="Xuất PDF"
                    className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  {item.status !== 'confirmed' && (
                    <button
                      type="button"
                      onClick={() => void onUpdateStatus(item, 'confirmed')}
                      title="Xác nhận sử dụng"
                      aria-label="Xác nhận sử dụng"
                      className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 text-emerald-700 hover:bg-emerald-50 inline-flex items-center justify-center cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {item.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => void onUpdateStatus(item, 'archived')}
                      title="Lưu trữ"
                      aria-label="Lưu trữ"
                      className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {confirmDeleteId === item.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        void onDelete(item);
                      }}
                      className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Xác nhận xóa
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      title="Xóa bộ câu hỏi"
                      aria-label="Xóa bộ câu hỏi"
                      className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
