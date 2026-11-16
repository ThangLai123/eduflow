import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { 
  CheckCircle2, 
  FileDown, 
  Printer, 
  Eye, 
  Edit3, 
  FolderCheck, 
  X,
  FileText,
  Layers
} from 'lucide-react';
import type { GeneratedExam } from '../../types';
import { exportExamToWord } from '../../utils/examDocxExporter';
import { exportExamToPdf, printExamPdf } from '../../utils/examPdfExporter';

interface ExamCreatedSuccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: GeneratedExam | null;
  onViewExam: () => void;
  onEditExam: () => void;
  onGoToSavedLibrary: () => void;
  onViewAnswers: () => void;
}

export const ExamCreatedSuccessModal: React.FC<ExamCreatedSuccessModalProps> = ({
  isOpen,
  onClose,
  exam,
  onViewExam,
  onEditExam,
  onGoToSavedLibrary,
  onViewAnswers
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Khóa cuộn trang khi modal mở, khôi phục khi đóng
  useEffect(() => {
    if (isOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !isExporting) {
          onClose();
        }
      };

      window.addEventListener('keydown', handleKeyDown);

      return () => {
        document.body.style.overflow = originalOverflow;
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [isOpen, isExporting, onClose]);

  if (!isOpen || !exam) return null;

  // Xử lý xuất file PDF đề học sinh (ẩn đáp án)
  const handleExportPdfExamOnly = () => {
    try {
      setIsExporting(true);
      setExportNotice('Đang tạo tệp PDF đề thi học sinh...');
      exportExamToPdf(exam, { mode: 'exam_only' });
      setExportNotice('Đã xuất PDF đề thi thành công!');
      setTimeout(() => setExportNotice(null), 3500);
    } catch (err: any) {
      alert(`Lỗi khi xuất PDF: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  // Xử lý xuất file PDF kèm đáp án & rubric
  const handleExportPdfCombined = () => {
    try {
      setIsExporting(true);
      setExportNotice('Đang tạo tệp PDF đề thi kèm đáp án...');
      exportExamToPdf(exam, { mode: 'combined' });
      setExportNotice('Đã xuất PDF đề & đáp án thành công!');
      setTimeout(() => setExportNotice(null), 3500);
    } catch (err: any) {
      alert(`Lỗi khi xuất PDF: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  // Xử lý in ấn / xem trước bản in chuẩn A4 (không chứa UI trang web)
  const handlePrintPdfClean = () => {
    try {
      printExamPdf(exam, { mode: 'exam_only' });
    } catch (err: any) {
      alert(`Lỗi khi kích hoạt chế độ in: ${err.message}`);
    }
  };

  // Xử lý xuất file Microsoft Word
  const handleExportWord = () => {
    try {
      setIsExporting(true);
      setExportNotice('Đang tạo tệp Word (.doc)...');
      exportExamToWord(exam, { mode: 'combined' });
      setExportNotice('Đã xuất file Word thành công!');
      setTimeout(() => setExportNotice(null), 3500);
    } catch (err: any) {
      alert(`Lỗi khi xuất Word: ${err.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  const modalContent = (
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        // Đóng khi click ra vùng overlay (ngoài modal card), trừ khi đang xuất file
        if (e.target === e.currentTarget && !isExporting) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div 
        className="relative w-full max-w-xl max-h-[calc(100dvh-2rem)] flex flex-col rounded-3xl border border-emerald-200/80 bg-surface shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Nút đóng góc trên phải */}
        <button
          type="button"
          onClick={() => {
            if (!isExporting) onClose();
          }}
          disabled={isExporting}
          className="absolute right-4 top-4 p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition z-10 disabled:opacity-50 cursor-pointer"
          title="Đóng hộp thoại"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Vùng nội dung có thanh cuộn độc lập khi màn hình nhỏ */}
        <div className="overflow-y-auto p-5 sm:p-7 space-y-5 flex-1 min-h-0">
          
          {/* Header modal: Icon CheckCircle xanh lá & Tiêu đề gọn */}
          <div className="text-center space-y-1.5 pt-1">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 shadow-inner">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h2 id="modal-title" className="text-lg sm:text-xl font-black text-textPrimary tracking-tight">
              Tạo đề thành công
            </h2>
          </div>

          {/* Thông báo tiến trình xuất file nếu có */}
          {exportNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{exportNotice}</span>
            </div>
          )}

          {/* Thẻ tóm tắt thông tin đề kiểm tra (không chứa UUID dài) */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 pb-2.5">
              <div className="min-w-0">
                <span className="font-bold text-slate-800 text-sm block truncate">
                  {exam.title}
                </span>
                <span className="text-[11px] text-textSecondary font-medium">
                  Mã đề thi: <strong className="text-slate-700">{exam.variantCode || '101'}</strong>
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                ĐÃ LƯU
              </span>
            </div>

            {/* Grid 4 chỉ số cốt lõi */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-slate-600">
              <div className="bg-white/80 p-2 rounded-xl border border-slate-200/60">
                <span className="text-[10px] text-textSecondary block uppercase font-semibold">Môn / Khối</span>
                <strong className="text-slate-800 text-xs truncate block">{exam.subject} {exam.grade}</strong>
              </div>
              <div className="bg-white/80 p-2 rounded-xl border border-slate-200/60">
                <span className="text-[10px] text-textSecondary block uppercase font-semibold">Thời gian</span>
                <strong className="text-slate-800 text-xs block">{exam.durationMinutes} phút</strong>
              </div>
              <div className="bg-white/80 p-2 rounded-xl border border-slate-200/60">
                <span className="text-[10px] text-textSecondary block uppercase font-semibold">Số câu hỏi</span>
                <strong className="text-slate-800 text-xs block">{exam.totalQuestions} câu</strong>
              </div>
              <div className="bg-white/80 p-2 rounded-xl border border-slate-200/60">
                <span className="text-[10px] text-textSecondary block uppercase font-semibold">Tổng điểm</span>
                <strong className="text-primary text-xs block font-bold">{exam.totalScore} điểm</strong>
              </div>
            </div>
          </div>

          {/* Nhóm nút thao tác chính */}
          <div className="space-y-2.5 pt-1">
            
            {/* Hàng 1: Nút Xuất PDF đề học sinh & PDF kèm đáp án */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExportPdfExamOnly}
                disabled={isExporting}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 active:scale-98 text-white text-xs font-bold shadow-xs transition disabled:opacity-60 cursor-pointer"
                title="Tải tệp PDF chỉ gồm câu hỏi phát cho học sinh (không chứa đáp án hay barem điểm)"
              >
                <FileDown className="h-4 w-4 shrink-0" />
                <span>Xuất PDF (Đề học sinh)</span>
              </button>

              <button
                type="button"
                onClick={handleExportPdfCombined}
                disabled={isExporting}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-slate-800 hover:bg-slate-900 active:scale-98 text-white text-xs font-bold shadow-xs transition disabled:opacity-60 cursor-pointer"
                title="Tải tệp PDF gồm toàn bộ câu hỏi và đáp án, hướng dẫn chấm chi tiết"
              >
                <FileText className="h-4 w-4 shrink-0 text-rose-300" />
                <span>Xuất PDF (Kèm đáp án)</span>
              </button>
            </div>

            {/* Hàng 2: Xuất Word & In trực tiếp A4 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExportWord}
                disabled={isExporting}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-primary hover:bg-primary-hover active:scale-98 text-white text-xs font-bold shadow-xs transition disabled:opacity-60 cursor-pointer"
                title="Tải về file Microsoft Word (.doc) mở bằng MS Word hoặc Google Docs"
              >
                <FileDown className="h-4 w-4 shrink-0" />
                <span>Xuất Word (.doc/.docx)</span>
              </button>

              <button
                type="button"
                onClick={handlePrintPdfClean}
                disabled={isExporting}
                className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl border border-border bg-surface hover:bg-slate-50 active:scale-98 text-slate-700 text-xs font-bold transition disabled:opacity-60 cursor-pointer"
                title="Mở hộp thoại in trình duyệt chuẩn trang A4"
              >
                <Printer className="h-4 w-4 text-slate-500 shrink-0" />
                <span>In / Xem trước A4</span>
              </button>
            </div>

            {/* Hàng 3: Hai nút phụ dạng cột: Xem đề và Xem đáp án */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={onViewExam}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-primary/30 bg-primary-light/60 hover:bg-primary-light text-primary text-xs font-bold transition active:scale-98 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span>Xem đề</span>
              </button>

              <button
                type="button"
                onClick={onViewAnswers}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-200 bg-cyan-50/70 hover:bg-cyan-100 text-cyan-800 text-xs font-bold transition active:scale-98 cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 text-cyan-600 shrink-0" />
                <span>Xem đáp án</span>
              </button>
            </div>

            {/* Hàng 4: Nút toàn chiều rộng: Thư viện đề đã lưu */}
            <button
              type="button"
              onClick={onGoToSavedLibrary}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-100 text-slate-700 text-xs font-bold transition active:scale-98 cursor-pointer"
            >
              <FolderCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Thư viện đề đã lưu</span>
            </button>
          </div>

        </div>

        {/* Footer cố định: Tiếp tục chỉnh sửa bản nháp & Nút Đóng */}
        <div className="px-5 sm:px-7 py-3 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between text-xs shrink-0">
          <button
            type="button"
            onClick={onEditExam}
            className="text-textSecondary hover:text-primary font-semibold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Tiếp tục chỉnh sửa bản nháp</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold transition active:scale-98 cursor-pointer"
          >
            Đóng
          </button>
        </div>

      </div>
    </div>
  );

  // Dùng Portal render ra document.body để thoát khỏi mọi stacking context
  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
