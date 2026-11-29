import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileEdit,
  Layers,
  Link2,
  Loader2,
  Lock,
  Plus,
  Presentation,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useWeeklyLessonPlanAutosave } from '../../hooks/useWeeklyLessonPlanAutosave';
import {
  getCurriculumFrameworkLabel,
  type LessonPlanMaterialStatus,
  type TeacherLessonPlanMaterial,
} from '../../types/lessonPlan';
import {
  ACADEMIC_SEMESTER_OPTIONS,
  createEmptyWeeklyPeriod,
  createStableId,
  evaluateWeeklyPlanTiming,
  getSemesterLabel,
  type AcademicSemester,
  type TeacherWeeklyLessonPlanMaterial,
  type WeeklyPeriodItem,
} from '../../types/weeklyLessonPlan';
import { getEducationLevelShortLabel } from '../../utils/educationLevelHelper';
import { exportLessonMaterialToDocx } from '../../utils/lessonPlanDocxExporter';
import {
  exportLessonMaterialToPdf,
  openLessonMaterialPrintPreview,
} from '../../utils/lessonPlanPdfExporter';
import { DocumentExportToolbar } from '../ui/DocumentExportToolbar';

interface WeeklyLessonPlanEditorProps {
  material: TeacherWeeklyLessonPlanMaterial;
  userId?: string | null;
  canEdit?: boolean;
  canExport?: boolean;
  canUseLecture?: boolean;
  canUseQuickQuestions?: boolean;
  availablePeriodPlans?: TeacherLessonPlanMaterial[];
  onBackToList: () => void;
  onSaved?: (updated: TeacherWeeklyLessonPlanMaterial) => void;
  onDelete?: (id: string) => void;
  onCreateDetailedPeriodPlan?: (
    weeklyMaterial: TeacherWeeklyLessonPlanMaterial,
    period: WeeklyPeriodItem
  ) => void;
  onOpenLinkedPeriodPlan?: (lessonPlanId: string) => void;
  onPrepareLectureForPeriod?: (
    weeklyMaterial: TeacherWeeklyLessonPlanMaterial,
    periodId: string
  ) => void;
  onPrepareQuickQuestionsForPeriod?: (
    weeklyMaterial: TeacherWeeklyLessonPlanMaterial,
    periodKey?: string
  ) => void;
}

const STATUS_OPTIONS: Array<{ value: LessonPlanMaterialStatus; label: string }> = [
  { value: 'draft', label: 'Bản nháp' },
  { value: 'confirmed', label: 'Đã rà soát' },
  { value: 'archived', label: 'Lưu trữ' },
];

function formatTimeShort(iso?: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

interface SimpleListEditorProps {
  label: string;
  placeholder: string;
  items: string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
}

const SimpleListEditor: React.FC<SimpleListEditorProps> = ({
  label,
  placeholder,
  items,
  disabled,
  onChange,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <label className="text-xs font-bold text-textPrimary">{label}</label>
      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...items, ''])}
          className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-primary/30 bg-blue-50/70 hover:bg-blue-100/70 text-primary text-xs font-semibold cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Thêm dòng</span>
        </button>
      )}
    </div>
    {items.length === 0 ? (
      <p className="text-xs text-textSecondary italic rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2">
        Chưa có nội dung. Nhấn &ldquo;Thêm dòng&rdquo; để nhập.
      </p>
    ) : (
      <div className="space-y-2">
        {items.map((val, idx) => (
          <div key={idx} className="flex items-start gap-2">
            <span className="mt-2.5 text-[11px] font-bold text-slate-400 w-5 text-right shrink-0">
              {idx + 1}.
            </span>
            <textarea
              rows={2}
              value={val}
              disabled={disabled}
              placeholder={placeholder}
              onChange={(e) => {
                const next = [...items];
                next[idx] = e.target.value;
                onChange(next);
              }}
              className="flex-1 min-w-0 rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
            />
            {!disabled && (
              <button
                type="button"
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-border text-textSecondary hover:text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
                title="Xóa dòng"
                aria-label="Xóa dòng"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
);

export const WeeklyLessonPlanEditor: React.FC<WeeklyLessonPlanEditorProps> = ({
  material: initialMaterial,
  userId,
  canEdit = true,
  canExport = false,
  canUseLecture = false,
  canUseQuickQuestions = false,
  availablePeriodPlans = [],
  onBackToList,
  onSaved,
  onDelete,
  onCreateDetailedPeriodPlan,
  onOpenLinkedPeriodPlan,
  onPrepareLectureForPeriod,
  onPrepareQuickQuestionsForPeriod,
}) => {
  // 'overview' hoặc periodId ổn định của 1 tiết cụ thể
  const [selectedKey, setSelectedKey] = useState<string>(
    initialMaterial.content.weeklyPeriods[0]?.periodId || 'overview'
  );
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [weekNumDraft, setWeekNumDraft] = useState<string | null>(null);
  const [plannedPeriodsDraft, setPlannedPeriodsDraft] = useState<string | null>(null);
  const [durationDraftByPeriod, setDurationDraftByPeriod] = useState<Record<string, string>>({});

  const {
    material,
    saveState,
    errorMessage,
    lastSavedAt,
    conflictRemote,
    localRecovery,
    updateTitle,
    updateStatus,
    updateContent,
    saveNow,
    resolveConflictKeepMine,
    resolveConflictUseRemote,
    applyLocalRecovery,
    dismissLocalRecovery,
  } = useWeeklyLessonPlanAutosave(initialMaterial, {
    userId,
    debounceMs: 1500,
    onSaved,
  });

  const timing = useMemo(() => {
    if (!material) return null;
    return evaluateWeeklyPlanTiming(material.content);
  }, [material]);

  if (!material || !timing) return null;

  const { content } = material;
  const activePeriodIndex = content.weeklyPeriods.findIndex((p) => p.periodId === selectedKey);
  const activePeriod = activePeriodIndex >= 0 ? content.weeklyPeriods[activePeriodIndex] : null;

  const updatePeriodById = (periodId: string, patch: Partial<WeeklyPeriodItem>) => {
    updateContent((prev) => ({
      ...prev,
      weeklyPeriods: prev.weeklyPeriods.map((p) =>
        p.periodId === periodId ? { ...p, ...patch } : p
      ),
    }));
  };

  const addNewPeriod = () => {
    const defaultDur = content.educationLevel === 'primary' ? 35 : 45;
    const newPeriod = createEmptyWeeklyPeriod(content.weeklyPeriods.length + 1, defaultDur);
    updateContent((prev) => ({
      ...prev,
      weeklyPeriods: [...prev.weeklyPeriods, newPeriod],
    }));
    setSelectedKey(newPeriod.periodId);
  };

  const duplicatePeriod = (period: WeeklyPeriodItem) => {
    const copy: WeeklyPeriodItem = {
      ...period,
      periodId: createStableId('per'),
      periodNumber: content.weeklyPeriods.length + 1,
      lessonTitle: `${period.lessonTitle} (Bản sao)`,
      linkedLessonPlanId: null,
      linkedLessonPlanTitle: null,
    };
    updateContent((prev) => {
      const idx = prev.weeklyPeriods.findIndex((p) => p.periodId === period.periodId);
      const next = [...prev.weeklyPeriods];
      next.splice(idx + 1, 0, copy);
      return {
        ...prev,
        weeklyPeriods: next.map((item, i) => ({ ...item, periodNumber: i + 1 })),
      };
    });
    setSelectedKey(copy.periodId);
  };

  const removePeriod = (periodId: string) => {
    if (content.weeklyPeriods.length <= 1) return;
    const idx = content.weeklyPeriods.findIndex((p) => p.periodId === periodId);
    const remaining = content.weeklyPeriods
      .filter((p) => p.periodId !== periodId)
      .map((item, i) => ({ ...item, periodNumber: i + 1 }));
    updateContent((prev) => ({ ...prev, weeklyPeriods: remaining }));
    if (selectedKey === periodId) {
      setSelectedKey(remaining[Math.max(0, idx - 1)]?.periodId || 'overview');
    }
  };

  const movePeriod = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= content.weeklyPeriods.length) return;
    updateContent((prev) => {
      const next = [...prev.weeklyPeriods];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return {
        ...prev,
        weeklyPeriods: next.map((item, i) => ({ ...item, periodNumber: i + 1 })),
      };
    });
  };

  const handleExportDocx = async () => {
    if (!canExport) {
      setExportMessage('Chức năng xuất Word (.docx) yêu cầu gói BASIC hoặc PLUS còn hiệu lực.');
      return;
    }
    setExportingDocx(true);
    setExportMessage(null);
    try {
      const res = await exportLessonMaterialToDocx(material);
      setExportMessage(`Đã xuất tệp Word: ${res.fileName}`);
    } catch (err: any) {
      setExportMessage(err?.message || 'Không thể xuất tệp Word (.docx).');
    } finally {
      setExportingDocx(false);
    }
  };

  const handleExportPdf = async () => {
    if (!canExport) {
      setExportMessage('Chức năng xuất PDF yêu cầu gói BASIC hoặc PLUS còn hiệu lực.');
      return;
    }
    setExportMessage(null);
    try {
      const res = await exportLessonMaterialToPdf(material);
      setExportMessage(`Đã xuất tệp PDF (${res.pageCount} trang): ${res.fileName}`);
    } catch (err: any) {
      setExportMessage(err?.message || 'Không thể xuất tệp PDF.');
    }
  };

  const renderAutosaveStatus = () => {
    switch (saveState) {
      case 'saving':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Đang tự động lưu...</span>
          </span>
        );
      case 'dirty':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
            <Clock className="h-3.5 w-3.5" />
            <span>Có thay đổi chưa lưu</span>
          </span>
        );
      case 'saved':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Đã lưu {lastSavedAt ? `lúc ${formatTimeShort(lastSavedAt)}` : ''}</span>
          </span>
        );
      case 'conflict':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Xung đột phiên bản</span>
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Chưa lưu được lên máy chủ</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-textSecondary">
            <CheckCircle2 className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {lastSavedAt ? `Đồng bộ lúc ${formatTimeShort(lastSavedAt)}` : 'Sẵn sàng chỉnh sửa'}
            </span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-3 pb-10 animate-in fade-in duration-150">
      {/* Thanh công cụ đầu trang (Compact UI) */}
      <div className="rounded-[10px] border border-border bg-surface p-3 sm:p-3.5 shadow-2xs space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToList}
              className="ef-btn-secondary shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Kho giáo án</span>
            </button>

            <div className="min-w-0 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-primary border border-blue-200 text-[11px] font-semibold">
                <Calendar className="h-3 w-3" />
                <span>Tuần {content.weekNumber} • {getEducationLevelShortLabel(content.educationLevel)} Lớp {content.grade}</span>
              </span>
              <span className="text-xs font-semibold text-textSecondary truncate">
                {content.subject} ({content.academicYear})
              </span>
              <span className="hidden md:inline-block">{renderAutosaveStatus()}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Chuyển Soạn thảo / Xem trước */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`min-h-[44px] sm:min-h-0 sm:h-7 inline-flex items-center gap-1 px-2.5 rounded-md text-xs font-semibold cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-white text-primary shadow-2xs'
                    : 'text-textSecondary hover:text-textPrimary'
                }`}
              >
                <FileEdit className="h-3.5 w-3.5" />
                <span>Sửa</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`min-h-[44px] sm:min-h-0 sm:h-7 inline-flex items-center gap-1 px-2.5 rounded-md text-xs font-semibold cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-white text-primary shadow-2xs'
                    : 'text-textSecondary hover:text-textPrimary'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Xem trước</span>
              </button>
            </div>

            <DocumentExportToolbar
              locked={!canExport}
              loadingGroup={exportingDocx ? 'word' : null}
              wordActions={[
                {
                  id: 'wp-word',
                  label: 'Word',
                  description: 'Xuất tệp Microsoft Word (.docx)',
                  onClick: handleExportDocx,
                },
              ]}
              pdfActions={[
                {
                  id: 'wp-pdf',
                  label: 'PDF',
                  description: 'Xuất tệp PDF trực tiếp',
                  onClick: handleExportPdf,
                },
              ]}
              printActions={
                canExport
                  ? [
                      {
                        id: 'wp-print',
                        label: 'In',
                        description: 'In hoặc Lưu PDF qua trình duyệt',
                        onClick: () => openLessonMaterialPrintPreview(material),
                      },
                    ]
                  : []
              }
            />

            <select
              aria-label="Trạng thái kế hoạch tuần"
              value={material.status}
              disabled={!canEdit}
              onChange={(e) => updateStatus(e.target.value as LessonPlanMaterialStatus)}
              className="min-h-[44px] sm:min-h-0 sm:h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            {canEdit && (
              <button
                type="button"
                onClick={() => void saveNow()}
                disabled={saveState === 'saving'}
                className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-xs font-semibold shadow-2xs cursor-pointer"
              >
                {saveState === 'saving' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>Lưu</span>
              </button>
            )}
          </div>
        </div>

        {/* Khung tham khảo gọn & cảnh báo chênh lệch số tiết (có nút tự điều chỉnh) */}
        <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 px-3.5 py-2 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="font-semibold text-textPrimary">
              {getCurriculumFrameworkLabel(content.curriculumFramework)}
            </span>
          </div>
          <span className="text-[11px] font-semibold text-slate-600">
            {timing.actualPeriods} tiết • {timing.totalDurationMinutes} phút
          </span>
        </div>

        {timing.hasMismatch && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-bold">
                  Số tiết dự kiến ({timing.plannedPeriods} tiết) đang khác số tiết hiện có ({timing.actualPeriods} tiết).
                </p>
                {timing.warnings.length > 1 &&
                  timing.warnings.slice(1).map((w, i) => <p key={i}>• {w}</p>)}
              </div>
            </div>
            {canEdit && timing.actualPeriods !== timing.plannedPeriods && timing.actualPeriods >= 1 && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => {
                    setPlannedPeriodsDraft(null);
                    updateContent((prev) => ({
                      ...prev,
                      plannedPeriodCount: timing.actualPeriods,
                    }));
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs cursor-pointer"
                >
                  Cập nhật số tiết dự kiến thành {timing.actualPeriods} tiết
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKey('overview')}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 font-semibold text-xs cursor-pointer"
                >
                  Chỉnh thủ công
                </button>
              </div>
            )}
          </div>
        )}

        {exportMessage && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-textPrimary flex items-center justify-between gap-2">
            <span>{exportMessage}</span>
            <button
              type="button"
              onClick={() => setExportMessage(null)}
              className="text-primary hover:underline cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}
      </div>

      {/* Khôi phục bản tạm cục bộ */}
      {localRecovery && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Phát hiện bản lưu tạm kế hoạch tuần chưa đồng bộ</p>
              <p>Bạn có muốn khôi phục các thay đổi cục bộ gần nhất không?</p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={applyLocalRecovery}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-700 text-white font-bold cursor-pointer"
            >
              Khôi phục
            </button>
            <button
              type="button"
              onClick={dismissLocalRecovery}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-amber-300 bg-white text-amber-900 font-semibold cursor-pointer"
            >
              Bỏ qua
            </button>
          </div>
        </div>
      )}

      {/* Xung đột 2 tab */}
      {saveState === 'conflict' && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Kế hoạch tuần vừa được cập nhật ở tab/thiết bị khác</p>
              <p>{errorMessage}</p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void resolveConflictKeepMine()}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-700 text-white font-bold cursor-pointer"
            >
              Giữ bản hiện tại
            </button>
            {conflictRemote && (
              <button
                type="button"
                onClick={resolveConflictUseRemote}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-rose-300 bg-white text-rose-900 font-semibold cursor-pointer"
              >
                Tải bản máy chủ
              </button>
            )}
          </div>
        </div>
      )}

      {saveState === 'error' && errorMessage && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => void saveNow()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-700 text-white font-bold self-start sm:self-center cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Thử lưu lại</span>
          </button>
        </div>
      )}

      {/* CHẾ ĐỘ XEM TRƯỚC TOÀN BỘ KẾ HOẠCH TUẦN */}
      {viewMode === 'preview' ? (
        <article className="rounded-2xl border border-border bg-white p-4 sm:p-6 md:p-8 shadow-xs space-y-6 text-sm text-textPrimary">
          <header className="border-b border-border pb-4 text-center space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-primary">
              KẾ HOẠCH DẠY HỌC THEO TUẦN
            </p>
            <h2 className="text-lg sm:text-xl font-extrabold">{material.title}</h2>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-textSecondary">
              <span>Môn: <strong className="text-textPrimary">{content.subject}</strong></span>
              <span>Lớp: <strong className="text-textPrimary">{content.grade}</strong></span>
              <span>{getSemesterLabel(content.semester)} • Năm học {content.academicYear}</span>
              <span>Tuần {content.weekNumber} ({timing.actualPeriods} tiết – {timing.totalDurationMinutes} phút)</span>
            </div>
          </header>

          {content.weeklyObjectives.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-sm font-extrabold uppercase text-primary">I. Mục tiêu chung tuần học</h3>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700">
                {content.weeklyObjectives.map((obj, i) => <li key={i}>{obj}</li>)}
              </ul>
            </section>
          )}

          {content.requiredMaterials.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-sm font-extrabold uppercase text-primary">II. Thiết bị &amp; Học liệu</h3>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700">
                {content.requiredMaterials.map((m, i) => <li key={i}>{m}</li>)}
              </ul>
            </section>
          )}

          <section className="space-y-2.5">
            <h3 className="text-sm font-extrabold uppercase text-primary">
              III. Phân bổ tiến trình các tiết trong tuần
            </h3>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[680px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 text-left font-bold text-textPrimary border-b border-border">
                    <th className="p-3 w-44 border-r border-border">Tiết &amp; Tên bài</th>
                    <th className="p-3 border-r border-border">Mục tiêu &amp; Nội dung</th>
                    <th className="p-3 border-r border-border">Hoạt động GV &amp; HS</th>
                    <th className="p-3 w-44">Đánh giá &amp; Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border align-top">
                  {content.weeklyPeriods.map((p, idx) => (
                    <tr key={p.periodId} className="bg-white">
                      <td className="p-3 border-r border-border space-y-1">
                        <p className="font-bold text-primary">Tiết {p.periodNumber || idx + 1} ({p.durationMinutes}p)</p>
                        <p className="font-semibold text-textPrimary">{p.lessonTitle}</p>
                        {p.linkedLessonPlanId && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            <Link2 className="h-3 w-3" />
                            <span>Có giáo án chi tiết</span>
                          </span>
                        )}
                      </td>
                      <td className="p-3 border-r border-border space-y-1.5 text-slate-700">
                        {p.learningObjectives.length > 0 && (
                          <div>
                            <p className="font-semibold text-textPrimary text-xs">Mục tiêu:</p>
                            <ul className="list-disc pl-4 space-y-0.5 text-xs">
                              {p.learningObjectives.map((o, i) => <li key={i}>{o}</li>)}
                            </ul>
                          </div>
                        )}
                        {p.teachingContent && (
                          <p className="text-xs whitespace-pre-line"><strong>Nội dung:</strong> {p.teachingContent}</p>
                        )}
                      </td>
                      <td className="p-3 border-r border-border space-y-1.5 text-xs text-slate-700 whitespace-pre-line">
                        {p.teacherActivities && <p><strong>GV:</strong> {p.teacherActivities}</p>}
                        {p.studentActivities && <p><strong>HS:</strong> {p.studentActivities}</p>}
                      </td>
                      <td className="p-3 space-y-1 text-xs text-slate-700">
                        {p.assessment && <p><strong>Đánh giá:</strong> {p.assessment}</p>}
                        {p.additionalNotes && <p><strong>Ghi chú:</strong> {p.additionalNotes}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-1.5 border-t border-border pt-4">
            <h3 className="text-sm font-extrabold uppercase text-primary">IV. Đánh giá chung &amp; Điều chỉnh sau tuần dạy</h3>
            {content.assessmentNotes && (
              <p className="text-xs sm:text-sm text-slate-700">
                <strong>Ghi chú đánh giá tuần:</strong> {content.assessmentNotes}
              </p>
            )}
            <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-line">
              <strong>Điều chỉnh sau tuần dạy:</strong>{' '}
              {content.postTeachingReflection.trim()
                ? content.postTeachingReflection
                : '(Để trống – Giáo viên tự ghi chú sau khi dạy thực tế.)'}
            </p>
          </section>
        </article>
      ) : (
        /* CHẾ ĐỘ SOẠN THẢO 2 CỘT DESKTOP / 1 CỘT + THANH CHUYỂN TIẾT MOBILE */
        <>
          {/* Thanh chuyển tiết ngang cho Mobile / Tablet (< lg) */}
          <div className="lg:hidden overflow-x-auto no-scrollbar -mx-1 px-1">
            <div className="flex items-center gap-1.5 min-w-max pb-1">
              <button
                type="button"
                onClick={() => setSelectedKey('overview')}
                className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                  selectedKey === 'overview'
                    ? 'bg-primary text-white shadow-xs'
                    : 'bg-surface border border-border text-textSecondary'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Thông tin tuần</span>
              </button>
              {content.weeklyPeriods.map((p, idx) => (
                <button
                  key={p.periodId}
                  type="button"
                  onClick={() => setSelectedKey(p.periodId)}
                  className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                    selectedKey === p.periodId
                      ? 'bg-primary text-white shadow-xs'
                      : 'bg-surface border border-border text-textSecondary'
                  }`}
                >
                  <span>Tiết {p.periodNumber || idx + 1}</span>
                  <span className="opacity-75">({p.durationMinutes}p)</span>
                </button>
              ))}
              {canEdit && (
                <button
                  type="button"
                  onClick={addNewPeriod}
                  className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-dashed border-primary text-primary text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm tiết</span>
                </button>
              )}
            </div>
          </div>

          {/* Thanh chuyển tiết cuộn ngang trên Mobile & Tablet (< lg) */}
          <div className="lg:hidden space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedKey('overview')}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1.5 border transition cursor-pointer ${
                  selectedKey === 'overview'
                    ? 'bg-primary text-white border-primary shadow-xs'
                    : 'bg-white text-textPrimary border-border hover:bg-slate-50'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Tổng quan tuần</span>
              </button>

              {content.weeklyPeriods.map((p, idx) => {
                const active = selectedKey === p.periodId;
                return (
                  <button
                    key={`mobile-tab-${p.periodId}`}
                    type="button"
                    onClick={() => setSelectedKey(p.periodId)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1 border transition cursor-pointer ${
                      active
                        ? 'bg-primary text-white border-primary shadow-xs'
                        : 'bg-white text-textSecondary border-border hover:bg-slate-50'
                    }`}
                  >
                    <span>Tiết {p.periodNumber || idx + 1}</span>
                    <span className={`text-[10px] font-medium ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                      ({p.durationMinutes}p)
                    </span>
                  </button>
                );
              })}

              {canEdit && (
                <button
                  type="button"
                  onClick={addNewPeriod}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1 border border-dashed border-primary/50 bg-blue-50/70 text-primary cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm tiết</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Cột trái Desktop: Danh sách tiết & Thông tin tuần */}
            <aside className="hidden lg:block lg:col-span-3 sticky top-4 space-y-3">
              <div className="rounded-2xl border border-border bg-surface p-3 shadow-xs space-y-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedKey('overview')}
                  className={`w-full min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-left transition cursor-pointer ${
                    selectedKey === 'overview'
                      ? 'bg-primary text-white shadow-xs'
                      : 'text-textPrimary hover:bg-slate-100'
                  }`}
                >
                  <Layers className="h-4 w-4 shrink-0" />
                  <span className="truncate">Thông tin chung tuần</span>
                </button>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-textSecondary">
                    Danh sách tiết ({content.weeklyPeriods.length})
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={addNewPeriod}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Thêm tiết</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1 max-h-[55vh] overflow-y-auto no-scrollbar">
                  {content.weeklyPeriods.map((p, idx) => {
                    const active = selectedKey === p.periodId;
                    return (
                      <button
                        key={p.periodId}
                        type="button"
                        onClick={() => setSelectedKey(p.periodId)}
                        className={`w-full min-h-[44px] flex flex-col gap-0.5 px-3 py-2 rounded-xl text-left transition cursor-pointer ${
                          active
                            ? 'bg-primary text-white shadow-xs'
                            : 'text-textSecondary hover:text-textPrimary hover:bg-slate-100/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs font-bold">
                          <span>Tiết {p.periodNumber || idx + 1}</span>
                          <span className={`text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                            {p.durationMinutes} phút
                          </span>
                        </div>
                        <span className={`text-[11px] truncate ${active ? 'text-blue-50' : 'text-textSecondary'}`}>
                          {p.lessonTitle || 'Chưa đặt tên bài'}
                        </span>
                        {p.linkedLessonPlanId && (
                          <span className={`text-[10px] inline-flex items-center gap-1 ${active ? 'text-emerald-200' : 'text-emerald-700'}`}>
                            <Link2 className="h-2.5 w-2.5" />
                            <span>Đã liên kết giáo án</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-3.5 shadow-xs space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-textSecondary">Số tiết dự kiến:</span>
                  <strong className="text-textPrimary">{timing.plannedPeriods} tiết</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-textSecondary">Số tiết hiện có:</span>
                  <strong className={timing.actualPeriods === timing.plannedPeriods ? 'text-emerald-700' : 'text-amber-700'}>
                    {timing.actualPeriods} tiết
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-textSecondary">Tổng thời lượng:</span>
                  <strong className="text-textPrimary">{timing.totalDurationMinutes} phút</strong>
                </div>

                {onDelete && (
                  <div className="pt-2 border-t border-border">
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa kế hoạch tuần</span>
                      </button>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold text-rose-700 text-center">
                          Xác nhận xóa vĩnh viễn?
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onDelete(material.id)}
                            className="min-h-[38px] rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                          >
                            Xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="min-h-[38px] rounded-lg border border-border bg-white text-textPrimary font-semibold cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </aside>

            {/* Cột phải: Nội dung chi tiết Thông tin tuần HOẶC Tiết đang chọn */}
            <div className="lg:col-span-9 min-w-0 space-y-4">
              {selectedKey === 'overview' || !activePeriod ? (
                <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-5">
                  <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
                    Thông tin chung kế hoạch tuần
                  </h2>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">Tiêu đề kế hoạch tuần</label>
                    <input
                      type="text"
                      value={material.title}
                      disabled={!canEdit}
                      onChange={(e) => updateTitle(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm font-semibold text-textPrimary focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Năm học</label>
                      <input
                        type="text"
                        value={content.academicYear}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({ ...prev, academicYear: e.target.value }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Học kỳ</label>
                      <select
                        value={content.semester}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            semester: e.target.value as AcademicSemester,
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                      >
                        {ACADEMIC_SEMESTER_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Tuần học</label>
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={weekNumDraft ?? String(content.weekNumber)}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setWeekNumDraft(raw);
                          const parsed = parseInt(raw, 10);
                          if (!Number.isNaN(parsed)) {
                            updateContent((prev) => ({
                              ...prev,
                              weekNumber: Math.max(1, Math.min(40, parsed)),
                            }));
                          }
                        }}
                        onBlur={() => setWeekNumDraft(null)}
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-bold text-textPrimary">Bộ sách giáo khoa</label>
                      <input
                        type="text"
                        value={content.textbookSeries}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({ ...prev, textbookSeries: e.target.value }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Số tiết dự kiến tuần</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={plannedPeriodsDraft ?? String(content.plannedPeriodCount)}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setPlannedPeriodsDraft(raw);
                          const parsed = parseInt(raw, 10);
                          if (!Number.isNaN(parsed)) {
                            updateContent((prev) => ({
                              ...prev,
                              plannedPeriodCount: Math.max(1, Math.min(20, parsed)),
                            }));
                          }
                        }}
                        onBlur={() => setPlannedPeriodsDraft(null)}
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <SimpleListEditor
                    label="Mục tiêu chung của tuần học"
                    placeholder="Nhập mục tiêu trọng tâm trong tuần..."
                    items={content.weeklyObjectives}
                    disabled={!canEdit}
                    onChange={(weeklyObjectives) =>
                      updateContent((prev) => ({ ...prev, weeklyObjectives }))
                    }
                  />

                  <SimpleListEditor
                    label="Thiết bị & Học liệu chuẩn bị chung"
                    placeholder="Nhập thiết bị, phiếu học tập cần chuẩn bị..."
                    items={content.requiredMaterials}
                    disabled={!canEdit}
                    onChange={(requiredMaterials) =>
                      updateContent((prev) => ({ ...prev, requiredMaterials }))
                    }
                  />

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">
                      Ghi chú kiểm tra, đánh giá tuần
                    </label>
                    <textarea
                      rows={3}
                      value={content.assessmentNotes}
                      disabled={!canEdit}
                      onChange={(e) =>
                        updateContent((prev) => ({ ...prev, assessmentNotes: e.target.value }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">Ghi chú giáo viên</label>
                    <textarea
                      rows={2}
                      value={content.teacherNotes}
                      disabled={!canEdit}
                      onChange={(e) =>
                        updateContent((prev) => ({ ...prev, teacherNotes: e.target.value }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">
                      Điều chỉnh sau tuần dạy (Giáo viên tự ghi nhận sau khi dạy thực tế)
                    </label>
                    <textarea
                      rows={4}
                      value={content.postTeachingReflection}
                      disabled={!canEdit}
                      placeholder="Ghi chú thực tế sau khi kết thúc tuần học..."
                      onChange={(e) =>
                        updateContent((prev) => ({ ...prev, postTeachingReflection: e.target.value }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                    />
                  </div>
                </section>
              ) : (
                /* TRÌNH CHỈNH SỬA 1 TIẾT CỤ THỂ TRONG TUẦN */
                <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-border pb-3">
                    <div className="min-w-0">
                      <h2 className="text-sm sm:text-base font-bold text-textPrimary">
                        Tiết {activePeriod.periodNumber || activePeriodIndex + 1}:{' '}
                        {activePeriod.lessonTitle || 'Chưa đặt tên'}
                      </h2>
                    </div>

                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={activePeriodIndex <= 0}
                          onClick={() => movePeriod(activePeriodIndex, -1)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                          title="Chuyển tiết lên"
                          aria-label="Chuyển tiết lên"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={activePeriodIndex >= content.weeklyPeriods.length - 1}
                          onClick={() => movePeriod(activePeriodIndex, 1)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                          title="Chuyển tiết xuống"
                          aria-label="Chuyển tiết xuống"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicatePeriod(activePeriod)}
                          className="min-h-[40px] inline-flex items-center gap-1 px-2.5 rounded-xl border border-border bg-white text-xs font-semibold text-textPrimary hover:bg-slate-50 cursor-pointer"
                          title="Sao chép tiết này"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Sao chép</span>
                        </button>
                        <button
                          type="button"
                          disabled={content.weeklyPeriods.length <= 1}
                          onClick={() => removePeriod(activePeriod.periodId)}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                          title="Xóa tiết"
                          aria-label="Xóa tiết"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Khối liên kết sang Giáo án chi tiết & học liệu giảng dạy (tiêu đề/mô tả trên, nút chức năng dưới) */}
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 sm:p-4 space-y-3 text-xs">
                    <div className="space-y-1">
                      <p className="font-bold text-indigo-950 flex items-center gap-1.5">
                        <Link2 className="h-4 w-4 text-indigo-700 shrink-0" />
                        <span>Liên kết giáo án chi tiết &amp; học liệu tiết dạy</span>
                      </p>
                      <p className="text-indigo-900/80 leading-relaxed">
                        Mở rộng tiết này thành giáo án chi tiết hoặc chuyển sang trợ lý giảng dạy (không tự gọi AI).
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onCreateDetailedPeriodPlan && (
                        <button
                          type="button"
                          onClick={() => onCreateDetailedPeriodPlan(material, activePeriod)}
                          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold shadow-xs cursor-pointer"
                        >
                          <BookOpen className="h-4 w-4 shrink-0" />
                          <span>Soạn giáo án chi tiết</span>
                        </button>
                      )}

                      {onPrepareLectureForPeriod && (
                        <button
                          type="button"
                          onClick={() => onPrepareLectureForPeriod(material, activePeriod.periodId)}
                          className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition ${
                            canUseLecture
                              ? 'border-indigo-300 bg-white hover:bg-indigo-50 text-indigo-900'
                              : 'border-slate-200 bg-slate-100/90 hover:bg-slate-200/70 text-slate-600'
                          }`}
                          title={
                            canUseLecture
                              ? 'Chuyển thông tin tiết này sang Trợ lý thuyết giảng AI'
                              : 'Tính năng thuộc gói PLUS (đang khóa ở gói hiện tại)'
                          }
                        >
                          {canUseLecture ? (
                            <Presentation className="h-4 w-4 text-indigo-700 shrink-0" />
                          ) : (
                            <Lock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          )}
                          <span>Tạo nội dung thuyết giảng</span>
                          {!canUseLecture && (
                            <span className="ml-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                              PLUS
                            </span>
                          )}
                        </button>
                      )}

                      {onPrepareQuickQuestionsForPeriod && (
                        <button
                          type="button"
                          onClick={() =>
                            onPrepareQuickQuestionsForPeriod(
                              material,
                              (activePeriod as { periodKey?: string; periodId?: string }).periodKey ||
                                activePeriod.periodId
                            )
                          }
                          className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition ${
                            canUseQuickQuestions
                              ? 'border-sky-300 bg-white hover:bg-sky-50 text-sky-900'
                              : 'border-slate-200 bg-slate-100/90 hover:bg-slate-200/70 text-slate-600'
                          }`}
                          title={
                            canUseQuickQuestions
                              ? 'Tạo câu hỏi hỏi đáp nhanh cho tiết này'
                              : 'Tính năng thuộc gói PLUS (đang khóa ở gói hiện tại)'
                          }
                        >
                          {canUseQuickQuestions ? (
                            <Sparkles className="h-4 w-4 text-sky-700 shrink-0" />
                          ) : (
                            <Lock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          )}
                          <span>Tạo câu hỏi hỏi đáp nhanh</span>
                          {!canUseQuickQuestions && (
                            <span className="ml-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                              PLUS
                            </span>
                          )}
                        </button>
                      )}
                    </div>

                    {activePeriod.linkedLessonPlanId ? (
                      <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-emerald-800 font-semibold">
                          Đã liên kết: <strong>{activePeriod.linkedLessonPlanTitle || activePeriod.linkedLessonPlanId}</strong>
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {onOpenLinkedPeriodPlan && (
                            <button
                              type="button"
                              onClick={() => onOpenLinkedPeriodPlan(activePeriod.linkedLessonPlanId!)}
                              className="inline-flex items-center gap-1 text-primary font-bold hover:underline cursor-pointer"
                            >
                              <span>Mở giáo án</span>
                              <ExternalLink className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() =>
                                updatePeriodById(activePeriod.periodId, {
                                  linkedLessonPlanId: null,
                                  linkedLessonPlanTitle: null,
                                })
                              }
                              className="text-rose-600 font-semibold hover:underline cursor-pointer"
                            >
                              Gỡ liên kết
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      canEdit &&
                      availablePeriodPlans.length > 0 && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <span className="text-indigo-900 font-semibold shrink-0">
                            Hoặc gắn giáo án tiết đã lưu:
                          </span>
                          <select
                            value=""
                            onChange={(e) => {
                              const picked = availablePeriodPlans.find((lp) => lp.id === e.target.value);
                              if (picked) {
                                updatePeriodById(activePeriod.periodId, {
                                  linkedLessonPlanId: picked.id,
                                  linkedLessonPlanTitle: picked.title,
                                });
                              }
                            }}
                            className="flex-1 min-h-[40px] rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs text-textPrimary"
                          >
                            <option value="">-- Chọn một giáo án theo tiết đã lưu --</option>
                            {availablePeriodPlans.map((lp) => (
                              <option key={lp.id} value={lp.id}>
                                {lp.title} (Lớp {lp.metadata.grade} – {lp.metadata.subject})
                              </option>
                            ))}
                          </select>
                        </div>
                      )
                    )}
                  </div>

                  {/* Thông tin cơ bản của tiết */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                    <div className="sm:col-span-9 space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Tên bài học của tiết này</label>
                      <input
                        type="text"
                        value={activePeriod.lessonTitle}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updatePeriodById(activePeriod.periodId, { lessonTitle: e.target.value })
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm font-semibold text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-3 space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Thời lượng (phút)</label>
                      <input
                        type="number"
                        min={15}
                        max={120}
                        value={
                          durationDraftByPeriod[activePeriod.periodId] ??
                          String(activePeriod.durationMinutes)
                        }
                        disabled={!canEdit}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setDurationDraftByPeriod((prev) => ({
                            ...prev,
                            [activePeriod.periodId]: raw,
                          }));
                          const parsed = parseInt(raw, 10);
                          if (!Number.isNaN(parsed) && parsed >= 1) {
                            updatePeriodById(activePeriod.periodId, {
                              durationMinutes: Math.max(15, Math.min(120, parsed)),
                            });
                          }
                        }}
                        onBlur={() =>
                          setDurationDraftByPeriod((prev) => {
                            const next = { ...prev };
                            delete next[activePeriod.periodId];
                            return next;
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <SimpleListEditor
                    label="Mục tiêu học tập của tiết"
                    placeholder="Nhập mục tiêu trọng tâm..."
                    items={activePeriod.learningObjectives}
                    disabled={!canEdit}
                    onChange={(learningObjectives) =>
                      updatePeriodById(activePeriod.periodId, { learningObjectives })
                    }
                  />

                  <SimpleListEditor
                    label="Yêu cầu cần đạt của tiết"
                    placeholder="Nhập yêu cầu cần đạt cụ thể..."
                    items={activePeriod.expectedOutcomes}
                    disabled={!canEdit}
                    onChange={(expectedOutcomes) =>
                      updatePeriodById(activePeriod.periodId, { expectedOutcomes })
                    }
                  />

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-textPrimary">Nội dung dạy học trọng tâm</label>
                    <textarea
                      rows={3}
                      value={activePeriod.teachingContent}
                      disabled={!canEdit}
                      onChange={(e) =>
                        updatePeriodById(activePeriod.periodId, { teachingContent: e.target.value })
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Hoạt động của Giáo viên</label>
                      <textarea
                        rows={5}
                        value={activePeriod.teacherActivities}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updatePeriodById(activePeriod.periodId, {
                            teacherActivities: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Hoạt động của Học sinh</label>
                      <textarea
                        rows={5}
                        value={activePeriod.studentActivities}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updatePeriodById(activePeriod.periodId, {
                            studentActivities: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Cách đánh giá trong tiết</label>
                      <textarea
                        rows={2}
                        value={activePeriod.assessment}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updatePeriodById(activePeriod.periodId, { assessment: e.target.value })
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Ghi chú bổ sung</label>
                      <textarea
                        rows={2}
                        value={activePeriod.additionalNotes}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updatePeriodById(activePeriod.periodId, {
                            additionalNotes: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
