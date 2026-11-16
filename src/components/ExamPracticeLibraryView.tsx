import React, { useState, useEffect, useMemo } from 'react';
import { 
  FileText, 
  Search, 
  Download, 
  Upload, 
  Eye, 
  CheckCircle2, 
  Filter, 
  BookOpen, 
  Trash2, 
  Award, 
  FileCheck2,
  AlertTriangle,
  RotateCw,
  Layers,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ShieldCheck
} from 'lucide-react';
import type { PracticeExamItem, ExamPracticeType, NavTab, AttachedExamFile } from '../types';
import { 
  uploadTeacherExam, 
  deletePracticeExam,
  fetchPublishedExamsFromSupabase,
  getTeacherUploadedExams,
  getCuratedSampleExams,
  downloadAttachedExamFile,
  previewAttachedExamFile
} from '../services/examPracticeService';
import { exportExamToWord } from '../utils/examDocxExporter';
import { useAuth } from '../context/AuthContext';
import { 
  getGradesForEducationLevel, 
  getDefaultGradeForLevel,
  getEducationLevelShortLabel,
  getEducationLevelLabel
} from '../utils/educationLevelHelper';
import { getSubjectsForEducationLevel, isMatchingSubject } from '../utils/subjectHelper';

interface ExamPracticeLibraryViewProps {
  onNavigate?: (tab: NavTab) => void;
  onSelectExamForGrading?: (exam: PracticeExamItem) => void;
}

type SourceTab = 'all' | 'supabase_bank' | 'my_uploads' | 'sample_demos';

const ITEMS_PER_PAGE = 9;

export const ExamPracticeLibraryView: React.FC<ExamPracticeLibraryViewProps> = ({
  onNavigate,
  onSelectExamForGrading
}) => {
  const { profile } = useAuth();
  const allowedGrades = getGradesForEducationLevel(profile?.education_level);
  const defaultGrade = getDefaultGradeForLevel(profile?.education_level);

  // Danh sách các nguồn dữ liệu
  const [publishedExams, setPublishedExams] = useState<PracticeExamItem[]>([]);
  const [teacherExams, setTeacherExams] = useState<PracticeExamItem[]>([]);
  const [sampleExams, setSampleExams] = useState<PracticeExamItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Tab nguồn đề thi
  const [activeTab, setActiveTab] = useState<SourceTab>('supabase_bank');

  // Bộ lọc
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedProvince, setSelectedProvince] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Phân trang
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Modal State: Xem trước đề thi
  const [previewExam, setPreviewExam] = useState<PracticeExamItem | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [previewingFileId, setPreviewingFileId] = useState<string | null>(null);

  // Modal State: Tải lên đề thi PDF/DOCX
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSubject, setUploadSubject] = useState('Toán học');
  const [uploadGrade, setUploadGrade] = useState(() => defaultGrade);
  const [uploadType, setUploadType] = useState<ExamPracticeType>('midterm');
  const [uploadDuration, setUploadDuration] = useState(90);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [answerKeyFile, setAnswerKeyFile] = useState<File | null>(null);
  const [answerKeyText, setAnswerKeyText] = useState('');
  const [rubricText, setRubricText] = useState('');

  // Thông báo phản hồi người dùng
  const [noticeMessage, setNoticeMessage] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (defaultGrade) {
      setUploadGrade(defaultGrade);
    }
  }, [defaultGrade]);

  // Đồng bộ bộ lọc môn theo cấp học và hồ sơ giáo viên
  useEffect(() => {
    if (profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') {
      setSelectedSubject(profile?.subject || '');
    } else {
      setSelectedSubject('all');
    }
  }, [profile?.education_level, profile?.subject]);

  // Nạp dữ liệu mỗi khi cấp học hoặc môn giảng dạy thay đổi
  useEffect(() => {
    loadAllExams();
  }, [profile?.education_level, profile?.subject]);

  // Reset trang về 1 khi đổi bộ lọc hoặc đổi tab
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, selectedGrade, selectedSubject, selectedType, selectedYear, selectedProvince, searchQuery]);

  const loadAllExams = async () => {
    setIsLoading(true);
    setFetchError(null);

    const teacherSubject = profile?.education_level === 'primary' ? undefined : (profile?.subject ?? '');

    // 1. Tải đề giáo viên tự tải lên (LocalStorage)
    const localTeacher = getTeacherUploadedExams(profile?.education_level);
    setTeacherExams(localTeacher);

    // 2. Tải đề mẫu ngoại tuyến (lọc theo cấp học và môn)
    const samples = getCuratedSampleExams(profile?.education_level, teacherSubject);
    setSampleExams(samples);

    // 3. Tải đề chính thức từ Supabase Production (lọc theo cấp học và môn)
    try {
      const result = await fetchPublishedExamsFromSupabase(profile?.education_level, teacherSubject);
      if (result.error) {
        setFetchError(result.error);
        setPublishedExams([]);
      } else {
        setPublishedExams(result.exams);
      }
    } catch (err: any) {
      setFetchError(err.message || 'Không thể kết nối máy chủ Supabase.');
      setPublishedExams([]);
    } finally {
      setIsLoading(false);
    }
  };

  // Tập hợp danh sách đề thi theo tab đang chọn
  const currentTabExams = useMemo(() => {
    switch (activeTab) {
      case 'supabase_bank':
        return publishedExams;
      case 'my_uploads':
        return teacherExams;
      case 'sample_demos':
        return sampleExams;
      case 'all':
      default:
        // Gộp đề phát hành và đề của tôi, không tự ý trộn đề mẫu hardcode vào
        return [...publishedExams, ...teacherExams];
    }
  }, [activeTab, publishedExams, teacherExams, sampleExams]);

  // Lọc danh sách đề thi theo đa tiêu chí (chuẩn hóa so sánh môn học)
  const filteredExams = useMemo(() => {
    return currentTabExams.filter((exam) => {
      if (selectedGrade !== 'all' && exam.grade !== selectedGrade) return false;
      if (selectedSubject !== 'all' && !isMatchingSubject(exam.subject, selectedSubject)) return false;
      if (selectedType !== 'all' && exam.examType !== selectedType) return false;
      if (selectedYear !== 'all' && exam.schoolYear !== selectedYear) return false;
      if (selectedProvince !== 'all' && exam.province && !exam.province.toLowerCase().includes(selectedProvince.toLowerCase())) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = exam.title.toLowerCase().includes(q);
        const matchDesc = exam.description.toLowerCase().includes(q);
        const matchSource = exam.source.toLowerCase().includes(q);
        const matchProvince = exam.province?.toLowerCase().includes(q);
        const matchCode = exam.paperCode?.toLowerCase().includes(q);
        const matchVariant = exam.variantCode?.toLowerCase().includes(q);
        const matchTextbook = exam.textbook?.toLowerCase().includes(q);
        if (!matchTitle && !matchDesc && !matchSource && !matchProvince && !matchCode && !matchVariant && !matchTextbook) return false;
      }
      return true;
    });
  }, [currentTabExams, selectedGrade, selectedSubject, selectedType, selectedYear, selectedProvince, searchQuery]);

  // Phân trang
  const totalPages = Math.ceil(filteredExams.length / ITEMS_PER_PAGE) || 1;
  const paginatedExams = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredExams.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredExams, currentPage]);

  // Xử lý nộp form upload đề của giáo viên
  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadTitle.trim()) {
      alert('Vui lòng nhập tên đề thi!');
      return;
    }
    if (!uploadFile) {
      alert('Vui lòng chọn tệp đề thi (.pdf hoặc .docx)!');
      return;
    }

    const newExam = uploadTeacherExam({
      title: uploadTitle.trim(),
      subject: uploadSubject,
      grade: uploadGrade,
      schoolYear: '2025-2026',
      examType: uploadType,
      durationMinutes: uploadDuration,
      description: `Đề thi do giáo viên tải lên: ${uploadFile.name}`,
      fileName: uploadFile.name,
      answerKeyContent: answerKeyText.trim() || (answerKeyFile ? `Tệp đáp án đính kèm: ${answerKeyFile.name}` : undefined),
      rubricContent: rubricText.trim() || undefined
    });

    setNoticeMessage({
      type: 'success',
      text: `Đã lưu thành công đề thi cá nhân: "${newExam.title}"`
    });

    // Cập nhật lại danh sách cá nhân
    setTeacherExams(getTeacherUploadedExams(profile?.education_level));
    setIsUploadOpen(false);
    setUploadTitle('');
    setUploadFile(null);
    setAnswerKeyFile(null);
    setAnswerKeyText('');
    setRubricText('');
    setActiveTab('my_uploads');
  };

  // Xóa đề thi tải lên của cá nhân
  const handleDeleteExam = (id: string, title: string) => {
    if (confirm(`Xóa đề thi "${title}" khỏi danh sách đề của Thầy/Cô?`)) {
      deletePracticeExam(id);
      setTeacherExams(getTeacherUploadedExams(profile?.education_level));
      setNoticeMessage({
        type: 'success',
        text: `Đã xóa đề thi "${title}"`
      });
    }
  };

  // Xem trước file PDF/Word trực tiếp qua Signed URL
  const handlePreviewAttachedFile = async (file: AttachedExamFile) => {
    setPreviewingFileId(file.id);
    try {
      const result = await previewAttachedExamFile(file);
      if (!result.success && result.error) {
        setNoticeMessage({
          type: 'warning',
          text: result.error
        });
      } else {
        setNoticeMessage({
          type: 'success',
          text: `Đang mở tài liệu: ${file.fileName}`
        });
      }
    } catch (_err) {
      setNoticeMessage({
        type: 'warning',
        text: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${file.storageBucket || 'eduflow-exam-vault'}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
      });
    } finally {
      setPreviewingFileId(null);
    }
  };

  // Tải file đính kèm chính thức từ Supabase Storage
  const handleDownloadAttachedFile = async (file: AttachedExamFile) => {
    setDownloadingFileId(file.id);
    try {
      const result = await downloadAttachedExamFile(file);
      if (!result.success && result.error) {
        setNoticeMessage({
          type: 'warning',
          text: result.error
        });
      } else {
        setNoticeMessage({
          type: 'success',
          text: `Đang tải xuống tệp: ${file.fileName}`
        });
      }
    } catch (_err) {
      setNoticeMessage({
        type: 'warning',
        text: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${file.storageBucket || 'eduflow-exam-vault'}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
      });
    } finally {
      setDownloadingFileId(null);
    }
  };

  // Tải về từ card đề thi
  const handleCardDownload = async (exam: PracticeExamItem) => {
    // Nếu là đề Supabase và có file đính kèm
    if (exam.isFromSupabase && exam.attachedFiles && exam.attachedFiles.length > 0) {
      const primary = exam.attachedFiles.find(f => f.isPrimary) || exam.attachedFiles[0];
      await handleDownloadAttachedFile(primary);
      return;
    }

    // Nếu là đề giáo viên hoặc có danh sách câu hỏi
    try {
      if (exam.questions && exam.questions.length > 0) {
        exportExamToWord({
          id: exam.id,
          title: exam.title,
          subject: exam.subject,
          grade: exam.grade,
          durationMinutes: exam.durationMinutes,
          questionFormat: 'hybrid',
          totalQuestions: exam.totalQuestions,
          totalScore: exam.totalScore,
          variantCode: exam.variantCode || '101',
          questions: exam.questions,
          matrix: [],
          status: 'approved',
          createdAt: exam.createdAt,
          updatedAt: exam.createdAt
        });
      } else {
        const content = `BỘ ĐỀ THI: ${exam.title}\n` +
          `Mã đề: ${exam.paperCode || '---'} | Môn: ${exam.subject} | Khối: ${exam.grade}\n` +
          `Thời gian: ${exam.durationMinutes} phút | Điểm tối đa: ${exam.totalScore}\n` +
          `Nguồn phát hành: ${exam.source}\n` +
          `Tiêu chuẩn: ${exam.curriculumStandard || 'GDPT 2018'}\n\n` +
          `NỘI DUNG VÀ HƯỚNG DẪN:\n${exam.contentSnippet || exam.description}`;
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(exam.paperCode || exam.title).replace(/[\/\\?%*:|"<>]/g, '_')}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
      setNoticeMessage({
        type: 'success',
        text: `Đã xuất tệp đề thi "${exam.title}" thành công.`
      });
    } catch (err: any) {
      setNoticeMessage({
        type: 'error',
        text: `Lỗi khi tải đề thi: ${err.message}`
      });
    }
  };

  return (
    <div className="mx-auto max-w-7xl pb-16 space-y-5 animate-in fade-in duration-150">
      {/* 1. Thanh công cụ ngân hàng đề thi */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <BookOpen className="h-4 w-4 text-primary" />
          <h2 className="text-sm sm:text-base font-bold text-textPrimary">
            Kho đề thi
          </h2>
          {profile?.education_level && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
              {getEducationLevelLabel(profile.education_level)}
            </span>
          )}
        </div>

        {/* Nút hành động chính */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadAllExams}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface hover:bg-slate-50 text-textPrimary text-xs font-semibold shadow-xs transition active:scale-95 disabled:opacity-50"
            title="Đồng bộ lại danh sách đề thi"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin text-primary' : ''}`} />
            <span>Làm mới</span>
          </button>

          <button
            type="button"
            onClick={() => setIsUploadOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-95"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Tải đề PDF/Word</span>
          </button>
        </div>
      </div>

      {/* Thông báo thao tác / cảnh báo lỗi */}
      {noticeMessage && (
        <div className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
          noticeMessage.type === 'success' 
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800' 
            : noticeMessage.type === 'warning'
            ? 'border-amber-200 bg-amber-50 text-amber-900'
            : 'border-red-200 bg-red-50 text-red-800'
        }`}>
          <div className="flex items-center gap-2 leading-relaxed">
            {noticeMessage.type === 'success' && <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />}
            {noticeMessage.type === 'warning' && <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />}
            {noticeMessage.type === 'error' && <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />}
            <span>{noticeMessage.text}</span>
          </div>
          <button 
            type="button" 
            onClick={() => setNoticeMessage(null)} 
            className="text-xs font-bold underline shrink-0 hover:opacity-80"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Báo lỗi kết nối Supabase nếu có */}
      {fetchError && (
        <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>Không thể nạp dữ liệu từ máy chủ Supabase: <strong>{fetchError}</strong></span>
          </div>
          <button 
            type="button" 
            onClick={loadAllExams}
            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] hover:bg-rose-700 shrink-0"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Cảnh báo chưa hoàn tất môn học cho giáo viên THCS/THPT */}
      {(profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') && !profile?.subject?.trim() && (
        <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              Thầy/Cô chưa hoàn tất chọn môn giảng dạy trong Hồ sơ ({getEducationLevelShortLabel(profile.education_level)}). Vui lòng bổ sung môn học trong phần <strong>Cài đặt</strong> để hệ thống tự động lọc đề thi chính xác.
            </span>
          </div>
        </div>
      )}

      {/* 2. Banner Chuyên mục Nổi bật theo cấp học của giáo viên */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Banner Lớp 9 Tuyển sinh 10: Chỉ hiển thị cho THCS (lower_secondary) */}
        {(!profile?.education_level || profile.education_level === 'lower_secondary') && (
          <div 
            onClick={() => {
              setSelectedGrade('9');
              setSelectedType('tuyensinh10');
            }}
            className={`p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between group ${
              selectedGrade === '9' && selectedType === 'tuyensinh10'
                ? 'border-indigo-500 bg-indigo-50/70 shadow-xs'
                : 'border-indigo-200/70 bg-gradient-to-r from-indigo-50/40 via-surface to-surface hover:border-indigo-400'
            }`}
          >
            <div className="space-y-1">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 border border-indigo-200">
                THCS • Lớp 9 • Chuyên mục Tuyển sinh 10
              </span>
              <h3 className="text-sm font-bold text-textPrimary group-hover:text-indigo-700 transition">
                Kho Đề thi Tuyển sinh vào Lớp 10
              </h3>
              <p className="text-[11px] text-textSecondary">
                Đề thi thử & chính thức các Sở GD&ĐT Hà Nội, TP.HCM, Đà Nẵng bám sát cấu trúc thi vào 10 mới.
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 shrink-0 group-hover:scale-105 transition">
              <Award className="h-5 w-5" />
            </div>
          </div>
        )}

        {/* Banner Lớp 12 Tốt nghiệp THPT: Chỉ hiển thị cho THPT (upper_secondary) */}
        {(!profile?.education_level || profile.education_level === 'upper_secondary') && (
          <div 
            onClick={() => {
              setSelectedGrade('12');
              setSelectedType('totnghiepthpt');
            }}
            className={`p-4 rounded-2xl border-2 transition cursor-pointer flex items-center justify-between group ${
              selectedGrade === '12' && selectedType === 'totnghiepthpt'
                ? 'border-rose-500 bg-rose-50/70 shadow-xs'
                : 'border-rose-200/70 bg-gradient-to-r from-rose-50/40 via-surface to-surface hover:border-rose-400'
            }`}
          >
            <div className="space-y-1">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                THPT • Lớp 12 • Chuyên mục Tốt nghiệp THPT
              </span>
              <h3 className="text-sm font-bold text-textPrimary group-hover:text-rose-700 transition">
                Đề thi Tốt nghiệp THPT Chuẩn Cấu trúc mới
              </h3>
              <p className="text-[11px] text-textSecondary">
                Định dạng 3 phần: Trắc nghiệm 4 lựa chọn, Đúng/Sai đa ý và Điền số theo format Bộ GD&ĐT.
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-100 text-rose-700 shrink-0 group-hover:scale-105 transition">
              <Award className="h-5 w-5" />
            </div>
          </div>
        )}

        {/* Banner Chuyên mục Tiểu học: Chỉ hiển thị cho Tiểu học (primary) */}
        {profile?.education_level === 'primary' && (
          <div 
            onClick={() => {
              setSelectedGrade('all');
              setSelectedType('all');
            }}
            className="p-4 rounded-2xl border-2 border-emerald-300 bg-gradient-to-r from-emerald-50/60 via-surface to-surface flex items-center justify-between group cursor-pointer hover:border-emerald-400 transition"
          >
            <div className="space-y-1">
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                Tiểu học • Đề kiểm tra Lớp 1–5
              </span>
              <h3 className="text-sm font-bold text-textPrimary group-hover:text-emerald-700 transition">
                Kho Đề thi Định kỳ Tiểu học Chuẩn GDPT 2018
              </h3>
              <p className="text-[11px] text-textSecondary">
                Đề kiểm tra Giữa kỳ, Cuối kỳ môn Toán, Tiếng Việt bám sát sách Kết nối, Cánh Diều, Chân trời sáng tạo.
              </p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 shrink-0 group-hover:scale-105 transition">
              <Award className="h-5 w-5" />
            </div>
          </div>
        )}
      </div>

      {/* 3. TABS CHỌN NGUỒN DỮ LIỆU ĐỀ THI */}
      <div className="flex items-center gap-2 border-b border-border pb-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('supabase_bank')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
            activeTab === 'supabase_bank'
              ? 'bg-primary text-white shadow-xs'
              : 'bg-surface hover:bg-slate-100 text-textSecondary hover:text-textPrimary border border-border'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Ngân hàng EduFlow (Đã phát hành)</span>
          <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
            activeTab === 'supabase_bank' ? 'bg-white/20 text-white' : 'bg-slate-200 text-textPrimary'
          }`}>
            {publishedExams.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('my_uploads')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
            activeTab === 'my_uploads'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-surface hover:bg-slate-100 text-textSecondary hover:text-textPrimary border border-border'
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Đề của tôi</span>
          <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
            activeTab === 'my_uploads' ? 'bg-white/20 text-white' : 'bg-slate-200 text-textPrimary'
          }`}>
            {teacherExams.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
            activeTab === 'all'
              ? 'bg-slate-800 text-white shadow-xs'
              : 'bg-surface hover:bg-slate-100 text-textSecondary hover:text-textPrimary border border-border'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Tất cả đề</span>
          <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
            activeTab === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 text-textPrimary'
          }`}>
            {publishedExams.length + teacherExams.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sample_demos')}
          className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition whitespace-nowrap ml-auto ${
            activeTab === 'sample_demos'
              ? 'bg-amber-600 text-white shadow-xs'
              : 'bg-surface hover:bg-slate-100 text-amber-700 border border-amber-200'
          }`}
          title="Dữ liệu mẫu tham khảo cấu trúc đề"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Đề mẫu tham khảo</span>
          <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
            activeTab === 'sample_demos' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
          }`}>
            {sampleExams.length}
          </span>
        </button>
      </div>

      {/* 4. Thanh Bộ lọc đa tiêu chí */}
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-primary" />
            <span className="text-xs font-bold text-textPrimary">Bộ lọc tìm kiếm đề thi</span>
          </div>
          {(selectedGrade !== 'all' || selectedSubject !== 'all' || selectedType !== 'all' || selectedYear !== 'all' || selectedProvince !== 'all' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setSelectedGrade('all');
                setSelectedSubject('all');
                setSelectedType('all');
                setSelectedYear('all');
                setSelectedProvince('all');
                setSearchQuery('');
              }}
              className="text-[11px] font-bold text-primary hover:underline"
            >
              Đặt lại bộ lọc
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5 text-xs">
          {/* Lọc Khối Lớp */}
          <div className="min-w-0">
            <label className="text-[10px] font-bold text-textSecondary block mb-1">Khối Lớp</label>
            <select
              value={selectedGrade}
              onChange={(e) => setSelectedGrade(e.target.value)}
              className="w-full h-9.5 px-3 rounded-xl border border-border bg-surface text-xs focus:outline-none focus:border-primary truncate"
            >
              <option value="all">
                Tất cả các lớp {profile?.education_level ? `(${getEducationLevelShortLabel(profile.education_level)})` : '(1 - 12)'}
              </option>
              {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map(g => (
                <option key={g} value={String(g)}>Khối lớp {g}</option>
              ))}
            </select>
          </div>

          {/* Lọc Môn học */}
          <div className="min-w-0">
            <label className="text-[10px] font-bold text-textSecondary block mb-1">Môn học</label>
            {profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary' ? (
              profile?.subject?.trim() ? (
                <select
                  value={selectedSubject}
                  disabled
                  className="w-full h-9.5 px-3 rounded-xl border border-border bg-slate-50 text-xs text-textPrimary cursor-not-allowed font-semibold truncate"
                  title={`Cố định theo môn của Thầy/Cô (${getEducationLevelShortLabel(profile.education_level)})`}
                >
                  <option value={profile.subject}>{profile.subject} (Môn phụ trách)</option>
                </select>
              ) : (
                <select
                  value=""
                  disabled
                  className="w-full h-9.5 px-3 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-800 truncate"
                >
                  <option value="">-- Chưa chọn môn --</option>
                </select>
              )
            ) : profile?.education_level === 'primary' ? (
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="w-full h-9.5 px-3 rounded-xl border border-border bg-surface text-xs focus:outline-none focus:border-primary truncate"
              >
                <option value="all">Tất cả môn học (Tiểu học)</option>
                {getSubjectsForEducationLevel('primary').map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="w-full h-9.5 px-3 rounded-xl border border-border bg-surface text-xs focus:outline-none focus:border-primary truncate"
              >
                <option value="all">Tất cả môn học</option>
                {getSubjectsForEducationLevel(null).map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Lọc Loại kỳ thi */}
          <div className="min-w-0">
            <label className="text-[10px] font-bold text-textSecondary block mb-1">Loại kỳ thi</label>
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full h-9.5 px-3 rounded-xl border border-border bg-surface text-xs focus:outline-none focus:border-primary truncate"
            >
              <option value="all">Tất cả loại kỳ thi</option>
              <option value="15min">Kiểm tra 15 phút</option>
              <option value="midterm">Kiểm tra Giữa kỳ</option>
              <option value="final">Kiểm tra Cuối kỳ</option>
              <option value="tuyensinh10">Tuyển sinh vào 10 (Lớp 9)</option>
              <option value="totnghiepthpt">Tốt nghiệp THPT (Lớp 12)</option>
              <option value="topic">Theo chủ đề</option>
            </select>
          </div>

          {/* Lọc Tỉnh / Đơn vị */}
          <div className="min-w-0">
            <label className="text-[10px] font-bold text-textSecondary block mb-1">Tỉnh / Đơn vị</label>
            <select
              value={selectedProvince}
              onChange={(e) => setSelectedProvince(e.target.value)}
              className="w-full h-9.5 px-3 rounded-xl border border-border bg-surface text-xs focus:outline-none focus:border-primary truncate"
            >
              <option value="all">Tất cả địa phương</option>
              <option value="Hà Nội">Hà Nội</option>
              <option value="TP.HCM">TP. Hồ Chí Minh</option>
              <option value="Đà Nẵng">Đà Nẵng</option>
              <option value="Bộ GD&ĐT">Bộ GD&ĐT</option>
            </select>
          </div>

          {/* Lọc Năm học */}
          <div className="min-w-0">
            <label className="text-[10px] font-bold text-textSecondary block mb-1">Năm học</label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full h-9.5 px-3 rounded-xl border border-border bg-surface text-xs focus:outline-none focus:border-primary truncate"
            >
              <option value="all">Tất cả các năm</option>
              <option value="2025-2026">2025 - 2026</option>
              <option value="2024-2025">2024 - 2025</option>
              <option value="2023-2024">2023 - 2024</option>
            </select>
          </div>

          {/* Ô Tìm kiếm từ khóa */}
          <div className="col-span-1 sm:col-span-2 lg:col-span-1 xl:col-span-1 min-w-0">
            <label className="text-[10px] font-bold text-textSecondary block mb-1">Từ khóa</label>
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-textSecondary pointer-events-none" />
              <input
                type="text"
                placeholder="Tìm mã đề, tên, sở..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-9.5 pl-8 pr-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 5. Danh sách các đề thi */}
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs font-semibold text-textSecondary">
          <span>
            Tìm thấy <strong>{filteredExams.length}</strong> bộ đề phù hợp
            {activeTab === 'supabase_bank' && ' trong Ngân hàng EduFlow'}
            {activeTab === 'my_uploads' && ' trong mục Đề của tôi'}
            {activeTab === 'sample_demos' && ' trong kho Đề mẫu'}
          </span>
          {totalPages > 1 && (
            <span>Trang {currentPage} / {totalPages}</span>
          )}
        </div>

        {/* Trạng thái Loading */}
        {isLoading && (
          <div className="rounded-2xl border border-border bg-surface p-12 text-center space-y-3">
            <RotateCw className="h-8 w-8 text-primary animate-spin mx-auto" />
            <p className="text-xs text-textSecondary">Đang tải danh sách đề thi từ Supabase...</p>
          </div>
        )}

        {/* Trạng thái Trống (Empty State) theo đúng nguyên tắc không giả lập */}
        {!isLoading && filteredExams.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border bg-surface p-12 text-center space-y-3 max-w-2xl mx-auto">
            <BookOpen className="h-10 w-10 text-slate-300 mx-auto" />
            {activeTab === 'supabase_bank' ? (
              <>
                <h3 className="text-sm font-bold text-textPrimary">
                  Chưa có đề thi nào được phát hành cho cấp học này
                </h3>
                <p className="text-xs text-textSecondary leading-relaxed">
                  Quản trị viên EduFlow Bank Admin đang kiểm định và phát hành thêm đề thi cho {getEducationLevelLabel(profile?.education_level)}. Thầy/Cô vui lòng quay lại sau hoặc bấm nút dưới đây để tải lên đề thi riêng của mình.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setIsUploadOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold shadow-xs hover:bg-primary-hover transition"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Tải đề PDF/Word của tôi</span>
                  </button>
                </div>
              </>
            ) : activeTab === 'my_uploads' ? (
              <>
                <h3 className="text-sm font-bold text-textPrimary">
                  Thầy/Cô chưa tải lên đề thi cá nhân nào
                </h3>
                <p className="text-xs text-textSecondary leading-relaxed">
                  Thầy/Cô có thể tải lên tệp đề thi dạng PDF hoặc Word (.docx) kèm đáp án để lưu trữ và sử dụng chấm bài nhanh chóng.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setIsUploadOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-xs hover:bg-emerald-700 transition"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Tải đề PDF/Word ngay</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-sm font-bold text-textPrimary">
                  Không tìm thấy bộ đề phù hợp với bộ lọc hiện tại
                </h3>
                <p className="text-xs text-textSecondary">
                  Thầy/Cô có thể thử đặt lại bộ lọc hoặc chuyển sang các tab nguồn đề khác.
                </p>
              </>
            )}
          </div>
        )}

        {/* Lưới hiển thị danh sách đề thi */}
        {!isLoading && filteredExams.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {paginatedExams.map((exam) => (
              <div
                key={exam.id}
                className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs hover:border-primary/50 hover:shadow-md transition flex flex-col justify-between space-y-3.5 group"
              >
                <div className="space-y-2.5">
                  {/* Nhãn nguồn gốc & Khối lớp */}
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-primary-light text-primary border border-primary/20">
                        Khối {exam.grade} • {exam.subject}
                      </span>

                      {/* Phân biệt rõ ràng nguồn gốc đề thi */}
                      {exam.isFromSupabase && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3 text-blue-600" />
                          <span>Ngân hàng EduFlow</span>
                        </span>
                      )}

                      {exam.isUploadedByTeacher && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Đề của tôi
                        </span>
                      )}

                      {exam.isDemoSample && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                          Đề mẫu tham khảo
                        </span>
                      )}

                      {exam.examType === 'tuyensinh10' && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                          Tuyển sinh 10
                        </span>
                      )}

                      {exam.examType === 'totnghiepthpt' && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                          Tốt nghiệp THPT
                        </span>
                      )}
                    </div>

                    <span className="text-[10px] text-textSecondary font-mono shrink-0">
                      {exam.schoolYear}
                    </span>
                  </div>

                  {/* Mã đề thi nếu có */}
                  {exam.paperCode && (
                    <div className="text-[10px] font-mono text-textSecondary">
                      Mã đề: <strong className="text-primary">{exam.paperCode}</strong>
                    </div>
                  )}

                  {/* Tiêu đề & mô tả */}
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-textPrimary group-hover:text-primary transition line-clamp-2 leading-snug">
                      {exam.title}
                    </h3>
                    <p className="text-[11px] text-textSecondary mt-1 line-clamp-2 leading-relaxed">
                      {exam.description}
                    </p>
                  </div>

                  {/* Thông tin cấu trúc: Thời gian, câu hỏi, điểm */}
                  <div className="flex items-center gap-3 text-[11px] text-textSecondary pt-1 border-t border-slate-100">
                    <span>⏱ {exam.durationMinutes} phút</span>
                    <span>📝 {exam.totalQuestions} câu</span>
                    <span>🎯 Thang {exam.totalScore}đ</span>
                  </div>

                  {/* Bộ sách & Tiêu chuẩn nếu có */}
                  {(exam.curriculumStandard || exam.textbook) && (
                    <div className="text-[10px] text-slate-500">
                      <span>{exam.curriculumStandard || 'GDPT 2018'}</span>
                      {exam.textbook && <span> • Bộ sách: <strong>{exam.textbook}</strong></span>}
                    </div>
                  )}

                  {/* Tệp đính kèm có sẵn */}
                  {exam.attachedFiles && exam.attachedFiles.length > 0 && (
                    <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                      <div className="text-[10px] font-bold text-textSecondary flex items-center justify-between">
                        <span>Tệp đính kèm ({exam.attachedFiles.length}):</span>
                        <span className="text-[9px] text-primary">PDF / Word</span>
                      </div>
                      <div className="space-y-0.5">
                        {exam.attachedFiles.slice(0, 2).map(f => (
                          <div key={f.id} className="text-[10px] text-slate-600 truncate flex items-center gap-1">
                            <FileText className="h-3 w-3 text-slate-400 shrink-0" />
                            <span className="truncate">{f.fileName}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 text-[10px] text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span className="truncate">Nguồn: <strong>{exam.source}</strong></span>
                  </div>
                </div>

                {/* Các nút hành động trên mỗi card đề thi */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewExam(exam)}
                      className="flex-1 py-1.5 px-2.5 rounded-xl border border-border hover:bg-slate-50 text-xs font-bold text-textPrimary flex items-center justify-center gap-1 transition"
                    >
                      <Eye className="h-3.5 w-3.5 text-primary" />
                      <span>Xem chi tiết</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCardDownload(exam)}
                      className="py-1.5 px-3 rounded-xl border border-border hover:bg-slate-50 text-xs font-bold text-textSecondary hover:text-textPrimary flex items-center justify-center gap-1 transition"
                      title="Tải về máy tính"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Tải về</span>
                    </button>

                    {exam.isUploadedByTeacher && (
                      <button
                        type="button"
                        onClick={() => handleDeleteExam(exam.id, exam.title)}
                        className="p-1.5 rounded-xl border border-border hover:bg-red-50 text-slate-400 hover:text-red-600 transition"
                        title="Xóa đề này"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* NÚT LIÊN KẾT CHẤM BÀI BẰNG ĐỀ NÀY */}
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectExamForGrading) {
                        onSelectExamForGrading(exam);
                      } else if (onNavigate) {
                        onNavigate('grading');
                      }
                    }}
                    className="w-full py-1.5 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 transition"
                  >
                    <Award className="h-3.5 w-3.5 text-emerald-700" />
                    <span>Dùng đề này để Chấm bài cho lớp</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 6. Phân trang */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-4">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              className="p-2 rounded-xl border border-border bg-surface text-textSecondary hover:text-textPrimary disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                onClick={() => setCurrentPage(pageNum)}
                className={`h-8 w-8 rounded-xl text-xs font-bold transition ${
                  currentPage === pageNum
                    ? 'bg-primary text-white shadow-xs'
                    : 'border border-border bg-surface text-textSecondary hover:text-textPrimary'
                }`}
              >
                {pageNum}
              </button>
            ))}

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              className="p-2 rounded-xl border border-border bg-surface text-textSecondary hover:text-textPrimary disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* ==================== MODAL 1: XEM TRƯỚC VÀ TẢI TỆP CHI TIẾT ==================== */}
      {previewExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl border border-border bg-surface p-6 shadow-xl flex flex-col justify-between space-y-4">
            {/* Tiêu đề modal */}
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-primary-light text-primary">
                    Khối {previewExam.grade} • Môn {previewExam.subject}
                  </span>
                  {previewExam.paperCode && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                      Mã: {previewExam.paperCode}
                    </span>
                  )}
                  {previewExam.isFromSupabase && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                      Ngân hàng EduFlow (Đã phát hành)
                    </span>
                  )}
                  {previewExam.isUploadedByTeacher && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Đề của tôi
                    </span>
                  )}
                </div>
                <h3 className="text-base font-bold text-textPrimary leading-snug">{previewExam.title}</h3>
                <p className="text-xs text-textSecondary">
                  Nguồn: <strong>{previewExam.source}</strong> {previewExam.province ? `(${previewExam.province})` : ''} • Năm học: {previewExam.schoolYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewExam(null)}
                className="text-xs text-textSecondary hover:text-textPrimary px-2 py-1"
              >
                ✕ Đóng
              </button>
            </div>

            {/* Nội dung chi tiết */}
            <div className="flex-1 overflow-y-auto space-y-4 text-xs pr-2">
              {/* Thông số kỹ thuật của đề */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
                <div>
                  <span className="text-textSecondary block text-[10px]">Thời gian làm bài:</span>
                  <strong className="text-textPrimary">{previewExam.durationMinutes} phút</strong>
                </div>
                <div>
                  <span className="text-textSecondary block text-[10px]">Số lượng câu hỏi:</span>
                  <strong className="text-textPrimary">{previewExam.totalQuestions} câu</strong>
                </div>
                <div>
                  <span className="text-textSecondary block text-[10px]">Thang điểm chuẩn:</span>
                  <strong className="text-textPrimary">{previewExam.totalScore} điểm</strong>
                </div>
                <div>
                  <span className="text-textSecondary block text-[10px]">Chương trình:</span>
                  <strong className="text-textPrimary">{previewExam.curriculumStandard || 'GDPT 2018'}</strong>
                </div>
              </div>

              {/* TỆP ĐÍNH KÈM CHÍNH THỨC TỪ SUPABASE STORAGE */}
              {previewExam.attachedFiles && previewExam.attachedFiles.length > 0 && (
                <div className="space-y-2 p-3.5 rounded-xl border border-blue-200 bg-blue-50/50">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-xs text-blue-900 flex items-center gap-1.5">
                      <FileCheck2 className="h-4 w-4 text-primary" />
                      <span>Tệp đính kèm chính thức từ hệ thống lưu trữ:</span>
                    </h4>
                    <span className="text-[10px] text-blue-700 font-medium">
                      {previewExam.attachedFiles.length} tệp sẵn sàng
                    </span>
                  </div>

                  <div className="space-y-2 pt-1">
                    {previewExam.attachedFiles.map((file) => (
                      <div 
                        key={file.id}
                        className="p-2.5 rounded-xl bg-white border border-blue-200 flex items-center justify-between gap-3 shadow-2xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`p-1.5 rounded-lg shrink-0 ${
                            file.fileFormat === 'pdf' ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'
                          }`}>
                            <FileText className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-bold text-xs text-textPrimary truncate">{file.fileName}</p>
                            <p className="text-[10px] text-textSecondary flex items-center gap-2">
                              <span className="uppercase font-semibold">{file.fileFormat}</span>
                              {file.fileType === 'exam_paper' && <span className="text-blue-700 font-semibold">• Đề thi chính thức</span>}
                              {file.fileType === 'answer_key' && <span className="text-emerald-700 font-semibold">• Đáp án & Lời giải</span>}
                              {file.fileType === 'rubric' && <span className="text-purple-700 font-semibold">• Ma trận & Barem</span>}
                              {file.fileSizeBytes ? `• ${(file.fileSizeBytes / 1024).toFixed(1)} KB` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={previewingFileId === file.id || downloadingFileId === file.id}
                            onClick={() => handlePreviewAttachedFile(file)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-300 bg-white hover:bg-blue-50 text-blue-700 text-[11px] font-bold shadow-2xs transition disabled:opacity-50"
                            title="Xem trước tài liệu trực tiếp"
                          >
                            {previewingFileId === file.id ? (
                              <RotateCw className="h-3 w-3 animate-spin text-blue-600" />
                            ) : (
                              <Eye className="h-3 w-3 text-blue-600" />
                            )}
                            <span>Xem trước</span>
                          </button>

                          <button
                            type="button"
                            disabled={previewingFileId === file.id || downloadingFileId === file.id}
                            onClick={() => handleDownloadAttachedFile(file)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-[11px] font-bold shadow-xs transition disabled:opacity-50"
                            title="Tải tệp này về máy tính"
                          >
                            {downloadingFileId === file.id ? (
                              <RotateCw className="h-3 w-3 animate-spin" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                            <span>Tải tệp</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Trích lược nội dung & Barem nếu có */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <h4 className="font-bold text-textPrimary text-xs flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-primary" />
                  <span>Trích lược thông tin và cấu trúc đề</span>
                </h4>
                <div className="font-mono text-slate-700 leading-relaxed whitespace-pre-wrap text-[11px]">
                  {previewExam.contentSnippet || previewExam.description}
                </div>
              </div>

              {/* Danh sách câu hỏi chi tiết nếu có */}
              {previewExam.questions && previewExam.questions.length > 0 && (
                <div className="space-y-3">
                  <h4 className="font-bold text-textPrimary text-xs">Các câu hỏi mẫu trong bộ đề:</h4>
                  {previewExam.questions.map((q, idx) => (
                    <div key={q.id || idx} className="p-3 rounded-xl border border-border bg-surface space-y-2">
                      <div className="flex items-center justify-between font-bold text-textPrimary">
                        <span>Câu {idx + 1} ({q.points || 1.0} điểm)</span>
                        <span className="text-[10px] font-normal px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {q.type === 'mcq' ? 'Trắc nghiệm 4 lựa chọn' : q.type === 'true_false' ? 'Đúng/Sai đa ý' : 'Tự luận'}
                        </span>
                      </div>
                      <p className="text-slate-800 font-medium">{q.questionText}</p>
                      {q.options && q.options.length > 0 && (
                        <div className="grid grid-cols-2 gap-2 pl-2 text-[11px] text-slate-700">
                          {q.options.map((opt, i) => (
                            <div key={i} className={opt.startsWith(q.correctAnswer) ? 'font-bold text-emerald-700' : ''}>
                              {opt}
                            </div>
                          ))}
                        </div>
                      )}
                      {q.solutionExplanation && (
                        <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200 text-emerald-900 text-[11px]">
                          <strong>Đáp án & Lời giải:</strong> {q.solutionExplanation}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Chân modal xem trước */}
            <div className="flex items-center justify-between pt-3 border-t border-border gap-2">
              <button
                type="button"
                onClick={() => handleCardDownload(previewExam)}
                className="px-4 py-2 rounded-xl border border-border hover:bg-slate-50 text-xs font-bold text-textPrimary flex items-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Tải tệp đề</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onSelectExamForGrading) {
                    onSelectExamForGrading(previewExam);
                  } else if (onNavigate) {
                    onNavigate('grading');
                  }
                  setPreviewExam(null);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Award className="h-3.5 w-3.5" />
                <span>Dùng đề này để Chấm điểm ngay</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL 2: TẢI LÊN ĐỀ THI CỦA GIÁO VIÊN ==================== */}
      {isUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-xl space-y-4">
            <div className="border-b border-border pb-3">
              <h3 className="text-base font-bold text-textPrimary">Tải lên Đề thi của Giáo viên</h3>
              <p className="text-xs text-textSecondary mt-0.5">Tải tệp Word (.docx) hoặc PDF kèm đáp án để lưu trữ và chấm bài</p>
            </div>

            <form onSubmit={handleUploadSubmit} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-textPrimary">Tiêu đề đề thi *</label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Đề khảo sát Toán 9 - Kỳ thi vào 10 năm 2026..."
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="font-bold text-textPrimary">Khối lớp</label>
                  <select
                    value={uploadGrade}
                    onChange={(e) => setUploadGrade(e.target.value)}
                    className="w-full p-2 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-semibold"
                  >
                    {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map(g => (
                      <option key={g} value={String(g)}>Khối {g}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-textPrimary">Môn học</label>
                  <input
                    type="text"
                    value={uploadSubject}
                    onChange={(e) => setUploadSubject(e.target.value)}
                    className="w-full p-2 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-textPrimary">Thời gian (phút)</label>
                  <input
                    type="number"
                    value={uploadDuration}
                    onChange={(e) => setUploadDuration(Number(e.target.value))}
                    className="w-full p-2 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-textPrimary">Loại kỳ thi</label>
                <select
                  value={uploadType}
                  onChange={(e) => setUploadType(e.target.value as ExamPracticeType)}
                  className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
                >
                  <option value="midterm">Đề kiểm tra Giữa học kỳ</option>
                  <option value="final">Đề kiểm tra Cuối học kỳ</option>
                  <option value="tuyensinh10">Đề thi Tuyển sinh vào Lớp 10</option>
                  <option value="totnghiepthpt">Đề thi Tốt nghiệp THPT</option>
                  <option value="15min">Đề kiểm tra 15 phút</option>
                  <option value="topic">Đề kiểm tra theo chủ đề</option>
                </select>
              </div>

              {/* Tệp đề thi */}
              <div className="space-y-1">
                <label className="font-bold text-textPrimary">Chọn tệp đề thi (.pdf, .docx, .doc) *</label>
                <input
                  type="file"
                  required
                  accept=".pdf,.docx,.doc"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="w-full p-2 rounded-xl border border-border text-xs file:mr-3 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-primary-light file:text-primary hover:file:bg-primary/20"
                />
              </div>

              {/* Tệp đáp án hoặc nội dung đáp án */}
              <div className="space-y-1">
                <label className="font-bold text-textPrimary">Đáp án & Barem chấm điểm (Tùy chọn):</label>
                <textarea
                  rows={3}
                  placeholder="Dán nội dung đáp án và barem điểm tại đây, hoặc để trống..."
                  value={answerKeyText}
                  onChange={(e) => setAnswerKeyText(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsUploadOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-slate-50 font-semibold text-textSecondary"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold"
                >
                  Lưu vào Đề của tôi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
