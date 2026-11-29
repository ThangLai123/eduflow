import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileEdit,
  Lightbulb,
  MessageCircle,
  Presentation,
  Type,
} from 'lucide-react';
import {
  formatLectureSectionPlainText,
  getLectureTeachingStyleLabel,
  type LectureKnowledgeSection,
  type TeacherLectureMaterial,
} from '../../types/lectureContent';
import { getEducationLevelShortLabel } from '../../utils/educationLevelHelper';

interface LecturePresenterModeProps {
  material: TeacherLectureMaterial;
  onExitPresenter: () => void;
  onSwitchToEdit?: () => void;
  onPrepareQuickQuestions?: (sectionId?: string) => void;
}

type FontScale = 'normal' | 'large' | 'xlarge';

type PresenterSlide =
  | { kind: 'opening'; id: 'slide-opening'; label: string; durationMinutes: number }
  | {
      kind: 'section';
      id: string;
      index: number;
      label: string;
      durationMinutes: number;
      section: LectureKnowledgeSection;
    }
  | { kind: 'closing'; id: 'slide-closing'; label: string; durationMinutes: number };

const FONT_SCALE_CLASSES: Record<
  FontScale,
  { title: string; body: string; script: string; label: string }
> = {
  normal: {
    title: 'text-base sm:text-xl',
    body: 'text-sm sm:text-base leading-relaxed',
    script: 'text-sm sm:text-base leading-relaxed',
    label: 'Vừa',
  },
  large: {
    title: 'text-lg sm:text-2xl',
    body: 'text-base sm:text-lg leading-relaxed',
    script: 'text-base sm:text-xl leading-relaxed',
    label: 'Lớn',
  },
  xlarge: {
    title: 'text-xl sm:text-3xl',
    body: 'text-lg sm:text-xl leading-loose',
    script: 'text-lg sm:text-2xl leading-loose',
    label: 'Rất lớn',
  },
};

/**
 * Chế độ thuyết giảng (Classroom Companion Mode):
 * - Hỗ trợ giáo viên theo dõi nội dung đã chuẩn bị trên laptop, tablet hoặc điện thoại khi đứng lớp.
 * - Tuyệt đối KHÔNG tự chuyển phần, KHÔNG phát âm thanh AI, KHÔNG thu âm / yêu cầu quyền microphone.
 */
export const LecturePresenterMode: React.FC<LecturePresenterModeProps> = ({
  material,
  onExitPresenter,
  onSwitchToEdit,
  onPrepareQuickQuestions,
}) => {
  const { content } = material;
  const g = content.generalInfo;

  const slides = useMemo<PresenterSlide[]>(() => {
    return [
      {
        kind: 'opening',
        id: 'slide-opening',
        label: 'Mở đầu',
        durationMinutes: content.opening.durationMinutes,
      },
      ...content.sections.map((sec, idx) => ({
        kind: 'section' as const,
        id: sec.sectionId,
        index: idx,
        label: `Phần ${idx + 1}`,
        durationMinutes: sec.durationMinutes,
        section: sec,
      })),
      {
        kind: 'closing',
        id: 'slide-closing',
        label: 'Tổng kết',
        durationMinutes: content.closing.durationMinutes,
      },
    ];
  }, [content.opening.durationMinutes, content.sections, content.closing.durationMinutes]);

  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [hideAuxNotes, setHideAuxNotes] = useState<boolean>(false);
  const [fontScale, setFontScale] = useState<FontScale>('large');
  const [copiedSlide, setCopiedSlide] = useState<boolean>(false);

  const safeIndex = Math.min(Math.max(0, activeIndex), slides.length - 1);
  const currentSlide = slides[safeIndex];
  const scale = FONT_SCALE_CLASSES[fontScale];

  const handleCopyCurrentSlide = async () => {
    let textToCopy = '';
    if (currentSlide.kind === 'opening') {
      const op = content.opening;
      textToCopy = [
        `MỞ ĐẦU BÀI GIẢNG (${op.durationMinutes} phút) — ${material.title}`,
        op.greetingAndIntro ? `Lời giới thiệu: ${op.greetingAndIntro}` : '',
        op.hookSituation ? `Tình huống gợi mở: ${op.hookSituation}` : '',
        op.priorKnowledgeReview.length > 0
          ? `Kiến thức nhắc lại:\n- ${op.priorKnowledgeReview.join('\n- ')}`
          : '',
        op.teacherGoalStatement ? `Mục tiêu truyền đạt: ${op.teacherGoalStatement}` : '',
        op.leadInScript ? `Dẫn vào bài mới: ${op.leadInScript}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (currentSlide.kind === 'section') {
      textToCopy = formatLectureSectionPlainText(currentSlide.section, currentSlide.index);
    } else {
      const cl = content.closing;
      textToCopy = [
        `TỔNG KẾT BÀI GIẢNG (${cl.durationMinutes} phút)`,
        cl.knowledgeSummary.length > 0 ? `Tóm tắt:\n- ${cl.knowledgeSummary.join('\n- ')}` : '',
        cl.keyTakeaways.length > 0 ? `Ghi nhớ:\n- ${cl.keyTakeaways.join('\n- ')}` : '',
        cl.closingScript ? `Lời kết: ${cl.closingScript}` : '',
        cl.nextStepSuggestion ? `Bước tiếp theo: ${cl.nextStepSuggestion}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        setCopiedSlide(true);
        setTimeout(() => setCopiedSlide(false), 2000);
      }
    } catch {
      // ignore clipboard error in restricted context
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* Thanh điều khiển đầu trang Chế độ thuyết giảng */}
      <div className="rounded-2xl border border-indigo-200 bg-surface p-3.5 sm:p-4 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onExitPresenter}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-white hover:bg-slate-50 text-xs font-bold text-textPrimary shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Thoát chế độ giảng</span>
            </button>

            {onPrepareQuickQuestions && (
              <button
                type="button"
                onClick={() =>
                  onPrepareQuickQuestions(
                    currentSlide.kind === 'section' ? currentSlide.section.sectionId : undefined
                  )
                }
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-xs font-bold text-sky-800 shrink-0 cursor-pointer"
              >
                <span>Hỏi đáp nhanh</span>
              </button>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                  <Presentation className="h-3 w-3" />
                  <span>Chế độ thuyết giảng</span>
                </span>
                <span className="text-[11px] font-semibold text-textSecondary">
                  {getEducationLevelShortLabel(g.educationLevel)} • Lớp {g.grade} • {g.subject}
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-extrabold text-textPrimary truncate mt-0.5">
                {material.title}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Bộ chọn cỡ chữ dễ đọc khi đứng lớp */}
            <div className="inline-flex items-center rounded-xl border border-border bg-slate-50 p-1">
              <span className="px-2 text-[11px] font-semibold text-textSecondary inline-flex items-center gap-1">
                <Type className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Cỡ chữ:</span>
              </span>
              {(['normal', 'large', 'xlarge'] as FontScale[]).map((fs) => (
                <button
                  key={fs}
                  type="button"
                  onClick={() => setFontScale(fs)}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    fontScale === fs
                      ? 'bg-primary text-white shadow-2xs'
                      : 'text-textSecondary hover:text-textPrimary'
                  }`}
                >
                  {FONT_SCALE_CLASSES[fs].label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setHideAuxNotes((prev) => !prev)}
              className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                hideAuxNotes
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-border bg-white text-textPrimary hover:bg-slate-50'
              }`}
            >
              {hideAuxNotes ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span>{hideAuxNotes ? 'Hiện ghi chú phụ' : 'Ẩn ghi chú phụ'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyCurrentSlide()}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-white hover:bg-slate-50 text-xs font-bold text-textPrimary cursor-pointer"
            >
              {copiedSlide ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Đã sao chép</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Sao chép phần này</span>
                </>
              )}
            </button>

            {onSwitchToEdit && (
              <button
                type="button"
                onClick={onSwitchToEdit}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-primary hover:bg-blue-100 text-xs font-bold cursor-pointer"
              >
                <FileEdit className="h-3.5 w-3.5" />
                <span>Chỉnh sửa</span>
              </button>
            )}
          </div>
        </div>

        {/* Thanh nhảy nhanh giữa các phần – cuộn ngang mượt trên mobile */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar border-t border-border pt-2.5">
          {slides.map((sl, idx) => {
            const active = idx === safeIndex;
            return (
              <button
                key={sl.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`min-h-[40px] shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  active
                    ? 'bg-primary text-white shadow-xs'
                    : 'border border-border bg-slate-50 text-textSecondary hover:text-textPrimary'
                }`}
              >
                <span>{sl.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  {sl.durationMinutes}p
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Khung trình bày chính rõ nét, dễ quan sát từ khoảng cách đứng lớp */}
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-7 shadow-sm space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-primary">
              Mục {safeIndex + 1} / {slides.length} • {getLectureTeachingStyleLabel(g.teachingStyle)}
            </span>
            <h3 className={`${scale.title} font-extrabold text-textPrimary mt-1`}>
              {currentSlide.kind === 'opening'
                ? 'Mở đầu & Dẫn nhập bài học'
                : currentSlide.kind === 'closing'
                ? 'Tổng kết & Củng cố cuối bài'
                : currentSlide.section.title}
            </h3>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-primary text-xs sm:text-sm font-extrabold">
            <Clock className="h-4 w-4" />
            <span>Thời lượng gợi ý: {currentSlide.durationMinutes} phút</span>
          </span>
        </div>

        {/* SLIDE 1: MỞ ĐẦU */}
        {currentSlide.kind === 'opening' && (
          <div className={`space-y-5 ${scale.body} text-textPrimary`}>
            {content.opening.greetingAndIntro && (
              <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 sm:p-5 space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-primary">
                  Lời giới thiệu mở bài
                </p>
                <p className={scale.script}>{content.opening.greetingAndIntro}</p>
              </div>
            )}

            {content.opening.hookSituation && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 sm:p-5 space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-amber-900 flex items-center gap-1.5">
                  <Lightbulb className="h-4 w-4 text-amber-700" />
                  <span>Tình huống gợi mở</span>
                </p>
                <p>{content.opening.hookSituation}</p>
              </div>
            )}

            {content.opening.priorKnowledgeReview.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-textSecondary">
                  Kiến thức cũ cần nhắc lại
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  {content.opening.priorKnowledgeReview.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {!hideAuxNotes && content.opening.teacherGoalStatement && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1">
                <p className="text-xs font-bold text-textSecondary">
                  Mục tiêu giáo viên cần truyền đạt:
                </p>
                <p>{content.opening.teacherGoalStatement}</p>
              </div>
            )}

            {content.opening.leadInScript && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5 space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                  Lời dẫn vào bài mới
                </p>
                <p className={`italic ${scale.script} text-emerald-950`}>
                  &ldquo;{content.opening.leadInScript}&rdquo;
                </p>
              </div>
            )}
          </div>
        )}

        {/* SLIDE 2..N: TỪNG PHẦN KIẾN THỨC */}
        {currentSlide.kind === 'section' && (
          <div className={`space-y-5 ${scale.body} text-textPrimary`}>
            {currentSlide.section.coreKnowledge.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5 space-y-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-primary flex items-center gap-1.5">
                  <BookOpen className="h-4 w-4" />
                  <span>Kiến thức trọng tâm ghi bảng / trình bày</span>
                </p>
                <ul className="list-disc pl-5 space-y-1.5 font-medium">
                  {currentSlide.section.coreKnowledge.map((k, i) => (
                    <li key={i}>{k}</li>
                  ))}
                </ul>
              </div>
            )}

            {currentSlide.section.suggestedTeacherScript && (
              <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 sm:p-5 space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-primary">
                  Lời thuyết giảng gợi ý cho giáo viên
                </p>
                <p className={`${scale.script} whitespace-pre-line text-slate-900`}>
                  {currentSlide.section.suggestedTeacherScript}
                </p>
              </div>
            )}

            {currentSlide.section.explanationContent && (
              <div className="space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-textSecondary">
                  Giải thích chi tiết kiến thức
                </p>
                <p className="whitespace-pre-line">{currentSlide.section.explanationContent}</p>
              </div>
            )}

            {currentSlide.section.illustrativeExamples.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                  Ví dụ &amp; tình huống minh họa ({currentSlide.section.illustrativeExamples.length})
                </p>
                <div className="grid grid-cols-1 gap-3">
                  {currentSlide.section.illustrativeExamples.map((ex) => (
                    <div
                      key={ex.exampleId}
                      className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2"
                    >
                      <p className="font-bold text-emerald-950">{ex.title}</p>
                      {ex.problemOrSituation && (
                        <p className="whitespace-pre-line">{ex.problemOrSituation}</p>
                      )}
                      {ex.solutionOrExplanation && (
                        <div className="rounded-xl bg-white/90 border border-emerald-200/80 p-3">
                          <span className="text-xs font-bold text-emerald-800 block mb-1">
                            Hướng dẫn giải / Phân tích:
                          </span>
                          <p className="whitespace-pre-line">{ex.solutionOrExplanation}</p>
                        </div>
                      )}
                      {!hideAuxNotes && ex.deliverySteps && (
                        <p className="text-xs text-slate-600 italic">
                          Cách triển khai: {ex.deliverySteps}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!hideAuxNotes && currentSlide.section.exampleDeliveryGuide && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:text-sm text-slate-700">
                <strong>Lưu ý triển khai ví dụ:</strong> {currentSlide.section.exampleDeliveryGuide}
              </div>
            )}

            {(currentSlide.section.interactionSuggestion.thinkingScenario ||
              currentSlide.section.interactionSuggestion.shortClassActivity) && (
              <div className="rounded-2xl border border-purple-200 bg-purple-50/50 p-4 sm:p-5 space-y-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-purple-900 flex items-center gap-1.5">
                  <MessageCircle className="h-4 w-4 text-purple-700" />
                  <span>Hoạt động tương tác trên lớp</span>
                </p>
                {currentSlide.section.interactionSuggestion.thinkingScenario && (
                  <p>
                    <strong>Tình huống suy nghĩ:</strong>{' '}
                    {currentSlide.section.interactionSuggestion.thinkingScenario}
                  </p>
                )}
                {currentSlide.section.interactionSuggestion.teacherFacilitation && (
                  <p>
                    <strong>Gợi mở của GV:</strong>{' '}
                    {currentSlide.section.interactionSuggestion.teacherFacilitation}
                  </p>
                )}
                {currentSlide.section.interactionSuggestion.shortClassActivity && (
                  <p>
                    <strong>Hoạt động ngắn:</strong>{' '}
                    {currentSlide.section.interactionSuggestion.shortClassActivity}
                  </p>
                )}
                {!hideAuxNotes &&
                  currentSlide.section.interactionSuggestion.expectedStudentResponses && (
                    <p className="text-slate-600 italic">
                      <strong>Dự kiến phản hồi HS:</strong>{' '}
                      {currentSlide.section.interactionSuggestion.expectedStudentResponses}
                    </p>
                  )}
              </div>
            )}

            {!hideAuxNotes && currentSlide.section.commonMisconceptions.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
                  Lưu ý / lỗi hiểu sai học sinh thường gặp
                </p>
                <ul className="list-disc pl-5 space-y-1 text-amber-950">
                  {currentSlide.section.commonMisconceptions.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            )}

            {currentSlide.section.transitionToNext && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
                <span className="text-xs font-extrabold uppercase tracking-wide text-indigo-800 block mb-1">
                  Câu chuyển tiếp sang phần tiếp theo
                </span>
                <p className="italic text-indigo-950">
                  &ldquo;{currentSlide.section.transitionToNext}&rdquo;
                </p>
              </div>
            )}
          </div>
        )}

        {/* SLIDE CUỐI: TỔNG KẾT */}
        {currentSlide.kind === 'closing' && (
          <div className={`space-y-5 ${scale.body} text-textPrimary`}>
            {content.closing.knowledgeSummary.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-primary">
                  Tóm tắt kiến thức toàn bài
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  {content.closing.knowledgeSummary.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            {content.closing.keyTakeaways.length > 0 && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5 space-y-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-900">
                  Kiến thức cốt lõi học sinh cần ghi nhớ
                </p>
                <ul className="list-disc pl-5 space-y-1.5 font-semibold text-emerald-950">
                  {content.closing.keyTakeaways.map((k, i) => (
                    <li key={i}>{k}</li>
                  ))}
                </ul>
              </div>
            )}

            {content.closing.closingScript && (
              <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 sm:p-5 space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-primary">
                  Lời kết bài giảng
                </p>
                <p className={scale.script}>{content.closing.closingScript}</p>
              </div>
            )}

            {content.closing.nextStepSuggestion && (
              <div className="space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wide text-textSecondary">
                  Chuyển sang luyện tập / bài tiếp theo
                </p>
                <p>{content.closing.nextStepSuggestion}</p>
              </div>
            )}

            {!hideAuxNotes && content.closing.teacherNotes && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-bold text-textSecondary mb-1">
                  Lưu ý riêng cho giáo viên:
                </p>
                <p>{content.closing.teacherNotes}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Thanh điều hướng Trước / Tiếp theo thủ công (KHÔNG tự nhảy phần) */}
      <div className="rounded-2xl border border-border bg-surface p-3.5 sm:p-4 shadow-xs flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={safeIndex === 0}
          onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-white hover:bg-slate-50 disabled:opacity-40 text-xs sm:text-sm font-bold text-textPrimary cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Phần trước</span>
        </button>

        <span className="text-xs font-bold text-textSecondary text-center">
          {safeIndex + 1} / {slides.length}
        </span>

        <button
          type="button"
          disabled={safeIndex === slides.length - 1}
          onClick={() => setActiveIndex((i) => Math.min(slides.length - 1, i + 1))}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-40 text-white text-xs sm:text-sm font-bold cursor-pointer"
        >
          <span>Phần tiếp theo</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
