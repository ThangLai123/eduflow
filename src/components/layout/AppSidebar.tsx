import React from 'react';
import { 
  LayoutDashboard, 
  Edit3, 
  FileCheck2, 
  BarChart2, 
  BookOpen,
  Presentation,
  HelpCircle,
  Settings as SettingsIcon, 
  MessageSquareHeart,
  CreditCard,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  X
} from 'lucide-react';
import type { NavTab } from '../../types';

interface AppSidebarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  lockedTabs?: Partial<Record<NavTab, string>>;
  isCollapsedDesktop?: boolean;
  onToggleCollapseDesktop?: () => void;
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
  lockedTabs,
  isCollapsedDesktop = false,
  onToggleCollapseDesktop,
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
      id: 'lesson_plans',
      label: 'Soạn giáo án AI',
      icon: BookOpen,
    },
    {
      id: 'lecture_assistant',
      label: 'Trợ lý thuyết giảng AI',
      icon: Presentation,
    },
    {
      id: 'quick_questions',
      label: 'Trợ lý hỏi đáp nhanh',
      icon: HelpCircle,
    },
    {
      id: 'pricing',
      label: 'Gói dịch vụ & Bảng giá',
      icon: CreditCard,
      isDividerBefore: true,
    },
    {
      id: 'feedback',
      label: 'Góp ý & Phản hồi',
      icon: MessageSquareHeart,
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
        className={`fixed top-0 bottom-0 left-0 z-50 w-60 ${
          isCollapsedDesktop ? 'lg:w-[68px]' : 'lg:w-[228px]'
        } h-[100dvh] min-h-[100dvh] bg-surface border-r border-border flex flex-col justify-between transition-all duration-200 ease-in-out lg:static lg:h-auto lg:min-h-0 lg:translate-x-0 ${
          isOpenMobile ? 'translate-x-0 shadow-xl' : '-translate-x-full'
        }`}
      >
        {/* Phần đầu: Logo EduFlow gọn gàng & Nút đóng mobile / thu gọn laptop */}
        <div>
          <div className={`h-16 sm:h-[68px] lg:h-[54px] ${isCollapsedDesktop ? 'lg:px-2 lg:justify-center' : 'px-4 justify-between'} border-b border-border flex items-center gap-1`}>
            <div 
              onClick={() => handleItemClick('overview')}
              className="flex items-center cursor-pointer select-none group min-w-0"
              title="EduFlow – Phần mềm hỗ trợ giáo viên"
            >
              {isCollapsedDesktop ? (
                <img
                  src="/branding/eduflow-icon.png"
                  alt="EduFlow"
                  className="hidden lg:block h-8 w-8 object-contain shrink-0 group-hover:opacity-90 transition-opacity"
                />
              ) : null}
              <img
                src="/branding/eduflow-logo.png"
                alt="EduFlow – Phần mềm hỗ trợ giáo viên"
                className={`${isCollapsedDesktop ? 'lg:hidden' : ''} h-7 w-auto max-w-[148px] object-contain shrink-0 group-hover:opacity-90 transition-opacity`}
              />
            </div>

            {onToggleCollapseDesktop && !isCollapsedDesktop && (
              <button
                type="button"
                onClick={onToggleCollapseDesktop}
                className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-textSecondary hover:text-textPrimary hover:bg-slate-100 transition cursor-pointer shrink-0"
                title="Thu gọn thanh bên"
                aria-label="Thu gọn thanh bên"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}

            {/* Nút đóng trên mobile/tablet */}
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-textSecondary hover:text-textPrimary hover:bg-slate-100 transition active:scale-95"
              title="Đóng thanh điều hướng"
              aria-label="Đóng thanh điều hướng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Danh sách Menu Items */}
          <nav className="p-2.5 space-y-0.5 overflow-y-auto max-h-[calc(100dvh-7.5rem)] no-scrollbar">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id || (item.id === 'overview' && currentTab === 'home');
              const lockBadge = lockedTabs?.[item.id];

              return (
                <React.Fragment key={item.id}>
                  {item.isDividerBefore && (
                    <div className="my-1.5 border-t border-slate-100" />
                  )}
                  <button
                    type="button"
                    onClick={() => handleItemClick(item.id)}
                    className={`w-full min-h-[44px] lg:min-h-0 lg:h-9 group flex items-center ${
                      isCollapsedDesktop ? 'lg:justify-center lg:px-0' : 'gap-2.5 px-2.5'
                    } py-2 lg:py-1.5 rounded-lg text-[13px] font-medium transition-all active:scale-98 ${
                      isActive
                        ? 'bg-primary text-white shadow-2xs font-semibold'
                        : 'text-textSecondary hover:text-textPrimary hover:bg-slate-100/80'
                    }`}
                    title={lockBadge ? `${item.label} (Thuộc gói ${lockBadge})` : item.label}
                  >
                    <Icon className={`h-4 w-4 shrink-0 transition-transform ${isActive ? 'text-white' : 'text-textSecondary group-hover:text-primary'}`} />
                    <span className={`truncate flex-1 text-left ${isCollapsedDesktop ? 'lg:hidden' : ''}`}>{item.label}</span>
                    {lockBadge && (
                      <span
                        className={`${isCollapsedDesktop ? 'lg:hidden' : 'inline-flex'} items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        <Lock className="h-2.5 w-2.5" />
                        <span>{lockBadge}</span>
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Chân Sidebar: Trạng thái kết nối & nút mở rộng khi đang thu gọn */}
        <div className="px-3.5 py-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+0.625rem)] border-t border-border bg-slate-50/50">
          {isCollapsedDesktop && onToggleCollapseDesktop ? (
            <button
              type="button"
              onClick={onToggleCollapseDesktop}
              className="hidden lg:flex w-full h-8 items-center justify-center rounded-lg text-textSecondary hover:text-primary hover:bg-slate-100 transition cursor-pointer"
              title="Mở rộng thanh bên"
              aria-label="Mở rộng thanh bên"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex items-center gap-2 text-[11px] text-textSecondary font-medium">
              <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
              <span>Hệ thống trực tuyến</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
