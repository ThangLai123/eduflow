import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Link2,
  Loader2,
  Lock,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { LessonPlanMaterialStatus } from '../../types/lessonPlan';
import {
  formatFullLecturePlainText,
  getLectureTeachingStyleLabel,
  type TeacherLectureMaterial,
} from '../../types/lectureContent';
import { getEducationLevelShortLabel } from '../../utils/educationLevelHelper';
import { exportLessonMaterialToDocx } from '../../utils/lessonPlanDocxExporter';
import { exportLessonMaterialToPdf } from '../../utils/lessonPlanPdfExporter';

interface LectureLibraryViewProps {
  lectures: TeacherLectureMaterial[];
  loading: boolean;
  error: string | null;
  canCreateLecture: boolean;
  canExport: boolean;
  onRefresh: () => void;
  onOpenLecture: (lecture: TeacherLectureMaterial, mode: 'edit' | 'preview' | 'presenter') => void;
  onDuplicateLecture: (lecture: TeacherLectureMaterial) => Promise<void>;
  onChangeStatus: (materialId: string, status: LessonPlanMaterialStatus) => Promise<void>;
  onDeleteLecture: (materialId: string) => Promise<void>;
  onOpenSourceLessonPlan?: (sourceMaterialId: string) => void;
  onGoCreateLecture: () => void;
}

const STATUS_BADGES: Record<LessonPlanMaterialStatus, { label: string; className: string }> = {
  draft: {
    label: 'Bản nháp',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  confirmed: {
    label: 'Đã hoàn thiện',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  archived: {
    label: 'Lưu trữ',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const LectureLibraryView: React.FC<LectureLibraryViewProps> = ({
  lectures,
  loading,
  error,
  canCreateLecture,
  canExport,
  onRefresh,
  onOpenLecture,
  onDuplicateLecture,
  onChangeStatus,
  onDeleteLecture,
  onOpenSourceLessonPlan,
  onGoCreateLecture,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LessonPlanMaterialStatus>('all');
  const [sortOrder, setSortOrder] = useState<'updated_desc' | 'created_desc' | 'updated_asc'>(
    'updated_desc'
  );

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const uniqueSubjects = useMemo(() => {
    const set = new Set<string>();
    lectures.forEach((item) => {
      if (item.metadata.subject) set.add(item.metadata.subject);
    });
    return Array.from(set).sort();
  }, [lectures]);

  const uniqueGrades = useMemo(() => {
    const set = new Set<string>();
    lectures.forEach((item) => {
      if (item.metadata.grade) set.add(item.metadata.grade);
    });
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [lectures]);

  const filteredLectures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = lectures.filter((item) => {
      if (subjectFilter !== 'all' && item.metadata.subject !== subjectFilter) return false;
      if (gradeFilter !== 'all' && item.metadata.grade !== gradeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.metadata.subject.toLowerCase().includes(q) ||
        item.metadata.grade.toLowerCase().includes(q) ||
        (item.metadata.source_title || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'updated_asc') return a.updatedAt.localeCompare(b.updatedAt);
      if (sortOrder === 'created_desc') return b.createdAt.localeCompare(a.createdAt);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [lectures, searchQuery, subjectFilter, gradeFilter, statusFilter, sortOrder]);

  const handleDuplicate = async (item: TeacherLectureMaterial) => {
    if (!canCreateLecture) {
      setActionNotice({
        type: 'err',
        text: 'Sao chép tạo bản ghi bài thuyết giảng mới yêu cầu gói PLUS đang còn hiệu lực.',
      });
      return;
    }
    setBusyId(item.id);
    setActionNotice(null);
    try {
      await onDuplicateLecture(item);
      setActionNotice({ type: 'ok', text: `Đã sao chép "${item.title}" thành bản nháp mới.` });
    } catch (err: any) {
      setActionNotice({ type: 'err', text: err?.message || 'Không thể sao chép bài thuyết giảng.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusUpdate = async (
    item: TeacherLectureMaterial,
    nextStatus: LessonPlanMaterialStatus
  ) => {
    setBusyId(item.id);
    setActionNotice(null);
    try {
      await onChangeStatus(item.id, nextStatus);
      setActionNotice({
        type: 'ok',
        text:
          nextStatus === 'confirmed'
            ? `Đã xác nhận hoàn thiện "${item.title}".`
            : nextStatus === 'archived'
            ? `Đã đưa "${item.title}" vào Lưu trữ (nội dung vẫn được bảo toàn).`
            : `Đã chuyển "${item.title}" về Bản nháp.`,
      });
    } catch (err: any) {
      setActionNotice({ type: 'err', text: err?.message || 'Không thể cập nhật trạng thái.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyText = async (item: TeacherLectureMaterial) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(formatFullLecturePlainText(item));
        setActionNotice({
          type: 'ok',
          text: `Đã sao chép toàn bộ văn bản bài giảng "${item.title}".`,
        });
      }
    } catch {
      setActionNotice({ type: 'err', text: 'Không thể sao chép văn bản tự động.' });
    }
  };

  const handleExportWord = async (item: TeacherLectureMaterial) => {
    if (!canExport) {
      setActionNotice({
        type: 'err',
        text: 'Xuất Word (.docx) yêu cầu gói BASIC hoặc PLUS còn hiệu lực.',
      });
      return;
    }
    setBusyId(item.id);
    setActionNotice(null);
    try {
      const res = await exportLessonMaterialToDocx(item);
      setActionNotice({ type: 'ok', text: `Đã tải tệp Word: ${res.fileName}` });
    } catch (err: any) {
      setActionNotice({ type: 'err', text: err?.message || 'Không thể xuất tệp Word.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportPdf = async (item: TeacherLectureMaterial) => {
    if (!canExport) {
      setActionNotice({
        type: 'err',
        text: 'Xuất PDF yêu cầu gói BASIC hoặc PLUS còn hiệu lực.',
      });
      return;
    }
    setBusyId(item.id);
    setActionNotice(null);
    try {
      const res = await exportLessonMaterialToPdf(item);
      setActionNotice({
        type: 'ok',
        text: `Đã tải tệp PDF (${res.pageCount} trang): ${res.fileName}`,
      });
    } catch (err: any) {
      setActionNotice({ type: 'err', text: err?.message || 'Không thể xuất tệp PDF.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4 animate-in fade-in duration-150">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-textPrimary">
            Bài thuyết giảng của tôi ({lectures.length})
          </h2>
          <p className="text-xs text-textSecondary">
            Mở lại, chỉnh sửa, trình chiếu Chế độ thuyết giảng hoặc xuất Word/PDF bất cứ lúc nào mà không tốn lượt AI.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-white hover:bg-slate-50 text-xs font-semibold text-textPrimary self-start sm:self-center cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Bộ lọc đa chiều responsive 320px - 1920px */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-textSecondary pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tiêu đề bài giảng, môn học, giáo án nguồn..."
            className="w-full min-h-[44px] rounded-xl border border-border bg-white pl-9 pr-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            aria-label="Lọc theo môn học"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả môn</option>
            {uniqueSubjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo lớp"
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả lớp</option>
            {uniqueGrades.map((g) => (
              <option key={g} value={g}>
                Lớp {g}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo trạng thái"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="draft">Bản nháp</option>
            <option value="confirmed">Đã hoàn thiện</option>
            <option value="archived">Lưu trữ</option>
          </select>

          <select
            aria-label="Sắp xếp theo ngày"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as any)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
          >
            <option value="updated_desc">Mới sửa gần nhất</option>
            <option value="created_desc">Mới tạo gần nhất</option>
            <option value="updated_asc">Cũ nhất</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {actionNotice && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 ${
            actionNotice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{actionNotice.text}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-textSecondary">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <span>Đang tải Bài thuyết giảng của tôi...</span>
        </div>
      ) : filteredLectures.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center space-y-3">
          <FolderOpen className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-textPrimary">
            {lectures.length === 0
              ? 'Chưa có bài thuyết giảng nào được lưu'
              : 'Không tìm thấy bài thuyết giảng phù hợp với bộ lọc'}
          </p>
          <p className="text-xs text-textSecondary max-w-md mx-auto">
            {lectures.length === 0
              ? 'Thầy/Cô có thể tạo nội dung thuyết giảng mới từ giáo án đã lưu trong kho hoặc nhập thông tin bài học trực tiếp.'
              : 'Thử xóa từ khóa tìm kiếm hoặc chọn lại "Tất cả" ở các bộ lọc.'}
          </p>
          {lectures.length === 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={onGoCreateLecture}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Chuẩn bị bài thuyết giảng mới</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredLectures.map((item) => {
            const badge = STATUS_BADGES[item.status] || STATUS_BADGES.draft;
            const isBusy = busyId === item.id;
            const srcRef = item.content.generalInfo.sourceReference;
            const hasSource = srcRef.sourceMode === 'saved_lesson_plan';
            const isSourceOpen = expandedSourceId === item.id;

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-border bg-white p-4 shadow-2xs hover:border-primary/40 transition flex flex-col justify-between gap-3"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                        <Presentation className="h-3 w-3" />
                        <span>Bài thuyết giảng</span>
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-textSecondary">
                      <Clock className="h-3 w-3" />
                      <span>
                        {item.metadata.duration_minutes}p • {item.content.sections.length} phần
                      </span>
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-textPrimary leading-snug line-clamp-2">
                    {item.title}
                  </h3>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-textSecondary">
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-semibold text-textPrimary">
                      {getEducationLevelShortLabel(item.metadata.education_level)} • Lớp{' '}
                      {item.metadata.grade}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-primary font-semibold">
                      {item.metadata.subject}
                    </span>
                    <span className="truncate max-w-[170px]">
                      {getLectureTeachingStyleLabel(item.metadata.teaching_style)}
                    </span>
                  </div>

                  {/* Nút xem nguồn giáo án (chức năng #13 trong danh sách yêu cầu) */}
                  {hasSource && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedSourceId(isSourceOpen ? null : item.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer"
                      >
                        <Link2 className="h-3 w-3 shrink-0" />
                        <span className="truncate max-w-[260px]">
                          Nguồn giáo án: {srcRef.sourceTitle || item.metadata.source_title || 'Đã liên kết'}
                        </span>
                      </button>

                      {isSourceOpen && (
                        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 text-[11px] text-slate-700 space-y-1">
                          <p>
                            <strong>Loại nguồn:</strong>{' '}
                            {srcRef.sourceType === 'lesson_plan_weekly'
                              ? `Kế hoạch tuần (Tiết ${srcRef.sourcePeriodNumber ?? ''})`
                              : 'Giáo án theo tiết'}
                          </p>
                          {srcRef.snapshot?.objectivesSummary && (
                            <p className="line-clamp-2">
                              <strong>Mục tiêu gốc:</strong> {srcRef.snapshot.objectivesSummary}
                            </p>
                          )}
                          {srcRef.sourceMaterialId && onOpenSourceLessonPlan && (
                            <button
                              type="button"
                              onClick={() => onOpenSourceLessonPlan(srcRef.sourceMaterialId!)}
                              className="inline-flex items-center gap-1 text-indigo-800 font-bold hover:underline pt-0.5 cursor-pointer"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>Mở giáo án gốc trong Kho giáo án</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-[11px] text-textSecondary">
                    Cập nhật: {formatDateTime(item.updatedAt)}
                  </p>
                </div>

                {/* Các nút hành động: Chỉnh sửa, Chế độ thuyết giảng, Xem trước, Word, PDF, Sao chép, Trạng thái, Xóa */}
                <div className="space-y-2 border-t border-slate-100 pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenLecture(item, 'edit')}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer"
                    >
                      <span>Chỉnh sửa</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenLecture(item, 'presenter')}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                      title="Mở Chế độ thuyết giảng trên lớp"
                    >
                      <Presentation className="h-3.5 w-3.5" />
                      <span>Thuyết giảng</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenLecture(item, 'preview')}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-border bg-white hover:bg-slate-50 text-textSecondary hover:text-primary cursor-pointer"
                      title="Xem nội dung bài giảng"
                      aria-label="Xem nội dung bài giảng"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDuplicate(item)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-border bg-slate-50 hover:bg-slate-100 text-textPrimary font-semibold cursor-pointer"
                        title="Tạo bản sao nháp mới"
                      >
                        {!canCreateLecture ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>Bản sao</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyText(item)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-border bg-white hover:bg-slate-50 text-textPrimary font-semibold cursor-pointer"
                        title="Sao chép văn bản thuần"
                      >
                        <Copy className="h-3 w-3 text-primary" />
                        <span>Chép chữ</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleExportWord(item)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-primary font-bold cursor-pointer"
                      >
                        {!canExport ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <FileText className="h-3 w-3" />
                        )}
                        <span>Word</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleExportPdf(item)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 font-bold cursor-pointer"
                      >
                        {!canExport ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Download className="h-3 w-3" />
                        )}
                        <span>PDF</span>
                      </button>

                      {item.status !== 'confirmed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusUpdate(item, 'confirmed')}
                          className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Hoàn thiện</span>
                        </button>
                      )}

                      {item.status !== 'archived' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusUpdate(item, 'archived')}
                          className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                        >
                          <Archive className="h-3 w-3" />
                          <span>Lưu trữ</span>
                        </button>
                      )}
                    </div>

                    {pendingDeleteId === item.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingDeleteId(null);
                            void onDeleteLecture(item.id);
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                        >
                          Xác nhận xóa
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(null)}
                          className="min-h-[36px] px-2 rounded-lg border border-border bg-white text-textSecondary font-semibold cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(item.id)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2 rounded-lg text-textSecondary hover:text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
