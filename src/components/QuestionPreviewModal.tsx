import React, { useState } from 'react';
import { 
  X, 
  Eye, 
  GraduationCap, 
  CheckCircle2, 
  Plus, 
  Copy, 
  Award,
  Sparkles,
  BookOpen
} from 'lucide-react';
import type { QuestionBankItem } from '../types';

interface QuestionPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  question: QuestionBankItem | null;
  onSelectForExam?: (question: QuestionBankItem) => void;
  onDuplicateToPersonal?: (question: QuestionBankItem) => void;
  isAlreadySelected?: boolean;
}

export const QuestionPreviewModal: React.FC<QuestionPreviewModalProps> = ({
  isOpen,
  onClose,
  question,
  onSelectForExam,
  onDuplicateToPersonal,
  isAlreadySelected = false,
}) => {
  // Chế độ xem: 'student' (ẩn đáp án) | 'teacher' (hiển thị đáp án & rubric)
  const [viewMode, setViewMode] = useState<'student' | 'teacher'>('teacher');
  // Lựa chọn thử nghiệm của học sinh trong chế độ xem học sinh (chỉ để tương tác trực quan)
  const [studentSelectedOption, setStudentSelectedOption] = useState<string>('');
  const [studentTfAnswers, setStudentTfAnswers] = useState<Record<string, string>>({});
  const [studentShortAnswer, setStudentShortAnswer] = useState<string>('');

  if (!isOpen || !question) return null;

  const getLevelLabel = (lvl: string) => {
    switch (lvl) {
      case 'recognition': return { label: 'Nhận biết', color: 'bg-blue-50 text-blue-700 border-blue-200' };
      case 'understanding': return { label: 'Thông hiểu', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
      case 'application': return { label: 'Vận dụng', color: 'bg-amber-50 text-amber-700 border-amber-200' };
      case 'advanced': return { label: 'Vận dụng cao', color: 'bg-purple-50 text-purple-700 border-purple-200' };
      default: return { label: 'Nhận biết', color: 'bg-slate-50 text-slate-700 border-slate-200' };
    }
  };

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'mcq': return 'Trắc nghiệm 1 đáp án (MCQ)';
      case 'true_false': return 'Đúng / Sai (Nhiều ý)';
      case 'short_answer': return 'Trả lời ngắn';
      case 'essay': return 'Tự luận';
      default: return 'Trắc nghiệm';
    }
  };

  const levelInfo = getLevelLabel(question.level);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div 
        className="relative w-full max-w-3xl max-h-[92vh] flex flex-col bg-surface rounded-2xl border border-border shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className="p-4 sm:p-5 border-b border-border bg-slate-50/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary shrink-0">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-textPrimary truncate">
                  Xem trước câu hỏi
                </h3>
                {question.isShared ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/20 flex items-center gap-1">
                    <Sparkles className="h-3 w-3" /> Ngân hàng EduFlow dùng chung
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    Kho cá nhân giáo viên
                  </span>
                )}
              </div>
              <p className="text-[11px] text-textSecondary truncate mt-0.5">
                Môn: {question.subject} • Khối {question.grade} • {question.chapter || question.topic}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-textSecondary hover:text-textPrimary hover:bg-slate-200/60 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Thanh chuyển chế độ: Đề phát học sinh VS Đáp án giáo viên */}
        <div className="px-4 sm:px-5 py-2.5 bg-slate-100/70 border-b border-border flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 p-1 bg-surface rounded-xl border border-border shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('student')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                viewMode === 'student'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-textSecondary hover:text-textPrimary hover:bg-slate-50'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Đề phát cho học sinh (Ẩn đáp án)</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('teacher')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                viewMode === 'teacher'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-textSecondary hover:text-textPrimary hover:bg-slate-50'
              }`}
            >
              <GraduationCap className="h-3.5 w-3.5" />
              <span>Đáp án dành cho giáo viên (Đầy đủ Rubric)</span>
            </button>
          </div>

          {/* Badges thông tin */}
          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
            <span className={`px-2 py-0.5 rounded-md font-semibold border ${levelInfo.color}`}>
              {levelInfo.label}
            </span>
            <span className="px-2 py-0.5 rounded-md font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              {getTypeLabel(question.questionType)}
            </span>
            <span className="px-2 py-0.5 rounded-md font-bold text-emerald-700 bg-emerald-50 border border-emerald-200">
              {question.points} điểm
            </span>
          </div>
        </div>

        {/* Nội dung câu hỏi theo 2 chế độ */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 no-scrollbar">
          {/* Thông báo chế độ học sinh */}
          {viewMode === 'student' && (
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-800 flex items-center gap-2">
              <Eye className="h-4 w-4 text-primary shrink-0" />
              <span>
                <strong>Chế độ phát đề:</strong> Mọi đáp án đúng, lời giải chi tiết và rubric chấm điểm đã được ẩn hoàn toàn để bảo mật đề thi.
              </span>
            </div>
          )}

          {/* Nội dung câu hỏi */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-textSecondary uppercase tracking-wide">
              Nội dung câu hỏi:
            </span>
            <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 text-sm font-medium text-textPrimary leading-relaxed whitespace-pre-wrap">
              {question.questionText}
            </div>
          </div>

          {/* ================================================================================= */}
          {/* LOẠI A: TRẮC NGHIỆM 1 ĐÁP ÁN (MCQ)                                                */}
          {/* ================================================================================= */}
          {question.questionType === 'mcq' && (
            <div className="space-y-3">
              <span className="text-xs font-bold text-textSecondary uppercase tracking-wide">
                Các phương án lựa chọn:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {question.options.map((opt, idx) => {
                  const letter = ['A', 'B', 'C', 'D'][idx] || String.fromCharCode(65 + idx);
                  const isCorrect = viewMode === 'teacher' && question.correctAnswer?.trim().toUpperCase() === letter;
                  const isStudentPicked = viewMode === 'student' && studentSelectedOption === letter;

                  return (
                    <div
                      key={idx}
                      onClick={() => viewMode === 'student' && setStudentSelectedOption(letter)}
                      className={`p-3 rounded-xl border text-xs sm:text-sm font-medium transition cursor-pointer flex items-center gap-3 ${
                        viewMode === 'teacher'
                          ? isCorrect
                            ? 'border-emerald-500 bg-emerald-50/90 text-emerald-950 font-bold shadow-xs ring-1 ring-emerald-400'
                            : 'border-slate-200 bg-surface text-slate-700'
                          : isStudentPicked
                          ? 'border-primary bg-primary-light/40 text-primary font-bold shadow-xs'
                          : 'border-slate-200 bg-surface hover:border-primary/40 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        viewMode === 'teacher'
                          ? isCorrect
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                          : isStudentPicked
                          ? 'bg-primary text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}>
                        {letter}
                      </div>

                      <span className="flex-1 leading-snug">{opt}</span>

                      {viewMode === 'teacher' && isCorrect && (
                        <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Đáp án đúng
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================================================================================= */}
          {/* LOẠI B: ĐÚNG / SAI NHIỀU MỆNH ĐỀ (TRUE/FALSE)                                     */}
          {/* ================================================================================= */}
          {question.questionType === 'true_false' && (
            <div className="space-y-3">
              <span className="text-xs font-bold text-textSecondary uppercase tracking-wide">
                Các mệnh đề đánh giá Đúng / Sai ({question.subQuestions?.length || 0} ý):
              </span>

              {question.subQuestions && question.subQuestions.length > 0 ? (
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-textSecondary font-bold">
                        <th className="p-3 text-left w-12">#</th>
                        <th className="p-3 text-left">Mệnh đề khẳng định</th>
                        <th className="p-3 text-center w-28">Đúng</th>
                        <th className="p-3 text-center w-28">Sai</th>
                        {viewMode === 'teacher' && (
                          <th className="p-3 text-center w-28">Điểm</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-surface">
                      {question.subQuestions.map((sub, idx) => {
                        const isTrue = sub.correctAnswer === 'Đúng' || sub.correctAnswer === 'True' || sub.correctAnswer === 'true';
                        const isFalse = sub.correctAnswer === 'Sai' || sub.correctAnswer === 'False' || sub.correctAnswer === 'false';
                        const studentChoice = studentTfAnswers[sub.id || String(idx)];

                        return (
                          <tr key={sub.id || idx} className="hover:bg-slate-50/60 transition">
                            <td className="p-3 font-bold text-primary text-center">
                              {String.fromCharCode(97 + idx)})
                            </td>
                            <td className="p-3 font-medium text-textPrimary leading-snug">
                              {sub.statement}
                              {viewMode === 'teacher' && sub.explanation && (
                                <p className="text-[11px] text-textSecondary italic mt-1">
                                  Giải thích: {sub.explanation}
                                </p>
                              )}
                            </td>
                            {/* Cột Đúng */}
                            <td className="p-3 text-center">
                              {viewMode === 'teacher' ? (
                                isTrue ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                    <CheckCircle2 className="h-3 w-3" /> Đúng
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setStudentTfAnswers(prev => ({ ...prev, [sub.id || String(idx)]: 'Đúng' }))}
                                  className={`px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                                    studentChoice === 'Đúng'
                                      ? 'border-primary bg-primary text-white'
                                      : 'border-slate-200 bg-surface hover:border-primary/40'
                                  }`}
                                >
                                  Đúng
                                </button>
                              )}
                            </td>
                            {/* Cột Sai */}
                            <td className="p-3 text-center">
                              {viewMode === 'teacher' ? (
                                isFalse ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                    <CheckCircle2 className="h-3 w-3" /> Sai
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setStudentTfAnswers(prev => ({ ...prev, [sub.id || String(idx)]: 'Sai' }))}
                                  className={`px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                                    studentChoice === 'Sai'
                                      ? 'border-primary bg-primary text-white'
                                      : 'border-slate-200 bg-surface hover:border-primary/40'
                                  }`}
                                >
                                  Sai
                                </button>
                              )}
                            </td>
                            {viewMode === 'teacher' && (
                              <td className="p-3 text-center font-bold text-slate-700">
                                {sub.points !== undefined ? `${sub.points}đ` : '0.25đ'}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-textSecondary italic">
                  Chưa có dữ liệu mệnh đề thành phần cho câu hỏi này.
                </div>
              )}
            </div>
          )}

          {/* ================================================================================= */}
          {/* LOẠI C: TRẢ LỜI NGẮN (SHORT ANSWER)                                               */}
          {/* ================================================================================= */}
          {question.questionType === 'short_answer' && (
            <div className="space-y-3">
              <span className="text-xs font-bold text-textSecondary uppercase tracking-wide">
                Ô trả lời kết quả ngắn:
              </span>

              {viewMode === 'student' ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={studentShortAnswer}
                    onChange={(e) => setStudentShortAnswer(e.target.value)}
                    placeholder="Học sinh nhập kết quả số hoặc câu trả lời ngắn vào đây..."
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-surface text-sm focus:border-primary focus:outline-none"
                  />
                  <p className="text-[11px] text-textSecondary italic">
                    Lưu ý: Chỉ điền giá trị kết quả, số học hoặc từ khóa yêu cầu theo đề bài.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-900">
                      Đáp án chuẩn đối chiếu:
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-600 text-white">
                      Khớp chính xác
                    </span>
                  </div>
                  <div className="text-base font-bold text-emerald-800 font-mono bg-white p-2.5 rounded-lg border border-emerald-200">
                    {question.correctAnswer || '(Chưa có giá trị đáp án)'}
                  </div>
                  {question.solutionExplanation && (
                    <p className="text-xs text-emerald-900/80 pt-1">
                      <strong>Quy tắc & Hướng dẫn:</strong> {question.solutionExplanation}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================================================================================= */}
          {/* LOẠI D: TỰ LUẬN (ESSAY) KÈM RUBRIC CHẤM ĐIỂM                                      */}
          {/* ================================================================================= */}
          {question.questionType === 'essay' && (
            <div className="space-y-4">
              {viewMode === 'student' ? (
                <div className="space-y-2">
                  <span className="text-xs font-bold text-textSecondary uppercase tracking-wide">
                    Phần trình bày bài làm của học sinh:
                  </span>
                  <div className="w-full h-32 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-400 italic flex items-center justify-center text-center">
                    (Khu vực trình bày lời giải chi tiết và lập luận của học sinh khi làm bài)
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Hướng dẫn giải */}
                  {question.solutionExplanation && (
                    <div className="space-y-1.5">
                      <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                        <Award className="h-4 w-4 text-emerald-600" /> Hướng dẫn giải chi tiết:
                      </span>
                      <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 text-xs sm:text-sm text-emerald-950 font-medium whitespace-pre-wrap leading-relaxed">
                        {question.solutionExplanation}
                      </div>
                    </div>
                  )}

                  {/* Rubric chấm điểm */}
                  {question.answerRubric && (
                    <div className="space-y-2">
                      <span className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-primary" /> Rubric thang điểm chi tiết:
                      </span>

                      {/* Tiêu chí thành phần */}
                      {Array.isArray(question.answerRubric.criteria) && question.answerRubric.criteria.length > 0 ? (
                        <div className="rounded-xl border border-slate-200 overflow-hidden text-xs">
                          <table className="w-full border-collapse">
                            <thead>
                              <tr className="bg-slate-100 border-b border-slate-200 text-textSecondary font-bold">
                                <th className="p-2.5 text-left w-12">#</th>
                                <th className="p-2.5 text-left">Ý / Tiêu chí chấm</th>
                                <th className="p-2.5 text-right w-24">Thang điểm</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 bg-surface">
                              {question.answerRubric.criteria.map((cr: any, idx: number) => (
                                <tr key={idx} className="hover:bg-slate-50/60">
                                  <td className="p-2.5 text-primary font-bold text-center">
                                    {idx + 1}
                                  </td>
                                  <td className="p-2.5 text-slate-800 leading-snug">
                                    {cr.criterion || cr.description || JSON.stringify(cr)}
                                  </td>
                                  <td className="p-2.5 text-right font-bold text-emerald-700">
                                    +{cr.points}đ
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="bg-slate-50 font-bold border-t border-slate-200">
                                <td colSpan={2} className="p-2.5 text-right text-textPrimary">
                                  Tổng điểm câu tự luận:
                                </td>
                                <td className="p-2.5 text-right text-emerald-800 font-bold">
                                  {question.answerRubric.totalPoints || question.points}đ
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700">
                          {JSON.stringify(question.answerRubric, null, 2)}
                        </div>
                      )}

                      {/* Đáp án mẫu nếu có */}
                      {question.answerRubric.sampleAnswer && (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                          <span className="font-bold text-textPrimary block">Bài giải mẫu chuẩn:</span>
                          <p className="whitespace-pre-wrap">{question.answerRubric.sampleAnswer}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Thông tin chuẩn GDPT & Nguồn tham khảo (Chỉ hiển thị cho Giáo viên) */}
          {viewMode === 'teacher' && (
            <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs text-textSecondary flex-wrap gap-2">
              <div>
                <span className="font-semibold text-textPrimary">Chuẩn chương trình:</span> {question.curriculumStandard || 'GDPT 2018'} • 
                <span className="font-semibold text-textPrimary ml-1.5">Bộ sách:</span> {question.textbook || 'Chung'}
              </div>
              <div>
                <span className="font-semibold text-textPrimary">Nguồn:</span> {question.source || 'Ngân hàng EduFlow'}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 sm:p-5 border-t border-border bg-slate-50/80 flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl border border-border bg-surface hover:bg-slate-100 text-xs font-semibold text-textPrimary transition"
          >
            Đóng xem trước
          </button>

          <div className="flex items-center gap-2">
            {/* Nút Tạo bản sao cá nhân nếu là câu hỏi dùng chung */}
            {question.isShared && onDuplicateToPersonal && (
              <button
                type="button"
                onClick={() => {
                  onDuplicateToPersonal(question);
                  onClose();
                }}
                className="h-9 px-3 rounded-xl border border-border bg-surface hover:bg-slate-100 text-xs font-semibold text-textPrimary transition flex items-center gap-1.5"
                title="Tạo bản sao riêng để tự do chỉnh sửa câu này"
              >
                <Copy className="h-3.5 w-3.5 text-textSecondary" />
                <span>Lưu bản sao riêng</span>
              </button>
            )}

            {/* Nút Đưa vào đề thi */}
            {onSelectForExam && (
              <button
                type="button"
                disabled={isAlreadySelected}
                onClick={() => {
                  onSelectForExam(question);
                  onClose();
                }}
                className={`h-9 px-4 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs ${
                  isAlreadySelected
                    ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                    : 'bg-primary hover:bg-primary-hover active:scale-95 text-white'
                }`}
              >
                {isAlreadySelected ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Đã có trong đề</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Chọn câu này vào đề thi</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
