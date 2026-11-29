import React from 'react';
import { AlertCircle, Clock, Lock, RefreshCw, Sparkles } from 'lucide-react';
import { useEntitlements } from '../hooks/useEntitlements';
import type { FeatureCode } from '../config/subscriptionPlans';

export interface FeatureGateProps {
  /** Mã quyền chuẩn hóa từ Phase 01 (VD: lesson_plan.create_period, lecture.generate) */
  featureCode: FeatureCode;
  /** Nội dung hiển thị khi được cấp quyền */
  children: React.ReactNode;
  /** Nội dung thay thế khi tài khoản không có quyền */
  fallback?: React.ReactNode;
  /** Đánh dấu tính năng đang phát triển (chưa triển khai đầy đủ ở Phase hiện tại) */
  featureStatus?: 'active' | 'coming_soon';
  /** Tên hiển thị thân thiện của chức năng (tùy chọn) */
  featureLabel?: string;
  /** Gói yêu cầu để gợi ý người dùng xem bảng giá (tùy chọn) */
  requiredPlanLabel?: 'BASIC' | 'PLUS';
  /** Điều hướng sang trang Bảng giá */
  onViewPricing?: () => void;
}

/**
 * FeatureGate: Component chuẩn kiểm soát hiển thị theo mã quyền từ Supabase RPC.
 *
 * Lưu ý bảo mật:
 * - Không bao giờ tự mở quyền khi RPC thất bại hoặc đang tải.
 * - Chỉ là lớp trải nghiệm UI (UX); các API AI ở Phase 03+ bắt buộc tự kiểm tra
 *   entitlement ở tầng Server / Edge Function.
 */
export const FeatureGate: React.FC<FeatureGateProps> = ({
  featureCode,
  children,
  fallback,
  featureStatus = 'active',
  featureLabel,
  requiredPlanLabel,
  onViewPricing,
}) => {
  const { loading, error, isReady, hasFeature, refresh } = useEntitlements();

  // 1. Trạng thái đang tải quyền từ Supabase RPC
  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl border border-border bg-surface p-5 shadow-xs flex items-center gap-3 text-xs text-textSecondary"
      >
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent shrink-0" />
        <span>Đang kiểm tra quyền sử dụng gói dịch vụ...</span>
      </div>
    );
  }

  // 2. Trạng thái lỗi RPC / mất mạng -> TUYỆT ĐỐI không tự mở quyền
  if (!isReady || error) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 sm:p-5 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-amber-950">
              Chưa xác minh được quyền truy cập tính năng
            </p>
            <p className="text-amber-800 leading-relaxed">
              {error || 'Không thể tải thông tin gói sử dụng từ máy chủ. Vui lòng thử tải lại.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-amber-900 font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Thử lại</span>
        </button>
      </div>
    );
  }

  const allowed = hasFeature(featureCode);

  // 3. Chức năng thuộc lộ trình chưa triển khai xong -> báo trung thực "Đang phát triển"
  if (featureStatus === 'coming_soon') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
            <Clock className="h-3 w-3" />
            <span>Đang phát triển</span>
          </span>
          {requiredPlanLabel && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-primary border border-blue-200 text-[11px] font-bold">
              <Sparkles className="h-3 w-3" />
              <span>Gói {requiredPlanLabel}</span>
            </span>
          )}
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-textPrimary">
            {featureLabel || 'Tính năng đang được hoàn thiện'}
          </h3>
          <p className="text-textSecondary leading-relaxed">
            {allowed
              ? 'Tài khoản của Thầy/Cô đã có quyền cho tính năng này. Công cụ sẽ được mở ngay khi hoàn tất phát triển.'
              : 'Tính năng đang trong lộ trình triển khai EduFlow V2. Thầy/Cô có thể xem chi tiết quyền lợi tại trang Bảng giá.'}
          </p>
        </div>
        {onViewPricing && (
          <div>
            <button
              type="button"
              onClick={onViewPricing}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-border bg-surface hover:bg-slate-100 text-xs font-bold text-textPrimary transition cursor-pointer"
            >
              Xem bảng giá
            </button>
          </div>
        )}
      </div>
    );
  }

  // 4. Không có quyền trong danh sách entitlements từ RPC
  if (!allowed) {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }

    return (
      <div className="rounded-2xl border border-slate-200 bg-surface p-5 shadow-xs space-y-3 text-xs">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600 shrink-0">
            <Lock className="h-4 w-4" />
          </span>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-textPrimary">
              {featureLabel
                ? `${featureLabel} chưa có trong gói hiện tại`
                : 'Tính năng chưa nằm trong gói hiện tại'}
            </h3>
            <p className="text-textSecondary leading-relaxed">
              {requiredPlanLabel
                ? `Tính năng này thuộc gói ${requiredPlanLabel}. Xem bảng giá để tìm hiểu chi tiết quyền lợi và lộ trình mở đăng ký.`
                : 'Vui lòng xem trang Bảng giá để biết các gói hỗ trợ tính năng này.'}
            </p>
          </div>
        </div>
        {onViewPricing && (
          <div>
            <button
              type="button"
              onClick={onViewPricing}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition cursor-pointer"
            >
              Xem bảng giá
            </button>
          </div>
        )}
      </div>
    );
  }

  // 5. Được phép truy cập
  return <>{children}</>;
};

export default FeatureGate;
