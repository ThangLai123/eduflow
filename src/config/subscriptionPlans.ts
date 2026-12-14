// ==============================================================================
// EDUFLOW V2 – CẤU HÌNH GÓI DỊCH VỤ, BẢNG GIÁ CHÍNH THỨC & MÃ QUYỀN
// ==============================================================================
// - Single Source of Truth cho Pricing UI và mô hình Feature Entitlements.
// - Bảng giá chính thức (số nguyên VND) do chủ dự án chốt:
//     + FREE : 0 đ (miễn phí lâu dài)
//     + BASIC: 99.000 đ (1 tháng) | 199.000 đ (3 tháng) | 899.000 đ (12 tháng)
//     + PLUS : 199.000 đ (1 tháng) | 399.000 đ (3 tháng) | 1.899.000 đ (12 tháng)
// - Trạng thái mở bán: giữ `is_purchasable = false` ở DB & "Chưa mở thanh toán"
//   cho tới khi tích hợp cổng thanh toán ở Phase Payment.
// - Lưu ý: Không gắn nhãn "Tiết kiệm nhất" hoặc "Giá tốt nhất" cho gói 1 năm.
// ==============================================================================

export type SubscriptionPlanCode = 'free' | 'basic' | 'plus';

export type BillingCycle = 'monthly' | 'quarterly' | 'yearly';

export type PlanAvailabilityStatus = 'active' | 'coming_soon';

export interface BillingCycleOption {
  value: BillingCycle;
  label: string;
  durationLabel: string;
  months: number;
}

export const BILLING_CYCLE_OPTIONS: BillingCycleOption[] = [
  {
    value: 'monthly',
    label: '1 tháng',
    durationLabel: 'Thời hạn 1 tháng lịch',
    months: 1,
  },
  {
    value: 'quarterly',
    label: '3 tháng',
    durationLabel: 'Thời hạn 3 tháng lịch',
    months: 3,
  },
  {
    value: 'yearly',
    label: '1 năm',
    durationLabel: 'Thời hạn 12 tháng lịch',
    months: 12,
  },
];

export type FeatureCode =
  // FREE – Công cụ cơ bản
  | 'grading.quick_entry'
  | 'grading.excel_export'
  | 'classes.manage'
  | 'analytics.view'
  | 'analytics.import'
  | 'analytics.export'
  // BASIC – Hỗ trợ chuẩn bị bài dạy
  | 'lesson_plan.create_period'
  | 'lesson_plan.create_weekly'
  | 'lesson_plan.edit'
  | 'lesson_plan.export'
  // PLUS – Trợ lý giảng dạy nâng cao
  | 'lecture.generate'
  | 'quick_questions.generate'
  | 'assessment.generate'
  | 'question_bank.compose';

export interface PlanDefinition {
  code: SubscriptionPlanCode;
  name: string;
  subtitle: string;
  description: string;
  targetAudience: string;
  sortOrder: number;
  inheritsFrom: SubscriptionPlanCode | null;
  pricingMode: 'free' | 'fixed_vnd' | 'configurable_tbd';
  /** Giá 1 tháng (số nguyên VND) */
  priceMonthlyVnd: number | null;
  /** Giá 3 tháng (số nguyên VND) */
  priceQuarterlyVnd: number | null;
  /** Giá 12 tháng / 1 năm (số nguyên VND) */
  priceYearlyVnd: number | null;
  availabilityStatus: PlanAvailabilityStatus;
  ctaLabelGuest: string;
  ctaLabelAuthenticated: string;
  highlighted?: boolean;
  /** Các quyền riêng bổ sung tại tầng gói này (chưa tính quyền kế thừa) */
  ownFeatureCodes: FeatureCode[];
  /** Danh sách bullet hiển thị rõ ràng trên Pricing Card */
  highlights: string[];
  /** Ghi chú trung thực về phạm vi gói (nếu có) */
  scopeNote?: string;
}

export interface FeatureMatrixCategory {
  id: string;
  title: string;
  rows: FeatureMatrixRow[];
}

export interface FeatureMatrixRow {
  featureCode: FeatureCode;
  label: string;
  detail: string;
  phaseStatus: 'available_v1' | 'planned_v2';
  free: boolean | string;
  basic: boolean | string;
  plus: boolean | string;
}

export const PLAN_ORDER: SubscriptionPlanCode[] = ['free', 'basic', 'plus'];

export const SUBSCRIPTION_PLANS: PlanDefinition[] = [
  {
    code: 'free',
    name: 'FREE',
    subtitle: 'Công cụ cơ bản',
    description:
      'Đầy đủ công cụ nhập điểm nhanh, quản lý lớp học và tổng hợp phân tích dữ liệu cho công việc hằng ngày.',
    targetAudience: 'Mọi giáo viên Tiểu học, THCS và THPT bắt đầu sử dụng EduFlow.',
    sortOrder: 0,
    inheritsFrom: null,
    pricingMode: 'free',
    priceMonthlyVnd: 0,
    priceQuarterlyVnd: 0,
    priceYearlyVnd: 0,
    availabilityStatus: 'active',
    ctaLabelGuest: 'Bắt đầu miễn phí',
    ctaLabelAuthenticated: 'Gói hiện tại',
    highlighted: false,
    ownFeatureCodes: [
      'grading.quick_entry',
      'grading.excel_export',
      'classes.manage',
      'analytics.view',
      'analytics.import',
      'analytics.export',
    ],
    highlights: [
      'Nhập điểm nhanh 2 cột (Bàn phím, Giọng nói, OCR) và xuất Excel',
      'Không bắt buộc tạo lớp, giữ nguyên dữ liệu điểm giáo viên nhập',
      'Quản lý lớp học, danh sách học sinh, import danh sách và sổ điểm',
      'Tổng hợp & phân tích dữ liệu từ tệp Excel/PDF và xuất báo cáo',
    ],
    scopeNote: 'Miễn phí lâu dài. Không bao gồm các tính năng tạo nội dung bằng AI trả phí.',
  },
  {
    code: 'basic',
    name: 'BASIC',
    subtitle: 'Hỗ trợ chuẩn bị bài dạy',
    description:
      'Bao gồm toàn bộ gói FREE và bổ sung trợ lý AI giúp giáo viên dự thảo giáo án theo tiết, kế hoạch tuần và lưu kho cá nhân.',
    targetAudience: 'Giáo viên muốn tiết kiệm thời gian soạn kế hoạch bài dạy và giáo án định kỳ.',
    sortOrder: 1,
    inheritsFrom: 'free',
    pricingMode: 'fixed_vnd',
    priceMonthlyVnd: 99000,
    priceQuarterlyVnd: 199000,
    priceYearlyVnd: 899000,
    availabilityStatus: 'coming_soon',
    ctaLabelGuest: 'Chưa mở thanh toán',
    ctaLabelAuthenticated: 'Chưa mở thanh toán',
    highlighted: false,
    ownFeatureCodes: [
      'lesson_plan.create_period',
      'lesson_plan.create_weekly',
      'lesson_plan.edit',
      'lesson_plan.export',
    ],
    highlights: [
      'Bao gồm toàn bộ chức năng của gói FREE',
      'AI hỗ trợ dự thảo giáo án theo tiết (cấp học, khối, môn, bộ sách, YCCĐ, phương pháp)',
      'Lập kế hoạch dạy học theo tuần và tạo nội dung dự thảo từng tiết',
      'Quản lý giáo án cá nhân: tự động lưu nháp, chỉnh sửa, sao chép và xuất Word/PDF',
    ],
    scopeNote: 'Mọi dự thảo AI đều do giáo viên kiểm tra và xác nhận trước khi sử dụng.',
  },
  {
    code: 'plus',
    name: 'PLUS',
    subtitle: 'Trợ lý giảng dạy nâng cao',
    description:
      'Bao gồm toàn bộ gói BASIC, mở khóa trọn bộ công cụ giảng dạy trên lớp, câu hỏi hỏi đáp nhanh, tạo đề kiểm tra nhanh và ngân hàng câu hỏi.',
    targetAudience: 'Giáo viên cần trợ lý toàn diện từ soạn bài, thuyết giảng đến kiểm tra đánh giá.',
    sortOrder: 2,
    inheritsFrom: 'basic',
    pricingMode: 'fixed_vnd',
    priceMonthlyVnd: 199000,
    priceQuarterlyVnd: 399000,
    priceYearlyVnd: 1899000,
    availabilityStatus: 'coming_soon',
    ctaLabelGuest: 'Chưa mở thanh toán',
    ctaLabelAuthenticated: 'Chưa mở thanh toán',
    highlighted: true,
    ownFeatureCodes: [
      'lecture.generate',
      'quick_questions.generate',
      'assessment.generate',
      'question_bank.compose',
    ],
    highlights: [
      'Bao gồm toàn bộ chức năng của gói BASIC và FREE',
      'Hỗ trợ tạo nội dung thuyết giảng: dàn ý, trình bày từng phần, ví dụ, tương tác và lời giảng',
      'Tạo câu hỏi hỏi đáp nhanh cho 5 tình huống lớp học kèm đáp án gợi ý',
      'Tạo đề kiểm tra nhanh theo mức độ nhận thức (Nhận biết, Thông hiểu, Vận dụng)',
      'Khai thác Ngân hàng câu hỏi & đề thi, soạn đề cá nhân không làm đổi dữ liệu gốc',
    ],
    scopeNote:
      'Giai đoạn đầu tập trung nội dung thuyết giảng dạng văn bản có cấu trúc; xuất PowerPoint và tạo Audio sẽ được đánh giá triển khai riêng.',
  },
];

export const FEATURE_MATRIX_CATEGORIES: FeatureMatrixCategory[] = [
  {
    id: 'grading_and_classes',
    title: '1. Nhập điểm & Quản lý lớp',
    rows: [
      {
        featureCode: 'grading.quick_entry',
        label: 'Nhập điểm nhanh (Bàn phím, Giọng nói, OCR)',
        detail: 'Nhập họ tên và điểm linh hoạt, chỉnh sửa trực tiếp, không bắt buộc tạo lớp.',
        phaseStatus: 'available_v1',
        free: true,
        basic: true,
        plus: true,
      },
      {
        featureCode: 'grading.excel_export',
        label: 'Xuất bảng điểm Excel (.xlsx)',
        detail: 'Xuất nhanh 2 cột Họ tên và Điểm, giữ nguyên chuỗi điểm giáo viên nhập.',
        phaseStatus: 'available_v1',
        free: true,
        basic: true,
        plus: true,
      },
      {
        featureCode: 'classes.manage',
        label: 'Quản lý lớp học & danh sách học sinh',
        detail: 'Tạo lớp, quản lý học sinh, import danh sách và liên kết bảng điểm khi cần.',
        phaseStatus: 'available_v1',
        free: true,
        basic: true,
        plus: true,
      },
    ],
  },
  {
    id: 'analytics',
    title: '2. Tổng hợp & Phân tích',
    rows: [
      {
        featureCode: 'analytics.import',
        label: 'Nhập dữ liệu bảng điểm Excel / PDF',
        detail: 'Đọc nhiều tệp bảng điểm, kiểm tra dữ liệu thiếu/lỗi trước khi tổng hợp.',
        phaseStatus: 'available_v1',
        free: true,
        basic: true,
        plus: true,
      },
      {
        featureCode: 'analytics.view',
        label: 'Phân tích & tổng hợp kết quả học tập',
        detail: 'Thống kê theo lớp, khối, toàn trường và biểu đồ phân bố kết quả.',
        phaseStatus: 'available_v1',
        free: true,
        basic: true,
        plus: true,
      },
      {
        featureCode: 'analytics.export',
        label: 'Xuất báo cáo tổng hợp',
        detail: 'Xuất tệp Excel tổng hợp số liệu từ các nguồn đã kiểm duyệt.',
        phaseStatus: 'available_v1',
        free: true,
        basic: true,
        plus: true,
      },
    ],
  },
  {
    id: 'lesson_planning',
    title: '3. Chuẩn bị bài dạy & Giáo án',
    rows: [
      {
        featureCode: 'lesson_plan.create_period',
        label: 'Tạo dự thảo giáo án theo tiết (AI)',
        detail: 'Chọn cấp học, khối lớp, môn, tên bài, bộ sách, YCCĐ, thời lượng và phương pháp.',
        phaseStatus: 'available_v1',
        free: false,
        basic: true,
        plus: true,
      },
      {
        featureCode: 'lesson_plan.create_weekly',
        label: 'Lập kế hoạch dạy học theo tuần',
        detail: 'Xác định tuần học, lớp/môn, số tiết, danh sách bài học và dự thảo từng tiết.',
        phaseStatus: 'available_v1',
        free: false,
        basic: true,
        plus: true,
      },
      {
        featureCode: 'lesson_plan.edit',
        label: 'Quản lý giáo án cá nhân & tự động lưu nháp',
        detail: 'Lưu theo tài khoản, mở lại chỉnh sửa và sao chép không ghi đè bản gốc.',
        phaseStatus: 'available_v1',
        free: false,
        basic: true,
        plus: true,
      },
      {
        featureCode: 'lesson_plan.export',
        label: 'Xuất giáo án Word / PDF',
        detail: 'Xuất tài liệu hoàn chỉnh sau khi giáo viên kiểm tra và xác nhận.',
        phaseStatus: 'available_v1',
        free: false,
        basic: true,
        plus: true,
      },
    ],
  },
  {
    id: 'teaching_and_assessment',
    title: '4. Trợ lý Giảng dạy & Đánh giá',
    rows: [
      {
        featureCode: 'lecture.generate',
        label: 'Hỗ trợ tạo nội dung thuyết giảng',
        detail: 'Dàn ý, nội dung từng phần, ví dụ minh họa, hoạt động tương tác và kịch bản lời giảng.',
        phaseStatus: 'available_v1',
        free: false,
        basic: false,
        plus: true,
      },
      {
        featureCode: 'quick_questions.generate',
        label: 'Tạo câu hỏi hỏi đáp nhanh',
        detail: 'Khởi động, kiểm tra bài cũ, sau nội dung vừa học, củng cố, ôn tập kèm đáp án gợi ý.',
        phaseStatus: 'available_v1',
        free: false,
        basic: false,
        plus: true,
      },
      {
        featureCode: 'assessment.generate',
        label: 'Tạo đề kiểm tra nhanh theo mức độ nhận thức',
        detail: 'Cấu hình số câu Nhận biết, Thông hiểu, Vận dụng (và Vận dụng cao nếu cần).',
        phaseStatus: 'available_v1',
        free: false,
        basic: false,
        plus: true,
      },
      {
        featureCode: 'question_bank.compose',
        label: 'Ngân hàng câu hỏi & đề thi cá nhân',
        detail: 'Chọn câu hỏi, sửa độc lập trên bản nháp cá nhân, xuất Word/PDF và tải đề gốc.',
        phaseStatus: 'available_v1',
        free: 'Xem đề đã lưu',
        basic: 'Xem đề đã lưu',
        plus: true,
      },
    ],
  },
];

const PLAN_MAP: Record<SubscriptionPlanCode, PlanDefinition> = SUBSCRIPTION_PLANS.reduce(
  (acc, plan) => {
    acc[plan.code] = plan;
    return acc;
  },
  {} as Record<SubscriptionPlanCode, PlanDefinition>
);

export function getPlanByCode(code: SubscriptionPlanCode): PlanDefinition {
  return PLAN_MAP[code] || PLAN_MAP.free;
}

/**
 * Trả về toàn bộ danh sách FeatureCode của một gói, bao gồm kế thừa lũy tiến FREE -> BASIC -> PLUS.
 */
export function getAllFeatureCodesForPlan(code: SubscriptionPlanCode): FeatureCode[] {
  const visited = new Set<SubscriptionPlanCode>();
  const collected = new Set<FeatureCode>();

  let cursor: SubscriptionPlanCode | null = code;
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const plan: PlanDefinition | undefined = PLAN_MAP[cursor];
    if (!plan) break;
    plan.ownFeatureCodes.forEach((f: FeatureCode) => collected.add(f));
    cursor = plan.inheritsFrom;
  }

  return Array.from(collected);
}

/**
 * Kiểm tra cấu hình tĩnh xem gói có bao gồm mã quyền hay không.
 */
export function planIncludesFeature(
  planCode: SubscriptionPlanCode,
  featureCode: FeatureCode
): boolean {
  return getAllFeatureCodesForPlan(planCode).includes(featureCode);
}

/**
 * Định dạng số nguyên VND chuẩn tiếng Việt (VD: 99000 -> "99.000 đ", 1899000 -> "1.899.000 đ").
 */
export function formatVnd(amount: number): string {
  const safe = Math.round(amount);
  const formatted = new Intl.NumberFormat('vi-VN').format(safe);
  return `${formatted} đ`;
}

/**
 * Lấy giá số nguyên VND theo gói và chu kỳ thanh toán.
 */
export function getPlanPriceForCycle(
  plan: Pick<PlanDefinition, 'priceMonthlyVnd' | 'priceQuarterlyVnd' | 'priceYearlyVnd'>,
  cycle: BillingCycle
): number | null {
  if (cycle === 'monthly') return plan.priceMonthlyVnd;
  if (cycle === 'quarterly') return plan.priceQuarterlyVnd;
  return plan.priceYearlyVnd;
}

export interface PlanPriceDisplay {
  amountText: string;
  periodText: string;
  durationLabel: string;
  averageMonthlyText: string | null;
  rawPriceVnd: number | null;
  isConfigured: boolean;
}

/**
 * Định dạng hiển thị giá minh bạch theo 3 chu kỳ (1 tháng, 3 tháng, 1 năm).
 * Không gắn nhãn khuyến mại sai lệch (VD: không ghi "Tiết kiệm nhất" cho gói năm).
 */
export function formatPlanPriceDisplay(
  plan: PlanDefinition,
  cycle: BillingCycle
): PlanPriceDisplay {
  if (plan.pricingMode === 'free' || plan.code === 'free') {
    return {
      amountText: formatVnd(0),
      periodText: 'Miễn phí lâu dài',
      durationLabel: 'Không giới hạn thời gian sử dụng',
      averageMonthlyText: null,
      rawPriceVnd: 0,
      isConfigured: true,
    };
  }

  const rawPrice = getPlanPriceForCycle(plan, cycle);
  const cycleMeta =
    BILLING_CYCLE_OPTIONS.find((opt) => opt.value === cycle) || BILLING_CYCLE_OPTIONS[0];

  if (rawPrice === null || rawPrice === undefined) {
    return {
      amountText: 'Đang cập nhật',
      periodText: `Chu kỳ ${cycleMeta.label} (sắp công bố)`,
      durationLabel: cycleMeta.durationLabel,
      averageMonthlyText: null,
      rawPriceVnd: null,
      isConfigured: false,
    };
  }

  const averageMonthlyText =
    cycleMeta.months > 1
      ? `Bình quân ${formatVnd(Math.round(rawPrice / cycleMeta.months))} / tháng`
      : null;

  return {
    amountText: formatVnd(rawPrice),
    periodText:
      cycle === 'monthly'
        ? '/ 1 tháng'
        : cycle === 'quarterly'
        ? '/ 3 tháng'
        : '/ 12 tháng (1 năm)',
    durationLabel: cycleMeta.durationLabel,
    averageMonthlyText,
    rawPriceVnd: rawPrice,
    isConfigured: true,
  };
}
