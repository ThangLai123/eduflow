import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileEdit,
  Info,
  Link2,
  Loader2,
  Plus,
  Presentation,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useLectureAutosave } from '../../hooks/useLectureAutosave';
import type { LessonPlanMaterialStatus } from '../../types/lessonPlan';
import {
  LECTURE_DETAIL_LEVEL_OPTIONS,
  LECTURE_TEACHING_STYLE_OPTIONS,
  createEmptyLectureExample,
  createEmptyLectureSection,
  duplicateLectureSectionItem,
  formatFullLecturePlainText,
  formatLectureSectionPlainText,
  getLectureDetailLevelLabel,
  getLectureTeachingStyleLabel,
  type LectureDetailLevel,
  type LectureExampleItem,
  type LectureKnowledgeSection,
  type LectureTeachingStyle,
  type TeacherLectureMaterial,
} from '../../types/lectureContent';
import { getEducationLevelShortLabel } from '../../utils/educationLevelHelper';
import { exportLessonMaterialToDocx } from '../../utils/lessonPlanDocxExporter';
import { DocumentExportToolbar } from '../ui/DocumentExportToolbar';
import {
  exportLessonMaterialToPdf,
  openLessonMaterialPrintPreview,
} from '../../utils/lessonPlanPdfExporter';

interface LectureEditorProps {
  material: TeacherLectureMaterial;
  userId?: string | null;
  canExport?: boolean;
  initialViewMode?: 'edit' | 'preview';
  onBackToList: () => void;
  onOpenPresenterMode: (current: TeacherLectureMaterial) => void;
  onOpenSourceLessonPlan?: (sourceMaterialId: string) => void;
  onPrepareQuickQuestions?: (current: TeacherLectureMaterial) => void;
  onSaved?: (updated: TeacherLectureMaterial) => void;
  onDelete?: (id: string) => void;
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

interface BulletListFieldProps {
  label: string;
  placeholder: string;
  items: string[];
  onChange: (next: string[]) => void;
}

const BulletListField: React.FC<BulletListFieldProps> = ({
  label,
  placeholder,
  items,
  onChange,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <label className="text-xs font-bold text-textPrimary">{label}</label>
      <button
        type="button"
        onClick={() => onChange([...items, ''])}
        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-primary/30 bg-blue-50/70 hover:bg-blue-100 text-primary text-xs font-bold cursor-pointer"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>Thêm ý</span>
      </button>
    </div>

    {items.length === 0 ? (
      <p className="text-xs text-textSecondary italic rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2">
        Chưa có mục nào. Nhấn &ldquo;Thêm ý&rdquo; để bổ sung.
      </p>
    ) : (
      <div className="space-y-2">
        {items.map((val, idx) => (
          <div key={idx} className="flex items-start gap-2">
            <input
              type="text"
              value={val}
              placeholder={placeholder}
              onChange={(e) => {
                const next = [...items];
                next[idx] = e.target.value;
                onChange(next);
              }}
              className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onChange(items.filter((_, i) => i !== idx))}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-border text-textSecondary hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
              title="Xóa ý này"
              aria-label="Xóa ý này"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    )}
  </div>
);

export const LectureEditor: React.FC<LectureEditorProps> = ({
  material: initialMaterial,
  userId,
  canExport = false,
  initialViewMode = 'edit',
  onBackToList,
  onOpenPresenterMode,
  onOpenSourceLessonPlan,
  onPrepareQuickQuestions,
  onSaved,
  onDelete,
}) => {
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
  } = useLectureAutosave(initialMaterial, { userId, onSaved });

  // activeNodeId: 'opening' | 'closing' | section.sectionId (ID ổn định!)
  const [activeNodeId, setActiveNodeId] = useState<string>('opening');
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>(initialViewMode);
  const [showSourceModal, setShowSourceModal] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [exportingWord, setExportingWord] = useState<boolean>(false);

  if (!material) return null;

  const { content } = material;
  const g = content.generalInfo;
  const srcRef = g.sourceReference;

  const activeSectionIndex = useMemo(
    () => content.sections.findIndex((s) => s.sectionId === activeNodeId),
    [content.sections, activeNodeId]
  );
  const activeSection: LectureKnowledgeSection | null =
    activeSectionIndex >= 0 ? content.sections[activeSectionIndex] : null;

  const totalAllocatedMinutes = useMemo(
    () =>
      Math.max(0, Number(content.opening.durationMinutes) || 0) +
      content.sections.reduce((s, sec) => s + Math.max(0, Number(sec.durationMinutes) || 0), 0) +
      Math.max(0, Number(content.closing.durationMinutes) || 0),
    [content.opening.durationMinutes, content.sections, content.closing.durationMinutes]
  );

  const showNotice = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => setActionFeedback(null), 3200);
  };

  const handleCopyFullLecture = async () => {
    const plain = formatFullLecturePlainText(material);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(plain);
        showNotice('Đã sao chép toàn bộ nội dung bài thuyết giảng vào bộ nhớ tạm.');
      }
    } catch {
      showNotice('Trình duyệt không cho phép sao chép tự động.');
    }
  };

  const handleCopySection = async (sec: LectureKnowledgeSection, idx: number) => {
    const plain = formatLectureSectionPlainText(sec, idx);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(plain);
        showNotice(`Đã sao chép nội dung "${sec.title}".`);
      }
    } catch {
      showNotice('Trình duyệt không cho phép sao chép tự động.');
    }
  };

  const handleExportDocx = async () => {
    if (!canExport) {
      showNotice('Xuất tệp Word (.docx) yêu cầu gói BASIC hoặc PLUS còn hiệu lực.');
      return;
    }
    setExportingWord(true);
    try {
      const res = await exportLessonMaterialToDocx(material);
      showNotice(`Đã tải tệp Word: ${res.fileName}`);
    } catch (err: any) {
      showNotice(err?.message || 'Không thể xuất tệp Word.');
    } finally {
      setExportingWord(false);
    }
  };

  const handleExportPdf = async () => {
    if (!canExport) {
      showNotice('Xuất tệp PDF yêu cầu gói BASIC hoặc PLUS còn hiệu lực.');
      return;
    }
    try {
      const res = await exportLessonMaterialToPdf(material);
      showNotice(`Đã tải tệp PDF (${res.pageCount} trang): ${res.fileName}`);
    } catch (err: any) {
      showNotice(err?.message || 'Không thể xuất tệp PDF.');
    }
  };

  const handleAddSection = () => {
    const created = createEmptyLectureSection(content.sections.length);
    updateContent((prev) => ({
      ...prev,
      sections: [...prev.sections, created],
    }));
    setActiveNodeId(created.sectionId);
  };

  const handleDuplicateSection = (sectionId: string) => {
    const idx = content.sections.findIndex((s) => s.sectionId === sectionId);
    if (idx < 0) return;
    const copy = duplicateLectureSectionItem(content.sections[idx]);
    updateContent((prev) => {
      const next = [...prev.sections];
      next.splice(idx + 1, 0, copy);
      return { ...prev, sections: next };
    });
    setActiveNodeId(copy.sectionId);
  };

  const handleDeleteSection = (sectionId: string) => {
    if (content.sections.length <= 1) return;
    const remaining = content.sections.filter((s) => s.sectionId !== sectionId);
    updateContent((prev) => ({
      ...prev,
      sections: prev.sections.filter((s) => s.sectionId !== sectionId),
    }));
    if (activeNodeId === sectionId) {
      setActiveNodeId(remaining[0]?.sectionId || 'opening');
    }
  };

  const handleMoveSection = (sectionId: string, dir: -1 | 1) => {
    const idx = content.sections.findIndex((s) => s.sectionId === sectionId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= content.sections.length) return;
    updateContent((prev) => {
      const next = [...prev.sections];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return { ...prev, sections: next };
    });
  };

  const patchSection = (
    sectionId: string,
    updater: (sec: LectureKnowledgeSection) => LectureKnowledgeSection
  ) => {
    updateContent((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.sectionId === sectionId ? updater(s) : s)),
    }));
  };

  const patchExample = (
    sectionId: string,
    exampleId: string,
    patch: Partial<LectureExampleItem>
  ) => {
    patchSection(sectionId, (sec) => ({
      ...sec,
      illustrativeExamples: sec.illustrativeExamples.map((ex) =>
        ex.exampleId === exampleId ? { ...ex, ...patch } : ex
      ),
    }));
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* Banner khôi phục bản lưu tạm cục bộ */}
      {localRecovery && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Phát hiện nội dung chỉnh sửa chưa kịp đồng bộ lên đám mây</p>
              <p className="text-amber-800 mt-0.5">
                Thầy/Cô có muốn khôi phục bản chỉnh sửa gần nhất trên thiết bị này không?
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={applyLocalRecovery}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-700 text-white font-bold cursor-pointer"
            >
              Khôi phục ngay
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

      {/* Banner xung đột đồng thời giữa 2 tab / thiết bị */}
      {saveState === 'conflict' && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Xung đột phiên bản chỉnh sửa</p>
              <p className="text-rose-800 mt-0.5">
                {errorMessage ||
                  'Bài thuyết giảng vừa được cập nhật ở một tab khác. Chọn phiên bản Thầy/Cô muốn giữ:'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void resolveConflictKeepMine()}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-700 text-white font-bold cursor-pointer"
            >
              Giữ bản đang sửa
            </button>
            {conflictRemote && (
              <button
                type="button"
                onClick={resolveConflictUseRemote}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-rose-300 bg-white text-rose-900 font-semibold cursor-pointer"
              >
                Tải bản mới nhất
              </button>
            )}
          </div>
        </div>
      )}

      {/* Thanh tiêu đề, trạng thái autosave & xuất học liệu (Compact UI) */}
      <div className="rounded-[10px] border border-border bg-surface p-3 sm:p-3.5 shadow-2xs space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={onBackToList}
              className="ef-btn-icon shrink-0"
              title="Quay lại Bài thuyết giảng của tôi"
              aria-label="Quay lại Bài thuyết giảng của tôi"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <input
              type="text"
              value={material.title}
              onChange={(e) => updateTitle(e.target.value)}
              maxLength={300}
              aria-label="Tiêu đề bài thuyết giảng"
              className="flex-1 min-w-0 ef-input sm:h-8 font-bold text-textPrimary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Trạng thái bài thuyết giảng"
              value={material.status}
              onChange={(e) => updateStatus(e.target.value as LessonPlanMaterialStatus)}
              className="min-h-[44px] sm:min-h-0 sm:h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-textPrimary focus:border-primary focus:outline-none"
            >
              {STATUS_OPTIONS.map((st) => (
                <option key={st.value} value={st.value}>
                  {st.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void saveNow()}
              disabled={saveState === 'saving'}
              className="ef-btn-secondary"
            >
              {saveState === 'saving' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              ) : (
                <Save className="h-3.5 w-3.5 text-primary" />
              )}
              <span>
                {saveState === 'saving'
                  ? 'Đang lưu...'
                  : saveState === 'dirty'
                  ? 'Lưu ngay'
                  : saveState === 'saved'
                  ? `Đã lưu ${formatTimeShort(lastSavedAt)}`
                  : 'Lưu'}
              </span>
            </button>

            {onPrepareQuickQuestions && (
              <button
                type="button"
                onClick={() => onPrepareQuickQuestions(material)}
                className="ef-btn-secondary"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span>Tạo hỏi đáp nhanh</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenPresenterMode(material)}
              className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-2xs cursor-pointer"
            >
              <Presentation className="h-3.5 w-3.5" />
              <span>Chế độ thuyết giảng</span>
            </button>
          </div>
        </div>

        {/* Hàng công cụ phụ: Nguồn giáo án, Xem trước, Xuất tài liệu dùng chung, Xóa */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-medium">
              <Clock className="h-3 w-3" />
              <span>
                {totalAllocatedMinutes}/{g.durationMinutes} phút • {content.sections.length} phần
              </span>
            </span>

            {srcRef.sourceMode === 'saved_lesson_plan' && srcRef.sourceTitle && (
              <button
                type="button"
                onClick={() => setShowSourceModal((v) => !v)}
                className="min-h-[44px] sm:min-h-0 sm:h-7 inline-flex items-center gap-1 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
              >
                <Link2 className="h-3 w-3 shrink-0 text-primary" />
                <span className="max-w-[200px] truncate">Nguồn: {srcRef.sourceTitle}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'edit' ? 'preview' : 'edit'))}
              className="ef-btn-secondary"
            >
              {viewMode === 'edit' ? (
                <>
                  <Eye className="h-3.5 w-3.5 text-slate-500" />
                  <span>Xem trước</span>
                </>
              ) : (
                <>
                  <FileEdit className="h-3.5 w-3.5 text-primary" />
                  <span>Chỉnh sửa</span>
                </>
              )}
            </button>

            <DocumentExportToolbar
              locked={!canExport}
              loadingGroup={exportingWord ? 'word' : null}
              copyActions={[
                {
                  id: 'lec-copy',
                  label: 'Sao chép',
                  description: 'Sao chép toàn bộ nội dung bài thuyết giảng',
                  onClick: handleCopyFullLecture,
                },
              ]}
              wordActions={[
                {
                  id: 'lec-word',
                  label: 'Word',
                  description: 'Xuất tệp Word (.docx)',
                  onClick: handleExportDocx,
                },
              ]}
              pdfActions={[
                {
                  id: 'lec-pdf',
                  label: 'PDF',
                  description: 'Xuất tệp PDF (.pdf)',
                  onClick: handleExportPdf,
                },
              ]}
              printActions={[
                {
                  id: 'lec-print',
                  label: 'In',
                  description: 'Xem trước bản in / Lưu PDF',
                  onClick: () => openLessonMaterialPrintPreview(material),
                },
              ]}
            />

            {onDelete && (
              confirmDelete ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDelete(material.id)}
                    className="min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Xác nhận xóa
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="ef-btn-secondary"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="ef-btn-danger-icon"
                  title="Xóa bài thuyết giảng"
                  aria-label="Xóa bài thuyết giảng"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )
            )}
          </div>
        </div>

        {/* Lỗi lưu mạng nếu có */}
        {saveState === 'error' && errorMessage && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 flex items-center justify-between gap-2">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => void saveNow()}
              className="inline-flex items-center gap-1 font-bold underline shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Thử lại</span>
            </button>
          </div>
        )}

        {actionFeedback && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{actionFeedback}</span>
          </div>
        )}

        {/* Khung xem nhanh thông tin nguồn giáo án đã bảo toàn */}
        {showSourceModal && srcRef.sourceMode === 'saved_lesson_plan' && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-indigo-950">
                Thông tin giáo án nguồn tại thời điểm tạo (bảo toàn độc lập)
              </p>
              <div className="flex items-center gap-2">
                {srcRef.sourceMaterialId && onOpenSourceLessonPlan && (
                  <button
                    type="button"
                    onClick={() => onOpenSourceLessonPlan(srcRef.sourceMaterialId!)}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Mở giáo án gốc</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSourceModal(false)}
                  className="text-indigo-800 underline font-semibold cursor-pointer"
                >
                  Thu gọn
                </button>
              </div>
            </div>
            <p className="text-slate-700">
              <strong>Tài liệu gốc:</strong> {srcRef.sourceTitle || 'Giáo án cá nhân'} (
              {srcRef.sourceType === 'lesson_plan_weekly'
                ? `Kế hoạch tuần • Tiết ${srcRef.sourcePeriodNumber ?? ''}`
                : 'Giáo án theo tiết'}
              )
            </p>
            {srcRef.snapshot?.objectivesSummary && (
              <p className="text-slate-700">
                <strong>Mục tiêu nguồn:</strong> {srcRef.snapshot.objectivesSummary}
              </p>
            )}
            {srcRef.snapshot?.contentAndActivitiesSummary && (
              <p className="text-slate-700 line-clamp-3">
                <strong>Tóm tắt tiến trình nguồn:</strong>{' '}
                {srcRef.snapshot.contentAndActivitiesSummary}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Nhắc nhở rà soát sư phạm & thông tin nguồn còn thiếu nếu có */}
      <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 px-4 py-2.5 text-xs text-slate-700 flex items-start gap-2">
        <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p>{content.pedagogicalNotice}</p>
          {content.missingSourceInfo.length > 0 && (
            <p className="text-amber-800 font-medium">
              Cần giáo viên đối chiếu thêm: {content.missingSourceInfo.join('; ')}
            </p>
          )}
        </div>
      </div>

      {/* CHẾ ĐỘ XEM TRƯỚC TOÀN BỘ BÀI GIẢNG */}
      {viewMode === 'preview' ? (
        <div className="rounded-2xl border border-border bg-white p-5 sm:p-8 shadow-xs space-y-6 text-sm text-textPrimary">
          <div className="text-center border-b border-border pb-4 space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-primary">
              TÀI LIỆU HỖ TRỢ THUYẾT GIẢNG TRÊN LỚP
            </p>
            <h2 className="text-lg sm:text-2xl font-extrabold text-textPrimary">
              {material.title}
            </h2>
            <p className="text-xs text-textSecondary">
              {getEducationLevelShortLabel(g.educationLevel)} • Lớp {g.grade} • {g.subject} •{' '}
              {g.durationMinutes} phút • {getLectureTeachingStyleLabel(g.teachingStyle)} (
              {getLectureDetailLevelLabel(g.detailLevel)})
            </p>
          </div>

          {g.learningObjectives.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-extrabold text-primary uppercase">
                I. Mục tiêu bài thuyết giảng
              </h3>
              <ul className="list-disc pl-5 space-y-1">
                {g.learningObjectives.map((obj, idx) => (
                  <li key={idx}>{obj}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold text-primary uppercase">
              II. Mở đầu bài giảng ({content.opening.durationMinutes} phút)
            </h3>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2">
              {content.opening.greetingAndIntro && (
                <p>
                  <strong>Lời giới thiệu:</strong> {content.opening.greetingAndIntro}
                </p>
              )}
              {content.opening.hookSituation && (
                <p>
                  <strong>Tình huống gợi mở:</strong> {content.opening.hookSituation}
                </p>
              )}
              {content.opening.priorKnowledgeReview.length > 0 && (
                <div>
                  <strong>Kiến thức nhắc lại:</strong>
                  <ul className="list-disc pl-5 mt-1">
                    {content.opening.priorKnowledgeReview.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {content.opening.leadInScript && (
                <p className="italic text-primary">
                  <strong>Lời dẫn vào bài mới:</strong> &ldquo;{content.opening.leadInScript}&rdquo;
                </p>
              )}
            </div>
          </section>

          <section className="space-y-4">
            <h3 className="text-sm font-extrabold text-primary uppercase">
              III. Nội dung thuyết giảng từng phần ({content.sections.length} phần)
            </h3>
            {content.sections.map((sec, idx) => (
              <div
                key={sec.sectionId}
                className="rounded-2xl border border-border p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h4 className="font-extrabold text-textPrimary">
                    Phần {idx + 1}: {sec.title}
                  </h4>
                  <span className="text-xs font-bold text-primary bg-blue-50 px-2.5 py-0.5 rounded-full">
                    {sec.durationMinutes} phút
                  </span>
                </div>

                {sec.coreKnowledge.length > 0 && (
                  <div>
                    <strong className="text-xs uppercase text-textSecondary block mb-1">
                      Kiến thức trọng tâm:
                    </strong>
                    <ul className="list-disc pl-5 space-y-1">
                      {sec.coreKnowledge.map((k, i) => (
                        <li key={i}>{k}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {sec.explanationContent && (
                  <p className="whitespace-pre-line">
                    <strong>Giải thích:</strong> {sec.explanationContent}
                  </p>
                )}

                {sec.suggestedTeacherScript && (
                  <div className="rounded-xl bg-blue-50/60 border border-blue-200 p-3.5">
                    <strong className="text-xs uppercase text-primary block mb-1">
                      Lời thuyết giảng gợi ý:
                    </strong>
                    <p className="whitespace-pre-line">{sec.suggestedTeacherScript}</p>
                  </div>
                )}

                {sec.illustrativeExamples.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 text-left">
                          <th className="border border-slate-300 p-2">Ví dụ minh họa</th>
                          <th className="border border-slate-300 p-2">Lời giải / Phân tích</th>
                          <th className="border border-slate-300 p-2">Cách triển khai</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sec.illustrativeExamples.map((ex) => (
                          <tr key={ex.exampleId}>
                            <td className="border border-slate-300 p-2 align-top">
                              <strong>{ex.title}</strong>
                              <p className="mt-1 whitespace-pre-line">{ex.problemOrSituation}</p>
                            </td>
                            <td className="border border-slate-300 p-2 align-top whitespace-pre-line">
                              {ex.solutionOrExplanation || '—'}
                            </td>
                            <td className="border border-slate-300 p-2 align-top whitespace-pre-line">
                              {ex.deliverySteps || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {sec.transitionToNext && (
                  <p className="text-xs italic text-indigo-900">
                    <strong>Chuyển tiếp:</strong> &ldquo;{sec.transitionToNext}&rdquo;
                  </p>
                )}
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-extrabold text-primary uppercase">
              IV. Tổng kết &amp; Kết thúc ({content.closing.durationMinutes} phút)
            </h3>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2">
              {content.closing.knowledgeSummary.length > 0 && (
                <div>
                  <strong>Tóm tắt kiến thức:</strong>
                  <ul className="list-disc pl-5 mt-1">
                    {content.closing.knowledgeSummary.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {content.closing.keyTakeaways.length > 0 && (
                <div>
                  <strong>Kiến thức cần ghi nhớ:</strong>
                  <ul className="list-disc pl-5 mt-1">
                    {content.closing.keyTakeaways.map((k, i) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                </div>
              )}
              {content.closing.closingScript && (
                <p>
                  <strong>Lời kết:</strong> {content.closing.closingScript}
                </p>
              )}
              {content.closing.nextStepSuggestion && (
                <p>
                  <strong>Bước tiếp theo:</strong> {content.closing.nextStepSuggestion}
                </p>
              )}
            </div>
          </section>
        </div>
      ) : (
        /* CHẾ ĐỘ CHỈNH SỬA CHI TIẾT (DESKTOP 2 CỘT / MOBILE 1 CỘT CÓ MENU CHUYỂN PHẦN) */
        <>
          {/* Mobile Section Switcher (< lg) */}
          <div className="lg:hidden overflow-x-auto no-scrollbar flex items-center gap-2 pb-1">
            <button
              type="button"
              onClick={() => setActiveNodeId('opening')}
              className={`min-h-[44px] shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                activeNodeId === 'opening'
                  ? 'bg-primary text-white shadow-xs'
                  : 'border border-border bg-surface text-textSecondary'
              }`}
            >
              Mở đầu ({content.opening.durationMinutes}p)
            </button>

            {content.sections.map((sec, idx) => (
              <button
                key={sec.sectionId}
                type="button"
                onClick={() => setActiveNodeId(sec.sectionId)}
                className={`min-h-[44px] shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  activeNodeId === sec.sectionId
                    ? 'bg-primary text-white shadow-xs'
                    : 'border border-border bg-surface text-textSecondary'
                }`}
              >
                Phần {idx + 1} ({sec.durationMinutes}p)
              </button>
            ))}

            <button
              type="button"
              onClick={() => setActiveNodeId('closing')}
              className={`min-h-[44px] shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                activeNodeId === 'closing'
                  ? 'bg-primary text-white shadow-xs'
                  : 'border border-border bg-surface text-textSecondary'
              }`}
            >
              Tổng kết ({content.closing.durationMinutes}p)
            </button>

            <button
              type="button"
              onClick={handleAddSection}
              className="min-h-[44px] shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-primary/30 bg-blue-50 text-primary text-xs font-bold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm phần</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Cột trái trên Desktop: Danh sách cấu trúc các phần bài giảng */}
            <aside className="hidden lg:block lg:col-span-4 rounded-2xl border border-border bg-surface p-4 shadow-xs space-y-2.5 sticky top-20">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <span className="text-xs font-extrabold uppercase tracking-wider text-textSecondary">
                  Cấu trúc bài thuyết giảng
                </span>
                <button
                  type="button"
                  onClick={handleAddSection}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm phần</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setActiveNodeId('opening')}
                className={`w-full min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                  activeNodeId === 'opening'
                    ? 'border-primary bg-blue-50 text-primary'
                    : 'border-border bg-white text-textPrimary hover:bg-slate-50'
                }`}
              >
                <span>I. Thông tin chung &amp; Mở đầu</span>
                <span className="text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-textSecondary">
                  {content.opening.durationMinutes}p
                </span>
              </button>

              <div className="space-y-2">
                {content.sections.map((sec, idx) => {
                  const isActive = activeNodeId === sec.sectionId;
                  return (
                    <div
                      key={sec.sectionId}
                      className={`rounded-xl border p-2.5 transition ${
                        isActive
                          ? 'border-primary bg-blue-50/70'
                          : 'border-border bg-white hover:border-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveNodeId(sec.sectionId)}
                        className="w-full text-left flex items-start justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="text-[10px] font-extrabold uppercase text-primary block">
                            Phần kiến thức {idx + 1}
                          </span>
                          <p className="text-xs font-bold text-textPrimary line-clamp-2 mt-0.5">
                            {sec.title}
                          </p>
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {sec.durationMinutes}p
                        </span>
                      </button>

                      <div className="flex items-center justify-end gap-1 mt-2 pt-2 border-t border-slate-200/70">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveSection(sec.sectionId, -1)}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                          title="Chuyển lên"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === content.sections.length - 1}
                          onClick={() => handleMoveSection(sec.sectionId, 1)}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                          title="Chuyển xuống"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateSection(sec.sectionId)}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg border border-border bg-white text-textSecondary hover:text-primary cursor-pointer"
                          title="Sao chép phần này"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={content.sections.length <= 1}
                          onClick={() => handleDeleteSection(sec.sectionId)}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg border border-border bg-white text-textSecondary hover:text-rose-600 disabled:opacity-40 cursor-pointer"
                          title="Xóa phần này"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setActiveNodeId('closing')}
                className={`w-full min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                  activeNodeId === 'closing'
                    ? 'border-primary bg-blue-50 text-primary'
                    : 'border-border bg-white text-textPrimary hover:bg-slate-50'
                }`}
              >
                <span>IV. Tổng kết &amp; Kết thúc bài giảng</span>
                <span className="text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-textSecondary">
                  {content.closing.durationMinutes}p
                </span>
              </button>
            </aside>

            {/* Cột phải: Vùng biên tập chi tiết */}
            <div className="lg:col-span-8 space-y-4 min-w-0">
              {/* 1. BIÊN TẬP THÔNG TIN CHUNG & MỞ ĐẦU */}
              {activeNodeId === 'opening' && (
                <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-5">
                  <h3 className="text-sm sm:text-base font-extrabold text-textPrimary border-b border-border pb-2.5 flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-primary" />
                    <span>Thông tin chung &amp; Mở đầu bài giảng</span>
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">
                        Tổng thời lượng dự kiến (phút)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={180}
                        value={g.durationMinutes}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: {
                              ...prev.generalInfo,
                              durationMinutes: Math.max(10, Math.min(180, Number(e.target.value) || 45)),
                            },
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Phong cách thuyết giảng</label>
                      <select
                        value={g.teachingStyle}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: {
                              ...prev.generalInfo,
                              teachingStyle: e.target.value as LectureTeachingStyle,
                            },
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      >
                        {LECTURE_TEACHING_STYLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">Mức độ chi tiết</label>
                      <select
                        value={g.detailLevel}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            generalInfo: {
                              ...prev.generalInfo,
                              detailLevel: e.target.value as LectureDetailLevel,
                            },
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      >
                        {LECTURE_DETAIL_LEVEL_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <BulletListField
                    label="Mục tiêu cần đạt của bài thuyết giảng"
                    placeholder="Nhập mục tiêu kiến thức / năng lực cần truyền đạt..."
                    items={g.learningObjectives}
                    onChange={(next) =>
                      updateContent((prev) => ({
                        ...prev,
                        generalInfo: { ...prev.generalInfo, learningObjectives: next },
                      }))
                    }
                  />

                  <div className="border-t border-border pt-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <h4 className="text-xs sm:text-sm font-extrabold text-primary uppercase">
                        Phần Mở đầu bài giảng
                      </h4>
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-textSecondary">
                          Thời lượng mở đầu (phút):
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={content.opening.durationMinutes}
                          onChange={(e) =>
                            updateContent((prev) => ({
                              ...prev,
                              opening: {
                                ...prev.opening,
                                durationMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 5)),
                              },
                            }))
                          }
                          className="w-20 min-h-[40px] rounded-xl border border-border bg-white px-2.5 py-1 text-xs font-bold text-textPrimary"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">Lời giới thiệu mở bài</label>
                      <textarea
                        rows={3}
                        value={content.opening.greetingAndIntro}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            opening: { ...prev.opening, greetingAndIntro: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">Tình huống gợi mở</label>
                      <textarea
                        rows={3}
                        value={content.opening.hookSituation}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            opening: { ...prev.opening, hookSituation: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>

                    <BulletListField
                      label="Kiến thức cũ cần nhắc lại"
                      placeholder="Nhập kiến thức nền cần gợi nhắc nhanh..."
                      items={content.opening.priorKnowledgeReview}
                      onChange={(next) =>
                        updateContent((prev) => ({
                          ...prev,
                          opening: { ...prev.opening, priorKnowledgeReview: next },
                        }))
                      }
                    />

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">
                        Mục tiêu giáo viên cần truyền đạt
                      </label>
                      <textarea
                        rows={2}
                        value={content.opening.teacherGoalStatement}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            opening: { ...prev.opening, teacherGoalStatement: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">
                        Cách dẫn vào bài mới (lời dẫn chuyển tiếp)
                      </label>
                      <textarea
                        rows={2}
                        value={content.opening.leadInScript}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            opening: { ...prev.opening, leadInScript: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 2. BIÊN TẬP TỪNG PHẦN KIẾN THỨC ĐỘC LẬP */}
              {activeSection && (
                <div className="space-y-4">
                  {/* Khối tiêu đề, thời lượng & thao tác phần (dùng được cả trên mobile!) */}
                  <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-primary">
                        Phần kiến thức {activeSectionIndex + 1} / {content.sections.length}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopySection(activeSection, activeSectionIndex)}
                          className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-white hover:bg-slate-50 text-xs font-semibold text-textPrimary cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5 text-primary" />
                          <span>Sao chép đoạn này</span>
                        </button>

                        <button
                          type="button"
                          disabled={activeSectionIndex === 0}
                          onClick={() => handleMoveSection(activeSection.sectionId, -1)}
                          className="lg:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-border bg-white disabled:opacity-40 cursor-pointer"
                          title="Chuyển phần lên"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={activeSectionIndex === content.sections.length - 1}
                          onClick={() => handleMoveSection(activeSection.sectionId, 1)}
                          className="lg:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-border bg-white disabled:opacity-40 cursor-pointer"
                          title="Chuyển phần xuống"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateSection(activeSection.sectionId)}
                          className="lg:hidden min-h-[38px] px-2.5 rounded-lg border border-border bg-white text-xs font-semibold cursor-pointer"
                        >
                          Nhân bản
                        </button>
                        <button
                          type="button"
                          disabled={content.sections.length <= 1}
                          onClick={() => handleDeleteSection(activeSection.sectionId)}
                          className="lg:hidden min-h-[38px] px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Xóa phần
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                      <div className="sm:col-span-9 space-y-1">
                        <label className="text-xs font-bold text-textPrimary">Tiêu đề phần kiến thức *</label>
                        <input
                          type="text"
                          value={activeSection.title}
                          onChange={(e) =>
                            patchSection(activeSection.sectionId, (sec) => ({
                              ...sec,
                              title: e.target.value,
                            }))
                          }
                          className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm font-bold text-textPrimary focus:border-primary focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-3 space-y-1">
                        <label className="text-xs font-bold text-textPrimary">Thời lượng (phút)</label>
                        <input
                          type="number"
                          min={1}
                          max={120}
                          value={activeSection.durationMinutes}
                          onChange={(e) =>
                            patchSection(activeSection.sectionId, (sec) => ({
                              ...sec,
                              durationMinutes: Math.max(1, Math.min(120, Number(e.target.value) || 10)),
                            }))
                          }
                          className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm font-bold text-textPrimary focus:border-primary focus:outline-none"
                        />
                      </div>
                    </div>

                    <BulletListField
                      label="Kiến thức trọng tâm của phần này"
                      placeholder="Nhập khái niệm, định lý, công thức hoặc ý cốt lõi..."
                      items={activeSection.coreKnowledge}
                      onChange={(next) =>
                        patchSection(activeSection.sectionId, (sec) => ({
                          ...sec,
                          coreKnowledge: next,
                        }))
                      }
                    />

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-textPrimary">
                        Nội dung giải thích chuyên môn
                      </label>
                      <textarea
                        rows={4}
                        value={activeSection.explanationContent}
                        onChange={(e) =>
                          patchSection(activeSection.sectionId, (sec) => ({
                            ...sec,
                            explanationContent: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-primary">
                        Lời thuyết giảng gợi ý cho giáo viên
                      </label>
                      <textarea
                        rows={5}
                        value={activeSection.suggestedTeacherScript}
                        onChange={(e) =>
                          patchSection(activeSection.sectionId, (sec) => ({
                            ...sec,
                            suggestedTeacherScript: e.target.value,
                          }))
                        }
                        placeholder="Lời giảng trực tiếp gợi ý để giáo viên trình bày dễ hiểu trên lớp..."
                        className="w-full rounded-xl border border-blue-200 bg-blue-50/30 px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Khối Ví dụ minh họa */}
                  <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs sm:text-sm font-extrabold text-textPrimary">
                        Ví dụ &amp; tình huống minh họa ({activeSection.illustrativeExamples.length})
                      </h4>
                      <button
                        type="button"
                        onClick={() =>
                          patchSection(activeSection.sectionId, (sec) => ({
                            ...sec,
                            illustrativeExamples: [
                              ...sec.illustrativeExamples,
                              createEmptyLectureExample(sec.illustrativeExamples.length),
                            ],
                          }))
                        }
                        className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Thêm ví dụ</span>
                      </button>
                    </div>

                    {activeSection.illustrativeExamples.map((ex, exIdx) => (
                      <div
                        key={ex.exampleId}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={ex.title}
                            onChange={(e) =>
                              patchExample(activeSection.sectionId, ex.exampleId, {
                                title: e.target.value,
                              })
                            }
                            placeholder={`Ví dụ ${exIdx + 1}`}
                            className="flex-1 min-w-0 min-h-[40px] rounded-lg border border-border bg-white px-3 py-1.5 text-xs sm:text-sm font-bold text-textPrimary"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              patchSection(activeSection.sectionId, (sec) => ({
                                ...sec,
                                illustrativeExamples: sec.illustrativeExamples.filter(
                                  (item) => item.exampleId !== ex.exampleId
                                ),
                              }))
                            }
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-border bg-white text-textSecondary hover:text-rose-600 cursor-pointer shrink-0"
                            title="Xóa ví dụ"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-textSecondary">
                            Đề bài / Tình huống minh họa
                          </label>
                          <textarea
                            rows={2}
                            value={ex.problemOrSituation}
                            onChange={(e) =>
                              patchExample(activeSection.sectionId, ex.exampleId, {
                                problemOrSituation: e.target.value,
                              })
                            }
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-textSecondary">
                            Lời giải / Giải thích chi tiết
                          </label>
                          <textarea
                            rows={3}
                            value={ex.solutionOrExplanation}
                            onChange={(e) =>
                              patchExample(activeSection.sectionId, ex.exampleId, {
                                solutionOrExplanation: e.target.value,
                              })
                            }
                            className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-textSecondary">
                            Cách triển khai ví dụ trên lớp
                          </label>
                          <input
                            type="text"
                            value={ex.deliverySteps}
                            onChange={(e) =>
                              patchExample(activeSection.sectionId, ex.exampleId, {
                                deliverySteps: e.target.value,
                              })
                            }
                            className="w-full min-h-[40px] rounded-xl border border-border bg-white px-3 py-1.5 text-xs sm:text-sm text-textPrimary"
                          />
                        </div>
                      </div>
                    ))}

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-textPrimary">
                        Hướng dẫn chung khi triển khai ví dụ
                      </label>
                      <input
                        type="text"
                        value={activeSection.exampleDeliveryGuide}
                        onChange={(e) =>
                          patchSection(activeSection.sectionId, (sec) => ({
                            ...sec,
                            exampleDeliveryGuide: e.target.value,
                          }))
                        }
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary"
                      />
                    </div>
                  </div>

                  {/* Khối Tương tác trên lớp, Lỗi hiểu sai & Câu chuyển tiếp */}
                  <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
                    <BulletListField
                      label="Những lưu ý hoặc lỗi hiểu sai học sinh thường gặp"
                      placeholder="Nhập điểm dễ nhầm lẫn cần nhấn mạnh..."
                      items={activeSection.commonMisconceptions}
                      onChange={(next) =>
                        patchSection(activeSection.sectionId, (sec) => ({
                          ...sec,
                          commonMisconceptions: next,
                        }))
                      }
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2 border-t border-border">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-textPrimary">
                          Tình huống để học sinh suy nghĩ
                        </label>
                        <textarea
                          rows={2}
                          value={activeSection.interactionSuggestion.thinkingScenario}
                          onChange={(e) =>
                            patchSection(activeSection.sectionId, (sec) => ({
                              ...sec,
                              interactionSuggestion: {
                                ...sec.interactionSuggestion,
                                thinkingScenario: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-textPrimary">
                          Cách giáo viên gợi mở
                        </label>
                        <textarea
                          rows={2}
                          value={activeSection.interactionSuggestion.teacherFacilitation}
                          onChange={(e) =>
                            patchSection(activeSection.sectionId, (sec) => ({
                              ...sec,
                              interactionSuggestion: {
                                ...sec.interactionSuggestion,
                                teacherFacilitation: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-textPrimary">
                          Hoạt động ngắn trong bài
                        </label>
                        <textarea
                          rows={2}
                          value={activeSection.interactionSuggestion.shortClassActivity}
                          onChange={(e) =>
                            patchSection(activeSection.sectionId, (sec) => ({
                              ...sec,
                              interactionSuggestion: {
                                ...sec.interactionSuggestion,
                                shortClassActivity: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-textPrimary">
                          Dự kiến phản hồi của học sinh
                        </label>
                        <textarea
                          rows={2}
                          value={activeSection.interactionSuggestion.expectedStudentResponses}
                          onChange={(e) =>
                            patchSection(activeSection.sectionId, (sec) => ({
                              ...sec,
                              interactionSuggestion: {
                                ...sec.interactionSuggestion,
                                expectedStudentResponses: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-border">
                      <label className="text-xs font-bold text-indigo-900">
                        Câu chuyển tiếp sang phần tiếp theo
                      </label>
                      <textarea
                        rows={2}
                        value={activeSection.transitionToNext}
                        onChange={(e) =>
                          patchSection(activeSection.sectionId, (sec) => ({
                            ...sec,
                            transitionToNext: e.target.value,
                          }))
                        }
                        className="w-full rounded-xl border border-indigo-200 bg-indigo-50/30 px-3.5 py-2 text-xs sm:text-sm text-textPrimary"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 3. BIÊN TẬP PHẦN TỔNG KẾT & KẾT THÚC */}
              {activeNodeId === 'closing' && (
                <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
                    <h3 className="text-sm sm:text-base font-extrabold text-textPrimary">
                      Tổng kết &amp; Kết thúc bài giảng
                    </h3>
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-textSecondary">
                        Thời lượng tổng kết (phút):
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={content.closing.durationMinutes}
                        onChange={(e) =>
                          updateContent((prev) => ({
                            ...prev,
                            closing: {
                              ...prev.closing,
                              durationMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 5)),
                            },
                          }))
                        }
                        className="w-20 min-h-[40px] rounded-xl border border-border bg-white px-2.5 py-1 text-xs font-bold text-textPrimary"
                      />
                    </div>
                  </div>

                  <BulletListField
                    label="Tóm tắt kiến thức toàn bài"
                    placeholder="Nhập ý tóm tắt chính..."
                    items={content.closing.knowledgeSummary}
                    onChange={(next) =>
                      updateContent((prev) => ({
                        ...prev,
                        closing: { ...prev.closing, knowledgeSummary: next },
                      }))
                    }
                  />

                  <BulletListField
                    label="Kiến thức cốt lõi học sinh cần ghi nhớ"
                    placeholder="Nhập điểm mấu chốt cần khắc sâu..."
                    items={content.closing.keyTakeaways}
                    onChange={(next) =>
                      updateContent((prev) => ({
                        ...prev,
                        closing: { ...prev.closing, keyTakeaways: next },
                      }))
                    }
                  />

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">Lời kết bài giảng</label>
                    <textarea
                      rows={3}
                      value={content.closing.closingScript}
                      onChange={(e) =>
                        updateContent((prev) => ({
                          ...prev,
                          closing: { ...prev.closing, closingScript: e.target.value },
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">
                      Gợi ý chuyển sang luyện tập hoặc bài tiếp theo
                    </label>
                    <textarea
                      rows={2}
                      value={content.closing.nextStepSuggestion}
                      onChange={(e) =>
                        updateContent((prev) => ({
                          ...prev,
                          closing: { ...prev.closing, nextStepSuggestion: e.target.value },
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-textPrimary">Lưu ý cho giáo viên</label>
                    <textarea
                      rows={2}
                      value={content.closing.teacherNotes}
                      onChange={(e) =>
                        updateContent((prev) => ({
                          ...prev,
                          closing: { ...prev.closing, teacherNotes: e.target.value },
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
