import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Database,
  User as UserIcon,
  Eye,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ChevronRight,
  ChevronDown,
  FileText,
  ShieldCheck,
  Edit3,
  GripVertical,
  Save
} from 'lucide-react';
import type {
  QuestionBankItem,
  QuestionBankFilter,
  ExamQuestion,
  GeneratedExam,
  QuestionType,
  CognitiveLevel
} from '../../types';
import {
  fetchSharedQuestions,
  fetchPersonalQuestions,
  fetchAvailableTaxonomy,
  convertBankQuestionToExamSnapshot,
  type BankTaxonomy
} from '../../services/sharedQuestionBankService';
import { useAuth } from '../../context/AuthContext';
import { QuestionPreviewModal } from '../QuestionPreviewModal';
import { generateMatrixFromQuestions } from '../../services/geminiExamService';
import {
  getGradesForEducationLevel,
  getDefaultGradeForLevel
} from '../../utils/educationLevelHelper';
import { useExamDraftAutosave } from '../../hooks/useExamDraftAutosave';
import { DraftSaveStatusBar } from './DraftSaveStatusBar';
import { DraftQuestionEditor } from './DraftQuestionEditor';
import {
  cloneExamDraft,
  computeTotalScore,
  createDraftQuestionCopy,
  moveQuestion,
  renumberQuestions,
  validateDraftExam,
} from '../../utils/examDraftUtils';
import {
  ensureValidUuid,
  getActiveDraftExamId,
  readLocalDraftBackup,
  readLocalList,
  duplicateExamInStorage
} from '../../services/examStorageService';

interface ManualQuestionPickerViewProps {
  onBackToMethods: () => void;
  onProceedToFinalize: (draftExam: GeneratedExam) => void;
  initialQuestions?: ExamQuestion[];
  /** Mở lại một bản nháp đã lưu (từ thư viện "Bộ đề đã lưu") */
  initialExam?: GeneratedExam | null;
}

/** Tạo khung bản nháp rỗng cho một đề mới của giáo viên đang đăng nhập */
function createEmptyDraft(params: {
  teacherId?: string;
  subject: string;
  grade: string;
  title?: string;
  duration?: number;
}): GeneratedExam {
  const now = new Date().toISOString();
  return {
    id: ensureValidUuid(),
    teacherId: params.teacherId,
    title: params.title || 'Đề kiểm tra định kỳ',
    subject: params.subject,
    grade: params.grade,
    durationMinutes: params.duration ?? 45,
    questionFormat: 'mcq',
    totalQuestions: 0,
    totalScore: 0,
    variantCode: '101',
    questions: [],
    matrix: [],
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

export const ManualQuestionPickerView: React.FC<ManualQuestionPickerViewProps> = ({
  onBackToMethods,
  onProceedToFinalize,
  initialQuestions = [],
  initialExam = null
}) => {
  const { user, profile } = useAuth();
  const allowedGrades = getGradesForEducationLevel(profile?.education_level);
  const defaultGrade = getDefaultGradeForLevel(profile?.education_level);

  // 1. Cấu hình tiêu chí tìm kiếm trong Ngân hàng
  const [bankSource, setBankSource] = useState<'shared' | 'personal'>('shared');
  const [selectedGrade, setSelectedGrade] = useState<string>(initialExam?.grade || defaultGrade);
  const [selectedSubject, setSelectedSubject] = useState<string>(initialExam?.subject || 'Toán học');
  const [selectedBook, setSelectedBook] = useState<string>('all');
  const [selectedChapter, setSelectedChapter] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [keyword, setKeyword] = useState<string>('');

  // Nếu được mở từ thư viện với câu hỏi có sẵn nhưng chưa có exam (luồng AI chuyển sang)
  const bootstrapExam = useMemo<GeneratedExam | null>(() => {
    if (initialExam) return initialExam;
    if (initialQuestions.length > 0) {
      return {
        ...createEmptyDraft({
          teacherId: user?.id,
          subject: selectedSubject,
          grade: selectedGrade,
        }),
        questions: renumberQuestions(initialQuestions),
      };
    }
    const activeId = getActiveDraftExamId(user);
    if (activeId) {
      const backup = readLocalDraftBackup(activeId, user);
      if (backup && backup.status !== 'approved') return backup;
      const list = readLocalList(user);
      const found = list.find((e) => e.id === activeId);
      if (found && found.status !== 'approved') return found;
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Bản nháp + tự động lưu
  const autosave = useExamDraftAutosave(bootstrapExam, {
    user,
    debounceMs: 1200,
    enabled: true,
  });

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editorQuestionId, setEditorQuestionId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'bank' | 'draft'>('bank');

  const draftExam = autosave.exam;
  const draftQuestions = draftExam?.questions || [];

  // 3. Dữ liệu ngân hàng
  const [bankItems, setBankItems] = useState<QuestionBankItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [taxonomy, setTaxonomy] = useState<BankTaxonomy>({
    grades: ['6', '7', '8', '9', '10', '11', '12'],
    subjects: ['Toán học', 'Ngữ văn', 'Khoa học tự nhiên', 'Lịch sử & Địa lí', 'Tiếng Anh'],
    chapters: [],
    topics: [],
    lessons: [],
    textbooks: ['Cánh Diều', 'Kết Nối Tri Thức', 'Chân Trời Sáng Tạo'],
    curriculumStandards: ['GDPT 2018'],
    questionTypes: ['mcq', 'true_false', 'short_answer', 'essay'],
    levels: ['recognition', 'understanding', 'application', 'advanced']
  });

  const [previewingItem, setPreviewingItem] = useState<QuestionBankItem | null>(null);
  const [swappingQuestionId, setSwappingQuestionId] = useState<string | null>(null);

  useEffect(() => {
    if (defaultGrade && (!selectedGrade || !allowedGrades.includes(selectedGrade))) {
      setSelectedGrade(defaultGrade);
    }
  }, [defaultGrade, profile?.education_level]);

  useEffect(() => {
    let isMounted = true;
    fetchAvailableTaxonomy(selectedSubject, selectedGrade, profile?.education_level).then(tax => {
      if (isMounted) setTaxonomy(tax);
    });
    return () => { isMounted = false; };
  }, [selectedSubject, selectedGrade, profile?.education_level]);

  const loadQuestions = async () => {
    setIsLoading(true);
    try {
      const filter: QuestionBankFilter = {
        grade: selectedGrade,
        subject: selectedSubject,
        educationLevel: profile?.education_level || undefined,
        allowedGrades: allowedGrades.length > 0 ? allowedGrades : undefined,
        questionType: selectedType !== 'all' ? (selectedType as QuestionType) : undefined,
        level: selectedLevel !== 'all' ? (selectedLevel as CognitiveLevel) : undefined,
        textbook: selectedBook !== 'all' ? selectedBook : undefined,
        chapter: selectedChapter !== 'all' ? selectedChapter : undefined,
        searchQuery: keyword.trim() || undefined,
        pageSize: 40
      };

      if (bankSource === 'shared') {
        const res = await fetchSharedQuestions(filter);
        setBankItems(res.items);
      } else {
        if (!user) {
          setBankItems([]);
        } else {
          const res = await fetchPersonalQuestions(user, filter);
          setBankItems(res.items);
        }
      }
    } catch (err: any) {
      console.warn('Lỗi tải câu hỏi:', err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadQuestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankSource, selectedGrade, selectedSubject, selectedBook, selectedChapter, selectedType, selectedLevel, profile?.education_level]);

  const draftQuestionIds = useMemo(() => {
    const set = new Set<string>();
    draftQuestions.forEach(q => {
      if (q.originalQuestionId) set.add(q.originalQuestionId);
      set.add(q.id);
    });
    return set;
  }, [draftQuestions]);

  /* ------------------------------------------------------------------ */
  /* Thao tác trên bản nháp                                             */
  /* ------------------------------------------------------------------ */

  /**
   * Áp dụng thay đổi lên bản nháp. Nếu chưa có bản nháp (chưa thêm câu hỏi),
   * tạo khung mới rồi áp dụng.
   */
  const mutateDraft = (mutator: (exam: GeneratedExam) => GeneratedExam) => {
    if (autosave.exam) {
      autosave.updateDraft(mutator);
      return;
    }

    const scaffold = createEmptyDraft({
      teacherId: user?.id,
      subject: selectedSubject,
      grade: selectedGrade,
    });
    autosave.replaceDraft(mutator(scaffold), { markDirty: true });
  };

  const handleAddQuestion = (item: QuestionBankItem) => {
    const snapshot = convertBankQuestionToExamSnapshot(
      item,
      draftQuestions.length + 1,
      item.isShared ? 'shared_bank' : 'personal_bank'
    );
    // Bản sao độc lập: chuyển snapshot thành câu hỏi riêng của đề
    const copy = createDraftQuestionCopy(
      {
        type: snapshot.type,
        level: snapshot.level,
        questionText: snapshot.questionText,
        options: snapshot.options ? [...snapshot.options] : undefined,
        subQuestions: snapshot.subQuestions ? JSON.parse(JSON.stringify(snapshot.subQuestions)) : undefined,
        correctAnswer: snapshot.correctAnswer,
        solutionExplanation: snapshot.solutionExplanation,
        answerRubric: snapshot.answerRubric ? JSON.parse(JSON.stringify(snapshot.answerRubric)) : undefined,
        points: snapshot.points,
        lessonPlanReference: snapshot.lessonPlanReference,
        isApproved: snapshot.isApproved,
        originalQuestionId: snapshot.originalQuestionId,
        source: snapshot.source,
        snapshotCreatedAt: snapshot.snapshotCreatedAt,
      },
      draftQuestions.length + 1
    );

    mutateDraft((exam) => ({
      ...exam,
      subject: exam.subject || item.subject,
      grade: exam.grade || item.grade,
      title:
        exam.questions.length === 0 && exam.title === 'Đề kiểm tra định kỳ'
          ? `${item.subject} ${item.grade} - Đề kiểm tra định kỳ`
          : exam.title,
      questions: renumberQuestions([...exam.questions, copy]),
    }));
    setNotice(`Đã thêm 1 câu hỏi vào bản nháp (đã sao chép độc lập).`);
  };

  const handleSwapQuestion = (replacement: QuestionBankItem) => {
    if (!swappingQuestionId) return;

    const target = draftQuestions.find(q => q.id === swappingQuestionId);
    if (!target) return;

    const snapshot = convertBankQuestionToExamSnapshot(
      replacement,
      target.questionNumber,
      replacement.isShared ? 'shared_bank' : 'personal_bank'
    );

    const copy = createDraftQuestionCopy(
      {
        type: snapshot.type,
        level: snapshot.level,
        questionText: snapshot.questionText,
        options: snapshot.options ? [...snapshot.options] : undefined,
        subQuestions: snapshot.subQuestions ? JSON.parse(JSON.stringify(snapshot.subQuestions)) : undefined,
        correctAnswer: snapshot.correctAnswer,
        solutionExplanation: snapshot.solutionExplanation,
        answerRubric: snapshot.answerRubric ? JSON.parse(JSON.stringify(snapshot.answerRubric)) : undefined,
        points: target.points, // Giữ nguyên điểm đã chỉnh
        lessonPlanReference: snapshot.lessonPlanReference,
        isApproved: snapshot.isApproved,
        originalQuestionId: snapshot.originalQuestionId,
        source: snapshot.source,
        snapshotCreatedAt: snapshot.snapshotCreatedAt,
      },
      target.questionNumber
    );

    mutateDraft((exam) => ({
      ...exam,
      questions: exam.questions.map(q => (q.id === swappingQuestionId ? copy : q)),
    }));
    setSwappingQuestionId(null);
    setNotice('Đã thay thế câu hỏi trong bản nháp.');
  };

  const handleRemoveQuestion = (id: string) => {
    mutateDraft((exam) => ({
      ...exam,
      questions: renumberQuestions(exam.questions.filter(q => q.id !== id)),
    }));
    setConfirmDeleteId(null);
    setNotice('Đã xóa câu hỏi khỏi bản nháp.');
  };

  const handleMoveQuestion = (index: number, direction: 'up' | 'down') => {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === draftQuestions.length - 1)) {
      return;
    }
    const target = direction === 'up' ? index - 1 : index + 1;
    mutateDraft((exam) => ({
      ...exam,
      questions: moveQuestion(exam.questions, index, target),
    }));
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    mutateDraft((exam) => ({
      ...exam,
      questions: moveQuestion(exam.questions, fromIndex, toIndex),
    }));
  };

  const handleUpdatePoints = (id: string, newPoints: number) => {
    const safe = Number.isFinite(newPoints) ? Math.max(0.25, newPoints) : 1;
    mutateDraft((exam) => ({
      ...exam,
      questions: exam.questions.map(q => (q.id === id ? { ...q, points: safe } : q)),
    }));
  };

  const handleSaveEditedQuestion = (updated: ExamQuestion) => {
    mutateDraft((exam) => ({
      ...exam,
      questions: exam.questions.map(q => (q.id === updated.id ? updated : q)),
    }));
    setEditorQuestionId(null);
    setNotice(`Đã cập nhật câu ${updated.questionNumber} trong bản nháp.`);
  };

  const handleTitleChange = (title: string) => {
    mutateDraft((exam) => ({ ...exam, title }));
  };

  const handleDurationChange = (duration: number) => {
    const safe = Number.isFinite(duration) ? Math.min(180, Math.max(5, duration)) : 45;
    mutateDraft((exam) => ({ ...exam, durationMinutes: safe }));
  };

  const handleAddNewCustomQuestion = () => {
    const newQ: ExamQuestion = {
      id: `draft-q-${ensureValidUuid()}`,
      questionNumber: draftQuestions.length + 1,
      type: 'mcq',
      level: 'recognition',
      questionText: 'Nhập nội dung câu hỏi mới tại đây...',
      options: ['A. Phương án 1', 'B. Phương án 2', 'C. Phương án 3', 'D. Phương án 4'],
      correctAnswer: 'A',
      solutionExplanation: '',
      lessonPlanReference: 'Tự biên soạn',
      points: 1.0,
      source: 'personal_bank',
      snapshotCreatedAt: new Date().toISOString(),
    };
    mutateDraft((exam) => ({
      ...exam,
      questions: renumberQuestions([...exam.questions, newQ]),
    }));
    setEditorQuestionId(newQ.id);
    setNotice('Đã thêm 1 câu hỏi mới vào bản nháp. Vui lòng chỉnh sửa nội dung.');
  };

  const handleDuplicateCurrentExam = async () => {
    if (!draftExam) return;
    const res = await duplicateExamInStorage(draftExam, user);
    if (res.success && res.exam) {
      autosave.replaceDraft(res.exam, { markDirty: true });
      setNotice(`Đã tạo bản sao "${res.exam.title}" để tiếp tục chỉnh sửa độc lập.`);
    }
  };

  /* ------------------------------------------------------------------ */
  /* Thống kê                                                           */
  /* ------------------------------------------------------------------ */
  const totalScore = useMemo(() => computeTotalScore(draftQuestions), [draftQuestions]);

  const typeDistribution = useMemo(() => {
    const dist = { mcq: 0, true_false: 0, short_answer: 0, essay: 0 };
    draftQuestions.forEach(q => {
      if (dist[q.type as keyof typeof dist] !== undefined) {
        dist[q.type as keyof typeof dist]++;
      }
    });
    return dist;
  }, [draftQuestions]);

  const levelDistribution = useMemo(() => {
    const dist = { recognition: 0, understanding: 0, application: 0, advanced: 0 };
    draftQuestions.forEach(q => {
      if (dist[q.level as keyof typeof dist] !== undefined) {
        dist[q.level as keyof typeof dist]++;
      }
    });
    return dist;
  }, [draftQuestions]);

  const draftWarnings = useMemo(() => {
    if (!draftExam) return [];
    return validateDraftExam(draftExam).slice(0, 5);
  }, [draftExam]);

  /* ------------------------------------------------------------------ */
  /* Cảnh báo khi rời trang với thay đổi chưa lưu                        */
  /* ------------------------------------------------------------------ */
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
  /* Hoàn thiện & chuyển sang bước tạo đề                                */
  /* ------------------------------------------------------------------ */
  const handleProceed = async () => {
    if (!draftExam) {
      alert('Vui lòng chọn ít nhất 1 câu hỏi vào đề kiểm tra trước khi hoàn thiện!');
      return;
    }
    if (draftExam.questions.length === 0) {
      alert('Vui lòng chọn ít nhất 1 câu hỏi vào đề kiểm tra trước khi hoàn thiện!');
      return;
    }

    const saved = await autosave.saveNow({ status: 'draft' });
    if (!saved.success) {
      // Vẫn cho đi tiếp nhưng cảnh báo chưa đồng bộ
      console.warn('Bản nháp chưa đồng bộ lên máy chủ:', saved.error);
    }

    const current = autosave.exam;
    if (!current) return;

    const matrix = generateMatrixFromQuestions(current.questions, current.title);
    const draftForNext: GeneratedExam = {
      ...cloneExamDraft(current),
      matrix,
      totalQuestions: current.questions.length,
      totalScore,
      questionFormat:
        typeDistribution.essay > 0 && typeDistribution.mcq > 0
          ? 'hybrid'
          : typeDistribution.essay > 0
          ? 'essay'
          : 'mcq',
      status: 'draft',
    };

    onProceedToFinalize(draftForNext);
  };

  const editorQuestion = draftQuestions.find(q => q.id === editorQuestionId) || null;

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header thanh điều hướng */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <button
            type="button"
            onClick={onBackToMethods}
            className="text-xs text-textSecondary hover:text-primary flex items-center gap-1 font-semibold mb-1 transition"
          >
            ← Quay lại
          </button>
          <h2 className="text-base font-bold text-textPrimary">
            Tự chọn câu hỏi từ Ngân hàng
          </h2>
          <p className="text-xs text-textSecondary mt-0.5">
            Câu hỏi được sao chép vào đề cá nhân. Chỉnh sửa ở đây không làm thay đổi ngân hàng gốc.
          </p>
        </div>

        <button
          type="button"
          onClick={handleProceed}
          disabled={draftQuestions.length === 0}
          className="h-10 inline-flex items-center gap-2 px-4 rounded-xl bg-primary hover:bg-primary-hover disabled:bg-slate-300 text-white text-xs sm:text-[13px] font-semibold shadow-xs transition active:scale-95 shrink-0"
        >
          <span>Hoàn thiện và tạo đề ({draftQuestions.length} câu)</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Trạng thái tự động lưu */}
      <DraftSaveStatusBar
        state={autosave.state}
        lastSavedAt={autosave.lastSavedAt}
        errorMessage={autosave.errorMessage}
        conflict={autosave.conflict}
        localBackup={autosave.localBackup}
        onSaveNow={() => { void autosave.saveNow(); }}
        onResolveRemote={autosave.resolveConflictWithRemote}
        onResolveMine={() => { void autosave.resolveConflictWithMine(); }}
        onSaveAsCopy={() => { void autosave.resolveConflictAsNewCopy(); }}
        onApplyLocalBackup={autosave.applyLocalBackup}
        onDismissLocalBackup={autosave.dismissLocalBackup}
      />

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] font-bold">
            Đóng
          </button>
        </div>
      )}

      {/* Mobile Tab Switcher (< lg) để chuyển đổi nhanh giữa Ngân hàng và Bản nháp */}
      <div className="lg:hidden flex items-center rounded-xl bg-slate-100 p-1 border border-border">
        <button
          type="button"
          onClick={() => setMobileTab('bank')}
          className={`flex-1 min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition active:scale-95 ${
            mobileTab === 'bank'
              ? 'bg-surface text-primary shadow-xs'
              : 'text-textSecondary hover:text-textPrimary'
          }`}
        >
          <Database className="h-3.5 w-3.5" />
          <span>Ngân hàng câu hỏi</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('draft')}
          className={`flex-1 min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition active:scale-95 ${
            mobileTab === 'draft'
              ? 'bg-surface text-primary shadow-xs'
              : 'text-textSecondary hover:text-textPrimary'
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          <span>Bản nháp ({draftQuestions.length} câu • {totalScore}đ)</span>
        </button>
      </div>

      {/* Bố cục 2 Cột */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* ==================== CỘT TRÁI: NGÂN HÀNG (58%) ==================== */}
        <div className={`lg:col-span-7 min-w-0 space-y-4 ${mobileTab === 'bank' ? 'block' : 'hidden lg:block'}`}>
          <div className="rounded-2xl border border-border bg-surface p-4 shadow-xs space-y-3.5">
            {/* Nguồn dữ liệu */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-xs font-bold text-slate-700">Nguồn câu hỏi:</span>
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1 h-9">
                  <button
                    type="button"
                    onClick={() => setBankSource('shared')}
                    className={`h-7 px-3 rounded-lg text-xs font-bold transition inline-flex items-center gap-1.5 ${
                      bankSource === 'shared'
                        ? 'bg-surface text-primary shadow-xs border border-primary/20'
                        : 'text-textSecondary hover:text-textPrimary'
                    }`}
                  >
                    <Database className="h-3.5 w-3.5 text-primary" />
                    <span>Dùng chung</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBankSource('personal')}
                    className={`h-7 px-3 rounded-lg text-xs font-bold transition inline-flex items-center gap-1.5 ${
                      bankSource === 'personal'
                        ? 'bg-surface text-primary shadow-xs border border-primary/20'
                        : 'text-textSecondary hover:text-textPrimary'
                    }`}
                  >
                    <UserIcon className="h-3.5 w-3.5 text-primary" />
                    <span>Cá nhân</span>
                  </button>
                </div>
              </div>

              {bankSource === 'shared' ? (
                <span className="h-7 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Đã kiểm duyệt &amp; Đang công bố</span>
                </span>
              ) : (
                <span className="h-7 text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full border border-slate-200 inline-flex items-center gap-1">
                  <span>Kho riêng giáo viên</span>
                </span>
              )}
            </div>

            {/* 6 Bộ lọc chuẩn UI: 2 hàng x 3 cột trên desktop, không dồn hàng, không che chữ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs">
              <div className="min-w-0">
                <label className="text-xs font-semibold text-textSecondary block mb-1">Môn học</label>
                <div className="relative">
                  <select
                    value={selectedSubject}
                    onChange={e => setSelectedSubject(e.target.value)}
                    className="w-full h-9.5 sm:h-10 pl-3 pr-8 rounded-xl border border-border bg-surface text-xs sm:text-[13px] font-medium text-textPrimary appearance-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition truncate"
                  >
                    {taxonomy.subjects.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0">
                <label className="text-xs font-semibold text-textSecondary block mb-1">Khối lớp</label>
                <div className="relative">
                  <select
                    value={selectedGrade}
                    onChange={e => setSelectedGrade(e.target.value)}
                    className="w-full h-9.5 sm:h-10 pl-3 pr-8 rounded-xl border border-border bg-surface text-xs sm:text-[13px] font-medium text-textPrimary appearance-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition truncate"
                  >
                    {(allowedGrades.length > 0 ? allowedGrades : taxonomy.grades).map(g => (
                      <option key={g} value={g}>Lớp {g}</option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0">
                <label className="text-xs font-semibold text-textSecondary block mb-1">Bộ sách</label>
                <div className="relative">
                  <select
                    value={selectedBook}
                    onChange={e => setSelectedBook(e.target.value)}
                    className="w-full h-9.5 sm:h-10 pl-3 pr-8 rounded-xl border border-border bg-surface text-xs sm:text-[13px] font-medium text-textPrimary appearance-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition truncate"
                  >
                    <option value="all">Tất cả bộ sách</option>
                    {(taxonomy.textbooks || []).map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0">
                <label className="text-xs font-semibold text-textSecondary block mb-1">Chương / Chủ đề</label>
                <div className="relative">
                  <select
                    value={selectedChapter}
                    onChange={e => setSelectedChapter(e.target.value)}
                    className="w-full h-9.5 sm:h-10 pl-3 pr-8 rounded-xl border border-border bg-surface text-xs sm:text-[13px] font-medium text-textPrimary appearance-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition truncate"
                  >
                    <option value="all">Tất cả chương</option>
                    {(taxonomy.chapters || []).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0">
                <label className="text-xs font-semibold text-textSecondary block mb-1">Dạng câu</label>
                <div className="relative">
                  <select
                    value={selectedType}
                    onChange={e => setSelectedType(e.target.value)}
                    className="w-full h-9.5 sm:h-10 pl-3 pr-8 rounded-xl border border-border bg-surface text-xs sm:text-[13px] font-medium text-textPrimary appearance-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition truncate"
                  >
                    <option value="all">Tất cả dạng câu</option>
                    <option value="mcq">Trắc nghiệm (MCQ)</option>
                    <option value="true_false">Đúng / Sai</option>
                    <option value="short_answer">Trả lời ngắn</option>
                    <option value="essay">Tự luận có Rubric</option>
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <div className="min-w-0">
                <label className="text-xs font-semibold text-textSecondary block mb-1">Mức độ nhận thức</label>
                <div className="relative">
                  <select
                    value={selectedLevel}
                    onChange={e => setSelectedLevel(e.target.value)}
                    className="w-full h-9.5 sm:h-10 pl-3 pr-8 rounded-xl border border-border bg-surface text-xs sm:text-[13px] font-medium text-textPrimary appearance-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition truncate"
                  >
                    <option value="all">Tất cả mức độ</option>
                    <option value="recognition">Nhận biết</option>
                    <option value="understanding">Thông hiểu</option>
                    <option value="application">Vận dụng</option>
                    <option value="advanced">Vận dụng cao</option>
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Thanh tìm kiếm: Cùng chiều cao 38-40px, bố cục flex cân đối */}
            <div className="flex items-center gap-2 pt-1">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-textSecondary pointer-events-none" />
                <input
                  type="text"
                  placeholder="Tìm kiếm từ khóa câu hỏi, bài học..."
                  value={keyword}
                  onChange={e => setKeyword(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && loadQuestions()}
                  className="w-full h-9.5 sm:h-10 pl-9 pr-3 rounded-xl border border-border bg-surface text-xs sm:text-[13px] placeholder:text-textSecondary/60 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
                />
              </div>
              <button
                type="button"
                onClick={loadQuestions}
                className="h-9.5 sm:h-10 px-4 sm:px-5 bg-primary text-white text-xs sm:text-[13px] font-semibold rounded-xl hover:bg-primary-hover active:scale-95 transition shrink-0 inline-flex items-center gap-1.5 shadow-xs"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Tìm kiếm</span>
              </button>
            </div>
          </div>

          {swappingQuestionId && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-center justify-between animate-in fade-in">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-amber-600 animate-spin" />
                <span>Đang ở chế độ <strong>Thay câu hỏi</strong>. Chọn một câu hỏi từ danh sách bên dưới để thay thế.</span>
              </div>
              <button
                type="button"
                onClick={() => setSwappingQuestionId(null)}
                className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-amber-900 font-semibold text-[11px]"
              >
                Hủy thay
              </button>
            </div>
          )}

          <div className="space-y-3">
            {isLoading ? (
              <div className="rounded-2xl border border-border bg-surface p-12 text-center space-y-3">
                <RefreshCw className="h-6 w-6 text-primary animate-spin mx-auto" />
                <p className="text-xs text-textSecondary">Đang tải danh sách câu hỏi từ ngân hàng...</p>
              </div>
            ) : bankItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-slate-50/70 p-10 text-center space-y-2">
                <Database className="h-8 w-8 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-700">Không tìm thấy câu hỏi phù hợp với bộ lọc</p>
                <p className="text-[11px] text-textSecondary max-w-sm mx-auto">
                  Vui lòng thử mở rộng mức độ, chọn khối lớp khác hoặc chuyển sang Ngân hàng cá nhân.
                </p>
              </div>
            ) : (
              bankItems.map(item => {
                const isSelected = draftQuestionIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border transition-all p-3.5 sm:p-4 space-y-2.5 bg-surface ${
                      isSelected ? 'border-primary/50 bg-primary-light/5 shadow-2xs' : 'border-border hover:border-slate-300 shadow-2xs'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                          item.questionType === 'mcq' ? 'bg-blue-100 text-blue-800'
                            : item.questionType === 'true_false' ? 'bg-amber-100 text-amber-800'
                            : item.questionType === 'short_answer' ? 'bg-purple-100 text-purple-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {item.questionType === 'mcq' ? 'Trắc nghiệm'
                            : item.questionType === 'true_false' ? 'Đúng / Sai'
                            : item.questionType === 'short_answer' ? 'Trả lời ngắn'
                            : 'Tự luận + Rubric'}
                        </span>

                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700">
                          {item.level === 'recognition' ? 'Nhận biết'
                            : item.level === 'understanding' ? 'Thông hiểu'
                            : item.level === 'application' ? 'Vận dụng' : 'Vận dụng cao'}
                        </span>

                        <span className="text-xs text-textSecondary truncate max-w-[200px] sm:max-w-xs">
                          {item.topic} {item.lesson ? `• ${item.lesson}` : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-primary">{item.points || 1.0}đ</span>
                        {item.isShared && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 flex items-center gap-1">
                            <ShieldCheck className="h-3 w-3" />
                            <span>EduFlow</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-xs sm:text-[13px] text-textPrimary leading-relaxed">
                      {item.questionText}
                    </div>

                    {item.questionType === 'mcq' && item.options && item.options.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-xs text-slate-700 bg-slate-50/70 p-2.5 rounded-xl border border-slate-100">
                        {item.options.slice(0, 4).map((opt, oIdx) => (
                          <div key={oIdx} className="truncate">
                            {opt}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewingItem(item)}
                        className="h-8.5 px-2.5 inline-flex items-center gap-1.5 text-textSecondary hover:text-primary font-semibold transition rounded-lg hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Xem trước &amp; Rubric</span>
                      </button>

                      {swappingQuestionId ? (
                        <button
                          type="button"
                          onClick={() => handleSwapQuestion(item)}
                          className="h-8.5 inline-flex items-center gap-1.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold transition shadow-xs"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Chọn câu này để thay</span>
                        </button>
                      ) : isSelected ? (
                        <span className="h-8.5 inline-flex items-center gap-1.5 text-emerald-700 font-bold bg-emerald-50 px-3 rounded-lg border border-emerald-200">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Đã có trong đề</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddQuestion(item)}
                          className="h-8.5 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition shadow-xs active:scale-95"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Thêm vào đề</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ==================== CỘT PHẢI: BẢN NHÁP (42%) ==================== */}
        <div className={`lg:col-span-5 min-w-0 space-y-4 ${mobileTab === 'draft' ? 'block' : 'hidden lg:block'}`}>
          <div className="sticky top-20 rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-textPrimary">Bản nháp đề kiểm tra</h3>
                </div>
                <p className="text-[11px] text-textSecondary">Kéo-thả hoặc dùng mũi tên để đổi thứ tự</p>
              </div>

              <div className="text-right">
                <span className="text-xs font-bold text-slate-500">Tổng điểm: </span>
                <span className={`text-base font-extrabold ${totalScore === 10 ? 'text-emerald-600' : 'text-primary'}`}>
                  {totalScore}đ
                </span>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="text-xs font-semibold text-textSecondary block mb-1">Tên bài kiểm tra</label>
                <input
                  type="text"
                  value={draftExam?.title || 'Đề kiểm tra định kỳ'}
                  onChange={e => handleTitleChange(e.target.value)}
                  className="w-full h-9.5 sm:h-10 px-3 rounded-xl border border-border bg-surface text-xs sm:text-[13px] font-medium text-textPrimary focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
                />
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <label className="text-xs font-semibold text-textSecondary block mb-1">Thời gian làm bài</label>
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-textSecondary" />
                    <input
                      type="number"
                      min={5}
                      max={180}
                      value={draftExam?.durationMinutes ?? 45}
                      onChange={e => handleDurationChange(Number(e.target.value))}
                      className="w-20 h-9.5 px-2.5 rounded-xl border border-border bg-surface text-xs font-bold text-center focus:outline-none focus:border-primary"
                    />
                    <span className="text-xs text-textSecondary font-medium">phút</span>
                  </div>
                </div>

                <div className="flex-1 text-right">
                  <label className="text-xs font-semibold text-textSecondary block mb-1">Tổng số câu</label>
                  <span className="text-sm font-bold text-textPrimary">{draftQuestions.length} câu</span>
                </div>
              </div>
            </div>

            {/* Thống kê quét ngang tinh gọn: Tiết kiệm không gian dọc */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs space-y-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-slate-700 shrink-0 text-xs">Dạng câu:</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">TN: <strong className="ml-1 text-primary">{typeDistribution.mcq}</strong></span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">Đ/S: <strong className="ml-1 text-primary">{typeDistribution.true_false}</strong></span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">Ngắn: <strong className="ml-1 text-primary">{typeDistribution.short_answer}</strong></span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">Tự luận: <strong className="ml-1 text-primary">{typeDistribution.essay}</strong></span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-slate-200/60">
                <span className="font-bold text-slate-700 shrink-0 text-xs">Mức độ:</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">NB: <strong className="ml-1 text-slate-900">{levelDistribution.recognition}</strong></span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">TH: <strong className="ml-1 text-slate-900">{levelDistribution.understanding}</strong></span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">VD: <strong className="ml-1 text-slate-900">{levelDistribution.application}</strong></span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[11px]">VDC: <strong className="ml-1 text-slate-900">{levelDistribution.advanced}</strong></span>
              </div>
            </div>

            {draftWarnings.length > 0 && (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/90 text-xs text-amber-900 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-amber-800">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Cảnh báo chất lượng bản nháp ({draftWarnings.length}):</span>
                </div>
                <ul className="list-disc pl-5 text-[11px] space-y-0.5 text-amber-800">
                  {draftWarnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Thông báo nếu đề đã hoàn thiện */}
            {draftExam?.status === 'approved' && (
              <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 text-xs text-emerald-900 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Đề này đã được hoàn thiện (v{draftExam.revision || 1})</span>
                </div>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  Để giữ nguyên đề đã xác nhận, Thầy/Cô có thể tạo bản sao độc lập trước khi chỉnh sửa.
                </p>
                <button
                  type="button"
                  onClick={handleDuplicateCurrentExam}
                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] transition shadow-xs"
                >
                  Tạo bản sao để chỉnh sửa
                </button>
              </div>
            )}

            {/* Thanh tiêu đề danh sách câu hỏi & Thêm câu hỏi tự soạn */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-bold text-slate-700 uppercase">
                Câu hỏi trong đề ({draftQuestions.length})
              </span>
              <button
                type="button"
                onClick={handleAddNewCustomQuestion}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:text-primary-hover px-2.5 py-1 rounded-lg border border-primary/20 bg-primary/5 hover:bg-primary/10 transition"
              >
                <Plus className="h-3 w-3" />
                <span>+ Thêm câu hỏi mới</span>
              </button>
            </div>

            {/* Danh sách câu hỏi trong bản nháp */}
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {draftQuestions.length === 0 ? (
                <div className="p-6 text-center border-2 border-dashed border-border rounded-xl text-textSecondary text-xs space-y-1">
                  <p>Bản nháp hiện đang trống.</p>
                  <p className="text-[11px]">Nhấp <strong>"Thêm vào đề"</strong> ở danh sách bên trái để đưa câu hỏi vào đây.</p>
                </div>
              ) : (
                draftQuestions.map((q, idx) => (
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
                    className={`p-3 rounded-xl border bg-slate-50/50 hover:bg-white transition space-y-2 cursor-grab active:cursor-grabbing ${
                      dragOverIndex === idx && dragIndex !== idx
                        ? 'border-primary ring-2 ring-primary/20'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary text-white text-[11px] font-bold shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-[10px] font-bold text-slate-600 uppercase truncate">
                          {q.type} • {q.level}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMoveQuestion(idx, 'up')}
                          disabled={idx === 0}
                          className="h-7 w-7 rounded-lg hover:bg-slate-200 disabled:opacity-30 text-slate-600 inline-flex items-center justify-center transition"
                          title="Lên trên"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveQuestion(idx, 'down')}
                          disabled={idx === draftQuestions.length - 1}
                          className="h-7 w-7 rounded-lg hover:bg-slate-200 disabled:opacity-30 text-slate-600 inline-flex items-center justify-center transition"
                          title="Xuống dưới"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditorQuestionId(q.id)}
                          className="h-7 w-7 rounded-lg hover:bg-primary/10 text-primary inline-flex items-center justify-center transition"
                          title="Sửa câu hỏi trong bản nháp"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSwappingQuestionId(q.id)}
                          className="h-7 px-2 rounded-lg text-[10px] font-semibold bg-amber-100 text-amber-800 hover:bg-amber-200 transition inline-flex items-center"
                          title="Thay thế bằng câu khác từ ngân hàng"
                        >
                          Thay
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(q.id)}
                          className="h-7 w-7 rounded-lg hover:bg-red-100 text-red-600 inline-flex items-center justify-center transition"
                          title="Bỏ câu này"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-textPrimary line-clamp-2">
                      {q.questionText}
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-textSecondary pt-1 border-t border-slate-100">
                      <span>Điểm:</span>
                      <input
                        type="number"
                        step={0.25}
                        min={0.25}
                        max={10}
                        value={q.points}
                        onChange={e => handleUpdatePoints(q.id, Number(e.target.value))}
                        className="w-16 h-7 px-1.5 rounded-lg border border-border text-center font-bold text-xs bg-white"
                      />
                    </div>

                    {confirmDeleteId === q.id && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-800 flex items-center justify-between gap-2">
                        <span>Xóa câu {idx + 1} khỏi bản nháp?</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleRemoveQuestion(q.id)}
                            className="rounded bg-rose-600 px-2 py-0.5 font-bold text-white"
                          >
                            Xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-rose-300 bg-white px-2 py-0.5 font-semibold"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => { void autosave.saveNow(); }}
                disabled={!draftExam || autosave.state === 'saving'}
                className="h-10.5 px-4 rounded-xl border border-border bg-surface hover:bg-slate-50 disabled:opacity-50 text-xs font-bold text-slate-700 shrink-0 inline-flex items-center justify-center gap-1.5 shadow-xs transition"
                title="Lưu ngay lên CSDL"
              >
                <Save className="h-4 w-4 text-slate-500" />
                <span>Lưu</span>
              </button>

              <button
                type="button"
                onClick={handleProceed}
                disabled={draftQuestions.length === 0}
                className="h-10.5 flex-1 inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-primary hover:bg-primary-hover disabled:bg-slate-300 text-white text-xs sm:text-[13px] font-bold shadow-xs transition active:scale-98"
              >
                <span>Hoàn thiện và tạo đề ({draftQuestions.length} câu)</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <QuestionPreviewModal
        isOpen={previewingItem !== null}
        onClose={() => setPreviewingItem(null)}
        question={previewingItem}
        isAlreadySelected={previewingItem ? draftQuestionIds.has(previewingItem.id) : false}
        onSelectForExam={(q) => {
          handleAddQuestion(q);
          setPreviewingItem(null);
        }}
      />

      <DraftQuestionEditor
        isOpen={editorQuestion !== null}
        question={editorQuestion}
        onClose={() => setEditorQuestionId(null)}
        onSave={handleSaveEditedQuestion}
      />

      {/* Nút nổi truy cập nhanh bản nháp trên mobile khi đang duyệt Ngân hàng */}
      {mobileTab === 'bank' && draftQuestions.length > 0 && (
        <div className="lg:hidden fixed bottom-4 right-4 z-40 animate-in fade-in slide-in-from-bottom-2">
          <button
            type="button"
            onClick={() => setMobileTab('draft')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-primary text-white text-xs font-bold shadow-lg hover:bg-primary-hover transition active:scale-95"
          >
            <FileText className="h-4 w-4" />
            <span>Bản nháp: {draftQuestions.length} câu ({totalScore}đ)</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
