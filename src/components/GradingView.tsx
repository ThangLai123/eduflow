import React, { useState, useRef, useEffect } from 'react';
import { 
  Keyboard, 
  Mic, 
  Camera, 
  Plus, 
  CheckCircle2, 
  FileSpreadsheet, 
  Trash2, 
  AlertCircle,
  Info,
  AlertTriangle,
  X,
  PlusCircle,
  RotateCcw,
  Cloud,
  RotateCw,
  School
} from 'lucide-react';
import type { GradingMethod, StudentGradeRow, MetaInfo, ClassItem } from '../types';
import { exportGradesToExcel } from '../utils/excelExporter';
import { createEmptyRow, createInitialGradingRows, parseScoreForSave } from '../utils/quickGradingRows';
import { VoiceGradingPanel } from './VoiceGradingPanel';
import { ImageGradingPanel } from './ImageGradingPanel';
import { useAuth } from '../context/AuthContext';
import { 
  fetchTeacherClasses,
  saveScoresForTeacherClass 
} from '../services/classStorageService';

interface GradingViewProps {
  rows?: StudentGradeRow[];
  setRows?: React.Dispatch<React.SetStateAction<StudentGradeRow[]>>;
  meta?: MetaInfo;
  setMeta?: React.Dispatch<React.SetStateAction<MetaInfo>>;
  initialClassId?: string;
  initialExamTitle?: string;
}


export const GradingView: React.FC<GradingViewProps> = ({
  rows: externalRows,
  setRows: externalSetRows,
  meta: externalMeta,
  setMeta: externalSetMeta,
  initialClassId
}) => {
  // Phương thức nhập: Thủ công | Giọng nói | Hình ảnh OCR
  const [method, setMethod] = useState<GradingMethod>('manual');

  // Mặc định: 1 dòng trống để nhập ngay (không có học sinh mẫu)
  const [internalRows, setInternalRows] = useState<StudentGradeRow[]>(createInitialGradingRows);

  const [internalMeta, setInternalMeta] = useState<MetaInfo>({
    className: '',
    subjectName: ''
  });

  const rows = externalRows ?? internalRows;
  const setRows = externalSetRows ?? setInternalRows;
  const meta = externalMeta ?? internalMeta;
  const setMeta = externalSetMeta ?? setInternalMeta;

  // Thông báo phản hồi
  const [alertMessage, setAlertMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [mobileSearchQuery, setMobileSearchQuery] = useState('');

  // Danh sách lớp học từ Supabase (Cách 2 - Tùy chọn)
  const { user, profile } = useAuth();
  const [classList, setClassList] = useState<ClassItem[]>([]);
  const [classStatus, setClassStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [classReloadKey, setClassReloadKey] = useState(0);
  const [linkedClassId, setLinkedClassId] = useState<string>(initialClassId || '');

  // Tracking focus bàn phím
  const [focusedRowIndex, setFocusedRowIndex] = useState<number | null>(null);
  const [focusedField, setFocusedField] = useState<'name' | 'score' | null>(null);

  // References bàn phím điều hướng
  const nameInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const scoreInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const pendingFocusRef = useRef<{ index: number; field: 'name' | 'score' } | null>(null);

  // Tải danh sách lớp thuộc tài khoản giáo viên (RLS theo teacher_id). Lỗi -> báo lỗi + Thử lại, không dùng dữ liệu mẫu.
  useEffect(() => {
    let isMounted = true;
    setClassStatus('loading');
    fetchTeacherClasses(user, profile?.education_level)
      .then((cls) => {
        if (!isMounted) return;
        setClassList(cls);
        setClassStatus('ready');
      })
      .catch(() => {
        if (!isMounted) return;
        setClassList([]);
        setClassStatus('error');
      });
    return () => {
      isMounted = false;
    };
  }, [user, profile?.education_level, classReloadKey]);

  // Nạp lớp ban đầu nếu có initialClassId
  useEffect(() => {
    if (initialClassId && classList.length > 0) {
      handleSelectClass(initialClassId);
    }
  }, [initialClassId, classList]);

  // Điều phối focus khi thêm dòng
  useEffect(() => {
    if (pendingFocusRef.current) {
      const { index, field } = pendingFocusRef.current;
      pendingFocusRef.current = null;
      if (field === 'name') {
        nameInputRefs.current[index]?.focus();
      } else {
        scoreInputRefs.current[index]?.focus();
      }
    }
  }, [rows.length]);

  /**
   * CÁCH 2: Lấy danh sách học sinh từ lớp đã có trên Supabase
   * - Lấy sẵn tên học sinh và UUID nội bộ (studentId)
   * - Giáo viên chỉ việc nhập điểm và xuất Excel
   * - Nếu chọn lại "-- Nhập trực tiếp --", chuyển về bảng tự do
   */
  const handleSelectClass = (classId: string) => {
    const hasScores = rows.some((r) => r.scoreRaw.trim() !== '');
    if (hasUnsavedChanges || hasScores) {
      const confirmSwitch = window.confirm(
        'Bảng điểm hiện tại có dữ liệu chưa lưu. Thầy/Cô có muốn chuyển lớp khác không?'
      );
      if (!confirmSwitch) return;
    }

    setLinkedClassId(classId);

    if (!classId) {
      // Cách 1: Nhập trực tiếp, không liên kết lớp
      setMeta((prev) => ({ ...prev, className: '' }));
      setRows(createInitialGradingRows());
      setHasUnsavedChanges(false);
      setAlertMessage(null);
      pendingFocusRef.current = { index: 0, field: 'name' };
      return;
    }

    const cls = classList.find((c) => c.id === classId);
    if (!cls) return;

    setMeta((prev) => ({
      ...prev,
      className: cls.name,
      subjectName: prev.subjectName || cls.subject || ''
    }));

    if (cls.students && cls.students.length > 0) {
      const loadedRows: StudentGradeRow[] = cls.students.map((st, index) => ({
        id: `st-row-${st.id}`,
        studentId: st.id, // Giữ UUID nội bộ từ class_students.id
        stt: st.stt || index + 1,
        studentName: st.name,
        scoreRaw: '', // Giữ trống để giáo viên chỉ nhập điểm
        scoreNumeric: null,
        status: 'empty',
        statusMessage: '',
        dob: st.dob || '',
        gender: st.gender
      }));

      setRows(loadedRows);
      setHasUnsavedChanges(false);
      setAlertMessage({
        type: 'info',
        text: `Đã lấy ${cls.students.length} học sinh từ ${cls.name}.`
      });
      pendingFocusRef.current = { index: 0, field: 'score' };
    } else {
      setRows(createInitialGradingRows());
      setHasUnsavedChanges(false);
      setAlertMessage({
        type: 'info',
        text: `${cls.name} chưa có học sinh.`
      });
    }
  };

  /**
   * NGUYÊN TẮC XỬ LÝ ĐIỂM (Section IV):
   * Giữ nguyên nội dung do giáo viên nhập dạng chuỗi văn bản.
   * Ví dụ: 8 -> 8; 8,5 -> 8,5; 7.25 -> 7.25; 0 -> 0; trống -> trống.
   * Tuyệt đối KHÔNG tự động làm tròn, KHÔNG đổi dấu phẩy thành dấu chấm.
   */
  const handleUpdateCell = (
    id: string,
    field: 'studentName' | 'scoreRaw',
    value: string
  ) => {
    setRows((prevRows) =>
      prevRows.map((row) => {
        if (row.id !== id) return row;
        return {
          ...row,
          [field]: value
        };
      })
    );
    setHasUnsavedChanges(true);
  };

  // Thêm 1 dòng mới
  const handleAddRow = () => {
    const nextStt = rows.length + 1;
    const newRow = createEmptyRow(undefined, nextStt);
    pendingFocusRef.current = { index: rows.length, field: 'name' };
    setRows((prev) => [...prev, newRow]);
    setHasUnsavedChanges(true);
  };

  // Thêm nhanh 5 dòng
  const handleAddFiveRows = () => {
    const startIdx = rows.length;
    const newRows: StudentGradeRow[] = Array.from({ length: 5 }, (_, i) =>
      createEmptyRow(undefined, startIdx + i + 1)
    );
    pendingFocusRef.current = { index: startIdx, field: 'name' };
    setRows((prev) => [...prev, ...newRows]);
    setHasUnsavedChanges(true);
  };

  // Xóa từng dòng
  const handleDeleteRow = (id: string) => {
    setRows((prev) => {
      const filtered = prev.filter((r) => r.id !== id);
      // Đánh số lại STT cho các dòng
      return filtered.map((r, idx) => ({ ...r, stt: idx + 1 }));
    });
    setHasUnsavedChanges(true);
  };

  // Xóa toàn bộ và làm mới bảng với các dòng trống
  const handleConfirmClearAll = () => {
    setRows(createInitialGradingRows());
    setIsConfirmClearOpen(false);
    setHasUnsavedChanges(false);
    setAlertMessage(null);
    pendingFocusRef.current = { index: 0, field: 'name' };
  };

  /**
   * THAO TÁC NHẬP NHANH BẰNG BÀN PHÍM (Section V):
   * - Enter: chuyển xuống dòng tiếp theo (ở cuối thì tự động thêm dòng trong chế độ tự do).
   * - Tab: di chuyển giữa Họ tên và Điểm.
   * - Mũi tên lên / xuống: di chuyển giữa các dòng.
   */
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    field: 'name' | 'score'
  ) => {
    // 1. Phím Enter
    if (e.key === 'Enter') {
      if (e.repeat) {
        e.preventDefault();
        return;
      }
      e.preventDefault();

      if (field === 'name') {
        // Từ Họ tên chuyển sang Điểm của cùng học sinh
        scoreInputRefs.current[rowIndex]?.focus();
        return;
      }

      // Từ Điểm chuyển xuống ô tiếp theo
      const nextIndex = rowIndex + 1;
      if (nextIndex < rows.length) {
        const targetRef = (linkedClassId || rows[nextIndex]?.studentName?.trim())
          ? scoreInputRefs.current[nextIndex]
          : nameInputRefs.current[nextIndex];
        targetRef?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        targetRef?.focus();
      } else {
        // Nếu đã ở dòng cuối cùng:
        if (linkedClassId) {
          // Khi gắn với lớp thật, thông báo đã đến cuối danh sách lớp
          scoreInputRefs.current[rowIndex]?.focus();
          setAlertMessage({
            type: 'info',
            text: 'Đã đến học sinh cuối cùng của lớp. Thầy/Cô có thể Xuất Excel ngay!'
          });
        } else {
          // Chế độ nhập trực tiếp: tự động thêm dòng mới và chuyển xuống
          const newRow = createEmptyRow(undefined, nextIndex + 1);
          pendingFocusRef.current = { index: nextIndex, field: 'name' };
          setRows((prev) => [...prev, newRow]);
        }
      }
      return;
    }

    // 2. Phím Mũi tên xuống (ArrowDown)
    if (e.key === 'ArrowDown') {
      const nextIndex = rowIndex + 1;
      if (nextIndex < rows.length) {
        e.preventDefault();
        const targetRef = field === 'score' ? scoreInputRefs.current[nextIndex] : nameInputRefs.current[nextIndex];
        targetRef?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        targetRef?.focus();
      }
      return;
    }

    // 3. Phím Mũi tên lên (ArrowUp)
    if (e.key === 'ArrowUp') {
      const prevIndex = rowIndex - 1;
      if (prevIndex >= 0) {
        e.preventDefault();
        const targetRef = field === 'score' ? scoreInputRefs.current[prevIndex] : nameInputRefs.current[prevIndex];
        targetRef?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        targetRef?.focus();
      }
      return;
    }

    // 4. Phím Tab
    if (e.key === 'Tab') {
      if (field === 'name' && !e.shiftKey) {
        // Chuyển sang ô Điểm của cùng dòng (hành vi mặc định của Tab)
        return;
      }

      if (field === 'score' && !e.shiftKey) {
        const nextIndex = rowIndex + 1;
        if (nextIndex < rows.length) {
          e.preventDefault();
          // Trong lớp đã có tên, Tab chuyển thẳng ô Điểm tiếp theo để gõ liên tục
          const targetRef = linkedClassId ? scoreInputRefs.current[nextIndex] : nameInputRefs.current[nextIndex];
          targetRef?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          targetRef?.focus();
        } else if (!linkedClassId) {
          // Chế độ tự do ở cuối bảng: tự động thêm dòng mới
          e.preventDefault();
          const newRow = createEmptyRow(undefined, nextIndex + 1);
          pendingFocusRef.current = { index: nextIndex, field: 'name' };
          setRows((prev) => [...prev, newRow]);
        }
      } else if (field === 'score' && e.shiftKey) {
        if (linkedClassId && rowIndex > 0) {
          e.preventDefault();
          scoreInputRefs.current[rowIndex - 1]?.focus();
        }
      }
    }
  };

  /**
   * DÁN DỮ LIỆU TỪ EXCEL (Section V):
   * Giữ nguyên thứ tự dòng và nội dung văn bản gốc.
   * Hỗ trợ học sinh trùng tên mà không bị ghi đè.
   */
  const handlePaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    rowIndex: number,
    field: 'name' | 'score'
  ) => {
    const pasteText = e.clipboardData.getData('text');
    if (!pasteText) return;

    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);

    const hasMultipleLines = lines.length > 1;
    const hasTabs = lines.some((l) => l.includes('\t'));

    if (!hasMultipleLines && !hasTabs) {
      return;
    }

    e.preventDefault();

    const parsedData = lines.map((line) => {
      const parts = line.split('\t').map((p) => p.trim());

      // 3 cột trở lên: STT \t Họ tên \t Điểm
      if (parts.length >= 3) {
        if (/^\d+$/.test(parts[0]) && /[a-zA-Zà-ỹÀ-Ỹ]/.test(parts[1])) {
          return { name: parts[1], score: parts[2] };
        }
        return { name: parts[0], score: parts[1] };
      }

      // 2 cột: Họ tên \t Điểm
      if (parts.length === 2) {
        if (/^\d+$/.test(parts[0]) && /[a-zA-Zà-ỹÀ-Ỹ]/.test(parts[1]) && isNaN(Number(parts[1].replace(',', '.')))) {
          return { name: parts[1], score: '' };
        }
        return { name: parts[0], score: parts[1] };
      }

      // 1 cột
      return field === 'name'
        ? { name: parts[0], score: '' }
        : { name: '', score: parts[0] };
    });

    setRows((prevRows) => {
      const newRows = [...prevRows];

      parsedData.forEach((item, offset) => {
        const targetIndex = rowIndex + offset;
        if (targetIndex < newRows.length) {
          const current = newRows[targetIndex];
          const newName = item.name !== '' ? item.name : (field === 'name' ? item.name : current.studentName);
          const newScore = item.score !== '' ? item.score : (field === 'score' ? item.score : current.scoreRaw);

          newRows[targetIndex] = {
            ...current,
            studentName: newName,
            scoreRaw: newScore
          };
        } else {
          // Bổ sung thêm dòng mới nếu dán vượt quá số dòng hiện có
          newRows.push({
            id: `${Date.now()}-${offset}-${Math.random().toString(36).slice(2, 7)}`,
            stt: newRows.length + 1,
            studentName: item.name,
            scoreRaw: item.score,
            scoreNumeric: null,
            status: 'empty',
            statusMessage: ''
          });
        }
      });

      return newRows;
    });

    setAlertMessage({
      type: 'info',
      text: `Đã dán ${parsedData.length} dòng từ Excel vào bảng điểm.`
    });
    setHasUnsavedChanges(true);
  };

  /**
   * XUẤT EXCEL (Section VI):
   * Xuất file .xlsx với đúng hai cột: "Họ và tên học sinh" | "Điểm".
   * Giữ nguyên nguyên văn chuỗi do giáo viên nhập (8, 8,5, 7.25, 0, để trống...).
   * Không bắt buộc lưu Supabase mới được xuất.
   */
  const handleExportExcel = async () => {
    // Lọc dòng có dữ liệu (có tên hoặc có điểm)
    const exportable = rows.filter(
      (r) => r.studentName.trim().length > 0 || r.scoreRaw.trim().length > 0
    );

    if (exportable.length === 0 || !exportable.some((r) => r.studentName.trim())) {
      setAlertMessage({ type: 'error', text: 'Chưa có học sinh để xuất Excel.' });
      return;
    }

    try {
      setIsExporting(true);
      await exportGradesToExcel(rows, meta);
      setAlertMessage({
        type: 'success',
        text: `Đã xuất ${exportable.length} dòng ra Excel.`
      });
    } catch (err: unknown) {
      const errMessage = err instanceof Error ? err.message : 'Có lỗi xảy ra khi tạo file Excel.';
      setAlertMessage({
        type: 'error',
        text: `Lỗi xuất file: ${errMessage}`
      });
    } finally {
      setIsExporting(false);
    }
  };

  /**
   * LƯU VÀO SUPABASE (Tùy chọn - Chỉ khi giáo viên chọn lớp có sẵn):
   * Lưu điểm vào class_students mà không bắt buộc khi xuất Excel.
   */
  const handleSaveToSupabase = async () => {
    if (!linkedClassId) {
      setAlertMessage({ type: 'error', text: 'Chọn lớp để lưu điểm.' });
      return;
    }

    const cls = classList.find((c) => c.id === linkedClassId);
    if (!cls) return;

    // Chỉ lưu ô đã nhập điểm. Ô trống bỏ qua (không thành 0); điểm không hợp lệ thì dừng để giáo viên sửa.
    const filled = rows.filter((r) => r.studentName.trim() && r.scoreRaw.trim());
    const invalid = filled.filter((r) => parseScoreForSave(r.scoreRaw) === null);
    if (invalid.length > 0) {
      setAlertMessage({
        type: 'error',
        text: `Điểm không hợp lệ (0–10): ${invalid.slice(0, 3).map((r) => r.studentName.trim()).join(', ')}${invalid.length > 3 ? '…' : ''}`
      });
      return;
    }
    const scorePayloads = filled.map((r) => ({
      studentId: r.studentId, // UUID class_students.id
      studentName: r.studentName,
      score: parseScoreForSave(r.scoreRaw) as number
    }));

    if (scorePayloads.length === 0) {
      setAlertMessage({
        type: 'error',
        text: 'Chưa có học sinh nào có điểm số để lưu vào CSDL của lớp.'
      });
      return;
    }

    setIsSaving(true);
    try {
      const examTitle = meta.subjectName ? `Kiểm tra môn ${meta.subjectName}` : 'Kiểm tra nhanh';
      const res = await saveScoresForTeacherClass(
        linkedClassId,
        'nhap_nhanh',
        scorePayloads,
        {
          title: examTitle,
          subject: meta.subjectName || cls.subject || '',
          examType: 'regular'
        },
        user
      );

      if (res.success) {
        setHasUnsavedChanges(false);
        setAlertMessage({
          type: 'success',
          text: `Đã lưu điểm ${res.updatedCount} học sinh vào ${cls.name}.`
        });
      } else {
        setAlertMessage({
          type: 'error',
          text: res.error || 'Không lưu được điểm. Vui lòng thử lại.'
        });
      }
    } catch (err: unknown) {
      const errMessage = err instanceof Error ? err.message : 'Lỗi khi lưu điểm.';
      setAlertMessage({
        type: 'error',
        text: errMessage
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Áp dụng điểm từ Giọng nói vào bảng 2 cột
  const handleApplyVoiceScores = (
    updates: { rowId: string; scoreRaw: string }[],
    newStudents?: { studentName: string; scoreRaw: string }[]
  ) => {
    setRows((prevRows) => {
      let nextRows = [...prevRows];

      if (updates.length > 0) {
        const updateMap = new Map(updates.map((u) => [u.rowId, u.scoreRaw]));
        nextRows = nextRows.map((row) => {
          if (updateMap.has(row.id)) {
            return { ...row, scoreRaw: updateMap.get(row.id)! };
          }
          return row;
        });
      }

      if (newStudents && newStudents.length > 0) {
        const isOnlyOneEmptyRow =
          nextRows.length === 1 &&
          nextRows[0].studentName.trim() === '' &&
          nextRows[0].scoreRaw.trim() === '';

        if (isOnlyOneEmptyRow) {
          nextRows = [];
        }

        newStudents.forEach((ns, i) => {
          nextRows.push({
            id: `student-voice-${Date.now()}-${i}`,
            stt: nextRows.length + 1,
            studentName: ns.studentName,
            scoreRaw: ns.scoreRaw,
            scoreNumeric: null,
            status: 'empty',
            statusMessage: ''
          });
        });
      }

      return nextRows;
    });

    const total = updates.length + (newStudents?.length || 0);
    setAlertMessage({
      type: 'success',
      text: `Đã đưa ${total} kết quả giọng nói vào bảng.`
    });
    setHasUnsavedChanges(true);
  };

  // Áp dụng điểm từ Ảnh / OCR vào bảng 2 cột
  const handleApplyImageScores = (
    updates: { rowId: string; scoreRaw: string }[],
    newStudents?: { studentName: string; scoreRaw: string }[]
  ) => {
    setRows((prevRows) => {
      let nextRows = [...prevRows];

      if (updates.length > 0) {
        const updateMap = new Map(updates.map((u) => [u.rowId, u.scoreRaw]));
        nextRows = nextRows.map((row) => {
          if (updateMap.has(row.id)) {
            return { ...row, scoreRaw: updateMap.get(row.id)! };
          }
          return row;
        });
      }

      if (newStudents && newStudents.length > 0) {
        const isOnlyOneEmptyRow =
          nextRows.length === 1 &&
          nextRows[0].studentName.trim() === '' &&
          nextRows[0].scoreRaw.trim() === '';

        if (isOnlyOneEmptyRow) {
          nextRows = [];
        }

        newStudents.forEach((ns, i) => {
          nextRows.push({
            id: `student-ocr-${Date.now()}-${i}`,
            stt: nextRows.length + 1,
            studentName: ns.studentName,
            scoreRaw: ns.scoreRaw,
            scoreNumeric: null,
            status: 'empty',
            statusMessage: ''
          });
        });
      }

      return nextRows;
    });

    const total = updates.length + (newStudents?.length || 0);
    setAlertMessage({
      type: 'success',
      text: `Đã đưa ${total} kết quả từ ảnh vào bảng.`
    });
    setHasUnsavedChanges(true);
  };

  const studentCount = rows.filter((r) => r.studentName.trim() !== '').length;
  const scoredCount = rows.filter((r) => r.scoreRaw.trim() !== '').length;
  const canExport = studentCount > 0;

  return (
    <div className="mx-auto max-w-5xl px-3 sm:px-6 py-4 space-y-4">
      {/* 1. Header & Bộ chuyển phương thức nhập */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight">
            Nhập điểm nhanh
          </h1>
        </div>

        {/* Method selector tabs: Bàn phím | Giọng nói | Ảnh OCR */}
        <div className="inline-flex rounded-lg border border-border bg-slate-100 p-0.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMethod('manual')}
            className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition cursor-pointer ${
              method === 'manual'
                ? 'bg-white text-primary shadow-xs font-bold'
                : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            <Keyboard className="h-3.5 w-3.5 shrink-0" />
            <span>Bàn phím</span>
          </button>

          <button
            type="button"
            onClick={() => setMethod('voice')}
            className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition cursor-pointer ${
              method === 'voice'
                ? 'bg-white text-primary shadow-xs font-bold'
                : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            <Mic className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>Giọng nói</span>
          </button>

          <button
            type="button"
            onClick={() => setMethod('image')}
            className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition cursor-pointer ${
              method === 'image'
                ? 'bg-white text-primary shadow-xs font-bold'
                : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            <Camera className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>Ảnh OCR</span>
          </button>
        </div>
      </div>

      {/* Voice Recognition Panel (Chế độ giọng nói) */}
      {method === 'voice' && (
        <VoiceGradingPanel
          key={`voice-${linkedClassId}`}
          rows={rows}
          onApplyScores={handleApplyVoiceScores}
          linkedClassId={linkedClassId}
          className={meta.className}
        />
      )}

      {/* Image / OCR Panel (Chế độ quét ảnh) */}
      {method === 'image' && (
        <ImageGradingPanel
          key={`image-${linkedClassId}`}
          rows={rows}
          onApplyScores={handleApplyImageScores}
          linkedClassId={linkedClassId}
          className={meta.className}
        />
      )}

      {/* 2. Thanh cấu hình nguồn dữ liệu (Đơn giản hóa - Tùy chọn) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {/* Lớp học (Tùy chọn - Cách 1 vs Cách 2) */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
              <School className="h-3.5 w-3.5 text-primary" />
              <span>Nguồn danh sách học sinh:</span>
            </label>
            <select
              value={linkedClassId}
              onChange={(e) => handleSelectClass(e.target.value)}
              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:border-primary text-slate-800"
            >
              <option value="">Nhập trực tiếp</option>
              {classList.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} ({cls.studentCount} học sinh{cls.subject ? ` • ${cls.subject}` : ''})
                </option>
              ))}
            </select>
            {classStatus === 'loading' && (
              <p className="text-[11px] text-slate-500">Đang tải lớp...</p>
            )}
            {classStatus === 'error' && (
              <p className="flex items-center gap-2 text-[11px] text-rose-700" role="alert">
                <span>Không tải được danh sách lớp.</span>
                <button
                  type="button"
                  onClick={() => setClassReloadKey((k) => k + 1)}
                  className="font-bold underline cursor-pointer"
                >
                  Thử lại
                </button>
              </p>
            )}
            {classStatus === 'ready' && classList.length === 0 && (
              <p className="text-[11px] text-slate-500">Chưa có lớp học.</p>
            )}
          </div>

          {/* Môn học (Tùy chọn, để ghi tiêu đề file Excel) */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 block">
              Tên môn học (tùy chọn):
            </label>
            <input
              type="text"
              value={meta.subjectName}
              onChange={(e) => setMeta({ ...meta, subjectName: e.target.value })}
              placeholder="Ví dụ: Toán học, Ngữ văn..."
              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:border-primary text-slate-800"
            />
          </div>
        </div>
      </div>

      {/* Alert Banner */}
      {alertMessage && (
        <div
          className={`rounded-xl border p-2.5 sm:p-3 text-xs flex items-center justify-between gap-2 transition ${
            alertMessage.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : alertMessage.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-blue-200 bg-blue-50 text-blue-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {alertMessage.type === 'success' && <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />}
            {alertMessage.type === 'error' && <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />}
            {alertMessage.type === 'info' && <Info className="h-4 w-4 text-blue-600 shrink-0" />}
            <span>{alertMessage.text}</span>
          </div>

          <button
            type="button"
            onClick={() => setAlertMessage(null)}
            className="text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 3. BẢNG NHẬP LIỆU CHỈ ĐÚNG 2 CỘT DỮ LIỆU: HỌ VÀ TÊN & ĐIỂM (Section II) */}
      {/* Mobile Compact Student List (< 768px): Dễ chạm, bàn phím số, không bóp bảng desktop */}
      <div className="md:hidden rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        {rows.length > 5 && (
          <div className="p-2.5 border-b border-slate-100 bg-slate-50/70">
            <input
              type="search"
              value={mobileSearchQuery}
              onChange={(e) => setMobileSearchQuery(e.target.value)}
              placeholder="Tìm nhanh tên học sinh..."
              className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-primary focus:outline-none"
            />
          </div>
        )}

        <div className="divide-y divide-slate-100">
          {rows
            .map((row, index) => ({ row, index }))
            .filter(({ row }) => {
              const q = mobileSearchQuery.trim().toLowerCase();
              if (!q) return true;
              return row.studentName.toLowerCase().includes(q);
            })
            .map(({ row, index }) => (
              <div
                key={`mobile-${row.id}`}
                className="flex items-center gap-2 px-2.5 py-2 bg-white active:bg-slate-50/60"
              >
                <span className="w-6 text-center text-[11px] font-mono font-bold text-slate-400 shrink-0">
                  {row.stt || index + 1}
                </span>

                <input
                  type="text"
                  value={row.studentName}
                  onChange={(e) => handleUpdateCell(row.id, 'studentName', e.target.value)}
                  placeholder="Họ và tên học sinh..."
                  className="flex-1 min-w-0 min-h-[44px] rounded-lg border border-slate-200/80 bg-slate-50/40 px-2.5 text-sm font-medium text-slate-900 focus:border-primary focus:bg-white focus:outline-none"
                />

                <input
                  type="text"
                  inputMode="decimal"
                  value={row.scoreRaw}
                  onChange={(e) => handleUpdateCell(row.id, 'scoreRaw', e.target.value)}
                  placeholder="Điểm"
                  aria-label={`Điểm của ${row.studentName || `học sinh ${row.stt || index + 1}`}`}
                  className="w-[74px] min-h-[44px] shrink-0 text-center font-extrabold rounded-lg border border-primary/30 bg-blue-50/40 text-primary focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20 focus:outline-none"
                />

                <button
                  type="button"
                  onClick={() => handleDeleteRow(row.id)}
                  className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 active:scale-95 transition shrink-0 cursor-pointer"
                  title="Xóa dòng này"
                  aria-label={`Xóa học sinh dòng ${row.stt || index + 1}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
        </div>

        {rows.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-slate-500">Chưa có học sinh.</p>
        )}

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
          <span>Tổng số học sinh: <strong className="text-slate-800">{studentCount}</strong></span>
          <span>Đã nhập điểm: <strong className="text-primary">{scoredCount}</strong></span>
        </div>
      </div>

      {/* Desktop & Tablet Full Keyboard Table (>= 768px) */}
      <div className="hidden md:block rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 text-[11px] sm:text-xs font-bold">
                <th className="py-2 sm:py-2.5 px-1 sm:px-3 w-8 sm:w-12 text-center text-slate-500">STT</th>
                <th className="py-2 sm:py-2.5 px-2 sm:px-3">Họ và tên học sinh</th>
                <th className="py-2 sm:py-2.5 px-1 sm:px-3 w-20 sm:w-28 md:w-36 text-center">Điểm</th>
                <th className="py-2 sm:py-2.5 px-1 w-8 sm:w-10 text-center text-slate-400">Xóa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, index) => {
                const isFocusedRow = focusedRowIndex === index;
                const isFocusedScore = isFocusedRow && focusedField === 'score';

                return (
                  <tr
                    key={row.id}
                    className={`h-[40px] transition-colors ${
                      isFocusedRow ? 'bg-blue-50/50' : 'hover:bg-slate-50/60'
                    }`}
                  >
                    {/* STT */}
                    <td className="py-1 sm:py-1.5 px-1 sm:px-3 text-center text-[11px] sm:text-xs text-slate-400 font-mono font-medium">
                      {row.stt || index + 1}
                    </td>

                    {/* CỘT 1: Họ và tên học sinh */}
                    <td className="py-1 sm:py-1.5 px-2 sm:px-3">
                      <input
                        ref={(el) => {
                          nameInputRefs.current[index] = el;
                        }}
                        type="text"
                        value={row.studentName}
                        onChange={(e) => handleUpdateCell(row.id, 'studentName', e.target.value)}
                        onKeyDown={(e) => handleKeyDown(e, index, 'name')}
                        onPaste={(e) => handlePaste(e, index, 'name')}
                        onFocus={() => {
                          setFocusedRowIndex(index);
                          setFocusedField('name');
                        }}
                        placeholder="Nhập họ và tên..."
                        className="w-full h-7 rounded border border-transparent bg-transparent px-1.5 sm:px-2 text-xs sm:text-[13px] text-slate-900 hover:border-slate-300 focus:border-primary focus:bg-white focus:outline-none transition font-medium"
                      />
                    </td>

                    {/* CỘT 2: Điểm (Giữ nguyên văn chuỗi do giáo viên nhập) */}
                    <td className="py-1 sm:py-1.5 px-1 sm:px-3 text-center">
                      <input
                        ref={(el) => {
                          scoreInputRefs.current[index] = el;
                        }}
                        type="text"
                        inputMode="decimal"
                        value={row.scoreRaw}
                        onChange={(e) => handleUpdateCell(row.id, 'scoreRaw', e.target.value)}
                        onKeyDown={(e) => handleKeyDown(e, index, 'score')}
                        onPaste={(e) => handlePaste(e, index, 'score')}
                        onFocus={() => {
                          setFocusedRowIndex(index);
                          setFocusedField('score');
                        }}
                        placeholder="Điểm..."
                        className={`w-16 sm:w-24 md:w-28 h-7 text-center font-bold rounded border px-1 sm:px-2 text-xs sm:text-[13px] transition mx-auto block ${
                          isFocusedScore
                            ? 'ring-2 ring-primary border-primary bg-white text-primary shadow-xs'
                            : 'border-slate-200 bg-slate-50/60 text-slate-900 hover:border-slate-300'
                        }`}
                      />
                    </td>

                    {/* Nút xóa dòng */}
                    <td className="py-1 sm:py-1.5 px-1 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteRow(row.id)}
                        className="rounded p-1 min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer active:scale-95"
                        title="Xóa dòng này"
                        aria-label={`Xóa học sinh dòng ${row.stt || index + 1}`}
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

        {rows.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-slate-500">Chưa có học sinh.</p>
        )}

        {/* Thông tin dòng dưới chân bảng */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
          <span>Tổng số học sinh: <strong className="text-slate-800">{studentCount}</strong></span>
          <span>Đã nhập điểm: <strong className="text-primary">{scoredCount}</strong></span>
        </div>
      </div>

      {/* 4. CÁC NÚT THAO TÁC BÊN DƯỚI BẢNG (Section II) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        {/* Nhóm nút thêm học sinh & xóa */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Nút Thêm học sinh */}
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex min-h-[40px] h-9 items-center gap-1.5 rounded-lg border border-primary/40 bg-blue-50 px-3 text-xs font-bold text-primary hover:bg-blue-100 transition active:scale-95 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm học sinh</span>
          </button>

          {/* Nút +5 học sinh */}
          <button
            type="button"
            onClick={handleAddFiveRows}
            className="inline-flex min-h-[40px] h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition active:scale-95 cursor-pointer"
            title="Thêm nhanh 5 học sinh vào bảng"
          >
            <PlusCircle className="h-3.5 w-3.5 text-slate-500" />
            <span>+5 học sinh</span>
          </button>

          {/* Nút Xóa toàn bộ */}
          <button
            type="button"
            onClick={() => setIsConfirmClearOpen(true)}
            className="inline-flex min-h-[40px] h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition active:scale-95 cursor-pointer"
            title="Xóa toàn bộ dữ liệu đang nhập"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Xóa toàn bộ</span>
          </button>
        </div>

        {/* Nhóm nút Xuất Excel & Lưu Supabase */}
        <div className="flex flex-col xs:flex-row items-stretch xs:items-center gap-2">
          {/* Nút Lưu Supabase (Tùy chọn, chỉ hiển thị khi có chọn lớp) */}
          {linkedClassId && (
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSaveToSupabase}
              className="inline-flex min-h-[40px] h-9 items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-primary px-3 text-xs font-bold transition active:scale-95 cursor-pointer disabled:opacity-50"
              title="Lưu điểm vào cơ sở dữ liệu của lớp"
            >
              {isSaving ? (
                <>
                  <RotateCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Đang lưu...</span>
                </>
              ) : (
                <>
                  <Cloud className="h-3.5 w-3.5" />
                  <span>Lưu dữ liệu</span>
                </>
              )}
            </button>
          )}

          {/* NÚT XUẤT EXCEL (Section II & VI - Nút hành động chính) */}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isExporting || !canExport}
            className="inline-flex min-h-[44px] h-9 items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-5 text-xs font-bold transition shadow-sm active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-emerald-600"
            title="Xuất bảng điểm ra tệp Excel (.xlsx)"
          >
            <FileSpreadsheet className="h-4 w-4 text-white" />
            <span>{isExporting ? 'Đang xuất Excel...' : 'Xuất Excel'}</span>
          </button>
        </div>
      </div>

      {/* Modal xác nhận xóa toàn bộ */}
      {isConfirmClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 text-rose-600 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  Xác nhận làm mới bảng điểm?
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Danh sách đang nhập sẽ bị xóa. Dữ liệu đã lưu vào lớp không bị ảnh hưởng.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsConfirmClearOpen(false)}
                className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAll}
                className="inline-flex h-8 items-center justify-center rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-700 transition cursor-pointer"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
