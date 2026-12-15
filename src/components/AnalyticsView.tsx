import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  FileText,
  Trash2,
  BarChart3,
  Download,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Filter,
  Layers,
  Table,
  RefreshCw,
  Info,
  Check,
  ChevronDown,
  Building2,
  GraduationCap,
  Users,
  Sparkles,
  SlidersHorizontal,
  Settings2
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell
} from 'recharts';
import type {
  MultiExcelFileItem,
  MultiPdfFileItem,
  PdfAggregateReportItem,
  PdfReportType,
  SheetAnalysisConfig,
  ExcelRawRecord,
  AggregatedStats,
  SchoolReportScope,
  AnalysisMode,
  BenchmarkCutoffs,
  SchoolWideStats,
  ClassItem
} from '../types';
import { fetchTeacherClasses } from '../services/classStorageService';
import { useAuth } from '../context/AuthContext';
import { isGradeInEducationLevel } from '../utils/educationLevelHelper';
import {
  DEFAULT_BENCHMARK_CUTOFFS,
  detectGradeBlock,
  getBenchmarkGroupLabel,
  getBenchmarkGroupColor,
  getOfficialEvaluationLabel,
  isRemarkEvaluation,
  classifyOfficialEvaluation
} from '../utils/gradeClassifier';
import {
  computeSchoolWideStats
} from '../utils/schoolStatsCalculator';
import {
  generateRuleBasedCommentary,
  generateExternalAiCommentary
} from '../utils/aiCommentaryGenerator';
import {
  readExcelWorkbook,
  inspectWorksheetStructure,
  parseSheetRecords,
  detectDuplicates,
  computeAggregatedStats
} from '../utils/multiExcelParser';
import { exportMultiExcelReport } from '../utils/multiExcelExporter';
import {
  readPdfDocument,
  classifyPdfDocument,
  extractAggregateReportsFromPdf,
  extractGradeRecordsFromPdf,
  synthesizePdfReports,
  validateReportConsistency
} from '../utils/pdfParser';
import { exportPdfAnalyticsToExcel } from '../utils/pdfExporter';
import { getCurrentSchoolYear, getSemesterForDate } from '../utils/schoolYear';

export const AnalyticsView: React.FC = () => {
  const { user, profile } = useAuth();

  // Quản lý file Excel và PDF
  const [excelFiles, setExcelFiles] = useState<MultiExcelFileItem[]>([]);
  const [pdfFiles, setPdfFiles] = useState<MultiPdfFileItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<{ type: 'info' | 'warning' | 'error'; message: string } | null>(null);

  // Tab chuyển đổi chế độ xem dữ liệu: 'grades' (Điểm học sinh) hoặc 'pdf_reports' (Báo cáo thống kê PDF)
  const [activeAnalysisMode, setActiveAnalysisMode] = useState<'grades' | 'pdf_reports'>('grades');

  // Nguồn dữ liệu trực tiếp: Lớp học đang quản lý của giáo viên
  const [managedClasses, setManagedClasses] = useState<ClassItem[]>([]);
  const [selectedManagedClassId, setSelectedManagedClassId] = useState<string>('none');
  const [selectedManagedExamId, setSelectedManagedExamId] = useState<string>('auto');

  const [classLoadFailed, setClassLoadFailed] = useState(false);
  const [classReloadKey, setClassReloadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;
    fetchTeacherClasses(user, profile?.education_level).then(cls => {
      if (!isMounted) return;
      setManagedClasses(cls);
      setClassLoadFailed(false);
    }).catch(() => {
      if (!isMounted) return;
      // Lỗi kết nối: không chèn dữ liệu mẫu, hiển thị lỗi + Thử lại.
      setManagedClasses([]);
      setClassLoadFailed(true);
    });
    return () => { isMounted = false; };
  }, [user, profile?.education_level, classReloadKey]);

  // Tự động kiểm tra và bỏ chọn lớp nếu cấp học thay đổi khiến lớp đã chọn không còn thuộc cấp học đó
  useEffect(() => {
    if (selectedManagedClassId !== 'none' && selectedManagedClassId !== 'all') {
      const exists = managedClasses.some(c => c.id === selectedManagedClassId);
      if (!exists) {
        setSelectedManagedClassId('none');
        setSelectedManagedExamId('auto');
      }
    }
  }, [managedClasses, selectedManagedClassId]);

  // Danh sách các đầu điểm / bài kiểm tra của lớp đang chọn
  const availableExamsForClass = useMemo(() => {
    if (selectedManagedClassId === 'none' || selectedManagedClassId === 'all') return [];
    const cls = managedClasses.find(c => c.id === selectedManagedClassId);
    if (!cls) return [];
    const map = new Map<string, string>();
    (cls.linkedExams || []).forEach(e => {
      map.set(e.examId, e.title || `Bài kiểm tra (${e.examId})`);
    });
    (cls.students || []).forEach(st => {
      if (st.scores) {
        Object.keys(st.scores).forEach(k => {
          if (!map.has(k)) {
            const label = k === 'nhap_nhanh' ? 'Điểm nhập nhanh' : `Đầu điểm: ${k}`;
            map.set(k, label);
          }
        });
      }
    });
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [selectedManagedClassId, managedClasses]);

  // Workbook cache cho file Excel trong phiên
  const workbooksMapRef = useRef<Map<string, any>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Trạng thái xác nhận tổng hợp
  const [isConfirmedGrades, setIsConfirmedGrades] = useState(false);
  const [isConfirmedPdf, setIsConfirmedPdf] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // =========================================================
  // NÂNG CẤP: BỘ ĐIỀU HƯỚNG VÀ PHÂN TÍCH TOÀN TRƯỜNG / KHỐI / LỚP
  // =========================================================
  // Phạm vi báo cáo: 'school' (Toàn trường), 'grade' (Theo khối), 'class' (Theo lớp)
  const [reportScope, setReportScope] = useState<SchoolReportScope>('school');
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [selectedClass, setSelectedClass] = useState<string>('all');

  // Chế độ đánh giá: 'score_benchmark' (Phân nhóm điểm tham khảo) vs 'official_evaluation' (Đánh giá học tập chính thức)
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('score_benchmark');

  // Cấu hình ngưỡng phân nhóm điểm tham khảo (Chế độ A)
  const [benchmarkCutoffs, setBenchmarkCutoffs] = useState<BenchmarkCutoffs>(DEFAULT_BENCHMARK_CUTOFFS);
  const [showCutoffsModal, setShowCutoffsModal] = useState(false);
  const [tempCutoffs, setTempCutoffs] = useState<BenchmarkCutoffs>(DEFAULT_BENCHMARK_CUTOFFS);

  // Bộ lọc bảng xem trước điểm học sinh
  const [previewFilter, setPreviewFilter] = useState<'all' | 'valid' | 'errors' | 'duplicates'>('all');

  // Bộ lọc kết quả tổng hợp điểm học sinh
  const [filterClass, setFilterClass] = useState<string>('all');
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [filterScoreType, setFilterScoreType] = useState<string>('all');
  const [filterFile, setFilterFile] = useState<string>('all');
  const [filterSchoolYear, setFilterSchoolYear] = useState<string>('all');
  const [filterSemester, setFilterSemester] = useState<string>('all');

  // Click-to-filter theo nhóm kết quả (ví dụ khi nhấn "Yếu" trong Class view để xem danh sách HS)
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string | null>(null);

  // AI Hỗ trợ phân tích & nhận xét
  const [aiCommentary, setAiCommentary] = useState<string>('');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiApiKey, setAiApiKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('eduflow_ai_api_key') || '';
    } catch {
      return '';
    }
  });
  const [showApiKeyInput, setShowApiKeyInput] = useState(false);
  const [aiProviderNote, setAiProviderNote] = useState<string>('Phân tích Quy tắc Chuyên môn EduFlow (Quy tắc thống kê chuẩn)');

  // File đang mở rộng cấu hình chi tiết ở Khu vực 2
  const [expandedFileId, setExpandedFileId] = useState<string | null>(null);

  // Dữ liệu báo cáo thống kê PDF có thể chỉnh sửa thủ công
  const [customPdfReports, setCustomPdfReports] = useState<PdfAggregateReportItem[]>([]);

  // Cảnh báo người dùng trước khi đóng/tải lại trang nếu có dữ liệu tài liệu chưa xuất
  useEffect(() => {
    const hasFiles = excelFiles.length > 0 || pdfFiles.length > 0;
    if (!hasFiles) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [excelFiles.length, pdfFiles.length]);

  // 1. Xử lý tải và đọc đồng thời nhiều file Excel & PDF
  const handleProcessFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setIsLoadingFiles(true);
    setStatusNotice(null);

    const warnings: string[] = [];
    const newExcelItems: MultiExcelFileItem[] = [];
    const newPdfItems: MultiPdfFileItem[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const ext = file.name.split('.').pop()?.toLowerCase();

      // Kiểm tra file .xls cũ
      if (ext === 'xls') {
        warnings.push(`File "${file.name}": Định dạng .xls đời cũ chưa được hỗ trợ. Vui lòng mở bằng Excel và lưu lại dưới định dạng .xlsx.`);
        continue;
      }

      // Xử lý FILE PDF
      if (ext === 'pdf') {
        setLoadingMessage(`Đang đọc file PDF: ${file.name}...`);
        try {
          const pdfData = await readPdfDocument(file, (_progress, msg) => {
            setLoadingMessage(`${file.name}: ${msg}`);
          });

          const detectedType = classifyPdfDocument(pdfData.pages);
          const pdfId = `pdf-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

          let extractedAgg: PdfAggregateReportItem[] = [];
          let extractedGrades: ExcelRawRecord[] = [];

          if (detectedType === 'aggregate_report') {
            extractedAgg = extractAggregateReportsFromPdf(pdfData.pages, { id: pdfId, name: file.name });
          } else if (detectedType === 'grade_sheet') {
            extractedGrades = extractGradeRecordsFromPdf(pdfData.pages, { id: pdfId, name: file.name });
          }

          newPdfItems.push({
            id: pdfId,
            file,
            name: file.name,
            size: file.size,
            pageCount: pdfData.pageCount,
            reportType: detectedType,
            userSelectedType: detectedType,
            pages: pdfData.pages,
            isScanned: pdfData.isScanned,
            needsOcr: pdfData.isScanned,
            status: 'parsed',
            extractedAggregateReports: extractedAgg,
            extractedGradeRecords: extractedGrades
          });
        } catch (err: any) {
          warnings.push(`Lỗi đọc file PDF "${file.name}": ${err.message || 'Không thể mở PDF'}`);
        }
        continue;
      }

      // Xử lý FILE EXCEL (.xlsx)
      if (ext === 'xlsx') {
        // Kiểm tra file đã có trong danh sách chưa (tránh nạp trùng)
        const isAlreadyAdded =
          excelFiles.some((f) => f.name === file.name && f.size === file.size) ||
          newExcelItems.some((f) => f.name === file.name && f.size === file.size);
        if (isAlreadyAdded) {
          warnings.push(`File "${file.name}" đã có trong danh sách (bỏ qua để tránh dữ liệu trùng).`);
          continue;
        }

        setLoadingMessage(`Đang đọc file Excel: ${file.name}...`);
        const fileId = `excel-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
        try {
          const wb = await readExcelWorkbook(file);
          workbooksMapRef.current.set(fileId, wb);

          const sheetNames = wb.worksheets.map((w) => w.name);
          if (sheetNames.length === 0) {
            warnings.push(`File Excel "${file.name}" không chứa trang tính (sheet) hợp lệ.`);
            continue;
          }

          const initialSheet = sheetNames[0];
          const initialWs = wb.getWorksheet(initialSheet);
          if (!initialWs) {
            warnings.push(`Không thể truy cập trang tính "${initialSheet}" trong file "${file.name}".`);
            continue;
          }

          const inspection = inspectWorksheetStructure(initialWs, file.name);

          const initialConfig: SheetAnalysisConfig = {
            sheetName: initialSheet,
            headerRowIndex: inspection.headerRowIndex,
            availableColumns: inspection.availableColumns,
            nameColumnIndex: inspection.suggestedNameCol,
            scoreColumnIndex: inspection.suggestedScoreCol,
            studentIdColumnIndex: inspection.suggestedStudentIdCol,
            classColumnIndex: inspection.suggestedClassCol,
            evaluationColumnIndex: inspection.suggestedEvaluationCol,
            className: inspection.className || '',
            gradeBlock: inspection.gradeBlock || '',
            subjectName: inspection.subjectName || '',
            scoreType: inspection.scoreType || '',
            schoolYear: inspection.schoolYear || getCurrentSchoolYear(),
            semester: inspection.semester || 'Học kỳ II',
            isAnalyzed: true
          };

          newExcelItems.push({
            id: fileId,
            file,
            name: file.name,
            size: file.size,
            sheetNames,
            selectedSheet: initialSheet,
            sheetConfigs: { [initialSheet]: initialConfig },
            status: 'ready',
            isLikelyAggregateReport: inspection.isLikelyAggregateReport
          });
        } catch (err: any) {
          console.error(`[EduFlow] Lỗi khi đọc file Excel "${file.name}":`, err);
          warnings.push(`Không thể đọc file "${file.name}": ${err.message || 'Lỗi định dạng file.'}`);
        }
        continue;
      }

      warnings.push(`File "${file.name}": Định dạng không được hỗ trợ (chỉ nhận .xlsx và .pdf).`);
    }

    if (warnings.length > 0) {
      setStatusNotice({
        type: 'warning',
        message: warnings.join(' | ')
      });
    }

    if (newExcelItems.length > 0) {
      setExcelFiles((prev) => [...prev, ...newExcelItems]);
      setIsConfirmedGrades(false);
    }

    if (newPdfItems.length > 0) {
      setPdfFiles((prev) => {
        const updated = [...prev, ...newPdfItems];
        // Tự động chuyển tab sang báo cáo nếu có file PDF báo cáo thống kê
        const hasAgg = updated.some((p) => p.userSelectedType === 'aggregate_report');
        if (hasAgg && newExcelItems.length === 0) {
          setActiveAnalysisMode('pdf_reports');
        }
        return updated;
      });

      // Cập nhật danh sách báo cáo PDF có thể sửa
      const allAggs: PdfAggregateReportItem[] = [];
      newPdfItems.forEach((p) => allAggs.push(...p.extractedAggregateReports));
      setCustomPdfReports((prev) => [...prev, ...allAggs]);
      setIsConfirmedPdf(false);
    }

    setIsLoadingFiles(false);
    setLoadingMessage('');
  };

  // Thay đổi loại tài liệu PDF (Người dùng có thể chọn lại Loại 1 / Loại 2 / Chưa xác định)
  const handleChangePdfType = (pdfId: string, newType: PdfReportType) => {
    setPdfFiles((prev) =>
      prev.map((pdf) => {
        if (pdf.id !== pdfId) return pdf;

        let extractedAgg: PdfAggregateReportItem[] = [];
        let extractedGrades: ExcelRawRecord[] = [];

        if (newType === 'aggregate_report') {
          extractedAgg = extractAggregateReportsFromPdf(pdf.pages, { id: pdf.id, name: pdf.name });
        } else if (newType === 'grade_sheet') {
          extractedGrades = extractGradeRecordsFromPdf(pdf.pages, { id: pdf.id, name: pdf.name });
        }

        return {
          ...pdf,
          userSelectedType: newType,
          extractedAggregateReports: extractedAgg,
          extractedGradeRecords: extractedGrades
        };
      })
    );

    // Cập nhật lại customPdfReports
    setTimeout(() => {
      setCustomPdfReports((prev) => {
        const remaining = prev.filter((r) => r.fileId !== pdfId);
        const targetPdf = pdfFiles.find((p) => p.id === pdfId);
        if (targetPdf && newType === 'aggregate_report') {
          const fresh = extractAggregateReportsFromPdf(targetPdf.pages, { id: targetPdf.id, name: targetPdf.name });
          return [...remaining, ...fresh];
        }
        return remaining;
      });
    }, 50);

    setIsConfirmedGrades(false);
    setIsConfirmedPdf(false);
  };

  // Cập nhật giá trị trường dữ liệu trong báo cáo thống kê PDF
  const handleUpdatePdfReportField = (reportId: string, field: keyof PdfAggregateReportItem, value: any) => {
    setCustomPdfReports((prev) =>
      prev.map((rep) => {
        if (rep.id !== reportId) return rep;
        const updated = { ...rep, [field]: value };

        // Tự động kiểm tra lại tính nhất quán khi sửa số liệu
        const consistency = validateReportConsistency(
          updated.totalStudents,
          updated.participatingStudents,
          updated.passedStudents,
          updated.notPassedStudents,
          updated.passRate
        );
        updated.isConsistent = consistency.isConsistent;
        updated.consistencyMessage = consistency.message;
        updated.status = consistency.status;
        updated.statusMessage = consistency.statusMessage;

        return updated;
      })
    );
    setIsConfirmedPdf(false);
  };

  // Xóa một báo cáo thống kê PDF
  const handleRemovePdfReport = (reportId: string) => {
    setCustomPdfReports((prev) => prev.filter((r) => r.id !== reportId));
    setIsConfirmedPdf(false);
  };

  // Xóa từng file Excel hoặc PDF
  const handleRemoveExcelFile = (id: string) => {
    workbooksMapRef.current.delete(id);
    setExcelFiles((prev) => prev.filter((f) => f.id !== id));
    setIsConfirmedGrades(false);
  };

  const handleRemovePdfFile = (id: string) => {
    setPdfFiles((prev) => prev.filter((f) => f.id !== id));
    setCustomPdfReports((prev) => prev.filter((r) => r.fileId !== id));
    setIsConfirmedPdf(false);
  };

  // Xóa tất cả file
  const handleClearAll = () => {
    workbooksMapRef.current.clear();
    setExcelFiles([]);
    setPdfFiles([]);
    setCustomPdfReports([]);
    setExpandedFileId(null);
    setIsConfirmedGrades(false);
    setIsConfirmedPdf(false);
    setStatusNotice(null);
  };

  // Cập nhật cấu hình Sheet Excel
  const handleUpdateExcelSheetConfig = (fileId: string, updates: Partial<SheetAnalysisConfig>) => {
    setExcelFiles((prev) =>
      prev.map((f) => {
        if (f.id !== fileId) return f;
        const currentSheet = f.selectedSheet;
        const currentConfig = f.sheetConfigs[currentSheet];
        if (!currentConfig) return f;

        let newAvailableCols = currentConfig.availableColumns;
        if (updates.headerRowIndex !== undefined && updates.headerRowIndex !== currentConfig.headerRowIndex) {
          const wb = workbooksMapRef.current.get(fileId);
          if (wb) {
            const ws = wb.getWorksheet(currentSheet);
            if (ws) {
              const row = ws.getRow(updates.headerRowIndex);
              newAvailableCols = [];
              row.eachCell({ includeEmpty: false }, (cell: any, colNumber: number) => {
                const text = String(cell.text || cell.value || '').trim();
                if (text) newAvailableCols.push({ index: colNumber, name: text });
              });
            }
          }
        }

        const updatedConfig: SheetAnalysisConfig = {
          ...currentConfig,
          ...updates,
          availableColumns: newAvailableCols
        };

        return {
          ...f,
          sheetConfigs: {
            ...f.sheetConfigs,
            [currentSheet]: updatedConfig
          }
        };
      })
    );
    setIsConfirmedGrades(false);
  };

  // Chuyển đổi Sheet đang chọn cho file Excel (hỗ trợ chọn sheet khác nhau cho từng file)
  const handleSelectExcelSheet = (fileId: string, newSheetName: string) => {
    setExcelFiles((prev) =>
      prev.map((f) => {
        if (f.id !== fileId) return f;
        if (f.selectedSheet === newSheetName && f.sheetConfigs[newSheetName]) return f;

        let nextConfig = f.sheetConfigs[newSheetName];
        if (!nextConfig) {
          const wb = workbooksMapRef.current.get(fileId);
          if (wb) {
            const ws = wb.getWorksheet(newSheetName);
            if (ws) {
              const inspection = inspectWorksheetStructure(ws, f.name);
              nextConfig = {
                sheetName: newSheetName,
                headerRowIndex: inspection.headerRowIndex,
                availableColumns: inspection.availableColumns,
                nameColumnIndex: inspection.suggestedNameCol,
                scoreColumnIndex: inspection.suggestedScoreCol,
                studentIdColumnIndex: inspection.suggestedStudentIdCol,
                classColumnIndex: inspection.suggestedClassCol,
                evaluationColumnIndex: inspection.suggestedEvaluationCol,
                className: inspection.className || '',
                gradeBlock: inspection.gradeBlock || '',
                subjectName: inspection.subjectName || '',
                scoreType: inspection.scoreType || '',
                schoolYear: inspection.schoolYear || getCurrentSchoolYear(),
                semester: inspection.semester || 'Học kỳ II',
                isAnalyzed: true
              };
            }
          }
        }

        if (!nextConfig) {
          nextConfig = {
            sheetName: newSheetName,
            headerRowIndex: 1,
            availableColumns: [],
            nameColumnIndex: null,
            scoreColumnIndex: null,
            className: '',
            subjectName: '',
            scoreType: '',
            isAnalyzed: true
          };
        }

        return {
          ...f,
          selectedSheet: newSheetName,
          sheetConfigs: {
            ...f.sheetConfigs,
            [newSheetName]: nextConfig
          }
        };
      })
    );
    setIsConfirmedGrades(false);
  };

  // 2. Trích xuất tất cả các bản ghi điểm học sinh (từ Excel VÀ từ PDF bảng điểm)
  const { allGradeRecords, identicalFiles } = useMemo(() => {
    const rawList: ExcelRawRecord[] = [];

    // Bản ghi từ file Excel
    excelFiles.forEach((fileItem) => {
      const wb = workbooksMapRef.current.get(fileItem.id);
      if (!wb) return;
      const currentConfig = fileItem.sheetConfigs[fileItem.selectedSheet];
      if (!currentConfig) return;
      const ws = wb.getWorksheet(fileItem.selectedSheet);
      if (!ws) return;
      const parsed = parseSheetRecords(ws, currentConfig, { id: fileItem.id, name: fileItem.name });
      rawList.push(...parsed);
    });

    // Bản ghi từ file PDF loại 1 (Bảng điểm)
    pdfFiles.forEach((pdf) => {
      if (pdf.userSelectedType === 'grade_sheet' && pdf.extractedGradeRecords.length > 0) {
        rawList.push(...pdf.extractedGradeRecords);
      }
    });

    // Bản ghi trực tiếp từ Lớp học của tôi (không cần upload file)
    if (selectedManagedClassId !== 'none') {
      const targetClasses = selectedManagedClassId === 'all'
        ? managedClasses
        : managedClasses.filter((c) => c.id === selectedManagedClassId);

      targetClasses.forEach((cls) => {
        // Xác định examId đang xem: nếu chọn auto hoặc không chọn, lấy exam đầu tiên có dữ liệu
        let activeExamId = selectedManagedExamId !== 'auto' ? selectedManagedExamId : '';
        if (!activeExamId) {
          if (cls.linkedExams && cls.linkedExams.length > 0) {
            activeExamId = cls.linkedExams[0].examId;
          } else {
            for (const st of cls.students) {
              if (st.scores && Object.keys(st.scores).length > 0) {
                activeExamId = Object.keys(st.scores)[0];
                break;
              }
            }
          }
        }
        const activeExam = cls.linkedExams?.find(e => e.examId === activeExamId);
        // Học kỳ suy ra từ ngày bài kiểm tra (nếu có), không viết cứng.
        const examDate = activeExam?.date ? new Date(activeExam.date) : null;
        const semester = getSemesterForDate(examDate && !isNaN(examDate.getTime()) ? examDate : new Date());
        const activeExamTitle = activeExam?.title ||
          (activeExamId === 'nhap_nhanh' ? 'Điểm nhập nhanh' : (activeExamId || 'Điểm đánh giá'));

        cls.students.forEach((student, idx) => {
          const rawVal = (activeExamId && student.scores) ? (student.scores[activeExamId] as any) : undefined;

          let scoreRaw = '';
          let scoreNumeric: number | null = null;
          let status: 'valid' | 'missing_score' | 'invalid_score' = 'missing_score';
          let statusMessage = 'Chưa có điểm';
          let officialEvaluation: 'tot' | 'kha' | 'dat' | 'chua_dat' | undefined = undefined;

          if (rawVal === 0 || rawVal === '0') {
            // Điểm 0 là điểm số hợp lệ, tuyệt đối không được coi là điểm trống
            scoreRaw = '0';
            scoreNumeric = 0;
            status = 'valid';
            statusMessage = 'Hợp lệ';
          } else if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '') {
            const strVal = String(rawVal).trim();
            if (isRemarkEvaluation(strVal)) {
              // Nhận xét Đạt / Chưa đạt / v.v. - giữ nguyên dạng chuỗi, không ép thành điểm số
              scoreRaw = strVal;
              scoreNumeric = null;
              const evalLevel = classifyOfficialEvaluation(strVal);
              if (evalLevel !== 'chua_du_du_lieu') {
                officialEvaluation = evalLevel;
              }
              status = 'valid';
              statusMessage = `Nhận xét: ${strVal}`;
            } else {
              const normalized = strVal.replace(',', '.');
              const parsedNum = Number(normalized);
              if (!isNaN(parsedNum) && parsedNum >= 0 && parsedNum <= 10) {
                scoreRaw = strVal;
                scoreNumeric = parsedNum;
                status = 'valid';
                statusMessage = 'Hợp lệ';
              } else {
                scoreRaw = strVal;
                scoreNumeric = null;
                status = 'invalid_score';
                statusMessage = 'Điểm không hợp lệ';
              }
            }
          } else {
            // Điểm trống: giữ nguyên rỗng, không biến thành điểm 0
            scoreRaw = '';
            scoreNumeric = null;
            status = 'missing_score';
            statusMessage = 'Chưa có điểm';
          }

          rawList.push({
            id: `class-${cls.id}-${student.id}`,
            fileId: `class-${cls.id}`,
            fileName: `[Lớp học] ${cls.name}`,
            sheetName: cls.subject,
            excelRowIndex: idx + 1,
            studentId: student.id,
            studentName: student.name,
            scoreRaw,
            scoreNumeric,
            scoreColumnName: activeExamTitle,
            className: cls.name,
            subjectName: cls.subject,
            gradeBlock: cls.grade,
            scoreType: activeExamTitle,
            schoolYear: cls.schoolYear,
            semester,
            status,
            statusMessage,
            officialEvaluation
          });
        });
      });
    }

    const gradePdfFiles = pdfFiles.filter((p) => p.userSelectedType === 'grade_sheet');
    const duplicateRes = detectDuplicates(rawList, [...excelFiles, ...gradePdfFiles]);
    const filteredRecords = profile?.education_level 
      ? duplicateRes.processedRecords.filter(r => {
          const gb = r.gradeBlock || detectGradeBlock(r.className);
          return gb ? isGradeInEducationLevel(gb, profile.education_level) : true;
        })
      : duplicateRes.processedRecords;

    return {
      allGradeRecords: filteredRecords,
      identicalFiles: duplicateRes.identicalFiles
    };
  }, [excelFiles, pdfFiles, selectedManagedClassId, selectedManagedExamId, managedClasses, profile?.education_level]);

  // Thống kê sơ bộ điểm học sinh
  const gradePreCheck = useMemo(() => {
    const total = allGradeRecords.length;
    const withScore = allGradeRecords.filter((r) => r.scoreRaw !== '' && r.scoreRaw !== undefined && r.scoreRaw !== null && r.status !== 'missing_score').length;
    const withoutScore = allGradeRecords.filter((r) => !r.scoreRaw || r.scoreRaw === '' || r.status === 'missing_score').length;
    const valid = allGradeRecords.filter((r) => r.status === 'valid').length;
    const errors = allGradeRecords.filter((r) => r.status === 'invalid_score').length;
    const duplicates = allGradeRecords.filter((r) => r.isDuplicateWarning).length;
    const numericCount = allGradeRecords.filter((r) => r.scoreNumeric !== null).length;
    const remarkCount = allGradeRecords.filter((r) => r.scoreNumeric === null && r.scoreRaw && isRemarkEvaluation(r.scoreRaw)).length;
    return { total, withScore, withoutScore, valid, errors, duplicates, numericCount, remarkCount };
  }, [allGradeRecords]);

  // Lọc hiển thị bản ghi điểm học sinh
  const filteredPreviewGradeRecords = useMemo(() => {
    if (previewFilter === 'valid') return allGradeRecords.filter((r) => r.status === 'valid');
    if (previewFilter === 'errors') return allGradeRecords.filter((r) => r.status !== 'valid');
    if (previewFilter === 'duplicates') return allGradeRecords.filter((r) => r.isDuplicateWarning);
    return allGradeRecords;
  }, [allGradeRecords, previewFilter]);

  // Tùy chọn lọc điểm học sinh (mở rộng theo Khối, Năm học, Học kỳ)
  const filterOptions = useMemo(() => {
    const classes = new Set<string>();
    const gradeBlocks = new Set<string>();
    const subjects = new Set<string>();
    const scoreTypes = new Set<string>();
    const fileNames = new Set<string>();
    const schoolYears = new Set<string>();
    const semesters = new Set<string>();

    allGradeRecords.forEach((r) => {
      if (r.className) classes.add(r.className);
      const gb = r.gradeBlock || detectGradeBlock(r.className);
      if (gb) gradeBlocks.add(gb);
      if (r.subjectName) subjects.add(r.subjectName);
      if (r.scoreType) scoreTypes.add(r.scoreType);
      if (r.fileName) fileNames.add(r.fileName);
      if (r.schoolYear) schoolYears.add(r.schoolYear);
      if (r.semester) semesters.add(r.semester);
    });

    const sortedGradeBlocks = Array.from(gradeBlocks).sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ''), 10) || 99;
      const numB = parseInt(b.replace(/\D/g, ''), 10) || 99;
      return numA - numB;
    });

    return {
      classes: Array.from(classes).sort(),
      gradeBlocks: sortedGradeBlocks,
      subjects: Array.from(subjects).sort(),
      scoreTypes: Array.from(scoreTypes).sort(),
      fileNames: Array.from(fileNames).sort(),
      schoolYears: Array.from(schoolYears).sort(),
      semesters: Array.from(semesters).sort()
    };
  }, [allGradeRecords]);

  // THỐNG KÊ TOÀN TRƯỜNG / THEO KHỐI / THEO LỚP (BẬC NÂNG CẤP BGH)
  const schoolWideStats: SchoolWideStats | null = useMemo(() => {
    if (!isConfirmedGrades || allGradeRecords.length === 0) return null;

    const scopeRecords = allGradeRecords.filter((rec) => {
      // 1. Lọc theo phạm vi khối
      if (reportScope === 'grade' && selectedGrade !== 'all') {
        const gb = rec.gradeBlock || detectGradeBlock(rec.className);
        if (gb.toLowerCase() !== selectedGrade.toLowerCase()) return false;
      }
      // 2. Lọc theo phạm vi lớp
      if (reportScope === 'class' && selectedClass !== 'all') {
        if (rec.className.toLowerCase() !== selectedClass.toLowerCase()) return false;
      }
      // 3. Các bộ lọc độc lập
      if (filterClass !== 'all' && rec.className !== filterClass) return false;
      if (filterSubject !== 'all' && rec.subjectName !== filterSubject) return false;
      if (filterScoreType !== 'all' && rec.scoreType !== filterScoreType) return false;
      if (filterFile !== 'all' && rec.fileName !== filterFile) return false;
      if (filterSchoolYear !== 'all' && rec.schoolYear !== filterSchoolYear) return false;
      if (filterSemester !== 'all' && rec.semester !== filterSemester) return false;

      return true;
    });

    const activeSchoolYear = filterSchoolYear !== 'all' ? filterSchoolYear : (scopeRecords[0]?.schoolYear || getCurrentSchoolYear());
    const activeSemester = filterSemester !== 'all' ? filterSemester : (scopeRecords[0]?.semester || 'Cả năm');
    const activeSubject = filterSubject !== 'all' ? filterSubject : 'Tất cả môn';

    return computeSchoolWideStats(scopeRecords, {
      scope: reportScope,
      analysisMode,
      schoolYear: activeSchoolYear,
      semester: activeSemester,
      subject: activeSubject,
      cutoffs: benchmarkCutoffs
    });
  }, [
    allGradeRecords,
    isConfirmedGrades,
    reportScope,
    selectedGrade,
    selectedClass,
    filterClass,
    filterSubject,
    filterScoreType,
    filterFile,
    filterSchoolYear,
    filterSemester,
    analysisMode,
    benchmarkCutoffs
  ]);

  // Dữ liệu điểm học sinh sau khi xác nhận và lọc (dùng cho bảng chi tiết và xuất Excel)
  const filteredFinalGradeRecords = useMemo(() => {
    if (!isConfirmedGrades) return [];
    return allGradeRecords.filter((rec) => {
      if (reportScope === 'grade' && selectedGrade !== 'all') {
        const gb = rec.gradeBlock || detectGradeBlock(rec.className);
        if (gb.toLowerCase() !== selectedGrade.toLowerCase()) return false;
      }
      if (reportScope === 'class' && selectedClass !== 'all') {
        if (rec.className.toLowerCase() !== selectedClass.toLowerCase()) return false;
      }
      if (filterClass !== 'all' && rec.className !== filterClass) return false;
      if (filterSubject !== 'all' && rec.subjectName !== filterSubject) return false;
      if (filterScoreType !== 'all' && rec.scoreType !== filterScoreType) return false;
      if (filterFile !== 'all' && rec.fileName !== filterFile) return false;
      if (filterSchoolYear !== 'all' && rec.schoolYear !== filterSchoolYear) return false;
      if (filterSemester !== 'all' && rec.semester !== filterSemester) return false;

      // Click-to-filter theo nhóm kết quả trong Class view
      if (selectedGroupFilter) {
        if (analysisMode === 'score_benchmark') {
          if (rec.benchmarkGroup !== selectedGroupFilter) return false;
        } else {
          if (rec.officialEvaluation !== selectedGroupFilter) return false;
        }
      }

      return true;
    });
  }, [
    allGradeRecords,
    isConfirmedGrades,
    reportScope,
    selectedGrade,
    selectedClass,
    filterClass,
    filterSubject,
    filterScoreType,
    filterFile,
    filterSchoolYear,
    filterSemester,
    selectedGroupFilter,
    analysisMode
  ]);

  // Thống kê điểm học sinh theo chuẩn trọng số (Backward compatibility)
  const aggregatedGradeStats: AggregatedStats | null = useMemo(() => {
    if (!isConfirmedGrades || filteredFinalGradeRecords.length === 0) return null;
    const totalSources = excelFiles.length + pdfFiles.filter((p) => p.userSelectedType === 'grade_sheet').length;
    return computeAggregatedStats(filteredFinalGradeRecords, totalSources);
  }, [filteredFinalGradeRecords, isConfirmedGrades, excelFiles.length, pdfFiles]);

  // Tự động cập nhật nhận xét phân tích khi số liệu thay đổi
  useEffect(() => {
    if (schoolWideStats && isConfirmedGrades) {
      const targetName = reportScope === 'grade' ? selectedGrade : reportScope === 'class' ? selectedClass : undefined;
      const res = generateRuleBasedCommentary(schoolWideStats, reportScope, targetName);
      setAiCommentary(res.fullMarkdown);
      setAiProviderNote(res.providerNote);
    }
  }, [schoolWideStats, isConfirmedGrades, reportScope, selectedGrade, selectedClass, analysisMode]);

  // Tạo / Làm mới nhận xét với AI (hoặc quy tắc thông minh)
  const handleGenerateAiCommentary = async () => {
    if (!schoolWideStats) return;
    setIsAiLoading(true);
    try {
      const targetName = reportScope === 'grade' ? selectedGrade : reportScope === 'class' ? selectedClass : undefined;
      if (aiApiKey.trim()) {
        const res = await generateExternalAiCommentary(schoolWideStats, aiApiKey, reportScope, targetName);
        setAiCommentary(res.fullMarkdown);
        setAiProviderNote(res.providerNote);
        setStatusNotice({ type: 'info', message: 'Đã tạo nhận xét với AI Google Gemini thành công (bảo mật: chỉ gửi số liệu tổng hợp).' });
      } else {
        const res = generateRuleBasedCommentary(schoolWideStats, reportScope, targetName);
        setAiCommentary(res.fullMarkdown);
        setAiProviderNote(res.providerNote);
        setStatusNotice({ type: 'info', message: 'Đã cập nhật nhận xét phân tích chuyên môn chuẩn xác theo số liệu.' });
      }
    } catch (err: any) {
      setStatusNotice({ type: 'error', message: `Lỗi tạo nhận xét: ${err.message}` });
    } finally {
      setIsAiLoading(false);
    }
  };

  // Lưu API Key vào sessionStorage
  const handleSaveApiKey = (key: string) => {
    setAiApiKey(key);
    try {
      sessionStorage.setItem('eduflow_ai_api_key', key);
    } catch {
      // Bỏ qua lỗi lưu sessionStorage nếu private mode
    }
  };

  // Cấu hình ngưỡng phân nhóm điểm tham khảo
  const handleSaveCutoffs = () => {
    if (tempCutoffs.xuatSacMin <= tempCutoffs.gioiMin ||
        tempCutoffs.gioiMin <= tempCutoffs.khaMin ||
        tempCutoffs.khaMin <= tempCutoffs.trungBinhMin ||
        tempCutoffs.trungBinhMin < 0) {
      alert('Ngưỡng điểm không hợp lệ! Yêu cầu: Xuất sắc > Giỏi > Khá > Trung bình >= 0.');
      return;
    }
    setBenchmarkCutoffs(tempCutoffs);
    setShowCutoffsModal(false);
    setStatusNotice({ type: 'info', message: 'Đã cập nhật ngưỡng điểm phân nhóm tham khảo.' });
  };

  const handleResetCutoffs = () => {
    setTempCutoffs(DEFAULT_BENCHMARK_CUTOFFS);
    setBenchmarkCutoffs(DEFAULT_BENCHMARK_CUTOFFS);
    setShowCutoffsModal(false);
    setStatusNotice({ type: 'info', message: 'Đã khôi phục ngưỡng điểm mặc định (9.0 / 8.0 / 6.5 / 5.0).' });
  };

  // 3. Tổng hợp số liệu Báo cáo Thống kê PDF (Chuẩn trọng số cốt lõi)
  const pdfSynthesizedStats = useMemo(() => {
    if (!isConfirmedPdf || customPdfReports.length === 0) return null;
    return synthesizePdfReports(customPdfReports);
  }, [isConfirmedPdf, customPdfReports]);

  // Biểu đồ so sánh tỷ lệ đạt giữa các lớp từ báo cáo PDF
  const pdfClassComparisonData = useMemo(() => {
    return customPdfReports
      .filter((r) => r.className && r.passRate !== null)
      .map((r) => ({
        name: `Lớp ${r.className}`,
        passRate: r.passRate,
        passed: r.passedStudents || 0,
        notPassed: r.notPassedStudents || 0,
        part: r.participatingStudents || 0
      }));
  }, [customPdfReports]);

  // Dữ liệu biểu đồ phân bố nhóm kết quả (Mode A & Mode B)
  const groupDistributionChartData = useMemo(() => {
    if (!schoolWideStats || schoolWideStats.validStudents === 0) return [];
    if (analysisMode === 'score_benchmark') {
      const b = schoolWideStats.benchmarkDistribution;
      return [
        { name: 'Xuất sắc', count: b.xuatSac.count, percentage: b.xuatSac.percentage, fill: '#059669' },
        { name: 'Giỏi', count: b.gioi.count, percentage: b.gioi.percentage, fill: '#245BFF' },
        { name: 'Khá', count: b.kha.count, percentage: b.kha.percentage, fill: '#0284C7' },
        { name: 'Trung bình', count: b.trungBinh.count, percentage: b.trungBinh.percentage, fill: '#D97706' },
        { name: 'Yếu', count: b.yeu.count, percentage: b.yeu.percentage, fill: '#E11D48' }
      ];
    } else {
      const o = schoolWideStats.officialDistribution;
      return [
        { name: 'Tốt', count: o.tot.count, percentage: o.tot.percentage, fill: '#059669' },
        { name: 'Khá', count: o.kha.count, percentage: o.kha.percentage, fill: '#245BFF' },
        { name: 'Đạt', count: o.dat.count, percentage: o.dat.percentage, fill: '#0284C7' },
        { name: 'Chưa đạt', count: o.chuaDat.count, percentage: o.chuaDat.percentage, fill: '#E11D48' }
      ];
    }
  }, [schoolWideStats, analysisMode]);

  // Dữ liệu biểu đồ so sánh Điểm TB theo Khối lớp (Scope: Toàn trường)
  const gradeComparisonChartData = useMemo(() => {
    if (!schoolWideStats) return [];
    return schoolWideStats.gradeBlocks
      .filter((g) => g.averageScore !== null)
      .map((g) => ({
        name: g.gradeBlock,
        avgScore: g.averageScore,
        count: g.totalUniqueStudents
      }));
  }, [schoolWideStats]);

  // Dữ liệu biểu đồ so sánh Điểm TB theo Lớp
  const classComparisonChartData = useMemo(() => {
    if (!schoolWideStats) return [];
    return schoolWideStats.classes
      .filter((c) => c.validCount > 0)
      .map((c) => ({
        name: c.className || 'Chung',
        avgScore: c.averageScore,
        count: c.validCount,
        lowScoreRate: c.lowScoreRate
      }));
  }, [schoolWideStats]);

  // Dữ liệu biểu đồ phân bố điểm theo khoảng cổ điển
  const distributionChartData = useMemo(() => {
    if (!aggregatedGradeStats) return [];
    return [
      { name: 'Dưới 5', count: aggregatedGradeStats.distribution.under5, fill: '#EF4444' },
      { name: '5 đến <7', count: aggregatedGradeStats.distribution.from5To7, fill: '#F59E0B' },
      { name: '7 đến <9', count: aggregatedGradeStats.distribution.from7To9, fill: '#3B82F6' },
      { name: '9 đến 10', count: aggregatedGradeStats.distribution.from9To10, fill: '#10B981' }
    ];
  }, [aggregatedGradeStats]);

  // Xuất file Excel Báo Cáo Toàn Trường 7 Sheet chuyên nghiệp cho BGH
  const handleExportGradeReport = async () => {
    if (!aggregatedGradeStats || !schoolWideStats) return;
    setIsExporting(true);
    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      const scopeLabel = reportScope === 'school' ? 'ToanTruong' : reportScope === 'grade' ? `Khoi_${selectedGrade}` : `Lop_${selectedClass}`;
      const fileName = `EduFlow_BaoCao_${scopeLabel}_${schoolWideStats.schoolYear}_${dateStr}.xlsx`;

      await exportMultiExcelReport(
        filteredFinalGradeRecords,
        aggregatedGradeStats,
        fileName,
        schoolWideStats,
        aiCommentary
      );
      setStatusNotice({ type: 'info', message: 'Xuất Báo Cáo Excel Toàn Trường (7 Sheet) thành công!' });
    } catch (err: any) {
      setStatusNotice({ type: 'error', message: `Xuất Excel thất bại: ${err.message}` });
    } finally {
      setIsExporting(false);
    }
  };

  // Xuất file Excel báo cáo thống kê PDF (4 Sheet)
  const handleExportPdfReport = async () => {
    if (!pdfSynthesizedStats) return;
    setIsExporting(true);
    try {
      await exportPdfAnalyticsToExcel(customPdfReports, pdfSynthesizedStats, pdfFiles);
      setStatusNotice({ type: 'info', message: 'Xuất file Excel tổng hợp báo cáo PDF thành công!' });
    } catch (err: any) {
      setStatusNotice({ type: 'error', message: `Xuất Excel thất bại: ${err.message}` });
    } finally {
      setIsExporting(false);
    }
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const totalFilesCount = excelFiles.length + pdfFiles.length;

  return (
    <div className="mx-auto max-w-6xl py-3 space-y-4 text-xs font-sans">
      {/* Tiêu đề */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border pb-3 gap-2.5">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight flex items-center gap-1.5 sm:gap-2">
            <Layers className="h-4.5 w-4.5 sm:h-5 sm:w-5 text-primary shrink-0" />
            <span>Tổng hợp & Phân tích</span>
          </h1>
        </div>

        {/* Nút Xuất báo cáo nhanh */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {activeAnalysisMode === 'grades' && isConfirmedGrades && aggregatedGradeStats && (
            <button
              type="button"
              onClick={handleExportGradeReport}
              disabled={isExporting}
              className="w-full sm:w-auto inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 active:scale-95 transition disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isExporting ? 'Đang xuất...' : 'Xuất Báo Cáo Điểm Excel'}</span>
            </button>
          )}

          {activeAnalysisMode === 'pdf_reports' && isConfirmedPdf && pdfSynthesizedStats && (
            <button
              type="button"
              onClick={handleExportPdfReport}
              disabled={isExporting}
              className="w-full sm:w-auto inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-800 active:scale-95 transition disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isExporting ? 'Đang xuất...' : 'Xuất Thống Kê PDF (.xlsx)'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Thông báo trạng thái / Cảnh báo */}
      {classLoadFailed && (
        <div className="flex items-center gap-2 rounded-lg p-2.5 text-2xs bg-rose-50 text-rose-800 border border-rose-200" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <div className="flex-1">Không tải được danh sách lớp.</div>
          <button
            type="button"
            onClick={() => setClassReloadKey((k) => k + 1)}
            className="font-bold underline cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {statusNotice && (
        <div
          className={`flex items-start gap-2 rounded-lg p-2.5 text-2xs ${
            statusNotice.type === 'error'
              ? 'bg-rose-50 text-rose-800 border border-rose-200'
              : statusNotice.type === 'warning'
              ? 'bg-amber-50 text-amber-800 border border-amber-200'
              : 'bg-blue-50 text-blue-800 border border-blue-200'
          }`}
        >
          {statusNotice.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          ) : statusNotice.type === 'warning' ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" />
          )}
          <div className="flex-1 leading-relaxed">{statusNotice.message}</div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-textSecondary hover:text-textPrimary font-bold ml-2"
          >
            ✕
          </button>
        </div>
      )}

      {/* Cảnh báo nếu có file trùng lặp nội dung */}
      {identicalFiles.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-2xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Cảnh báo file trùng dữ liệu: </span>
            {identicalFiles.map((pair, idx) => (
              <span key={idx}>
                "{pair.file1}" có cùng dữ liệu với "{pair.file2}".{' '}
              </span>
            ))}
            Vui lòng kiểm tra kỹ để tránh nguy cơ tính trùng điểm.
          </div>
        </div>
      )}

      {/* KẾT NỐI TRỰC TIẾP TỪ LỚP HỌC CỦA TÔI */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-teal-700" />
            <h2 className="text-xs sm:text-sm font-bold text-textPrimary">
              Dữ liệu lớp học
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <select
              value={selectedManagedClassId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedManagedClassId(val);
                setSelectedManagedExamId('auto');
                if (val !== 'none') {
                  setIsConfirmedGrades(true);
                  setStatusNotice({
                    type: 'info',
                    message: `Đã nạp dữ liệu từ ${val === 'all' ? 'tất cả các lớp' : (managedClasses.find(c => c.id === val)?.name || 'lớp học')}. Thầy/Cô có thể xem ngay thống kê bên dưới.`
                  });
                }
              }}
              disabled={managedClasses.length === 0}
              className="px-3 py-2 rounded-xl border border-teal-300 bg-white text-xs font-semibold text-textPrimary focus:outline-none focus:border-teal-500 shadow-2xs disabled:bg-slate-50 disabled:border-slate-200 disabled:text-textSecondary"
            >
              {managedClasses.length === 0 ? (
                <option value="none">Chưa có dữ liệu lớp học thuộc cấp học đang giảng dạy.</option>
              ) : (
                <>
                  <option value="none">-- Chọn lớp học để phân tích --</option>
                  {managedClasses.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.grade}) • {c.studentCount} HS • {c.subject}
                    </option>
                  ))}
                  {managedClasses.length > 1 && (
                    <option value="all">★ Tất cả các lớp ({managedClasses.length} lớp)</option>
                  )}
                </>
              )}
            </select>

            {selectedManagedClassId !== 'none' && selectedManagedClassId !== 'all' && availableExamsForClass.length > 1 && (
              <select
                value={selectedManagedExamId}
                onChange={(e) => setSelectedManagedExamId(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-teal-300 bg-white text-xs font-semibold text-textPrimary focus:outline-none focus:border-teal-500 shadow-2xs"
                title="Chọn đầu điểm hoặc bài kiểm tra"
              >
                <option value="auto">Tất cả / Đầu điểm đầu</option>
                {availableExamsForClass.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
            )}

            {selectedManagedClassId !== 'none' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedManagedClassId('none');
                  setSelectedManagedExamId('auto');
                }}
                className="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-textSecondary transition active:scale-95"
              >
                Bỏ chọn
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* KHU VỰC 1: TẢI FILE EXCEL & PDF                          */}
      {/* ========================================================= */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleProcessFiles(e.dataTransfer.files);
        }}
        className={`relative flex flex-col items-center justify-center rounded-card border-2 border-dashed p-4 text-center transition ${
          isDragging
            ? 'border-primary bg-primary-light/40'
            : 'border-border bg-surface hover:border-primary/50 hover:bg-background'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".xlsx,.xls,.pdf"
          onChange={(e) => handleProcessFiles(e.target.files)}
          className="hidden"
        />

        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-light text-primary mb-2">
          <UploadCloud className="h-5 w-5" />
        </div>

        <div className="space-y-0.5">
          <p className="text-xs font-bold text-textPrimary">
            Kéo thả file Excel (.xlsx) hoặc file PDF (.pdf) vào đây
          </p>
        </div>

        <button
          type="button"
          disabled={isLoadingFiles}
          onClick={() => fileInputRef.current?.click()}
          className="mt-2.5 w-full sm:w-auto inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-primary-hover active:scale-95 transition disabled:opacity-50"
        >
          {isLoadingFiles ? (
            <>
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              <span>{loadingMessage || 'Đang xử lý tài liệu...'}</span>
            </>
          ) : (
            <>
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Chọn các file Excel hoặc PDF từ thiết bị</span>
            </>
          )}
        </button>
      </div>

      {/* ========================================================= */}
      {/* KHU VỰC 2: DANH SÁCH FILE VÀ CẤU HÌNH CHI TIẾT           */}
      {/* ========================================================= */}
      {totalFilesCount > 0 && (
        <div className="rounded-card border border-border bg-surface overflow-hidden shadow-subtle space-y-2.5 p-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-bold text-textPrimary">
                Danh sách tài liệu đã tải ({totalFilesCount} file: {excelFiles.length} Excel, {pdfFiles.length} PDF)
              </h2>
            </div>
            <button
              type="button"
              onClick={handleClearAll}
              className="text-2xs text-rose-600 hover:text-rose-700 font-semibold transition"
            >
              Xóa tất cả file
            </button>
          </div>

          <div className="space-y-2">
            {/* Danh sách File Excel */}
            {excelFiles.map((fileItem) => {
              const currentSheetConfig = fileItem.sheetConfigs[fileItem.selectedSheet];
              const isExpanded = expandedFileId === fileItem.id;

              return (
                <div
                  key={fileItem.id}
                  className="rounded-lg border border-border bg-background/50 p-2.5 space-y-1.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-textPrimary truncate text-xs" title={fileItem.name}>
                            {fileItem.name}
                          </span>
                          <span className="rounded bg-emerald-100 text-emerald-800 text-3xs px-1 font-semibold font-mono">
                            EXCEL
                          </span>
                          <span className="text-3xs text-textSecondary font-mono">
                            {formatFileSize(fileItem.size)}
                          </span>
                          {fileItem.isIdenticalToOtherFile && (
                            <span
                              className="rounded bg-rose-100 text-rose-800 text-3xs px-1 font-semibold flex items-center gap-0.5"
                              title={`Trùng lặp dữ liệu với file: ${fileItem.identicalWithFileName || 'file khác'}`}
                            >
                              <AlertCircle className="h-2.5 w-2.5 text-rose-600" />
                              Trùng dữ liệu ({fileItem.identicalWithFileName})
                            </span>
                          )}
                        </div>
                        <div className="text-3xs text-textSecondary flex items-center gap-2 mt-0.5">
                          <span>Trang: <strong>{fileItem.selectedSheet}</strong></span>
                          <span>•</span>
                          <span>Cột họ tên: <strong>{currentSheetConfig?.availableColumns.find((c) => c.index === currentSheetConfig.nameColumnIndex)?.name || 'Chưa chọn'}</strong></span>
                          <span>•</span>
                          <span>Cột điểm: <strong className={currentSheetConfig?.scoreColumnIndex ? 'text-primary' : 'text-rose-600'}>
                            {currentSheetConfig?.availableColumns.find((c) => c.index === currentSheetConfig.scoreColumnIndex)?.name || 'Chưa chọn'}
                          </strong></span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedFileId(isExpanded ? null : fileItem.id)}
                        className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-2xs font-semibold text-primary border border-border hover:bg-slate-50 transition"
                      >
                        <span>{isExpanded ? 'Đóng cấu hình' : 'Sửa cột / Sheet'}</span>
                        <ChevronDown className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveExcelFile(fileItem.id)}
                        className="rounded p-1 text-textSecondary hover:text-rose-600 hover:bg-rose-50 transition"
                        title="Xóa file Excel này"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Panel mở rộng cấu hình chi tiết Excel */}
                  {isExpanded && currentSheetConfig && (
                    <div className="border-t border-border bg-white p-2.5 rounded space-y-2 mt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-2xs">
                        <div>
                          <label className="block text-3xs font-bold text-textPrimary mb-0.5">Trang tính (Sheet):</label>
                          <select
                            value={fileItem.selectedSheet}
                            onChange={(e) => {
                              const sName = e.target.value;
                              handleSelectExcelSheet(fileItem.id, sName);
                            }}
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          >
                            {fileItem.sheetNames.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textPrimary mb-0.5">Dòng tiêu đề:</label>
                          <select
                            value={currentSheetConfig.headerRowIndex}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { headerRowIndex: Number(e.target.value) })}
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          >
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((r) => (
                              <option key={r} value={r}>Dòng {r}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textPrimary mb-0.5">Cột Họ tên:</label>
                          <select
                            value={currentSheetConfig.nameColumnIndex ?? ''}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { nameColumnIndex: e.target.value ? Number(e.target.value) : null })}
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          >
                            <option value="">-- Chọn cột họ tên --</option>
                            {currentSheetConfig.availableColumns.map((col) => (
                              <option key={col.index} value={col.index}>Cột {col.index}: {col.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textPrimary mb-0.5">Cột Điểm phân tích:</label>
                          <select
                            value={currentSheetConfig.scoreColumnIndex ?? ''}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { scoreColumnIndex: e.target.value ? Number(e.target.value) : null })}
                            className={`w-full h-7 rounded border px-1.5 text-2xs ${!currentSheetConfig.scoreColumnIndex ? 'border-rose-400 bg-rose-50 text-rose-800' : 'border-border bg-white text-textPrimary'}`}
                          >
                            <option value="">-- Chưa chọn cột điểm --</option>
                            {currentSheetConfig.availableColumns.map((col) => (
                              <option key={col.index} value={col.index}>Cột {col.index}: {col.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Hàng cấu hình mở rộng: Mã HS, Cột Lớp, Đánh giá chính thức, Năm học, Kỳ */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-2xs pt-1 border-t border-slate-100">
                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Cột Mã học sinh (Tùy chọn):</label>
                          <select
                            value={currentSheetConfig.studentIdColumnIndex ?? ''}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { studentIdColumnIndex: e.target.value ? Number(e.target.value) : null })}
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          >
                            <option value="">-- Không có mã HS --</option>
                            {currentSheetConfig.availableColumns.map((col) => (
                              <option key={col.index} value={col.index}>Cột {col.index}: {col.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Cột Lớp trong bảng (Tùy chọn):</label>
                          <select
                            value={currentSheetConfig.classColumnIndex ?? ''}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { classColumnIndex: e.target.value ? Number(e.target.value) : null })}
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          >
                            <option value="">-- Dùng tên lớp bên dưới --</option>
                            {currentSheetConfig.availableColumns.map((col) => (
                              <option key={col.index} value={col.index}>Cột {col.index}: {col.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Cột Đánh giá / Xếp loại (Tùy chọn):</label>
                          <select
                            value={currentSheetConfig.evaluationColumnIndex ?? ''}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { evaluationColumnIndex: e.target.value ? Number(e.target.value) : null })}
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          >
                            <option value="">-- Không có cột xếp loại --</option>
                            {currentSheetConfig.availableColumns.map((col) => (
                              <option key={col.index} value={col.index}>Cột {col.index}: {col.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Tên lớp mặc định:</label>
                          <input
                            type="text"
                            value={currentSheetConfig.className}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { className: e.target.value, gradeBlock: detectGradeBlock(e.target.value) })}
                            placeholder="Ví dụ: 6A, 10A1..."
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs font-semibold text-textPrimary"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-2xs pt-1 border-t border-slate-100">
                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Môn học:</label>
                          <input
                            type="text"
                            value={currentSheetConfig.subjectName}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { subjectName: e.target.value })}
                            placeholder="Toán, Văn, Anh..."
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          />
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Năm học:</label>
                          <input
                            type="text"
                            value={currentSheetConfig.schoolYear || getCurrentSchoolYear()}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { schoolYear: e.target.value })}
                            placeholder="2025-2026"
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          />
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Học kỳ:</label>
                          <select
                            value={currentSheetConfig.semester || 'Cả năm'}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { semester: e.target.value })}
                            className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                          >
                            <option value="Học kỳ 1">Học kỳ 1</option>
                            <option value="Học kỳ 2">Học kỳ 2</option>
                            <option value="Cả năm">Cả năm</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-3xs font-bold text-textSecondary mb-0.5">Khối lớp (tự động gợi ý):</label>
                          <input
                            type="text"
                            value={currentSheetConfig.gradeBlock || detectGradeBlock(currentSheetConfig.className)}
                            onChange={(e) => handleUpdateExcelSheetConfig(fileItem.id, { gradeBlock: e.target.value })}
                            className="w-full h-7 rounded border border-border bg-slate-50 px-1.5 text-2xs font-semibold text-textPrimary"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Danh sách File PDF */}
            {pdfFiles.map((pdfItem) => (
              <div
                key={pdfItem.id}
                className="rounded-lg border border-border bg-background/50 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-4 w-4 text-rose-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-textPrimary truncate text-xs" title={pdfItem.name}>
                          {pdfItem.name}
                        </span>
                        <span className="rounded bg-rose-100 text-rose-800 text-3xs px-1 font-semibold font-mono">
                          PDF ({pdfItem.pageCount} trang)
                        </span>
                        <span className="text-3xs text-textSecondary font-mono">
                          {formatFileSize(pdfItem.size)}
                        </span>
                        {pdfItem.isScanned && (
                          <span
                            className="rounded bg-amber-100 text-amber-800 text-3xs px-1 font-semibold flex items-center gap-0.5"
                            title="File PDF dạng ảnh quét: Không có lớp văn bản kỹ thuật số để đọc trực tiếp. Cần kiểm tra kỹ trước khi đưa vào thống kê."
                          >
                            <AlertTriangle className="h-2.5 w-2.5 text-amber-600" />
                            Ảnh quét (cần kiểm tra)
                          </span>
                        )}
                        {pdfItem.isIdenticalToOtherFile && (
                          <span
                            className="rounded bg-rose-100 text-rose-800 text-3xs px-1 font-semibold flex items-center gap-0.5"
                            title={`Trùng lặp dữ liệu với file: ${pdfItem.identicalWithFileName || 'file khác'}`}
                          >
                            <AlertCircle className="h-2.5 w-2.5 text-rose-600" />
                            Trùng dữ liệu ({pdfItem.identicalWithFileName})
                          </span>
                        )}
                      </div>

                      {/* Lựa chọn loại tài liệu PDF */}
                      <div className="text-3xs text-textSecondary flex items-center gap-2 mt-0.5">
                        <span>Loại tài liệu nhận diện:</span>
                        <select
                          value={pdfItem.userSelectedType}
                          onChange={(e) => handleChangePdfType(pdfItem.id, e.target.value as PdfReportType)}
                          className="h-5 rounded border border-border bg-white px-1 text-3xs font-semibold text-textPrimary"
                        >
                          <option value="aggregate_report">Loại 2: Báo cáo thống kê tổng hợp</option>
                          <option value="grade_sheet">Loại 1: Bảng điểm học sinh</option>
                          <option value="unclear">Loại 3: Chưa xác định cấu trúc</option>
                        </select>
                        <span>•</span>
                        {pdfItem.userSelectedType === 'aggregate_report' ? (
                          <span className="text-indigo-700 font-semibold">
                            Đã trích xuất {pdfItem.extractedAggregateReports.length} báo cáo lớp
                          </span>
                        ) : pdfItem.userSelectedType === 'grade_sheet' ? (
                          <span className="text-emerald-700 font-semibold">
                            Đã trích xuất {pdfItem.extractedGradeRecords.length} dòng điểm
                          </span>
                        ) : (
                          <span className="text-rose-600 font-semibold">Cần chọn lại loại tài liệu</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRemovePdfFile(pdfItem.id)}
                      className="rounded p-1 text-textSecondary hover:text-rose-600 hover:bg-rose-50 transition"
                      title="Xóa file PDF này"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* THANH CHUYỂN ĐỔI CHẾ ĐỘ PHÂN TÍCH (ĐIỂM vs BÁO CÁO PDF)    */}
      {/* ========================================================= */}
      {totalFilesCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2 pt-1">
          <span className="text-2xs font-bold text-textSecondary w-full sm:w-auto">Phân hệ phân tích:</span>
          <button
            type="button"
            onClick={() => setActiveAnalysisMode('grades')}
            className={`flex-1 sm:flex-initial rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              activeAnalysisMode === 'grades'
                ? 'bg-primary text-white shadow-xs'
                : 'bg-white border border-border text-textSecondary hover:bg-slate-50'
            }`}
          >
            <Table className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Phân tích Điểm học sinh ({allGradeRecords.length} bài)</span>
            <span className="sm:hidden">Điểm học sinh ({allGradeRecords.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveAnalysisMode('pdf_reports')}
            className={`flex-1 sm:flex-initial rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              activeAnalysisMode === 'pdf_reports'
                ? 'bg-indigo-700 text-white shadow-xs'
                : 'bg-white border border-border text-textSecondary hover:bg-slate-50'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Báo cáo Thống kê PDF ({customPdfReports.length} báo cáo lớp)</span>
            <span className="sm:hidden">Báo cáo PDF ({customPdfReports.length})</span>
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* PHÂN HỆ A: ĐIỂM HỌC SINH (EXCEL & PDF BẢNG ĐIỂM)          */}
      {/* ========================================================= */}
      {activeAnalysisMode === 'grades' && (
        <div className="space-y-4">
          {/* KHU VỰC 3: Đối soát điểm học sinh */}
          {allGradeRecords.length > 0 && (
            <div className="rounded-card border border-border bg-surface p-3 space-y-3 shadow-subtle">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-2.5">
                <div>
                  <h2 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                    <Table className="h-4 w-4 text-primary" />
                    Bảng xem trước & Đối soát điểm học sinh (Dữ liệu Lớp học & File Excel)
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setIsConfirmedGrades(true)}
                  disabled={gradePreCheck.valid === 0}
                  className={`w-full sm:w-auto inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold shadow-xs transition active:scale-95 ${
                    isConfirmedGrades
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-primary text-white hover:bg-primary-hover'
                  } disabled:opacity-50`}
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{isConfirmedGrades ? 'Đã xác nhận điểm' : 'Xác nhận & Tổng hợp điểm'}</span>
                </button>
              </div>

              {/* Thống kê nhanh đối soát */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div className="rounded-lg bg-background p-2.5 border border-border text-center">
                  <div className="text-2xs text-textSecondary font-medium">Tổng số học sinh</div>
                  <div className="text-base font-bold text-textPrimary mt-0.5">{gradePreCheck.total}</div>
                  <div className="text-3xs text-slate-500 mt-0.5">Sĩ số danh sách</div>
                </div>
                <div className="rounded-lg bg-emerald-50/60 p-2.5 border border-emerald-200 text-center">
                  <div className="text-2xs text-emerald-800 font-semibold">Đã có điểm / nhận xét</div>
                  <div className="text-base font-bold text-emerald-700 mt-0.5">{gradePreCheck.withScore}</div>
                  <div className="text-3xs text-emerald-600 mt-0.5">{gradePreCheck.numericCount} điểm số • {gradePreCheck.remarkCount} nhận xét</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-200 text-center">
                  <div className="text-2xs text-slate-700 font-semibold">Chưa có điểm</div>
                  <div className="text-base font-bold text-slate-600 mt-0.5">{gradePreCheck.withoutScore}</div>
                  <div className="text-3xs text-slate-500 mt-0.5">Để trống (không ép thành 0)</div>
                </div>
                <div className="rounded-lg bg-blue-50/60 p-2.5 border border-blue-200 text-center">
                  <div className="text-2xs text-blue-800 font-semibold">Trạng thái dữ liệu</div>
                  <div className="text-base font-bold text-blue-700 mt-0.5">
                    {gradePreCheck.errors > 0 ? `${gradePreCheck.errors} lỗi` : gradePreCheck.duplicates > 0 ? `${gradePreCheck.duplicates} trùng` : 'Chuẩn'}
                  </div>
                  <div className="text-3xs text-blue-600 mt-0.5">
                    {gradePreCheck.errors > 0 ? 'Cần kiểm tra định dạng' : 'Dữ liệu đã sẵn sàng'}
                  </div>
                </div>
              </div>

              {/* Bộ lọc bảng xem trước */}
              <div className="flex items-center gap-1.5 pt-1">
                <span className="text-2xs font-semibold text-textSecondary flex items-center gap-1">
                  <Filter className="h-3 w-3" />
                  Lọc hiển thị:
                </span>
                {[
                  { key: 'all', label: `Tất cả (${gradePreCheck.total})` },
                  { key: 'valid', label: `Hợp lệ (${gradePreCheck.valid})` },
                  { key: 'errors', label: `Lỗi / Cần kiểm tra (${gradePreCheck.errors})` },
                  { key: 'duplicates', label: `Khả năng trùng (${gradePreCheck.duplicates})` }
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setPreviewFilter(tab.key as any)}
                    className={`rounded px-2 py-1 text-2xs font-semibold transition ${
                      previewFilter === tab.key
                        ? 'bg-primary text-white'
                        : 'bg-background text-textSecondary hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Bảng chi tiết */}
              <div className="rounded-lg border border-border bg-white overflow-hidden max-h-64 overflow-auto">
                <table className="w-full min-w-[620px] text-left border-collapse text-2xs">
                  <thead className="sticky top-0 bg-background/95 border-b border-border text-textSecondary font-semibold z-10">
                    <tr>
                      <th className="py-2 px-2 text-center w-10">STT</th>
                      <th className="py-2 px-2">Họ và tên</th>
                      <th className="py-2 px-2 text-center w-20">Điểm gốc</th>
                      <th className="py-2 px-2 text-center w-24">Điểm / Đánh giá</th>
                      <th className="py-2 px-2 text-center w-16">Lớp</th>
                      <th className="py-2 px-2 text-center w-20">Môn</th>
                      <th className="py-2 px-2">Nguồn dữ liệu</th>
                      <th className="py-2 px-2 w-36">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredPreviewGradeRecords.slice(0, 100).map((rec, idx) => (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="py-1.5 px-2 text-center text-textSecondary">{idx + 1}</td>
                        <td className="py-1.5 px-2 font-medium text-textPrimary">{rec.studentName || '(Trống họ tên)'}</td>
                        <td className="py-1.5 px-2 text-center font-mono font-semibold text-slate-700">
                          {rec.scoreRaw !== '' && rec.scoreRaw !== undefined ? (
                            rec.scoreRaw
                          ) : (
                            <span className="text-slate-400 italic font-normal text-3xs">(Trống)</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono">
                          {rec.scoreNumeric !== null ? (
                            <span className="font-bold text-primary">{rec.scoreNumeric}</span>
                          ) : rec.scoreRaw && isRemarkEvaluation(rec.scoreRaw) ? (
                            <span className="rounded bg-blue-100 text-blue-800 px-1.5 py-0.5 text-3xs font-bold font-sans">
                              {rec.scoreRaw}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic text-3xs">(Chưa có)</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-center">{rec.className || '-'}</td>
                        <td className="py-1.5 px-2 text-center">{rec.subjectName || '-'}</td>
                        <td className="py-1.5 px-2 text-textSecondary truncate max-w-xs" title={`${rec.fileName} (${rec.sheetName})`}>
                          {rec.fileName} <span className="text-3xs text-slate-400">({rec.sheetName})</span>
                        </td>
                        <td className="py-1.5 px-2">
                          {rec.status === 'valid' && !rec.isDuplicateWarning && (
                            <span className="rounded bg-emerald-50 px-1 py-0.5 text-3xs font-semibold text-emerald-700 border border-emerald-200">
                              Hợp lệ
                            </span>
                          )}
                          {rec.status !== 'valid' && (
                            <span className="rounded bg-rose-50 px-1 py-0.5 text-3xs font-semibold text-rose-700 border border-rose-200">
                              {rec.statusMessage}
                            </span>
                          )}
                          {rec.isDuplicateWarning && (
                            <span className="rounded bg-amber-50 px-1 py-0.5 text-3xs font-semibold text-amber-700 border border-amber-200">
                              Khả năng trùng
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TRẠNG THÁI TRỐNG: Chưa có dữ liệu */}
          {allGradeRecords.length === 0 && !isLoadingFiles && (
            <div className="rounded-xl border border-dashed border-border bg-surface p-8 text-center space-y-2">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-primary-light text-primary">
                <Table className="h-5 w-5" />
              </div>
              <p className="text-xs font-semibold text-textSecondary">
                Chưa có dữ liệu. Chọn lớp hoặc tải tệp lên để bắt đầu.
              </p>
            </div>
          )}

          {/* KHU VỰC 4: KẾT QUẢ TỔNG HỢP & PHÂN TÍCH TOÀN TRƯỜNG CHO BAN GIÁM HIỆU */}
          {isConfirmedGrades && schoolWideStats && (
            <div className="space-y-4">
              {/* ========================================================= */}
              {/* THANH ĐIỀU HƯỚNG PHẠM VI (TOÀN TRƯỜNG / KHỐI / LỚP) & CHẾ ĐỘ ĐÁNH GIÁ */}
              {/* ========================================================= */}
              <div className="rounded-card border border-border bg-surface p-3 shadow-subtle space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border pb-3">
                  {/* Phạm vi báo cáo */}
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-2xs font-bold text-textSecondary uppercase tracking-wider flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5 text-primary" />
                      Phạm vi:
                    </span>

                    {/* Nút Toàn trường */}
                    <button
                      type="button"
                      onClick={() => {
                        setReportScope('school');
                        setSelectedGrade('all');
                        setSelectedClass('all');
                        setSelectedGroupFilter(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition active:scale-95 ${
                        reportScope === 'school'
                          ? 'bg-primary text-white shadow-xs'
                          : 'bg-background border border-border text-textSecondary hover:bg-slate-200'
                      }`}
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      <span>Toàn trường</span>
                    </button>

                    {/* Nút & Chọn Theo Khối */}
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setReportScope('grade');
                          if (selectedGrade === 'all' && filterOptions.gradeBlocks.length > 0) {
                            setSelectedGrade(filterOptions.gradeBlocks[0]);
                          }
                          setSelectedClass('all');
                          setSelectedGroupFilter(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition active:scale-95 ${
                          reportScope === 'grade'
                            ? 'bg-primary text-white shadow-xs'
                            : 'bg-background border border-border text-textSecondary hover:bg-slate-200'
                        }`}
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                        <span>Theo khối</span>
                      </button>

                      {reportScope === 'grade' && (
                        <select
                          value={selectedGrade}
                          onChange={(e) => {
                            setSelectedGrade(e.target.value);
                            setSelectedGroupFilter(null);
                          }}
                          className="h-7.5 rounded-md border border-primary bg-white px-2 text-xs font-bold text-primary focus:outline-hidden"
                        >
                          <option value="all">Tất cả các khối</option>
                          {filterOptions.gradeBlocks.map((gb) => (
                            <option key={gb} value={gb}>
                              {gb}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {/* Nút & Chọn Theo Lớp */}
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setReportScope('class');
                          if (selectedClass === 'all' && filterOptions.classes.length > 0) {
                            setSelectedClass(filterOptions.classes[0]);
                          }
                          setSelectedGroupFilter(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition active:scale-95 ${
                          reportScope === 'class'
                            ? 'bg-primary text-white shadow-xs'
                            : 'bg-background border border-border text-textSecondary hover:bg-slate-200'
                        }`}
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>Theo lớp</span>
                      </button>

                      {reportScope === 'class' && (
                        <select
                          value={selectedClass}
                          onChange={(e) => {
                            setSelectedClass(e.target.value);
                            setSelectedGroupFilter(null);
                          }}
                          className="h-7.5 rounded-md border border-primary bg-white px-2 text-xs font-bold text-primary focus:outline-hidden"
                        >
                          <option value="all">Tất cả các lớp</option>
                          {filterOptions.classes.map((cls) => (
                            <option key={cls} value={cls}>
                              Lớp {cls}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  {/* Chế độ phân tích: A (Phân nhóm điểm tham khảo) vs B (Đánh giá chính thức) */}
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-2xs font-bold text-textSecondary uppercase tracking-wider">Chế độ:</span>
                    <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAnalysisMode('score_benchmark');
                          setSelectedGroupFilter(null);
                        }}
                        className={`px-2.5 py-1 text-2xs font-bold rounded-md transition ${
                          analysisMode === 'score_benchmark'
                            ? 'bg-primary text-white shadow-xs'
                            : 'text-textSecondary hover:text-textPrimary'
                        }`}
                      >
                        Chế độ A: Phân nhóm điểm số
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAnalysisMode('official_evaluation');
                          setSelectedGroupFilter(null);
                        }}
                        className={`px-2.5 py-1 text-2xs font-bold rounded-md transition ${
                          analysisMode === 'official_evaluation'
                            ? 'bg-indigo-700 text-white shadow-xs'
                            : 'text-textSecondary hover:text-textPrimary'
                        }`}
                      >
                        Chế độ B: Đánh giá chính thức
                      </button>
                    </div>

                    {analysisMode === 'score_benchmark' && (
                      <button
                        type="button"
                        onClick={() => {
                          setTempCutoffs(benchmarkCutoffs);
                          setShowCutoffsModal(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-2 py-1 text-2xs font-medium text-textSecondary hover:bg-slate-50 transition"
                        title="Tùy chỉnh ngưỡng phân nhóm điểm tham khảo"
                      >
                        <Settings2 className="h-3 w-3 text-primary" />
                        <span>Ngưỡng điểm</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Dòng cảnh báo / Ghi chú bắt buộc theo quy định */}
                {analysisMode === 'score_benchmark' ? (
                  <div className="rounded-lg bg-amber-50/90 border border-amber-200 px-3 py-2 text-2xs text-amber-900 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Info className="h-4 w-4 text-amber-700 shrink-0" />
                      <span>
                        <strong>Phân nhóm theo điểm số – Không phải xếp loại học tập chính thức</strong> theo quy định của Bộ GD&ĐT (chỉ mang tính chất tham khảo chuyên môn nội bộ nhà trường).
                      </span>
                    </div>
                    <div className="text-3xs font-mono text-amber-800 shrink-0 hidden sm:block">
                      Ngưỡng: XS &ge; {benchmarkCutoffs.xuatSacMin} | G &ge; {benchmarkCutoffs.gioiMin} | K &ge; {benchmarkCutoffs.khaMin} | TB &ge; {benchmarkCutoffs.trungBinhMin} | Y &lt; {benchmarkCutoffs.trungBinhMin}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-blue-50/90 border border-blue-200 px-3 py-2 text-2xs text-blue-900 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-blue-700 shrink-0" />
                    <span>
                      <strong>Kết quả đánh giá học tập chính thức:</strong> Áp dụng theo quy chế đánh giá của Bộ GD&ĐT (Thông tư 22/2021/TT-BGDĐT: Tốt, Khá, Đạt, Chưa đạt) hoặc cột đánh giá chính thức đã được nhà trường kiểm chứng.
                    </span>
                  </div>
                )}

                {/* Bộ lọc chi tiết: Năm học, Học kỳ, Lớp, Môn học, Loại điểm, File nguồn */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 border-t border-slate-100 text-2xs">
                  <div>
                    <label className="block text-3xs font-bold text-textSecondary mb-0.5">Năm học:</label>
                    <select
                      value={filterSchoolYear}
                      onChange={(e) => setFilterSchoolYear(e.target.value)}
                      className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                    >
                      <option value="all">Tất cả năm học</option>
                      {filterOptions.schoolYears.map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-3xs font-bold text-textSecondary mb-0.5">Học kỳ:</label>
                    <select
                      value={filterSemester}
                      onChange={(e) => setFilterSemester(e.target.value)}
                      className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                    >
                      <option value="all">Tất cả học kỳ</option>
                      {filterOptions.semesters.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-3xs font-bold text-textSecondary mb-0.5">Lớp:</label>
                    <select
                      value={filterClass}
                      onChange={(e) => setFilterClass(e.target.value)}
                      className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                    >
                      <option value="all">Tất cả các lớp</option>
                      {filterOptions.classes.map((cls) => (
                        <option key={cls} value={cls}>Lớp {cls}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-3xs font-bold text-textSecondary mb-0.5">Môn học:</label>
                    <select
                      value={filterSubject}
                      onChange={(e) => setFilterSubject(e.target.value)}
                      className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                    >
                      <option value="all">Tất cả môn học</option>
                      {filterOptions.subjects.map((sub) => (
                        <option key={sub} value={sub}>{sub}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-3xs font-bold text-textSecondary mb-0.5">Loại điểm:</label>
                    <select
                      value={filterScoreType}
                      onChange={(e) => setFilterScoreType(e.target.value)}
                      className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                    >
                      <option value="all">Tất cả loại điểm</option>
                      {filterOptions.scoreTypes.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-3xs font-bold text-textSecondary mb-0.5">File nguồn:</label>
                    <select
                      value={filterFile}
                      onChange={(e) => setFilterFile(e.target.value)}
                      className="w-full h-7 rounded border border-border bg-white px-1.5 text-2xs text-textPrimary"
                    >
                      <option value="all">Tất cả file</option>
                      {filterOptions.fileNames.map((fn) => (
                        <option key={fn} value={fn}>{fn}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* ========================================================= */}
              {/* THẺ CHỈ SỐ KPI TỔNG QUAN                                  */}
              {/* ========================================================= */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                  <span className="text-2xs text-textSecondary font-medium">Sĩ số (Không trùng lặp)</span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-xl font-bold text-primary">{schoolWideStats.totalUniqueStudents}</span>
                    <span className="text-3xs text-textSecondary">HS ({schoolWideStats.totalClasses} lớp)</span>
                  </div>
                </div>

                <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                  <span className="text-2xs text-emerald-800 font-medium">Kết quả hợp lệ</span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-xl font-bold text-emerald-700">{schoolWideStats.validStudents}</span>
                    <span className="text-3xs text-emerald-600 font-semibold">
                      ({schoolWideStats.totalUniqueStudents > 0 ? ((schoolWideStats.validStudents / schoolWideStats.totalUniqueStudents) * 100).toFixed(1) : 0}%)
                    </span>
                  </div>
                </div>

                <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                  <span className="text-2xs text-rose-800 font-medium">Thiếu / Cần xác minh</span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className={`text-xl font-bold ${schoolWideStats.missingDataCount > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                      {schoolWideStats.missingDataCount}
                    </span>
                    <span className="text-3xs text-textSecondary">bản ghi</span>
                  </div>
                </div>

                <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                  <span className="text-2xs text-indigo-800 font-medium">Điểm TB (Chuẩn trọng số)</span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-xl font-bold text-indigo-700">
                      {schoolWideStats.averageScore !== null ? schoolWideStats.averageScore.toFixed(2) : '-'}
                    </span>
                    <span className="text-3xs text-textSecondary">/ 10</span>
                  </div>
                </div>

                <div className="rounded-card border border-border bg-surface p-3 shadow-subtle col-span-2 md:col-span-1">
                  <span className="text-2xs text-textSecondary font-medium">Cao nhất / Thấp nhất</span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-xl font-bold text-emerald-700">{schoolWideStats.maxScore ?? '-'}</span>
                    <span className="text-xs text-textSecondary">/</span>
                    <span className="text-xl font-bold text-rose-600">{schoolWideStats.minScore ?? '-'}</span>
                  </div>
                </div>
              </div>

              {/* ========================================================= */}
              {/* PHÂN BỐ KẾT QUẢ THEO NHÓM (CÓ KHẢ NĂNG CLICK ĐỂ LỌC Ở VIEW LỚP) */}
              {/* ========================================================= */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <h3 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                    <BarChart3 className="h-3.5 w-3.5 text-primary" />
                    <span>Phân bố kết quả học tập {reportScope === 'class' ? '(Bấm vào nhóm để lọc học sinh)' : ''}</span>
                  </h3>
                  {selectedGroupFilter && (
                    <button
                      type="button"
                      onClick={() => setSelectedGroupFilter(null)}
                      className="text-3xs font-bold text-primary hover:underline"
                    >
                      ✕ Hủy lọc nhóm
                    </button>
                  )}
                </div>

                {analysisMode === 'score_benchmark' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                    {[
                      { key: 'xuat_sac', label: 'Xuất sắc', range: `${benchmarkCutoffs.xuatSacMin} - 10.0`, item: schoolWideStats.benchmarkDistribution.xuatSac, color: 'text-emerald-700', bg: 'bg-emerald-50/60', border: 'border-emerald-200' },
                      { key: 'gioi', label: 'Giỏi', range: `${benchmarkCutoffs.gioiMin} - <${benchmarkCutoffs.xuatSacMin}`, item: schoolWideStats.benchmarkDistribution.gioi, color: 'text-blue-700', bg: 'bg-blue-50/60', border: 'border-blue-200' },
                      { key: 'kha', label: 'Khá', range: `${benchmarkCutoffs.khaMin} - <${benchmarkCutoffs.gioiMin}`, item: schoolWideStats.benchmarkDistribution.kha, color: 'text-sky-700', bg: 'bg-sky-50/60', border: 'border-sky-200' },
                      { key: 'trung_binh', label: 'Trung bình', range: `${benchmarkCutoffs.trungBinhMin} - <${benchmarkCutoffs.khaMin}`, item: schoolWideStats.benchmarkDistribution.trungBinh, color: 'text-amber-700', bg: 'bg-amber-50/60', border: 'border-amber-200' },
                      { key: 'yeu', label: 'Yếu', range: `< ${benchmarkCutoffs.trungBinhMin}`, item: schoolWideStats.benchmarkDistribution.yeu, color: 'text-rose-700', bg: 'bg-rose-50/60', border: 'border-rose-200' }
                    ].map((g) => {
                      const isSelected = selectedGroupFilter === g.key;
                      return (
                        <div
                          key={g.key}
                          onClick={() => {
                            if (reportScope === 'class') {
                              setSelectedGroupFilter(isSelected ? null : g.key);
                            }
                          }}
                          className={`rounded-lg border p-2.5 transition ${g.bg} ${g.border} ${
                            reportScope === 'class' ? 'cursor-pointer hover:shadow-xs hover:border-primary' : ''
                          } ${isSelected ? 'ring-2 ring-primary ring-offset-1' : ''}`}
                        >
                          <div className="flex items-center justify-between text-2xs">
                            <span className="font-semibold text-textPrimary">{g.label}</span>
                            <span className="text-3xs text-textSecondary">{g.range}</span>
                          </div>
                          <div className="mt-1 flex items-baseline justify-between">
                            <span className={`text-lg font-bold ${g.color}`}>{g.item.count} HS</span>
                            <span className="text-xs font-semibold text-textSecondary">{g.item.percentage}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {[
                      { key: 'tot', label: 'Mức Tốt', item: schoolWideStats.officialDistribution.tot, color: 'text-emerald-700', bg: 'bg-emerald-50/60', border: 'border-emerald-200' },
                      { key: 'kha', label: 'Mức Khá', item: schoolWideStats.officialDistribution.kha, color: 'text-blue-700', bg: 'bg-blue-50/60', border: 'border-blue-200' },
                      { key: 'dat', label: 'Mức Đạt', item: schoolWideStats.officialDistribution.dat, color: 'text-sky-700', bg: 'bg-sky-50/60', border: 'border-sky-200' },
                      { key: 'chua_dat', label: 'Chưa đạt', item: schoolWideStats.officialDistribution.chuaDat, color: 'text-rose-700', bg: 'bg-rose-50/60', border: 'border-rose-200' }
                    ].map((g) => {
                      const isSelected = selectedGroupFilter === g.key;
                      return (
                        <div
                          key={g.key}
                          onClick={() => {
                            if (reportScope === 'class') {
                              setSelectedGroupFilter(isSelected ? null : g.key);
                            }
                          }}
                          className={`rounded-lg border p-2.5 transition ${g.bg} ${g.border} ${
                            reportScope === 'class' ? 'cursor-pointer hover:shadow-xs hover:border-primary' : ''
                          } ${isSelected ? 'ring-2 ring-primary ring-offset-1' : ''}`}
                        >
                          <div className="flex items-center justify-between text-2xs">
                            <span className="font-semibold text-textPrimary">{g.label}</span>
                          </div>
                          <div className="mt-1 flex items-baseline justify-between">
                            <span className={`text-lg font-bold ${g.color}`}>{g.item.count} HS</span>
                            <span className="text-xs font-semibold text-textSecondary">{g.item.percentage}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* ========================================================= */}
              {/* KHU VỰC BIỂU ĐỒ TRỰC QUAN (RECHARTS)                       */}
              {/* ========================================================= */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">
                {/* Biểu đồ phân bố kết quả (Cột & Tỷ lệ) */}
                <div className="rounded-card border border-border bg-surface p-3 shadow-subtle flex flex-col justify-between min-w-0">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-textPrimary">Biểu đồ Phân bố số lượng học sinh</h4>
                    <span className="text-3xs text-textSecondary">Đơn vị: Học sinh</span>
                  </div>
                  <div className="h-48 w-full pt-2 min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={groupDistributionChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (active && payload && payload.length) {
                              const d = payload[0].payload;
                              return (
                                <div className="rounded border border-border bg-white p-2 shadow-md text-2xs">
                                  <p className="font-bold text-textPrimary">{d.name}</p>
                                  <p className="text-primary mt-0.5">Số lượng: <strong>{d.count} học sinh</strong></p>
                                  <p className="text-textSecondary">Tỷ lệ: <strong>{d.percentage}%</strong></p>
                                </div>
                              );
                            }
                            return null;
                          }}
                        />
                        <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                          {groupDistributionChartData.map((e, i) => (
                            <Cell key={i} fill={e.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Biểu đồ so sánh tương quan (Phụ thuộc vào Scope) */}
                <div className="rounded-card border border-border bg-surface p-3 shadow-subtle flex flex-col justify-between min-w-0">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-textPrimary">
                      {reportScope === 'school'
                        ? 'So sánh Điểm TB theo Khối lớp'
                        : reportScope === 'grade'
                        ? 'So sánh Điểm TB giữa các Lớp trong Khối'
                        : 'Phân bố Điểm số theo khoảng (Lớp)'}
                    </h4>
                    <span className="text-3xs text-textSecondary">
                      {reportScope === 'class' ? 'Đơn vị: Học sinh' : 'Thang điểm 0 - 10'}
                    </span>
                  </div>

                  <div className="h-48 w-full pt-2 min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      {reportScope === 'school' ? (
                        <BarChart data={gradeComparisonChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                          <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                          <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="avgScore" fill="#245BFF" radius={[4, 4, 0, 0]} name="Điểm TB" />
                        </BarChart>
                      ) : reportScope === 'grade' ? (
                        <BarChart data={classComparisonChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                          <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                          <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="avgScore" fill="#4F46E5" radius={[4, 4, 0, 0]} name="Điểm TB" />
                        </BarChart>
                      ) : (
                        <BarChart data={distributionChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                          <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                          <Tooltip />
                          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                            {distributionChartData.map((e, i) => (
                              <Cell key={i} fill={e.fill} />
                            ))}
                          </Bar>
                        </BarChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* ========================================================= */}
              {/* BẢNG TỔNG HỢP THEO PHẠM VI BÁO CÁO                         */}
              {/* ========================================================= */}
              {/* 1. BẢNG TOÀN TRƯỜNG THEO TỪNG KHỐI */}
              {reportScope === 'school' && (
                <div className="rounded-card border border-border bg-surface p-3 space-y-2 shadow-subtle">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                      <Table className="h-4 w-4 text-primary" />
                      Bảng tổng hợp kết quả học tập Toàn trường theo Khối lớp
                    </h3>
                  </div>

                  <div className="rounded-lg border border-border bg-white overflow-hidden overflow-x-auto">
                    <table className="w-full min-w-[700px] text-left border-collapse text-2xs">
                      <thead className="bg-background text-textSecondary font-semibold border-b border-border">
                        <tr>
                          <th className="py-2 px-2.5">Khối lớp</th>
                          <th className="py-2 px-2 text-center">Số lớp</th>
                          <th className="py-2 px-2 text-center">Sĩ số (HS)</th>
                          <th className="py-2 px-2 text-center">Điểm TB</th>
                          {analysisMode === 'score_benchmark' ? (
                            <>
                              <th className="py-2 px-2 text-center text-emerald-700">Xuất sắc</th>
                              <th className="py-2 px-2 text-center text-blue-700">Giỏi</th>
                              <th className="py-2 px-2 text-center text-sky-700">Khá</th>
                              <th className="py-2 px-2 text-center text-amber-700">Trung bình</th>
                              <th className="py-2 px-2 text-center text-rose-700">Yếu (&lt;5)</th>
                            </>
                          ) : (
                            <>
                              <th className="py-2 px-2 text-center text-emerald-700">Tốt</th>
                              <th className="py-2 px-2 text-center text-blue-700">Khá</th>
                              <th className="py-2 px-2 text-center text-sky-700">Đạt</th>
                              <th className="py-2 px-2 text-center text-rose-700">Chưa đạt</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {schoolWideStats.gradeBlocks.map((g) => (
                          <tr key={g.gradeBlock} className="hover:bg-slate-50">
                            <td className="py-2 px-2.5 font-bold text-textPrimary">{g.gradeBlock}</td>
                            <td className="py-2 px-2 text-center font-mono">{g.classesCount}</td>
                            <td className="py-2 px-2 text-center font-semibold font-mono">{g.totalUniqueStudents}</td>
                            <td className="py-2 px-2 text-center font-bold font-mono text-primary">
                              {g.averageScore !== null ? g.averageScore.toFixed(2) : '-'}
                            </td>
                            {analysisMode === 'score_benchmark' ? (
                              <>
                                <td className="py-2 px-2 text-center font-mono">
                                  {g.benchmarkDistribution.xuatSac.count} <span className="text-3xs text-textSecondary">({g.benchmarkDistribution.xuatSac.percentage}%)</span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono">
                                  {g.benchmarkDistribution.gioi.count} <span className="text-3xs text-textSecondary">({g.benchmarkDistribution.gioi.percentage}%)</span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono">
                                  {g.benchmarkDistribution.kha.count} <span className="text-3xs text-textSecondary">({g.benchmarkDistribution.kha.percentage}%)</span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono">
                                  {g.benchmarkDistribution.trungBinh.count} <span className="text-3xs text-textSecondary">({g.benchmarkDistribution.trungBinh.percentage}%)</span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono font-bold text-rose-600">
                                  {g.benchmarkDistribution.yeu.count} <span className="text-3xs text-rose-500">({g.benchmarkDistribution.yeu.percentage}%)</span>
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="py-2 px-2 text-center font-mono">
                                  {g.officialDistribution.tot.count} <span className="text-3xs text-textSecondary">({g.officialDistribution.tot.percentage}%)</span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono">
                                  {g.officialDistribution.kha.count} <span className="text-3xs text-textSecondary">({g.officialDistribution.kha.percentage}%)</span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono">
                                  {g.officialDistribution.dat.count} <span className="text-3xs text-textSecondary">({g.officialDistribution.dat.percentage}%)</span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono font-bold text-rose-600">
                                  {g.officialDistribution.chuaDat.count} <span className="text-3xs text-rose-500">({g.officialDistribution.chuaDat.percentage}%)</span>
                                </td>
                              </>
                            )}
                          </tr>
                        ))}

                        {/* HÀNG TỔNG CỘNG TOÀN TRƯỜNG */}
                        <tr className="bg-slate-100/80 font-bold border-t-2 border-primary/30">
                          <td className="py-2 px-2.5 text-primary uppercase">TOÀN TRƯỜNG</td>
                          <td className="py-2 px-2 text-center font-mono">{schoolWideStats.totalClasses}</td>
                          <td className="py-2 px-2 text-center font-mono text-primary">{schoolWideStats.totalUniqueStudents}</td>
                          <td className="py-2 px-2 text-center font-mono text-primary">
                            {schoolWideStats.averageScore !== null ? schoolWideStats.averageScore.toFixed(2) : '-'}
                          </td>
                          {analysisMode === 'score_benchmark' ? (
                            <>
                              <td className="py-2 px-2 text-center font-mono text-emerald-800">
                                {schoolWideStats.benchmarkDistribution.xuatSac.count} ({schoolWideStats.benchmarkDistribution.xuatSac.percentage}%)
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-blue-800">
                                {schoolWideStats.benchmarkDistribution.gioi.count} ({schoolWideStats.benchmarkDistribution.gioi.percentage}%)
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-sky-800">
                                {schoolWideStats.benchmarkDistribution.kha.count} ({schoolWideStats.benchmarkDistribution.kha.percentage}%)
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-amber-800">
                                {schoolWideStats.benchmarkDistribution.trungBinh.count} ({schoolWideStats.benchmarkDistribution.trungBinh.percentage}%)
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-rose-700">
                                {schoolWideStats.benchmarkDistribution.yeu.count} ({schoolWideStats.benchmarkDistribution.yeu.percentage}%)
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="py-2 px-2 text-center font-mono text-emerald-800">
                                {schoolWideStats.officialDistribution.tot.count} ({schoolWideStats.officialDistribution.tot.percentage}%)
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-blue-800">
                                {schoolWideStats.officialDistribution.kha.count} ({schoolWideStats.officialDistribution.kha.percentage}%)
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-sky-800">
                                {schoolWideStats.officialDistribution.dat.count} ({schoolWideStats.officialDistribution.dat.percentage}%)
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-rose-700">
                                {schoolWideStats.officialDistribution.chuaDat.count} ({schoolWideStats.officialDistribution.chuaDat.percentage}%)
                              </td>
                            </>
                          )}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 2. BẢNG THEO KHỐI - SO SÁNH CÁC LỚP TRONG KHỐI */}
              {reportScope === 'grade' && (
                <div className="rounded-card border border-border bg-surface p-3 space-y-2.5 shadow-subtle">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                      <GraduationCap className="h-4 w-4 text-primary" />
                      Bảng tổng hợp kết quả từng lớp thuộc {selectedGrade !== 'all' ? selectedGrade : 'các Khối'}
                    </h3>
                  </div>

                  {/* Cảnh báo các lớp có tỷ lệ điểm yếu đáng chú ý */}
                  {schoolWideStats.classes.some((c) => (c.lowScoreRate ?? 0) >= 15) && (
                    <div className="rounded-lg bg-rose-50 border border-rose-200 p-2 text-2xs text-rose-800 flex items-start gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">Lưu ý BGH: </span>
                        Các lớp có tỷ lệ học sinh điểm yếu (&lt;5) &ge; 15%:{' '}
                        {schoolWideStats.classes
                          .filter((c) => (c.lowScoreRate ?? 0) >= 15)
                          .map((c) => `${c.className} (${c.lowScoreRate}%)`)
                          .join(', ')}
                        . Cần theo dõi và hỗ trợ chuyên môn kịp thời.
                      </div>
                    </div>
                  )}

                  <div className="rounded-lg border border-border bg-white overflow-hidden overflow-x-auto">
                    <table className="w-full min-w-[700px] text-left border-collapse text-2xs">
                      <thead className="bg-background text-textSecondary font-semibold border-b border-border">
                        <tr>
                          <th className="py-2 px-2.5">Lớp</th>
                          <th className="py-2 px-2 text-center">Sĩ số hợp lệ</th>
                          <th className="py-2 px-2 text-center">Điểm TB</th>
                          <th className="py-2 px-2 text-center">Cao / Thấp</th>
                          {analysisMode === 'score_benchmark' ? (
                            <>
                              <th className="py-2 px-2 text-center text-emerald-700">Xuất sắc</th>
                              <th className="py-2 px-2 text-center text-blue-700">Giỏi</th>
                              <th className="py-2 px-2 text-center text-sky-700">Khá</th>
                              <th className="py-2 px-2 text-center text-amber-700">Trung bình</th>
                              <th className="py-2 px-2 text-center text-rose-700">Yếu (&lt;5)</th>
                            </>
                          ) : (
                            <>
                              <th className="py-2 px-2 text-center text-emerald-700">Tốt</th>
                              <th className="py-2 px-2 text-center text-blue-700">Khá</th>
                              <th className="py-2 px-2 text-center text-sky-700">Đạt</th>
                              <th className="py-2 px-2 text-center text-rose-700">Chưa đạt</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {schoolWideStats.classes.map((c) => {
                          const isAlert = (c.lowScoreRate ?? 0) >= 15;
                          const bench = c.benchmarkDistribution;
                          const off = c.officialDistribution;
                          return (
                            <tr key={c.className} className={`hover:bg-slate-50 ${isAlert ? 'bg-rose-50/20' : ''}`}>
                              <td className="py-2 px-2.5 font-bold text-textPrimary">Lớp {c.className}</td>
                              <td className="py-2 px-2 text-center font-mono font-semibold">{c.validCount} HS</td>
                              <td className="py-2 px-2 text-center font-bold font-mono text-primary">
                                {c.averageScore !== null ? Number(c.averageScore).toFixed(2) : '-'}
                              </td>
                              <td className="py-2 px-2 text-center font-mono text-textSecondary">
                                {c.maxScore ?? '-'} / {c.minScore ?? '-'}
                              </td>
                              {analysisMode === 'score_benchmark' ? (
                                <>
                                  <td className="py-2 px-2 text-center font-mono">
                                    {bench?.xuatSac.count ?? 0} <span className="text-3xs text-textSecondary">({bench?.xuatSac.percentage ?? 0}%)</span>
                                  </td>
                                  <td className="py-2 px-2 text-center font-mono">
                                    {bench?.gioi.count ?? 0} <span className="text-3xs text-textSecondary">({bench?.gioi.percentage ?? 0}%)</span>
                                  </td>
                                  <td className="py-2 px-2 text-center font-mono">
                                    {bench?.kha.count ?? 0} <span className="text-3xs text-textSecondary">({bench?.kha.percentage ?? 0}%)</span>
                                  </td>
                                  <td className="py-2 px-2 text-center font-mono">
                                    {bench?.trungBinh.count ?? 0} <span className="text-3xs text-textSecondary">({bench?.trungBinh.percentage ?? 0}%)</span>
                                  </td>
                                  <td className={`py-2 px-2 text-center font-mono font-bold ${isAlert ? 'text-rose-700 bg-rose-50/40' : 'text-slate-600'}`}>
                                    {bench?.yeu.count ?? 0} <span className="text-3xs">({bench?.yeu.percentage ?? 0}%)</span>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="py-2 px-2 text-center font-mono">
                                    {off?.tot.count ?? 0} <span className="text-3xs text-textSecondary">({off?.tot.percentage ?? 0}%)</span>
                                  </td>
                                  <td className="py-2 px-2 text-center font-mono">
                                    {off?.kha.count ?? 0} <span className="text-3xs text-textSecondary">({off?.kha.percentage ?? 0}%)</span>
                                  </td>
                                  <td className="py-2 px-2 text-center font-mono">
                                    {off?.dat.count ?? 0} <span className="text-3xs text-textSecondary">({off?.dat.percentage ?? 0}%)</span>
                                  </td>
                                  <td className="py-2 px-2 text-center font-mono font-bold text-rose-700">
                                    {off?.chuaDat.count ?? 0} <span className="text-3xs text-rose-500">({off?.chuaDat.percentage ?? 0}%)</span>
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 3. BẢNG THEO LỚP - DANH SÁCH HỌC SINH CHI TIẾT */}
              {reportScope === 'class' && (
                <div className="rounded-card border border-border bg-surface p-3 space-y-2.5 shadow-subtle">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <h3 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                      <Users className="h-4 w-4 text-primary" />
                      Danh sách học sinh chi tiết {selectedClass !== 'all' ? `Lớp ${selectedClass}` : ''}
                      <span className="text-3xs font-normal text-textSecondary">
                        ({filteredFinalGradeRecords.length} học sinh)
                      </span>
                    </h3>

                    {selectedGroupFilter && (
                      <span className="inline-flex items-center gap-1 rounded bg-primary/10 text-primary px-2 py-0.5 text-2xs font-bold">
                        Đang lọc: {selectedGroupFilter.toUpperCase()}
                        <button
                          type="button"
                          onClick={() => setSelectedGroupFilter(null)}
                          className="ml-1 hover:text-rose-600"
                        >
                          ✕
                        </button>
                      </span>
                    )}
                  </div>

                  <div className="rounded-lg border border-border bg-white overflow-hidden max-h-72 overflow-auto">
                    <table className="w-full min-w-[650px] text-left border-collapse text-2xs">
                      <thead className="sticky top-0 bg-background/95 border-b border-border text-textSecondary font-semibold z-10">
                        <tr>
                          <th className="py-2 px-2 text-center w-10">STT</th>
                          <th className="py-2 px-2 w-28">Mã HS</th>
                          <th className="py-2 px-2">Họ và tên</th>
                          <th className="py-2 px-2 text-center w-16">Lớp</th>
                          <th className="py-2 px-2 text-center w-16">Điểm gốc</th>
                          <th className="py-2 px-2 text-center w-16">Điểm số</th>
                          <th className="py-2 px-2 text-center w-28">
                            {analysisMode === 'score_benchmark' ? 'Phân nhóm' : 'Đánh giá'}
                          </th>
                          <th className="py-2 px-2 w-32">Nguồn</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {filteredFinalGradeRecords.slice(0, 150).map((rec, idx) => {
                          const bColor = getBenchmarkGroupColor(rec.benchmarkGroup);
                          return (
                            <tr key={rec.id} className="hover:bg-slate-50">
                              <td className="py-1.5 px-2 text-center text-textSecondary">{idx + 1}</td>
                              <td className="py-1.5 px-2 font-mono text-3xs text-textSecondary">{rec.studentId || '-'}</td>
                              <td className="py-1.5 px-2 font-medium text-textPrimary">{rec.studentName}</td>
                              <td className="py-1.5 px-2 text-center">{rec.className}</td>
                              <td className="py-1.5 px-2 text-center font-mono">{rec.scoreRaw || '-'}</td>
                              <td className="py-1.5 px-2 text-center font-bold font-mono text-primary">
                                {rec.scoreNumeric !== null ? rec.scoreNumeric : '-'}
                              </td>
                              <td className="py-1.5 px-2 text-center">
                                {analysisMode === 'score_benchmark' ? (
                                  <span className={`inline-block rounded px-1.5 py-0.5 text-3xs font-semibold border ${bColor.bg} ${bColor.text} ${bColor.border}`}>
                                    {getBenchmarkGroupLabel(rec.benchmarkGroup)}
                                  </span>
                                ) : (
                                  <span className="inline-block rounded px-1.5 py-0.5 text-3xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                    {getOfficialEvaluationLabel(rec.officialEvaluation)}
                                  </span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 text-textSecondary truncate max-w-xs" title={rec.fileName}>
                                {rec.fileName}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ========================================================= */}
              {/* KHU VỰC 5: AI PHÂN TÍCH & NHẬN XÉT CHO BAN GIÁM HIỆU     */}
              {/* ========================================================= */}
              <div className="rounded-card border border-border bg-surface p-3.5 space-y-3 shadow-subtle">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary shrink-0" />
                    <div>
                      <h3 className="text-xs font-bold text-textPrimary">
                        AI Phân tích & Nhận xét Chuyên môn cho Ban Giám Hiệu
                      </h3>
                      <p className="text-3xs text-textSecondary mt-0.5 flex items-center gap-1.5">
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                        {aiProviderNote}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowApiKeyInput(!showApiKeyInput)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-2 py-1 text-2xs font-medium text-textSecondary hover:bg-slate-50 transition"
                      title="Cấu hình Google Gemini API Key để kích hoạt AI trực tuyến"
                    >
                      <Settings2 className="h-3 w-3 text-primary" />
                      <span>{aiApiKey ? 'Đã có API Key' : 'Cấu hình Gemini'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleGenerateAiCommentary}
                      disabled={isAiLoading}
                      className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-2xs font-bold text-white shadow-xs hover:bg-primary-hover active:scale-95 transition disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${isAiLoading ? 'animate-spin' : ''}`} />
                      <span>{isAiLoading ? 'Đang phân tích...' : 'Làm mới nhận xét'}</span>
                    </button>
                  </div>
                </div>

                {/* Form nhập API Key (nếu người dùng muốn kết nối Gemini trực tiếp) */}
                {showApiKeyInput && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-2 text-2xs">
                    <div className="flex items-center justify-between font-semibold text-textPrimary">
                      <span>Cấu hình Google Gemini API (Tùy chọn)</span>
                      <button
                        type="button"
                        onClick={() => setShowApiKeyInput(false)}
                        className="text-textSecondary hover:text-textPrimary"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={aiApiKey}
                        onChange={(e) => handleSaveApiKey(e.target.value)}
                        placeholder="Nhập Gemini API Key (ví dụ: AIzaSy...)"
                        className="flex-1 h-7 rounded border border-border bg-white px-2 text-2xs text-textPrimary font-mono"
                      />
                      {aiApiKey && (
                        <button
                          type="button"
                          onClick={() => handleSaveApiKey('')}
                          className="h-7 rounded border border-rose-200 bg-rose-50 px-2 text-2xs text-rose-700 font-semibold hover:bg-rose-100"
                        >
                          Xóa Key
                        </button>
                      )}
                    </div>
                    <p className="text-3xs text-textSecondary leading-relaxed">
                      <strong>Bảo mật quyền riêng tư:</strong> Khi sử dụng AI trực tuyến, EduFlow chỉ gửi các chỉ số thống kê tổng hợp (tổng số học sinh, số lượng và tỷ lệ % từng nhóm), tuyệt đối <strong>KHÔNG</strong> gửi họ và tên, mã học sinh hay thông tin cá nhân ra ngoài. Nếu không nhập key, EduFlow dùng bộ quy tắc nhận xét tính trực tiếp từ số liệu, chạy trên máy.
                    </p>
                  </div>
                )}

                {/* Khung văn bản nhận xét cho phép BGH đọc và chỉnh sửa trước khi xuất Excel */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-3xs text-textSecondary font-medium">
                    <span>Nội dung nhận xét & đề xuất (Có thể chỉnh sửa trực tiếp trước khi xuất Excel):</span>
                    <span>Xuất sang Sheet 6 (NhanXet)</span>
                  </div>
                  <textarea
                    rows={10}
                    value={aiCommentary}
                    onChange={(e) => setAiCommentary(e.target.value)}
                    placeholder="Đang phân tích kết quả..."
                    className="w-full rounded-lg border border-border bg-white p-3 text-2xs text-textPrimary leading-relaxed font-sans focus:border-primary focus:outline-hidden"
                  />
                </div>
              </div>

              {/* ========================================================= */}
              {/* KHU VỰC 6: XUẤT BÁO CÁO EXCEL 7 SHEET CHO BAN GIÁM HIỆU     */}
              {/* ========================================================= */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-card border border-primary/20 bg-primary/5 p-3.5">
                <div>
                  <h4 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    <span>Xuất Báo Cáo Kết Quả Học Tập Toàn Trường (Excel 7 Sheet)</span>
                  </h4>
                  <p className="text-3xs text-textSecondary mt-0.5">
                    Bao gồm 7 sheet tiêu chuẩn: 1. Tổng quan, 2. Theo khối, 3. Theo lớp, 4. Phân bố kết quả, 5. Dữ liệu chi tiết, 6. Nhận xét BGH, 7. Kiểm tra dữ liệu.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleExportGradeReport}
                  disabled={isExporting}
                  className="w-full sm:w-auto inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 active:scale-95 transition disabled:opacity-50 shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{isExporting ? 'Đang tạo báo cáo Excel...' : 'Tải Báo Cáo Excel (7 Sheet)'}</span>
                </button>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* MODAL CẤU HÌNH NGƯỠNG PHÂN NHÓM ĐIỂM THAM KHẢO            */}
          {/* ========================================================= */}
          {showCutoffsModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
              <div className="w-full max-w-md rounded-xl bg-white p-4 shadow-xl border border-border space-y-3.5">
                <div className="flex items-center justify-between border-b border-border pb-2.5">
                  <h3 className="text-sm font-bold text-textPrimary flex items-center gap-1.5">
                    <SlidersHorizontal className="h-4 w-4 text-primary" />
                    Tùy chỉnh ngưỡng phân nhóm điểm tham khảo
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowCutoffsModal(false)}
                    className="text-textSecondary hover:text-textPrimary font-bold"
                  >
                    ✕
                  </button>
                </div>

                <div className="rounded bg-amber-50 border border-amber-200 p-2 text-3xs text-amber-900 leading-relaxed">
                  <strong>Lưu ý:</strong> Các ngưỡng này phục vụ mục đích phân tích và phân nhóm tham khảo chuyên môn nội bộ nhà trường, không thay thế quy chế đánh giá xếp loại học tập chính thức của Bộ GD&ĐT.
                </div>

                <div className="space-y-2 text-2xs">
                  <div>
                    <label className="block font-semibold text-emerald-800 mb-0.5">
                      1. Xuất sắc: Điểm từ ngưỡng này đến 10.0:
                    </label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={10}
                      value={tempCutoffs.xuatSacMin}
                      onChange={(e) => setTempCutoffs({ ...tempCutoffs, xuatSacMin: parseFloat(e.target.value) || 0 })}
                      className="w-full h-8 rounded border border-border bg-white px-2 text-2xs font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-blue-800 mb-0.5">
                      2. Giỏi: Điểm từ ngưỡng này đến dưới Xuất sắc:
                    </label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={10}
                      value={tempCutoffs.gioiMin}
                      onChange={(e) => setTempCutoffs({ ...tempCutoffs, gioiMin: parseFloat(e.target.value) || 0 })}
                      className="w-full h-8 rounded border border-border bg-white px-2 text-2xs font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-sky-800 mb-0.5">
                      3. Khá: Điểm từ ngưỡng này đến dưới Giỏi:
                    </label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={10}
                      value={tempCutoffs.khaMin}
                      onChange={(e) => setTempCutoffs({ ...tempCutoffs, khaMin: parseFloat(e.target.value) || 0 })}
                      className="w-full h-8 rounded border border-border bg-white px-2 text-2xs font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-amber-800 mb-0.5">
                      4. Trung bình: Điểm từ ngưỡng này đến dưới Khá:
                    </label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={10}
                      value={tempCutoffs.trungBinhMin}
                      onChange={(e) => setTempCutoffs({ ...tempCutoffs, trungBinhMin: parseFloat(e.target.value) || 0 })}
                      className="w-full h-8 rounded border border-border bg-white px-2 text-2xs font-bold"
                    />
                  </div>

                  <div className="pt-1 text-3xs text-rose-700 font-semibold">
                    * Yếu: Tự động tính các học sinh có điểm dưới ngưỡng Trung bình (&lt; {tempCutoffs.trungBinhMin}).
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={handleResetCutoffs}
                    className="text-2xs font-semibold text-textSecondary hover:text-textPrimary"
                  >
                    Khôi phục mặc định
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCutoffsModal(false)}
                      className="rounded-lg border border-border px-3 py-1.5 text-2xs font-semibold text-textSecondary hover:bg-slate-100"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveCutoffs}
                      className="rounded-lg bg-primary px-3 py-1.5 text-2xs font-bold text-white hover:bg-primary-hover shadow-xs"
                    >
                      Lưu cấu hình
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* PHÂN HỆ B: BÁO CÁO THỐNG KÊ PDF (LOẠI 2)                  */}
      {/* ========================================================= */}
      {activeAnalysisMode === 'pdf_reports' && (
        <div className="space-y-4">
          {customPdfReports.length === 0 ? (
            <div className="rounded-card border border-dashed border-border bg-surface p-6 text-center text-textSecondary space-y-1">
              <FileText className="h-6 w-6 text-indigo-600 mx-auto" />
              <p className="text-xs font-bold text-textPrimary">Chưa có báo cáo thống kê PDF nào được nhận diện</p>
            </div>
          ) : (
            <>
              {/* Bảng xem trước và chỉnh sửa chỉ tiêu báo cáo PDF */}
              <div className="rounded-card border border-border bg-surface p-3 space-y-3 shadow-subtle">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div>
                    <h2 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-indigo-700" />
                      Đối soát và Chỉnh sửa chỉ tiêu Báo cáo thống kê PDF
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsConfirmedPdf(true)}
                    className={`w-full sm:w-auto inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold shadow-xs transition active:scale-95 ${
                      isConfirmedPdf
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-indigo-700 text-white hover:bg-indigo-800'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{isConfirmedPdf ? 'Đã xác nhận báo cáo PDF' : 'Xác nhận & Tổng hợp số liệu PDF'}</span>
                  </button>
                </div>

                {/* Bảng dữ liệu báo cáo PDF cho phép sửa trực tiếp */}
                <div className="rounded-lg border border-border bg-white overflow-hidden overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left border-collapse text-2xs">
                    <thead className="bg-background text-textSecondary font-semibold">
                      <tr>
                        <th className="py-2 px-2 text-center w-10">STT</th>
                        <th className="py-2 px-2 w-24">Lớp</th>
                        <th className="py-2 px-2 w-24">Môn học</th>
                        <th className="py-2 px-2 text-center w-20">Sĩ số</th>
                        <th className="py-2 px-2 text-center w-20">Tham gia</th>
                        <th className="py-2 px-2 text-center w-20">Số đạt</th>
                        <th className="py-2 px-2 text-center w-20">Chưa đạt</th>
                        <th className="py-2 px-2 text-center w-20">Tỷ lệ đạt</th>
                        <th className="py-2 px-2 text-center w-20">Điểm TB</th>
                        <th className="py-2 px-2 w-48">Trạng thái nhất quán</th>
                        <th className="py-2 px-2 text-center w-12">Xóa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {customPdfReports.map((rep, idx) => (
                        <tr key={rep.id} className={`hover:bg-slate-50 ${!rep.isConsistent ? 'bg-amber-50/20' : ''}`}>
                          <td className="py-1.5 px-2 text-center text-textSecondary font-mono">{idx + 1}</td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={rep.className}
                              onChange={(e) => handleUpdatePdfReportField(rep.id, 'className', e.target.value)}
                              className="w-full h-6 rounded border border-border px-1 text-2xs font-bold text-textPrimary"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={rep.subjectName}
                              onChange={(e) => handleUpdatePdfReportField(rep.id, 'subjectName', e.target.value)}
                              className="w-full h-6 rounded border border-border px-1 text-2xs text-textPrimary"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min={0}
                              value={rep.totalStudents ?? ''}
                              onChange={(e) => handleUpdatePdfReportField(rep.id, 'totalStudents', e.target.value ? parseInt(e.target.value, 10) : null)}
                              className="w-16 h-6 text-center rounded border border-border px-1 text-2xs"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min={0}
                              value={rep.participatingStudents ?? ''}
                              onChange={(e) => handleUpdatePdfReportField(rep.id, 'participatingStudents', e.target.value ? parseInt(e.target.value, 10) : null)}
                              className="w-16 h-6 text-center rounded border border-border px-1 text-2xs font-semibold"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min={0}
                              value={rep.passedStudents ?? ''}
                              onChange={(e) => handleUpdatePdfReportField(rep.id, 'passedStudents', e.target.value ? parseInt(e.target.value, 10) : null)}
                              className="w-16 h-6 text-center rounded border border-emerald-300 bg-emerald-50/30 text-emerald-800 px-1 text-2xs font-bold"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min={0}
                              value={rep.notPassedStudents ?? ''}
                              onChange={(e) => handleUpdatePdfReportField(rep.id, 'notPassedStudents', e.target.value ? parseInt(e.target.value, 10) : null)}
                              className="w-16 h-6 text-center rounded border border-rose-300 bg-rose-50/30 text-rose-800 px-1 text-2xs font-bold"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-primary">
                            {rep.passRate !== null ? `${rep.passRate}%` : '-'}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            {rep.averageScore !== null ? rep.averageScore : '-'}
                          </td>
                          <td className="py-1.5 px-2">
                            {rep.isConsistent ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-3xs font-semibold text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="h-3 w-3" /> Nhất quán
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-3xs font-semibold text-amber-800 border border-amber-200" title={rep.consistencyMessage}>
                                <AlertTriangle className="h-3 w-3 text-amber-600" /> {rep.statusMessage}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemovePdfReport(rep.id)}
                              className="rounded p-1 text-textSecondary hover:text-rose-600 hover:bg-rose-50"
                              title="Loại bỏ dòng này"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* KHU VỰC TỔNG HỢP & BIỂU ĐỒ BÁO CÁO THỐNG KÊ PDF */}
              {isConfirmedPdf && pdfSynthesizedStats && (
                <div className="space-y-3.5">
                  {/* 4 Thẻ chỉ số tổng hợp chuẩn trọng số */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                      <span className="text-2xs text-textSecondary font-medium">Tổng sĩ số / Tham gia</span>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-xl font-bold text-primary">{pdfSynthesizedStats.sumParticipatingStudents}</span>
                        <span className="text-3xs text-textSecondary">/ {pdfSynthesizedStats.sumTotalStudents} HS</span>
                      </div>
                    </div>

                    <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                      <span className="text-2xs text-textSecondary font-medium">Tỷ lệ đạt tổng hợp</span>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-xl font-bold text-indigo-700">
                          {pdfSynthesizedStats.synthesizedPassRate !== null ? `${pdfSynthesizedStats.synthesizedPassRate}%` : '-'}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                      <span className="text-2xs text-textSecondary font-medium">Học sinh Đạt / Chưa đạt</span>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-xl font-bold text-emerald-700">{pdfSynthesizedStats.sumPassedStudents}</span>
                        <span className="text-xs text-textSecondary">/</span>
                        <span className="text-xl font-bold text-rose-600">{pdfSynthesizedStats.sumNotPassedStudents}</span>
                      </div>
                    </div>

                    <div className="rounded-card border border-border bg-surface p-3 shadow-subtle">
                      <span className="text-2xs text-textSecondary font-medium">Báo cáo cần kiểm tra</span>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className={`text-xl font-bold ${pdfSynthesizedStats.inconsistentReportsCount > 0 ? 'text-amber-600' : 'text-emerald-700'}`}>
                          {pdfSynthesizedStats.inconsistentReportsCount}
                        </span>
                        <span className="text-3xs text-textSecondary">báo cáo</span>
                      </div>
                    </div>
                  </div>

                  {/* Biểu đồ so sánh tỷ lệ đạt giữa các lớp */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
                    <div className="rounded-card border border-border bg-surface p-3.5 shadow-subtle flex flex-col justify-between min-w-0">
                      <div>
                        <h3 className="text-xs font-bold text-textPrimary">So sánh Tỷ lệ đạt (%) giữa các Lớp</h3>
                      </div>

                      <div className="h-48 w-full pt-2 min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={pdfClassComparisonData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                            <YAxis domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tick={{ fontSize: 10 }} />
                            <Tooltip
                              content={({ active, payload }) => {
                                if (active && payload && payload.length) {
                                  const d = payload[0].payload;
                                  return (
                                    <div className="rounded border border-border bg-white p-2 shadow-md text-2xs">
                                      <p className="font-bold text-textPrimary">{d.name}</p>
                                      <p className="text-indigo-700 mt-0.5">Tỷ lệ đạt: <strong>{d.passRate}%</strong></p>
                                      <p className="text-textSecondary">Đạt: {d.passed} / {d.part} HS</p>
                                    </div>
                                  );
                                }
                                return null;
                              }}
                            />
                            <Bar dataKey="passRate" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="rounded-card border border-border bg-surface p-3.5 shadow-subtle flex flex-col justify-between min-w-0">
                      <div>
                        <h3 className="text-xs font-bold text-textPrimary">So sánh Số lượng Đạt vs Chưa đạt theo Lớp</h3>
                      </div>

                      <div className="h-48 w-full pt-2 min-w-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={pdfClassComparisonData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Bar dataKey="passed" name="Số đạt" fill="#10B981" radius={[4, 4, 0, 0]} />
                            <Bar dataKey="notPassed" name="Chưa đạt" fill="#EF4444" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
