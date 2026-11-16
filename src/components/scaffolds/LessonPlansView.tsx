import React from 'react';
import { 
  BookOpen, 
  UploadCloud, 
  Clock, 
  Layers, 
  ArrowRight 
} from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import type { NavTab } from '../../types';

interface LessonPlansViewProps {
  onNavigate?: (tab: NavTab) => void;
}

export const LessonPlansView: React.FC<LessonPlansViewProps> = ({ onNavigate }) => {

  const samplePlans = [
    {
      id: 'lp-01',
      title: 'Kế hoạch bài dạy: Phép cộng và trừ số nguyên (Tiết 1 - 2)',
      subject: 'Toán học',
      grade: '6',
      bookSeries: 'Cánh Diều',
      curriculum: 'Chuẩn GDPT 2018 (TT 32/2018)',
      fileType: 'DOCX',
      fileSize: '1.4 MB',
      updatedAt: '24/10/2026',
      objectivesCount: 4,
      status: 'ready'
    },
    {
      id: 'lp-02',
      title: 'Kế hoạch bài dạy: Số đối và quy tắc chuyển vế',
      subject: 'Toán học',
      grade: '6',
      bookSeries: 'Kết Nối Tri Thức',
      curriculum: 'Chuẩn GDPT 2018 (TT 32/2018)',
      fileType: 'PDF',
      fileSize: '2.1 MB',
      updatedAt: '21/10/2026',
      objectivesCount: 3,
      status: 'ready'
    },
    {
      id: 'lp-03',
      title: 'Giáo án: Bài học đường đời đầu tiên - Dế Mèn phiêu lưu ký',
      subject: 'Ngữ văn',
      grade: '6',
      bookSeries: 'Chân Trời Sáng Tạo',
      curriculum: 'Chuẩn GDPT 2018 (TT 32/2018)',
      fileType: 'DOCX',
      fileSize: '890 KB',
      updatedAt: '18/10/2026',
      objectivesCount: 5,
      status: 'ready'
    }
  ];

  return (
    <div className="mx-auto max-w-6xl pb-12 space-y-5 animate-in fade-in duration-150">
      {/* Header phân hệ */}
      <div className="rounded-2xl border border-border bg-surface p-4 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-light text-primary border border-primary/20">
              <BookOpen className="h-4 w-4" />
            </span>
            <h1 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight">
              Giáo án & Tài liệu Dạy học
            </h1>
            <StatusBadge status="building" size="sm" />
          </div>
          <p className="text-xs text-textSecondary max-w-2xl">
            Tải lên, lưu trữ và bóc tách giáo án Word (.docx) & PDF theo chuẩn Công văn 5512/BGDĐT. Tự động đối soát Yêu cầu cần đạt chuẩn GDPT 2018 để phục vụ trực tiếp cho việc ra đề kiểm tra.
          </p>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('exam_grading')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-95 shrink-0 self-start md:self-center"
          >
            <span>Dùng giáo án để tạo đề ngay</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Thông báo tiến độ phát triển */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 flex items-start gap-3">
        <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-amber-900">
            Phân hệ đang xây dựng tính năng đồng bộ trực tiếp với Google Drive và kho học liệu Bộ GD&ĐT
          </p>
          <p className="text-amber-800 text-[11px] leading-relaxed">
            Hiện tại Thầy/Cô đã có thể tải tệp giáo án trực tiếp trong phân hệ <strong className="cursor-pointer underline" onClick={() => onNavigate && onNavigate('exam_grading')}>"Ra đề & Chấm bài"</strong> để bóc tách mục tiêu và Yêu cầu cần đạt.
          </p>
        </div>
      </div>

      {/* Khối Tải lên & Quản lý thư mục */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Dropzone Upload */}
        <div className="md:col-span-1 rounded-2xl border-2 border-dashed border-border bg-slate-50/60 p-5 text-center flex flex-col items-center justify-center space-y-3 hover:border-primary/50 transition cursor-pointer">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-border shadow-xs text-primary">
            <UploadCloud className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-textPrimary">Tải lên Giáo án mới</h3>
            <p className="text-[11px] text-textSecondary mt-0.5">Kéo thả tệp .DOCX hoặc .PDF vào đây</p>
          </div>
          <span className="text-[10px] text-textSecondary bg-white border border-border px-2.5 py-1 rounded-full">
            Tối đa 25MB • Chuẩn CV 5512
          </span>
        </div>

        {/* Thống kê tài nguyên */}
        <div className="md:col-span-2 rounded-2xl border border-border bg-surface p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h2 className="text-xs font-bold text-textPrimary flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <span>Kho tài liệu theo khối lớp</span>
            </h2>
            <span className="text-[11px] text-textSecondary">3 giáo án khả dụng</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { grade: '6', label: 'Khối 6', count: '12 tài liệu' },
              { grade: '7', label: 'Khối 7', count: '8 tài liệu' },
              { grade: '8', label: 'Khối 8', count: '5 tài liệu' },
              { grade: '9', label: 'Khối 9', count: '9 tài liệu' },
            ].map((g) => (
              <div 
                key={g.grade}
                className="p-3 rounded-xl border border-border bg-slate-50/50 hover:border-primary/40 transition cursor-pointer"
              >
                <div className="text-xs font-bold text-textPrimary">{g.label}</div>
                <div className="text-[10px] text-textSecondary mt-0.5">{g.count}</div>
              </div>
            ))}
          </div>

          {/* Danh sách giáo án mẫu */}
          <div className="space-y-2 pt-1">
            {samplePlans.map((plan) => (
              <div 
                key={plan.id}
                className="p-3 rounded-xl border border-border bg-surface hover:border-slate-300 transition flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-primary shrink-0 font-bold text-[10px]">
                    {plan.fileType}
                  </div>
                  <div>
                    <h4 className="font-semibold text-textPrimary leading-snug">{plan.title}</h4>
                    <p className="text-[10px] text-textSecondary mt-0.5">
                      {plan.subject} {plan.grade} • Bộ sách {plan.bookSeries} • {plan.curriculum}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] text-textSecondary font-mono hidden sm:inline">{plan.updatedAt}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                    {plan.fileSize}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
