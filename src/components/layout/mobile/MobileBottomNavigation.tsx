import React from 'react';
import {
  Home,
  Edit3,
  BookOpen,
  FolderOpen,
  User,
} from 'lucide-react';
import type { NavTab } from '../../../types';

export type MobileNavGroup = 'home' | 'grading' | 'teaching' | 'documents' | 'account';

interface MobileBottomNavigationProps {
  currentTab: NavTab;
  hidden?: boolean;
  onSelectHome: () => void;
  onSelectGrading: () => void;
  onOpenTeachingHub: () => void;
  onOpenDocumentsHub: () => void;
  onSelectAccount: () => void;
}

export function getActiveMobileNavGroup(tab: NavTab): MobileNavGroup {
  if (tab === 'overview' || tab === 'home') return 'home';
  if (tab === 'grading' || tab === 'classes_students' || tab === 'analytics') return 'grading';
  if (
    tab === 'lesson_plans' ||
    tab === 'lecture_assistant' ||
    tab === 'quick_questions' ||
    tab === 'ai_exam_creator'
  ) {
    return 'teaching';
  }
  if (tab === 'exam_grading' || tab === 'saved_exams' || tab === 'exam_practice' || tab === 'question_bank') {
    return 'documents';
  }
  return 'account';
}

export const MobileBottomNavigation: React.FC<MobileBottomNavigationProps> = ({
  currentTab,
  hidden = false,
  onSelectHome,
  onSelectGrading,
  onOpenTeachingHub,
  onOpenDocumentsHub,
  onSelectAccount,
}) => {
  if (hidden) return null;

  const activeGroup = getActiveMobileNavGroup(currentTab);

  const items: Array<{
    id: MobileNavGroup;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
  }> = [
    { id: 'home', label: 'Trang chủ', icon: Home, onClick: onSelectHome },
    { id: 'grading', label: 'Nhập điểm', icon: Edit3, onClick: onSelectGrading },
    { id: 'teaching', label: 'Giảng dạy', icon: BookOpen, onClick: onOpenTeachingHub },
    { id: 'documents', label: 'Tài liệu', icon: FolderOpen, onClick: onOpenDocumentsHub },
    { id: 'account', label: 'Cá nhân', icon: User, onClick: onSelectAccount },
  ];

  return (
    <nav
      aria-label="Điều hướng chính trên di động"
      className="ef-app-chrome md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface/95 backdrop-blur-md border-t border-border shadow-[0_-2px_12px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]"
    >
      <div className="grid grid-cols-5 h-[58px] max-w-lg mx-auto">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeGroup === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] px-1 transition active:scale-95 cursor-pointer select-none ${
                isActive ? 'text-primary' : 'text-textSecondary hover:text-textPrimary'
              }`}
            >
              {isActive && (
                <span
                  className="absolute top-0 left-1/2 -translate-x-1/2 h-[2.5px] w-7 rounded-full bg-primary"
                  aria-hidden="true"
                />
              )}
              <Icon className={`h-[19px] w-[19px] shrink-0 ${isActive ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
              <span className={`text-[10px] leading-tight truncate max-w-full ${isActive ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
