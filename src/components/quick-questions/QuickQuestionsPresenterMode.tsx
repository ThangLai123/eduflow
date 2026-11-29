import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lightbulb,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  X,
} from 'lucide-react';
import {
  COGNITIVE_LEVEL_META,
  QUICK_QUESTION_OPTION_LETTERS,
  QUICK_QUESTION_PURPOSE_META,
  QUICK_QUESTION_TYPE_META,
  getQuestionDisplayAnswer,
  shuffleQuickQuestionsWithCorrectMapping,
  type QuickQuestionItem,
  type StructuredQuickQuestionsContent,
} from '../../types/quickQuestions';

interface QuickQuestionsPresenterModeProps {
  title: string;
  content: StructuredQuickQuestionsContent;
  initialQuestionIndex?: number;
  onExit: () => void;
}

type FontScale = 'normal' | 'large' | 'xlarge';

export const QuickQuestionsPresenterMode: React.FC<QuickQuestionsPresenterModeProps> = ({
  title,
  content,
  initialQuestionIndex = 0,
  onExit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isShuffled, setIsShuffled] = useState(false);
  const [shuffledQuestions, setShuffledQuestions] = useState<QuickQuestionItem[]>(content.questions);
  const [currentIndex, setCurrentIndex] = useState(
    Math.max(0, Math.min(content.questions.length - 1, initialQuestionIndex))
  );
  const [isAnswerRevealed, setIsAnswerRevealed] = useState(false);
  const [isHintRevealed, setIsHintRevealed] = useState(false);
  const [fontScale, setFontScale] = useState<FontScale>('large');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Đồng hồ đếm ngược tùy chọn
  const [timerPresetSec, setTimerPresetSec] = useState<number>(0);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [autoAdvanceOnTimeout, setAutoAdvanceOnTimeout] = useState(false);

  useEffect(() => {
    setShuffledQuestions(
      isShuffled ? shuffleQuickQuestionsWithCorrectMapping(content.questions) : content.questions
    );
  }, [content.questions, isShuffled]);

  const activeQuestions = useMemo(
    () => (isShuffled ? shuffledQuestions : content.questions),
    [isShuffled, shuffledQuestions, content.questions]
  );

  const currentQuestion = activeQuestions[currentIndex] || activeQuestions[0];

  const resetQuestionRevealState = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(activeQuestions.length - 1, nextIdx));
      setCurrentIndex(clamped);
      setIsAnswerRevealed(false);
      setIsHintRevealed(false);
      if (timerPresetSec > 0) {
        setRemainingSec(timerPresetSec);
        setTimerRunning(false);
      }
    },
    [activeQuestions.length, timerPresetSec]
  );

  const handleNext = useCallback(() => {
    if (currentIndex < activeQuestions.length - 1) {
      resetQuestionRevealState(currentIndex + 1);
    }
  }, [currentIndex, activeQuestions.length, resetQuestionRevealState]);

  const handlePrev = useCallback(() => {
    if (currentIndex > 0) {
      resetQuestionRevealState(currentIndex - 1);
    }
  }, [currentIndex, resetQuestionRevealState]);

  const handleToggleShuffle = () => {
    const nextShuffle = !isShuffled;
    setIsShuffled(nextShuffle);
    if (nextShuffle) {
      setShuffledQuestions(shuffleQuickQuestionsWithCorrectMapping(content.questions));
    }
    setCurrentIndex(0);
    setIsAnswerRevealed(false);
    setIsHintRevealed(false);
  };

  useEffect(() => {
    if (!timerRunning || remainingSec <= 0) return;
    const id = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          if (autoAdvanceOnTimeout && currentIndex < activeQuestions.length - 1) {
            setTimeout(() => resetQuestionRevealState(currentIndex + 1), 300);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, remainingSec, autoAdvanceOnTimeout, currentIndex, activeQuestions.length, resetQuestionRevealState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsAnswerRevealed((v) => !v);
      } else if (e.key === 'Escape') {
        if (!document.fullscreenElement) {
          onExit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNext, handlePrev, onExit]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
  };

  const promptTextClass =
    fontScale === 'xlarge'
      ? 'text-2xl sm:text-3xl md:text-4xl leading-snug'
      : fontScale === 'large'
        ? 'text-xl sm:text-2xl md:text-3xl leading-snug'
        : 'text-lg sm:text-xl md:text-2xl leading-relaxed';

  const optionTextClass =
    fontScale === 'xlarge'
      ? 'text-lg sm:text-xl md:text-2xl'
      : fontScale === 'large'
        ? 'text-base sm:text-lg md:text-xl'
        : 'text-sm sm:text-base md:text-lg';

  if (!currentQuestion) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col items-center justify-center p-6">
        <p className="text-lg font-medium mb-4">Bộ câu hỏi chưa có câu hỏi nào để trình chiếu.</p>
        <button
          type="button"
          onClick={onExit}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white text-slate-900 font-semibold"
        >
          Quay lại
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="quick-questions-presenter"
      className="fixed inset-0 z-50 bg-slate-950 text-slate-50 flex flex-col overflow-hidden"
    >
      {/* Header Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-6 py-3 bg-slate-900/90 border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold inline-flex items-center gap-2 shrink-0"
          >
            <X className="w-4 h-4" />
            <span>Thoát</span>
          </button>
          <div className="min-w-0">
            <p className="text-xs text-sky-400 font-semibold uppercase tracking-wide truncate">
              {QUICK_QUESTION_PURPOSE_META[content.purpose].shortLabel} • {content.subject} {content.grade}
            </p>
            <h2 className="text-sm sm:text-base font-bold text-white truncate">{title}</h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleShuffle}
            className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 border ${
              isShuffled
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
            }`}
            title="Trộn thứ tự câu hỏi và đáp án A-D"
          >
            <Shuffle className="w-4 h-4" />
            <span className="hidden sm:inline">{isShuffled ? 'Đang trộn' : 'Trộn câu'}</span>
          </button>

          {/* Timer controls */}
          <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-xl px-2 py-1">
            <Clock className="w-4 h-4 text-sky-400 shrink-0" />
            <select
              aria-label="Thời gian đếm ngược"
              value={timerPresetSec}
              onChange={(e) => {
                const sec = Number(e.target.value);
                setTimerPresetSec(sec);
                setRemainingSec(sec);
                setTimerRunning(false);
              }}
              className="bg-transparent text-xs sm:text-sm text-slate-100 focus:outline-none py-1.5"
            >
              <option value={0} className="bg-slate-900">Không hẹn giờ</option>
              <option value={15} className="bg-slate-900">15 giây</option>
              <option value={30} className="bg-slate-900">30 giây</option>
              <option value={45} className="bg-slate-900">45 giây</option>
              <option value={60} className="bg-slate-900">60 giây</option>
              <option value={90} className="bg-slate-900">90 giây</option>
            </select>
            {timerPresetSec > 0 && (
              <>
                <span className={`px-2 font-mono font-bold text-sm ${remainingSec <= 5 ? 'text-rose-400' : 'text-emerald-300'}`}>
                  {remainingSec}s
                </span>
                <button
                  type="button"
                  onClick={() => setTimerRunning((r) => !r)}
                  className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 inline-flex items-center justify-center"
                  title={timerRunning ? 'Tạm dừng' : 'Bắt đầu đếm'}
                >
                  {timerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemainingSec(timerPresetSec);
                    setTimerRunning(false);
                  }}
                  className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 inline-flex items-center justify-center"
                  title="Đặt lại đồng hồ"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          {timerPresetSec > 0 && (
            <label className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-300 px-2">
              <input
                type="checkbox"
                checked={autoAdvanceOnTimeout}
                onChange={(e) => setAutoAdvanceOnTimeout(e.target.checked)}
                className="rounded border-slate-600"
              />
              <span>Tự qua câu khi hết giờ</span>
            </label>
          )}

          <div className="hidden sm:flex items-center bg-slate-800 border border-slate-700 rounded-xl p-1">
            {(['normal', 'large', 'xlarge'] as FontScale[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setFontScale(s)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                  fontScale === s ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {s === 'normal' ? 'A' : s === 'large' ? 'A+' : 'A++'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
            title="Toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Question Stage */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-8 md:px-14 py-6 sm:py-10 flex flex-col justify-center">
        <div className="max-w-4xl w-full mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40 text-xs sm:text-sm font-bold">
                Câu {currentIndex + 1} / {activeQuestions.length}
              </span>
              <span className="px-3 py-1 rounded-full bg-slate-800 text-slate-200 border border-slate-700 text-xs sm:text-sm font-medium">
                {QUICK_QUESTION_TYPE_META[currentQuestion.type].label}
              </span>
              <span className="px-3 py-1 rounded-full bg-slate-800 text-amber-300 border border-slate-700 text-xs sm:text-sm font-medium">
                {COGNITIVE_LEVEL_META[currentQuestion.cognitiveLevel].label}
              </span>
            </div>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-8 shadow-2xl space-y-6">
            <h3 className={`font-bold text-white whitespace-pre-line ${promptTextClass}`}>
              {currentQuestion.prompt}
            </h3>

            {currentQuestion.type === 'mcq' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                {currentQuestion.options.map((opt, idx) => {
                  const isCorrect = idx === currentQuestion.correctOptionIndex;
                  const highlightCorrect = isAnswerRevealed && isCorrect;
                  return (
                    <div
                      key={idx}
                      className={`p-4 rounded-xl border-2 transition-colors ${
                        highlightCorrect
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                          : 'bg-slate-800/80 border-slate-700 text-slate-100'
                      }`}
                    >
                      <span className="font-bold text-sky-400 mr-2">
                        {QUICK_QUESTION_OPTION_LETTERS[idx]}.
                      </span>
                      <span className={optionTextClass}>{opt}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'true_false' && (
              <div className="grid grid-cols-2 gap-4 max-w-md">
                {(['true', 'false'] as const).map((val) => {
                  const isCorrect = currentQuestion.correctAnswer === val;
                  const highlight = isAnswerRevealed && isCorrect;
                  return (
                    <div
                      key={val}
                      className={`p-4 rounded-xl border-2 text-center font-bold ${optionTextClass} ${
                        highlight
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                          : 'bg-slate-800/80 border-slate-700 text-slate-200'
                      }`}
                    >
                      {val === 'true' ? 'ĐÚNG' : 'SAI'}
                    </div>
                  );
                })}
              </div>
            )}

            {isHintRevealed && currentQuestion.hint && (
              <div className="p-4 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-100 text-sm sm:text-base">
                <span className="font-bold">Gợi ý: </span>
                {currentQuestion.hint}
              </div>
            )}

            {isAnswerRevealed && (
              <div
                data-testid="presenter-answer-box"
                className="p-5 rounded-xl bg-emerald-950/70 border border-emerald-500/50 space-y-2"
              >
                <div className="flex items-center gap-2 text-emerald-300 font-bold text-base sm:text-lg">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>Đáp án:</span>
                </div>
                <p className="text-white font-semibold whitespace-pre-line text-base sm:text-xl">
                  {getQuestionDisplayAnswer(currentQuestion)}
                </p>
                {currentQuestion.type === 'short_answer' &&
                  currentQuestion.acceptableAnswers.length > 1 && (
                    <p className="text-emerald-200 text-sm">
                      Chấp nhận thêm: {currentQuestion.acceptableAnswers.slice(1).join('; ')}
                    </p>
                  )}
                {currentQuestion.explanation && (
                  <p className="text-slate-200 text-sm sm:text-base pt-1 border-t border-emerald-500/30">
                    <span className="font-semibold text-emerald-300">Giải thích: </span>
                    {currentQuestion.explanation}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Footer Navigation Controls */}
      <footer className="px-3 sm:px-6 py-3 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentIndex === 0}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-semibold text-sm inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Câu trước</span>
          </button>
          <button
            type="button"
            onClick={handleNext}
            disabled={currentIndex >= activeQuestions.length - 1}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-semibold text-sm inline-flex items-center gap-2"
          >
            <span>Câu tiếp</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {currentQuestion.hint && (
            <button
              type="button"
              onClick={() => setIsHintRevealed((v) => !v)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-semibold text-sm inline-flex items-center gap-2"
            >
              <Lightbulb className="w-4 h-4" />
              <span>{isHintRevealed ? 'Ẩn gợi ý' : 'Hiện gợi ý'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsAnswerRevealed((v) => !v)}
            className={`min-h-[44px] px-5 py-2 rounded-xl font-bold text-sm inline-flex items-center gap-2 ${
              isAnswerRevealed
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-sky-600 hover:bg-sky-500 text-white'
            }`}
          >
            {isAnswerRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{isAnswerRevealed ? 'Ẩn đáp án' : 'Hiện đáp án'}</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
