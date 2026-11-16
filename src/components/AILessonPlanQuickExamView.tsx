import React, { useState } from 'react';
import { 
  Sparkles, 
  Award,
  RotateCcw
} from 'lucide-react';
import type { GeneratedExam, NavTab } from '../types';
import { AILessonPlanWorkflowView } from './exam-creator/AILessonPlanWorkflowView';
import { FinalizeExamUnifiedView } from './exam-creator/FinalizeExamUnifiedView';

interface AILessonPlanQuickExamViewProps {
  onNavigate?: (tab: NavTab) => void;
  onSelectExamForGrading?: (exam: GeneratedExam) => void;
}

export const AILessonPlanQuickExamView: React.FC<AILessonPlanQuickExamViewProps> = ({
  onNavigate,
  onSelectExamForGrading
}) => {
  // Mode: 'workflow' (Quy trình bóc tách giáo án & chọn câu hỏi) | 'finalize' (Hoàn thiện, xuất Word & lưu)
  const [currentMode, setCurrentMode] = useState<'workflow' | 'finalize'>('workflow');
  const [workingDraftExam, setWorkingDraftExam] = useState<GeneratedExam | null>(null);

  return (
    <div className="mx-auto max-w-7xl pb-16 space-y-5 animate-in fade-in duration-150">
      {/* 1. Header phân hệ độc lập */}
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-700 border border-purple-200">
              <Sparkles className="h-5 w-5" />
            </span>
            <h1 className="text-lg sm:text-xl font-bold text-textPrimary tracking-tight">
              Phân hệ 3: Tạo đề nhanh từ Giáo án
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
              Chức năng Độc lập • AI GDPT 2018
            </span>
          </div>
          <p className="text-xs text-textSecondary max-w-3xl leading-relaxed">
            Tải lên hoặc chọn giáo án đã lưu, AI tự động bóc tách Mục tiêu và Yêu cầu cần đạt (chuẩn Công văn 5512/BGDĐT), truy xuất câu hỏi thật đã kiểm duyệt từ Ngân hàng EduFlow để lập đề kiểm tra bài cũ, 5 phút, 15 phút hoặc 45 phút tức thì. <strong>Không bắt buộc tạo lớp học trước khi sử dụng.</strong>
          </p>
        </div>

        {currentMode === 'finalize' && workingDraftExam && (
          <button
            type="button"
            onClick={() => setCurrentMode('workflow')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border hover:bg-slate-50 text-textSecondary hover:text-textPrimary text-xs font-bold transition shrink-0 self-start md:self-center"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Soạn giáo án khác</span>
          </button>
        )}
      </div>

      {/* 2. Màn hình thực thi: Workflow tạo đề AI vs Hoàn thiện đề */}
      {currentMode === 'workflow' ? (
        <AILessonPlanWorkflowView
          onBackToMethods={() => {
            if (onNavigate) {
              onNavigate('overview');
            }
          }}
          onProceedToFinalize={(draftExam) => {
            setWorkingDraftExam(draftExam);
            setCurrentMode('finalize');
          }}
        />
      ) : (
        workingDraftExam && (
          <div className="space-y-4">
            <FinalizeExamUnifiedView
              initialExam={workingDraftExam}
              onBackToEdit={() => setCurrentMode('workflow')}
              onGoToSavedLibrary={() => {
                if (onNavigate) {
                  onNavigate('exam_grading');
                }
              }}
            />

            {/* Khối liên kết chuyển tiếp sang Chấm bài cho lớp (Tùy chọn) */}
            <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <span className="font-bold text-emerald-900 block">Thầy/Cô muốn dùng đề vừa tạo để chấm bài ngay cho một lớp học?</span>
                <p className="text-emerald-800 text-[11px]">
                  Bấm nút bên cạnh để đưa bộ đề này sang phân hệ Chấm bài và chọn lớp cần lưu điểm.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (onSelectExamForGrading) {
                    onSelectExamForGrading(workingDraftExam);
                  } else if (onNavigate) {
                    onNavigate('grading');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition"
              >
                <Award className="h-4 w-4" />
                <span>Chấm bài cho lớp bằng đề này</span>
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
};
