import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Loader2,
  Lock,
  MoreVertical,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { MobileBottomSheet } from '../layout/mobile/MobileBottomSheet';
import type { LessonPlanMaterialStatus } from '../../types/lessonPlan';
import type { TeacherLessonMaterial } from '../../types/weeklyLessonPlan';
import { getEducationLevelShortLabel } from '../../utils/educationLevelHelper';
import { exportLessonMaterialToDocx } from '../../utils/lessonPlanDocxExporter';
import { exportLessonMaterialToPdf } from '../../utils/lessonPlanPdfExporter';

interface LessonMaterialLibraryViewProps {
  materials: TeacherLessonMaterial[];
  loading: boolean;
  error: string | null;
  canCreatePeriod: boolean;
  canCreateWeekly: boolean;
  canExport: boolean;
  canUseLecture?: boolean;
  canUseQuickQuestions?: boolean;
  onRefresh: () => void;
  onOpenMaterial: (material: TeacherLessonMaterial, startInPreview?: boolean) => void;
  onDuplicateMaterial: (material: TeacherLessonMaterial) => Promise<void>;
  onChangeStatus: (materialId: string, status: LessonPlanMaterialStatus) => Promise<void>;
  onDeleteMaterial: (materialId: string) => Promise<void>;
  onGoCreatePeriod: () => void;
  onGoCreateWeekly: () => void;
  onPrepareLecture?: (material: TeacherLessonMaterial) => void;
  onPrepareQuickQuestions?: (material: TeacherLessonMaterial) => void;
}

const STATUS_BADGES: Record<LessonPlanMaterialStatus, { label: string; className: string }> = {
  draft: {
    label: 'Bản nháp',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  confirmed: {
    label: 'Đã rà soát',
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

export const LessonMaterialLibraryView: React.FC<LessonMaterialLibraryViewProps> = ({
  materials,
  loading,
  error,
  canCreatePeriod,
  canCreateWeekly,
  canExport,
  canUseLecture = false,
  canUseQuickQuestions = false,
  onRefresh,
  onOpenMaterial,
  onDuplicateMaterial,
  onChangeStatus,
  onDeleteMaterial,
  onGoCreatePeriod,
  onGoCreateWeekly,
  onPrepareLecture,
  onPrepareQuickQuestions,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lesson_plan_period' | 'lesson_plan_weekly'>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LessonPlanMaterialStatus>('all');
  const [sortOrder, setSortOrder] = useState<'updated_desc' | 'updated_asc' | 'created_desc'>('updated_desc');

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [mobileMenuMaterial, setMobileMenuMaterial] = useState<TeacherLessonMaterial | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const uniqueSubjects = useMemo(() => {
    const set = new Set<string>();
    materials.forEach((m) => {
      if (m.metadata.subject) set.add(m.metadata.subject);
    });
    return Array.from(set).sort();
  }, [materials]);

  const uniqueGrades = useMemo(() => {
    const set = new Set<string>();
    materials.forEach((m) => {
      if (m.metadata.grade) set.add(m.metadata.grade);
    });
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = materials.filter((item) => {
      if (typeFilter !== 'all' && item.materialType !== typeFilter) return false;
      if (subjectFilter !== 'all' && item.metadata.subject !== subjectFilter) return false;
      if (gradeFilter !== 'all' && item.metadata.grade !== gradeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.metadata.subject.toLowerCase().includes(q) ||
        item.metadata.grade.toLowerCase().includes(q) ||
        (item.metadata.textbook || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'updated_asc') return a.updatedAt.localeCompare(b.updatedAt);
      if (sortOrder === 'created_desc') return b.createdAt.localeCompare(a.createdAt);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [materials, searchQuery, typeFilter, subjectFilter, gradeFilter, statusFilter, sortOrder]);

  const handleDuplicate = async (item: TeacherLessonMaterial) => {
    const canDup =
      item.materialType === 'lesson_plan_weekly' ? canCreateWeekly : canCreatePeriod;
    if (!canDup) {
      setActionNotice({
        type: 'err',
        text: 'Sao chép tạo bản giáo án mới yêu cầu gói BASIC hoặc PLUS còn hiệu lực.',
      });
      return;
    }
    setBusyId(item.id);
    setActionNotice(null);
    try {
      await onDuplicateMaterial(item);
      setActionNotice({ type: 'ok', text: `Đã sao chép "${item.title}" thành bản nháp mới.` });
    } catch (err: any) {
      setActionNotice({ type: 'err', text: err?.message || 'Không thể sao chép giáo án.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusUpdate = async (item: TeacherLessonMaterial, nextStatus: LessonPlanMaterialStatus) => {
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
            ? `Đã đưa "${item.title}" vào Lưu trữ (dữ liệu vẫn được bảo toàn).`
            : `Đã chuyển "${item.title}" về Bản nháp.`,
      });
    } catch (err: any) {
      setActionNotice({ type: 'err', text: err?.message || 'Không thể cập nhật trạng thái.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportWord = async (item: TeacherLessonMaterial) => {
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

  const handleExportPdf = async (item: TeacherLessonMaterial) => {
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
            Kho giáo án của tôi ({materials.length})
          </h2>
          <p className="text-xs text-textSecondary">
            Quản lý tập trung toàn bộ Giáo án theo tiết và Kế hoạch dạy học theo tuần. Mở xem, chỉnh sửa hoặc lưu trữ bất cứ lúc nào mà không tốn lượt AI.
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

      {/* Bộ lọc đa chiều responsive */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-textSecondary pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tiêu đề, môn, bộ sách..."
            className="w-full min-h-[44px] rounded-xl border border-border bg-white pl-9 pr-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <select
            aria-label="Lọc theo loại tài liệu"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as any)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
          >
            <option value="all">Tất cả loại</option>
            <option value="lesson_plan_period">Giáo án theo tiết</option>
            <option value="lesson_plan_weekly">Kế hoạch tuần</option>
          </select>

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
            <option value="all">Trạng thái</option>
            <option value="draft">Bản nháp</option>
            <option value="confirmed">Đã rà soát</option>
            <option value="archived">Lưu trữ</option>
          </select>

          <select
            aria-label="Sắp xếp"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as any)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
          >
            <option value="updated_desc">Mới sửa</option>
            <option value="created_desc">Mới tạo</option>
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
          <span>Đang tải Kho giáo án của tôi...</span>
        </div>
      ) : filteredMaterials.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center space-y-3">
          <FolderOpen className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-textPrimary">
            {materials.length === 0
              ? 'Kho giáo án của bạn chưa có tài liệu nào'
              : 'Không tìm thấy giáo án phù hợp với bộ lọc'}
          </p>
          <p className="text-xs text-textSecondary max-w-md mx-auto">
            {materials.length === 0
              ? 'Bắt đầu tạo Giáo án theo tiết hoặc Kế hoạch dạy học theo tuần để tự động lưu vào kho cá nhân.'
              : 'Thử xóa từ khóa tìm kiếm hoặc chọn "Tất cả" ở các bộ lọc.'}
          </p>
          {materials.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={onGoCreatePeriod}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Tạo giáo án theo tiết</span>
              </button>
              <button
                type="button"
                onClick={onGoCreateWeekly}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-primary/30 bg-blue-50 text-primary text-xs font-bold cursor-pointer"
              >
                <Calendar className="h-4 w-4" />
                <span>Lập kế hoạch theo tuần</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
        {/* Mobile Compact File-Manager List (< 768px) */}
        <div className="md:hidden divide-y divide-slate-100 rounded-xl border border-border bg-white overflow-hidden">
          {filteredMaterials.map((item) => {
            const badge = STATUS_BADGES[item.status] || STATUS_BADGES.draft;
            const isWeekly = item.materialType === 'lesson_plan_weekly';
            return (
              <div
                key={`mobile-doc-${item.id}`}
                className="flex items-center gap-2.5 px-3 py-2.5 bg-white active:bg-slate-50 transition"
              >
                <button
                  type="button"
                  onClick={() => onOpenMaterial(item, false)}
                  className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`mt-0.5 h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${
                      isWeekly
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : 'bg-blue-50 text-primary border-blue-200'
                    }`}
                  >
                    {isWeekly ? <Calendar className="h-4 w-4" /> : <BookOpen className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[13px] font-bold text-textPrimary line-clamp-1">
                      {item.title}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-textSecondary">
                      <span className="font-semibold text-primary">{item.metadata.subject}</span>
                      <span>•</span>
                      <span>Lớp {item.metadata.grade}</span>
                      <span>•</span>
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold border ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileMenuMaterial(item)}
                  className="min-h-[44px] min-w-[44px] -mr-1.5 flex items-center justify-center rounded-xl text-textSecondary hover:text-textPrimary hover:bg-slate-100 active:scale-95 transition shrink-0 cursor-pointer"
                  aria-label={`Tùy chọn cho ${item.title}`}
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Desktop & Tablet Card Grid (>= 768px) */}
        <div className="hidden md:grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredMaterials.map((item) => {
            const badge = STATUS_BADGES[item.status] || STATUS_BADGES.draft;
            const isWeekly = item.materialType === 'lesson_plan_weekly';
            const isBusy = busyId === item.id;
            const canDup = isWeekly ? canCreateWeekly : canCreatePeriod;

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-border bg-white p-4 shadow-2xs hover:border-primary/40 transition flex flex-col justify-between gap-3"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                          isWeekly
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-blue-50 text-primary border-blue-200'
                        }`}
                      >
                        {isWeekly ? <Calendar className="h-3 w-3" /> : <BookOpen className="h-3 w-3" />}
                        <span>{isWeekly ? 'Kế hoạch tuần' : 'Giáo án theo tiết'}</span>
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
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
                    {item.metadata.textbook && (
                      <span className="truncate max-w-[160px]">{item.metadata.textbook}</span>
                    )}
                    <span>• {item.metadata.period_count} tiết</span>
                  </div>

                  <p className="text-[11px] text-textSecondary">
                    Cập nhật: {formatDateTime(item.updatedAt)}
                  </p>
                </div>

                {/* Thanh hành động đầy đủ (mở sửa, xem trước, sao chép, rà soát/lưu trữ, Word/PDF, xóa) */}
                <div className="space-y-2 border-t border-slate-100 pt-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenMaterial(item, false)}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer"
                    >
                      <span>Mở chỉnh sửa</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenMaterial(item, true)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-border bg-white hover:bg-slate-50 text-textSecondary hover:text-primary cursor-pointer"
                      title="Xem trước"
                      aria-label="Xem trước"
                    >
                      <Eye className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleExportWord(item)}
                      className="min-h-[44px] inline-flex items-center gap-1 px-2.5 rounded-xl border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-primary text-xs font-bold cursor-pointer"
                      title="Xuất Word (.docx)"
                    >
                      {!canExport ? <Lock className="h-3 w-3" /> : <FileText className="h-3.5 w-3.5" />}
                      <span>Word</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleExportPdf(item)}
                      className="min-h-[44px] inline-flex items-center gap-1 px-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
                      title="Xuất PDF"
                    >
                      {!canExport ? <Lock className="h-3 w-3" /> : <Download className="h-3.5 w-3.5" />}
                      <span>PDF</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDuplicate(item)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-border bg-slate-50 hover:bg-slate-100 text-textPrimary font-semibold cursor-pointer"
                      >
                        {!canDup ? <Lock className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>Sao chép</span>
                      </button>

                      {item.status !== 'confirmed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusUpdate(item, 'confirmed')}
                          className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Đã rà soát</span>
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

                      {onPrepareLecture && (
                        <button
                          type="button"
                          onClick={() => onPrepareLecture(item)}
                          className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border font-bold cursor-pointer ${
                            canUseLecture
                              ? 'border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800'
                              : 'border-slate-200 bg-slate-100 hover:bg-slate-200/70 text-slate-600'
                          }`}
                          title={
                            canUseLecture
                              ? 'Chuyển giáo án này sang Trợ lý thuyết giảng AI'
                              : 'Tính năng thuộc gói PLUS (đang khóa)'
                          }
                        >
                          {canUseLecture ? (
                            <Presentation className="h-3 w-3" />
                          ) : (
                            <Lock className="h-3 w-3 text-slate-500" />
                          )}
                          <span>Thuyết giảng</span>
                          {!canUseLecture && (
                            <span className="px-1 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold">
                              PLUS
                            </span>
                          )}
                        </button>
                      )}

                      {onPrepareQuickQuestions && (
                        <button
                          type="button"
                          onClick={() => onPrepareQuickQuestions(item)}
                          className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border font-bold cursor-pointer ${
                            canUseQuickQuestions
                              ? 'border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800'
                              : 'border-slate-200 bg-slate-100 hover:bg-slate-200/70 text-slate-600'
                          }`}
                          title={
                            canUseQuickQuestions
                              ? 'Tạo câu hỏi hỏi đáp nhanh từ tài liệu này'
                              : 'Tính năng thuộc gói PLUS (đang khóa)'
                          }
                        >
                          {canUseQuickQuestions ? (
                            <Sparkles className="h-3 w-3" />
                          ) : (
                            <Lock className="h-3 w-3 text-slate-500" />
                          )}
                          <span>Hỏi đáp nhanh</span>
                          {!canUseQuickQuestions && (
                            <span className="px-1 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold">
                              PLUS
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    {pendingDeleteId === item.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingDeleteId(null);
                            void onDeleteMaterial(item.id);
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

        {/* Mobile 3-Dot Action Sheet */}
        <MobileBottomSheet
          isOpen={Boolean(mobileMenuMaterial)}
          onClose={() => setMobileMenuMaterial(null)}
          title={mobileMenuMaterial?.title || 'Thao tác tài liệu'}
          subtitle={
            mobileMenuMaterial
              ? `${mobileMenuMaterial.metadata.subject} • Lớp ${mobileMenuMaterial.metadata.grade} • Cập nhật ${formatDateTime(mobileMenuMaterial.updatedAt)}`
              : undefined
          }
        >
          {mobileMenuMaterial && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  const target = mobileMenuMaterial;
                  setMobileMenuMaterial(null);
                  onOpenMaterial(target, false);
                }}
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-primary text-white text-xs font-bold flex items-center justify-between cursor-pointer"
              >
                <span>Mở chỉnh sửa</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = mobileMenuMaterial;
                    setMobileMenuMaterial(null);
                    onOpenMaterial(target, true);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-border bg-white text-xs font-semibold text-textPrimary flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye className="h-4 w-4 text-primary" />
                  <span>Xem trước</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = mobileMenuMaterial;
                    setMobileMenuMaterial(null);
                    void handleDuplicate(target);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-border bg-white text-xs font-semibold text-textPrimary flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="h-4 w-4 text-primary" />
                  <span>Sao chép</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = mobileMenuMaterial;
                    setMobileMenuMaterial(null);
                    void handleExportWord(target);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-blue-200 bg-blue-50/70 text-xs font-bold text-primary flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="h-4 w-4" />
                  <span>Xuất Word</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = mobileMenuMaterial;
                    setMobileMenuMaterial(null);
                    void handleExportPdf(target);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-emerald-200 bg-emerald-50/70 text-xs font-bold text-emerald-800 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Xuất PDF</span>
                </button>
              </div>

              {onPrepareLecture && (
                <button
                  type="button"
                  onClick={() => {
                    const target = mobileMenuMaterial;
                    setMobileMenuMaterial(null);
                    onPrepareLecture(target);
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-indigo-200 bg-indigo-50/70 text-indigo-800 text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Presentation className="h-4 w-4" />
                  <span>Chuyển sang Thuyết giảng AI</span>
                </button>
              )}

              {onPrepareQuickQuestions && (
                <button
                  type="button"
                  onClick={() => {
                    const target = mobileMenuMaterial;
                    setMobileMenuMaterial(null);
                    onPrepareQuickQuestions(target);
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-sky-200 bg-sky-50/70 text-sky-800 text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Tạo câu hỏi hỏi đáp nhanh</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = mobileMenuMaterial;
                  setMobileMenuMaterial(null);
                  if (window.confirm(`Xác nhận xóa vĩnh viễn "${target.title}"?`)) {
                    void onDeleteMaterial(target.id);
                  }
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-rose-200 bg-rose-50/60 text-rose-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Xóa tài liệu</span>
              </button>
            </div>
          )}
        </MobileBottomSheet>
        </>
      )}
    </div>
  );
};
