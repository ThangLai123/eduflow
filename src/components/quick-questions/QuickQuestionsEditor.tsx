import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Copy,
  Layers,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DocumentExportToolbar } from '../ui/DocumentExportToolbar';
import type { LessonPlanAutosaveState } from '../../hooks/useLessonPlanAutosave';
import type { LessonPlanMaterialStatus } from '../../types/lessonPlan';
import { createStableId } from '../../types/weeklyLessonPlan';
import {
  COGNITIVE_LEVEL_META,
  QUICK_QUESTION_OPTION_LETTERS,
  QUICK_QUESTION_PURPOSE_META,
  QUICK_QUESTION_TYPE_META,
  formatQuickQuestionsPlainText,
  type CognitiveLevel,
  type QuickQuestionItem,
  type QuickQuestionType,
  type StructuredQuickQuestionsContent,
  type TeacherQuickQuestionsMaterial,
} from '../../types/quickQuestions';
import { exportLessonMaterialToDocx } from '../../utils/lessonPlanDocxExporter';
import {
  exportLessonMaterialToPdf,
  openLessonMaterialPrintPreview,
} from '../../utils/lessonPlanPdfExporter';
import { QuickQuestionsPresenterMode } from './QuickQuestionsPresenterMode';

interface QuickQuestionsEditorProps {
  material: TeacherQuickQuestionsMaterial;
  title: string;
  content: StructuredQuickQuestionsContent;
  status: LessonPlanMaterialStatus;
  autosaveState: LessonPlanAutosaveState;
  lastSavedAt: string | null;
  errorMessage: string | null;
  conflictRemote: TeacherQuickQuestionsMaterial | null;
  canUseAiRegenerate: boolean;
  onChangeTitle: (nextTitle: string) => void;
  onChangeContent: (next: StructuredQuickQuestionsContent) => void;
  onChangeStatus: (nextStatus: LessonPlanMaterialStatus) => void;
  onFlushSave: (forceOverwrite?: boolean) => Promise<void>;
  onResolveConflictUseRemote: () => void;
  onRegenerateOne: (
    question: QuickQuestionItem,
    options: { desiredType?: QuickQuestionType; desiredCognitiveLevel?: CognitiveLevel; instruction?: string }
  ) => Promise<QuickQuestionItem | null>;
  onBackToLibrary: () => void;
  onOpenSourceMaterial?: () => void;
  onCreateAssessment?: () => void;
}

export const QuickQuestionsEditor: React.FC<QuickQuestionsEditorProps> = ({
  material,
  title,
  content,
  status,
  autosaveState,
  lastSavedAt,
  errorMessage,
  conflictRemote,
  canUseAiRegenerate,
  onChangeTitle,
  onChangeContent,
  onChangeStatus,
  onFlushSave,
  onResolveConflictUseRemote,
  onRegenerateOne,
  onBackToLibrary,
  onOpenSourceMaterial,
  onCreateAssessment,
}) => {
  const [presenterOpen, setPresenterOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  // State cho modal Đổi 1 câu bằng AI (xem trước trước khi thay thế)
  const [regenTarget, setRegenTarget] = useState<QuickQuestionItem | null>(null);
  const [regenType, setRegenType] = useState<QuickQuestionType>('oral');
  const [regenLevel, setRegenLevel] = useState<CognitiveLevel>('understanding');
  const [regenInstruction, setRegenInstruction] = useState('');
  const [regenLoading, setRegenLoading] = useState(false);
  const [regenPreview, setRegenPreview] = useState<QuickQuestionItem | null>(null);
  const [regenError, setRegenError] = useState<string | null>(null);

  const exportableMaterial: TeacherQuickQuestionsMaterial = useMemo(
    () => ({
      ...material,
      title,
      status,
      structured_content: content,
    }),
    [material, title, status, content]
  );

  const updateQuestion = (index: number, nextItem: QuickQuestionItem) => {
    const nextList = [...content.questions];
    nextList[index] = nextItem;
    onChangeContent({ ...content, questions: nextList });
  };

  const moveQuestion = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= content.questions.length) return;
    const nextList = [...content.questions];
    const tmp = nextList[index];
    nextList[index] = nextList[target];
    nextList[target] = tmp;
    onChangeContent({
      ...content,
      questions: nextList.map((q, idx) => ({ ...q, orderIndex: idx })),
    });
  };

  const duplicateQuestion = (index: number) => {
    const src = content.questions[index];
    const clone: QuickQuestionItem = {
      ...src,
      id: createStableId('qq'),
      prompt: `${src.prompt} (bản sao)`,
    };
    const nextList = [...content.questions];
    nextList.splice(index + 1, 0, clone);
    onChangeContent({
      ...content,
      questions: nextList.map((q, idx) => ({ ...q, orderIndex: idx })),
    });
  };

  const deleteQuestion = (index: number) => {
    if (content.questions.length <= 1) return;
    const nextList = content.questions.filter((_, i) => i !== index);
    onChangeContent({
      ...content,
      questions: nextList.map((q, idx) => ({ ...q, orderIndex: idx })),
    });
  };

  const addBlankQuestion = (type: QuickQuestionType) => {
    const base = {
      id: createStableId('qq'),
      orderIndex: content.questions.length,
      cognitiveLevel: 'understanding' as CognitiveLevel,
      // Câu hỏi thêm tay bắt đầu trống để giáo viên tự nhập (không điền sẵn nội dung mẫu).
      prompt: '',
      explanation: '',
    };
    let newItem: QuickQuestionItem;
    if (type === 'mcq') {
      newItem = {
        ...base,
        type: 'mcq',
        options: ['', '', '', ''],
        correctOptionIndex: 0,
        correctAnswer: 'A',
      };
    } else if (type === 'true_false') {
      newItem = { ...base, type: 'true_false', correctAnswer: 'true' };
    } else if (type === 'short_answer') {
      newItem = {
        ...base,
        type: 'short_answer',
        correctAnswer: '',
        acceptableAnswers: [],
      };
    } else if (type === 'open_ended') {
      newItem = {
        ...base,
        type: 'open_ended',
        keyPoints: [],
        sampleResponse: '',
      };
    } else {
      newItem = { ...base, type: 'oral', expectedAnswer: '' };
    }
    onChangeContent({ ...content, questions: [...content.questions, newItem] });
  };

  const handleCopyPlainText = async (includeAnswers: boolean) => {
    const text = formatQuickQuestionsPlainText(content, includeAnswers);
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback(includeAnswers ? 'Đã sao chép bản kèm đáp án' : 'Đã sao chép bản học sinh (ẩn đáp án)');
      setTimeout(() => setCopyFeedback(null), 2500);
    } catch {
      setCopyFeedback('Không thể truy cập clipboard.');
    }
  };

  const handleExport = async (format: 'docx' | 'pdf', variant: 'student' | 'teacher') => {
    try {
      if (format === 'docx') {
        const res = await exportLessonMaterialToDocx(exportableMaterial, { exportVariant: variant });
        setExportFeedback(`Đã tải Word: ${res.fileName}`);
      } else {
        const res = await exportLessonMaterialToPdf(exportableMaterial, { exportVariant: variant });
        setExportFeedback(`Đã tải PDF: ${res.fileName}`);
      }
      setTimeout(() => setExportFeedback(null), 3500);
    } catch (err) {
      setExportFeedback(err instanceof Error ? err.message : 'Lỗi khi xuất tệp.');
    }
  };

  const openRegenModal = (q: QuickQuestionItem) => {
    setRegenTarget(q);
    setRegenType(q.type);
    setRegenLevel(q.cognitiveLevel);
    setRegenInstruction('');
    setRegenPreview(null);
    setRegenError(null);
  };

  const handleRunRegeneratePreview = async () => {
    if (!regenTarget) return;
    setRegenLoading(true);
    setRegenError(null);
    const next = await onRegenerateOne(regenTarget, {
      desiredType: regenType,
      desiredCognitiveLevel: regenLevel,
      instruction: regenInstruction.trim() || undefined,
    });
    setRegenLoading(false);
    if (!next) {
      setRegenError('Không thể tạo câu hỏi thay thế lúc này. Vui lòng thử lại.');
      return;
    }
    setRegenPreview(next);
  };

  const handleConfirmReplaceWithPreview = () => {
    if (!regenTarget || !regenPreview) return;
    const idx = content.questions.findIndex((q) => q.id === regenTarget.id);
    if (idx >= 0) {
      updateQuestion(idx, { ...regenPreview, id: regenTarget.id, orderIndex: idx });
    }
    setRegenTarget(null);
    setRegenPreview(null);
  };

  const autosaveBadge =
    autosaveState === 'saving'
      ? 'Đang tự động lưu...'
      : autosaveState === 'saved'
        ? `Đã lưu${lastSavedAt ? ` • ${new Date(lastSavedAt).toLocaleTimeString('vi-VN')}` : ''}`
        : autosaveState === 'dirty'
          ? 'Có thay đổi chưa lưu'
          : autosaveState === 'conflict'
            ? 'Xung đột phiên bản'
            : autosaveState === 'error'
              ? 'Lưu thất bại'
              : 'Sẵn sàng';

  return (
    <div className="space-y-3">
      {presenterOpen && (
        <QuickQuestionsPresenterMode
          title={title}
          content={content}
          onExit={() => setPresenterOpen(false)}
        />
      )}

      {/* Top Compact Action Bar */}
      <div className="bg-white border border-slate-200/90 rounded-[10px] p-3 sm:p-3.5 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onBackToLibrary}
              className="ef-btn-secondary"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kho câu hỏi</span>
            </button>
            {onOpenSourceMaterial && (
              <button
                type="button"
                onClick={onOpenSourceMaterial}
                className="ef-btn-secondary"
              >
                <Layers className="w-3.5 h-3.5 text-slate-500" />
                <span>Xem nguồn</span>
              </button>
            )}
            {onCreateAssessment && (
              <button
                type="button"
                onClick={onCreateAssessment}
                className="ef-btn-secondary"
              >
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                <span>Tạo bài kiểm tra</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 px-2 py-1 rounded-md bg-slate-100">
              {autosaveBadge}
            </span>
            <select
              aria-label="Trạng thái bộ câu hỏi"
              value={status}
              onChange={(e) => onChangeStatus(e.target.value as LessonPlanMaterialStatus)}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:border-primary focus:outline-none"
            >
              <option value="draft">Bản nháp</option>
              <option value="confirmed">Đã xác nhận</option>
              <option value="archived">Lưu trữ</option>
            </select>
            <button
              type="button"
              onClick={() => void onFlushSave(false)}
              className="ef-btn-secondary"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Lưu</span>
            </button>
            <button
              type="button"
              onClick={() => setPresenterOpen(true)}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
            >
              <PlayCircle className="w-3.5 h-3.5" />
              <span>Bắt đầu hỏi đáp</span>
            </button>
          </div>
        </div>

        {/* Title + Meta + Compact Export Dropdowns */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
            <input
              type="text"
              aria-label="Tiêu đề bộ câu hỏi"
              value={title}
              onChange={(e) => onChangeTitle(e.target.value)}
              className="flex-1 min-w-0 ef-input sm:h-8 font-bold text-textPrimary"
            />
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200/80 text-primary text-[11px] font-semibold">
                {QUICK_QUESTION_PURPOSE_META[content.purpose].shortLabel}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-medium">
                {content.subject} • {content.grade} • {content.questions.length} câu
              </span>
            </div>
          </div>

          <DocumentExportToolbar
            className="shrink-0"
            copyActions={[
              {
                id: 'copy-student',
                label: 'Bản học sinh',
                description: 'Ẩn đáp án & ghi chú GV',
                onClick: () => handleCopyPlainText(false),
              },
              {
                id: 'copy-teacher',
                label: 'Bản kèm đáp án',
                description: 'Đầy đủ đáp án & giải thích',
                onClick: () => handleCopyPlainText(true),
              },
            ]}
            wordActions={[
              {
                id: 'docx-student',
                label: 'Bản học sinh (.docx)',
                onClick: () => handleExport('docx', 'student'),
              },
              {
                id: 'docx-teacher',
                label: 'Bản giáo viên (.docx)',
                onClick: () => handleExport('docx', 'teacher'),
              },
            ]}
            pdfActions={[
              {
                id: 'pdf-student',
                label: 'Bản học sinh (.pdf)',
                onClick: () => handleExport('pdf', 'student'),
              },
              {
                id: 'pdf-teacher',
                label: 'Bản giáo viên (.pdf)',
                onClick: () => handleExport('pdf', 'teacher'),
              },
            ]}
            printActions={[
              {
                id: 'print-student',
                label: 'In phiếu HS',
                onClick: () => openLessonMaterialPrintPreview(exportableMaterial, { exportVariant: 'student' }),
              },
            ]}
          />
        </div>

        {(copyFeedback || exportFeedback) && (
          <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{copyFeedback || exportFeedback}</span>
          </div>
        )}

        {errorMessage && autosaveState !== 'conflict' && (
          <div className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {errorMessage}
          </div>
        )}

        {autosaveState === 'conflict' && conflictRemote && (
          <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900 text-xs font-medium">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Bộ câu hỏi đã thay đổi ở phiên khác. Chọn giữ bản hiện tại hoặc tải bản mới nhất.</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onResolveConflictUseRemote}
                className="h-7 px-2.5 rounded-md bg-white border border-amber-300 text-amber-900 text-xs font-semibold cursor-pointer"
              >
                Tải bản máy chủ
              </button>
              <button
                type="button"
                onClick={() => void onFlushSave(true)}
                className="h-7 px-2.5 rounded-md bg-amber-600 text-white text-xs font-semibold cursor-pointer"
              >
                Ghi đè
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Question Cards List (Compact UI) */}
      <div className="space-y-2.5">
        {content.questions.map((q, idx) => (
          <div
            key={q.id}
            className="bg-white border border-slate-200/90 rounded-[10px] p-3 sm:p-3.5 shadow-2xs space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-md bg-primary text-white text-[11px] font-bold">
                  Câu {idx + 1}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  {QUICK_QUESTION_TYPE_META[q.type].label}
                </span>
                <select
                  aria-label={`Mức độ nhận thức câu ${idx + 1}`}
                  value={q.cognitiveLevel}
                  onChange={(e) =>
                    updateQuestion(idx, { ...q, cognitiveLevel: e.target.value as CognitiveLevel })
                  }
                  className={`h-6 px-2 rounded-md border text-[11px] font-semibold ${COGNITIVE_LEVEL_META[q.cognitiveLevel].badgeClass}`}
                >
                  <option value="recognition">Nhận biết</option>
                  <option value="understanding">Thông hiểu</option>
                  <option value="application">Vận dụng</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  disabled={!canUseAiRegenerate}
                  onClick={() => openRegenModal(q)}
                  title={
                    canUseAiRegenerate
                      ? 'Tạo lại câu hỏi này bằng AI'
                      : 'Cần gói PLUS còn hiệu lực để đổi câu bằng AI'
                  }
                  className="min-h-[44px] sm:min-h-0 sm:h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3 text-primary" />
                  <span>Đổi câu AI</span>
                </button>
                <button
                  type="button"
                  onClick={() => moveQuestion(idx, -1)}
                  disabled={idx === 0}
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-30 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  title="Di chuyển lên"
                  aria-label="Di chuyển lên"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveQuestion(idx, 1)}
                  disabled={idx === content.questions.length - 1}
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-30 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  title="Di chuyển xuống"
                  aria-label="Di chuyển xuống"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => duplicateQuestion(idx)}
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  title="Nhân đôi câu hỏi"
                  aria-label="Nhân đôi câu hỏi"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={content.questions.length <= 1}
                  onClick={() => deleteQuestion(idx)}
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-30 inline-flex items-center justify-center cursor-pointer"
                  title="Xóa câu hỏi"
                  aria-label="Xóa câu hỏi"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div>
              <textarea
                rows={2}
                aria-label={`Nội dung câu ${idx + 1}`}
                value={q.prompt}
                placeholder="Nhập câu hỏi"
                onChange={(e) => updateQuestion(idx, { ...q, prompt: e.target.value })}
                className="ef-textarea font-medium leading-snug"
              />
            </div>

            {/* Type-specific answer fields */}
            {q.type === 'mcq' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {q.options.map((opt, optIdx) => (
                  <div key={optIdx} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name={`correct_${q.id}`}
                      checked={q.correctOptionIndex === optIdx}
                      onChange={() =>
                        updateQuestion(idx, {
                          ...q,
                          correctOptionIndex: optIdx as 0 | 1 | 2 | 3,
                          correctAnswer: QUICK_QUESTION_OPTION_LETTERS[optIdx],
                        })
                      }
                      aria-label={`Đáp án đúng ${QUICK_QUESTION_OPTION_LETTERS[optIdx]}`}
                    />
                    <span className="font-bold text-xs text-slate-600 w-4">
                      {QUICK_QUESTION_OPTION_LETTERS[optIdx]}.
                    </span>
                    <input
                      type="text"
                      value={opt}
                      placeholder={`Phương án ${QUICK_QUESTION_OPTION_LETTERS[optIdx]}`}
                      onChange={(e) => {
                        const nextOpts = [...q.options] as [string, string, string, string];
                        nextOpts[optIdx] = e.target.value;
                        updateQuestion(idx, { ...q, options: nextOpts });
                      }}
                      className="flex-1 ef-input sm:h-8"
                    />
                  </div>
                ))}
              </div>
            )}

            {q.type === 'true_false' && (
              <div className="flex items-center gap-4">
                <span className="text-xs font-semibold text-slate-500">Đáp án đúng:</span>
                {(['true', 'false'] as const).map((val) => (
                  <label key={val} className="inline-flex items-center gap-1.5 text-[13px] font-medium cursor-pointer">
                    <input
                      type="radio"
                      name={`tf_${q.id}`}
                      checked={q.correctAnswer === val}
                      onChange={() => updateQuestion(idx, { ...q, correctAnswer: val })}
                    />
                    <span>{val === 'true' ? 'Đúng' : 'Sai'}</span>
                  </label>
                ))}
              </div>
            )}

            {q.type === 'short_answer' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="ef-label">Đáp án chuẩn</label>
                  <input
                    type="text"
                    value={q.correctAnswer}
                    onChange={(e) =>
                      updateQuestion(idx, {
                        ...q,
                        correctAnswer: e.target.value,
                        acceptableAnswers: [e.target.value, ...q.acceptableAnswers.slice(1)],
                      })
                    }
                    className="ef-input sm:h-8"
                  />
                </div>
                <div>
                  <label className="ef-label">Đơn vị / Điều kiện</label>
                  <input
                    type="text"
                    value={q.unitOrCondition || ''}
                    onChange={(e) =>
                      updateQuestion(idx, { ...q, unitOrCondition: e.target.value || undefined })
                    }
                    className="ef-input sm:h-8"
                  />
                </div>
              </div>
            )}

            {q.type === 'oral' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="ef-label">Câu trả lời mong đợi</label>
                  <textarea
                    rows={2}
                    value={q.expectedAnswer}
                    onChange={(e) => updateQuestion(idx, { ...q, expectedAnswer: e.target.value })}
                    className="ef-textarea"
                  />
                </div>
                <div>
                  <label className="ef-label">Câu hỏi gợi mở tiếp</label>
                  <textarea
                    rows={2}
                    value={q.followUpPrompt || ''}
                    onChange={(e) =>
                      updateQuestion(idx, { ...q, followUpPrompt: e.target.value || undefined })
                    }
                    className="ef-textarea"
                  />
                </div>
              </div>
            )}

            {q.type === 'open_ended' && (
              <div>
                <label className="ef-label">Các ý chính cần đạt (mỗi dòng một ý)</label>
                <textarea
                  rows={2}
                  value={q.keyPoints.join('\n')}
                  onChange={(e) =>
                    updateQuestion(idx, {
                      ...q,
                      keyPoints: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                    })
                  }
                  className="ef-textarea"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="ef-label">Giải thích ngắn</label>
                <input
                  type="text"
                  value={q.explanation}
                  onChange={(e) => updateQuestion(idx, { ...q, explanation: e.target.value })}
                  className="ef-input sm:h-8"
                />
              </div>
              <div>
                <label className="ef-label">Ghi chú GV (ẩn khi trình chiếu)</label>
                <input
                  type="text"
                  value={q.teacherNote || ''}
                  onChange={(e) =>
                    updateQuestion(idx, { ...q, teacherNote: e.target.value || undefined })
                  }
                  className="ef-input sm:h-8"
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add Manual Question Controls */}
      <div className="bg-slate-50 border border-dashed border-slate-300 rounded-[10px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600">Thêm câu hỏi thủ công:</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['oral', 'mcq', 'true_false', 'short_answer', 'open_ended'] as QuickQuestionType[]).map(
            (type) => (
              <button
                key={type}
                type="button"
                onClick={() => addBlankQuestion(type)}
                className="min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{QUICK_QUESTION_TYPE_META[type].label}</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Regenerate 1 Question Preview Modal */}
      {regenTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3">
          <div className="bg-white rounded-xl max-w-lg w-full p-4 shadow-xl space-y-3 max-h-[90vh] overflow-y-auto border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-[15px] font-bold text-textPrimary">Đổi 1 câu hỏi bằng AI</h3>
              <button
                type="button"
                onClick={() => setRegenTarget(null)}
                className="h-7 px-2.5 rounded-md text-slate-500 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Câu hiện tại: </span>
              {regenTarget.prompt}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="ef-label">Loại câu mới</label>
                <select
                  value={regenType}
                  onChange={(e) => setRegenType(e.target.value as QuickQuestionType)}
                  className="w-full ef-select"
                >
                  <option value="oral">Hỏi đáp miệng</option>
                  <option value="mcq">Trắc nghiệm 4 lựa chọn</option>
                  <option value="true_false">Đúng / Sai</option>
                  <option value="short_answer">Trả lời ngắn</option>
                  <option value="open_ended">Câu hỏi mở</option>
                </select>
              </div>
              <div>
                <label className="ef-label">Mức độ nhận thức</label>
                <select
                  value={regenLevel}
                  onChange={(e) => setRegenLevel(e.target.value as CognitiveLevel)}
                  className="w-full ef-select"
                >
                  <option value="recognition">Nhận biết</option>
                  <option value="understanding">Thông hiểu</option>
                  <option value="application">Vận dụng</option>
                </select>
              </div>
            </div>

            <div>
              <label className="ef-label">Yêu cầu thêm (tùy chọn)</label>
              <input
                type="text"
                placeholder="Ví dụ: Gắn ví dụ thực tế gần gũi học sinh..."
                value={regenInstruction}
                onChange={(e) => setRegenInstruction(e.target.value)}
                className="ef-input"
              />
            </div>

            {regenError && (
              <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {regenError}
              </div>
            )}

            {regenPreview && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1.5">
                <p className="text-[11px] font-bold text-emerald-700 uppercase">Xem trước câu hỏi mới</p>
                <p className="text-[13px] font-semibold text-slate-900">{regenPreview.prompt}</p>
                {regenPreview.type === 'mcq' && (
                  <ul className="text-xs text-slate-700 space-y-0.5">
                    {regenPreview.options.map((opt, idx) => (
                      <li key={idx}>
                        <span className="font-bold">{QUICK_QUESTION_OPTION_LETTERS[idx]}.</span> {opt}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-emerald-800">
                  <span className="font-semibold">Giải thích: </span>
                  {regenPreview.explanation}
                </p>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={regenLoading}
                onClick={() => void handleRunRegeneratePreview()}
                className="ef-btn-primary sm:h-8 text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${regenLoading ? 'animate-spin' : ''}`} />
                <span>{regenPreview ? 'Tạo phương án khác' : 'Tạo xem trước (1 lượt AI)'}</span>
              </button>
              {regenPreview && (
                <button
                  type="button"
                  onClick={handleConfirmReplaceWithPreview}
                  className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Thay thế câu hỏi
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
