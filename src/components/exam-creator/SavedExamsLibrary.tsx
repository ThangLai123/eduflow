import React, { useState, useMemo } from 'react';
import {
  RefreshCw,
  Eye,
  Edit3,
  Download,
  Trash2,
  Copy,
  CheckCircle2,
  FileDown,
  Search,
  FileText,
  Clock,
  AlertTriangle,
  X,
  ShieldCheck,
} from 'lucide-react';
import type { GeneratedExam } from '../../types';
import { useAuth } from '../../context/AuthContext';
import {
  deleteExamFromStorage,
  duplicateExamInStorage,
  renameExamInStorage,
  saveExamToStorage,
} from '../../services/examStorageService';
import { exportExamToWord } from '../../utils/examDocxExporter';
import { exportExamToPdf } from '../../utils/examPdfExporter';
import {
  computeTotalScore,
  formatSavedTime,
  validateDraftExam,
} from '../../utils/examDraftUtils';
import { EduFlowModal } from '../ui/EduFlowModal';

interface SavedExamsLibraryProps {
  exams: GeneratedExam[];
  isLoading: boolean;
  onReload: () => void;
  onOpenExam: (exam: GeneratedExam) => void;
  onExamDeleted?: (examId: string) => void;
  onExamDuplicated?: (exam: GeneratedExam) => void;
  onExamRenamed?: (exam: GeneratedExam) => void;
}

type StatusFilter = 'all' | 'draft' | 'approved';

/**
 * Thư viện "Bộ đề đã lưu" – chỉ hiển thị đề thuộc tài khoản đang đăng nhập.
 * Thao tác: Mở/Sửa, Tạo bản sao, Đổi tên, Xem trước, Xuất Word/PDF, Xóa.
 * Tuyệt đối không đụng tới public.question_bank.
 */
export const SavedExamsLibrary: React.FC<SavedExamsLibraryProps> = ({
  exams,
  isLoading,
  onReload,
  onOpenExam,
  onExamDeleted,
  onExamDuplicated,
  onExamRenamed,
}) => {
  const { user } = useAuth();

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [previewExam, setPreviewExam] = useState<GeneratedExam | null>(null);
  const [renameTarget, setRenameTarget] = useState<GeneratedExam | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<GeneratedExam | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return exams.filter((exam) => {
      if (statusFilter !== 'all' && exam.status !== statusFilter) return false;
      if (!kw) return true;
      return (
        exam.title.toLowerCase().includes(kw) ||
        (exam.subject || '').toLowerCase().includes(kw) ||
        String(exam.grade || '').includes(kw)
      );
    });
  }, [exams, keyword, statusFilter]);

  const counts = useMemo(() => {
    return {
      all: exams.length,
      draft: exams.filter((e) => e.status !== 'approved').length,
      approved: exams.filter((e) => e.status === 'approved').length,
    };
  }, [exams]);

  /* ------------------------------------------------------------------ */
  const handleOpen = (exam: GeneratedExam) => {
    onOpenExam(exam);
  };

  const handleDuplicate = async (exam: GeneratedExam) => {
    setBusyId(exam.id);
    setErrorMessage(null);
    try {
      const res = await duplicateExamInStorage(exam, user);
      if (!res.success || !res.exam) {
        setErrorMessage(res.error || 'Không tạo được bản sao.');
        return;
      }
      setNotice(`Đã tạo bản sao "${res.exam.title}".`);
      onExamDuplicated?.(res.exam);
      onReload();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Lỗi khi tạo bản sao.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameSubmit = async () => {
    if (!renameTarget) return;
    setBusyId(renameTarget.id);
    setErrorMessage(null);
    try {
      const res = await renameExamInStorage(renameTarget.id, renameValue, user);
      if (!res.success) {
        setErrorMessage(res.error || 'Không đổi được tên đề.');
        return;
      }
      const renamed: GeneratedExam = { ...renameTarget, title: renameValue.trim() };
      setNotice('Đã đổi tên đề.');
      onExamRenamed?.(renamed);
      setRenameTarget(null);
      onReload();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteSubmit = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setErrorMessage(null);
    try {
      const ok = await deleteExamFromStorage(deleteTarget.id, user);
      if (!ok) {
        setErrorMessage(
          'Đề đã bị xóa khỏi thiết bị này nhưng máy chủ chưa xác nhận. Vui lòng kiểm tra lại kết nối.'
        );
      } else {
        setNotice('Đã xóa đề khỏi thư viện cá nhân.');
      }
      onExamDeleted?.(deleteTarget.id);
      setDeleteTarget(null);
      onReload();
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Xuất tài liệu luôn dùng nội dung bản nháp hiện tại (đã chỉnh sửa),
   * không tải lại từ question_bank. Trước khi xuất sẽ cố đồng bộ bản mới nhất.
   */
  const handleExport = async (exam: GeneratedExam, kind: 'word' | 'pdf', mode: 'exam_only' | 'combined') => {
    setBusyId(exam.id);
    setErrorMessage(null);
    try {
      const errors = validateDraftExam(exam);
      const fresh: GeneratedExam = {
        ...exam,
        totalScore: computeTotalScore(exam.questions),
        totalQuestions: exam.questions.length,
      };

      if (errors.length > 0) {
        // Vẫn cho xuất nhưng cảnh báo nội dung chưa đầy đủ
        setErrorMessage(`Đề còn ${errors.length} vấn đề nội dung. Tệp xuất vẫn dùng đúng nội dung hiện tại.`);
      }

      if (kind === 'word') {
        exportExamToWord(fresh, { mode });
      } else {
        exportExamToPdf(fresh, { mode });
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Lỗi khi xuất tài liệu.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkComplete = async (exam: GeneratedExam) => {
    const errors = validateDraftExam(exam);
    if (errors.length > 0) {
      setErrorMessage(`Không thể hoàn thiện: ${errors[0]}`);
      return;
    }

    setBusyId(exam.id);
    try {
      const res = await saveExamToStorage(
        { ...exam, status: 'approved', revision: (exam.revision || 1) + 1 },
        user
      );
      if (!res.success) {
        setErrorMessage(res.error || 'Không lưu được đề.');
        return;
      }
      setNotice('Đã chuyển đề sang trạng thái hoàn thiện.');
      onReload();
    } finally {
      setBusyId(null);
    }
  };

  /* ------------------------------------------------------------------ */
  const renderCard = (exam: GeneratedExam) => {
    const totalScore = computeTotalScore(exam.questions);
    const isApproved = exam.status === 'approved';
    const isBusy = busyId === exam.id;

    return (
      <div
        key={exam.id}
        className="p-4 rounded-xl border border-slate-200 bg-surface hover:border-primary/40 shadow-xs transition space-y-2.5 flex flex-col"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-primary-light text-primary">
                {exam.subject} {exam.grade}
              </span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                  isApproved
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                {isApproved ? 'Đã hoàn thiện' : 'Bản nháp'}
              </span>
              {exam.pendingSync && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200">
                  Chưa đồng bộ
                </span>
              )}
            </div>
            <h3 className="font-bold text-xs text-textPrimary mt-1 line-clamp-2" title={exam.title}>
              {exam.title}
            </h3>
          </div>
          <span className="text-[10px] text-textSecondary font-mono shrink-0">
            {formatSavedTime(exam.updatedAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-textSecondary">
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3 w-3" /> {exam.questions.length} câu
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" /> {exam.durationMinutes} phút
          </span>
          <span>Thang điểm: {totalScore}đ</span>
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-1.5 mt-auto">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleOpen(exam)}
              className="text-[11px] font-bold text-primary hover:underline inline-flex items-center gap-1"
            >
              <Edit3 className="h-3 w-3" />
              <span>Mở &amp; chỉnh sửa</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewExam(exam)}
              className="text-[11px] font-semibold text-slate-700 hover:text-primary inline-flex items-center gap-1"
            >
              <Eye className="h-3 w-3" />
              <span>Xem trước</span>
            </button>

            {!isApproved && (
              <button
                type="button"
                onClick={() => handleMarkComplete(exam)}
                disabled={isBusy}
                className="text-[11px] font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3 w-3" />
                <span>Hoàn thiện</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExport(exam, 'word', 'combined')}
              disabled={isBusy}
              className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
            >
              <FileDown className="h-3 w-3" />
              <span>Word</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport(exam, 'pdf', 'exam_only')}
              disabled={isBusy}
              className="text-[11px] font-semibold text-rose-700 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Download className="h-3 w-3" />
              <span>PDF (học sinh)</span>
            </button>

            <button
              type="button"
              onClick={() => handleDuplicate(exam)}
              disabled={isBusy}
              className="text-[11px] font-semibold text-slate-700 hover:text-primary inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Copy className="h-3 w-3" />
              <span>Bản sao</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRenameTarget(exam);
                setRenameValue(exam.title);
              }}
              disabled={isBusy}
              className="text-[11px] font-semibold text-slate-700 hover:text-primary inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Edit3 className="h-3 w-3" />
              <span>Đổi tên</span>
            </button>

            <button
              type="button"
              onClick={() => setDeleteTarget(exam)}
              disabled={isBusy}
              className="text-[11px] font-semibold text-red-600 hover:text-red-700 inline-flex items-center gap-1 disabled:opacity-50 ml-auto"
            >
              <Trash2 className="h-3 w-3" />
              <span>Xóa</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-textPrimary">
            Bộ đề đã lưu của tôi
          </h2>
          <p className="text-xs text-textSecondary mt-0.5">
            Chỉ hiển thị đề thuộc tài khoản đang đăng nhập. Ngân hàng câu hỏi gốc không bị ảnh hưởng.
          </p>
        </div>
        <button
          type="button"
          onClick={onReload}
          disabled={isLoading}
          className="text-xs text-primary font-semibold flex items-center gap-1 hover:underline disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1 h-10">
          {(
            [
              ['all', `Tất cả (${counts.all})`],
              ['draft', `Bản nháp (${counts.draft})`],
              ['approved', `Đã hoàn thiện (${counts.approved})`],
            ] as Array<[StatusFilter, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatusFilter(value)}
              className={`h-8 px-3 text-xs font-bold rounded-lg transition inline-flex items-center ${
                statusFilter === value
                  ? 'bg-surface text-primary shadow-xs border border-primary/20'
                  : 'text-textSecondary hover:text-textPrimary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-textSecondary pointer-events-none" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm theo tên đề, môn, khối lớp..."
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-border bg-surface text-xs sm:text-[13px] placeholder:text-textSecondary/60 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
          />
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 flex items-start justify-between gap-2">
          <span className="flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            {errorMessage}
          </span>
          <button type="button" onClick={() => setErrorMessage(null)} className="p-0.5 shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="p-0.5 shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {isLoading && exams.length === 0 ? (
        <div className="py-10 text-center text-xs text-textSecondary">
          <RefreshCw className="h-5 w-5 animate-spin text-primary mx-auto mb-2" />
          Đang tải danh sách đề...
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-10 text-center text-xs text-textSecondary space-y-1">
          <FileText className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="font-semibold text-slate-700">Chưa có đề nào phù hợp</p>
          <p className="text-[11px]">
            Hãy chuyển sang mục <strong>1. Soạn đề từ Ngân hàng</strong> để tạo đề đầu tiên.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map(renderCard)}
        </div>
      )}

      {/* Modal xem trước */}
      <EduFlowModal
        isOpen={previewExam !== null}
        onClose={() => setPreviewExam(null)}
        maxWidth="max-w-3xl"
        icon={
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20">
            <Eye className="h-5 w-5" />
          </span>
        }
        title={previewExam?.title || 'Xem trước đề'}
        subtitle={
          previewExam
            ? `${previewExam.subject} • Lớp ${previewExam.grade} • ${previewExam.questions.length} câu • ${computeTotalScore(previewExam.questions)}đ`
            : ''
        }
      >
        {previewExam && (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[11px] text-emerald-800 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                Chế độ xem trước học sinh — không hiển thị đáp án và rubric.
              </div>

              {previewExam.questions.map((q, idx) => (
                <div key={q.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                  <p className="text-xs font-medium text-textPrimary leading-relaxed">
                    <strong>Câu {idx + 1}:</strong> {q.questionText}
                  </p>

                  {q.type === 'mcq' && q.options && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-3">
                      {q.options.map((opt, i) => (
                        <div key={i} className="rounded-lg border border-slate-200 bg-white p-1.5 text-[11px] text-slate-700">
                          {opt}
                        </div>
                      ))}
                    </div>
                  )}

                  {q.type === 'true_false' && q.subQuestions && (
                    <ul className="pl-4 space-y-1 text-[11px] text-slate-700 list-disc">
                      {q.subQuestions.map((sub) => (
                        <li key={sub.id}>{sub.statement}</li>
                      ))}
                    </ul>
                  )}

                  <span className="text-[10px] text-textSecondary">({q.points}đ)</span>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3 flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => { void handleExport(previewExam, 'pdf', 'exam_only'); }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                <Download className="h-3.5 w-3.5" />
                PDF học sinh
              </button>
              <button
                type="button"
                onClick={() => { void handleExport(previewExam, 'word', 'combined'); }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
              >
                <FileDown className="h-3.5 w-3.5" />
                Word kèm đáp án
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = previewExam;
                  setPreviewExam(null);
                  handleOpen(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary-hover"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Mở chỉnh sửa
              </button>
            </div>
          </>
        )}
      </EduFlowModal>

      {/* Modal đổi tên */}
      <EduFlowModal
        isOpen={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Đổi tên đề kiểm tra"
        icon={
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20">
            <Edit3 className="h-5 w-5" />
          </span>
        }
      >
        <div className="p-5 space-y-3 text-xs">
          <label className="font-bold text-slate-700 block">Tên đề mới</label>
          <input
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
            className="w-full rounded-xl border border-border px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <p className="text-[11px] text-textSecondary">
            Chỉ đổi tên đề cá nhân. Câu hỏi trong ngân hàng chung không thay đổi.
          </p>
        </div>
        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setRenameTarget(null)}
            className="rounded-xl border border-border bg-white px-4 py-2 text-xs font-bold text-slate-700"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleRenameSubmit}
            disabled={!renameValue.trim() || busyId === renameTarget?.id}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary-hover disabled:opacity-50"
          >
            Lưu tên mới
          </button>
        </div>
      </EduFlowModal>

      {/* Modal xác nhận xóa */}
      <EduFlowModal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Xóa đề cá nhân?"
        icon={
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 border border-rose-200">
            <Trash2 className="h-5 w-5" />
          </span>
        }
      >
        <div className="p-5 space-y-2 text-xs">
          <p className="text-slate-700">
            Bạn sắp xóa <strong>{deleteTarget?.title}</strong> khỏi thư viện cá nhân. Hành động này không thể hoàn tác.
          </p>
          <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
            Câu hỏi trong ngân hàng dùng chung <strong>không bị xóa</strong>.
          </p>
        </div>
        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="rounded-xl border border-border bg-white px-4 py-2 text-xs font-bold text-slate-700"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleDeleteSubmit}
            disabled={busyId === deleteTarget?.id}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            Xóa đề
          </button>
        </div>
      </EduFlowModal>
    </div>
  );
};
