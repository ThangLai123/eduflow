import React, { useState, useEffect } from 'react';
import { 
  Plus, 
  Upload, 
  Search, 
  CheckCircle2, 
  AlertTriangle, 
  Trash2, 
  Edit3, 
  Check, 
  X, 
  FolderOpen, 
  RefreshCw, 
  ShieldCheck, 
  Copy, 
  Eye, 
  Sparkles, 
  Database, 
  User as UserIcon, 
  ChevronLeft, 
  ChevronRight,
  Award
} from 'lucide-react';
import type { 
  QuestionBankItem, 
  QuestionBankFilter, 
  QuestionImportPreviewItem, 
  CognitiveLevel, 
  QuestionType 
} from '../types';
import { useAuth } from '../context/AuthContext';
import { 
  fetchSharedQuestions, 
  fetchPersonalQuestions, 
  createPersonalQuestion, 
  updatePersonalQuestion, 
  deletePersonalQuestion, 
  duplicateSharedQuestionToPersonal, 
  fetchAvailableTaxonomy, 
  type BankTaxonomy 
} from '../services/sharedQuestionBankService';
import { batchImportQuestionsToBank } from '../services/questionBankService';
import { 
  parseQuestionsFromExcel, 
  parseQuestionsFromDocument 
} from '../utils/questionBankImporter';
import { QuestionPreviewModal } from './QuestionPreviewModal';
import { 
  getGradesForEducationLevel, 
  getDefaultGradeForLevel, 
  getEducationLevelLabel, 
  getEducationLevelShortLabel 
} from '../utils/educationLevelHelper';
import { getSubjectsForEducationLevel } from '../utils/subjectHelper';

export const QuestionBankManager: React.FC = () => {
  const { user, profile } = useAuth();
  const allowedGrades = getGradesForEducationLevel(profile?.education_level);
  const defaultGrade = getDefaultGradeForLevel(profile?.education_level);

  // Nguồn câu hỏi: 'shared' (Ngân hàng EduFlow dùng chung) | 'personal' (Ngân hàng cá nhân giáo viên)
  const [bankSource, setBankSource] = useState<'shared' | 'personal'>('shared');

  // Danh sách câu hỏi, phân trang và trạng thái tải
  const [questions, setQuestions] = useState<QuestionBankItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 10;
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Bộ lọc nâng cao
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [filterGrade, setFilterGrade] = useState<string>('all');
  const [filterChapter, setFilterChapter] = useState<string>('all');
  const [filterTopic, setFilterTopic] = useState<string>('all');
  const [filterLevel, setFilterLevel] = useState<CognitiveLevel | 'all'>('all');
  const [filterType, setFilterType] = useState<QuestionType | 'all'>('all');
  const [filterCurriculum, setFilterCurriculum] = useState<string>('all');
  const [filterTextbook, setFilterTextbook] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'approved' | 'pending'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Danh mục thực tế từ Database để xây dựng dropdown động
  const [taxonomy, setTaxonomy] = useState<BankTaxonomy | null>(null);

  // Modal Xem trước câu hỏi (Chế độ Học sinh vs Giáo viên)
  const [previewItem, setPreviewItem] = useState<QuestionBankItem | null>(null);

  // Modal Thêm / Sửa thủ công câu hỏi cá nhân
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [editingItem, setEditingItem] = useState<Partial<QuestionBankItem> | null>(null);

  // Modal Import File (Excel / Word / PDF) vào kho cá nhân
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [isParsingImport, setIsParsingImport] = useState<boolean>(false);
  const [importPreviewList, setImportPreviewList] = useState<QuestionImportPreviewItem[]>([]);
  const [importDefaultMeta, setImportDefaultMeta] = useState<{ subject: string; grade: string; topic: string; lesson: string }>({
    subject: 'Toán học',
    grade: defaultGrade,
    topic: 'Số nguyên',
    lesson: 'Phép cộng và phép trừ số nguyên'
  });

  // Tự động đồng bộ khối lớp và môn giảng dạy khi giáo viên đổi cấp học trong Cài đặt
  useEffect(() => {
    setImportDefaultMeta(prev => ({
      ...prev,
      grade: defaultGrade
    }));
    if (filterGrade !== 'all' && !allowedGrades.includes(filterGrade)) {
      setFilterGrade('all');
    }

    if (profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') {
      setFilterSubject(profile?.subject || '');
    } else {
      setFilterSubject('all');
    }
  }, [profile?.education_level, profile?.subject, defaultGrade]);

  // Tải danh mục thực tế từ Database
  useEffect(() => {
    loadTaxonomy();
  }, [filterSubject, filterGrade, profile?.education_level]);

  const loadTaxonomy = async () => {
    try {
      const tax = await fetchAvailableTaxonomy(filterSubject, filterGrade, profile?.education_level);
      setTaxonomy(tax);
    } catch (_err) {
      // fallback
    }
  };

  // Tải danh sách câu hỏi theo nguồn đã chọn (Dùng chung hoặc Cá nhân)
  const loadQuestions = async () => {
    setIsLoading(true);
    setActionMessage(null);

    const filter: QuestionBankFilter = {
      subject: filterSubject,
      teacherSubject: profile?.education_level === 'primary' ? undefined : (profile?.subject ?? ''),
      grade: filterGrade,
      educationLevel: profile?.education_level || undefined,
      allowedGrades: allowedGrades.length > 0 ? allowedGrades : undefined,
      chapter: filterChapter !== 'all' ? filterChapter : undefined,
      topic: filterTopic !== 'all' ? filterTopic : undefined,
      level: filterLevel,
      questionType: filterType,
      curriculumStandard: filterCurriculum !== 'all' ? filterCurriculum : undefined,
      textbook: filterTextbook !== 'all' ? filterTextbook : undefined,
      status: bankSource === 'personal' ? filterStatus : undefined,
      searchQuery: searchQuery.trim() || undefined,
      page: currentPage,
      pageSize,
    };

    try {
      if (bankSource === 'shared') {
        // Truy vấn ngân hàng dùng chung (thỏa mãn 4 điều kiện cốt lõi)
        const res = await fetchSharedQuestions(filter);
        setQuestions(res.items);
        setTotalCount(res.totalCount);
        setTotalPages(res.totalPages);
      } else {
        // Truy vấn ngân hàng cá nhân giáo viên
        const res = await fetchPersonalQuestions(user, filter);
        setQuestions(res.items);
        setTotalCount(res.totalCount);
        setTotalPages(res.totalPages);
      }
    } catch (err: any) {
      setActionMessage({ 
        type: 'error', 
        text: `Không thể tải câu hỏi từ ngân hàng: ${err.message}` 
      });
      setQuestions([]);
      setTotalCount(0);
      setTotalPages(1);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadQuestions();
  }, [
    bankSource, 
    filterSubject, 
    filterGrade, 
    filterChapter, 
    filterTopic, 
    filterLevel, 
    filterType, 
    filterCurriculum, 
    filterTextbook, 
    filterStatus, 
    currentPage, 
    user,
    profile?.education_level
  ]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCurrentPage(1);
    loadQuestions();
  };

  const handleResetFilters = () => {
    setFilterSubject('all');
    setFilterGrade('all');
    setFilterChapter('all');
    setFilterTopic('all');
    setFilterLevel('all');
    setFilterType('all');
    setFilterCurriculum('all');
    setFilterTextbook('all');
    setFilterStatus('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  // Thao tác xóa câu hỏi cá nhân
  const handleDeletePersonal = async (item: QuestionBankItem) => {
    if (item.isShared) {
      alert('Bạn không có quyền xóa câu hỏi dùng chung của hệ thống EduFlow.');
      return;
    }
    if (confirm(`Bạn có chắc muốn xóa câu hỏi: "${item.questionText.slice(0, 50)}..." khỏi kho cá nhân?`)) {
      try {
        await deletePersonalQuestion(item.id, user);
        setActionMessage({ type: 'success', text: 'Đã xóa câu hỏi khỏi kho cá nhân thành công.' });
        loadQuestions();
      } catch (err: any) {
        setActionMessage({ type: 'error', text: err.message });
      }
    }
  };

  // Thao tác chuyển đổi trạng thái duyệt (chỉ cho kho cá nhân)
  const handleTogglePersonalStatus = async (item: QuestionBankItem) => {
    if (item.isShared) {
      alert('Câu hỏi dùng chung do EduFlow Bank Admin kiểm duyệt, giáo viên không thể thay đổi trạng thái.');
      return;
    }
    const newStatus = item.status === 'approved' ? 'pending' : 'approved';
    try {
      await updatePersonalQuestion(item.id, { status: newStatus }, user);
      setActionMessage({ 
        type: 'success', 
        text: newStatus === 'approved' 
          ? 'Đã duyệt câu hỏi đưa vào kho cá nhân sẵn sàng tạo đề.' 
          : 'Đã chuyển câu hỏi về trạng thái Chờ duyệt.' 
      });
      loadQuestions();
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message });
    }
  };

  // Tạo bản sao từ câu hỏi dùng chung vào kho cá nhân
  const handleDuplicateToPersonal = async (sharedItem: QuestionBankItem) => {
    try {
      const copied = await duplicateSharedQuestionToPersonal(sharedItem, user);
      setActionMessage({ 
        type: 'success', 
        text: `Đã tạo bản sao câu hỏi "${copied.questionText.slice(0, 45)}..." vào kho cá nhân của bạn. Thầy/Cô có thể chỉnh sửa tự do.` 
      });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: `Không thể tạo bản sao: ${err.message}` });
    }
  };

  // Mở modal thêm mới câu hỏi cá nhân thủ công
  const openCreateModal = () => {
    setEditingItem({
      subject: filterSubject !== 'all' ? filterSubject : 'Toán học',
      grade: filterGrade !== 'all' && allowedGrades.includes(filterGrade) ? filterGrade : defaultGrade,
      chapter: '',
      topic: 'Chủ đề chung',
      lesson: 'Bài học chung',
      curriculumStandard: 'GDPT 2018',
      textbook: 'Chung',
      questionType: 'mcq',
      level: 'recognition',
      questionText: '',
      options: ['A. ', 'B. ', 'C. ', 'D. '],
      subQuestions: [
        { id: 'sub_1', statement: 'a) Mệnh đề 1', correctAnswer: 'Đúng', points: 0.25 },
        { id: 'sub_2', statement: 'b) Mệnh đề 2', correctAnswer: 'Sai', points: 0.25 },
      ],
      correctAnswer: 'A',
      solutionExplanation: '',
      points: 1.0,
      source: 'Giáo viên tự biên soạn',
      status: 'approved',
      isVerified: false,
      isShared: false
    });
    setIsEditModalOpen(true);
  };

  // Mở modal sửa câu hỏi cá nhân
  const openEditModal = (item: QuestionBankItem) => {
    if (item.isShared) {
      alert('Đây là câu hỏi dùng chung do Admin quản lý. Để chỉnh sửa theo ý mình, vui lòng nhấn "Tạo bản sao riêng".');
      return;
    }
    setEditingItem({ ...item });
    setIsEditModalOpen(true);
  };

  // Lưu chỉnh sửa / thêm mới câu hỏi cá nhân
  const handleSaveEditItem = async () => {
    if (!editingItem || !editingItem.questionText?.trim()) {
      alert('Vui lòng nhập nội dung câu hỏi.');
      return;
    }

    try {
      if (editingItem.id) {
        await updatePersonalQuestion(editingItem.id, editingItem, user);
        setActionMessage({ type: 'success', text: 'Cập nhật câu hỏi cá nhân thành công.' });
      } else {
        await createPersonalQuestion(editingItem as any, user);
        setActionMessage({ type: 'success', text: 'Thêm câu hỏi mới vào kho cá nhân thành công.' });
      }
      setIsEditModalOpen(false);
      setEditingItem(null);
      loadQuestions();
    } catch (err: any) {
      alert(`Lỗi lưu câu hỏi: ${err.message}`);
    }
  };

  // Xử lý tệp import (Excel / Word / PDF)
  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFile(file);
    setIsParsingImport(true);
    setImportPreviewList([]);

    try {
      const ext = file.name.split('.').pop()?.toLowerCase();
      let parsed: QuestionImportPreviewItem[] = [];

      if (ext === 'xlsx' || ext === 'xls') {
        parsed = await parseQuestionsFromExcel(file, importDefaultMeta, questions);
      } else if (ext === 'docx' || ext === 'pdf' || ext === 'txt') {
        parsed = await parseQuestionsFromDocument(file, importDefaultMeta, questions);
      } else {
        alert('Định dạng tệp không được hỗ trợ. Vui lòng chọn file .xlsx, .docx hoặc .pdf.');
        setIsParsingImport(false);
        return;
      }

      setImportPreviewList(parsed);
      if (parsed.length === 0) {
        setActionMessage({ type: 'error', text: 'Không tìm thấy câu hỏi nào trong tệp vừa tải.' });
      }
    } catch (err: any) {
      alert(`Lỗi đọc tệp: ${err.message}`);
    } finally {
      setIsParsingImport(false);
    }
  };

  // Xác nhận lưu hàng loạt các câu hỏi từ danh sách xem trước
  const handleConfirmBatchImport = async () => {
    const validItems = importPreviewList.filter((item) => item.isValid);
    if (validItems.length === 0) {
      alert('Không có câu hỏi hợp lệ nào để lưu. Vui lòng kiểm tra các cảnh báo lỗi.');
      return;
    }

    setIsParsingImport(true);
    try {
      const result = await batchImportQuestionsToBank(validItems, user);
      setActionMessage({
        type: 'success',
        text: `Đã nhập thành công ${result.successCount} câu hỏi vào ngân hàng cá nhân! (${result.failedCount} câu bỏ qua do lỗi).`
      });
      setIsImportModalOpen(false);
      setImportFile(null);
      setImportPreviewList([]);
      loadQuestions();
    } catch (err: any) {
      alert(`Lỗi lưu câu hỏi: ${err.message}`);
    } finally {
      setIsParsingImport(false);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* 1. Header & Chuyển đổi hai nguồn: Dùng chung VS Cá nhân */}
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Database className="h-4 w-4 text-primary" />
            <h2 className="text-sm sm:text-base font-bold text-textPrimary">
              Ngân hàng câu hỏi
            </h2>
            {profile?.education_level && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/20">
                {getEducationLevelLabel(profile.education_level)}
              </span>
            )}
          </div>

          {/* Nút hành động cho kho cá nhân */}
          {bankSource === 'personal' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="h-9 px-3 rounded-lg border border-primary/30 bg-primary-light text-primary hover:bg-primary hover:text-white text-xs font-semibold transition flex items-center gap-1.5 active:scale-95"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import File (.xlsx, .docx, .pdf)</span>
              </button>

              <button
                type="button"
                onClick={openCreateModal}
                className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-xs transition flex items-center gap-1.5 active:scale-95"
              >
                <Plus className="h-4 w-4" />
                <span>Thêm câu hỏi cá nhân</span>
              </button>
            </div>
          )}
        </div>

        {/* 2 Tabs chuyển đổi hai nguồn theo Section IV */}
        <div className="flex border-b border-border bg-slate-50/70 rounded-xl p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setBankSource('shared');
              setCurrentPage(1);
            }}
            className={`flex-1 py-2.5 px-4 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
              bankSource === 'shared'
                ? 'bg-surface text-primary shadow-xs border border-border'
                : 'text-textSecondary hover:text-textPrimary hover:bg-slate-100/60'
            }`}
          >
            <Database className="h-4 w-4 text-primary" />
            <span>1. Ngân hàng câu hỏi dùng chung (EduFlow Bank Admin)</span>
            <span className="px-2 py-0.2 rounded-full text-[10px] bg-emerald-100 text-emerald-800 font-extrabold">
              Đã công bố
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBankSource('personal');
              setCurrentPage(1);
            }}
            className={`flex-1 py-2.5 px-4 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
              bankSource === 'personal'
                ? 'bg-surface text-primary shadow-xs border border-border'
                : 'text-textSecondary hover:text-textPrimary hover:bg-slate-100/60'
            }`}
          >
            <UserIcon className="h-4 w-4 text-primary" />
            <span>2. Ngân hàng câu hỏi cá nhân (Giáo viên tự tạo)</span>
            <span className="px-2 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-800 font-extrabold">
              Riêng tư
            </span>
          </button>
        </div>

        {/* Lời nhắc bảo vệ quyền hạn theo nguồn */}
        <div className="text-xs text-textSecondary bg-slate-50 p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {bankSource === 'shared' ? (
              <>
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>Ngân hàng dùng chung:</strong> Câu hỏi do EduFlow Bank Admin kiểm duyệt và công bố. Thầy/Cô có toàn quyền xem trước, đưa vào đề thi hoặc bấm <em>"Tạo bản sao riêng"</em> để chỉnh sửa.
                </span>
              </>
            ) : (
              <>
                <UserIcon className="h-4 w-4 text-primary shrink-0" />
                <span>
                  <strong>Ngân hàng cá nhân:</strong> Thầy/Cô có toàn quyền Thêm, Sửa, Xóa, Bật/Tắt duyệt và Import câu hỏi riêng của mình.
                </span>
              </>
            )}
          </div>
          <span className="text-[11px] font-semibold text-textPrimary">
            Tổng cộng: <strong>{totalCount}</strong> câu khả dụng
          </span>
        </div>

        {/* Cảnh báo chưa hoàn tất môn học cho giáo viên THCS/THPT */}
        {(profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') && !profile?.subject?.trim() && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-center gap-2 animate-in fade-in">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              Thầy/Cô chưa hoàn tất chọn môn giảng dạy trong Hồ sơ ({getEducationLevelShortLabel(profile.education_level)}). Vui lòng bổ sung môn học trong phần <strong>Cài đặt</strong> để hệ thống tự động lọc câu hỏi đúng môn.
            </span>
          </div>
        )}

        {/* Thông báo thao tác */}
        {actionMessage && (
          <div
            className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 animate-in fade-in ${
              actionMessage.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionMessage.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
              )}
              <span>{actionMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionMessage(null)}
              className="text-xs font-semibold px-2 py-0.5 rounded hover:bg-white/50"
            >
              Đóng
            </button>
          </div>
        )}
      </div>

      {/* 2. Thanh tìm kiếm và bộ lọc đầy đủ 10 tiêu chí theo Section IV */}
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-xs space-y-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary" />
            <input
              type="text"
              placeholder="Tìm kiếm nội dung câu hỏi, chủ đề, bài học, từ khóa..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary placeholder:text-textSecondary/60 focus:border-primary focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-2xs transition"
          >
            Tìm kiếm
          </button>
          <button
            type="button"
            onClick={handleResetFilters}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-textSecondary text-xs font-medium transition"
          >
            Đặt lại bộ lọc
          </button>
        </form>

        {/* Hàng bộ lọc: Môn, Lớp, Mức độ, Dạng câu, Chương/Chủ đề, Bộ sách */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-1 text-xs">
          {/* Lọc Khối lớp */}
          <div>
            <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Khối lớp</label>
            <select
              value={filterGrade}
              onChange={(e) => {
                setFilterGrade(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
            >
              <option value="all">Tất cả lớp ({profile?.education_level ? getEducationLevelShortLabel(profile.education_level) : '1–12'})</option>
              {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map((g) => (
                <option key={g} value={String(g)}>Lớp {g}</option>
              ))}
            </select>
          </div>

          {/* Lọc Môn học */}
          <div>
            <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Môn học</label>
            {profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary' ? (
              profile?.subject?.trim() ? (
                <select
                  value={filterSubject}
                  disabled
                  className="w-full h-8 rounded-lg border border-border bg-slate-50 px-2 text-xs text-textPrimary cursor-not-allowed font-semibold"
                  title={`Cố định theo môn của Thầy/Cô (${getEducationLevelShortLabel(profile.education_level)})`}
                >
                  <option value={profile.subject}>{profile.subject} (Môn phụ trách)</option>
                </select>
              ) : (
                <select
                  value=""
                  disabled
                  className="w-full h-8 rounded-lg border border-amber-300 bg-amber-50 px-2 text-xs text-amber-800"
                >
                  <option value="">-- Chưa chọn môn --</option>
                </select>
              )
            ) : profile?.education_level === 'primary' ? (
              <select
                value={filterSubject}
                onChange={(e) => {
                  setFilterSubject(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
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
                value={filterSubject}
                onChange={(e) => {
                  setFilterSubject(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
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

          {/* Lọc Mức độ nhận thức (4 mức) */}
          <div>
            <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Mức độ</label>
            <select
              value={filterLevel}
              onChange={(e) => {
                setFilterLevel(e.target.value as any);
                setCurrentPage(1);
              }}
              className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
            >
              <option value="all">Tất cả mức độ</option>
              <option value="recognition">Nhận biết</option>
              <option value="understanding">Thông hiểu</option>
              <option value="application">Vận dụng</option>
              <option value="advanced">Vận dụng cao</option>
            </select>
          </div>

          {/* Lọc Loại câu hỏi (4 loại Section V) */}
          <div>
            <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Loại câu hỏi</label>
            <select
              value={filterType}
              onChange={(e) => {
                setFilterType(e.target.value as any);
                setCurrentPage(1);
              }}
              className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
            >
              <option value="all">Tất cả dạng câu</option>
              <option value="mcq">Trắc nghiệm 1 đáp án</option>
              <option value="true_false">Đúng / Sai (Nhiều ý)</option>
              <option value="short_answer">Trả lời ngắn</option>
              <option value="essay">Tự luận (Kèm Rubric)</option>
            </select>
          </div>

          {/* Lọc Chương (động từ CSDL) */}
          <div>
            <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Chương</label>
            <select
              value={filterChapter}
              onChange={(e) => {
                setFilterChapter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
            >
              <option value="all">Tất cả chương</option>
              {taxonomy?.chapters.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
          </div>

          {/* Lọc Chủ đề (động từ CSDL) */}
          <div>
            <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Chủ đề</label>
            <select
              value={filterTopic}
              onChange={(e) => {
                setFilterTopic(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
            >
              <option value="all">Tất cả chủ đề</option>
              {taxonomy?.topics.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          {/* Lọc Bộ sách tham khảo */}
          <div>
            <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Bộ sách</label>
            <select
              value={filterTextbook}
              onChange={(e) => {
                setFilterTextbook(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-8 rounded-lg border border-border bg-surface px-2 text-xs text-textPrimary focus:border-primary focus:outline-none"
            >
              <option value="all">Tất cả bộ sách</option>
              {taxonomy?.textbooks.map((tb) => (
                <option key={tb} value={tb}>{tb}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 3. Danh sách câu hỏi */}
      <div className="space-y-3">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-textSecondary space-y-2">
            <RefreshCw className="h-7 w-7 animate-spin mx-auto text-primary" />
            <p>Đang tải dữ liệu câu hỏi từ ngân hàng Supabase...</p>
          </div>
        ) : questions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface p-12 text-center text-xs text-textSecondary space-y-2">
            <FolderOpen className="h-10 w-10 text-slate-300 mx-auto" />
            <p className="font-bold text-sm text-textPrimary">Không tìm thấy câu hỏi nào phù hợp với bộ lọc.</p>
            <p className="text-[11px] max-w-md mx-auto">
              {bankSource === 'shared' 
                ? 'Không có câu hỏi dùng chung nào khớp với tiêu chí lọc. Hãy thử nới rộng bộ lọc môn, lớp hoặc từ khóa.'
                : 'Kho cá nhân của Thầy/Cô chưa có câu hỏi nào khớp. Hãy bấm "Thêm câu hỏi cá nhân" hoặc "Import File" để nạp.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {questions.map((item, idx) => (
              <div
                key={item.id}
                className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs hover:border-primary/40 transition space-y-3 text-xs"
              >
                {/* Header thẻ câu hỏi */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-xs text-primary bg-primary-light px-2 py-0.5 rounded">
                      #{(currentPage - 1) * pageSize + idx + 1}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-800">
                      {item.subject} {item.grade}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-800">
                      {item.chapter ? `${item.chapter} • ` : ''}{item.topic} – {item.lesson}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        item.level === 'recognition'
                          ? 'bg-blue-50 text-blue-700'
                          : item.level === 'understanding'
                          ? 'bg-emerald-50 text-emerald-700'
                          : item.level === 'application'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-purple-50 text-purple-700'
                      }`}
                    >
                      {item.level === 'recognition' ? 'Nhận biết' : item.level === 'understanding' ? 'Thông hiểu' : item.level === 'application' ? 'Vận dụng' : 'Vận dụng cao'}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                      {item.questionType === 'mcq' ? 'Trắc nghiệm 1 đáp án' :
                       item.questionType === 'true_false' ? 'Đúng/Sai' :
                       item.questionType === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận'}
                    </span>
                    {item.isVerified && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 flex items-center gap-1">
                        <ShieldCheck className="h-3 w-3" /> Chuẩn GDPT
                      </span>
                    )}
                    {item.isShared ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-primary/10 text-primary border border-primary/20 flex items-center gap-1">
                        <Sparkles className="h-3 w-3" /> Dùng chung
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        Cá nhân
                      </span>
                    )}
                  </div>

                  {/* Nút hành động thẻ */}
                  <div className="flex items-center gap-1.5">
                    {/* Nút Xem trước (Học sinh vs Giáo viên) */}
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-slate-100 text-[11px] font-semibold text-textPrimary flex items-center gap-1 transition"
                      title="Xem trước câu hỏi ở chế độ học sinh hoặc giáo viên"
                    >
                      <Eye className="h-3.5 w-3.5 text-primary" />
                      <span>Xem trước</span>
                    </button>

                    {/* Nếu là câu hỏi dùng chung: Có nút Lưu bản sao riêng */}
                    {item.isShared && (
                      <button
                        type="button"
                        onClick={() => handleDuplicateToPersonal(item)}
                        className="px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-slate-100 text-[11px] font-semibold text-textSecondary hover:text-textPrimary flex items-center gap-1 transition"
                        title="Tạo bản sao vào kho cá nhân để chỉnh sửa tự do"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Bản sao riêng</span>
                      </button>
                    )}

                    {/* Nếu là câu hỏi cá nhân: Có nút Sửa, Xóa và Bật/Tắt duyệt */}
                    {!item.isShared && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleTogglePersonalStatus(item)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1 ${
                            item.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200'
                          }`}
                          title="Thay đổi trạng thái kiểm duyệt câu hỏi cá nhân"
                        >
                          {item.status === 'approved' ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>Đã duyệt</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="h-3 w-3" />
                              <span>Chờ duyệt</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="p-1.5 rounded-lg text-slate-600 hover:text-primary hover:bg-slate-100 transition"
                          title="Chỉnh sửa câu hỏi cá nhân"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeletePersonal(item)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                          title="Xóa câu hỏi khỏi kho cá nhân"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Nội dung câu hỏi */}
                <p className="text-xs sm:text-sm font-medium text-textPrimary leading-relaxed whitespace-pre-wrap">
                  {item.questionText}
                </p>

                {/* Hiển thị chi tiết theo 4 loại câu hỏi */}
                {/* 1. Trắc nghiệm một đáp án */}
                {item.questionType === 'mcq' && item.options && item.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {item.options.map((opt, i) => {
                      const letter = ['A', 'B', 'C', 'D'][i];
                      const isCorrect = item.correctAnswer.trim().toUpperCase() === letter;
                      return (
                        <div
                          key={i}
                          className={`p-2.5 rounded-xl border text-xs flex items-center justify-between transition ${
                            isCorrect
                              ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 font-semibold shadow-2xs'
                              : 'border-slate-200 bg-slate-50/50 text-slate-700'
                          }`}
                        >
                          <span>{opt}</span>
                          {isCorrect && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600 text-white font-bold shrink-0">
                              Đáp án đúng ✓
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 2. Đúng / Sai nhiều ý */}
                {item.questionType === 'true_false' && item.subQuestions && item.subQuestions.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
                    <span className="font-bold text-textPrimary block text-[11px]">
                      Các mệnh đề Đúng/Sai ({item.subQuestions.length} ý):
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {item.subQuestions.map((sub, i) => (
                        <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-surface border border-slate-200 text-[11px]">
                          <span className="truncate pr-2">{sub.statement}</span>
                          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] shrink-0 ${
                            sub.correctAnswer === 'Đúng' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {sub.correctAnswer}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 3. Trả lời ngắn */}
                {item.questionType === 'short_answer' && (
                  <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80 flex items-center justify-between text-xs">
                    <span className="text-emerald-900 font-semibold">Đáp án chuẩn trả lời ngắn:</span>
                    <span className="font-mono font-bold text-emerald-800 bg-white px-2.5 py-1 rounded-md border border-emerald-200">
                      {item.correctAnswer || '(Chưa có giá trị)'}
                    </span>
                  </div>
                )}

                {/* 4. Tự luận */}
                {item.questionType === 'essay' && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-[11px] text-slate-700">
                    {item.solutionExplanation && (
                      <p className="leading-relaxed">
                        <strong className="text-slate-900">Hướng dẫn giải ({item.points}đ):</strong> {item.solutionExplanation}
                      </p>
                    )}
                    {item.answerRubric && item.answerRubric.criteria && (
                      <div className="flex items-center gap-1.5 pt-1 text-emerald-800 font-semibold">
                        <Award className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Có Rubric chấm điểm chi tiết {item.answerRubric.criteria.length} tiêu chí thành phần.</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Footer thông tin bài học & bộ sách */}
                <div className="flex items-center justify-between text-[10px] text-textSecondary pt-1 border-t border-slate-100">
                  <span>
                    Nguồn: {item.source || 'Ngân hàng EduFlow'}
                  </span>
                  <span>
                    {item.textbook || 'Chung'} ({item.curriculumStandard || 'GDPT 2018'})
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Phân trang */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-surface text-xs">
            <button
              type="button"
              disabled={currentPage <= 1 || isLoading}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              className="h-8 px-3 rounded-lg border border-border bg-surface hover:bg-slate-100 text-xs font-semibold text-textPrimary disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Trang trước</span>
            </button>

            <span className="text-textSecondary font-medium">
              Trang <strong>{currentPage}</strong> trên {totalPages} (Tổng: {totalCount} câu hỏi)
            </span>

            <button
              type="button"
              disabled={currentPage >= totalPages || isLoading}
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              className="h-8 px-3 rounded-lg border border-border bg-surface hover:bg-slate-100 text-xs font-semibold text-textPrimary disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1"
            >
              <span>Trang sau</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Modal Xem trước câu hỏi (Chế độ Học sinh vs Giáo viên) */}
      {previewItem && (
        <QuestionPreviewModal
          isOpen={!!previewItem}
          onClose={() => setPreviewItem(null)}
          question={previewItem}
          onDuplicateToPersonal={handleDuplicateToPersonal}
        />
      )}

      {/* Modal Import từ File (.xlsx, .docx, .pdf) */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div 
            className="relative w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-surface border border-border shadow-xl text-textPrimary overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-border flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-textPrimary flex items-center gap-2">
                  <Upload className="h-4 w-4 text-primary" />
                  <span>Import Câu hỏi vào Kho cá nhân</span>
                </h3>
                <p className="text-xs text-textSecondary mt-0.5">
                  Hỗ trợ định dạng Excel (.xlsx), Microsoft Word (.docx), và Adobe PDF (.pdf)
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsImportModalOpen(false);
                  setImportFile(null);
                  setImportPreviewList([]);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-bold block text-textPrimary text-xs">
                  Cấu hình phân loại mặc định (nếu tệp không chỉ định cột môn/lớp):
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-textSecondary mb-0.5">Môn học</label>
                    <select
                      value={importDefaultMeta.subject}
                      onChange={(e) => setImportDefaultMeta({ ...importDefaultMeta, subject: e.target.value })}
                      className="w-full h-8 rounded border border-border bg-surface px-2 text-xs"
                    >
                      <option value="Toán học">Toán học</option>
                      <option value="Ngữ văn">Ngữ văn</option>
                      <option value="Tiếng Anh">Tiếng Anh</option>
                      <option value="Khoa học tự nhiên">Khoa học tự nhiên</option>
                      <option value="Lịch sử & Địa lí">Lịch sử & Địa lí</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-textSecondary mb-0.5">Khối lớp</label>
                    <select
                      value={importDefaultMeta.grade}
                      onChange={(e) => setImportDefaultMeta({ ...importDefaultMeta, grade: e.target.value })}
                      className="w-full h-8 rounded border border-border bg-surface px-2 text-xs"
                    >
                      {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map((g) => (
                        <option key={g} value={String(g)}>Lớp {g}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-textSecondary mb-0.5">Chủ đề</label>
                    <input
                      type="text"
                      value={importDefaultMeta.topic}
                      onChange={(e) => setImportDefaultMeta({ ...importDefaultMeta, topic: e.target.value })}
                      placeholder="VD: Số nguyên"
                      className="w-full h-8 rounded border border-border bg-surface px-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-textSecondary mb-0.5">Bài học</label>
                    <input
                      type="text"
                      value={importDefaultMeta.lesson}
                      onChange={(e) => setImportDefaultMeta({ ...importDefaultMeta, lesson: e.target.value })}
                      placeholder="VD: Phép cộng và trừ"
                      className="w-full h-8 rounded border border-border bg-surface px-2 text-xs"
                    />
                  </div>
                </div>
              </div>

              <label className="flex flex-col items-center justify-center border-2 border-dashed border-border hover:border-primary/50 bg-slate-50/50 hover:bg-primary-light/10 rounded-xl p-5 cursor-pointer transition text-center group">
                <Upload className="h-7 w-7 text-textSecondary group-hover:text-primary transition mb-1.5" />
                <span className="text-xs font-bold text-textPrimary group-hover:text-primary">
                  {importFile ? importFile.name : 'Nhấp để chọn file Excel (.xlsx), Word (.docx) hoặc PDF (.pdf)'}
                </span>
                <span className="text-[11px] text-textSecondary mt-0.5">
                  Tự động bóc tách câu hỏi, phương án A-B-C-D, đáp án đúng và kiểm tra trùng lặp
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.docx,.pdf,.txt"
                  onChange={handleImportFileChange}
                  className="hidden"
                />
              </label>

              {isParsingImport && (
                <div className="py-4 text-center text-xs text-textSecondary flex items-center justify-center gap-2">
                  <RefreshCw className="h-4 w-4 animate-spin text-primary" />
                  <span>Đang đọc và phân tích cấu trúc tệp dữ liệu...</span>
                </div>
              )}

              {importPreviewList.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-textPrimary">
                      Danh sách trích xuất được ({importPreviewList.length} câu) – {importPreviewList.filter(x => x.isValid).length} câu hợp lệ:
                    </span>
                    <span className="text-[11px] text-textSecondary">
                      Thầy/Cô có thể chỉnh sửa đáp án trực tiếp trước khi xác nhận lưu
                    </span>
                  </div>

                  <div className="space-y-2.5 max-h-[350px] overflow-y-auto pr-1">
                    {importPreviewList.map((item, idx) => (
                      <div
                        key={item.tempId}
                        className={`p-3 rounded-xl border text-xs space-y-2 transition ${
                          item.isValid
                            ? 'border-slate-200 bg-surface'
                            : 'border-red-300 bg-red-50/50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-xs text-primary">#{idx + 1}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 font-semibold">
                              {item.level}
                            </span>
                            {item.isDuplicate && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                Trùng lặp
                              </span>
                            )}
                          </div>

                          {item.validationErrors.length > 0 && (
                            <span className="text-[10px] text-red-600 font-semibold">
                              {item.validationErrors.join(', ')}
                            </span>
                          )}
                        </div>

                        <p className="font-medium text-textPrimary leading-relaxed">
                          {item.questionText}
                        </p>

                        {item.questionType === 'mcq' && item.options && item.options.length > 0 && (
                          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                            {item.options.map((opt, i) => (
                              <span key={i} className="p-1 rounded bg-slate-50 border border-slate-200/60 truncate">
                                {opt}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 sm:p-5 border-t border-border bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-textSecondary">
                {importPreviewList.length > 0 
                  ? `Sẵn sàng lưu ${importPreviewList.filter(x => x.isValid).length} câu hợp lệ vào kho cá nhân.`
                  : 'Hãy tải tệp lên để xem trước kết quả bóc tách.'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="h-9 px-3.5 rounded-lg border border-border bg-surface hover:bg-slate-100 text-xs font-semibold"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={importPreviewList.filter(x => x.isValid).length === 0 || isParsingImport}
                  onClick={handleConfirmBatchImport}
                  className="h-9 px-4 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold disabled:opacity-50"
                >
                  Xác nhận lưu vào kho cá nhân
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Thêm / Sửa câu hỏi cá nhân */}
      {isEditModalOpen && editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div 
            className="relative w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-surface border border-border shadow-xl text-textPrimary overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-border flex items-center justify-between">
              <h3 className="text-base font-bold text-textPrimary flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-primary" />
                <span>{editingItem.id ? 'Chỉnh sửa câu hỏi cá nhân' : 'Thêm mới câu hỏi cá nhân'}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingItem(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Môn học</label>
                  <input
                    type="text"
                    value={editingItem.subject || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, subject: e.target.value })}
                    className="w-full h-8 rounded border border-border px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Khối lớp</label>
                  <select
                    value={editingItem.grade || defaultGrade}
                    onChange={(e) => setEditingItem({ ...editingItem, grade: e.target.value })}
                    className="w-full h-8 rounded border border-border px-2 text-xs"
                  >
                    {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map(g => (
                      <option key={g} value={String(g)}>Lớp {g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Dạng câu hỏi</label>
                  <select
                    value={editingItem.questionType || 'mcq'}
                    onChange={(e) => setEditingItem({ ...editingItem, questionType: e.target.value as any })}
                    className="w-full h-8 rounded border border-border px-2 text-xs"
                  >
                    <option value="mcq">Trắc nghiệm</option>
                    <option value="true_false">Đúng / Sai</option>
                    <option value="short_answer">Trả lời ngắn</option>
                    <option value="essay">Tự luận</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Mức độ</label>
                  <select
                    value={editingItem.level || 'recognition'}
                    onChange={(e) => setEditingItem({ ...editingItem, level: e.target.value as any })}
                    className="w-full h-8 rounded border border-border px-2 text-xs"
                  >
                    <option value="recognition">Nhận biết</option>
                    <option value="understanding">Thông hiểu</option>
                    <option value="application">Vận dụng</option>
                    <option value="advanced">Vận dụng cao</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Nội dung câu hỏi</label>
                <textarea
                  rows={3}
                  value={editingItem.questionText || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, questionText: e.target.value })}
                  placeholder="Nhập nội dung câu hỏi..."
                  className="w-full rounded border border-border p-2.5 text-xs font-medium focus:border-primary focus:outline-none"
                />
              </div>

              {editingItem.questionType === 'mcq' && (
                <div className="space-y-2">
                  <label className="block text-[10px] font-bold text-textSecondary uppercase">4 Phương án (A, B, C, D):</label>
                  {(editingItem.options || ['A. ', 'B. ', 'C. ', 'D. ']).map((opt, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const newOpts = [...(editingItem.options || [])];
                        newOpts[idx] = e.target.value;
                        setEditingItem({ ...editingItem, options: newOpts });
                      }}
                      className="w-full h-8 rounded border border-border px-2 text-xs"
                    />
                  ))}
                  <div>
                    <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Đáp án đúng (A/B/C/D):</label>
                    <input
                      type="text"
                      value={editingItem.correctAnswer || 'A'}
                      onChange={(e) => setEditingItem({ ...editingItem, correctAnswer: e.target.value.toUpperCase() })}
                      className="w-24 h-8 rounded border border-border px-2 text-xs font-bold text-center"
                    />
                  </div>
                </div>
              )}

              {editingItem.questionType === 'short_answer' && (
                <div>
                  <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Đáp án số / từ khóa chính xác:</label>
                  <input
                    type="text"
                    value={editingItem.correctAnswer || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, correctAnswer: e.target.value })}
                    className="w-full h-8 rounded border border-border px-2 text-xs font-bold"
                  />
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold text-textSecondary uppercase mb-1">Hướng dẫn giải / Lời giải chi tiết:</label>
                <textarea
                  rows={2}
                  value={editingItem.solutionExplanation || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, solutionExplanation: e.target.value })}
                  className="w-full rounded border border-border p-2 text-xs focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="p-4 sm:p-5 border-t border-border bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingItem(null);
                }}
                className="h-9 px-3.5 rounded-lg border border-border bg-surface hover:bg-slate-100 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveEditItem}
                className="h-9 px-4 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold"
              >
                Lưu vào kho cá nhân
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
