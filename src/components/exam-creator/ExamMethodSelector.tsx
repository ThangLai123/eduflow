import React from 'react';
import { 
  Database, 
  Sparkles, 
  ArrowRight
} from 'lucide-react';

interface ExamMethodSelectorProps {
  onSelectMethod: (method: 'manual' | 'ai') => void;
}

export const ExamMethodSelector: React.FC<ExamMethodSelectorProps> = ({ onSelectMethod }) => {
  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* 2 Khối Lựa chọn Phương thức */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* PHƯƠNG THỨC 1: TỰ CHỌN TỪ NGÂN HÀNG CÂU HỎI */}
        <div className="relative rounded-2xl border border-border hover:border-primary/60 bg-surface p-5 sm:p-6 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between group">
          <div className="space-y-3.5">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-light text-primary border border-primary/20 group-hover:scale-105 transition">
              <Database className="h-5 w-5" />
            </span>

            <div>
              <h3 className="text-base font-bold text-textPrimary group-hover:text-primary transition">
                Tự chọn từ Ngân hàng câu hỏi
              </h3>
              <p className="text-xs text-textSecondary mt-1 leading-relaxed">
                Tự lựa chọn các câu hỏi đã kiểm duyệt trong Ngân hàng EduFlow hoặc Ngân hàng cá nhân.
              </p>
            </div>
          </div>

          <div className="pt-5 mt-5 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onSelectMethod('manual')}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-98"
            >
              <span>Bắt đầu chọn câu hỏi</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* PHƯƠNG THỨC 2: AI TẠO ĐỀ THEO GIÁO ÁN */}
        <div className="relative rounded-2xl border border-border hover:border-cyan-500/60 bg-surface p-5 sm:p-6 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between group">
          <div className="space-y-3.5">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-100 text-cyan-700 border border-cyan-200 group-hover:scale-105 transition">
              <Sparkles className="h-5 w-5" />
            </span>

            <div>
              <h3 className="text-base font-bold text-textPrimary group-hover:text-cyan-700 transition">
                AI tạo đề theo giáo án
              </h3>
              <p className="text-xs text-textSecondary mt-1 leading-relaxed">
                Tải tệp giáo án (.docx, .pdf). AI phân tích nội dung, tìm câu hỏi phù hợp từ ngân hàng câu hỏi để giáo viên kiểm duyệt.
              </p>
            </div>
          </div>

          <div className="pt-5 mt-5 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onSelectMethod('ai')}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold shadow-xs transition active:scale-98"
            >
              <span>Tạo đề với AI</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
