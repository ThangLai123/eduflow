import React, { useState } from 'react';
import { 
  Users, 
  UserPlus, 
  GraduationCap, 
  Download, 
  Upload, 
  ChevronRight, 
  Clock,
  ArrowRight
} from 'lucide-react';
import { StatusBadge } from '../ui/StatusBadge';
import type { NavTab } from '../../types';

interface ClassesStudentsViewProps {
  onNavigate?: (tab: NavTab) => void;
}

export const ClassesStudentsView: React.FC<ClassesStudentsViewProps> = ({ onNavigate }) => {
  const [selectedClass, setSelectedClass] = useState<string>('6A1');

  const classesList = [
    { id: '6A1', name: 'Lớp 6A1', grade: '6', studentCount: 38, teacher: 'Nguyễn Văn An' },
    { id: '6A2', name: 'Lớp 6A2', grade: '6', studentCount: 37, teacher: 'Trần Thị Mai' },
    { id: '7A1', name: 'Lớp 7A1', grade: '7', studentCount: 40, teacher: 'Lê Hoàng Nam' },
  ];

  const sampleStudents = [
    { stt: 1, id: 'HS0601', name: 'Nguyễn Văn An', gender: 'Nam', dob: '15/03/2014', avgScore: 8.4, status: 'Đang học' },
    { stt: 2, id: 'HS0602', name: 'Trần Minh Anh', gender: 'Nữ', dob: '22/07/2014', avgScore: 9.6, status: 'Đang học' },
    { stt: 3, id: 'HS0603', name: 'Lê Văn Bình', gender: 'Nam', dob: '10/11/2014', avgScore: 7.2, status: 'Đang học' },
    { stt: 4, id: 'HS0604', name: 'Phạm Minh Khoa', gender: 'Nam', dob: '05/01/2014', avgScore: 8.0, status: 'Đang học' },
    { stt: 5, id: 'HS0605', name: 'Hoàng Thu Thảo', gender: 'Nữ', dob: '19/09/2014', avgScore: 9.1, status: 'Đang học' },
  ];

  return (
    <div className="mx-auto max-w-6xl pb-12 space-y-5 animate-in fade-in duration-150">
      {/* Header phân hệ */}
      <div className="rounded-2xl border border-border bg-surface p-4 sm:p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
              <Users className="h-4 w-4" />
            </span>
            <h1 className="text-base sm:text-lg font-bold text-textPrimary tracking-tight">
              Quản lý Lớp học & Danh sách Học sinh
            </h1>
            <StatusBadge status="building" size="sm" />
          </div>
          <p className="text-xs text-textSecondary max-w-2xl">
            Quản lý hồ sơ lớp chủ nhiệm và các lớp bộ môn. Khớp mã định danh học sinh chuẩn Bộ GD&ĐT để tự động điền bảng điểm và đồng bộ điểm thi sau khi chấm bài từ hình ảnh.
          </p>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('grading')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-95 shrink-0 self-start md:self-center"
          >
            <span>Nhập điểm cho lớp ngay</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Thông báo tính năng đang kết nối */}
      <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-teal-900 flex items-start gap-3">
        <Clock className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-teal-900">
            Dữ liệu lớp học sẽ được dùng làm căn cứ tự động ghép tên học sinh khi quét bài thi
          </p>
          <p className="text-teal-800 text-[11px] leading-relaxed">
            Giáo viên có thể xuất danh sách lớp ra file Excel chuẩn để nhập điểm offline hoặc dùng trực tiếp trong phân hệ <strong className="cursor-pointer underline" onClick={() => onNavigate && onNavigate('grading')}>"Nhập điểm nhanh"</strong>.
          </p>
        </div>
      </div>

      {/* Grid Danh sách lớp & Bảng học sinh */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Cột trái: Danh sách lớp */}
        <div className="lg:col-span-1 rounded-2xl border border-border bg-surface p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <h3 className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
              <GraduationCap className="h-4 w-4 text-primary" />
              <span>Danh mục lớp</span>
            </h3>
            <span className="text-[10px] text-textSecondary font-semibold">3 lớp</span>
          </div>

          <div className="space-y-1.5">
            {classesList.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => setSelectedClass(cls.id)}
                className={`w-full p-2.5 rounded-xl border text-left transition flex items-center justify-between ${
                  selectedClass === cls.id
                    ? 'border-primary bg-primary-light/50 font-bold text-primary shadow-2xs'
                    : 'border-border bg-surface text-textSecondary hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold text-textPrimary">{cls.name}</div>
                  <div className="text-[10px] text-textSecondary font-normal mt-0.5">{cls.studentCount} học sinh • Khối {cls.grade}</div>
                </div>
                <ChevronRight className="h-4 w-4 text-textSecondary" />
              </button>
            ))}
          </div>

          <button
            type="button"
            className="w-full h-8 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-primary hover:bg-slate-50 transition flex items-center justify-center gap-1.5"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Thêm lớp mới</span>
          </button>
        </div>

        {/* Cột phải: Bảng danh sách học sinh lớp đang chọn */}
        <div className="lg:col-span-3 rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-textPrimary">
                Danh sách học sinh – {classesList.find(c => c.id === selectedClass)?.name}
              </h2>
              <p className="text-[11px] text-textSecondary mt-0.5">
                Tổng số: {classesList.find(c => c.id === selectedClass)?.studentCount} học sinh • GVCN: {classesList.find(c => c.id === selectedClass)?.teacher}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                className="h-8 px-2.5 rounded-lg border border-border bg-surface hover:bg-slate-50 text-xs font-semibold text-textSecondary hover:text-textPrimary transition flex items-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Xuất Excel</span>
              </button>

              <button
                type="button"
                className="h-8 px-2.5 rounded-lg border border-border bg-surface hover:bg-slate-50 text-xs font-semibold text-textSecondary hover:text-textPrimary transition flex items-center gap-1.5"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import DS</span>
              </button>
            </div>
          </div>

          {/* Bảng dữ liệu học sinh */}
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-textSecondary font-semibold border-b border-border text-[11px]">
                  <th className="p-2.5 w-12 text-center">STT</th>
                  <th className="p-2.5 w-24">Mã định danh</th>
                  <th className="p-2.5">Họ và tên học sinh</th>
                  <th className="p-2.5 w-20">Giới tính</th>
                  <th className="p-2.5 w-28">Ngày sinh</th>
                  <th className="p-2.5 w-24 text-center">ĐTB kỳ trước</th>
                  <th className="p-2.5 w-24 text-center">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sampleStudents.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/60 transition">
                    <td className="p-2.5 text-center font-mono text-textSecondary">{st.stt}</td>
                    <td className="p-2.5 font-mono text-primary font-bold">{st.id}</td>
                    <td className="p-2.5 font-semibold text-textPrimary">{st.name}</td>
                    <td className="p-2.5 text-textSecondary">{st.gender}</td>
                    <td className="p-2.5 text-textSecondary font-mono">{st.dob}</td>
                    <td className="p-2.5 text-center font-bold text-emerald-700">{st.avgScore}</td>
                    <td className="p-2.5 text-center">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {st.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
