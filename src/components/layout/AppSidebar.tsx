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
  Users,
  Gift,
  BookMarked,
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
      id: 'my_group',
      label: 'Nhóm của tôi',
      icon: Users,
    },
    {
      id: 'offers',
      label: 'Ưu đãi & Giới thiệu',
      icon: Gift,
    },
    {
      id: 'help',
      label: 'Hướng dẫn',
      icon: BookMarked,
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

      {/* Sidebar Container: Mobile Drawer (<768px) -> Tablet Navigation Rail (768-1023px) -> Full Collapsible Sidebar (>=1024px) */}
      <aside 
        aria-label="Điều hướng phân hệ"
        className={`ef-app-chrome ${
          isOpenMobile
            ? 'fixed top-0 bottom-0 left-0 z-50 w-60 translate-x-0 shadow-xl'
            : 'fixed top-0 bottom-0 left-0 z-50 w-60 -translate-x-full md:static md:translate-x-0 md:w-[68px]'
        } ${
          isCollapsedDesktop ? 'lg:w-[68px]' : 'lg:w-[228px]'
        } h-[var(--ef-vvh,100dvh)] bg-surface border-r border-border flex flex-col justify-between transition-all duration-200 ease-in-out md:h-auto md:min-h-0 pt-[env(safe-area-inset-top,0px)] lg:pt-0 pl-[env(safe-area-inset-left,0px)]`}
      >
        {/* Phần đầu: Logo EduFlow gọn gàng & Nút đóng mobile / thu gọn laptop */}
        <div>
          <div className={`h-16 sm:h-[68px] md:h-[54px] ${
            isOpenMobile
              ? 'px-4 justify-between'
              : isCollapsedDesktop
                ? 'md:px-2 md:justify-center'
                : 'md:px-2 md:justify-center lg:px-4 lg:justify-between'
          } border-b border-border flex items-center gap-1`}>
            <div 
              onClick={() => handleItemClick('overview')}
              className="flex items-center cursor-pointer select-none group min-w-0"
              title="EduFlow – Phần mềm hỗ trợ giáo viên"
            >
              {/* Icon-only logo trên Tablet Rail (768-1023px khi không mở drawer) hoặc Desktop thu gọn */}
              <img
                src="/branding/eduflow-icon.png"
                alt="EduFlow"
                className={`${
                  isOpenMobile
                    ? 'hidden'
                    : isCollapsedDesktop
                      ? 'hidden md:block'
                      : 'hidden md:block lg:hidden'
                } h-8 w-8 object-contain shrink-0 group-hover:opacity-90 transition-opacity`}
              />
              {/* Full logo trên Mobile Drawer hoặc Desktop mở rộng */}
              <img
                src="/branding/eduflow-logo.png"
                alt="EduFlow – Phần mềm hỗ trợ giáo viên"
                className={`${
                  isOpenMobile
                    ? 'block'
                    : isCollapsedDesktop
                      ? 'md:hidden'
                      : 'md:hidden lg:block'
                } h-7 w-auto max-w-[148px] object-contain shrink-0 group-hover:opacity-90 transition-opacity`}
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

            {/* Nút đóng khi mở dạng drawer trên mobile/tablet */}
            {isOpenMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-textSecondary hover:text-textPrimary hover:bg-slate-100 transition active:scale-95"
                title="Đóng thanh điều hướng"
                aria-label="Đóng thanh điều hướng"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Danh sách Menu Items */}
          <nav className="ef-scroll-y p-2 space-y-0.5 overflow-y-auto max-h-[calc(var(--ef-vvh,100dvh)-7.5rem)] no-scrollbar">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id || (item.id === 'overview' && currentTab === 'home');
              const lockBadge = lockedTabs?.[item.id];
              const isRailMode = !isOpenMobile;

              return (
                <React.Fragment key={item.id}>
                  {item.isDividerBefore && (
                    <div className="my-1.5 border-t border-slate-100" />
                  )}
                  <button
                    type="button"
                    onClick={() => handleItemClick(item.id)}
                    className={`w-full min-h-[44px] lg:min-h-0 lg:h-9 group flex items-center ${
                      isRailMode
                        ? isCollapsedDesktop
                          ? 'md:justify-center md:px-0'
                          : 'md:justify-center md:px-0 lg:justify-start lg:gap-2.5 lg:px-2.5'
                        : 'gap-2.5 px-2.5'
                    } py-2 lg:py-1.5 rounded-lg text-[13px] font-medium transition-all active:scale-95 ${
                      isActive
                        ? 'bg-primary text-white shadow-2xs font-semibold'
                        : 'text-textSecondary hover:text-textPrimary hover:bg-slate-100/80'
                    }`}
                    title={lockBadge ? `${item.label} (Thuộc gói ${lockBadge})` : item.label}
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <Icon className={`h-[18px] w-[18px] lg:h-4 lg:w-4 shrink-0 transition-transform ${isActive ? 'text-white' : 'text-textSecondary group-hover:text-primary'}`} />
                    <span
                      className={`truncate flex-1 text-left ${
                        isRailMode
                          ? isCollapsedDesktop
                            ? 'md:hidden'
                            : 'md:hidden lg:inline'
                          : ''
                      }`}
                    >
                      {item.label}
                    </span>
                    {lockBadge && (
                      <span
                        className={`${
                          isRailMode
                            ? isCollapsedDesktop
                              ? 'md:hidden'
                              : 'md:hidden lg:inline-flex'
                            : 'inline-flex'
                        } items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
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
        <div className="px-3 py-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+0.625rem)] border-t border-border bg-slate-50/50">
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
            <div className={`flex items-center ${!isOpenMobile ? 'md:justify-center lg:justify-start' : ''} gap-2 text-[11px] text-textSecondary font-medium`}>
              <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" title="Hệ thống trực tuyến" />
              <span className={!isOpenMobile ? 'md:hidden lg:inline' : ''}>Hệ thống trực tuyến</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
