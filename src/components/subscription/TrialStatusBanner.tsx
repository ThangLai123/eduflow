import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  computeServerSyncedRemainingSeconds,
  formatTrialCountdown,
  submitTrialExceptionRequest,
  type MyTrialStatusData,
} from '../../services/trialService';
import { formatVietnamDateTime } from '../../services/paymentOrderService';

interface TrialStatusBannerProps {
  trialStatus: MyTrialStatusData | null;
  justActivated?: boolean;
  defaultSchoolName?: string;
  onDismissWelcome?: () => void;
  onExploreFeatures?: () => void;
  onSelectPlan?: (planCode: 'basic' | 'plus') => void;
  onRefresh?: () => Promise<void>;
}

export const TrialStatusBanner: React.FC<TrialStatusBannerProps> = ({
  trialStatus,
  justActivated = false,
  defaultSchoolName = '',
  onDismissWelcome,
  onExploreFeatures,
  onSelectPlan,
  onRefresh,
}) => {
  const [remainingSec, setRemainingSec] = useState<number>(() =>
    trialStatus
      ? computeServerSyncedRemainingSeconds(trialStatus.trialExpiresAt, trialStatus.serverOffsetMs)
      : 0
  );
  const [supportOpen, setSupportOpen] = useState(false);
  const [schoolName, setSchoolName] = useState(defaultSchoolName);
  const [teacherNote, setTeacherNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [supportMsg, setSupportMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!trialStatus || trialStatus.accountTierState !== 'PLUS_TRIAL') {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      setRemainingSec(
        computeServerSyncedRemainingSeconds(trialStatus.trialExpiresAt, trialStatus.serverOffsetMs)
      );
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [trialStatus]);

  if (!trialStatus) return null;

  const handleSubmitSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (teacherNote.trim().length < 8) {
      setSupportMsg({ type: 'err', text: 'Vui lòng mô tả ngắn gọn tình huống (tối thiểu 8 ký tự).' });
      return;
    }
    setSubmitting(true);
    setSupportMsg(null);
    const res = await submitTrialExceptionRequest(schoolName, teacherNote);
    setSubmitting(false);
    if (res.ok) {
      setSupportMsg({
        type: 'ok',
        text: 'Đã gửi yêu cầu xác minh tới quản trị viên EduFlow. Chúng tôi sẽ kiểm tra và phản hồi sớm.',
      });
      setTeacherNote('');
      if (onRefresh) await onRefresh();
    } else {
      setSupportMsg({ type: 'err', text: res.error || 'Không thể gửi yêu cầu hỗ trợ.' });
    }
  };

  // 1. Thông báo vừa kích hoạt PLUS dùng thử 24 giờ
  if (justActivated && trialStatus.accountTierState === 'PLUS_TRIAL') {
    return (
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-blue-50 to-white p-3.5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-primary text-white flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-textPrimary">
                Bạn đã được trải nghiệm EduFlow PLUS miễn phí trong {trialStatus.configuredDurationHours} giờ.
              </p>
              <p className="text-xs text-textSecondary mt-0.5">
                Hạn mức trải nghiệm: {trialStatus.trialAiRemaining}/{trialStatus.trialAiLimit} lượt AI • Hết hạn lúc{' '}
                {formatVietnamDateTime(trialStatus.trialExpiresAt)} • Không tự động gia hạn.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onExploreFeatures && (
              <button
                type="button"
                onClick={onExploreFeatures}
                className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition cursor-pointer"
              >
                Khám phá tính năng
              </button>
            )}
            {onDismissWelcome && (
              <button
                type="button"
                onClick={onDismissWelcome}
                className="p-1.5 rounded-lg text-textSecondary hover:bg-slate-200/60 transition cursor-pointer"
                aria-label="Đóng thông báo"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. Đang trong thời gian PLUS dùng thử (server-synced countdown + quota riêng + nút đăng ký BASIC/PLUS)
  if (trialStatus.accountTierState === 'PLUS_TRIAL' && remainingSec > 0) {
    return (
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                  PLUS dùng thử
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-800 bg-white border border-indigo-200 px-2 py-0.5 rounded-full">
                  <Clock className="h-3 w-3" />
                  Còn {formatTrialCountdown(remainingSec)}
                </span>
              </div>
              <p className="text-xs text-textSecondary mt-1">
                AI dùng thử còn lại:{' '}
                <strong className="text-textPrimary">
                  {trialStatus.trialAiRemaining}/{trialStatus.trialAiLimit} lượt
                </strong>{' '}
                • Hết hạn:{' '}
                <strong className="text-textPrimary">
                  {formatVietnamDateTime(trialStatus.trialExpiresAt)}
                </strong>
              </p>
            </div>
          </div>

          {onSelectPlan && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSelectPlan('basic')}
                className="px-3 py-1.5 rounded-lg border border-border bg-white text-xs font-semibold text-textPrimary hover:bg-slate-50 transition cursor-pointer"
              >
                Đăng ký BASIC
              </button>
              <button
                type="button"
                onClick={() => onSelectPlan('plus')}
                className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition cursor-pointer"
              >
                Đăng ký PLUS
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3. Hết hạn PLUS dùng thử và chưa mua gói trả phí -> quay về FREE
  if (
    trialStatus.accountTierState === 'FREE' &&
    (trialStatus.trialStatus === 'expired' ||
      (trialStatus.trialStatus === 'active' && remainingSec === 0))
  ) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="min-w-0 text-xs">
            <p className="font-bold text-amber-950">
              Thời gian trải nghiệm PLUS đã kết thúc. Bạn đang sử dụng gói FREE.
            </p>
            <p className="text-amber-900/90 mt-0.5">
              Bạn có thể đăng ký BASIC hoặc PLUS để tiếp tục sử dụng AI. Mọi tài liệu đã tạo vẫn được giữ nguyên.
            </p>
          </div>
        </div>
        {onSelectPlan && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSelectPlan('basic')}
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-950 hover:bg-amber-100/50 transition cursor-pointer"
            >
              Đăng ký BASIC
            </button>
            <button
              type="button"
              onClick={() => onSelectPlan('plus')}
              className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition cursor-pointer"
            >
              Đăng ký PLUS
            </button>
          </div>
        )}
      </div>
    );
  }

  // 4. Không đủ điều kiện nhận dùng thử (KHÔNG tiết lộ chi tiết kỹ thuật chống lạm dụng)
  if (
    trialStatus.accountTierState === 'FREE' &&
    !trialStatus.hasTrialGrant &&
    (trialStatus.lastDecision === 'DENY_TRIAL' || trialStatus.lastDecision === 'REVIEW_REQUIRED')
  ) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="h-4 w-4 text-slate-600 shrink-0 mt-0.5" />
            <div className="text-xs min-w-0">
              <p className="font-semibold text-textPrimary">
                Tài khoản chưa đủ điều kiện nhận ưu đãi dùng thử. Bạn vẫn có thể sử dụng EduFlow FREE hoặc đăng ký gói dịch vụ.
              </p>
              {trialStatus.exceptionStatus === 'pending' && (
                <p className="text-blue-700 mt-1 font-medium">
                  Yêu cầu xác minh hỗ trợ của bạn đang chờ quản trị viên EduFlow xem xét.
                </p>
              )}
              {trialStatus.exceptionStatus === 'rejected' && (
                <p className="text-slate-600 mt-1">
                  Yêu cầu xác minh trước đó chưa được phê duyệt. Bạn vẫn có thể dùng FREE hoặc đăng ký gói dịch vụ bình thường.
                </p>
              )}
            </div>
          </div>

          {trialStatus.canRequestException && (
            <button
              type="button"
              onClick={() => setSupportOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-white text-xs font-semibold text-textPrimary hover:bg-slate-100 transition shrink-0 cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Liên hệ hỗ trợ
            </button>
          )}
        </div>

        {supportOpen && (
          <form onSubmit={handleSubmitSupport} className="rounded-lg border border-border bg-white p-3 space-y-2.5">
            <p className="text-xs font-semibold text-textPrimary">
              Gửi yêu cầu xác minh (dành cho giáo viên dùng chung máy tính hoặc mạng trường học)
            </p>
            <input
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="Tên trường / đơn vị công tác (không bắt buộc)"
              className="w-full rounded-lg border border-border px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            <textarea
              value={teacherNote}
              onChange={(e) => setTeacherNote(e.target.value)}
              rows={2}
              placeholder="Mô tả ngắn gọn (ví dụ: Tôi dùng chung máy tính tại phòng bộ môn trường THCS...)"
              className="w-full rounded-lg border border-border px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            {supportMsg && (
              <div
                className={`text-xs flex items-center gap-1.5 ${
                  supportMsg.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {supportMsg.type === 'ok' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{supportMsg.text}</span>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSupportOpen(false)}
                className="px-2.5 py-1.5 rounded-lg text-xs text-textSecondary hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3 w-3" />
                {submitting ? 'Đang gửi...' : 'Gửi xác minh'}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return null;
};
