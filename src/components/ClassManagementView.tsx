import React, { useState, useEffect } from 'react';
import { 
  Users, 
  UserPlus, 
  GraduationCap, 
  Upload, 
  Search, 
  Plus, 
  Trash2, 
  CheckCircle2, 
  FileText, 
  ArrowRight, 
  Award,
  ChevronRight,
  Pencil,
  Cloud,
  CloudOff
} from 'lucide-react';
import type { ClassItem, StudentRecord, NavTab } from '../types';
import { useAuth } from '../context/AuthContext';
import { EduFlowModal } from './ui/EduFlowModal';
import { 
  fetchTeacherClasses,
  createTeacherClass,
  deleteTeacherClass,
  addStudentToTeacherClass,
  updateStudentInTeacherClass,
  deleteStudentFromTeacherClass,
  importStudentsToTeacherClass
} from '../services/classStorageService';
import { 
  getGradesForEducationLevel, 
  getDefaultGradeForLevel 
} from '../utils/educationLevelHelper';

interface ClassManagementViewProps {
  onNavigate?: (tab: NavTab) => void;
  onSelectClassForGrading?: (classItem: ClassItem) => void;
}

export const ClassManagementView: React.FC<ClassManagementViewProps> = ({
  onNavigate,
  onSelectClassForGrading
}) => {
  const { user, profile } = useAuth();
  const allowedGrades = getGradesForEducationLevel(profile?.education_level);
  const defaultGrade = getDefaultGradeForLevel(profile?.education_level);

  const [classesList, setClassesList] = useState<ClassItem[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'students' | 'gradebook'>('students');
  const [searchStudent, setSearchStudent] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Modal State: Tạo lớp mới (chỉ 4 trường: Tên, Khối, Năm học, Môn học)
  const [isAddClassOpen, setIsAddClassOpen] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassGrade, setNewClassGrade] = useState(() => defaultGrade);
  const [newClassSubject, setNewClassSubject] = useState('Toán học');
  const [newClassSchoolYear, setNewClassSchoolYear] = useState('2026-2027');

  // Modal State: Thêm học sinh
  const [isAddStudentOpen, setIsAddStudentOpen] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentGender, setNewStudentGender] = useState<'Nam' | 'Nữ'>('Nam');
  const [newStudentDob, setNewStudentDob] = useState('');

  // Modal State: Import nhanh nhiều học sinh
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importText, setImportText] = useState('');

  // Modal State: Sửa thông tin học sinh
  const [isEditStudentOpen, setIsEditStudentOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [editStudentName, setEditStudentName] = useState('');
  const [editStudentCode, setEditStudentCode] = useState('');
  const [editStudentGender, setEditStudentGender] = useState<'Nam' | 'Nữ'>('Nam');
  const [editStudentDob, setEditStudentDob] = useState('');
  const [editStudentStatus, setEditStudentStatus] = useState<'Đang học' | 'Nghỉ học' | 'Chuyển trường'>('Đang học');

  const [notification, setNotification] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  // Cập nhật khối lớp mặc định khi cấp học của giáo viên thay đổi
  useEffect(() => {
    if (defaultGrade) {
      setNewClassGrade(defaultGrade);
    }
  }, [defaultGrade]);

  // Load danh sách lớp khi mount hoặc khi user / education_level thay đổi
  useEffect(() => {
    loadClasses();
  }, [user, profile?.education_level]);

  const loadClasses = async () => {
    setIsLoading(true);
    try {
      const data = await fetchTeacherClasses(user, profile?.education_level);
      setLoadError(null);
      setClassesList(data);
      if (data.length > 0) {
        setSelectedClassId((prev) => {
          if (prev && data.some(c => c.id === prev)) return prev;
          return data[0].id;
        });
      } else {
        setSelectedClassId('');
      }
    } catch (err: any) {
      console.error('Lỗi khi tải danh sách lớp:', err);
      setLoadError(err?.message || 'Không tải được danh sách lớp. Vui lòng thử lại.');
    } finally {
      setIsLoading(false);
    }
  };

  const currentClass = classesList.find(c => c.id === selectedClassId) || (classesList.length > 0 ? classesList[0] : null);

  // Xử lý tạo lớp mới
  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) {
      alert('Vui lòng nhập tên lớp học!');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await createTeacherClass({
        name: newClassName.trim(),
        grade: newClassGrade,
        subject: newClassSubject,
        schoolYear: newClassSchoolYear
      }, user, profile?.education_level);

      if (!res.success) {
        setNotification({ type: 'error', message: res.error || 'Lỗi khi tạo lớp học.' });
        return;
      }

      if (res.isOffline) {
        setNotification({
          type: 'info',
          message: `[Chưa đồng bộ] Đã tạo lớp "${res.data!.name}" trong bộ nhớ tạm trên thiết bị (Thầy/Cô chưa đăng nhập).`
        });
      } else {
        setNotification({
          type: 'success',
          message: `Đã tạo thành công lớp "${res.data!.name}" trên hệ thống đám mây!`
        });
      }

      await loadClasses();
      if (res.data?.id) {
        setSelectedClassId(res.data.id);
      }
      setIsAddClassOpen(false);
      setNewClassName('');
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Lỗi khi tạo lớp học.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Xử lý xóa lớp
  const handleDeleteClass = async (id: string, name: string) => {
    if (confirm(`Thầy/Cô có chắc chắn muốn xóa lớp "${name}" cùng toàn bộ dữ liệu học sinh không?`)) {
      setIsSubmitting(true);
      try {
        const res = await deleteTeacherClass(id, user);
        if (!res.success) {
          setNotification({ type: 'error', message: res.error || 'Lỗi khi xóa lớp học.' });
          return;
        }
        setNotification({ type: 'success', message: `Đã xóa lớp "${name}".` });
        await loadClasses();
      } catch (err: any) {
        setNotification({ type: 'error', message: err.message || 'Lỗi khi xóa lớp học.' });
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  // Xử lý thêm học sinh
  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentName.trim() || !currentClass) return;

    setIsSubmitting(true);
    try {
      const res = await addStudentToTeacherClass(currentClass.id, {
        name: newStudentName.trim(),
        gender: newStudentGender,
        dob: newStudentDob,
        status: 'Đang học'
      }, user);

      if (!res.success) {
        setNotification({ type: 'error', message: res.error || 'Lỗi khi thêm học sinh.' });
        return;
      }

      if (res.isOffline) {
        setNotification({
          type: 'info',
          message: `[Chưa đồng bộ] Đã thêm học sinh "${newStudentName.trim()}" vào bộ nhớ tạm của lớp ${currentClass.name}.`
        });
      } else {
        setNotification({
          type: 'success',
          message: `Đã thêm thành công học sinh "${newStudentName.trim()}" vào ${currentClass.name} trên hệ thống đám mây.`
        });
      }

      await loadClasses();
      setIsAddStudentOpen(false);
      setNewStudentName('');
      setNewStudentDob('');
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Lỗi khi thêm học sinh.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Mở modal sửa học sinh
  const handleOpenEditStudent = (st: StudentRecord) => {
    setEditingStudent(st);
    setEditStudentName(st.name);
    setEditStudentCode(st.studentCode || '');
    setEditStudentGender(st.gender);
    setEditStudentDob(st.dob || '');
    setEditStudentStatus(st.status || 'Đang học');
    setIsEditStudentOpen(true);
  };

  // Xử lý lưu cập nhật học sinh
  const handleUpdateStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudentName.trim() || !currentClass || !editingStudent) return;

    setIsSubmitting(true);
    try {
      const res = await updateStudentInTeacherClass(
        currentClass.id,
        editingStudent.id,
        {
          name: editStudentName.trim(),
          studentCode: editStudentCode.trim() || undefined,
          gender: editStudentGender,
          dob: editStudentDob.trim() || undefined,
          status: editStudentStatus
        },
        user
      );

      if (!res.success) {
        setNotification({ type: 'error', message: res.error || 'Lỗi khi cập nhật học sinh.' });
        return;
      }

      if (res.isOffline) {
        setNotification({
          type: 'info',
          message: `[Chưa đồng bộ] Đã cập nhật học sinh "${res.data!.name}" trong bộ nhớ tạm trên thiết bị (Thầy/Cô chưa đăng nhập).`
        });
      } else {
        setNotification({
          type: 'success',
          message: `Đã cập nhật thành công học sinh "${res.data!.name}" trên hệ thống đám mây.`
        });
      }

      await loadClasses();
      setIsEditStudentOpen(false);
      setEditingStudent(null);
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Lỗi khi cập nhật học sinh.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Xử lý xóa học sinh
  const handleDeleteStudent = async (studentId: string, studentName: string) => {
    if (!currentClass) return;
    if (confirm(`Xóa học sinh "${studentName}" khỏi danh sách lớp?`)) {
      setIsSubmitting(true);
      try {
        const res = await deleteStudentFromTeacherClass(currentClass.id, studentId, user);
        if (!res.success) {
          setNotification({ type: 'error', message: res.error || 'Lỗi khi xóa học sinh.' });
          return;
        }
        await loadClasses();
        setNotification({ type: 'success', message: `Đã xóa học sinh "${studentName}".` });
      } catch (err: any) {
        setNotification({ type: 'error', message: err.message || 'Lỗi khi xóa học sinh.' });
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  // Xử lý import nhanh từ danh sách văn bản (mỗi dòng 1 học sinh)
  const handleQuickImport = async () => {
    if (!importText.trim() || !currentClass) return;
    const lines = importText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const parsed = lines.map(line => {
      const parts = line.split(/[,\t]/).map(p => p.trim());
      return {
        name: parts[0],
        studentCode: parts[3] || undefined,
        gender: (parts[1] === 'Nữ' || parts[1] === 'Nu' ? 'Nữ' : 'Nam') as 'Nam' | 'Nữ',
        dob: parts[2] || ''
      };
    });

    setIsSubmitting(true);
    try {
      const res = await importStudentsToTeacherClass(currentClass.id, parsed, user);
      if (!res.success) {
        setNotification({ type: 'error', message: res.error || 'Lỗi khi import học sinh.' });
        return;
      }
      if (res.isOffline) {
        setNotification({
          type: 'info',
          message: `[Chưa đồng bộ] Đã import ${res.count} học sinh vào bộ nhớ tạm của lớp ${currentClass.name} (Thầy/Cô chưa đăng nhập).`
        });
      } else {
        setNotification({
          type: 'success',
          message: `Đã import thành công ${res.count} học sinh vào lớp ${currentClass.name} trên hệ thống đám mây!`
        });
      }
      await loadClasses();
      setIsImportOpen(false);
      setImportText('');
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Lỗi khi import học sinh.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Lọc học sinh theo ô tìm kiếm
  const filteredStudents = currentClass?.students.filter(st => 
    st.name.toLowerCase().includes(searchStudent.toLowerCase()) ||
    st.id.toLowerCase().includes(searchStudent.toLowerCase())
  ) || [];

  // Tính thống kê học lực của lớp
  const gradedStudents = currentClass?.students.filter(st => typeof st.avgScore === 'number') || [];
  const classAvgScore = gradedStudents.length > 0
    ? Number((gradedStudents.reduce((sum, s) => sum + (s.avgScore || 0), 0) / gradedStudents.length).toFixed(1))
    : 0;

  return (
    <div className="mx-auto max-w-7xl pb-16 space-y-5 animate-in fade-in duration-150">
      {/* 1. Thanh công cụ hành động lớp học */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-teal-700" />
          <h2 className="text-sm sm:text-base font-bold text-textPrimary">
            Danh sách lớp học ({classesList.length} lớp)
          </h2>
        </div>

        {/* Nút hành động chính */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setIsAddClassOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tạo lớp học mới</span>
          </button>
        </div>
      </div>

      {/* Thông báo thao tác */}
      {notification && (
        <div className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
          notification.type === 'success' 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
            : notification.type === 'info'
            ? 'bg-amber-50 border-amber-200 text-amber-800'
            : 'bg-red-50 border-red-200 text-red-800'
        }`}>
          <div className="flex items-center gap-2">
            {notification.type === 'info' ? (
              <CloudOff className="h-4 w-4 text-amber-600 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            )}
            <span>{notification.message}</span>
          </div>
          <button type="button" onClick={() => setNotification(null)} className="text-xs underline font-semibold">Đóng</button>
        </div>
      )}

      {/* Mobile Class Switcher (chỉ hiện trên màn hình < lg để tránh cuộn dài) */}
      <div className="lg:hidden rounded-2xl border border-border bg-surface p-3.5 shadow-xs flex flex-col xs:flex-row items-stretch xs:items-center justify-between gap-2.5">
        <div className="flex-1 min-w-0">
          <label className="text-[11px] font-bold text-textSecondary flex items-center gap-1 mb-1">
            <GraduationCap className="h-3.5 w-3.5 text-primary" />
            <span>Chọn lớp giảng dạy:</span>
          </label>
          <select
            value={currentClass?.id || ''}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-border bg-slate-50 text-xs font-bold text-textPrimary focus:outline-none focus:border-primary"
          >
            {classesList.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name} (Khối {cls.grade} • {cls.studentCount} HS • {cls.subject})
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => setIsAddClassOpen(true)}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-primary/30 bg-primary/10 text-primary text-xs font-bold shrink-0 flex items-center justify-center gap-1 active:scale-95"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Thêm lớp</span>
        </button>
      </div>

      {/* 2. Grid Nội dung: Cột trái (Danh sách Lớp trên Desktop) - Cột phải (Học sinh & Sổ điểm) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* CỘT TRÁI: DANH SÁCH LỚP HỌC (Desktop Only) */}
        <div className="hidden lg:block lg:col-span-1 rounded-2xl border border-border bg-surface p-4 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-xs sm:text-sm font-bold text-textPrimary flex items-center gap-1.5">
              <GraduationCap className="h-4 w-4 text-primary" />
              <span>Danh mục lớp ({classesList.length})</span>
            </h3>
            <button
              type="button"
              onClick={() => setIsAddClassOpen(true)}
              className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
            >
              + Thêm
            </button>
          </div>

          <div className="space-y-2">
            {isLoading ? (
              <div className="p-6 text-center text-xs text-textSecondary space-y-2">
                <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
                <span>Đang tải danh sách lớp...</span>
              </div>
            ) : loadError && classesList.length === 0 ? (
              <div className="p-4 text-center text-xs rounded-xl border border-rose-200 bg-rose-50 text-rose-800 space-y-2" role="alert">
                <p className="font-semibold">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void loadClasses()}
                  className="h-8 px-3 rounded-lg bg-white border border-rose-300 text-[11px] font-bold cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : classesList.length === 0 ? (
              <div className="p-4 text-center text-xs text-textSecondary rounded-xl border border-dashed border-border space-y-1">
                <p className="font-semibold text-textPrimary">Chưa có lớp học.</p>
                <p className="text-[11px]">Bấm "+ Thêm" để tạo lớp.</p>
              </div>
            ) : (
              classesList.map((cls) => {
                const isSelected = cls.id === currentClass?.id;
                return (
                  <div
                    key={cls.id}
                    onClick={() => setSelectedClassId(cls.id)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-center justify-between group ${
                      isSelected
                        ? 'border-primary bg-primary-light/40 font-bold text-primary shadow-2xs'
                        : 'border-border bg-surface hover:border-slate-300 text-textSecondary'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-bold text-textPrimary truncate flex items-center gap-1.5">
                        <span>{cls.name}</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-mono">
                          Khối {cls.grade}
                        </span>
                        {cls.isOffline ? (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200" title="Chưa đồng bộ lên Cloud">
                            Tạm
                          </span>
                        ) : (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200" title="Đã lưu an toàn trên Cloud">
                            Cloud
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-textSecondary mt-0.5 truncate">
                        {cls.studentCount} HS • {cls.subject}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteClass(cls.id, cls.name);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 transition cursor-pointer"
                        title="Xóa lớp"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <ChevronRight className={`h-4 w-4 ${isSelected ? 'text-primary' : 'text-slate-300'}`} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* CỘT PHẢI: QUẢN LÝ CHI TIẾT LỚP ĐANG CHỌN */}
        {currentClass ? (
          <div className="col-span-1 lg:col-span-3 space-y-4">
            {/* Thanh tiêu đề lớp & Bộ chuyển tab (Học sinh vs Sổ điểm) */}
            <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-bold text-textPrimary">
                      {currentClass.name} – Năm học {currentClass.schoolYear}
                    </h2>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 text-primary border border-blue-200">
                      Môn {currentClass.subject}
                    </span>
                    {currentClass.isOffline ? (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1" title="Lớp đang được lưu tạm trên máy (chưa đồng bộ Cloud)">
                        <CloudOff className="h-3 w-3" /> Chưa đồng bộ Cloud
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1" title="Lớp đã được đồng bộ bảo mật lên đám mây">
                        <Cloud className="h-3 w-3" /> Đã đồng bộ Cloud
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-textSecondary mt-1">
                    Sĩ số: <strong>{currentClass.studentCount} học sinh</strong> • GVCN/Phụ trách: <strong>{currentClass.teacherName}</strong>
                  </p>
                </div>

                {/* NÚT LIÊN KẾT CHẤM BÀI: Chuyển thẳng sang phân hệ Chấm bài */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectClassForGrading) {
                        onSelectClassForGrading(currentClass);
                      } else if (onNavigate) {
                        onNavigate('grading');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition active:scale-95"
                    title="Mở phân hệ chấm bài với lớp này"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Chấm bài / Nhập điểm cho lớp này</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Bộ chuyển đổi Tab: Danh sách học sinh vs Sổ điểm bài thi */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="inline-flex rounded-xl border border-border bg-slate-100/80 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('students')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                      activeTab === 'students'
                        ? 'bg-white text-primary shadow-2xs'
                        : 'text-textSecondary hover:text-textPrimary'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Danh sách học sinh ({currentClass.students.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('gradebook')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                      activeTab === 'gradebook'
                        ? 'bg-white text-primary shadow-2xs'
                        : 'text-textSecondary hover:text-textPrimary'
                    }`}
                  >
                    <Award className="h-3.5 w-3.5" />
                    <span>Sổ điểm & Bài kiểm tra đã liên kết ({currentClass.linkedExams.length})</span>
                  </button>
                </div>

                {/* Các nút thao tác thêm, import, export */}
                {activeTab === 'students' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddStudentOpen(true)}
                      className="px-2.5 py-1.5 rounded-lg border border-border bg-white hover:bg-slate-50 text-xs font-bold text-textPrimary flex items-center gap-1 shadow-2xs transition"
                    >
                      <UserPlus className="h-3.5 w-3.5 text-primary" />
                      <span>+ Thêm học sinh</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsImportOpen(true)}
                      className="px-2.5 py-1.5 rounded-lg border border-border bg-white hover:bg-slate-50 text-xs font-bold text-textSecondary hover:text-textPrimary flex items-center gap-1 shadow-2xs transition"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Import danh sách</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* TAB 1: DANH SÁCH HỌC SINH */}
            {activeTab === 'students' && (
              <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-3.5">
                {/* Thanh tìm kiếm học sinh */}
                <div className="flex items-center justify-between gap-3">
                  <div className="relative max-w-xs w-full">
                    <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-textSecondary" />
                    <input
                      type="text"
                      placeholder="Tìm theo tên hoặc mã HS..."
                      value={searchStudent}
                      onChange={(e) => setSearchStudent(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
                    />
                  </div>
                  <span className="text-xs text-textSecondary font-semibold">
                    Hiển thị {filteredStudents.length} / {currentClass.students.length} học sinh
                  </span>
                </div>

                {/* Bảng danh sách học sinh */}
                {filteredStudents.length === 0 ? (
                  <div className="text-center py-8 text-xs text-textSecondary">
                    Chưa có học sinh nào phù hợp. Hãy nhấn <strong>"+ Thêm học sinh"</strong> hoặc <strong>"Import danh sách"</strong>.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="sm:hidden text-[10px] text-textSecondary italic text-right px-1">
                      ← Cuộn ngang để xem đầy đủ cột →
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-border">
                      <table className="w-full text-left text-xs border-collapse min-w-[620px]">
                        <thead>
                          <tr className="bg-slate-50 text-textSecondary font-semibold border-b border-border text-[11px]">
                            <th className="p-2.5 w-12 text-center">STT</th>
                            <th className="p-2.5 w-24">Mã định danh</th>
                            <th className="p-2.5 min-w-[140px]">Họ và tên học sinh</th>
                            <th className="p-2.5 w-20">Giới tính</th>
                            <th className="p-2.5 w-28">Ngày sinh</th>
                            <th className="p-2.5 w-24 text-center">ĐTB hiện tại</th>
                            <th className="p-2.5 w-24 text-center">Trạng thái</th>
                            <th className="p-2.5 w-20 text-center">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {filteredStudents.map((st) => (
                            <tr key={st.id} className="hover:bg-slate-50/70 transition">
                              <td className="p-2.5 text-center font-mono text-textSecondary">{st.stt}</td>
                              <td className="p-2.5 font-mono text-primary font-bold" title={st.id ? `UUID: ${st.id}` : undefined}>
                                {st.studentCode || (st.id ? (st.id.length > 8 ? st.id.slice(0, 8).toUpperCase() : st.id) : '—')}
                              </td>
                              <td className="p-2.5 font-semibold text-textPrimary">{st.name}</td>
                              <td className="p-2.5 text-textSecondary">{st.gender}</td>
                              <td className="p-2.5 text-textSecondary font-mono">{st.dob}</td>
                              <td className="p-2.5 text-center font-bold text-emerald-700">
                                {typeof st.avgScore === 'number' ? st.avgScore.toFixed(1) : '—'}
                              </td>
                              <td className="p-2.5 text-center">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  {st.status}
                                </span>
                              </td>
                              <td className="p-2.5 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditStudent(st)}
                                    className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-primary transition active:scale-95"
                                    title="Sửa thông tin học sinh"
                                    aria-label={`Sửa học sinh ${st.name}`}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStudent(st.id, st.name)}
                                    className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition active:scale-95"
                                    title="Xóa học sinh"
                                    aria-label={`Xóa học sinh ${st.name}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: SỔ ĐIỂM & BÀI KIỂM TRA ĐÃ LIÊN KẾT */}
            {activeTab === 'gradebook' && (
              <div className="space-y-4">
                {/* Thống kê nhanh kết quả học tập */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl border border-border bg-surface shadow-2xs space-y-1">
                    <span className="text-[10px] font-bold text-textSecondary uppercase">Điểm trung bình lớp</span>
                    <div className="text-xl font-bold text-primary">{classAvgScore > 0 ? classAvgScore : '—'}</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-border bg-surface shadow-2xs space-y-1">
                    <span className="text-[10px] font-bold text-textSecondary uppercase">Số bài kiểm tra đã liên kết</span>
                    <div className="text-xl font-bold text-emerald-700">{currentClass.linkedExams.length} bài</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-border bg-surface shadow-2xs space-y-1">
                    <span className="text-[10px] font-bold text-textSecondary uppercase">Tỷ lệ hoàn thành</span>
                    <div className="text-xl font-bold text-purple-700">
                      {gradedStudents.length > 0 ? `${Math.round((gradedStudents.length / currentClass.students.length) * 100)}%` : '0%'}
                    </div>
                  </div>
                </div>

                {/* Bảng sổ điểm chi tiết học sinh theo từng bài thi */}
                <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-textPrimary">
                        Bảng điểm chi tiết các bài kiểm tra – {currentClass.name}
                      </h3>
                      <p className="text-[11px] text-textSecondary mt-0.5">
                        Điểm số được tự động đồng bộ khi giáo viên quét bài hoặc nhập điểm
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectClassForGrading) {
                          onSelectClassForGrading(currentClass);
                        } else if (onNavigate) {
                          onNavigate('grading');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-2xs flex items-center gap-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Chấm thêm bài mới</span>
                    </button>
                  </div>

                  {currentClass.linkedExams.length === 0 ? (
                    <div className="text-center py-8 text-xs text-textSecondary">
                      Chưa có bài kiểm tra nào được liên kết với lớp này. Hãy bấm <strong>"Chấm bài / Nhập điểm cho lớp này"</strong> ở trên để thực hiện bài chấm đầu tiên!
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="sm:hidden text-[10px] text-textSecondary italic text-right px-1">
                        ← Cuộn ngang để xem đầy đủ cột điểm →
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-border">
                        <table className="w-full text-left text-xs border-collapse min-w-[500px]">
                          <thead>
                            <tr className="bg-slate-50 text-textSecondary font-semibold border-b border-border text-[11px]">
                              <th className="p-2.5 w-12 text-center">STT</th>
                              <th className="p-2.5 min-w-[140px]">Họ và tên học sinh</th>
                              {currentClass.linkedExams.map(ex => (
                                <th key={ex.examId} className="p-2.5 text-center min-w-[120px]">
                                  <div className="font-bold text-textPrimary truncate max-w-[140px]" title={ex.title}>
                                    {ex.title}
                                  </div>
                                  <span className="text-[9px] font-normal text-textSecondary block">
                                    {ex.date}
                                  </span>
                                </th>
                              ))}
                              <th className="p-2.5 w-24 text-center">ĐTB</th>
                            </tr>
                          </thead>
                        <tbody className="divide-y divide-border">
                          {currentClass.students.map((st) => (
                            <tr key={st.id} className="hover:bg-slate-50/70 transition">
                              <td className="p-2.5 text-center font-mono text-textSecondary">{st.stt}</td>
                              <td className="p-2.5 font-semibold text-textPrimary">{st.name}</td>
                              {currentClass.linkedExams.map(ex => {
                                const score = st.scores?.[ex.examId];
                                return (
                                  <td key={ex.examId} className="p-2.5 text-center font-mono font-bold">
                                    {typeof score === 'number' ? (
                                      <span className={score >= 8.0 ? 'text-emerald-700' : score >= 5.0 ? 'text-blue-700' : 'text-rose-600'}>
                                        {score.toFixed(1)}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </td>
                                );
                              })}
                              <td className="p-2.5 text-center font-mono font-extrabold text-primary">
                                {typeof st.avgScore === 'number' ? st.avgScore.toFixed(1) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="lg:col-span-3 rounded-2xl border border-dashed border-border bg-slate-50/60 p-12 text-center space-y-3">
            <GraduationCap className="h-10 w-10 text-slate-300 mx-auto" />
            <h3 className="text-sm font-bold text-textPrimary">Chưa chọn lớp học nào</h3>
            <p className="text-xs text-textSecondary">Vui lòng chọn một lớp ở cột bên trái hoặc tạo lớp học mới.</p>
          </div>
        )}
      </div>

      {/* ==================== MODAL 1: TẠO LỚP MỚI ==================== */}
      <EduFlowModal
        isOpen={isAddClassOpen}
        onClose={() => setIsAddClassOpen(false)}
        title="Tạo lớp học mới"
        subtitle="Khởi tạo hồ sơ lớp học để quản lý học sinh và bảng điểm"
        icon={<Plus className="h-5 w-5 text-primary" />}
        maxWidth="max-w-md"
        disabled={isSubmitting}
      >
        <form onSubmit={handleCreateClass} className="flex-1 flex flex-col overflow-hidden">
          {/* Thân form có thể cuộn riêng biệt, chứa đúng 4 trường */}
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 text-xs">
            {/* 1. Tên lớp học */}
            <div className="space-y-1.5">
              <label className="font-bold text-textPrimary">Tên lớp học *</label>
              <input
                type="text"
                required
                autoFocus
                placeholder="Ví dụ: 6A, 9B, 12A1..."
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition"
              />
            </div>

            {/* 2. Khối lớp & 3. Năm học */}
            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="font-bold text-textPrimary">Khối lớp *</label>
                <select
                  value={newClassGrade}
                  onChange={(e) => setNewClassGrade(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-semibold"
                >
                  {(allowedGrades.length > 0 ? allowedGrades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']).map((g) => (
                    <option key={g} value={String(g)}>
                      Khối {g}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-textPrimary">Năm học *</label>
                <input
                  type="text"
                  required
                  placeholder="2026-2027"
                  value={newClassSchoolYear}
                  onChange={(e) => setNewClassSchoolYear(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-medium"
                />
              </div>
            </div>

            {/* 4. Môn học phụ trách */}
            <div className="space-y-1.5">
              <label className="font-bold text-textPrimary">Môn học phụ trách</label>
              <input
                type="text"
                placeholder="Ví dụ: Toán học, Ngữ văn, Tiếng Anh..."
                value={newClassSubject}
                onChange={(e) => setNewClassSubject(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Nút Hủy và Xác nhận tạo lớp luôn hiển thị cố định ở chân modal */}
          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsAddClassOpen(false)}
              className="px-4 py-2 rounded-xl border border-border hover:bg-slate-100 font-semibold text-textSecondary text-xs transition disabled:opacity-50 active:scale-95"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition active:scale-95"
            >
              {isSubmitting && (
                <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              <span>{isSubmitting ? 'Đang tạo lớp...' : 'Xác nhận tạo lớp'}</span>
            </button>
          </div>
        </form>
      </EduFlowModal>

      {/* ==================== MODAL 2: THÊM HỌC SINH ==================== */}
      <EduFlowModal
        isOpen={isAddStudentOpen}
        onClose={() => setIsAddStudentOpen(false)}
        title="Thêm học sinh mới"
        subtitle={`Lớp: ${currentClass?.name || 'Chưa chọn lớp'}`}
        icon={<UserPlus className="h-5 w-5 text-primary" />}
        maxWidth="max-w-md"
        disabled={isSubmitting}
      >
        <form onSubmit={handleAddStudent} className="flex-1 flex flex-col overflow-hidden">
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 text-xs">
            <div className="space-y-1.5">
              <label className="font-bold text-textPrimary">Họ và tên học sinh *</label>
              <input
                type="text"
                required
                autoFocus
                placeholder="Ví dụ: Nguyễn Văn An..."
                value={newStudentName}
                onChange={(e) => setNewStudentName(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition"
              />
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="font-bold text-textPrimary">Giới tính</label>
                <select
                  value={newStudentGender}
                  onChange={(e) => setNewStudentGender(e.target.value as 'Nam' | 'Nữ')}
                  className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-semibold"
                >
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-textPrimary">Ngày sinh</label>
                <input
                  type="text"
                  placeholder="dd/mm/yyyy"
                  value={newStudentDob}
                  onChange={(e) => setNewStudentDob(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-mono"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsAddStudentOpen(false)}
              className="px-4 py-2 rounded-xl border border-border hover:bg-slate-100 font-semibold text-textSecondary text-xs transition disabled:opacity-50 active:scale-95"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs disabled:opacity-50 flex items-center gap-1.5 shadow-sm transition active:scale-95"
            >
              {isSubmitting && (
                <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              <span>{isSubmitting ? 'Đang lưu...' : 'Lưu học sinh'}</span>
            </button>
          </div>
        </form>
      </EduFlowModal>

      {/* ==================== MODAL 3: IMPORT NHANH DANH SÁCH ==================== */}
      <EduFlowModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        title="Import danh sách học sinh"
        subtitle={currentClass?.name ? `Dán danh sách học sinh vào lớp ${currentClass.name}` : "Dán danh sách học sinh (mỗi dòng 1 học sinh, hoặc sao chép từ cột Excel)"}
        icon={<Upload className="h-5 w-5 text-primary" />}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="space-y-2 text-xs">
            <label className="font-bold text-textPrimary">Dán dữ liệu (Họ tên, Giới tính, Ngày sinh):</label>
            <textarea
              rows={8}
              placeholder={`Nguyễn Văn An\nTrần Minh Anh, Nữ, 22/07/2014\nLê Văn Bình, Nam, 10/11/2014`}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="w-full p-3 rounded-xl border border-border text-xs font-mono focus:outline-none focus:border-primary"
            />
            <p className="text-[11px] text-textSecondary">
              💡 Mẹo: Thầy/Cô có thể bôi đen và sao chép cột Họ và tên trực tiếp từ file Excel rồi dán vào ô trên.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border text-xs">
            <button
              type="button"
              onClick={() => setIsImportOpen(false)}
              className="px-4 py-2 rounded-xl border border-border hover:bg-slate-50 font-semibold text-textSecondary"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleQuickImport}
              disabled={!importText.trim()}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold disabled:opacity-50"
            >
              Import ngay vào lớp
            </button>
          </div>
        </div>
      </EduFlowModal>



      {/* 7. MODAL SỬA THÔNG TIN HỌC SINH */}
      <EduFlowModal
        isOpen={isEditStudentOpen && !!editingStudent}
        onClose={() => setIsEditStudentOpen(false)}
        title="Sửa thông tin học sinh"
        subtitle={currentClass?.name ? `Lớp: ${currentClass.name}` : undefined}
        icon={<Pencil className="h-5 w-5 text-primary" />}
        maxWidth="max-w-md"
        disabled={isSubmitting}
      >
        <form onSubmit={handleUpdateStudentSubmit} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-bold text-textPrimary">Họ và tên học sinh *</label>
            <input
              type="text"
              required
              value={editStudentName}
              onChange={(e) => setEditStudentName(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-semibold"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-textPrimary">Mã định danh / SBD</label>
              <input
                type="text"
                value={editStudentCode}
                onChange={(e) => setEditStudentCode(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-textPrimary">Giới tính</label>
              <select
                value={editStudentGender}
                onChange={(e) => setEditStudentGender(e.target.value as 'Nam' | 'Nữ')}
                className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
              >
                <option value="Nam">Nam</option>
                <option value="Nữ">Nữ</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-textPrimary">Ngày sinh</label>
              <input
                type="text"
                placeholder="DD/MM/YYYY"
                value={editStudentDob}
                onChange={(e) => setEditStudentDob(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-textPrimary">Trạng thái học tập</label>
              <select
                value={editStudentStatus}
                onChange={(e) => setEditStudentStatus(e.target.value as 'Đang học' | 'Nghỉ học' | 'Chuyển trường')}
                className="w-full p-2.5 rounded-xl border border-border text-xs focus:outline-none focus:border-primary"
              >
                <option value="Đang học">Đang học</option>
                <option value="Nghỉ học">Nghỉ học</option>
                <option value="Chuyển trường">Chuyển trường</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsEditStudentOpen(false)}
              className="px-4 py-2 rounded-xl border border-border hover:bg-slate-50 font-semibold text-textSecondary disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold disabled:opacity-50 flex items-center gap-1.5"
            >
              {isSubmitting && <span className="inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />}
              <span>{isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
            </button>
          </div>
        </form>
      </EduFlowModal>
    </div>
  );
};
