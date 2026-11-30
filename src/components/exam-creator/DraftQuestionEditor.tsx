import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, Plus, Trash2, Save, X, AlertTriangle, ShieldCheck } from 'lucide-react';
import type { ExamQuestion, SubQuestionItem } from '../../types';
import { EduFlowModal } from '../ui/EduFlowModal';

interface DraftQuestionEditorProps {
  isOpen: boolean;
  question: ExamQuestion | null;
  onClose: () => void;
  onSave: (updated: ExamQuestion) => void;
}

const TYPE_LABELS: Record<string, string> = {
  mcq: 'Trắc nghiệm',
  true_false: 'Đúng / Sai',
  short_answer: 'Trả lời ngắn',
  essay: 'Tự luận',
};

const LEVEL_LABELS: Record<string, string> = {
  recognition: 'Nhận biết',
  understanding: 'Thông hiểu',
  application: 'Vận dụng',
  advanced: 'Vận dụng cao',
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

/**
 * Trình soạn câu hỏi CHỈ DÀNH CHO BẢN NHÁP ĐỀ CÁ NHÂN.
 * - Mọi thay đổi chỉ nằm trong object `draft question` do component cha giữ.
 * - Không có bất kỳ lời gọi Supabase / question_bank nào ở đây.
 * - `originalQuestionId` được giữ nguyên để truy xuất nguồn, nhưng không ghi ngược.
 */
export const DraftQuestionEditor: React.FC<DraftQuestionEditorProps> = ({
  isOpen,
  question,
  onClose,
  onSave,
}) => {
  const [questionText, setQuestionText] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [correctAnswer, setCorrectAnswer] = useState('');
  const [solutionExplanation, setSolutionExplanation] = useState('');
  const [points, setPoints] = useState<number>(1);
  const [level, setLevel] = useState<ExamQuestion['level']>('recognition');
  const [subQuestions, setSubQuestions] = useState<SubQuestionItem[]>([]);
  const [rubricCriteria, setRubricCriteria] = useState<Array<{ criterion: string; points: number }>>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !question) return;

    setQuestionText(question.questionText || '');
    setOptions(
      question.options && question.options.length > 0
        ? [...question.options]
        : ['', '', '', '']
    );
    setCorrectAnswer(question.correctAnswer || '');
    setSolutionExplanation(question.solutionExplanation || '');
    setPoints(Number(question.points) || 1);
    setLevel(question.level || 'recognition');

    setSubQuestions(
      question.subQuestions && question.subQuestions.length > 0
        ? JSON.parse(JSON.stringify(question.subQuestions))
        : [
            { id: 'a', statement: '', correctAnswer: 'Đúng', points: 0.25 },
            { id: 'b', statement: '', correctAnswer: 'Đúng', points: 0.25 },
            { id: 'c', statement: '', correctAnswer: 'Đúng', points: 0.25 },
            { id: 'd', statement: '', correctAnswer: 'Đúng', points: 0.25 },
          ]
    );

    const rubric = (question.answerRubric as any)?.criteria;
    setRubricCriteria(
      Array.isArray(rubric) && rubric.length > 0
        ? rubric.map((c: any) => ({
            criterion: c.criterion || c.step || '',
            points: Number(c.points) || 0,
          }))
        : [
            { criterion: 'Trình bày đúng lời giải / bước 1', points: 0.5 },
            { criterion: 'Kết quả đúng', points: 0.5 },
          ]
    );

    setError(null);
  }, [isOpen, question]);

  const type = question?.type || 'mcq';

  const optionsValid = useMemo(
    () => options.filter((o) => o.trim().length > 0).length >= 2,
    [options]
  );

  if (!isOpen || !question) return null;

  const handleSave = () => {
    const text = questionText.trim();
    if (text.length < 5) {
      setError('Nội dung câu hỏi phải có ít nhất 5 ký tự.');
      return;
    }

    const pts = Number(points);
    if (!Number.isFinite(pts) || pts <= 0) {
      setError('Điểm của câu hỏi phải là số lớn hơn 0.');
      return;
    }

    const updated: ExamQuestion = {
      ...question,
      questionText: text,
      level,
      points: Number(pts.toFixed(2)),
      solutionExplanation,
    };

    if (type === 'mcq') {
      const cleaned = options.map((o, i) => {
        const trimmed = o.trim();
        if (!trimmed) return '';
        // Giữ tiền tố "A. " chuẩn nếu người dùng gõ lại nội dung
        const withoutPrefix = trimmed.replace(/^[A-D][.)]\s*/i, '');
        return `${OPTION_LETTERS[i]}. ${withoutPrefix}`;
      });

      if (cleaned.filter(Boolean).length < 2) {
        setError('Câu trắc nghiệm cần ít nhất 2 phương án có nội dung.');
        return;
      }
      if (!correctAnswer) {
        setError('Vui lòng chọn đáp án đúng (A, B, C hoặc D).');
        return;
      }

      updated.options = cleaned.filter(Boolean);
      updated.correctAnswer = correctAnswer;
    } else if (type === 'true_false') {
      const cleanedSubs = subQuestions
        .filter((s) => s.statement.trim().length > 0)
        .map((s, idx) => ({
          ...s,
          id: OPTION_LETTERS[idx] ? OPTION_LETTERS[idx].toLowerCase() : String(idx + 1),
          statement: s.statement.trim(),
        }));

      if (cleanedSubs.length === 0) {
        setError('Câu Đúng/Sai cần ít nhất 1 mệnh đề.');
        return;
      }

      updated.subQuestions = cleanedSubs;
      updated.options = undefined;
      updated.correctAnswer = cleanedSubs
        .map((s, idx) => `${OPTION_LETTERS[idx] || idx + 1}: ${s.correctAnswer}`)
        .join('; ');
    } else if (type === 'short_answer') {
      if (!correctAnswer.trim()) {
        setError('Vui lòng nhập đáp số chuẩn cho câu trả lời ngắn.');
        return;
      }
      updated.correctAnswer = correctAnswer.trim();
      updated.options = undefined;
    } else if (type === 'essay') {
      const cleanedCriteria = rubricCriteria
        .filter((c) => c.criterion.trim().length > 0)
        .map((c) => ({ criterion: c.criterion.trim(), points: Number(c.points) || 0 }));

      if (cleanedCriteria.length === 0) {
        setError('Câu tự luận cần ít nhất 1 tiêu chí Rubric chấm điểm.');
        return;
      }

      const totalRubricPoints = cleanedCriteria.reduce((acc, c) => acc + c.points, 0);
      updated.answerRubric = {
        ...(question.answerRubric || {}),
        criteria: cleanedCriteria,
        totalPoints: Number(totalRubricPoints.toFixed(2)),
      };
      updated.correctAnswer = correctAnswer.trim();
      updated.options = undefined;
    }

    onSave(updated);
  };

  return (
    <EduFlowModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="max-w-3xl"
      icon={
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20">
          <Edit3 className="h-5 w-5" />
        </span>
      }
      title={`Sửa câu ${question.questionNumber} trong bản nháp`}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold text-slate-700">
            {TYPE_LABELS[type] || type}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700">
            <ShieldCheck className="h-3 w-3" />
            Chỉ thay đổi bản nháp của bạn — ngân hàng gốc không bị ảnh hưởng
          </span>
        </span>
      }
    >
      <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Nội dung câu hỏi */}
        <div className="space-y-1">
          <label className="font-bold text-slate-700 block">Nội dung câu hỏi</label>
          <textarea
            rows={4}
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            className="w-full rounded-xl border border-border p-2.5 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary/20"
            placeholder="Nhập nội dung câu hỏi..."
          />
          <p className="text-[10px] text-textSecondary">
            Hỗ trợ công thức dạng LaTeX (\frac, \sqrt) và ký hiệu Unicode.
          </p>
        </div>

        {/* Điểm & Mức độ */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">Điểm của câu</label>
            <input
              type="number"
              inputMode="decimal"
              step={0.25}
              min={0.25}
              max={10}
              value={points}
              onChange={(e) => setPoints(Number(e.target.value))}
              className="w-full rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold"
            />
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">Mức độ nhận thức</label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as ExamQuestion['level'])}
              className="w-full rounded-lg border border-border px-2.5 py-1.5 text-xs"
            >
              {Object.entries(LEVEL_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* MCQ */}
        {type === 'mcq' && (
          <div className="space-y-2">
            <label className="font-bold text-slate-700 block">Phương án trả lời</label>
            <p className="text-[10px] text-textSecondary">
              Tích chọn ô tròn để chọn đáp án đúng. Không cần gõ tiền tố "A." — hệ thống tự thêm.
            </p>

            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectAnswer(OPTION_LETTERS[idx])}
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${
                    correctAnswer === OPTION_LETTERS[idx]
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 text-transparent hover:border-slate-400'
                  }`}
                  title={`Chọn ${OPTION_LETTERS[idx]} là đáp án đúng`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                </button>
                <span className="w-4 text-[11px] font-bold text-slate-600">
                  {OPTION_LETTERS[idx]}
                </span>
                <input
                  type="text"
                  value={opt.replace(/^[A-D][.)]\s*/i, '')}
                  onChange={(e) => {
                    const next = [...options];
                    next[idx] = e.target.value;
                    setOptions(next);
                  }}
                  placeholder={`Nội dung phương án ${OPTION_LETTERS[idx]}`}
                  className="flex-1 rounded-lg border border-border px-2.5 py-1.5 text-xs"
                />
              </div>
            ))}

            {correctAnswer && (
              <p className="text-[11px] font-semibold text-emerald-700">
                Đáp án đúng: {correctAnswer}
              </p>
            )}
            {!optionsValid && (
              <p className="text-[11px] text-amber-700">
                Cần tối thiểu 2 phương án có nội dung.
              </p>
            )}
          </div>
        )}

        {/* Đúng / Sai */}
        {type === 'true_false' && (
          <div className="space-y-2">
            <label className="font-bold text-slate-700 block">Các mệnh đề Đúng / Sai</label>
            {subQuestions.map((sub, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-4 text-[11px] font-bold text-slate-600 uppercase">
                  {OPTION_LETTERS[idx] || idx + 1}
                </span>
                <input
                  type="text"
                  value={sub.statement}
                  onChange={(e) => {
                    const next = [...subQuestions];
                    next[idx] = { ...next[idx], statement: e.target.value };
                    setSubQuestions(next);
                  }}
                  placeholder={`Mệnh đề ${OPTION_LETTERS[idx] || idx + 1}`}
                  className="flex-1 rounded-lg border border-border px-2.5 py-1.5 text-xs"
                />
                <select
                  value={sub.correctAnswer}
                  onChange={(e) => {
                    const next = [...subQuestions];
                    next[idx] = { ...next[idx], correctAnswer: e.target.value };
                    setSubQuestions(next);
                  }}
                  className="w-20 rounded-lg border border-border px-1.5 py-1.5 text-xs font-semibold"
                >
                  <option value="Đúng">Đúng</option>
                  <option value="Sai">Sai</option>
                </select>
                <button
                  type="button"
                  onClick={() => setSubQuestions(subQuestions.filter((_, i) => i !== idx))}
                  className="p-1 rounded text-rose-600 hover:bg-rose-50"
                  title="Xóa mệnh đề"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() =>
                setSubQuestions([
                  ...subQuestions,
                  {
                    id: String(subQuestions.length + 1),
                    statement: '',
                    correctAnswer: 'Đúng',
                    points: 0.25,
                  },
                ])
              }
              className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
            >
              <Plus className="h-3 w-3" />
              <span>Thêm mệnh đề</span>
            </button>
          </div>
        )}

        {/* Trả lời ngắn */}
        {type === 'short_answer' && (
          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">Đáp số chuẩn</label>
            <input
              type="text"
              value={correctAnswer}
              onChange={(e) => setCorrectAnswer(e.target.value)}
              placeholder="Ví dụ: 325 hoặc x = 3"
              className="w-full rounded-lg border border-border px-2.5 py-1.5 text-xs"
            />
          </div>
        )}

        {/* Tự luận */}
        {type === 'essay' && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="font-bold text-slate-700 block">Đáp án / Kết quả chuẩn</label>
              <textarea
                rows={2}
                value={correctAnswer}
                onChange={(e) => setCorrectAnswer(e.target.value)}
                placeholder="Ví dụ: M = 325"
                className="w-full rounded-lg border border-border p-2.5 text-xs"
              />
            </div>

            <div className="space-y-2">
              <label className="font-bold text-slate-700 block">Tiêu chí chấm (Rubric)</label>
              {rubricCriteria.map((c, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={c.criterion}
                    onChange={(e) => {
                      const next = [...rubricCriteria];
                      next[idx] = { ...next[idx], criterion: e.target.value };
                      setRubricCriteria(next);
                    }}
                    placeholder={`Tiêu chí ${idx + 1}`}
                    className="flex-1 rounded-lg border border-border px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="number"
              inputMode="decimal"
                    step={0.25}
                    min={0}
                    value={c.points}
                    onChange={(e) => {
                      const next = [...rubricCriteria];
                      next[idx] = { ...next[idx], points: Number(e.target.value) };
                      setRubricCriteria(next);
                    }}
                    className="w-20 rounded-lg border border-border px-2 py-1.5 text-xs text-center font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => setRubricCriteria(rubricCriteria.filter((_, i) => i !== idx))}
                    className="p-1 rounded text-rose-600 hover:bg-rose-50"
                    title="Xóa tiêu chí"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  setRubricCriteria([...rubricCriteria, { criterion: '', points: 0.5 }])
                }
                className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
              >
                <Plus className="h-3 w-3" />
                <span>Thêm tiêu chí</span>
              </button>
            </div>
          </div>
        )}

        {/* Lời giải */}
        <div className="space-y-1">
          <label className="font-bold text-slate-700 block">Lời giải / Hướng dẫn chấm</label>
          <textarea
            rows={3}
            value={solutionExplanation}
            onChange={(e) => setSolutionExplanation(e.target.value)}
            className="w-full rounded-xl border border-border p-2.5 text-xs leading-relaxed"
            placeholder="Diễn giải cách giải, các bước chấm điểm..."
          />
        </div>

        {question.originalQuestionId && (
          <p className="text-[10px] text-textSecondary font-mono">
            Câu hỏi gốc tham chiếu: {question.originalQuestionId}
          </p>
        )}
      </div>

      <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3 flex items-center justify-end gap-2 gap-y-1 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
        >
          <X className="h-3.5 w-3.5" />
          <span>Hủy</span>
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-bold text-white hover:bg-primary-hover transition active:scale-95"
        >
          <Save className="h-3.5 w-3.5" />
          <span>Lưu vào bản nháp</span>
        </button>
      </div>
    </EduFlowModal>
  );
};
