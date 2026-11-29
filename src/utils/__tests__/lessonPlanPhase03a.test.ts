import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  validateLessonPlanInput,
  validateAndNormalizeLessonPlanContent,
  getCurriculumFrameworkForLevel,
  getDefaultPeriodDuration,
  createEmptyActivity,
  type LessonPlanGenerateInput,
  type TeacherLessonPlanMaterial,
} from '../../types/lessonPlan';
import {
  generatePeriodLessonPlan,
  listMyLessonPlans,
  getLessonPlanById,
  saveLessonPlanChanges,
  deleteLessonPlan,
  createClientRequestId,
  readLocalLessonPlanBackup,
  clearLocalLessonPlanBackup,
  mapDbRowToLessonPlanMaterial,
} from '../../services/lessonPlanService';

function stripCodeComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

function createSampleInput(overrides: Partial<LessonPlanGenerateInput> = {}): LessonPlanGenerateInput {
  return {
    educationLevel: 'lower_secondary',
    grade: '8',
    subject: 'Toán học',
    lessonTitle: 'Định lí Pythagore và ứng dụng',
    textbookSeries: 'Kết nối tri thức với cuộc sống',
    periodCount: 1,
    periodDurationMinutes: 45,
    weekNumber: 12,
    teachingDate: '2026-11-25',
    requiredOutcomes: 'Giải thích được định lí Pythagore và tính được độ dài cạnh trong tam giác vuông.',
    additionalNotes: 'Lớp có bảng phụ, chia 4 nhóm thảo luận.',
    detailLevel: 'standard',
    teachingMethod: 'blended',
    includeInteractiveQuestions: true,
    includeConsolidationExercises: true,
    ...overrides,
  };
}

function createSampleDbRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '22222222-2222-4222-8222-222222222201',
    owner_user_id: '11111111-1111-4111-8111-111111111101',
    material_type: 'lesson_plan_period',
    title: 'Định lí Pythagore và ứng dụng',
    status: 'draft',
    created_at: '2026-11-20T10:00:00.000Z',
    updated_at: '2026-11-20T10:00:00.000Z',
    metadata: {
      education_level: 'lower_secondary',
      grade: '8',
      subject: 'Toán học',
      textbook: 'Kết nối tri thức với cuộc sống',
      period_count: 1,
      period_duration_minutes: 45,
      curriculum_framework: 'cv_5512_secondary',
      source_mode: 'ai_assisted',
      source_request_id: '33333333-3333-4333-8333-333333333301',
      schema_version: 1,
    },
    content: {
      schemaVersion: 1,
      curriculumFramework: 'cv_5512_secondary',
      curriculumNotice: 'Bản dự thảo AI tham khảo khung CV 5512.',
      missingSourceInfo: [],
      generalInfo: {
        lessonTitle: 'Định lí Pythagore và ứng dụng',
        subject: 'Toán học',
        educationLevel: 'lower_secondary',
        grade: '8',
        textbookSeries: 'Kết nối tri thức với cuộc sống',
        periodCount: 1,
        periodDurationMinutes: 45,
        teachingDate: '2026-11-25',
      },
      objectives: {
        knowledge: ['Phát biểu được định lí Pythagore: $a^2 + b^2 = c^2$.'],
        requiredOutcomes: ['Tính được cạnh huyền hoặc cạnh góc vuông.'],
        generalCompetencies: ['Giao tiếp và hợp tác'],
        specificCompetencies: ['Tư duy và lập luận toán học'],
        qualities: ['Chăm chỉ, trung thực'],
      },
      equipmentAndMaterials: {
        teacherEquipment: ['Thước thẳng, ê-ke, bảng phụ'],
        referenceMaterials: ['SGK Toán 8'],
        studentMaterials: ['Vở ghi, thước kẻ'],
        practicalTools: ['Giấy cắt tam giác vuông'],
        note: 'Gợi ý tham khảo theo điều kiện lớp học.',
      },
      activities: [
        {
          id: 'act-1',
          stageKey: 'warm_up',
          title: 'Hoạt động 1: Khởi động',
          durationMinutes: 5,
          objective: 'Gợi mở nhu cầu tính độ dài cạnh huyền.',
          content: 'Bài toán thực tế về chiếc thang dựng vào tường.',
          teacherActivities: 'Nêu tình huống và đặt câu hỏi.',
          studentActivities: 'Thảo luận nhanh theo cặp.',
          guidingQuestions: ['Làm sao tính chiều dài thang khi biết chiều cao tường và khoảng cách chân thang?'],
          expectedProduct: 'Câu trả lời dự đoán của học sinh.',
          assessmentMethod: 'Quan sát và nhận xét miệng.',
        },
      ],
      assessment: {
        checkQuestions: [
          {
            id: 'chk-1',
            question: 'Tam giác vuông có hai cạnh góc vuông là 3 cm và 4 cm. Tính cạnh huyền.',
            suggestedAnswer: '5 cm vì 3² + 4² = 25 = 5².',
          },
        ],
        criteria: ['Vận dụng đúng công thức $a^2 + b^2 = c^2$.'],
        expectedTeacherFeedback: 'Nhấn mạnh lưu ý xác định đúng cạnh huyền.',
      },
      postLessonReflection: '',
    },
    ...overrides,
  };
}

describe('EDUFLOW V2 – PHASE 03A: AI PERIOD LESSON PLAN CREATOR (MOCK UNIT & STATIC CONTRACT TESTS)', () => {
  const rootDir = path.resolve(__dirname, '../../..');
  const TEACHER_BASIC = '11111111-1111-4111-8111-111111111101';
  const TEACHER_FREE = '11111111-1111-4111-8111-111111111102';

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Validation đầu vào & chuẩn hóa mô hình 6 phần (Cases 9, 10, 11, 21, 22, 39, 40)', () => {
    it('Chấp nhận đầu vào hợp lệ Tiểu học (CV 2345, 35p) và THCS/THPT (CV 5512, 45p)', () => {
      const primaryInput = createSampleInput({
        educationLevel: 'primary',
        grade: '4',
        subject: 'Tiếng Việt',
        lessonTitle: 'Luyện từ và câu: Danh từ chung và danh từ riêng',
        periodDurationMinutes: 35,
      });
      expect(validateLessonPlanInput(primaryInput).valid).toBe(true);
      expect(getCurriculumFrameworkForLevel('primary')).toBe('cv_2345_primary');
      expect(getDefaultPeriodDuration('primary')).toBe(35);

      const secondaryInput = createSampleInput({
        educationLevel: 'upper_secondary',
        grade: '11',
        subject: 'Vật lí',
        periodDurationMinutes: 45,
      });
      expect(validateLessonPlanInput(secondaryInput).valid).toBe(true);
      expect(getCurriculumFrameworkForLevel('upper_secondary')).toBe('cv_5512_secondary');
      expect(getDefaultPeriodDuration('upper_secondary')).toBe(45);
    });

    it('Từ chối đầu vào thiếu trường bắt buộc, lệch cấp học - khối lớp, vượt 2000 ký tự hoặc sai số tiết/thời lượng', () => {
      // Thiếu tên bài học
      expect(validateLessonPlanInput(createSampleInput({ lessonTitle: ' ' })).valid).toBe(false);
      // Lệch cấp học và khối lớp (Tiểu học nhưng chọn lớp 8)
      expect(
        validateLessonPlanInput(createSampleInput({ educationLevel: 'primary', grade: '8' })).valid
      ).toBe(false);
      // Vượt 2000 ký tự yêu cầu cần đạt
      expect(
        validateLessonPlanInput(createSampleInput({ requiredOutcomes: 'A'.repeat(2001) })).valid
      ).toBe(false);
      // Vượt 2000 ký tự ghi chú bổ sung
      expect(
        validateLessonPlanInput(createSampleInput({ additionalNotes: 'B'.repeat(2001) })).valid
      ).toBe(false);
      // Số tiết hoặc thời lượng ngoài dải
      expect(validateLessonPlanInput(createSampleInput({ periodCount: 0 })).valid).toBe(false);
      expect(validateLessonPlanInput(createSampleInput({ periodCount: 9 })).valid).toBe(false);
      expect(validateLessonPlanInput(createSampleInput({ periodDurationMinutes: 10 })).valid).toBe(
        false
      );
    });

    it('Chuẩn hóa JSON từ AI luôn ép trống Phần 6 (postLessonReflection), giữ Unicode tiếng Việt & công thức toán, từ chối JSON thiếu hoạt động', () => {
      const sample = createSampleDbRow().content as Record<string, unknown>;
      // Giả lập AI lỡ tự bịa nhận xét sau tiết dạy -> bắt buộc bị ép về rỗng khi preservePostLessonReflection = false
      const aiReturned = {
        ...sample,
        postLessonReflection: 'Học sinh hiểu bài rất tốt trong tiết dạy hôm nay.',
      };

      const normalized = validateAndNormalizeLessonPlanContent(aiReturned, createSampleInput(), {
        preservePostLessonReflection: false,
      });
      expect(normalized.ok).toBe(true);
      if (normalized.ok) {
        expect(normalized.data.postLessonReflection).toBe('');
        expect(normalized.data.objectives.knowledge[0]).toContain('$a^2 + b^2 = c^2$');
        expect(normalized.data.curriculumFramework).toBe('cv_5512_secondary');
      }

      // Khi tải bản giáo viên đã tự chỉnh sửa -> giữ nguyên ghi chú sau bài dạy
      const teacherSaved = validateAndNormalizeLessonPlanContent(aiReturned, createSampleInput(), {
        preservePostLessonReflection: true,
      });
      expect(teacherSaved.ok).toBe(true);
      if (teacherSaved.ok) {
        expect(teacherSaved.data.postLessonReflection).toBe(
          'Học sinh hiểu bài rất tốt trong tiết dạy hôm nay.'
        );
      }

      // JSON thiếu activities -> reject
      const badJson = validateAndNormalizeLessonPlanContent({ generalInfo: {}, activities: [] });
      expect(badJson.ok).toBe(false);

      // Tạo hoạt động trống hợp lệ
      const emptyAct = createEmptyActivity(2);
      expect(emptyAct.title).toBe('Hoạt động 3');
      expect(emptyAct.stageKey).toBe('custom');
    });
  });

  describe('2. Kiểm thử lessonPlanService.ts với Mock Supabase (Cases 1–8, 12–20, 23–34)', () => {
    function createMockClient(opts: {
      sessionUserId?: string | null;
      invokeImpl?: (fnName: string, payload: unknown) => Promise<{ data: unknown; error: unknown }>;
      fromImpl?: (table: string) => unknown;
    }): SupabaseClient {
      const session = opts.sessionUserId
        ? { user: { id: opts.sessionUserId, email: 'gv@eduflow.vn' } }
        : null;

      return {
        auth: {
          getSession: vi.fn(async () => ({ data: { session }, error: null })),
        },
        functions: {
          invoke: vi.fn(async (fnName: string, payload: unknown) => {
            if (opts.invokeImpl) return opts.invokeImpl(fnName, payload);
            return { data: null, error: null };
          }),
        },
        from: vi.fn((table: string) => {
          if (opts.fromImpl) return opts.fromImpl(table);
          return {};
        }),
      } as unknown as SupabaseClient;
    }

    it('Case 1, 4, 5: Tài khoản chưa đăng nhập (401), tài khoản demo, và tài khoản FREE bị từ chối FEATURE_LOCKED (403)', async () => {
      const anonClient = createMockClient({ sessionUserId: null });
      const resAnon = await generatePeriodLessonPlan(createSampleInput(), createClientRequestId(), anonClient);
      expect(resAnon.ok).toBe(false);
      if (!resAnon.ok) expect(resAnon.errorCode).toBe('UNAUTHENTICATED');

      const demoClient = createMockClient({ sessionUserId: 'demo-teacher-001' });
      const resDemo = await generatePeriodLessonPlan(createSampleInput(), createClientRequestId(), demoClient);
      expect(resDemo.ok).toBe(false);
      if (!resDemo.ok) expect(resDemo.errorCode).toBe('DEMO_ACCOUNT');

      const freeClient = createMockClient({
        sessionUserId: TEACHER_FREE,
        invokeImpl: async () => ({
          data: null,
          error: {
            message: 'Edge Function returned a non-2xx status code',
            context: {
              status: 403,
              json: async () => ({
                success: false,
                errorCode: 'FEATURE_LOCKED',
                message: 'Tính năng dành cho gói BASIC trở lên.',
              }),
            },
          },
        }),
      });
      const resFree = await generatePeriodLessonPlan(createSampleInput(), createClientRequestId(), freeClient);
      expect(resFree.ok).toBe(false);
      if (!resFree.ok) {
        expect(resFree.errorCode).toBe('FEATURE_LOCKED');
      }
    });

    it('Case 2, 3, 18: BASIC/PLUS tạo giáo án thành công, lưu thành bản nháp hợp lệ, và idempotentReplay không tạo bản trùng', async () => {
      const dbRow = createSampleDbRow();
      const invokeSpy = vi.fn(async (_fn: string, opts: { body: Record<string, unknown> }) => {
        // Đảm bảo frontend KHÔNG gửi user_id hoặc planCode tự khai báo
        expect(opts.body).not.toHaveProperty('user_id');
        expect(opts.body).not.toHaveProperty('userId');
        expect(opts.body).not.toHaveProperty('planCode');
        expect(opts.body.taskType).toBe('lesson_plan.generate_period');
        return {
          data: {
            success: true,
            idempotentReplay: true,
            material: dbRow,
          },
          error: null,
        };
      });

      const basicClient = createMockClient({
        sessionUserId: TEACHER_BASIC,
        invokeImpl: invokeSpy as unknown as (fnName: string, payload: unknown) => Promise<{ data: unknown; error: unknown }>,
      });

      const reqId = createClientRequestId();
      const res = await generatePeriodLessonPlan(createSampleInput(), reqId, basicClient);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.idempotentReplay).toBe(true);
        expect(res.data.id).toBe(dbRow.id);
        expect(res.data.status).toBe('draft');
        expect(res.data.materialType).toBe('lesson_plan_period');
      }
    });

    it('Case 13, 14, 15, 16, 17, 19: Xử lý đúng các mã lỗi AI_NOT_CONFIGURED (503), DAILY/MONTHLY_QUOTA_EXCEEDED (429), AI_TIMEOUT (504), AI_INVALID_OUTPUT (502) và KHÔNG trả dữ liệu giả', async () => {
      const errorMatrix: Array<{ status: number; code: string; expected: string }> = [
        { status: 503, code: 'AI_NOT_CONFIGURED', expected: 'AI_NOT_CONFIGURED' },
        { status: 429, code: 'DAILY_QUOTA_EXCEEDED', expected: 'DAILY_QUOTA_EXCEEDED' },
        { status: 429, code: 'MONTHLY_QUOTA_EXCEEDED', expected: 'MONTHLY_QUOTA_EXCEEDED' },
        { status: 504, code: 'AI_TIMEOUT', expected: 'AI_TIMEOUT' },
        { status: 502, code: 'AI_INVALID_OUTPUT', expected: 'AI_INVALID_OUTPUT' },
        { status: 409, code: 'PREVIOUS_ATTEMPT_FAILED', expected: 'PREVIOUS_ATTEMPT_FAILED' },
      ];

      for (const item of errorMatrix) {
        const mockSb = createMockClient({
          sessionUserId: TEACHER_BASIC,
          invokeImpl: async () => ({
            data: null,
            error: {
              message: 'Edge Function error',
              context: {
                status: item.status,
                json: async () => ({
                  success: false,
                  errorCode: item.code,
                  message: `Simulated ${item.code}`,
                }),
              },
            },
          }),
        });

        const res = await generatePeriodLessonPlan(createSampleInput(), createClientRequestId(), mockSb);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.errorCode).toBe(item.expected);
          expect(res.message).toContain(item.code);
        }
      }
    });

    it('Case 7, 25, 29, 30, 31: Tải kho giáo án cá nhân, lưu khóa lạc quan phát hiện xung đột CONFLICT, giữ bản tạm cục bộ và xóa giáo án', async () => {
      const row = createSampleDbRow();
      const remoteNewerRow = createSampleDbRow({
        updated_at: '2026-11-20T11:30:00.000Z',
        title: 'Định lí Pythagore (bản sửa từ máy tính khác)',
      });

      // 1. listMyLessonPlans hoạt động bình thường, KHÔNG gọi functions.invoke
      const invokeSpy = vi.fn();
      const listClient = {
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { user: { id: TEACHER_FREE } } },
            error: null,
          })),
        },
        functions: { invoke: invokeSpy },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(async () => ({ data: [row], error: null })),
              })),
            })),
          })),
        })),
      } as unknown as SupabaseClient;

      const listRes = await listMyLessonPlans(listClient);
      expect(listRes.ok).toBe(true);
      expect(invokeSpy).not.toHaveBeenCalled();
      if (listRes.ok) {
        expect(listRes.data).toHaveLength(1);
        expect(listRes.data[0].title).toBe('Định lí Pythagore và ứng dụng');
      }

      // 2. Optimistic Concurrency Conflict khi serverUpdatedAt đã cũ hơn trên DB
      const material: TeacherLessonPlanMaterial = mapDbRowToLessonPlanMaterial(row);
      const conflictClient = {
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { user: { id: TEACHER_BASIC } } },
            error: null,
          })),
        },
        from: vi.fn(() => ({
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  select: vi.fn(() => ({
                    maybeSingle: vi.fn(async () => ({ data: null, error: null })),
                  })),
                })),
              })),
            })),
          })),
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: remoteNewerRow, error: null })),
              })),
            })),
          })),
        })),
      } as unknown as SupabaseClient;

      const saveRes = await saveLessonPlanChanges(
        { ...material, title: 'Bản sửa trên tab hiện tại' },
        { customClient: conflictClient }
      );
      expect(saveRes.ok).toBe(false);
      if (!saveRes.ok) {
        expect(saveRes.errorCode).toBe('CONFLICT');
        expect(saveRes.remoteMaterial?.title).toBe('Định lí Pythagore (bản sửa từ máy tính khác)');
      }

      // Bản tạm cục bộ phải còn được giữ để giáo viên không mất dữ liệu
      const localBackup = readLocalLessonPlanBackup(TEACHER_BASIC, material.id);
      expect(localBackup?.material.title).toBe('Bản sửa trên tab hiện tại');

      // 3. getLessonPlanById và deleteLessonPlan dọn sạch bản tạm
      const deleteClient = {
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { user: { id: TEACHER_BASIC } } },
            error: null,
          })),
        },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: row, error: null })),
              })),
            })),
          })),
          delete: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(async () => ({ error: null })),
            })),
          })),
        })),
      } as unknown as SupabaseClient;

      const getRes = await getLessonPlanById(material.id, deleteClient);
      expect(getRes.ok).toBe(true);

      const delRes = await deleteLessonPlan(material.id, deleteClient);
      expect(delRes.ok).toBe(true);
      expect(readLocalLessonPlanBackup(TEACHER_BASIC, material.id)).toBeNull();
      clearLocalLessonPlanBackup(TEACHER_BASIC, material.id);
    });
  });

  describe('3. Kiểm tra hợp đồng bảo mật Edge Function, Migration 05 SQL và UI Responsive (Cases 5, 6, 12–20, 35–38)', () => {
    it('Edge Function ai-teaching-assistant tuân thủ xác thực JWT, kiểm tra quota nguyên tử, timeout cứng, hoàn lượt khi lỗi và không tin client', () => {
      const edgeRaw = fs.readFileSync(
        path.join(rootDir, 'supabase/functions/ai-teaching-assistant/index.ts'),
        'utf8'
      );
      const edgeCode = stripCodeComments(edgeRaw);

      expect(edgeCode).toContain('authClient.auth.getUser(jwt)');
      expect(edgeCode).toContain('MAX_BODY_BYTES');
      expect(edgeCode).toContain('AI_TIMEOUT_MS');
      expect(edgeCode).toContain('AI_MAX_OUTPUT_TOKENS');
      expect(edgeCode).toContain("Deno.env.get('GEMINI_API_KEY')");
      expect(edgeCode).toContain('rpc_reserve_ai_quota');
      expect(edgeCode).toContain('rpc_finalize_ai_usage');
      expect(edgeCode).toContain('rpc_release_stale_ai_reservations');
      expect(edgeCode).toContain('IDEMPOTENT_REPLAY');
      expect(edgeCode).toContain('PREVIOUS_ATTEMPT_FAILED');
      expect(edgeCode).toContain("metadata->>source_request_id");
      expect(edgeCode).toContain("'Vary': 'Origin'");
      expect(edgeCode).toContain('FEATURE_NOT_IN_PLAN');
      expect(edgeCode).toContain('DAILY_QUOTA_EXCEEDED');
      expect(edgeCode).toContain('MONTHLY_QUOTA_EXCEEDED');
      expect(edgeCode).toContain("postLessonReflection: ''");
      expect(edgeCode).toContain("'refunded'");
      // Kiểm tra phân biệt CV 2345 và CV 5512 trong prompt
      expect(edgeRaw).toContain('2345');
      expect(edgeRaw).toContain('5512');
    });

    it('Migration 05 khắc phục RLS anon không cấp is_admin() cho anon, siết INSERT teacher_materials theo gói và giữ SELECT/DELETE cho tài liệu cũ', () => {
      const sqlRaw = fs.readFileSync(
        path.join(rootDir, 'supabase/migrations/20261120_05_v2_phase03a_rls_and_quota_hardening.sql'),
        'utf8'
      );
      const sqlCode = stripSqlComments(sqlRaw);

      // Tách policy anon & authenticated cho subscription_plans và plan_features
      expect(sqlCode).toContain('v2_subscription_plans_anon_select');
      expect(sqlCode).toContain('v2_subscription_plans_auth_select');
      expect(sqlCode).toContain('v2_plan_features_anon_select');
      expect(sqlCode).toContain('v2_plan_features_auth_select');
      // Tuyệt đối không cấp quyền execute is_admin cho anon
      expect(sqlCode).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.is_admin[\s\S]*TO\s+anon/i);

      // Siết INSERT teacher_materials theo fn_v2_user_has_material_feature, không xóa SELECT/DELETE policy
      expect(sqlCode).toContain('fn_v2_user_has_material_feature');
      expect(sqlCode).toContain('v2_teacher_materials_insert_own');
      expect(sqlCode).not.toMatch(/DROP\s+POLICY[^\n]*v2_teacher_materials_select_own/i);
      expect(sqlCode).not.toMatch(/DROP\s+POLICY[^\n]*v2_teacher_materials_delete_own/i);

      // Chống trùng source_request_id & hàm giải phóng stale reservation chỉ cho service_role
      expect(sqlCode).toContain('uq_teacher_materials_owner_source_request');
      expect(sqlCode).toContain('rpc_release_stale_ai_reservations');
      expect(sqlCode).toContain('TO service_role');

      // Không được DROP TABLE / TRUNCATE hay sửa auth.users
      expect(sqlCode).not.toMatch(/\bDROP\s+TABLE\b/i);
      expect(sqlCode).not.toMatch(/\bTRUNCATE\b/i);
      expect(sqlCode).not.toContain('auth.users');
    });

    it('Frontend tuyệt đối KHÔNG chứa VITE_GEMINI_API_KEY hay service_role, giao diện chuẩn responsive và giữ state khi chuyển tab', () => {
      const creatorCode = fs.readFileSync(
        path.join(rootDir, 'src/components/lesson-plan/LessonPlanCreatorView.tsx'),
        'utf8'
      );
      const editorCode = fs.readFileSync(
        path.join(rootDir, 'src/components/lesson-plan/LessonPlanEditor.tsx'),
        'utf8'
      );
      const serviceCode = stripCodeComments(
        fs.readFileSync(path.join(rootDir, 'src/services/lessonPlanService.ts'), 'utf8')
      );
      const appCode = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');

      // Bảo mật: không secret trong mã nguồn frontend
      for (const src of [creatorCode, editorCode, serviceCode]) {
        expect(src).not.toContain('VITE_GEMINI_API_KEY');
        expect(src).not.toContain('service_role');
        expect(src).not.toContain('generativelanguage.googleapis.com');
      }

      // UI sạch, không lộ tên bảng cơ sở dữ liệu ra giao diện người dùng
      expect(creatorCode).not.toContain('teacher_materials');
      expect(creatorCode).not.toContain('ai_usage');
      expect(editorCode).not.toContain('teacher_materials');
      expect(editorCode).not.toContain('ai_usage');

      // Responsive 320px–1920px: nút >= 44px, mobile tab switcher, desktop 2 cột, bảng preview cuộn ngang
      expect(creatorCode).toContain('min-h-[44px]');
      expect(editorCode).toContain('min-h-[44px]');
      expect(editorCode).toContain('lg:hidden overflow-x-auto no-scrollbar');
      expect(editorCode).toContain('lg:grid-cols-12');
      expect(editorCode).toContain('overflow-x-auto');

      // App.tsx giữ nguyên component mounted (CSS hidden/block) để không mất state khi chuyển tab
      expect(appCode).toContain("currentTab === 'lesson_plans' ? 'block' : 'hidden'");
      expect(appCode).toContain('<LessonPlanCreatorView');

      // useLessonPlanAutosave đồng bộ metadata với generalInfo khi sửa môn / bộ sách / số tiết
      const autosaveCode = fs.readFileSync(
        path.join(rootDir, 'src/hooks/useLessonPlanAutosave.ts'),
        'utf8'
      );
      expect(autosaveCode).toContain('period_count: nextContent.generalInfo.periodCount');
      expect(autosaveCode).toContain('period_duration_minutes: nextContent.generalInfo.periodDurationMinutes');
    });
  });
});
