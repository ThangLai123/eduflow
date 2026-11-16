import React from 'react';
import { 
  Camera, 
  FileCheck2, 
  Clock, 
  Eye, 
  ArrowRight
} from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import type { NavTab } from '../../types';

interface PaperGradingViewProps {
  onNavigate?: (tab: NavTab) => void;
}

export const PaperGradingView: React.FC<PaperGradingViewProps> = ({ onNavigate }) => {

  const sampleBatches = [
    {
      id: 'batch-01',
      examTitle: 'Kiểm tra 15 phút Toán 6 – Phép cộng trừ số nguyên',
      className: '6A1',
      totalPapers: 38,
      gradedCount: 35,
      errorCount: 3,
      date: '25/10/2026',
      status: 'review'
    },
    {
      id: 'batch-02',
      examTitle: 'Đề kiểm tra giữa kỳ 1 Ngữ văn 6',
      className: '6A2',
      totalPapers: 37,
      gradedCount: 37,
      errorCount: 0,
      date: '22/10/2026',
      status: 'completed'
    }
  ];

  return (
    <div className="mx-auto max-w-6xl pb-12 space-y-5 animate-in fade-in duration-150">
      {/* Header phân hệ */}
      <div className="rounded-2xl border border-border bg-surface p-4 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-purple-50 text-purple-700 border border-purple-200">
              <Camera className="h-4 w-4" />
            </span>
            <h1 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight">
              Chấm bài từ Hình ảnh (AI & OCR)
            </h1>
            <StatusBadge status="building" size="sm" />
          </div>
          <p className="text-xs text-textSecondary max-w-2xl">
            Tự động nhận diện mã đề, căn chỉnh góc chụp phiếu thi, chấm trắc nghiệm bằng thị giác máy tính và hỗ trợ chấm tự luận đối chiếu theo Rubric đáp án chuẩn.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('exam_grading')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-95"
            >
              <span>Xem Bộ đề đã lưu</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Thông báo phân hệ */}
      <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3.5 text-xs text-purple-900 flex items-start gap-3">
        <Clock className="h-4 w-4 text-purple-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-purple-900">
            Phân hệ đang xây dựng thuật toán nhận diện phiếu thi đa mã đề (101, 102, 103, 104)
          </p>
          <p className="text-purple-800 text-[11px] leading-relaxed">
            Trong thời gian này, Thầy/Cô có thể sử dụng công nghệ OCR điểm viết tay sẵn có tại phân hệ <strong className="cursor-pointer underline" onClick={() => onNavigate && onNavigate('grading')}>"Nhập điểm nhanh &gt; Quét bài kiểm tra"</strong> để nhập điểm trực tiếp vào bảng điểm.
          </p>
        </div>
      </div>

      {/* Grid: Tải ảnh bài thi & Đợt chấm */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Dropzone quét ảnh */}
        <div className="md:col-span-1 rounded-2xl border-2 border-dashed border-border bg-slate-50/60 p-5 text-center flex flex-col items-center justify-center space-y-3 hover:border-primary/50 transition cursor-pointer">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-border shadow-xs text-purple-600">
            <Camera className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-textPrimary">Tải ảnh bài thi học sinh</h3>
            <p className="text-[11px] text-textSecondary mt-0.5">Hỗ trợ chụp trực tiếp từ Camera điện thoại hoặc chọn nhiều ảnh (.JPG, .PNG, .PDF)</p>
          </div>
          <span className="text-[10px] text-textSecondary bg-white border border-border px-2.5 py-1 rounded-full">
            Tự động xoay & nắn góc chụp
          </span>
        </div>

        {/* Danh sách đợt chấm gần đây */}
        <div className="md:col-span-2 rounded-2xl border border-border bg-surface p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <h2 className="text-xs font-bold text-textPrimary flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-primary" />
              <span>Các đợt chấm bài gần đây</span>
            </h2>
            <span className="text-[11px] text-textSecondary">2 đợt chấm</span>
          </div>

          <div className="space-y-2.5">
            {sampleBatches.map((b) => (
              <div 
                key={b.id}
                className="p-3.5 rounded-xl border border-border bg-surface hover:border-slate-300 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <h4 className="font-semibold text-textPrimary">{b.examTitle}</h4>
                  <div className="flex items-center gap-2 text-[11px] text-textSecondary mt-1">
                    <span>Lớp: <strong className="text-textPrimary">{b.className}</strong></span>
                    <span>•</span>
                    <span>Ngày: {b.date}</span>
                    <span>•</span>
                    <span>{b.gradedCount}/{b.totalPapers} bài</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {b.errorCount > 0 ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                      {b.errorCount} bài cần xem lại
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                      100% hoàn tất
                    </span>
                  )}

                  <button
                    type="button"
                    className="p-1 text-primary hover:bg-primary-light rounded-lg transition"
                    title="Xem chi tiết đợt chấm"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
