import React, { useState, useEffect, useRef } from 'react';
import {
  CheckCircle2,
  Sparkles,
  FileCheck2,
  BookOpen
} from 'lucide-react';
import type {
  ExamModuleSection,
  GeneratedExam,
  NavTab
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  getSavedExamsFromStorage,
  getActiveDraftExamId,
  setActiveDraftExamId,
  clearActiveDraftExamId,
  readLocalDraftBackup,
  readLocalList,
} from '../services/examStorageService';
import { QuestionBankManager } from './QuestionBankManager';
import { fetchQuestionBank } from '../services/questionBankService';
import { ManualQuestionPickerView } from './exam-creator/ManualQuestionPickerView';
import { AILessonPlanWorkflowView } from './exam-creator/AILessonPlanWorkflowView';
import { FinalizeExamUnifiedView } from './exam-creator/FinalizeExamUnifiedView';
import { SavedExamsLibrary } from './exam-creator/SavedExamsLibrary';
import {
  SmartAssessmentView,
  type IncomingAssessmentSourceSelection,
} from './exam-creator/SmartAssessmentView';
import { ExamPracticeLibraryView } from './ExamPracticeLibraryView';

export type ExamHubArea = 'practice_bank' | 'create_manual' | 'ai_lesson_plan';

interface ExamGradingViewProps {
  initialArea?: ExamHubArea | ExamModuleSection | NavTab;
  onNavigate?: (tab: NavTab) => void;
  onSelectExamForGrading?: (exam: { title: string; subject: string }) => void;
  incomingAssessmentSource?: IncomingAssessmentSourceSelection | null;
  onConsumeIncomingAssessmentSource?: () => void;
}

export const ExamGradingView: React.FC<ExamGradingViewProps> = ({
  initialArea,
  onNavigate,
  onSelectExamForGrading,
  incomingAssessmentSource,
  onConsumeIncomingAssessmentSource,
}) => {
  const { user } = useAuth();

  // Xác định khu vực chức năng chính theo 3 khu vực chuẩn hóa
  const [activeArea, setActiveArea] = useState<ExamHubArea>(() => {
    if (initialArea === 'exam_practice' || initialArea === 'practice_bank') return 'practice_bank';
    if (initialArea === 'ai_exam_creator' || initialArea === 'ai_lesson_plan') return 'ai_lesson_plan';
    return 'create_manual';
  });

  // Chế độ con trong Khu vực B
  const [manualSubMode, setManualSubMode] = useState<'picker' | 'saved_exams' | 'question_bank' | 'finalize'>('picker');
  const [manualDraftExam, setManualDraftExam] = useState<GeneratedExam | null>(() => {
    const activeId = getActiveDraftExamId(user);
    if (activeId) {
      const backup = readLocalDraftBackup(activeId, user);
      if (backup && backup.status !== 'approved') return backup;
      const list = readLocalList(user);
      const found = list.find((e) => e.id === activeId);
      if (found && found.status !== 'approved') return found;
    }
    return null;
  });

  // Chế độ con trong Khu vực C (AI)
  const [aiDraftExam, setAiDraftExam] = useState<GeneratedExam | null>(null);
  const [aiIsFinalizing, setAiIsFinalizing] = useState<boolean>(false);
  const [aiSubMode, setAiSubMode] = useState<'smart_hybrid' | 'v1_lesson_plan'>('smart_hybrid');

  // null = chưa tải được (lỗi kết nối); không hiển thị số giả.
  const [bankQuestionsCount, setBankQuestionsCount] = useState<number | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Danh sách bộ đề cá nhân đã lưu
  const [savedExamsList, setSavedExamsList] = useState<GeneratedExam[]>([]);
  const [isLoadingSaved, setIsLoadingSaved] = useState<boolean>(false);

  // Đảm bảo chỉ áp dụng initialArea một lần cho mỗi giá trị thay đổi
  const lastInitialAreaRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!initialArea) return;
    if (lastInitialAreaRef.current === initialArea) return;
    lastInitialAreaRef.current = initialArea as string;

    if (initialArea === 'exam_practice' || initialArea === 'practice_bank') {
      setActiveArea('practice_bank');
    } else if (initialArea === 'ai_exam_creator' || initialArea === 'ai_lesson_plan') {
      setActiveArea('ai_lesson_plan');
    } else if (initialArea === 'saved_exams') {
      setActiveArea('create_manual');
      setManualSubMode('saved_exams');
    } else if (initialArea === 'question_bank') {
      setActiveArea('create_manual');
      setManualSubMode('question_bank');
    } else {
      setActiveArea('create_manual');
    }
  }, [initialArea]);

  useEffect(() => {
    if (!manualDraftExam && user) {
      const activeId = getActiveDraftExamId(user);
      if (activeId) {
        const backup = readLocalDraftBackup(activeId, user);
        if (backup && backup.status !== 'approved') {
          setManualDraftExam(backup);
        } else {
          getSavedExamsFromStorage(user).then((list) => {
            const found = list.find((e) => e.id === activeId);
            if (found && found.status !== 'approved') {
              setManualDraftExam(found);
            }
          });
        }
      }
    }
    loadSavedExams();
    loadBankStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const loadBankStats = async () => {
    try {
      const qList = await fetchQuestionBank(user);
      setBankQuestionsCount(qList.length);
    } catch (_err) {
      setBankQuestionsCount(null);
    }
  };

  const loadSavedExams = async () => {
    setIsLoadingSaved(true);
    try {
      const list = await getSavedExamsFromStorage(user);
      setSavedExamsList(list);
    } finally {
      setIsLoadingSaved(false);
    }
  };

  /** Mở một đề đã lưu để tiếp tục chỉnh sửa */
  const handleOpenSavedExam = (exam: GeneratedExam) => {
    setActiveDraftExamId(user, exam.id);
    setManualDraftExam(exam);
    setActiveArea('create_manual');
    setManualSubMode('picker');
    setActionNotice(`Đã mở đề "${exam.title}" để tiếp tục chỉnh sửa.`);
  };

  const handleStartNewDraft = () => {
    clearActiveDraftExamId(user);
    setManualDraftExam(null);
    setManualSubMode('picker');
  };

  return (
    <div className="mx-auto max-w-6xl pb-12 space-y-4 animate-in fade-in duration-150">
      {/* Thanh điều hướng 3 khu vực */}
      <div className="rounded-xl border border-border bg-surface p-2 sm:p-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center p-1 bg-slate-100/90 rounded-xl border border-slate-200/70 gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveArea('practice_bank');
              setActionNotice(null);
            }}
            className={`h-9 px-3.5 sm:px-4 text-xs sm:text-[13px] font-semibold rounded-lg transition-all flex items-center gap-2 whitespace-nowrap active:scale-98 ${
              activeArea === 'practice_bank'
                ? 'bg-surface text-primary shadow-xs font-bold border border-slate-200/80 ring-1 ring-black/5'
                : 'text-textSecondary hover:text-textPrimary hover:bg-slate-200/50'
            }`}
          >
            <BookOpen className="h-4 w-4 text-primary shrink-0" />
            <span>Xem &amp; Tải đề</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveArea('create_manual');
              setActionNotice(null);
            }}
            className={`h-9 px-3.5 sm:px-4 text-xs sm:text-[13px] font-semibold rounded-lg transition-all flex items-center gap-2 whitespace-nowrap active:scale-98 ${
              activeArea === 'create_manual'
                ? 'bg-surface text-primary shadow-xs font-bold border border-slate-200/80 ring-1 ring-black/5'
                : 'text-textSecondary hover:text-textPrimary hover:bg-slate-200/50'
            }`}
          >
            <FileCheck2 className="h-4 w-4 text-primary shrink-0" />
            <span>Tự tạo đề ma trận</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveArea('ai_lesson_plan');
              setActionNotice(null);
            }}
            className={`h-9 px-3.5 sm:px-4 text-xs sm:text-[13px] font-semibold rounded-lg transition-all flex items-center gap-2 whitespace-nowrap active:scale-98 ${
              activeArea === 'ai_lesson_plan'
                ? 'bg-surface text-primary shadow-xs font-bold border border-slate-200/80 ring-1 ring-black/5'
                : 'text-textSecondary hover:text-textPrimary hover:bg-slate-200/50'
            }`}
          >
            <Sparkles className="h-4 w-4 text-primary shrink-0" />
            <span>AI tạo đề theo giáo án</span>
          </button>
        </div>

        {actionNotice && (
          <div className="mt-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-800 flex items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="truncate">{actionNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="text-textSecondary hover:text-textPrimary text-xs px-1 font-semibold shrink-0"
            >
              Đóng
            </button>
          </div>
        )}
      </div>

      {/* KHU VỰC A: XEM VÀ TẢI ĐỀ TỪ NGÂN HÀNG */}
      {activeArea === 'practice_bank' && (
        <ExamPracticeLibraryView
          onNavigate={onNavigate}
          onSelectExamForGrading={onSelectExamForGrading}
        />
      )}

      {/* KHU VỰC B: TỰ TẠO ĐỀ */}
      {activeArea === 'create_manual' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 p-1.5 sm:p-2 rounded-xl bg-surface border border-border shadow-xs text-xs">
            <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setManualSubMode('picker')}
                className={`h-9 px-3 sm:px-3.5 rounded-lg font-semibold text-xs sm:text-[13px] inline-flex items-center transition ${
                  manualSubMode === 'picker' || manualSubMode === 'finalize'
                    ? 'bg-primary/10 text-primary font-bold border border-primary/25 shadow-xs'
                    : 'text-textSecondary hover:text-textPrimary hover:bg-slate-50 border border-transparent'
                }`}
              >
                1. Soạn đề từ Ngân hàng
              </button>

              <button
                type="button"
                onClick={() => {
                  setManualSubMode('saved_exams');
                  loadSavedExams();
                }}
                className={`h-9 px-3 sm:px-3.5 rounded-lg font-semibold text-xs sm:text-[13px] inline-flex items-center transition ${
                  manualSubMode === 'saved_exams'
                    ? 'bg-primary/10 text-primary font-bold border border-primary/25 shadow-xs'
                    : 'text-textSecondary hover:text-textPrimary hover:bg-slate-50 border border-transparent'
                }`}
              >
                2. Bộ đề đã lưu ({savedExamsList.length})
              </button>

              <button
                type="button"
                onClick={() => {
                  setManualSubMode('question_bank');
                  loadBankStats();
                }}
                className={`h-9 px-3 sm:px-3.5 rounded-lg font-semibold text-xs sm:text-[13px] inline-flex items-center transition ${
                  manualSubMode === 'question_bank'
                    ? 'bg-primary/10 text-primary font-bold border border-primary/25 shadow-xs'
                    : 'text-textSecondary hover:text-textPrimary hover:bg-slate-50 border border-transparent'
                }`}
              >
                3. Ngân hàng câu hỏi{bankQuestionsCount !== null ? ` (${bankQuestionsCount})` : ''}
              </button>
            </div>

            <div className="flex items-center gap-2">
              {manualDraftExam && manualSubMode === 'picker' && (
                <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-primary bg-primary/10 px-2.5 py-1 rounded-lg border border-primary/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                  Đang mở: {manualDraftExam.title.slice(0, 28)}
                  {manualDraftExam.title.length > 28 ? '…' : ''}
                </span>
              )}

              {(manualSubMode === 'finalize' || manualDraftExam) && (
                <button
                  type="button"
                  onClick={handleStartNewDraft}
                  className="h-9 px-3 rounded-lg border border-border hover:bg-slate-50 hover:border-slate-300 text-xs font-bold text-slate-700 inline-flex items-center gap-1 transition"
                >
                  + Soạn đề mới
                </button>
              )}
            </div>
          </div>

          {manualSubMode === 'picker' && (
            <ManualQuestionPickerView
              key={manualDraftExam?.id || 'new-manual-draft'}
              onBackToMethods={() => {}}
              onProceedToFinalize={(draft) => {
                setActiveDraftExamId(user, draft.id);
                setManualDraftExam(draft);
                setManualSubMode('finalize');
              }}
              initialExam={manualDraftExam}
            />
          )}

          {manualSubMode === 'finalize' && manualDraftExam && (
            <FinalizeExamUnifiedView
              key={manualDraftExam.id}
              initialExam={manualDraftExam}
              onBackToEdit={() => {
                loadSavedExams();
                setManualSubMode('picker');
              }}
              onGoToSavedLibrary={() => {
                setManualSubMode('saved_exams');
                loadSavedExams();
              }}
            />
          )}

          {manualSubMode === 'saved_exams' && (
            <SavedExamsLibrary
              exams={savedExamsList}
              isLoading={isLoadingSaved}
              onReload={loadSavedExams}
              onOpenExam={handleOpenSavedExam}
              onExamDeleted={(id) =>
                setSavedExamsList((prev) => prev.filter((e) => e.id !== id))
              }
              onExamDuplicated={() => { void loadSavedExams(); }}
              onExamRenamed={() => { void loadSavedExams(); }}
            />
          )}

          {manualSubMode === 'question_bank' && <QuestionBankManager />}
        </div>
      )}

      {/* KHU VỰC C: TẠO BÀI KIỂM TRA THÔNG MINH HYBRID (PLUS) & AI V1 */}
      {activeArea === 'ai_lesson_plan' && (
        <div className="space-y-4">
          {!aiIsFinalizing && (
            <>
              <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl p-2 shadow-xs">
                <button
                  type="button"
                  onClick={() => setAiSubMode('smart_hybrid')}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                    aiSubMode === 'smart_hybrid'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Tạo bài kiểm tra thông minh Hybrid (PLUS)
                </button>
                <button
                  type="button"
                  onClick={() => setAiSubMode('v1_lesson_plan')}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                    aiSubMode === 'v1_lesson_plan'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Soạn từ file giáo án (V1)
                </button>
              </div>

              {aiSubMode === 'smart_hybrid' ? (
                <SmartAssessmentView
                  onNavigate={onNavigate}
                  incomingSource={incomingAssessmentSource}
                  onConsumeIncomingSource={onConsumeIncomingAssessmentSource}
                  onOpenExamInEditor={(draft) => {
                    setAiDraftExam(draft);
                    setAiIsFinalizing(true);
                  }}
                />
              ) : (
                <AILessonPlanWorkflowView
                  onBackToMethods={() => {}}
                  onProceedToFinalize={(draft) => {
                    setAiDraftExam(draft);
                    setAiIsFinalizing(true);
                  }}
                />
              )}
            </>
          )}

          {aiIsFinalizing && aiDraftExam && (
            <FinalizeExamUnifiedView
              key={aiDraftExam.id}
              initialExam={aiDraftExam}
              onBackToEdit={() => setAiIsFinalizing(false)}
              onGoToSavedLibrary={() => {
                setActiveArea('create_manual');
                setManualSubMode('saved_exams');
                loadSavedExams();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};
