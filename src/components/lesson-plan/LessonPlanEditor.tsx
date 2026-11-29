import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  FileEdit,
  Info,
  Layers,
  Loader2,
  Lock,
  Plus,
  Presentation,
  RefreshCw,
  Save,
  Sparkles,
  Target,
  Trash2,
  Wrench,
  MessageSquareText,
} from 'lucide-react';
import { useLessonPlanAutosave } from '../../hooks/useLessonPlanAutosave';
import {
  createEmptyActivity,
  getCurriculumFrameworkLabel,
  type LessonPlanActivity,
  type LessonPlanActivityStage,
  type LessonPlanMaterialStatus,
  type TeacherLessonPlanMaterial,
} from '../../types/lessonPlan';
import { getEducationLevelShortLabel } from '../../utils/educationLevelHelper';
import { exportLessonMaterialToDocx } from '../../utils/lessonPlanDocxExporter';
import {
  exportLessonMaterialToPdf,
  openLessonMaterialPrintPreview,
} from '../../utils/lessonPlanPdfExporter';
import { DocumentExportToolbar } from '../ui/DocumentExportToolbar';

type EditorSectionId =
  | 'general'
  | 'objectives'
  | 'equipment'
  | 'activities'
  | 'assessment'
  | 'reflection';

interface LessonPlanEditorProps {
  material: TeacherLessonPlanMaterial;
  userId?: string | null;
  canEdit?: boolean;
  canExport?: boolean;
  canUseLecture?: boolean;
  canUseQuickQuestions?: boolean;
  initialViewMode?: 'edit' | 'preview';
  onBackToList: () => void;
  onSaved?: (updated: TeacherLessonPlanMaterial) => void;
  onDelete?: (id: string) => void;
  onPrepareLecture?: (material: TeacherLessonPlanMaterial) => void;
  onPrepareQuickQuestions?: (material: TeacherLessonPlanMaterial) => void;
}

const SECTION_ITEMS: Array<{
  id: EditorSectionId;
  shortLabel: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', shortLabel: '1. Thông tin chung', label: '1. Thông tin chung', icon: Info },
  { id: 'objectives', shortLabel: '2. Mục tiêu', label: '2. Mục tiêu bài học', icon: Target },
  { id: 'equipment', shortLabel: '3. Thiết bị', label: '3. Thiết bị & Học liệu', icon: Wrench },
  { id: 'activities', shortLabel: '4. Hoạt động', label: '4. Tiến trình dạy học', icon: Layers },
  { id: 'assessment', shortLabel: '5. Đánh giá', label: '5. Đánh giá & Củng cố', icon: ClipboardList },
  { id: 'reflection', shortLabel: '6. Sau bài dạy', label: '6. Điều chỉnh sau bài dạy', icon: MessageSquareText },
];

const STAGE_LABELS: Record<LessonPlanActivityStage, string> = {
  warm_up: 'Mở đầu / Khởi động',
  knowledge_formation: 'Hình thành kiến thức',
  practice: 'Luyện tập / Thực hành',
  application: 'Vận dụng / Mở rộng',
  custom: 'Hoạt động bổ sung',
};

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

interface StringListEditorProps {
  label: string;
  placeholder: string;
  items: string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
}

const StringListEditor: React.FC<StringListEditorProps> = ({
  label,
  placeholder,
  items,
  disabled,
  onChange,
}) => {
  const handleItemChange = (index: number, value: string) => {
    const next = [...items];
    next[index] = value;
    onChange(next);
  };

  const handleAdd = () => {
    onChange([...items, '']);
  };

  const handleRemove = (index: number) => {
    onChange(items.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-bold text-textPrimary">{label}</label>
        {!disabled && (
          <button
            type="button"
            onClick={handleAdd}
            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-primary/30 bg-blue-50/70 hover:bg-blue-100/70 text-primary text-xs font-semibold transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm dòng</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-textSecondary italic rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2.5">
          Chưa có mục nào. Nhấn &ldquo;Thêm dòng&rdquo; để bổ sung.
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((item, idx) => (
            <div key={idx} className="flex items-start gap-2">
              <span className="mt-2.5 text-[11px] font-bold text-slate-400 w-5 text-right shrink-0">
                {idx + 1}.
              </span>
              <textarea
                rows={2}
                value={item}
                disabled={disabled}
                onChange={(e) => handleItemChange(idx, e.target.value)}
                placeholder={placeholder}
                className="flex-1 min-w-0 rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50 disabled:text-textSecondary resize-y"
              />
              {!disabled && (
                <button
                  type="button"
                  onClick={() => handleRemove(idx)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-border text-textSecondary hover:text-rose-600 hover:bg-rose-50 transition shrink-0 cursor-pointer"
                  title="Xóa dòng này"
                  aria-label="Xóa dòng này"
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
};

export const LessonPlanEditor: React.FC<LessonPlanEditorProps> = ({
  material: initialMaterial,
  userId,
  canEdit = true,
  canExport = false,
  canUseLecture = false,
  canUseQuickQuestions = false,
  initialViewMode = 'edit',
  onBackToList,
  onSaved,
  onDelete,
  onPrepareLecture,
  onPrepareQuickQuestions,
}) => {
  const [activeSection, setActiveSection] = useState<EditorSectionId>('general');
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>(initialViewMode);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportingDocx, setExportingDocx] = useState(false);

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
  } = useLessonPlanAutosave(initialMaterial, {
    userId,
    debounceMs: 1500,
    onSaved,
  });

  const totalActivityMinutes = useMemo(() => {
    if (!material) return 0;
    return material.content.activities.reduce(
      (sum, act) => sum + (Number(act.durationMinutes) || 0),
      0
    );
  }, [material]);

  if (!material) return null;

  const { content } = material;
  const targetTotalMinutes =
    (Number(content.generalInfo.periodCount) || 1) *
    (Number(content.generalInfo.periodDurationMinutes) || 45);

  const updateActivity = (index: number, patch: Partial<LessonPlanActivity>) => {
    updateContent((prev) => {
      const nextActivities = [...prev.activities];
      nextActivities[index] = { ...nextActivities[index], ...patch };
      return { ...prev, activities: nextActivities };
    });
  };

  const addActivity = () => {
    updateContent((prev) => ({
      ...prev,
      activities: [...prev.activities, createEmptyActivity(prev.activities.length)],
    }));
  };

  const removeActivity = (index: number) => {
    updateContent((prev) => ({
      ...prev,
      activities: prev.activities.filter((_, idx) => idx !== index),
    }));
  };

  const moveActivity = (index: number, direction: -1 | 1) => {
    updateContent((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.activities.length) return prev;
      const next = [...prev.activities];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, activities: next };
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
      {/* Thanh công cụ trên cùng (Compact UI) */}
      <div className="rounded-[10px] border border-border bg-surface p-3 sm:p-3.5 shadow-2xs space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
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
                <BookOpen className="h-3 w-3" />
                <span>{getEducationLevelShortLabel(content.generalInfo.educationLevel)}</span>
                <span>• Lớp {content.generalInfo.grade}</span>
              </span>
              <span className="text-xs font-semibold text-textSecondary truncate">
                {content.generalInfo.subject}
              </span>
              <span className="hidden md:inline-block">{renderAutosaveStatus()}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Chuyển chế độ Soạn thảo / Xem trước */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`min-h-[44px] sm:min-h-0 sm:h-7 inline-flex items-center gap-1 px-2.5 rounded-md text-xs font-semibold transition cursor-pointer ${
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
                className={`min-h-[44px] sm:min-h-0 sm:h-7 inline-flex items-center gap-1 px-2.5 rounded-md text-xs font-semibold transition cursor-pointer ${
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
                  id: 'lp-word',
                  label: 'Word',
                  description: 'Xuất tệp Microsoft Word (.docx)',
                  onClick: handleExportDocx,
                },
              ]}
              pdfActions={[
                {
                  id: 'lp-pdf',
                  label: 'PDF',
                  description: 'Xuất tệp PDF trực tiếp',
                  onClick: handleExportPdf,
                },
              ]}
              printActions={
                canExport
                  ? [
                      {
                        id: 'lp-print',
                        label: 'In',
                        description: 'In hoặc Lưu PDF qua trình duyệt',
                        onClick: () => openLessonMaterialPrintPreview(material),
                      },
                    ]
                  : []
              }
            />

            {onPrepareLecture && (
              <button
                type="button"
                onClick={() => onPrepareLecture(material)}
                className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                  canUseLecture
                    ? 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    : 'border-slate-200 bg-slate-100 hover:bg-slate-200/70 text-slate-500'
                }`}
                title={
                  canUseLecture
                    ? 'Chuyển sang Trợ lý thuyết giảng AI'
                    : 'Tính năng thuộc gói PLUS'
                }
              >
                {canUseLecture ? (
                  <Presentation className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Lock className="h-3 w-3 text-slate-400" />
                )}
                <span>Thuyết giảng</span>
                {!canUseLecture && (
                  <span className="px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold">
                    PLUS
                  </span>
                )}
              </button>
            )}

            {onPrepareQuickQuestions && (
              <button
                type="button"
                onClick={() => onPrepareQuickQuestions(material)}
                className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                  canUseQuickQuestions
                    ? 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    : 'border-slate-200 bg-slate-100 hover:bg-slate-200/70 text-slate-500'
                }`}
                title={
                  canUseQuickQuestions
                    ? 'Chuyển sang Trợ lý hỏi đáp nhanh'
                    : 'Tính năng thuộc gói PLUS'
                }
              >
                {canUseQuickQuestions ? (
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Lock className="h-3 w-3 text-slate-400" />
                )}
                <span>Hỏi đáp nhanh</span>
                {!canUseQuickQuestions && (
                  <span className="px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold">
                    PLUS
                  </span>
                )}
              </button>
            )}

            {/* Trạng thái bản nháp */}
            <select
              aria-label="Trạng thái giáo án"
              value={material.status}
              disabled={!canEdit}
              onChange={(e) => updateStatus(e.target.value as LessonPlanMaterialStatus)}
              className="min-h-[44px] sm:min-h-0 sm:h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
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
                className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-xs font-semibold shadow-2xs transition cursor-pointer"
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

        {/* Ghi chú khung chương trình gọn gàng */}
        <div className="rounded-lg border border-blue-200/70 bg-blue-50/40 px-3 py-1.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="font-semibold text-textPrimary truncate">
              {getCurriculumFrameworkLabel(content.curriculumFramework)}
            </span>
          </div>
          <span className="text-[11px] text-textSecondary truncate">{content.curriculumNotice}</span>
        </div>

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

      {/* Cảnh báo khôi phục bản tạm cục bộ */}
      {localRecovery && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Phát hiện bản lưu tạm trên trình duyệt chưa đồng bộ</p>
              <p className="text-amber-800 mt-0.5">
                Phiên làm việc trước có thể bị gián đoạn kết nối. Bạn có muốn khôi phục các chỉnh sửa gần nhất không?
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={applyLocalRecovery}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold transition cursor-pointer"
            >
              Khôi phục bản tạm
            </button>
            <button
              type="button"
              onClick={dismissLocalRecovery}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/50 text-amber-900 font-semibold transition cursor-pointer"
            >
              Bỏ qua
            </button>
          </div>
        </div>
      )}

      {/* Cảnh báo xung đột đồng thời (Optimistic Concurrency Conflict) */}
      {saveState === 'conflict' && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Giáo án vừa được cập nhật ở tab hoặc thiết bị khác</p>
              <p className="text-rose-800 mt-0.5">
                {errorMessage || 'Vui lòng chọn giữ phiên bản hiện tại trên màn hình hoặc tải lại phiên bản mới nhất trên máy chủ.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void resolveConflictKeepMine()}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold transition cursor-pointer"
            >
              Giữ bản hiện tại
            </button>
            {conflictRemote && (
              <button
                type="button"
                onClick={resolveConflictUseRemote}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-300 bg-white hover:bg-rose-100/50 text-rose-900 font-semibold transition cursor-pointer"
              >
                Tải bản máy chủ
              </button>
            )}
          </div>
        </div>
      )}

      {/* Thông báo lỗi lưu thông thường */}
      {saveState === 'error' && errorMessage && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void saveNow()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold shrink-0 self-start sm:self-center cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Thử lưu lại</span>
          </button>
        </div>
      )}

      {/* CHẾ ĐỘ XEM TRƯỚC GIÁO ÁN HOÀN CHỈNH */}
      {viewMode === 'preview' ? (
        <article className="rounded-2xl border border-border bg-white p-4 sm:p-6 md:p-8 shadow-xs space-y-6 text-sm text-textPrimary">
          <header className="border-b border-border pb-4 space-y-2 text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-primary">
              KẾ HOẠCH BÀI DẠY ({getCurriculumFrameworkLabel(content.curriculumFramework)})
            </p>
            <h2 className="text-lg sm:text-xl font-extrabold text-textPrimary">
              {material.title}
            </h2>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-textSecondary">
              <span>Môn: <strong className="text-textPrimary">{content.generalInfo.subject}</strong></span>
              <span>Lớp: <strong className="text-textPrimary">{content.generalInfo.grade}</strong></span>
              {content.generalInfo.textbookSeries && (
                <span>Bộ sách: <strong className="text-textPrimary">{content.generalInfo.textbookSeries}</strong></span>
              )}
              <span>
                Thời lượng: <strong className="text-textPrimary">
                  {content.generalInfo.periodCount} tiết ({content.generalInfo.periodDurationMinutes} phút/tiết)
                </strong>
              </span>
              {content.generalInfo.teachingDate && (
                <span>Ngày dạy: <strong className="text-textPrimary">{content.generalInfo.teachingDate}</strong></span>
              )}
            </div>
          </header>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold uppercase text-primary">I. Mục tiêu bài học</h3>
            {content.objectives.knowledge.length > 0 && (
              <div>
                <h4 className="font-bold text-xs text-textPrimary">1. Kiến thức</h4>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700 mt-1">
                  {content.objectives.knowledge.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}
            {content.objectives.requiredOutcomes.length > 0 && (
              <div>
                <h4 className="font-bold text-xs text-textPrimary">2. Yêu cầu cần đạt</h4>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700 mt-1">
                  {content.objectives.requiredOutcomes.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}
            {(content.objectives.generalCompetencies.length > 0 ||
              content.objectives.specificCompetencies.length > 0) && (
              <div>
                <h4 className="font-bold text-xs text-textPrimary">3. Năng lực</h4>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700 mt-1">
                  {content.objectives.generalCompetencies.map((item, i) => (
                    <li key={`gc-${i}`}><strong>Năng lực chung:</strong> {item}</li>
                  ))}
                  {content.objectives.specificCompetencies.map((item, i) => (
                    <li key={`sc-${i}`}><strong>Năng lực đặc thù:</strong> {item}</li>
                  ))}
                </ul>
              </div>
            )}
            {content.objectives.qualities.length > 0 && (
              <div>
                <h4 className="font-bold text-xs text-textPrimary">4. Phẩm chất</h4>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700 mt-1">
                  {content.objectives.qualities.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold uppercase text-primary">II. Thiết bị dạy học và học liệu</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1">
                <p className="font-bold text-textPrimary">Đối với giáo viên</p>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                  {[...content.equipmentAndMaterials.teacherEquipment, ...content.equipmentAndMaterials.referenceMaterials].map((it, i) => (
                    <li key={i}>{it}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1">
                <p className="font-bold text-textPrimary">Đối với học sinh</p>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                  {[...content.equipmentAndMaterials.studentMaterials, ...content.equipmentAndMaterials.practicalTools].map((it, i) => (
                    <li key={i}>{it}</li>
                  ))}
                </ul>
              </div>
            </div>
            {content.equipmentAndMaterials.note && (
              <p className="text-xs italic text-textSecondary">{content.equipmentAndMaterials.note}</p>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-extrabold uppercase text-primary">
              III. Tiến trình các hoạt động dạy học (Tổng {totalActivityMinutes} phút)
            </h3>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[640px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 text-left text-xs font-bold text-textPrimary border-b border-border">
                    <th className="p-3 w-48 border-r border-border">Hoạt động &amp; Mục tiêu</th>
                    <th className="p-3 border-r border-border">Hoạt động của Giáo viên</th>
                    <th className="p-3 border-r border-border">Hoạt động của Học sinh</th>
                    <th className="p-3 w-48">Sản phẩm &amp; Đánh giá</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border align-top">
                  {content.activities.map((act, idx) => (
                    <tr key={act.id || idx} className="bg-white">
                      <td className="p-3 border-r border-border space-y-1">
                        <p className="font-bold text-textPrimary">{act.title}</p>
                        <p className="text-[11px] font-semibold text-primary">
                          {STAGE_LABELS[act.stageKey]} • {act.durationMinutes} phút
                        </p>
                        {act.objective && (
                          <p className="text-xs text-slate-700"><strong>Mục tiêu:</strong> {act.objective}</p>
                        )}
                        {act.content && (
                          <p className="text-xs text-slate-700"><strong>Nội dung:</strong> {act.content}</p>
                        )}
                      </td>
                      <td className="p-3 border-r border-border whitespace-pre-line text-slate-700">
                        {act.teacherActivities}
                        {act.guidingQuestions.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-100">
                            <p className="font-semibold text-xs text-textPrimary">Câu hỏi gợi mở:</p>
                            <ul className="list-disc pl-4 space-y-0.5 text-xs">
                              {act.guidingQuestions.map((q, qi) => <li key={qi}>{q}</li>)}
                            </ul>
                          </div>
                        )}
                      </td>
                      <td className="p-3 border-r border-border whitespace-pre-line text-slate-700">
                        {act.studentActivities}
                      </td>
                      <td className="p-3 space-y-1.5 text-xs text-slate-700">
                        {act.expectedProduct && (
                          <p><strong>Sản phẩm:</strong> {act.expectedProduct}</p>
                        )}
                        {act.assessmentMethod && (
                          <p><strong>Đánh giá:</strong> {act.assessmentMethod}</p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold uppercase text-primary">IV. Đánh giá và củng cố cuối tiết</h3>
            {content.assessment.checkQuestions.length > 0 && (
              <div className="space-y-2">
                {content.assessment.checkQuestions.map((q, idx) => (
                  <div key={q.id || idx} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs sm:text-sm space-y-1">
                    <p className="font-bold text-textPrimary">Câu {idx + 1}: {q.question}</p>
                    {q.suggestedAnswer && (
                      <p className="text-slate-700"><strong>Gợi ý trả lời:</strong> {q.suggestedAnswer}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
            {content.assessment.criteria.length > 0 && (
              <div>
                <h4 className="font-bold text-xs text-textPrimary">Tiêu chí đánh giá:</h4>
                <ul className="list-disc pl-5 space-y-0.5 text-xs sm:text-sm text-slate-700 mt-1">
                  {content.assessment.criteria.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            )}
            {content.assessment.expectedTeacherFeedback && (
              <p className="text-xs sm:text-sm text-slate-700">
                <strong>Dự kiến nhận xét, củng cố:</strong> {content.assessment.expectedTeacherFeedback}
              </p>
            )}
          </section>

          <section className="space-y-1.5 border-t border-border pt-4">
            <h3 className="text-sm font-extrabold uppercase text-primary">V. Điều chỉnh sau bài dạy</h3>
            <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-line">
              {content.postLessonReflection.trim()
                ? content.postLessonReflection
                : '(Để trống – Giáo viên ghi chú thực tế sau khi giảng dạy trên lớp.)'}
            </p>
          </section>
        </article>
      ) : (
        /* CHẾ ĐỘ SOẠN THẢO CÓ CẤU TRÚC (2 CỘT DESKTOP / 1 CỘT + TABS MOBILE) */
        <>
          {/* Thanh chuyển mục ngang cho Mobile & Tablet (< lg) */}
          <div className="lg:hidden overflow-x-auto no-scrollbar -mx-1 px-1">
            <div className="flex items-center gap-1.5 min-w-max pb-1">
              {SECTION_ITEMS.map((sec) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setActiveSection(sec.id)}
                    className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                      active
                        ? 'bg-primary text-white shadow-xs'
                        : 'bg-surface border border-border text-textSecondary hover:text-textPrimary'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{sec.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Cột trái Desktop: Điều hướng 6 mục + thông tin tóm tắt */}
            <aside className="hidden lg:block lg:col-span-3 sticky top-4 space-y-3">
              <div className="rounded-2xl border border-border bg-surface p-3 shadow-xs space-y-1">
                <p className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-textSecondary">
                  Cấu trúc giáo án (6 phần)
                </p>
                {SECTION_ITEMS.map((sec) => {
                  const Icon = sec.icon;
                  const active = activeSection === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setActiveSection(sec.id)}
                      className={`w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-left transition cursor-pointer ${
                        active
                          ? 'bg-primary text-white font-bold shadow-xs'
                          : 'text-textSecondary hover:text-textPrimary hover:bg-slate-100/80'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{sec.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-2xl border border-border bg-surface p-3.5 shadow-xs space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-textSecondary">Tổng thời lượng dự kiến:</span>
                  <span className="font-bold text-textPrimary">{targetTotalMinutes} phút</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-textSecondary">Tổng các hoạt động:</span>
                  <span
                    className={`font-bold ${
                      Math.abs(totalActivityMinutes - targetTotalMinutes) <= 5
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {totalActivityMinutes} phút
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-textSecondary">Số hoạt động:</span>
                  <span className="font-bold text-textPrimary">{content.activities.length}</span>
                </div>

                {onDelete && (
                  <div className="pt-2 border-t border-border">
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa giáo án này</span>
                      </button>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold text-rose-700 text-center">
                          Xác nhận xóa vĩnh viễn giáo án?
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onDelete(material.id)}
                            className="min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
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

            {/* Cột phải: Nội dung chỉnh sửa từng phần */}
            <div className="lg:col-span-9 min-w-0 space-y-4">
              {/* PHẦN 1: THÔNG TIN CHUNG */}
              {activeSection === 'general' && (
                <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
                  <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
                    1. Thông tin chung bài học
                  </h2>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">Tên bài học / Tiêu đề giáo án</label>
                    <input
                      type="text"
                      value={material.title}
                      disabled={!canEdit}
                      onChange={(e) => updateTitle(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm font-semibold text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">Môn học</label>
                      <input
                        type="text"
                        value={content.generalInfo.subject}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: { ...prev.generalInfo, subject: e.target.value },
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">Bộ sách giáo khoa</label>
                      <input
                        type="text"
                        value={content.generalInfo.textbookSeries}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: { ...prev.generalInfo, textbookSeries: e.target.value },
                          }))
                        }
                        placeholder="Ví dụ: Kết nối tri thức với cuộc sống"
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">Số tiết</label>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={content.generalInfo.periodCount}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: {
                              ...prev.generalInfo,
                              periodCount: Math.max(1, Math.min(6, Number(e.target.value) || 1)),
                            },
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">Thời lượng mỗi tiết (phút)</label>
                      <input
                        type="number"
                        min={25}
                        max={90}
                        value={content.generalInfo.periodDurationMinutes}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: {
                              ...prev.generalInfo,
                              periodDurationMinutes: Math.max(
                                25,
                                Math.min(90, Number(e.target.value) || 45)
                              ),
                            },
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-xs font-bold text-textPrimary">Ngày dạy dự kiến (tùy chọn)</label>
                      <input
                        type="date"
                        value={content.generalInfo.teachingDate}
                        disabled={!canEdit}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: { ...prev.generalInfo, teachingDate: e.target.value },
                          }))
                        }
                        className="w-full sm:w-64 min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                  </div>
                </section>
              )}

              {/* PHẦN 2: MỤC TIÊU BÀI HỌC */}
              {activeSection === 'objectives' && (
                <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-5">
                  <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
                    2. Mục tiêu bài học
                  </h2>

                  <StringListEditor
                    label="Kiến thức trọng tâm"
                    placeholder="Nhập mục tiêu kiến thức..."
                    items={content.objectives.knowledge}
                    disabled={!canEdit}
                    onChange={(knowledge) =>
                      updateContent((prev) => ({
                        ...prev,
                        objectives: { ...prev.objectives, knowledge },
                      }))
                    }
                  />

                  <StringListEditor
                    label="Yêu cầu cần đạt"
                    placeholder="Nhập yêu cầu cần đạt bám sát chương trình..."
                    items={content.objectives.requiredOutcomes}
                    disabled={!canEdit}
                    onChange={(requiredOutcomes) =>
                      updateContent((prev) => ({
                        ...prev,
                        objectives: { ...prev.objectives, requiredOutcomes },
                      }))
                    }
                  />

                  <StringListEditor
                    label="Năng lực chung"
                    placeholder="Ví dụ: Tự chủ và tự học, giao tiếp và hợp tác..."
                    items={content.objectives.generalCompetencies}
                    disabled={!canEdit}
                    onChange={(generalCompetencies) =>
                      updateContent((prev) => ({
                        ...prev,
                        objectives: { ...prev.objectives, generalCompetencies },
                      }))
                    }
                  />

                  <StringListEditor
                    label="Năng lực đặc thù môn học"
                    placeholder="Nhập năng lực đặc thù..."
                    items={content.objectives.specificCompetencies}
                    disabled={!canEdit}
                    onChange={(specificCompetencies) =>
                      updateContent((prev) => ({
                        ...prev,
                        objectives: { ...prev.objectives, specificCompetencies },
                      }))
                    }
                  />

                  <StringListEditor
                    label="Phẩm chất"
                    placeholder="Ví dụ: Chăm chỉ, trung thực, trách nhiệm..."
                    items={content.objectives.qualities}
                    disabled={!canEdit}
                    onChange={(qualities) =>
                      updateContent((prev) => ({
                        ...prev,
                        objectives: { ...prev.objectives, qualities },
                      }))
                    }
                  />
                </section>
              )}

              {/* PHẦN 3: THIẾT BỊ VÀ HỌC LIỆU */}
              {activeSection === 'equipment' && (
                <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-5">
                  <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
                    3. Thiết bị dạy học và học liệu
                  </h2>

                  <StringListEditor
                    label="Thiết bị của giáo viên"
                    placeholder="Ví dụ: Bảng phụ, phiếu học tập, máy chiếu..."
                    items={content.equipmentAndMaterials.teacherEquipment}
                    disabled={!canEdit}
                    onChange={(teacherEquipment) =>
                      updateContent((prev) => ({
                        ...prev,
                        equipmentAndMaterials: { ...prev.equipmentAndMaterials, teacherEquipment },
                      }))
                    }
                  />

                  <StringListEditor
                    label="Tài liệu tham khảo"
                    placeholder="Ví dụ: SGK, SGV, tài liệu bài tập..."
                    items={content.equipmentAndMaterials.referenceMaterials}
                    disabled={!canEdit}
                    onChange={(referenceMaterials) =>
                      updateContent((prev) => ({
                        ...prev,
                        equipmentAndMaterials: { ...prev.equipmentAndMaterials, referenceMaterials },
                      }))
                    }
                  />

                  <StringListEditor
                    label="Học liệu học sinh cần chuẩn bị"
                    placeholder="Ví dụ: SGK, vở ghi, bảng con..."
                    items={content.equipmentAndMaterials.studentMaterials}
                    disabled={!canEdit}
                    onChange={(studentMaterials) =>
                      updateContent((prev) => ({
                        ...prev,
                        equipmentAndMaterials: { ...prev.equipmentAndMaterials, studentMaterials },
                      }))
                    }
                  />

                  <StringListEditor
                    label="Dụng cụ thực hành / thí nghiệm"
                    placeholder="Nhập dụng cụ thực hành (nếu có)..."
                    items={content.equipmentAndMaterials.practicalTools}
                    disabled={!canEdit}
                    onChange={(practicalTools) =>
                      updateContent((prev) => ({
                        ...prev,
                        equipmentAndMaterials: { ...prev.equipmentAndMaterials, practicalTools },
                      }))
                    }
                  />

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">Ghi chú chuẩn bị thực tế</label>
                    <textarea
                      rows={2}
                      value={content.equipmentAndMaterials.note}
                      disabled={!canEdit}
                      onChange={(e) =>
                        updateContent((prev) => ({
                          ...prev,
                          equipmentAndMaterials: {
                            ...prev.equipmentAndMaterials,
                            note: e.target.value,
                          },
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                </section>
              )}

              {/* PHẦN 4: TIẾN TRÌNH CÁC HOẠT ĐỘNG DẠY HỌC */}
              {activeSection === 'activities' && (
                <section className="space-y-4">
                  <div className="rounded-2xl border border-border bg-surface p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm sm:text-base font-bold text-textPrimary">
                        4. Tiến trình các hoạt động dạy học
                      </h2>
                      <p className="text-xs text-textSecondary mt-0.5">
                        Tổng thời lượng các hoạt động: <strong>{totalActivityMinutes} phút</strong> / Dự kiến {targetTotalMinutes} phút
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={addActivity}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-xs transition cursor-pointer shrink-0"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Thêm hoạt động</span>
                      </button>
                    )}
                  </div>

                  {content.activities.map((act, idx) => (
                    <div
                      key={act.id || idx}
                      className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-border pb-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-primary text-xs font-extrabold border border-blue-200 shrink-0">
                            {idx + 1}
                          </span>
                          <span className="text-xs font-bold text-primary truncate">
                            {STAGE_LABELS[act.stageKey]}
                          </span>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveActivity(idx, -1)}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                              title="Chuyển lên"
                              aria-label="Chuyển hoạt động lên"
                            >
                              <ArrowUp className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === content.activities.length - 1}
                              onClick={() => moveActivity(idx, 1)}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                              title="Chuyển xuống"
                              aria-label="Chuyển hoạt động xuống"
                            >
                              <ArrowDown className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={content.activities.length <= 1}
                              onClick={() => removeActivity(idx)}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                              title="Xóa hoạt động"
                              aria-label="Xóa hoạt động"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-6 space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Tên hoạt động</label>
                          <input
                            type="text"
                            value={act.title}
                            disabled={!canEdit}
                            onChange={(e) => updateActivity(idx, { title: e.target.value })}
                            className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm font-semibold text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-4 space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Giai đoạn</label>
                          <select
                            value={act.stageKey}
                            disabled={!canEdit}
                            onChange={(e) =>
                              updateActivity(idx, {
                                stageKey: e.target.value as LessonPlanActivityStage,
                              })
                            }
                            className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          >
                            {Object.entries(STAGE_LABELS).map(([k, lbl]) => (
                              <option key={k} value={k}>
                                {lbl}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Phút</label>
                          <input
                            type="number"
                            min={1}
                            max={180}
                            value={act.durationMinutes}
                            disabled={!canEdit}
                            onChange={(e) =>
                              updateActivity(idx, {
                                durationMinutes: Math.max(1, Number(e.target.value) || 5),
                              })
                            }
                            className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Mục tiêu hoạt động</label>
                          <textarea
                            rows={2}
                            value={act.objective}
                            disabled={!canEdit}
                            onChange={(e) => updateActivity(idx, { objective: e.target.value })}
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Nội dung trọng tâm</label>
                          <textarea
                            rows={2}
                            value={act.content}
                            disabled={!canEdit}
                            onChange={(e) => updateActivity(idx, { content: e.target.value })}
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Hoạt động của Giáo viên</label>
                          <textarea
                            rows={5}
                            value={act.teacherActivities}
                            disabled={!canEdit}
                            onChange={(e) => updateActivity(idx, { teacherActivities: e.target.value })}
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Hoạt động của Học sinh</label>
                          <textarea
                            rows={5}
                            value={act.studentActivities}
                            disabled={!canEdit}
                            onChange={(e) => updateActivity(idx, { studentActivities: e.target.value })}
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>

                      <StringListEditor
                        label="Câu hỏi gợi mở trên lớp"
                        placeholder="Nhập câu hỏi tương tác với học sinh..."
                        items={act.guidingQuestions}
                        disabled={!canEdit}
                        onChange={(guidingQuestions) => updateActivity(idx, { guidingQuestions })}
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Sản phẩm học tập dự kiến</label>
                          <textarea
                            rows={2}
                            value={act.expectedProduct}
                            disabled={!canEdit}
                            onChange={(e) => updateActivity(idx, { expectedProduct: e.target.value })}
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-bold text-textPrimary">Phương án kiểm tra, đánh giá</label>
                          <textarea
                            rows={2}
                            value={act.assessmentMethod}
                            disabled={!canEdit}
                            onChange={(e) => updateActivity(idx, { assessmentMethod: e.target.value })}
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </section>
              )}

              {/* PHẦN 5: ĐÁNH GIÁ & CỦNG CỐ CUỐI TIẾT */}
              {activeSection === 'assessment' && (
                <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-5">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                    <h2 className="text-sm sm:text-base font-bold text-textPrimary">
                      5. Đánh giá và củng cố cuối tiết
                    </h2>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          updateContent((prev) => ({
                            ...prev,
                            assessment: {
                              ...prev.assessment,
                              checkQuestions: [
                                ...prev.assessment.checkQuestions,
                                {
                                  id: `chk-${Date.now()}`,
                                  question: '',
                                  suggestedAnswer: '',
                                },
                              ],
                            },
                          }))
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-primary/30 bg-blue-50/70 hover:bg-blue-100/70 text-primary text-xs font-bold transition cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Thêm câu hỏi</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-3">
                    {content.assessment.checkQuestions.length === 0 ? (
                      <p className="text-xs text-textSecondary italic rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3">
                        Chưa có câu hỏi kiểm tra nhanh cuối tiết.
                      </p>
                    ) : (
                      content.assessment.checkQuestions.map((q, idx) => (
                        <div
                          key={q.id || idx}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-primary">Câu hỏi {idx + 1}</span>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateContent((prev) => ({
                                    ...prev,
                                    assessment: {
                                      ...prev.assessment,
                                      checkQuestions: prev.assessment.checkQuestions.filter(
                                        (_, i) => i !== idx
                                      ),
                                    },
                                  }))
                                }
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-textSecondary hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Xóa câu hỏi"
                                aria-label="Xóa câu hỏi"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          <textarea
                            rows={2}
                            value={q.question}
                            disabled={!canEdit}
                            placeholder="Nhập câu hỏi kiểm tra/củng cố..."
                            onChange={(e) =>
                              updateContent((prev) => {
                                const list = [...prev.assessment.checkQuestions];
                                list[idx] = { ...list[idx], question: e.target.value };
                                return {
                                  ...prev,
                                  assessment: { ...prev.assessment, checkQuestions: list },
                                };
                              })
                            }
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                          <textarea
                            rows={2}
                            value={q.suggestedAnswer}
                            disabled={!canEdit}
                            placeholder="Nhập đáp án hoặc gợi ý trả lời..."
                            onChange={(e) =>
                              updateContent((prev) => {
                                const list = [...prev.assessment.checkQuestions];
                                list[idx] = { ...list[idx], suggestedAnswer: e.target.value };
                                return {
                                  ...prev,
                                  assessment: { ...prev.assessment, checkQuestions: list },
                                };
                              })
                            }
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                          />
                        </div>
                      ))
                    )}
                  </div>

                  <StringListEditor
                    label="Tiêu chí đánh giá học sinh"
                    placeholder="Nhập tiêu chí đánh giá..."
                    items={content.assessment.criteria}
                    disabled={!canEdit}
                    onChange={(criteria) =>
                      updateContent((prev) => ({
                        ...prev,
                        assessment: { ...prev.assessment, criteria },
                      }))
                    }
                  />

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">
                      Dự kiến nhận xét, củng cố của giáo viên
                    </label>
                    <textarea
                      rows={3}
                      value={content.assessment.expectedTeacherFeedback}
                      disabled={!canEdit}
                      onChange={(e) =>
                        updateContent((prev) => ({
                          ...prev,
                          assessment: {
                            ...prev.assessment,
                            expectedTeacherFeedback: e.target.value,
                          },
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                    />
                  </div>
                </section>
              )}

              {/* PHẦN 6: ĐIỀU CHỈNH SAU BÀI DẠY */}
              {activeSection === 'reflection' && (
                <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-3.5">
                  <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
                    6. Điều chỉnh sau bài dạy (Ghi chép thực tế của giáo viên)
                  </h2>
                  <p className="text-xs text-textSecondary leading-relaxed">
                    Mục này luôn được để trống khi AI mới tạo dự thảo. Sau khi giảng dạy thực tế trên lớp, Thầy/Cô tự ghi nhận các điều chỉnh về thời gian, mức độ tiếp thu của học sinh hoặc hoạt động cần cải thiện.
                  </p>
                  <textarea
                    rows={7}
                    value={content.postLessonReflection}
                    disabled={!canEdit}
                    placeholder="Ghi chú điều chỉnh thực tế sau khi dạy tiết này (nếu có)..."
                    onChange={(e) =>
                      updateContent((prev) => ({
                        ...prev,
                        postLessonReflection: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border border-border bg-white px-3.5 py-3 text-sm text-textPrimary focus:border-primary focus:outline-none disabled:bg-slate-50"
                  />
                </section>
              )}

              {/* Nút xóa trên mobile */}
              {onDelete && (
                <div className="lg:hidden rounded-2xl border border-border bg-surface p-3.5 shadow-xs">
                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold transition cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Xóa giáo án này</span>
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-rose-700 text-center">
                        Xác nhận xóa vĩnh viễn giáo án khỏi kho cá nhân?
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => onDelete(material.id)}
                          className="min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Xác nhận xóa
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="min-h-[44px] rounded-xl border border-border bg-white text-textPrimary text-xs font-semibold cursor-pointer"
                        >
                          Hủy bỏ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
