import React, { useState } from 'react';
import { Users, Edit3 } from 'lucide-react';
import { ClassManagementView } from './ClassManagementView';
import { GradingView } from './GradingView';
import type { NavTab, StudentGradeRow, MetaInfo, ClassItem } from '../types';

interface ClassAndGradingUnifiedViewProps {
  rows: StudentGradeRow[];
  setRows: React.Dispatch<React.SetStateAction<StudentGradeRow[]>>;
  meta: MetaInfo;
  setMeta: React.Dispatch<React.SetStateAction<MetaInfo>>;
  selectedClassId?: string;
  selectedExamTitle?: string;
  onNavigate?: (tab: NavTab) => void;
  onSelectClassForGrading?: (cls: ClassItem) => void;
  initialActiveSubTab?: 'classes' | 'grading';
}

export const ClassAndGradingUnifiedView: React.FC<ClassAndGradingUnifiedViewProps> = ({
  rows,
  setRows,
  meta,
  setMeta,
  selectedClassId,
  selectedExamTitle,
  onNavigate,
  onSelectClassForGrading,
  initialActiveSubTab = 'classes'
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'classes' | 'grading'>(initialActiveSubTab);
  const [activeClassId, setActiveClassId] = useState<string | undefined>(selectedClassId);

  React.useEffect(() => {
    if (selectedClassId) {
      setActiveClassId(selectedClassId);
    }
  }, [selectedClassId]);

  React.useEffect(() => {
    if (initialActiveSubTab) {
      setActiveSubTab(initialActiveSubTab);
    }
  }, [initialActiveSubTab]);

  // Xử lý khi người dùng chọn một lớp từ danh sách để chuyển sang nhập điểm
  const handleSelectClass = (cls: ClassItem) => {
    setActiveClassId(cls.id);
    if (onSelectClassForGrading) {
      onSelectClassForGrading(cls);
    }
    setActiveSubTab('grading');
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* Tab chuyển đổi: Lớp học của tôi | Nhập điểm nhanh */}
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1">
          <button
            type="button"
            onClick={() => setActiveSubTab('classes')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition active:scale-95 ${
              activeSubTab === 'classes'
                ? 'bg-surface text-teal-800 shadow-xs font-bold border border-teal-200'
                : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            <Users className="h-4 w-4 text-teal-600" />
            <span>Lớp học của tôi</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('grading')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition active:scale-95 ${
              activeSubTab === 'grading'
                ? 'bg-surface text-primary shadow-xs font-bold border border-primary/20'
                : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            <Edit3 className="h-4 w-4 text-primary" />
            <span>Nhập điểm nhanh</span>
          </button>
        </div>
      </div>

      {/* Nội dung Khu vực A: Lớp học của tôi */}
      <div className={activeSubTab === 'classes' ? 'block' : 'hidden'}>
        <ClassManagementView
          onNavigate={onNavigate}
          onSelectClassForGrading={handleSelectClass}
        />
      </div>

      {/* Nội dung Khu vực B: Nhập điểm nhanh */}
      <div className={activeSubTab === 'grading' ? 'block' : 'hidden'}>
        <GradingView
          rows={rows}
          setRows={setRows}
          meta={meta}
          setMeta={setMeta}
          initialClassId={activeClassId}
          initialExamTitle={selectedExamTitle}
        />
      </div>
    </div>
  );
};
