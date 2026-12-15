import React, { useState, useRef } from 'react';
import { 
  Sparkles, 
  UploadCloud, 
  AlertTriangle, 
  RefreshCw, 
  Eye, 
  Layers, 
  ShieldCheck, 
  Database, 
  Plus, 
  Trash2, 
  ChevronRight, 
  Edit3
} from 'lucide-react';
import type { 
  ParsedLessonPlan, 
  QuestionBankItem, 
  ExamQuestion, 
  GeneratedExam, 
  QuestionType, 
  ExamDifficultyDistribution 
} from '../../types';
import { parseLessonPlanFile } from '../../utils/lessonPlanParser';
import { 
  analyzeLessonPlanContent, 
  searchRealBankQuestionsForAIExam, 
  type LessonPlanAIAnalysis, 
  type AIExamSearchCriteria, 
  type ProposedQuestionCandidate, 
  type MissingQuestionReport 
} from '../../services/aiLessonPlanExamService';
import { useAuth } from '../../context/AuthContext';
import { QuestionPreviewModal } from '../QuestionPreviewModal';
import { SharedQuestionSelectorModal } from '../SharedQuestionSelectorModal';
import { convertBankQuestionToExamSnapshot } from '../../services/sharedQuestionBankService';
import { 
  getGradesForEducationLevel, 
  isGradeInEducationLevel,
  getEducationLevelShortLabel 
} from '../../utils/educationLevelHelper';
import { isMatchingSubject } from '../../utils/subjectHelper';

interface AILessonPlanWorkflowViewProps {
  onBackToMethods: () => void;
  onProceedToFinalize: (draftExam: GeneratedExam) => void;
}

export const AILessonPlanWorkflowView: React.FC<AILessonPlanWorkflowViewProps> = ({
  onBackToMethods,
  onProceedToFinalize
}) => {
  const { user, profile } = useAuth();
  const allowedGrades = getGradesForEducationLevel(profile?.education_level);

  // Workflow Steps:
  // 1: Tải giáo án
  // 2: Xem & Xác nhận kết quả phân tích AI
  // 3: Cấu hình cấu trúc đề kiểm tra
  // 4: Xem đề xuất câu hỏi từ Ngân hàng & Tinh chỉnh
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // ==================== BƯỚC 1: GIÁO ÁN ====================
  const [lessonFile, setLessonFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [parseProgress, setParseProgress] = useState<string>('');
  const [parsedLesson, setParsedLesson] = useState<ParsedLessonPlan | null>(null);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ==================== BƯỚC 2: PHÂN TÍCH AI ====================
  const [analysis, setAnalysis] = useState<LessonPlanAIAnalysis | null>(null);
  const [isEditingAnalysis, setIsEditingAnalysis] = useState<boolean>(false);

  // ==================== BƯỚC 3: CẤU HÌNH CẤU TRÚC ĐỀ ====================
  const [examTitle, setExamTitle] = useState<string>('Bài kiểm tra đánh giá thường xuyên');
  const [examType, setExamType] = useState<'quick' | 'lesson' | 'midterm' | 'final' | 'review'>('lesson');
  const [durationMinutes, setDurationMinutes] = useState<number>(45);
  const [targetTotalScore, setTargetTotalScore] = useState<number>(10);
  const [desiredQuestions, setDesiredQuestions] = useState<number>(10);
  const [allowedTypes, setAllowedTypes] = useState<QuestionType[]>(['mcq', 'true_false', 'short_answer', 'essay']);
  const [distribution, setDistribution] = useState<ExamDifficultyDistribution>({
    recognition: 40,
    understanding: 30,
    application: 20,
    advancedApplication: 10
  });

  // ==================== BƯỚC 4: ĐỀ XUẤT CỦA AI TỪ NGÂN HÀNG ====================
  const [isSearchingCandidates, setIsSearchingCandidates] = useState<boolean>(false);
  const [candidates, setCandidates] = useState<ProposedQuestionCandidate[]>([]);
  const [missingReport, setMissingReport] = useState<MissingQuestionReport | null>(null);
  const [previewingQuestion, setPreviewingQuestion] = useState<QuestionBankItem | null>(null);
  const [isBankSelectorOpen, setIsBankSelectorOpen] = useState<boolean>(false);

  // Xử lý khi tải file giáo án lên (Word hoặc PDF)
  const processUploadedFile = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    const isDocx = lowerName.endsWith('.docx') || lowerName.endsWith('.doc');
    const isPdf = lowerName.endsWith('.pdf');
    if (!isDocx && !isPdf) {
      setFormatError('Định dạng tệp không được hỗ trợ. Vui lòng chọn file Word (.docx) hoặc PDF (.pdf).');
      return;
    }

    setFormatError(null);
    setLessonFile(file);
    setIsParsing(true);
    setScanWarning(null);
    setParseProgress('Đang đọc tệp tài liệu giáo án...');

    try {
      const parsed = await parseLessonPlanFile(file, (_percent, message) => {
        setParseProgress(message);
      });

      setParsedLesson(parsed);
      if (parsed.isScanned) {
        setScanWarning('Tài liệu PDF có dấu hiệu là bản scan mờ. Vui lòng rà soát lại thông tin trích xuất bên dưới.');
      }

      // Phân tích giáo án
      const extracted = analyzeLessonPlanContent(parsed);
      if (profile?.education_level && !isGradeInEducationLevel(extracted.grade, profile.education_level)) {
        setScanWarning(`Giáo án tải lên có khối lớp (Lớp ${extracted.grade}) không thuộc cấp học của Thầy/Cô (${getEducationLevelShortLabel(profile.education_level)}). Hệ thống bảo toàn nội dung bóc tách; Thầy/Cô vui lòng nhấn "Chỉnh sửa thông tin" bên dưới để chọn khối lớp hợp lệ thuộc cấp học của mình trước khi tiếp tục.`);
      }
      setAnalysis(extracted);
      setExamTitle(`Bài kiểm tra ${extracted.subject} ${extracted.grade} - ${extracted.topic}`);
      setCurrentStep(2);
    } catch (err: any) {
      alert(`Lỗi bóc tách giáo án: ${err.message}`);
    } finally {
      setIsParsing(false);
      setParseProgress('');
    }
  };

  // Chuyển sang Bước 3 (Cấu hình đề)
  const handleConfirmAnalysis = () => {
    if (!analysis) return;
    if (!analysis.subject.trim() || !analysis.grade.trim()) {
      alert('Chưa xác định được môn học hoặc khối lớp từ giáo án. Vui lòng nhấn "Chỉnh sửa thông tin" để chọn.');
      return;
    }
    if (profile?.education_level && !isGradeInEducationLevel(analysis.grade, profile.education_level)) {
      alert(`Khối lớp "Lớp ${analysis.grade}" không thuộc cấp học ${getEducationLevelShortLabel(profile.education_level)} của Thầy/Cô. Vui lòng nhấn "Chỉnh sửa thông tin" và chọn khối lớp hợp lệ để tiếp tục.`);
      return;
    }
    // Kiểm tra môn học đối với giáo viên THCS và THPT
    if (
      (profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') &&
      profile?.subject?.trim()
    ) {
      if (!isMatchingSubject(analysis.subject, profile.subject)) {
        alert(
          `CẢNH BÁO MÔN HỌC:\nMôn học bóc tách từ giáo án ("${analysis.subject}") không khớp với môn giảng dạy trong hồ sơ của Thầy/Cô ("${profile.subject}").\n\nVui lòng chỉnh sửa môn học trên giáo án cho đúng môn hoặc cập nhật môn giảng dạy trong Cài đặt trước khi tiếp tục. Hệ thống không tự ý chuyển sang môn khác.`
        );
        return;
      }
    }
    setCurrentStep(3);
  };

  // Bước 4: Gọi AI Hybrid Retrieval tìm câu hỏi thật trong Ngân hàng
  const handleTriggerAISearch = async () => {
    if (!analysis) return;

    setIsSearchingCandidates(true);
    setCurrentStep(4);

    try {
      const criteria: AIExamSearchCriteria = {
        title: examTitle,
        grade: analysis.grade,
        subject: analysis.subject,
        teacherSubject: profile?.education_level === 'primary' ? undefined : (profile?.subject ?? ''),
        topic: analysis.topic,
        educationLevel: profile?.education_level || undefined,
        allowedGrades: allowedGrades.length > 0 ? allowedGrades : undefined,
        durationMinutes,
        totalScore: targetTotalScore,
        totalQuestions: desiredQuestions,
        allowedQuestionTypes: allowedTypes,
        difficultyDistribution: distribution,
        examType,
        analysis
      };

      const result = await searchRealBankQuestionsForAIExam(criteria, user);
      setCandidates(result.candidates);
      setMissingReport(result.missingReport);
    } catch (err: any) {
      alert(`Lỗi tìm câu hỏi: ${err.message}`);
    } finally {
      setIsSearchingCandidates(false);
    }
  };

  // Bật/tắt chọn câu hỏi đề xuất
  const handleToggleCandidate = (candidateId: string) => {
    setCandidates(prev => prev.map(c => c.question.id === candidateId ? { ...c, selected: !c.selected } : c));
  };

  // Bỏ câu hỏi khỏi danh sách
  const handleRemoveCandidate = (candidateId: string) => {
    setCandidates(prev => prev.filter(c => c.question.id !== candidateId));
  };

  // Thêm câu hỏi từ ngân hàng thông qua selector modal
  const handleAddMoreFromBank = (newQuestions: QuestionBankItem[]) => {
    const existingIds = new Set(candidates.map(c => c.question.id));
    const toAdd: ProposedQuestionCandidate[] = newQuestions
      .filter(q => !existingIds.has(q.id))
      .map(q => ({
        question: q,
        relevanceScore: 0, // giáo viên tự chọn: không có điểm khớp
        matchReason: 'Thầy/Cô chủ động bổ sung từ Ngân hàng',
        selected: true
      }));

    setCandidates(prev => [...prev, ...toAdd]);
  };

  // Chuyển sang màn hình HOÀN THIỆN ĐỀ KIỂM TRA
  const handleProceedToFinalize = () => {
    const selectedList = candidates.filter(c => c.selected);
    if (selectedList.length === 0) {
      alert('Vui lòng chọn ít nhất 1 câu hỏi để tiếp tục!');
      return;
    }

    const snapshots: ExamQuestion[] = selectedList.map((c, idx) => {
      const snapshot = convertBankQuestionToExamSnapshot(
        c.question,
        idx + 1,
        c.question.isShared ? 'shared_bank' : 'personal_bank'
      );
      return snapshot;
    });

    const totalCalculatedScore = Number(snapshots.reduce((acc, q) => acc + (q.points || 1.0), 0).toFixed(2));

    const draftExam: GeneratedExam = {
      id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `ai-exam-${Date.now()}`,
      teacherId: user?.id,
      title: examTitle,
      subject: analysis?.subject || 'Toán học',
      grade: analysis?.grade || '6',
      durationMinutes,
      questionFormat: allowedTypes.includes('essay') && allowedTypes.includes('mcq') ? 'hybrid' : allowedTypes.includes('essay') ? 'essay' : 'mcq',
      totalQuestions: snapshots.length,
      totalScore: totalCalculatedScore,
      variantCode: '101',
      questions: snapshots,
      matrix: [],
      lessonPlanSummary: {
        fileName: parsedLesson?.fileName || 'Giáo án điện tử',
        lessonTitle: analysis?.lessonTitle || 'Bài học theo giáo án',
        objectivesSummary: analysis?.objectives.join('; ')
      },
      status: 'draft',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    onProceedToFinalize(draftExam);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header thanh điều hướng */}
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBackToMethods}
            className="text-xs text-textSecondary hover:text-primary flex items-center gap-1 font-semibold mb-1"
          >
            ← Quay lại
          </button>
          <h2 className="text-base font-bold text-textPrimary">
            Tạo đề theo giáo án
          </h2>
        </div>

        {/* Quy trình các bước */}
        <div className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold bg-slate-100 px-2 sm:px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 overflow-x-auto no-scrollbar max-w-full">
          <span className={`px-1.5 sm:px-2 py-0.5 rounded-md shrink-0 ${currentStep === 1 ? 'bg-primary text-white' : 'text-slate-600'}`}>1. Giáo án</span>
          <span className="shrink-0 text-slate-400">→</span>
          <span className={`px-1.5 sm:px-2 py-0.5 rounded-md shrink-0 ${currentStep === 2 ? 'bg-primary text-white' : 'text-slate-600'}`}>2. Phân tích</span>
          <span className="shrink-0 text-slate-400">→</span>
          <span className={`px-1.5 sm:px-2 py-0.5 rounded-md shrink-0 ${currentStep === 3 ? 'bg-primary text-white' : 'text-slate-600'}`}>3. Cấu trúc</span>
          <span className="shrink-0 text-slate-400">→</span>
          <span className={`px-1.5 sm:px-2 py-0.5 rounded-md shrink-0 ${currentStep === 4 ? 'bg-primary text-white' : 'text-slate-600'}`}>4. Đề xuất</span>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* BƯỚC 1: GIÁO VIÊN TẢI GIÁO ÁN                                             */}
      {/* ========================================================================= */}
      {currentStep === 1 && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-xs space-y-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-textPrimary flex items-center gap-2">
                <UploadCloud className="h-5 w-5 text-teal-700" />
                <span>Tải giáo án</span>
              </h3>
              <p className="text-xs text-textSecondary mt-0.5">
                Hỗ trợ tệp Microsoft Word (.docx) hoặc Adobe PDF (.pdf) theo chuẩn Công văn 5512/BGDĐT.
              </p>
            </div>

            {/* Thông báo lỗi định dạng nếu có */}
            {formatError && (
              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>{formatError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFormatError(null)}
                  className="text-slate-400 hover:text-slate-600 text-xs font-bold"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Vùng kéo thả & tải file */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const files = e.dataTransfer.files;
                if (files && files.length > 0) {
                  processUploadedFile(files[0]);
                }
              }}
              className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-8 cursor-pointer transition text-center group ${
                isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-slate-300 hover:border-primary/60 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept=".docx,.pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    processUploadedFile(file);
                    e.target.value = '';
                  }
                }}
                disabled={isParsing}
              />

              <div
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-col items-center justify-center w-full"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 border border-teal-200 group-hover:scale-105 transition mb-3">
                  <UploadCloud className="h-6 w-6" />
                </div>

                {lessonFile ? (
                  <div className="space-y-1">
                    <span className="text-sm font-bold text-textPrimary">
                      {lessonFile.name}
                    </span>
                    <span className="text-xs text-textSecondary block">
                      {(lessonFile.size / 1024).toFixed(1)} KB • Nhấp hoặc kéo thả để thay thế file
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <span className="text-sm font-bold text-textPrimary group-hover:text-primary transition">
                      Kéo thả file giáo án (.docx, .pdf) vào đây hoặc nhấp để chọn tệp
                    </span>
                    <span className="text-xs text-textSecondary block">
                      Bảo toàn công thức Toán, bảng biểu và chuẩn mục tiêu YCCĐ
                    </span>
                  </div>
                )}
              </div>

              {lessonFile && !isParsing && (
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      fileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-2xs transition"
                  >
                    <span>Thay thế file</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLessonFile(null);
                      setParsedLesson(null);
                      setAnalysis(null);
                      setFormatError(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition"
                  >
                    <span>Hủy chọn</span>
                  </button>
                </div>
              )}
            </div>

            {isParsing && (
              <div className="p-4 rounded-xl border border-teal-200 bg-teal-50 text-xs text-teal-900 flex items-center gap-3">
                <RefreshCw className="h-4 w-4 text-teal-700 animate-spin shrink-0" />
                <span>{parseProgress || 'Đang phân tích cấu trúc giáo án...'}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* BƯỚC 2: AI PHÂN TÍCH GIÁO ÁN & GIÁO VIÊN XÁC NHẬN                        */}
      {/* ========================================================================= */}
      {currentStep === 2 && analysis && (
        <div className="space-y-5">
          {/* Cảnh báo môn học không khớp với hồ sơ giáo viên */}
          {(profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') &&
            profile?.subject?.trim() &&
            !isMatchingSubject(analysis.subject, profile.subject) && (
              <div className="p-3.5 rounded-xl border border-rose-300 bg-rose-50 text-xs text-rose-900 flex items-start gap-2.5 animate-in fade-in">
                <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Môn học trong giáo án không khớp với môn giảng dạy:</p>
                  <p className="mt-1 leading-relaxed">
                    Giáo án thuộc môn <strong>"{analysis.subject}"</strong>, nhưng tài khoản của Thầy/Cô đăng ký giảng dạy môn <strong>"{profile.subject}"</strong> ({getEducationLevelShortLabel(profile.education_level)}).
                    Vui lòng bấm <em>"Chỉnh sửa thông tin"</em> để điều chỉnh môn học theo đúng chuyên môn hoặc đổi môn trong Cài đặt. Hệ thống không tự động tráo đổi môn khác.
                  </p>
                </div>
              </div>
          )}

          {scanWarning && (
            <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{scanWarning}</span>
            </div>
          )}

          <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-textPrimary flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-cyan-600" />
                  <span>Thông tin trích xuất từ giáo án</span>
                </h3>
                <p className="text-xs text-textSecondary mt-0.5">
                  Thầy/Cô hãy kiểm tra lại các thông tin trích xuất trước khi hệ thống tiến hành tìm kiếm câu hỏi.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsEditingAnalysis(!isEditingAnalysis)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{isEditingAnalysis ? 'Hoàn tất sửa' : 'Chỉnh sửa thông tin'}</span>
              </button>
            </div>

            {/* Bảng hiển thị 10 tiêu chí phân tích */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700">1. Tên bài học:</label>
                {isEditingAnalysis ? (
                  <input
                    type="text"
                    value={analysis.lessonTitle}
                    onChange={e => setAnalysis({ ...analysis, lessonTitle: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border text-xs"
                  />
                ) : (
                  <p className="text-slate-800 bg-slate-50 p-2.5 rounded-lg border border-slate-100">{analysis.lessonTitle}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">2. Chủ đề kiến thức:</label>
                {isEditingAnalysis ? (
                  <input
                    type="text"
                    value={analysis.topic}
                    onChange={e => setAnalysis({ ...analysis, topic: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border text-xs"
                  />
                ) : (
                  <p className="text-slate-800 bg-slate-50 p-2.5 rounded-lg border border-slate-100">{analysis.topic}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">3. Khối lớp &amp; Môn học:</label>
                <div className="flex gap-2 items-center flex-wrap">
                  {isEditingAnalysis ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-600">Môn:</span>
                      <input
                        type="text"
                        value={analysis.subject}
                        onChange={e => setAnalysis({ ...analysis, subject: e.target.value })}
                        className="px-2.5 py-1 rounded-lg border border-border text-xs font-bold text-blue-800 w-36"
                        placeholder="Tên môn học"
                      />
                    </div>
                  ) : (
                    <span className="px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 font-bold">
                      Môn: {analysis.subject}
                    </span>
                  )}
                  {isEditingAnalysis ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-600">Lớp:</span>
                      <select
                        value={analysis.grade}
                        onChange={e => setAnalysis({ ...analysis, grade: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-border bg-white text-xs font-bold text-cyan-800"
                      >
                        {!allowedGrades.includes(analysis.grade) && (
                          <option value={analysis.grade}>Lớp {analysis.grade} (Ngoài cấp học)</option>
                        )}
                        {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map(g => (
                          <option key={g} value={g}>Lớp {g}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="px-3 py-1.5 rounded-lg bg-cyan-50 border border-cyan-200 text-cyan-800 font-bold">
                        Lớp: {analysis.grade}
                      </span>
                      {profile?.education_level && !isGradeInEducationLevel(analysis.grade, profile.education_level) && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                          Ngoài cấp học - Cần chọn lại
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">4. Nội dung dự kiến kiểm tra:</label>
                <p className="text-slate-800 bg-slate-50 p-2.5 rounded-lg border border-slate-100">{analysis.assessmentScope}</p>
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="font-bold text-slate-700">5. Yêu cầu cần đạt chuẩn GDPT 2018:</label>
                <ul className="list-disc pl-5 space-y-1 text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-100">
                  {analysis.requiredOutcomes.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">6. Mục tiêu bài học:</label>
                <ul className="list-disc pl-5 space-y-1 text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-100">
                  {analysis.objectives.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">7. Kiến thức trọng tâm &amp; Kỹ năng đánh giá:</label>
                <ul className="list-disc pl-5 space-y-1 text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-100">
                  {analysis.keyTopics.map((item, idx) => (
                    <li key={idx}><strong>Trọng tâm:</strong> {item}</li>
                  ))}
                  {analysis.skillsToAssess.map((item, idx) => (
                    <li key={idx}><strong>Kỹ năng:</strong> {item}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Các nút điều hướng */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-textSecondary hover:bg-slate-50"
              >
                ← Tải giáo án khác
              </button>

              <button
                type="button"
                onClick={handleConfirmAnalysis}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95"
              >
                <span>Xác nhận nội dung &amp; Cấu hình đề</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* BƯỚC 3: GIÁO VIÊN CHỌN CẤU TRÚC ĐỀ                                        */}
      {/* ========================================================================= */}
      {currentStep === 3 && analysis && (
        <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs space-y-5">
          <div className="pb-3 border-b border-border">
            <h3 className="text-sm sm:text-base font-bold text-textPrimary flex items-center gap-2">
              <Layers className="h-5 w-5 text-cyan-600" />
              <span>Bước 3: Chọn cấu trúc đề kiểm tra</span>
            </h3>
            <p className="text-xs text-textSecondary mt-0.5">
              Thiết lập số lượng câu hỏi, thời gian làm bài và phân bổ ma trận nhận thức theo chuẩn GDPT.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1 md:col-span-2">
              <label className="font-bold text-slate-700">Tên đề kiểm tra:</label>
              <input
                type="text"
                value={examTitle}
                onChange={e => setExamTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-xs focus:ring-1 focus:ring-cyan-500"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Loại bài kiểm tra:</label>
              <select
                value={examType}
                onChange={e => setExamType(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-xs"
              >
                <option value="quick">Kiểm tra ngắn (15 phút)</option>
                <option value="lesson">Kiểm tra theo bài / chủ đề (45 phút)</option>
                <option value="midterm">Kiểm tra Giữa kỳ (60 - 90 phút)</option>
                <option value="final">Kiểm tra Cuối kỳ</option>
                <option value="review">Đề ôn tập củng cố kiến thức</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Thời gian làm bài (phút):</label>
              <input
                type="number"
                inputMode="numeric"
                min={5}
                max={180}
                value={durationMinutes}
                onChange={e => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-xs font-bold"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Số lượng câu hỏi mong muốn:</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={50}
                value={desiredQuestions}
                onChange={e => setDesiredQuestions(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-xs font-bold"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-slate-700">Tổng điểm mong muốn:</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                value={targetTotalScore}
                onChange={e => setTargetTotalScore(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-xs font-bold"
              />
            </div>

            {/* Các loại câu hỏi được phép dùng */}
            <div className="space-y-2 md:col-span-2 pt-2 border-t border-slate-100">
              <label className="font-bold text-slate-700 block">Các loại câu hỏi được phép sử dụng:</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'mcq', label: 'Trắc nghiệm (MCQ)' },
                  { id: 'true_false', label: 'Đúng / Sai' },
                  { id: 'short_answer', label: 'Trả lời ngắn' },
                  { id: 'essay', label: 'Tự luận + Rubric' }
                ].map(t => {
                  const checked = allowedTypes.includes(t.id as QuestionType);
                  return (
                    <label key={t.id} className="flex items-center gap-2 p-2.5 rounded-xl border border-border hover:bg-slate-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          if (checked && allowedTypes.length > 1) {
                            setAllowedTypes(allowedTypes.filter(x => x !== t.id));
                          } else if (!checked) {
                            setAllowedTypes([...allowedTypes, t.id as QuestionType]);
                          }
                        }}
                        className="rounded text-cyan-600 focus:ring-cyan-500"
                      />
                      <span className="font-semibold text-slate-700 text-xs">{t.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Phân bố mức độ nhận thức */}
            <div className="space-y-2 md:col-span-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-700">Phân bố mức độ nhận thức (%):</label>
                <span className="text-[11px] font-semibold text-slate-500">
                  Tổng: {distribution.recognition + distribution.understanding + distribution.application + distribution.advancedApplication}%
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-[11px] text-textSecondary block mb-1">Nhận biết (%)</span>
                  <input
                    type="number"
                inputMode="numeric"
                    min={0}
                    max={100}
                    value={distribution.recognition}
                    onChange={e => setDistribution({ ...distribution, recognition: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border text-center font-bold text-xs"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-textSecondary block mb-1">Thông hiểu (%)</span>
                  <input
                    type="number"
                inputMode="numeric"
                    min={0}
                    max={100}
                    value={distribution.understanding}
                    onChange={e => setDistribution({ ...distribution, understanding: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border text-center font-bold text-xs"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-textSecondary block mb-1">Vận dụng (%)</span>
                  <input
                    type="number"
                inputMode="numeric"
                    min={0}
                    max={100}
                    value={distribution.application}
                    onChange={e => setDistribution({ ...distribution, application: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border text-center font-bold text-xs"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-textSecondary block mb-1">Vận dụng cao (%)</span>
                  <input
                    type="number"
                inputMode="numeric"
                    min={0}
                    max={100}
                    value={distribution.advancedApplication}
                    onChange={e => setDistribution({ ...distribution, advancedApplication: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border text-center font-bold text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setCurrentStep(2)}
              className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-textSecondary hover:bg-slate-50"
            >
              ← Quay lại phân tích
            </button>

            <button
              type="button"
              onClick={handleTriggerAISearch}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-700 hover:to-teal-700 text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95"
            >
              <Sparkles className="h-4 w-4" />
              <span>Tìm câu hỏi phù hợp trong Ngân hàng</span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* BƯỚC 4: HIỂN THỊ ĐỀ XUẤT CÂU HỎI THẬT TỪ NGÂN HÀNG                      */}
      {/* ========================================================================= */}
      {currentStep === 4 && (
        <div className="space-y-5">
          {/* Cảnh báo thiếu câu hỏi (nếu ngân hàng chưa đủ câu theo yêu cầu) */}
          {missingReport && missingReport.isShortage && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-900 space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>Báo cáo nguồn dữ liệu: {missingReport.missingMessage}</span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Hệ thống <strong>không tự bịa thêm câu hỏi</strong> ngoài ngân hàng nhằm bảo vệ tính chuẩn xác học thuật. Thầy/Cô có thể chấp nhận các câu sẵn có hoặc sử dụng nút <em>"Thêm câu hỏi từ Ngân hàng"</em> bên dưới.
              </p>
            </div>
          )}

          {/* Thanh tác vụ tổng hợp */}
          <div className="rounded-2xl border border-border bg-surface p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-textPrimary">
                Đã chọn: <strong className="text-cyan-700">{candidates.filter(c => c.selected).length}</strong> / {candidates.length} câu
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-xs font-bold text-slate-600">
                Tổng điểm: <strong className="text-primary">{candidates.filter(c => c.selected).reduce((acc, c) => acc + (c.question.points || 1.0), 0)}đ</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsBankSelectorOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                <Plus className="h-3.5 w-3.5 text-primary" />
                <span>Thêm câu từ Ngân hàng</span>
              </button>

              <button
                type="button"
                onClick={handleProceedToFinalize}
                disabled={candidates.filter(c => c.selected).length === 0}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95"
              >
                <span>Chuyển sang Hoàn thiện đề</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Danh sách các câu hỏi do AI đề xuất */}
          <div className="space-y-3">
            {isSearchingCandidates ? (
              <div className="rounded-2xl border border-border bg-surface p-12 text-center space-y-3">
                <RefreshCw className="h-6 w-6 text-cyan-600 animate-spin mx-auto" />
                <p className="text-xs text-textSecondary font-semibold">
                  Đang tìm câu hỏi trong ngân hàng theo chủ đề và ma trận...
                </p>
              </div>
            ) : candidates.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-slate-50 p-10 text-center space-y-3">
                <Database className="h-8 w-8 text-slate-400 mx-auto" />
                <p className="text-xs font-bold text-slate-700">Chưa tìm thấy câu hỏi phù hợp trong ngân hàng</p>
                <button
                  type="button"
                  onClick={() => setIsBankSelectorOpen(true)}
                  className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
                >
                  Chọn câu hỏi thủ công từ Ngân hàng
                </button>
              </div>
            ) : (
              candidates.map((cand, idx) => {
                const q = cand.question;
                return (
                  <div
                    key={q.id}
                    className={`rounded-2xl border transition-all p-4 space-y-3 bg-surface ${
                      cand.selected ? 'border-cyan-300 bg-cyan-50/15' : 'border-border opacity-70'
                    }`}
                  >
                    {/* Header: Số thứ tự, badge dạng câu, lý do AI đề xuất */}
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cand.selected}
                            onChange={() => handleToggleCandidate(q.id)}
                            className="rounded text-cyan-600 focus:ring-cyan-500 h-4 w-4"
                          />
                          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-cyan-700 text-white text-[11px] font-bold">
                            {idx + 1}
                          </span>
                        </label>

                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          q.questionType === 'mcq' ? 'bg-blue-100 text-blue-800'
                            : q.questionType === 'true_false' ? 'bg-amber-100 text-amber-800'
                            : q.questionType === 'short_answer' ? 'bg-purple-100 text-purple-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {q.questionType === 'mcq' ? 'Trắc nghiệm'
                            : q.questionType === 'true_false' ? 'Đúng/Sai'
                            : q.questionType === 'short_answer' ? 'Trả lời ngắn'
                            : 'Tự luận + Rubric'}
                        </span>

                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700">
                          {q.level === 'recognition' ? 'Nhận biết'
                            : q.level === 'understanding' ? 'Thông hiểu'
                            : q.level === 'application' ? 'Vận dụng' : 'Vận dụng cao'}
                        </span>

                        <span className="text-[10px] font-bold text-primary bg-primary-light/20 px-2 py-0.5 rounded">
                          {q.points || 1.0}đ
                        </span>

                        {q.isShared ? (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800 flex items-center gap-1">
                            <ShieldCheck className="h-3 w-3" />
                            <span>Kho chung EduFlow</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 text-slate-700">
                            Kho cá nhân
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-100 text-cyan-800 flex items-center gap-1">
                          <Sparkles className="h-3 w-3 text-cyan-600" />
                          <span>{cand.relevanceScore > 0 ? `Khớp từ khóa: ${cand.relevanceScore}%` : 'Tự chọn'}</span>
                        </span>

                        <button
                          type="button"
                          onClick={() => handleRemoveCandidate(q.id)}
                          className="text-textSecondary hover:text-red-600 p-1 rounded"
                          title="Bỏ câu này"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Lý do AI lựa chọn */}
                    <div className="text-[11px] text-cyan-800 bg-cyan-50/70 px-3 py-1.5 rounded-xl border border-cyan-100 flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 text-cyan-600 shrink-0" />
                      <span><strong>Lý do chọn:</strong> {cand.matchReason}</span>
                    </div>

                    {/* Nội dung câu hỏi */}
                    <div className="text-xs text-textPrimary leading-relaxed">
                      {q.questionText}
                    </div>

                    {/* Phương án MCQ nếu có */}
                    {q.questionType === 'mcq' && q.options && q.options.length > 0 && (
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600 bg-slate-50/50 p-2.5 rounded-xl border border-slate-100">
                        {q.options.slice(0, 4).map((opt, oIdx) => (
                          <div key={oIdx} className="truncate">
                            {opt}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Footer: Xem trước đáp án & Rubric */}
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewingQuestion(q)}
                        className="inline-flex items-center gap-1.5 text-textSecondary hover:text-cyan-700 font-semibold"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Xem trước đáp án &amp; Rubric chấm</span>
                      </button>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500">ID gốc: <code className="text-[10px]">{q.id.slice(0, 8)}</code></span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Nút hoàn tất bước 4 */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setCurrentStep(3)}
              className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-textSecondary hover:bg-slate-50"
            >
              ← Cấu hình lại đề
            </button>

            <button
              type="button"
              onClick={handleProceedToFinalize}
              disabled={candidates.filter(c => c.selected).length === 0}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95"
            >
              <span>Chuyển sang Hoàn thiện đề ({candidates.filter(c => c.selected).length} câu)</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Modal Xem trước câu hỏi */}
      <QuestionPreviewModal
        isOpen={previewingQuestion !== null}
        onClose={() => setPreviewingQuestion(null)}
        question={previewingQuestion}
      />

      {/* Modal Thêm câu hỏi từ Ngân hàng */}
      <SharedQuestionSelectorModal
        isOpen={isBankSelectorOpen}
        onClose={() => setIsBankSelectorOpen(false)}
        onConfirmAddQuestions={handleAddMoreFromBank}
        initialGrade={analysis?.grade || '6'}
        initialSubject={analysis?.subject || 'Toán học'}
        existingQuestions={candidates.map(c => c.question as any)}
      />
    </div>
  );
};
