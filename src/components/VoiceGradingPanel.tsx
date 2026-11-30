import React, { useState, useEffect, useRef } from 'react';
import { 
  Mic, 
  MicOff, 
  CheckCircle2, 
  AlertCircle, 
  AlertTriangle, 
  Trash2, 
  RotateCcw, 
  Check, 
  UserPlus,
  Users
} from 'lucide-react';
import type { 
  StudentGradeRow, 
  VoicePreviewRow, 
  MicState 
} from '../types';
import { 
  parseVietnameseVoiceTranscript, 
  buildVoicePreviewRows 
} from '../utils/vietnameseSpeechParser';
import { deduplicateVoiceTranscripts } from '../services/studentNameMatchingService';
import { validateScore } from '../utils/gradeValidator';

interface VoiceGradingPanelProps {
  rows: StudentGradeRow[];
  onApplyScores: (
    updates: { rowId: string; scoreRaw: string }[],
    newStudents?: { studentName: string; scoreRaw: string }[]
  ) => void;
  onClose?: () => void;
  linkedClassId?: string;
  className?: string;
}

export const VoiceGradingPanel: React.FC<VoiceGradingPanelProps> = ({
  rows,
  onApplyScores,
  linkedClassId,
  className,
}) => {
  // Trạng thái micro và nhận diện
  const [micState, setMicState] = useState<MicState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<string>('');
  const [interimText, setInterimText] = useState<string>('');

  // Danh sách dòng xem trước (Preview Table)
  const [previewRows, setPreviewRows] = useState<VoicePreviewRow[]>([]);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Reference lưu trữ rows mới nhất để tránh hủy SpeechRecognition khi rows cập nhật
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // Reference Web Speech Recognition
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);
  const accumulatedTranscriptRef = useRef<string>('');

  // Tự động làm mới khi đổi lớp để tránh gán nhầm kết quả lớp trước
  const prevClassIdRef = useRef(linkedClassId);
  useEffect(() => {
    if (prevClassIdRef.current !== linkedClassId) {
      prevClassIdRef.current = linkedClassId;
      setTranscript('');
      setInterimText('');
      setPreviewRows([]);
      accumulatedTranscriptRef.current = '';
      setErrorMessage(null);
      setSuccessToast(null);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
      setMicState('idle');
    }
  }, [linkedClassId]);

  // Khởi tạo và kiểm tra hỗ trợ Web Speech API
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRecognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionClass) {
      setMicState('unsupported');
      setErrorMessage(
        'Trình duyệt chưa hỗ trợ Web Speech API. Vui lòng mở trang trên Google Chrome hoặc Microsoft Edge để nhận diện giọng nói.'
      );
      return;
    }

    const recognition = new SpeechRecognitionClass();
    recognition.lang = 'vi-VN';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      let finalSpeech = '';
      let currentInterim = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const item = event.results[i];
        if (item.isFinal) {
          finalSpeech += item[0].transcript + ' ';
        } else {
          currentInterim += item[0].transcript;
        }
      }

      setInterimText(currentInterim.trim());

      if (finalSpeech.trim()) {
        const updatedTotal = (accumulatedTranscriptRef.current + ' ' + finalSpeech).trim();
        accumulatedTranscriptRef.current = updatedTotal;
        setTranscript(updatedTotal);

        // Phân tích văn bản nhận diện thành tên và điểm, khử lặp sự kiện, sau đó tạo bảng xem trước
        const parsed = parseVietnameseVoiceTranscript(updatedTotal, rowsRef.current);
        const deduped = deduplicateVoiceTranscripts(parsed);
        const previews = buildVoicePreviewRows(deduped, rowsRef.current);
        setPreviewRows(previews);
      }
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onerror = (event: any) => {
      if (event.error === 'not-allowed') {
        setMicState('permission_denied');
        setErrorMessage('Quyền truy cập micro bị từ chối. Hãy nhấp vào biểu tượng ổ khóa trên thanh địa chỉ để cấp quyền micro.');
      } else if (event.error === 'no-speech') {
        setErrorMessage('Không nhận được giọng nói. Vui lòng đọc to, rõ ràng và gần micro hơn.');
      } else if (event.error === 'network') {
        setMicState('error');
        setErrorMessage('Lỗi kết nối mạng khi xử lý giọng nói qua dịch vụ trình duyệt.');
      } else if (event.error === 'aborted') {
        setMicState('idle');
      } else {
        setMicState('error');
        setErrorMessage(`Lỗi nhận diện: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setInterimText('');
      setMicState((prev) => (prev === 'listening' ? 'idle' : prev));
    };

    recognitionRef.current = recognition;

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  // Bắt đầu đọc điểm
  const handleStartListening = () => {
    setErrorMessage(null);
    setSuccessToast(null);

    if (!recognitionRef.current) {
      setMicState('unsupported');
      return;
    }

    try {
      recognitionRef.current.start();
      setMicState('listening');
    } catch {
      try {
        recognitionRef.current.stop();
        setTimeout(() => {
          recognitionRef.current?.start();
          setMicState('listening');
        }, 150);
      } catch {
        // Ignore
      }
    }
  };

  // Dừng đọc điểm
  const handleStopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
    }
    setMicState('idle');
    setInterimText('');
  };

  // Chỉnh sửa họ tên trực tiếp trên bảng xem trước
  const handleUpdatePreviewName = (previewId: string, updatedName: string) => {
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.id !== previewId) return row;

        // Tái đối chiếu với bảng hiện tại theo tên mới
        const singleParsed = {
          id: row.id,
          rawSegment: `${updatedName} ${row.newScoreRaw}`,
          studentName: updatedName,
          scoreRaw: row.newScoreRaw,
          scoreParsed: row.newScoreRaw,
          isRecognized: true
        };
        const reEvaluated = buildVoicePreviewRows([singleParsed], rows)[0];

        return {
          ...row,
          studentName: updatedName,
          targetRowId: reEvaluated.targetRowId,
          matchedStt: reEvaluated.matchedStt,
          status: reEvaluated.status,
          statusMessage: reEvaluated.statusMessage,
          candidates: reEvaluated.candidates,
          selected: reEvaluated.status === 'valid' || reEvaluated.status === 'new_student' || reEvaluated.status === 'existing_score_diff'
        };
      })
    );
  };

  // Chỉnh sửa điểm trực tiếp trên bảng xem trước bằng bàn phím
  const handleUpdatePreviewScore = (previewId: string, updatedScore: string) => {
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.id !== previewId) return row;

        const valRes = validateScore(updatedScore);
        const isValid = valRes.isValid;

        let nextStatus = row.status;
        let nextMessage = row.statusMessage;

        if (!isValid) {
          nextStatus = 'invalid_score';
          nextMessage = valRes.errorMessage || 'Điểm không hợp lệ';
        } else {
          if (row.targetRowId) {
            const isDiff = row.oldScoreRaw !== '' && row.oldScoreRaw !== updatedScore;
            nextStatus = isDiff ? 'existing_score_diff' : 'valid';
            nextMessage = isDiff ? `Điểm cũ khác điểm mới: ${row.oldScoreRaw} → ${updatedScore}` : 'Hợp lệ';
          } else if (row.status === 'new_student') {
            nextStatus = 'new_student';
            nextMessage = 'Học sinh mới (chưa có trong bảng)';
          } else {
            nextStatus = 'valid';
            nextMessage = 'Hợp lệ';
          }
        }

        return {
          ...row,
          newScoreRaw: updatedScore,
          scoreNumeric: valRes.numericValue,
          status: nextStatus,
          statusMessage: nextMessage,
          selected: isValid && (nextStatus === 'valid' || nextStatus === 'new_student' || nextStatus === 'existing_score_diff')
        };
      })
    );
  };

  // Chọn học sinh cụ thể khi bị trùng tên hoặc chọn từ gợi ý
  const handleSelectCandidate = (previewId: string, candidateRowId: string) => {
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.id !== previewId) return row;

        const target = rows.find((r) => r.id === candidateRowId);
        if (!target) return row;

        const stt = target.stt || rows.indexOf(target) + 1;
        const oldScore = target.scoreRaw.trim();
        const isDiff = oldScore !== '' && oldScore !== row.newScoreRaw;

        return {
          ...row,
          targetRowId: target.id,
          matchedStt: stt,
          studentName: target.studentName,
          oldScoreRaw: oldScore,
          status: isDiff ? 'existing_score_diff' : 'valid',
          statusMessage: isDiff
            ? `Điểm cũ khác điểm mới: ${oldScore} → ${row.newScoreRaw}`
            : `Đã chọn STT ${stt} - ${target.studentName}`,
          selected: true
        };
      })
    );
  };

  // Bật/tắt chọn dòng trong bảng xem trước
  const handleToggleSelectRow = (previewId: string) => {
    setPreviewRows((prev) =>
      prev.map((r) => (r.id === previewId ? { ...r, selected: !r.selected } : r))
    );
  };

  // Xóa một dòng kết quả nhận diện sai
  const handleDeletePreviewRow = (previewId: string) => {
    setPreviewRows((prev) => prev.filter((r) => r.id !== previewId));
  };

  // Hủy toàn bộ kết quả nhận diện
  const handleClearAll = () => {
    setTranscript('');
    setInterimText('');
    setPreviewRows([]);
    accumulatedTranscriptRef.current = '';
    setErrorMessage(null);
    setSuccessToast(null);
  };

  // Xác nhận cập nhật điểm vào bảng điểm chính
  const handleConfirmApply = () => {
    // 1. Các dòng cập nhật vào học sinh đã có trong bảng (chỉ khi có targetRowId hợp lệ)
    const updateRows = previewRows.filter(
      (r) =>
        r.selected &&
        r.targetRowId !== null &&
        r.scoreNumeric !== null &&
        r.status !== 'invalid_score' &&
        r.status !== 'duplicate_name' &&
        r.status !== 'approximate_match' &&
        r.status !== 'not_found'
    );

    // 2. Các dòng học sinh mới cần thêm vào bảng (chế độ tự do)
    const newStudentRows = previewRows.filter(
      (r) =>
        r.selected &&
        r.targetRowId === null &&
        r.status === 'new_student' &&
        r.scoreNumeric !== null &&
        r.studentName.trim() !== ''
    );

    if (updateRows.length === 0 && newStudentRows.length === 0) {
      setErrorMessage(
        'Không có dòng hợp lệ nào được chọn để cập nhật. Hãy chọn đúng học sinh khi bị trùng tên hoặc chọn từ gợi ý.'
      );
      return;
    }

    const updates = updateRows.map((r) => ({
      rowId: r.targetRowId as string,
      scoreRaw: r.newScoreRaw
    }));

    const newStudents = newStudentRows.map((r) => ({
      studentName: r.studentName.trim(),
      scoreRaw: r.newScoreRaw
    }));

    onApplyScores(updates, newStudents);
    const totalCount = updates.length + newStudents.length;
    setSuccessToast(`Đã cập nhật thành công ${totalCount} học sinh vào bảng điểm chính!`);

    // Dọn dẹp preview sau khi áp dụng
    setPreviewRows([]);
    setTranscript('');
    accumulatedTranscriptRef.current = '';
  };

  // Đếm các mục đủ điều kiện cập nhật
  const selectedCount = previewRows.filter(
    (r) =>
      r.selected &&
      ((r.targetRowId !== null &&
        r.status !== 'duplicate_name' &&
        r.status !== 'approximate_match' &&
        r.status !== 'not_found') ||
        r.status === 'new_student') &&
      r.status !== 'invalid_score'
  ).length;

  return (
    <div className="rounded-card border border-primary/30 bg-surface p-3.5 shadow-subtle space-y-3 animate-in fade-in duration-150">
      {/* 1. Header & Điều Khiển Tối Giản */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary-light text-primary">
              <Mic className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-xs font-bold text-textPrimary uppercase tracking-wider">
              Nhập điểm bằng giọng nói
            </h2>
            {/* Chỉ báo trạng thái micro */}
            {micState === 'listening' ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                Đang lắng nghe...
              </span>
            ) : (
              <span className="text-[11px] text-textSecondary font-medium">
                (Sẵn sàng)
              </span>
            )}
            {className && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary bg-primary-light/60 border border-primary/20 px-2 py-0.5 rounded-full">
                Lớp: {className}
              </span>
            )}
          </div>
          <p className="text-2xs text-textSecondary">
            Đọc tự nhiên: <strong className="text-primary font-semibold">&ldquo;Nguyễn Văn An tám phẩy năm&rdquo;</strong>, <strong className="text-primary font-semibold">&ldquo;Trần Thị Bình chín&rdquo;</strong> (không cần đọc STT hay từ &ldquo;điểm&rdquo;).
          </p>
        </div>

        {/* Nút Micro Bắt đầu / Dừng Đọc */}
        <div className="flex items-center gap-2 w-full sm:w-auto pt-1 sm:pt-0">
          {micState === 'listening' ? (
            <button
              type="button"
              onClick={handleStopListening}
              className="flex-1 sm:flex-initial inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700 transition active:scale-95 animate-pulse"
            >
              <MicOff className="h-3.5 w-3.5" />
              <span>Dừng đọc</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartListening}
              disabled={micState === 'unsupported'}
              className="flex-1 sm:flex-initial inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-bold text-white shadow-xs hover:bg-primary-hover transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>Bắt đầu đọc</span>
            </button>
          )}

          {transcript && (
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex h-9 sm:h-8 items-center justify-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-textSecondary hover:text-rose-600 hover:bg-rose-50 transition"
              title="Xóa phiên đọc"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Làm mới</span>
            </button>
          )}
        </div>
      </div>

      {/* Thông báo lỗi nếu có */}
      {errorMessage && (
        <div className="rounded-md border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700 flex items-start gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Thông báo thành công nếu có */}
      {successToast && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-800 flex items-start gap-1.5 animate-in fade-in">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
          <span className="font-medium">{successToast}</span>
        </div>
      )}

      {/* Nội dung vừa đọc (Transcript thô) */}
      <div className="rounded-md border border-border bg-background p-2.5 sm:p-2 text-xs font-mono leading-relaxed break-words overflow-hidden">
        {transcript ? (
          <span className="text-textPrimary">{transcript}</span>
        ) : (
          <span className="text-textSecondary/60 italic">
            {micState === 'listening'
              ? 'Đang lắng nghe... Hãy đọc tên học sinh và điểm (ví dụ: "Nguyễn Văn An tám phẩy năm")...'
              : 'Nội dung đọc sẽ hiển thị ở đây.'}
          </span>
        )}
        {interimText && (
          <span className="text-primary italic font-semibold ml-1.5 animate-pulse">
            {interimText}...
          </span>
        )}
      </div>


      {/* 2. BẢNG XEM TRƯỚC (Preview Table) */}
      {previewRows.length > 0 && (
        <div className="space-y-2 pt-1 border-t border-border/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-textPrimary">
                Kết quả nhận diện ({previewRows.length})
              </span>
              <span className="text-2xs text-textSecondary">
                (Đủ điều kiện: <strong className="text-emerald-700">{selectedCount}</strong>)
              </span>
            </div>

            {/* Nút hành động Xác nhận & Hủy */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleClearAll}
                className="flex-1 sm:flex-initial inline-flex h-8 sm:h-7 items-center justify-center gap-1 rounded border border-border bg-white px-2.5 text-xs font-medium text-textSecondary hover:bg-slate-50 transition"
              >
                Hủy bỏ
              </button>

              <button
                type="button"
                onClick={handleConfirmApply}
                disabled={selectedCount === 0}
                className="flex-1 sm:flex-initial inline-flex h-8 sm:h-7 items-center justify-center gap-1.5 rounded bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Cập nhật các dòng đã chọn vào bảng điểm chính"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Xác nhận ({selectedCount})</span>
              </button>
            </div>
          </div>

          {/* Bảng chi tiết Preview */}
          <div className="rounded-card border border-border bg-white overflow-hidden shadow-2xs">
            <div className="overflow-x-auto max-h-64">
              <table className="w-full min-w-[500px] text-left border-collapse text-[13px]">
                <thead className="sticky top-0 z-10 bg-background/95 backdrop-blur-xs border-b border-border text-textSecondary text-2xs font-semibold">
                  <tr>
                    <th className="py-2 px-2.5 w-9 text-center">Chọn</th>
                    <th className="py-2 px-2.5 min-w-[200px]">Họ và tên</th>
                    <th className="py-2 px-2.5 w-24 text-center">Điểm nhận diện</th>
                    <th className="py-2 px-2.5 min-w-[210px]">Trạng thái / Đối chiếu</th>
                    <th className="py-2 px-2.5 w-12 text-center">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/80">
                  {previewRows.map((row) => {
                    const isError = row.status === 'invalid_score' || row.status === 'missing_score' || row.status === 'unclear';
                    const isDiff = row.status === 'existing_score_diff';
                    const isDuplicate = row.status === 'duplicate_name';
                    const isApproximate = row.status === 'approximate_match';
                    const isNotFound = row.status === 'not_found';
                    const isNew = row.status === 'new_student';

                    const isUnconfirmed = (isDuplicate || isApproximate || isNotFound) && !row.targetRowId;

                    return (
                      <tr
                        key={row.id}
                        className={`h-[38px] transition-colors ${
                          isError
                            ? 'bg-rose-50/40 hover:bg-rose-50/70'
                            : isDiff || isDuplicate || isApproximate
                            ? 'bg-amber-50/30 hover:bg-amber-50/60'
                            : isNotFound
                            ? 'bg-rose-50/30 hover:bg-rose-50/50'
                            : 'hover:bg-primary-light/20'
                        }`}
                      >
                        {/* Checkbox chọn để cập nhật */}
                        <td className="py-1 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            disabled={isError || isUnconfirmed}
                            onChange={() => handleToggleSelectRow(row.id)}
                            className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary/20 cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>

                        {/* Họ và tên (Cho phép sửa bằng bàn phím) */}
                        <td className="py-1 px-2.5">
                          <div className="space-y-1">
                            <input
                              type="text"
                              value={row.studentName}
                              onChange={(e) => handleUpdatePreviewName(row.id, e.target.value)}
                              placeholder="Nhập họ và tên..."
                              className="w-full h-7 rounded border border-transparent bg-transparent px-1.5 text-[13px] font-medium text-textPrimary hover:border-border focus:border-primary focus:bg-white focus:outline-none transition"
                              title="Bấm vào để sửa tên nếu nhận diện chưa đúng"
                            />

                            {/* Dropdown chọn học sinh nếu trùng họ tên (STT, Họ tên, Ngày sinh) */}
                            {isDuplicate && row.candidates && (
                              <div className="flex items-center gap-1 text-2xs text-amber-800 bg-amber-50 p-1 rounded border border-amber-200">
                                <Users className="h-3 w-3 shrink-0 text-amber-600" />
                                <select
                                  value={row.targetRowId || ''}
                                  onChange={(e) => handleSelectCandidate(row.id, e.target.value)}
                                  className="h-6 text-2xs font-medium rounded border border-amber-300 bg-white px-1 text-textPrimary focus:outline-none focus:border-primary w-full"
                                >
                                  <option value="">-- Chọn đúng học sinh ({row.candidates.length} em trùng tên) --</option>
                                  {row.candidates.map((c) => (
                                    <option key={c.rowId} value={c.rowId}>
                                      STT {c.stt}: {c.studentName} {c.dob ? `(NS: ${c.dob}) ` : ''}{c.oldScoreRaw ? `(Điểm hiện có: ${c.oldScoreRaw})` : '(Chưa có điểm)'}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {/* Dropdown chọn học sinh gợi ý nếu nhận diện gần đúng */}
                            {isApproximate && row.candidates && (
                              <div className="flex items-center gap-1 text-2xs text-blue-800 bg-blue-50 p-1 rounded border border-blue-200">
                                <AlertTriangle className="h-3 w-3 shrink-0 text-blue-600" />
                                <select
                                  value={row.targetRowId || ''}
                                  onChange={(e) => handleSelectCandidate(row.id, e.target.value)}
                                  className="h-6 text-2xs font-medium rounded border border-blue-300 bg-white px-1 text-textPrimary focus:outline-none focus:border-primary w-full"
                                >
                                  <option value="">-- Gợi ý tên gần giống ({row.candidates.length} em): Bấm để chọn --</option>
                                  {row.candidates.map((c) => (
                                    <option key={c.rowId} value={c.rowId}>
                                      STT {c.stt}: {c.studentName} {c.dob ? `(NS: ${c.dob}) ` : ''}{c.oldScoreRaw ? `(Điểm: ${c.oldScoreRaw})` : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {/* Tùy chọn gán học sinh nếu không tìm thấy trong lớp */}
                            {isNotFound && rows.some((r) => r.studentName.trim()) && (
                              <div className="flex items-center gap-1 text-2xs text-rose-800 bg-rose-50 p-1 rounded border border-rose-200">
                                <AlertCircle className="h-3 w-3 shrink-0 text-rose-600" />
                                <select
                                  value={row.targetRowId || ''}
                                  onChange={(e) => handleSelectCandidate(row.id, e.target.value)}
                                  className="h-6 text-2xs font-medium rounded border border-rose-300 bg-white px-1 text-textPrimary focus:outline-none focus:border-primary w-full"
                                >
                                  <option value="">-- Không có trong lớp: Chọn thủ công từ lớp --</option>
                                  {rows
                                    .filter((r) => r.studentName.trim())
                                    .map((r, rIdx) => (
                                      <option key={r.id} value={r.id}>
                                        STT {r.stt || rIdx + 1}: {r.studentName} {r.dob ? `(NS: ${r.dob}) ` : ''}
                                      </option>
                                    ))}
                                </select>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Điểm nhận diện (Cho phép sửa bằng bàn phím) */}
                        <td className="py-1 px-2.5 text-center">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.newScoreRaw}
                            onChange={(e) => handleUpdatePreviewScore(row.id, e.target.value)}
                            placeholder="0 - 10"
                            maxLength={5}
                            className={`w-16 min-h-[40px] sm:min-h-0 sm:h-7 text-center font-bold rounded border px-1 text-[13px] focus:bg-white focus:outline-none transition mx-auto block ${
                              isError
                                ? 'border-rose-400 bg-rose-50 text-rose-700'
                                : 'border-border bg-background text-primary focus:border-primary'
                            }`}
                            title="Bấm vào để sửa điểm bằng bàn phím"
                          />
                        </td>

                        {/* Trạng thái / Đối chiếu */}
                        <td className="py-1 px-2.5 text-xs">
                          {row.status === 'valid' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-2xs font-semibold text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              {row.matchedStt ? `Khớp STT ${row.matchedStt}` : 'Hợp lệ'}
                            </span>
                          )}

                          {isNew && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-2xs font-semibold text-indigo-700 border border-indigo-200">
                              <UserPlus className="h-3 w-3 text-indigo-600" />
                              Học sinh mới (thêm dòng)
                            </span>
                          )}

                          {isDiff && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 border border-amber-200"
                              title={row.statusMessage}
                            >
                              <AlertTriangle className="h-3 w-3 text-amber-600" />
                              Điểm cũ: {row.oldScoreRaw} → {row.newScoreRaw}
                            </span>
                          )}

                          {isDuplicate && !row.targetRowId && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-semibold text-amber-900 border border-amber-300">
                              <Users className="h-3 w-3 text-amber-700" />
                              Trùng tên - Cần chọn em đúng
                            </span>
                          )}

                          {isApproximate && !row.targetRowId && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-2xs font-semibold text-blue-900 border border-blue-300">
                              <AlertTriangle className="h-3 w-3 text-blue-700" />
                              Gần giống - Cần xác nhận
                            </span>
                          )}

                          {isNotFound && !row.targetRowId && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-2xs font-semibold text-rose-900 border border-rose-300">
                              <AlertCircle className="h-3 w-3 text-rose-700" />
                              Không tìm thấy trong lớp
                            </span>
                          )}

                          {row.status === 'invalid_score' && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-2xs font-semibold text-rose-700 border border-rose-200"
                              title={row.statusMessage}
                            >
                              <AlertCircle className="h-3 w-3 text-rose-600" />
                              {row.statusMessage.length > 20 ? `${row.statusMessage.slice(0, 20)}...` : row.statusMessage}
                            </span>
                          )}

                          {row.status === 'missing_score' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-2xs font-semibold text-rose-700 border border-rose-200">
                              <AlertCircle className="h-3 w-3 text-rose-600" />
                              Thiếu điểm
                            </span>
                          )}

                          {row.status === 'unclear' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-2xs font-medium text-textSecondary border border-slate-200">
                              Chưa rõ câu đọc
                            </span>
                          )}
                        </td>

                        {/* Thao tác xóa */}
                        <td className="py-1 px-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeletePreviewRow(row.id)}
                            className="rounded p-1 text-textSecondary hover:text-rose-600 hover:bg-rose-50 transition"
                            title="Xóa mục này"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Chú thích bảng preview */}
            <div className="border-t border-border bg-background/50 px-3 py-1.5 text-2xs text-textSecondary flex items-center justify-between">
              <span>* Chỉ những dòng được đánh dấu chọn <Check className="inline h-3 w-3 text-emerald-600" /> mới được cập nhật vào bảng điểm chính</span>
              <span>Có thể sửa trực tiếp tên hoặc điểm bằng bàn phím</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
