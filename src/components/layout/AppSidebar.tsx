import React from 'react';
import { 
  LayoutDashboard, 
  Edit3, 
  FileCheck2, 
  BarChart2, 
  Settings as SettingsIcon, 
  MessageSquareHeart,
  X
} from 'lucide-react';
import type { NavTab } from '../../types';

interface AppSidebarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

interface SidebarMenuItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isDividerBefore?: boolean;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  currentTab,
  onSelectTab,
  isOpenMobile,
  onCloseMobile,
}) => {
  const menuItems: SidebarMenuItem[] = [
    {
      id: 'overview',
      label: 'Tổng quan',
      icon: LayoutDashboard,
    },
    {
      id: 'grading',
      label: 'Nhập điểm & Quản lý lớp',
      icon: Edit3,
    },
    {
      id: 'analytics',
      label: 'Tổng hợp & Phân tích',
      icon: BarChart2,
    },
    {
      id: 'exam_grading',
      label: 'Ra đề & Ngân hàng',
      icon: FileCheck2,
    },
    {
      id: 'feedback',
      label: 'Góp ý & Phản hồi',
      icon: MessageSquareHeart,
      isDividerBefore: true,
    },
    {
      id: 'settings',
      label: 'Cài đặt',
      icon: SettingsIcon,
    }
  ];

  const handleItemClick = (id: NavTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpenMobile && (
        <div 
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs lg:hidden transition-opacity duration-200"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside 
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 md:w-68 h-[100dvh] min-h-[100dvh] bg-surface border-r border-border flex flex-col justify-between transition-transform duration-200 ease-in-out lg:static lg:h-auto lg:min-h-0 lg:translate-x-0 ${
          isOpenMobile ? 'translate-x-0 shadow-xl' : '-translate-x-full'
        }`}
      >
        {/* Phần đầu: Logo EduFlow đầy đủ (Biểu tượng & Chữ mới) & Nút đóng mobile */}
        <div>
          <div className="h-16 sm:h-[68px] px-5 border-b border-border flex items-center justify-between">
            <div 
              onClick={() => handleItemClick('overview')}
              className="flex items-center cursor-pointer select-none group"
              title="EduFlow – Phần mềm hỗ trợ giáo viên"
            >
              <img
                src="/branding/eduflow-logo.png"
                alt="EduFlow – Phần mềm hỗ trợ giáo viên"
                className="h-8 sm:h-9 w-auto max-w-[165px] object-contain shrink-0 group-hover:opacity-90 transition-opacity"
              />
            </div>

            {/* Nút đóng trên mobile */}
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-textSecondary hover:text-textPrimary hover:bg-slate-100 transition active:scale-95"
              title="Đóng thanh điều hướng"
              aria-label="Đóng thanh điều hướng"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Danh sách Menu Items */}
          <nav className="p-3 space-y-1 overflow-y-auto max-h-[calc(100dvh-10rem)] no-scrollbar">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id || (item.id === 'overview' && currentTab === 'home');

              return (
                <React.Fragment key={item.id}>
                  {item.isDividerBefore && (
                    <div className="my-2 border-t border-slate-100" />
                  )}
                  <button
                    type="button"
                    onClick={() => handleItemClick(item.id)}
                    className={`w-full min-h-[44px] group flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all active:scale-98 ${
                      isActive
                        ? 'bg-primary text-white shadow-xs font-bold'
                        : 'text-textSecondary hover:text-textPrimary hover:bg-slate-100/80'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 transition-transform ${isActive ? 'text-white' : 'text-textSecondary group-hover:text-primary group-hover:scale-110'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Chân Sidebar: Trạng thái kết nối */}
        <div className="p-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+0.875rem)] border-t border-border bg-slate-50/50">
          <div className="flex items-center gap-2 text-xs text-textSecondary font-medium">
            <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
            <span>Hệ thống trực tuyến</span>
          </div>
        </div>
      </aside>
    </>
  );
};
