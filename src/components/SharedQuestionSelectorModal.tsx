import React, { useState, useEffect } from 'react';
import { 
  X, 
  Search, 
  CheckSquare, 
  Square, 
  Eye, 
  CheckCircle2, 
  AlertCircle, 
  BookOpen, 
  Sparkles, 
  RefreshCw, 
  ChevronLeft, 
  ChevronRight,
  Database,
  Plus
} from 'lucide-react';
import type { 
  QuestionBankItem, 
  QuestionBankFilter, 
  ExamQuestion, 
  QuestionType, 
  CognitiveLevel 
} from '../types';
import { 
  fetchSharedQuestions, 
  fetchAvailableTaxonomy, 
  type BankTaxonomy 
} from '../services/sharedQuestionBankService';
import { QuestionPreviewModal } from './QuestionPreviewModal';
import { useAuth } from '../context/AuthContext';
import { 
  getGradesForEducationLevel, 
  getDefaultGradeForLevel,
  getEducationLevelShortLabel 
} from '../utils/educationLevelHelper';
import { getSubjectsForEducationLevel } from '../utils/subjectHelper';

interface SharedQuestionSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmAddQuestions: (selected: QuestionBankItem[]) => void;
  existingQuestions?: ExamQuestion[];
  initialSubject?: string;
  initialGrade?: string;
}

export const SharedQuestionSelectorModal: React.FC<SharedQuestionSelectorModalProps> = ({
  isOpen,
  onClose,
  onConfirmAddQuestions,
  existingQuestions = [],
  initialSubject = 'Toán học',
  initialGrade,
}) => {
  const { profile } = useAuth();
  const allowedGrades = getGradesForEducationLevel(profile?.education_level);
  const defaultGrade = getDefaultGradeForLevel(profile?.education_level);

  // Bộ lọc
  const resolvedInitialGrade = initialGrade && (allowedGrades.length === 0 || allowedGrades.includes(initialGrade))
    ? initialGrade
    : defaultGrade;

  const [filterSubject, setFilterSubject] = useState<string>(initialSubject);
  const [filterGrade, setFilterGrade] = useState<string>(resolvedInitialGrade);
  const [filterTopic, setFilterTopic] = useState<string>('all');
  const [filterLevel, setFilterLevel] = useState<CognitiveLevel | 'all'>('all');
  const [filterType, setFilterType] = useState<QuestionType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 8;

  // Dữ liệu câu hỏi & danh mục
  const [questions, setQuestions] = useState<QuestionBankItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [taxonomy, setTaxonomy] = useState<BankTaxonomy | null>(null);

  // Danh sách câu hỏi đã được chọn: Map<id, QuestionBankItem>
  const [selectedMap, setSelectedMap] = useState<Map<string, QuestionBankItem>>(new Map());

  // Modal xem trước câu hỏi
  const [previewingQuestion, setPreviewingQuestion] = useState<QuestionBankItem | null>(null);

  // Đồng bộ props ban đầu
  useEffect(() => {
    if (isOpen) {
      if (profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') {
        setFilterSubject(profile?.subject || '');
      } else if (initialSubject) {
        setFilterSubject(initialSubject);
      } else {
        setFilterSubject('all');
      }

      const targetGrade = initialGrade && (allowedGrades.length === 0 || allowedGrades.includes(initialGrade))
        ? initialGrade
        : defaultGrade;
      setFilterGrade(targetGrade);
      setCurrentPage(1);
      setSelectedMap(new Map());
    }
  }, [isOpen, initialSubject, initialGrade, profile?.education_level, profile?.subject, defaultGrade]);

  // Tải danh mục thực tế để làm bộ lọc động
  useEffect(() => {
    if (!isOpen) return;
    loadTaxonomy();
  }, [isOpen, filterSubject, filterGrade, profile?.education_level]);

  const loadTaxonomy = async () => {
    try {
      const tax = await fetchAvailableTaxonomy(filterSubject, filterGrade, profile?.education_level);
      setTaxonomy(tax);
    } catch (_err) {
      // fallback
    }
  };

  // Tải câu hỏi dùng chung từ Supabase (thỏa mãn 4 điều kiện cốt lõi)
  const loadQuestions = async () => {
    if (!isOpen) return;
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const filter: QuestionBankFilter = {
        subject: filterSubject,
        teacherSubject: profile?.education_level === 'primary' ? undefined : (profile?.subject ?? ''),
        grade: filterGrade,
        educationLevel: profile?.education_level || undefined,
        allowedGrades: allowedGrades.length > 0 ? allowedGrades : undefined,
        topic: filterTopic !== 'all' ? filterTopic : undefined,
        level: filterLevel,
        questionType: filterType,
        searchQuery: searchQuery.trim() || undefined,
        page: currentPage,
        pageSize: pageSize,
      };

      const result = await fetchSharedQuestions(filter);
      setQuestions(result.items);
      setTotalCount(result.totalCount);
      setTotalPages(result.totalPages);
    } catch (err: any) {
      setErrorMessage(err.message || 'Không thể tải câu hỏi dùng chung từ CSDL.');
      setQuestions([]);
      setTotalCount(0);
      setTotalPages(1);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadQuestions();
    }
  }, [isOpen, filterSubject, filterGrade, filterTopic, filterLevel, filterType, currentPage, profile?.education_level]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCurrentPage(1);
    loadQuestions();
  };

  // Kiểm tra câu hỏi đã tồn tại trong đề thi chưa (để cảnh báo trùng)
  const isQuestionAlreadyInExam = (questionId: string, questionText: string): boolean => {
    return existingQuestions.some(
      (eq) => eq.originalQuestionId === questionId || eq.questionText.trim().toLowerCase() === questionText.trim().toLowerCase()
    );
  };

  // Thao tác chọn / bỏ chọn một câu hỏi
  const toggleSelectQuestion = (q: QuestionBankItem) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(q.id)) {
        next.delete(q.id);
      } else {
        next.set(q.id, q);
      }
      return next;
    });
  };

  // Chọn tất cả câu hỏi trên trang hiện tại
  const selectAllCurrentPage = () => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      questions.forEach((q) => {
        next.set(q.id, q);
      });
      return next;
    });
  };

  // Bỏ chọn tất cả
  const deselectAll = () => {
    setSelectedMap(new Map());
  };

  // Tính tổng điểm các câu đã chọn
  const totalSelectedPoints = Array.from(selectedMap.values()).reduce(
    (sum, q) => sum + (Number(q.points) || 1.0),
    0
  );

  // Xác nhận thêm các câu đã chọn vào bản nháp đề thi
  const handleConfirm = () => {
    const list = Array.from(selectedMap.values());
    if (list.length === 0) return;
    onConfirmAddQuestions(list);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div 
        className="relative w-full max-w-4xl max-h-[94vh] flex flex-col bg-surface rounded-2xl border border-border shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className="p-4 sm:p-5 border-b border-border bg-gradient-to-r from-primary-light/40 via-surface to-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-white shrink-0 shadow-xs">
              <Database className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-textPrimary">
                  Thêm câu hỏi từ Ngân hàng EduFlow
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                  <Sparkles className="h-3 w-3" /> Đã kiểm duyệt & công bố
                </span>
              </div>
              <p className="text-xs text-textSecondary mt-0.5">
                Tìm kiếm, lọc theo ma trận chuẩn GDPT và lựa chọn các câu hỏi đưa vào bản nháp đề thi
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-textSecondary hover:text-textPrimary hover:bg-slate-200/60 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Thanh Bộ lọc (Grid 6 cột) */}
        <div className="p-3 sm:p-4 border-b border-border bg-slate-50/80 space-y-3">
          <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo từ khóa nội dung câu hỏi, chủ đề, bài học..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-surface text-xs text-textPrimary placeholder:text-textSecondary/60 focus:border-primary focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold transition shrink-0"
            >
              Tìm kiếm
            </button>
          </form>

          {/* 5 Bộ lọc chi tiết */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            {/* Lọc Khối Lớp */}
            <div>
              <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">
                Khối lớp:
              </label>
              <select
                value={filterGrade}
                onChange={(e) => {
                  setFilterGrade(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-8 px-2 rounded-lg border border-border bg-surface text-xs text-textPrimary focus:border-primary focus:outline-none"
              >
                <option value="all">Tất cả lớp ({profile?.education_level ? getEducationLevelShortLabel(profile.education_level) : '1–12'})</option>
                {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map((g) => (
                  <option key={g} value={g}>Lớp {g}</option>
                ))}
              </select>
            </div>

            {/* Lọc Môn học */}
            <div>
              <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">
                Môn học:
              </label>
              {profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary' ? (
                profile?.subject?.trim() ? (
                  <select
                    value={filterSubject}
                    disabled
                    className="w-full h-8 px-2 rounded-lg border border-border bg-slate-50 text-xs text-textPrimary cursor-not-allowed font-semibold"
                    title={`Cố định theo môn của Thầy/Cô (${getEducationLevelShortLabel(profile.education_level)})`}
                  >
                    <option value={profile.subject}>{profile.subject} (Môn phụ trách)</option>
                  </select>
                ) : (
                  <select
                    value=""
                    disabled
                    className="w-full h-8 px-2 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-800"
                  >
                    <option value="">-- Chưa chọn môn --</option>
                  </select>
                )
              ) : profile?.education_level === 'primary' ? (
                <select
                  value={filterSubject}
                  onChange={(e) => {
                    setFilterSubject(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-8 px-2 rounded-lg border border-border bg-surface text-xs text-textPrimary focus:border-primary focus:outline-none"
                >
                  <option value="all">Tất cả môn học (Tiểu học)</option>
                  {getSubjectsForEducationLevel('primary').map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={filterSubject}
                  onChange={(e) => {
                    setFilterSubject(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-8 px-2 rounded-lg border border-border bg-surface text-xs text-textPrimary focus:border-primary focus:outline-none"
                >
                  <option value="all">Tất cả môn học</option>
                  {getSubjectsForEducationLevel(null).map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Lọc Chủ đề (động từ CSDL) */}
            <div>
              <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">
                Chủ đề:
              </label>
              <select
                value={filterTopic}
                onChange={(e) => {
                  setFilterTopic(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-8 px-2 rounded-lg border border-border bg-surface text-xs text-textPrimary focus:border-primary focus:outline-none"
              >
                <option value="all">Tất cả chủ đề</option>
                {taxonomy?.topics.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            {/* Lọc Mức độ nhận thức */}
            <div>
              <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">
                Mức độ:
              </label>
              <select
                value={filterLevel}
                onChange={(e) => {
                  setFilterLevel(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-8 px-2 rounded-lg border border-border bg-surface text-xs text-textPrimary focus:border-primary focus:outline-none"
              >
                <option value="all">Tất cả 4 mức độ</option>
                <option value="recognition">Nhận biết</option>
                <option value="understanding">Thông hiểu</option>
                <option value="application">Vận dụng</option>
                <option value="advanced">Vận dụng cao</option>
              </select>
            </div>

            {/* Lọc Loại câu hỏi (4 loại) */}
            <div>
              <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">
                Loại câu hỏi:
              </label>
              <select
                value={filterType}
                onChange={(e) => {
                  setFilterType(e.target.value as any);
                  setCurrentPage(1);
                }}
                className="w-full h-8 px-2 rounded-lg border border-border bg-surface text-xs text-textPrimary focus:border-primary focus:outline-none"
              >
                <option value="all">Tất cả dạng câu</option>
                <option value="mcq">Trắc nghiệm (MCQ)</option>
                <option value="true_false">Đúng / Sai</option>
                <option value="short_answer">Trả lời ngắn</option>
                <option value="essay">Tự luận</option>
              </select>
            </div>
          </div>
        </div>

        {/* Thanh công cụ Chọn nhanh & Thống kê số câu đã chọn */}
        <div className="px-4 py-2 bg-slate-100/90 border-b border-border flex items-center justify-between text-xs flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={selectAllCurrentPage}
              className="text-primary hover:underline font-semibold flex items-center gap-1"
            >
              <CheckSquare className="h-3.5 w-3.5" /> Chọn trang này
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              onClick={deselectAll}
              className="text-textSecondary hover:text-textPrimary font-semibold"
            >
              Bỏ chọn tất cả
            </button>
            <span className="text-slate-300">|</span>
            <span className="text-textSecondary">
              Tìm thấy: <strong>{totalCount}</strong> câu hỏi khả dụng
            </span>
          </div>

          {/* Badge tổng số câu và điểm */}
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary font-bold text-xs border border-primary/20">
              Đã chọn: {selectedMap.size} câu
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-xs border border-emerald-200">
              Tổng: {totalSelectedPoints.toFixed(2)} điểm
            </span>
          </div>
        </div>

        {/* Danh sách câu hỏi */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 no-scrollbar">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-textSecondary">
              <RefreshCw className="h-7 w-7 animate-spin text-primary" />
              <span className="text-xs font-semibold">Đang truy vấn kho câu hỏi dùng chung EduFlow...</span>
            </div>
          ) : errorMessage ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <strong>Lỗi kết nối:</strong>
                <p>{errorMessage}</p>
              </div>
            </div>
          ) : questions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-2 text-center text-textSecondary">
              <BookOpen className="h-10 w-10 text-slate-300" />
              <span className="text-sm font-bold text-textPrimary">Không tìm thấy câu hỏi phù hợp</span>
              <p className="text-xs max-w-md">
                Không có câu hỏi dùng chung nào khớp với tiêu chí lọc hiện tại. Thầy/Cô vui lòng nới rộng bộ lọc môn, lớp hoặc từ khóa tìm kiếm.
              </p>
            </div>
          ) : (
            questions.map((q) => {
              const isSelected = selectedMap.has(q.id);
              const isAlreadyInExam = isQuestionAlreadyInExam(q.id, q.questionText);

              return (
                <div
                  key={q.id}
                  onClick={() => toggleSelectQuestion(q)}
                  className={`p-3.5 rounded-xl border transition cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'border-primary bg-primary-light/30 shadow-xs ring-1 ring-primary/40'
                      : 'border-slate-200 bg-surface hover:border-primary/40 hover:bg-slate-50/50'
                  }`}
                >
                  {/* Dòng tiêu đề câu hỏi */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <div className="text-primary shrink-0">
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                      </div>

                      <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-primary text-white">
                        {q.subject} {q.grade}
                      </span>

                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        q.level === 'recognition' ? 'bg-blue-100 text-blue-800' :
                        q.level === 'understanding' ? 'bg-emerald-100 text-emerald-800' :
                        q.level === 'application' ? 'bg-amber-100 text-amber-800' :
                        'bg-purple-100 text-purple-800'
                      }`}>
                        {q.level === 'recognition' ? 'Nhận biết' : q.level === 'understanding' ? 'Thông hiểu' : q.level === 'application' ? 'Vận dụng' : 'Vận dụng cao'}
                      </span>

                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                        {q.questionType === 'mcq' ? 'Trắc nghiệm 1 đáp án' :
                         q.questionType === 'true_false' ? 'Đúng/Sai' :
                         q.questionType === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'}
                      </span>

                      <span className="text-[11px] font-bold text-emerald-700">
                        {q.points} điểm
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {isAlreadyInExam && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" /> Đã có trong đề
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewingQuestion(q);
                        }}
                        className="h-7 px-2.5 rounded-lg border border-border bg-surface hover:bg-slate-100 text-[11px] font-semibold text-textPrimary flex items-center gap-1 transition"
                      >
                        <Eye className="h-3.5 w-3.5 text-primary" />
                        <span>Xem trước</span>
                      </button>
                    </div>
                  </div>

                  {/* Nội dung tóm tắt câu hỏi */}
                  <p className="text-xs sm:text-sm font-medium text-textPrimary leading-relaxed line-clamp-3">
                    {q.questionText}
                  </p>

                  {/* Chi tiết phụ thuộc dạng câu */}
                  {q.questionType === 'mcq' && q.options && q.options.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] text-textSecondary">
                      {q.options.slice(0, 4).map((opt, idx) => (
                        <div key={idx} className="p-1.5 rounded bg-slate-50 border border-slate-200/80 truncate">
                          {opt}
                        </div>
                      ))}
                    </div>
                  )}

                  {q.questionType === 'true_false' && q.subQuestions && q.subQuestions.length > 0 && (
                    <div className="text-[11px] text-textSecondary italic">
                      Gồm {q.subQuestions.length} mệnh đề thành phần đánh giá Đúng/Sai.
                    </div>
                  )}

                  {q.questionType === 'essay' && q.answerRubric && (
                    <div className="text-[11px] text-emerald-800 font-medium">
                      ✓ Đầy đủ Rubric chấm điểm và bài giải chi tiết bám sát GDPT 2018.
                    </div>
                  )}

                  {/* Footer thông tin bài học & bộ sách */}
                  <div className="flex items-center justify-between text-[10px] text-textSecondary pt-1 border-t border-slate-100">
                    <span>
                      {q.topic} • {q.lesson}
                    </span>
                    <span>
                      {q.textbook || 'Chung'} ({q.curriculumStandard || 'GDPT 2018'})
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Phân trang & Nút thêm câu hỏi vào đề */}
        <div className="p-3 sm:p-4 border-t border-border bg-slate-50/90 flex items-center justify-between gap-3 flex-wrap">
          {/* Phân trang */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1 || isLoading}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              className="h-8 px-2.5 rounded-lg border border-border bg-surface hover:bg-slate-100 text-xs font-semibold text-textPrimary disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Trước</span>
            </button>

            <span className="text-xs text-textSecondary font-medium px-1">
              Trang <strong>{currentPage}</strong> / {totalPages || 1}
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages || isLoading}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 rounded-lg border border-border bg-surface hover:bg-slate-100 text-xs font-semibold text-textPrimary disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
            >
              <span>Sau</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Nút Hủy & Thêm câu hỏi */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-border bg-surface hover:bg-slate-100 text-xs font-semibold text-textPrimary transition"
            >
              Hủy
            </button>

            <button
              type="button"
              disabled={selectedMap.size === 0}
              onClick={handleConfirm}
              className="h-9 px-5 rounded-xl bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold shadow-xs transition flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="h-4 w-4" />
              <span>
                Thêm {selectedMap.size} câu đã chọn vào bản nháp đề thi ({totalSelectedPoints.toFixed(2)}đ)
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Modal Xem trước chi tiết câu hỏi */}
      {previewingQuestion && (
        <QuestionPreviewModal
          isOpen={!!previewingQuestion}
          onClose={() => setPreviewingQuestion(null)}
          question={previewingQuestion}
          isAlreadySelected={selectedMap.has(previewingQuestion.id)}
          onSelectForExam={(q) => {
            toggleSelectQuestion(q);
          }}
        />
      )}
    </div>
  );
};
