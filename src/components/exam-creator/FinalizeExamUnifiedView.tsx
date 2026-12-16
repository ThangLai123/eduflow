import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  FileText,
  CheckCircle2,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  Edit3,
  Trash2,
  ShieldCheck,
  Layers,
  Plus,
  FileDown,
  Printer,
  GripVertical,
  Copy,
  Lock
} from 'lucide-react';
import type {
  GeneratedExam,
  ExamQuestion,
  QuestionBankItem
} from '../../types';
import { useAuth } from '../../context/AuthContext';
import { clearActiveDraftExamId } from '../../services/examStorageService';
import { generateMatrixFromQuestions } from '../../services/examMatrixService';
import { requestAuxiliaryAi } from '../../services/aiAuxiliaryService';
import { SharedQuestionSelectorModal } from '../SharedQuestionSelectorModal';
import { ExamCreatedSuccessModal } from './ExamCreatedSuccessModal';
import { exportExamToWord } from '../../utils/examDocxExporter';
import { exportExamToPdf, printExamPdf } from '../../utils/examPdfExporter';
import { useExamDraftAutosave } from '../../hooks/useExamDraftAutosave';
import { DraftSaveStatusBar } from './DraftSaveStatusBar';
import { DraftQuestionEditor } from './DraftQuestionEditor';
import {
  cloneExamDraft,
  computeTotalScore,
  createDraftQuestionCopy,
  distributePointsEvenly,
  moveQuestion,
  renumberQuestions,
  validateDraftExam,
} from '../../utils/examDraftUtils';

interface FinalizeExamUnifiedViewProps {
  initialExam: GeneratedExam;
  onBackToEdit: () => void;
  onGoToSavedLibrary: () => void;
  /** Sau khi hoàn thiện đề, cho phép mở đề đã hoàn thiện để xem lại */
  onOpenFinalizedExam?: (exam: GeneratedExam) => void;
}

const TYPE_LABELS: Record<string, string> = {
  mcq: 'Trắc nghiệm',
  true_false: 'Đúng/Sai',
  short_answer: 'Trả lời ngắn',
  essay: 'Tự luận',
};

export const FinalizeExamUnifiedView: React.FC<FinalizeExamUnifiedViewProps> = ({
  initialExam,
  onBackToEdit,
  onGoToSavedLibrary,
  onOpenFinalizedExam,
}) => {
  const { user } = useAuth();

  // 1. Bản nháp + tự động lưu (dùng chung hạ tầng với màn hình soạn đề)
  const autosave = useExamDraftAutosave(initialExam, {
    user,
    debounceMs: 1200,
    enabled: true,
  });

  const exam = autosave.exam || initialExam;

  // 2. Tab hiển thị
  const [activeTab, setActiveTab] = useState<'questions' | 'answers' | 'matrix'>('questions');

  // 3. Trình soạn câu hỏi
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);

  // 4. Modal chọn / thay thế câu hỏi từ ngân hàng
  const [swappingQuestionId, setSwappingQuestionId] = useState<string | null>(null);
  const [isBankSelectorOpen, setIsBankSelectorOpen] = useState<boolean>(false);

  // 5. Trạng thái hoàn thiện
  const [isCompleting, setIsCompleting] = useState<boolean>(false);
  const [savedSuccessExam, setSavedSuccessExam] = useState<GeneratedExam | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [scaleConfirmed, setScaleConfirmed] = useState<boolean>(false);
  const [reviewingQuestion, setReviewingQuestion] = useState<string | null>(null);
  const [answerReview, setAnswerReview] = useState<{ question: ExamQuestion; message: string } | null>(null);

  const reviewAnswer = async (question: ExamQuestion) => {
    if (!user || reviewingQuestion) return;
    setReviewingQuestion(question.id);
    setAnswerReview(null);
    try {
      const result = await requestAuxiliaryAi<{
        verdict: 'consistent' | 'needs_review' | 'insufficient'; explanation: string;
      }>('assessment.review_answer', {
        questionText: question.questionText, options: question.options,
        correctAnswer: question.subQuestions?.length
          ? question.subQuestions.map((sub) => sub.statement + ' — ' + sub.correctAnswer).join('\n')
          : question.correctAnswer,
      });
      const verdicts = { consistent: 'Có vẻ phù hợp', needs_review: 'Cần kiểm tra lại', insufficient: 'Chưa đủ dữ kiện' };
      setAnswerReview({ question, message: verdicts[result.verdict] + '. ' + result.explanation });
    } catch (error) {
      setAnswerReview({ question, message: error instanceof Error ? error.message : 'Không thể soát đáp án.' });
    } finally {
      setReviewingQuestion(null);
    }
  };

  // 6. Kéo-thả
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const totalScore = useMemo(() => computeTotalScore(exam.questions), [exam.questions]);

  const updatedMatrix = useMemo(() => {
    return generateMatrixFromQuestions(exam.questions, exam.title);
  }, [exam.questions, exam.title]);

  // Cảnh báo rời trang khi còn thay đổi chưa lưu
  const hasUnsavedRef = useRef(autosave.hasUnsavedChanges);
  useEffect(() => {
    hasUnsavedRef.current = autosave.hasUnsavedChanges;
  }, [autosave.hasUnsavedChanges]);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  /* ------------------------------------------------------------------ */
  /* Thao tác trên bản nháp                                             */
  /* ------------------------------------------------------------------ */
  const mutate = (updater: (prev: GeneratedExam) => GeneratedExam) => {
    autosave.updateDraft(updater);
  };

  const handleMoveQuestion = (index: number, direction: 'up' | 'down') => {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === exam.questions.length - 1)) {
      return;
    }
    const target = direction === 'up' ? index - 1 : index + 1;
    mutate((prev) => ({ ...prev, questions: moveQuestion(prev.questions, index, target) }));
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    mutate((prev) => ({ ...prev, questions: moveQuestion(prev.questions, fromIndex, toIndex) }));
  };

  const handleRemoveQuestion = (id: string) => {
    mutate((prev) => ({
      ...prev,
      questions: renumberQuestions(prev.questions.filter((q) => q.id !== id)),
    }));
    setActionNotice('Đã xóa câu hỏi khỏi bản nháp.');
  };

  const handlePointsChange = (id: string, value: number) => {
    const safe = Number.isFinite(value) ? Math.max(0.25, value) : 1;
    mutate((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === id ? { ...q, points: safe } : q)),
    }));
  };

  const handleTitleChange = (title: string) => {
    mutate((prev) => ({ ...prev, title }));
  };

  const handleDurationChange = (duration: number) => {
    const safe = Number.isFinite(duration) ? Math.min(180, Math.max(5, duration)) : 45;
    mutate((prev) => ({ ...prev, durationMinutes: safe }));
  };

  const handleAutoScalePoints = () => {
    if (exam.questions.length === 0) return;
    mutate((prev) => ({
      ...prev,
      questions: distributePointsEvenly(prev.questions, 10),
    }));
    setScaleConfirmed(true);
    setActionNotice('Đã tự động phân bổ đều điểm số các câu về chuẩn 10.0 điểm.');
  };

  const handleSaveEditedQuestion = (updated: ExamQuestion) => {
    mutate((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === updated.id ? updated : q)),
    }));
    setEditingQuestionId(null);
    setActionNotice(`Đã cập nhật nội dung câu ${updated.questionNumber} trong bản nháp.`);
  };

  /* ------------------------------------------------------------------ */
  /* Thêm / thay câu hỏi từ ngân hàng                                   */
  /* ------------------------------------------------------------------ */
  const handleAddOrSwapFromBank = (selectedList: QuestionBankItem[]) => {
    if (selectedList.length === 0) return;

    if (swappingQuestionId) {
      const replacement = selectedList[0];
      const target = exam.questions.find((q) => q.id === swappingQuestionId);
      if (!target) {
        setSwappingQuestionId(null);
        return;
      }

      const copy = createDraftQuestionCopy(
        {
          type: replacement.questionType,
          level: replacement.level,
          questionText: replacement.questionText,
          options: replacement.options ? [...replacement.options] : undefined,
          subQuestions: replacement.subQuestions ? JSON.parse(JSON.stringify(replacement.subQuestions)) : undefined,
          correctAnswer: replacement.correctAnswer,
          solutionExplanation: replacement.solutionExplanation || '',
          answerRubric: replacement.answerRubric ? JSON.parse(JSON.stringify(replacement.answerRubric)) : undefined,
          points: target.points,
          lessonPlanReference: `${replacement.topic} - ${replacement.lesson || ''}`,
          isApproved: true,
          originalQuestionId: replacement.id,
          source: replacement.isShared ? 'shared_bank' : 'personal_bank',
          snapshotCreatedAt: new Date().toISOString(),
        },
        target.questionNumber
      );

      mutate((prev) => ({
        ...prev,
        questions: prev.questions.map((q) => (q.id === swappingQuestionId ? copy : q)),
      }));
      setSwappingQuestionId(null);
      setActionNotice('Đã thay thế câu hỏi thành công (chỉ trong bản nháp).');
      return;
    }

    const startIdx = exam.questions.length;
    const copies = selectedList.map((item, idx) =>
      createDraftQuestionCopy(
        {
          type: item.questionType,
          level: item.level,
          questionText: item.questionText,
          options: item.options ? [...item.options] : undefined,
          subQuestions: item.subQuestions ? JSON.parse(JSON.stringify(item.subQuestions)) : undefined,
          correctAnswer: item.correctAnswer,
          solutionExplanation: item.solutionExplanation || '',
          answerRubric: item.answerRubric ? JSON.parse(JSON.stringify(item.answerRubric)) : undefined,
          points: item.points || 1.0,
          lessonPlanReference: `${item.topic} - ${item.lesson || ''}`,
          isApproved: true,
          originalQuestionId: item.id,
          source: item.isShared ? 'shared_bank' : 'personal_bank',
          snapshotCreatedAt: new Date().toISOString(),
        },
        startIdx + idx + 1
      )
    );

    mutate((prev) => ({
      ...prev,
      questions: renumberQuestions([...prev.questions, ...copies]),
    }));
    setActionNotice(`Đã thêm ${copies.length} câu hỏi vào bản nháp.`);
  };

  /* ------------------------------------------------------------------ */
  /* Lưu bản nháp thủ công                                              */
  /* ------------------------------------------------------------------ */
  const handleSaveDraft = async () => {
    setActionNotice('Đang lưu bản nháp đề thi...');
    const res = await autosave.saveNow({ status: 'draft' });
    if (res.success) {
      setActionNotice('Đã lưu bản nháp đề thi vào hệ thống.');
    } else {
      setActionNotice(null);
      alert(res.error || 'Lỗi khi lưu bản nháp.');
    }
  };

  /* ------------------------------------------------------------------ */
  /* Hoàn thiện đề: kiểm tra -> lưu phiên bản đã xác nhận               */
  /* ------------------------------------------------------------------ */
  const handleFinishExam = async () => {
    const errors = validateDraftExam({ ...exam, matrix: updatedMatrix });
    setValidationErrors(errors);

    if (errors.length > 0) {
      alert('Vui lòng kiểm tra và sửa các lỗi nội dung trước khi hoàn thiện đề.');
      return;
    }

    setIsCompleting(true);
    setActionNotice('Đang lưu phiên bản đề đã xác nhận...');

    try {
      const finalized: GeneratedExam = {
        ...cloneExamDraft(exam),
        matrix: updatedMatrix,
        totalQuestions: exam.questions.length,
        totalScore,
        status: 'approved',
        revision: (exam.revision || 1) + 1,
      };

      autosave.replaceDraft(finalized);

      const res = await autosave.saveNow({ status: 'approved' });
      if (!res.success) {
        // Không nói dối về việc đã lưu thành công
        throw new Error(res.error || 'Không lưu được đề lên máy chủ.');
      }

      const savedWithId: GeneratedExam = {
        ...finalized,
        id: res.id || finalized.id,
        serverUpdatedAt: res.serverUpdatedAt,
      };

      setSavedSuccessExam(savedWithId);
      clearActiveDraftExamId(user);
      setActionNotice(null);
    } catch (err: any) {
      alert(`Lỗi hoàn thiện đề: ${err.message}`);
    } finally {
      setIsCompleting(false);
    }
  };

  const editingQuestion = exam.questions.find((q) => q.id === editingQuestionId) || null;
  const isApproved = exam.status === 'approved';

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Banner tiêu đề */}
      <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onBackToEdit}
              className="text-xs text-textSecondary hover:text-primary flex items-center gap-1 font-semibold mb-1"
            >
              ← Quay lại bước soạn thảo
            </button>

            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight">
                {isApproved ? 'ĐỀ KIỂM TRA ĐÃ HOÀN THIỆN' : 'HOÀN THIỆN ĐỀ KIỂM TRA'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-primary/10 text-primary border border-primary/20">
                Mã đề: {exam.variantCode || '101'}
              </span>
              {isApproved && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                  <Lock className="h-3 w-3" />
                  Đã hoàn thiện (v{exam.revision || 1})
                </span>
              )}
            </div>

            <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div>
                <label className="text-[10px] font-bold text-textSecondary uppercase block mb-1">Tên đề</label>
                <input
                  type="text"
                  value={exam.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  disabled={isApproved}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs focus:ring-1 focus:ring-primary disabled:bg-slate-100 disabled:text-slate-600"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-textSecondary uppercase block mb-1">Môn / Khối</label>
                <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                  {exam.subject} • Lớp {exam.grade}
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-textSecondary uppercase block mb-1">Thời gian (phút)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={exam.durationMinutes}
                  onChange={(e) => handleDurationChange(Number(e.target.value))}
                  disabled={isApproved}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-bold focus:ring-1 focus:ring-primary disabled:bg-slate-100 disabled:text-slate-600"
                />
              </div>
            </div>

            <p className="text-[11px] text-textSecondary mt-2">
              Tổng: {exam.questions.length} câu • Thang điểm: {totalScore}đ
            </p>
          </div>

          {/* Nút hành động */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={autosave.state === 'saving'}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-surface hover:bg-slate-50 text-xs font-bold text-slate-700 shadow-2xs transition active:scale-95 disabled:opacity-50"
            >
              <FileText className="h-4 w-4 text-slate-500" />
              <span>Lưu bản nháp</span>
            </button>

            <button
              type="button"
              onClick={handleFinishExam}
              disabled={isCompleting || autosave.state === 'saving'}
              className="inline-flex min-h-[44px] items-center gap-2 px-5 sm:px-6 py-2 rounded-xl bg-primary hover:bg-primary-hover disabled:bg-slate-300 text-white text-xs sm:text-sm font-bold shadow-xs hover:shadow transition active:scale-95"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{isApproved ? 'Lưu phiên bản mới' : 'Xác nhận tạo đề kiểm tra'}</span>
            </button>
          </div>
        </div>

        {/* Trạng thái lưu */}
        <DraftSaveStatusBar
          state={autosave.state}
          lastSavedAt={autosave.lastSavedAt}
          errorMessage={autosave.errorMessage}
          conflict={autosave.conflict}
          localBackup={autosave.localBackup}
          onSaveNow={() => { void autosave.saveNow({ status: exam.status }); }}
          onResolveRemote={autosave.resolveConflictWithRemote}
          onResolveMine={() => { void autosave.resolveConflictWithMine(); }}
          onSaveAsCopy={() => { void autosave.resolveConflictAsNewCopy(); }}
          onApplyLocalBackup={autosave.applyLocalBackup}
          onDismissLocalBackup={autosave.dismissLocalBackup}
        />
      </div>

      {actionNotice && (
        <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{actionNotice}</span>
          </div>
          <button type="button" onClick={() => setActionNotice(null)} className="text-xs text-emerald-700 font-bold">
            Đóng
          </button>
        </div>
      )}

      {isApproved && (
        <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50 text-xs text-blue-900 flex items-start gap-2">
          <Copy className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
          <span>
            Đề này đã hoàn thiện. Mọi chỉnh sửa tiếp theo sẽ tạo <strong>phiên bản mới</strong> của chính đề
            này trong tài khoản của bạn. Đề không được tự động công bố lên ngân hàng dùng chung.
            {onOpenFinalizedExam && (
              <button
                type="button"
                onClick={() => onOpenFinalizedExam(exam)}
                className="ml-1.5 font-bold underline hover:no-underline"
              >
                Tạo bản sao để chỉnh sửa
              </button>
            )}
          </span>
        </div>
      )}

      {totalScore !== 10.0 && !scaleConfirmed && (
        <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/90 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>Cảnh báo thang điểm:</strong> Tổng điểm hiện tại là <strong>{totalScore} điểm</strong> (khác thang 10.0đ).
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAutoScalePoints}
              className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition"
            >
              Tự động phân bổ đều về 10.0đ
            </button>
            <button
              type="button"
              onClick={() => setScaleConfirmed(true)}
              className="px-3 py-1 rounded-lg border border-amber-300 bg-white text-amber-900 font-semibold text-[11px] hover:bg-amber-50"
            >
              Giữ nguyên {totalScore}đ
            </button>
          </div>
        </div>
      )}

      {validationErrors.length > 0 && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-1">
          <div className="font-bold flex items-center gap-2 text-red-800">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            <span>Cần khắc phục {validationErrors.length} điểm trước khi hoàn thiện:</span>
          </div>
          <ul className="list-disc pl-5 text-[11px] space-y-0.5">
            {validationErrors.map((err, idx) => <li key={idx}>{err}</li>)}
          </ul>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-border text-xs sm:text-sm font-bold gap-1 sm:gap-2 overflow-x-auto no-scrollbar flex-nowrap sm:flex-wrap">
        <button
          type="button"
          onClick={() => setActiveTab('questions')}
          className={`shrink-0 min-h-[44px] flex items-center gap-2 px-3 sm:px-4 py-2 border-b-2 transition ${
            activeTab === 'questions'
              ? 'border-primary text-primary'
              : 'border-transparent text-textSecondary hover:text-textPrimary'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>1. Đề dành cho học sinh ({exam.questions.length} câu)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('answers')}
          className={`shrink-0 min-h-[44px] flex items-center gap-2 px-3 sm:px-4 py-2 border-b-2 transition ${
            activeTab === 'answers'
              ? 'border-primary text-primary'
              : 'border-transparent text-textSecondary hover:text-textPrimary'
          }`}
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>2. Đáp án &amp; Hướng dẫn chấm (Rubric)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('matrix')}
          className={`shrink-0 min-h-[44px] flex items-center gap-2 px-3 sm:px-4 py-2 border-b-2 transition ${
            activeTab === 'matrix'
              ? 'border-primary text-primary'
              : 'border-transparent text-textSecondary hover:text-textPrimary'
          }`}
        >
          <Layers className="h-4 w-4" />
          <span>3. Ma trận đề &amp; Bảng đặc tả GDPT</span>
        </button>
      </div>

      {/* TAB 1: ĐỀ HỌC SINH */}
      {activeTab === 'questions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-textSecondary">
            <span>Mẫu đề phát cho học sinh (không hiển thị đáp án):</span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await autosave.saveNow({ status: exam.status });
                  exportExamToPdf(exam, { mode: 'exam_only' });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 font-semibold text-rose-700 text-xs transition cursor-pointer"
                title="Tải tệp PDF đề thi học sinh (đã chỉnh sửa)"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Xuất PDF</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  await autosave.saveNow({ status: exam.status });
                  exportExamToWord(exam, { mode: 'exam_only' });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 font-semibold text-blue-700 text-xs transition cursor-pointer"
                title="Tải tệp Word đề thi học sinh (đã chỉnh sửa)"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Xuất Word</span>
              </button>

              <button
                type="button"
                onClick={() => printExamPdf(exam, { mode: 'exam_only' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface hover:bg-slate-50 font-semibold text-slate-700 text-xs transition cursor-pointer"
                title="In / Xem trước A4"
              >
                <Printer className="h-3.5 w-3.5 text-slate-500" />
                <span>In A4</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSwappingQuestionId(null);
                  setIsBankSelectorOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface hover:bg-slate-50 font-semibold text-slate-700 text-xs transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-primary" />
                <span>Thêm câu hỏi từ Ngân hàng</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-xs space-y-6">
            <div className="border-b border-border pb-4 space-y-2 text-center">
              <h2 className="text-base sm:text-lg font-black text-textPrimary uppercase">
                {exam.title || `BÀI KIỂM TRA ĐỊNH KỲ MÔN ${exam.subject.toUpperCase()} – LỚP ${exam.grade}`}
              </h2>
              <p className="text-xs text-textSecondary">
                Thời gian làm bài: {exam.durationMinutes} phút (Không kể thời gian phát đề) • Mã đề: [{exam.variantCode || '101'}]
              </p>
            </div>

            <div className="space-y-5">
              {exam.questions.map((q, idx) => (
                <div
                  key={q.id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragEnter={() => setDragOverIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDragEnd={() => {
                    if (dragIndex !== null && dragOverIndex !== null) {
                      handleReorder(dragIndex, dragOverIndex);
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null && dragIndex !== idx) {
                      handleReorder(dragIndex, idx);
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`p-4 rounded-2xl border bg-slate-50/40 hover:bg-white transition space-y-3 ${
                    dragOverIndex === idx && dragIndex !== idx
                      ? 'border-primary ring-2 ring-primary/20'
                      : 'border-slate-200/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-2 border-b border-slate-200/60">
                    <div className="flex items-center gap-2">
                      <GripVertical className="h-3.5 w-3.5 text-slate-400 cursor-grab" />
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary text-white text-xs font-bold">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-slate-700 uppercase text-[11px]">
                        {TYPE_LABELS[q.type] || q.type}
                      </span>
                      <span className="text-[10px] text-textSecondary bg-slate-100 px-2 py-0.5 rounded">
                        {q.level}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">Điểm:</span>
                      <input
                        type="number"
                        step={0.25}
                        min={0.25}
                        max={10}
                        value={q.points}
                        onChange={(e) => handlePointsChange(q.id, Number(e.target.value))}
                        className="w-16 px-1.5 py-0.5 rounded border border-border text-center font-bold text-xs"
                      />

                      <div className="flex items-center border-l border-slate-200 pl-1.5 ml-1 gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMoveQuestion(idx, 'up')}
                          disabled={idx === 0}
                          className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 text-slate-600"
                          title="Chuyển lên"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveQuestion(idx, 'down')}
                          disabled={idx === exam.questions.length - 1}
                          className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 text-slate-600"
                          title="Chuyển xuống"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSwappingQuestionId(q.id);
                            setIsBankSelectorOpen(true);
                          }}
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 hover:bg-amber-200 ml-1"
                        >
                          Thay câu
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingQuestionId(q.id)}
                          className="p-1 rounded hover:bg-primary/10 text-primary ml-1"
                          title="Sửa câu hỏi trong bản nháp"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveQuestion(q.id)}
                          className="p-1 rounded hover:bg-red-100 text-red-600 ml-1"
                          title="Xóa câu"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="text-textPrimary leading-relaxed font-medium">
                      <strong>Câu {idx + 1}:</strong> {q.questionText}
                    </div>

                    {q.type === 'mcq' && q.options && q.options.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 pl-4">
                        {q.options.map((opt, oIdx) => (
                          <div key={oIdx} className="p-2 rounded-lg border border-slate-200 bg-white text-slate-700">
                            {opt}
                          </div>
                        ))}
                      </div>
                    )}

                    {q.type === 'true_false' && q.subQuestions && q.subQuestions.length > 0 && (
                      <div className="overflow-x-auto pt-1">
                        <table className="w-full border-collapse border border-slate-300 text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-slate-700">
                              <th className="border border-slate-300 px-3 py-1.5 text-center w-12">Ý</th>
                              <th className="border border-slate-300 px-3 py-1.5 text-left">Khẳng định / Mệnh đề</th>
                              <th className="border border-slate-300 px-3 py-1.5 text-center w-20">Đúng</th>
                              <th className="border border-slate-300 px-3 py-1.5 text-center w-20">Sai</th>
                            </tr>
                          </thead>
                          <tbody>
                            {q.subQuestions.map(sub => (
                              <tr key={sub.id} className="bg-white">
                                <td className="border border-slate-300 px-3 py-1.5 text-center font-bold">{sub.id}</td>
                                <td className="border border-slate-300 px-3 py-1.5">{sub.statement}</td>
                                <td className="border border-slate-300 px-3 py-1.5 text-center">○</td>
                                <td className="border border-slate-300 px-3 py-1.5 text-center">○</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {q.type === 'short_answer' && (
                      <div className="p-3 rounded-xl border border-dashed border-slate-300 bg-white max-w-xs text-textSecondary text-[11px]">
                        Đáp số: ................................................................
                      </div>
                    )}

                    {q.type === 'essay' && (
                      <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-white text-textSecondary text-[11px] italic min-h-[60px]">
                        (Học sinh trình bày lời giải chi tiết vào giấy làm bài)
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ĐÁP ÁN */}
      {activeTab === 'answers' && (
        <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-xs space-y-6">
          <div className="border-b border-border pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-textPrimary flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <span>ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM CHI TIẾT</span>
              </h3>
              <p className="text-xs text-textSecondary mt-0.5">
                Thang điểm chuẩn: <strong>{totalScore} điểm</strong>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await autosave.saveNow({ status: exam.status });
                  exportExamToPdf(exam, { mode: 'combined' });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 font-semibold text-rose-700 text-xs transition cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Xuất PDF (Kèm đáp án)</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await autosave.saveNow({ status: exam.status });
                  exportExamToWord(exam, { mode: 'combined' });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 font-semibold text-blue-700 text-xs transition cursor-pointer"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Xuất Word (Kèm đáp án)</span>
              </button>
            </div>
          </div>

          <div className="space-y-6">
            {exam.questions.map((q, idx) => (
              <div key={q.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800">Câu {idx + 1} ({q.points}đ)</span>
                    <span className="text-[10px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded font-bold uppercase">
                      {q.type}
                    </span>
                  </div>
                  <span className="text-[11px] text-textSecondary">
                    ID: <code>{q.originalQuestionId?.slice(0, 8) || q.id.slice(0, 8)}</code>
                  </span>
                </div>

                <p className="text-xs text-slate-800 font-medium">{q.questionText}</p>
                <button type="button" disabled={!user || reviewingQuestion !== null}
                  onClick={() => void reviewAnswer(q)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-primary disabled:opacity-50">
                  {reviewingQuestion === q.id ? 'Đang soát đáp án…' : 'Soát đáp án bằng AI'}
                </button>
                {answerReview?.question === q && <p role="status" className="text-xs text-slate-700">{answerReview.message}</p>}

                {q.type === 'mcq' && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <strong>Đáp án đúng:</strong>{' '}
                    <span className="font-extrabold text-sm ml-1 text-emerald-700">{q.correctAnswer}</span>
                  </div>
                )}

                {q.type === 'true_false' && q.subQuestions && (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse border border-slate-300 text-xs bg-white">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="border border-slate-300 px-3 py-1 text-center w-12">Ý</th>
                          <th className="border border-slate-300 px-3 py-1 text-left">Nội dung mệnh đề</th>
                          <th className="border border-slate-300 px-3 py-1 text-center w-24">Đáp án chuẩn</th>
                          <th className="border border-slate-300 px-3 py-1 text-center w-20">Điểm</th>
                        </tr>
                      </thead>
                      <tbody>
                        {q.subQuestions.map(sub => (
                          <tr key={sub.id}>
                            <td className="border border-slate-300 px-3 py-1 text-center font-bold">{sub.id}</td>
                            <td className="border border-slate-300 px-3 py-1">{sub.statement}</td>
                            <td className={`border border-slate-300 px-3 py-1 text-center font-bold ${
                              sub.correctAnswer === 'Đúng' ? 'text-emerald-600' : 'text-red-600'
                            }`}>
                              {sub.correctAnswer}
                            </td>
                            <td className="border border-slate-300 px-3 py-1 text-center font-bold">{sub.points || 0.25}đ</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {q.type === 'short_answer' && (
                  <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-xs text-purple-900">
                    <strong>Đáp số chuẩn:</strong> <span className="font-bold ml-1">{q.correctAnswer}</span>
                  </div>
                )}

                {q.solutionExplanation && (
                  <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 space-y-1">
                    <span className="font-bold text-slate-800 block">Lời giải chi tiết:</span>
                    <p className="leading-relaxed whitespace-pre-line">{q.solutionExplanation}</p>
                  </div>
                )}

                {q.answerRubric && (q.answerRubric as any).criteria && (
                  <div className="space-y-2 pt-1">
                    <span className="font-bold text-xs text-slate-800 block">Bảng ma trận Rubric chấm tự luận:</span>
                    <table className="w-full border-collapse border border-slate-300 text-xs bg-white">
                      <thead>
                        <tr className="bg-slate-100 text-slate-700">
                          <th className="border border-slate-300 px-3 py-1.5 text-left">Bước giải / Tiêu chí đánh giá</th>
                          <th className="border border-slate-300 px-3 py-1.5 text-center w-28">Điểm thành phần</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(q.answerRubric as any).criteria.map((c: any, cIdx: number) => (
                          <tr key={cIdx}>
                            <td className="border border-slate-300 px-3 py-1.5">{c.criterion || c.step}</td>
                            <td className="border border-slate-300 px-3 py-1.5 text-center font-bold text-primary">{c.points}đ</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: MA TRẬN */}
      {activeTab === 'matrix' && (
        <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-xs space-y-5">
          <div className="border-b border-border pb-3">
            <h3 className="text-base font-bold text-textPrimary flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary" />
              <span>MA TRẬN ĐỀ KIỂM TRA THEO CHUẨN GDPT 2018</span>
            </h3>
            <p className="text-xs text-textSecondary mt-0.5">
              Tự động phân bổ số câu và điểm theo 4 mức độ nhận thức, luôn khớp nội dung bản nháp hiện tại.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th rowSpan={2} className="border border-slate-300 px-3 py-2 text-left">Chủ đề / Đơn vị kiến thức</th>
                  <th colSpan={2} className="border border-slate-300 px-2 py-1 text-center bg-blue-50/70">Nhận biết</th>
                  <th colSpan={2} className="border border-slate-300 px-2 py-1 text-center bg-amber-50/70">Thông hiểu</th>
                  <th colSpan={2} className="border border-slate-300 px-2 py-1 text-center bg-purple-50/70">Vận dụng</th>
                  <th colSpan={2} className="border border-slate-300 px-2 py-1 text-center bg-emerald-50/70">Vận dụng cao</th>
                  <th colSpan={2} className="border border-slate-300 px-2 py-1 text-center bg-slate-200">Tổng cộng</th>
                </tr>
                <tr className="bg-slate-50 text-[11px] text-slate-700">
                  <th className="border border-slate-300 px-2 py-1 text-center">Số câu</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Điểm</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Số câu</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Điểm</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Số câu</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Điểm</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Số câu</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Điểm</th>
                  <th className="border border-slate-300 px-2 py-1 text-center font-bold">Số câu</th>
                  <th className="border border-slate-300 px-2 py-1 text-center font-bold text-primary">Điểm</th>
                </tr>
              </thead>
              <tbody>
                {updatedMatrix.map((m, idx) => (
                  <tr key={idx} className="bg-white hover:bg-slate-50">
                    <td className="border border-slate-300 px-3 py-2 font-bold text-slate-800">{m.topic}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.recognitionCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.recognitionPoints}đ</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.understandingCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.understandingPoints}đ</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.applicationCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.applicationPoints}đ</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.advancedCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{m.advancedPoints}đ</td>
                    <td className="border border-slate-300 px-2 py-1 text-center font-extrabold">{m.totalQuestions}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center font-extrabold text-primary">{m.totalPoints}đ</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <SharedQuestionSelectorModal
        isOpen={isBankSelectorOpen}
        onClose={() => {
          setIsBankSelectorOpen(false);
          setSwappingQuestionId(null);
        }}
        onConfirmAddQuestions={handleAddOrSwapFromBank}
        initialGrade={exam.grade}
        initialSubject={exam.subject}
        existingQuestions={exam.questions}
      />

      <DraftQuestionEditor
        isOpen={editingQuestion !== null}
        question={editingQuestion}
        onClose={() => setEditingQuestionId(null)}
        onSave={handleSaveEditedQuestion}
      />

      <ExamCreatedSuccessModal
        isOpen={savedSuccessExam !== null}
        onClose={() => setSavedSuccessExam(null)}
        exam={savedSuccessExam}
        onViewExam={() => {
          setSavedSuccessExam(null);
          setActiveTab('questions');
        }}
        onEditExam={() => {
          setSavedSuccessExam(null);
        }}
        onGoToSavedLibrary={onGoToSavedLibrary}
        onViewAnswers={() => {
          setSavedSuccessExam(null);
          setActiveTab('answers');
        }}
      />
    </div>
  );
};
