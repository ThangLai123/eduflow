import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  validateWeeklyLessonPlanInput,
  validateAndNormalizeWeeklyPlanContent,
  evaluateWeeklyPlanTiming,
  createEmptyWeeklyPeriod,
  createEmptyWeeklyLessonInput,
  buildPeriodPrefillFromWeeklyPeriod,
  type WeeklyLessonPlanGenerateInput,
  type TeacherWeeklyLessonPlanMaterial,
} from '../../types/weeklyLessonPlan';
import type { TeacherLessonPlanMaterial } from '../../types/lessonPlan';
import {
  generateWeeklyLessonPlan,
  listAllMyLessonMaterials,
  duplicateLessonMaterial,
  updateLessonMaterialStatus,
  linkPeriodPlanToWeeklyPeriod,
} from '../../services/weeklyLessonPlanService';
import {
  buildLessonExportFilename,
  buildLessonExportDocument,
} from '../lessonMaterialExportModel';
import { generateLessonMaterialDocxBuffer } from '../lessonPlanDocxExporter';
import { generateLessonMaterialPdfBinary } from '../lessonPlanPdfExporter';

function createSamplePeriodMaterial(): TeacherLessonPlanMaterial {
  return {
    id: '22222222-2222-4222-8222-222222222201',
    ownerUserId: '11111111-1111-4111-8111-111111111101',
    materialType: 'lesson_plan_period',
    title: 'Định lí Pythagore và ứng dụng thực tiễn',
    status: 'confirmed',
    createdAt: '2026-11-20T09:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
    serverUpdatedAt: '2026-11-20T10:00:00.000Z',
    metadata: {
      education_level: 'lower_secondary',
      grade: '8',
      subject: 'Toán học',
      textbook: 'Kết nối tri thức với cuộc sống',
      period_count: 1,
      period_duration_minutes: 45,
      curriculum_framework: 'cv_5512_secondary',
      source_mode: 'ai_assisted',
      source_request_id: 'req-orig-001',
      schema_version: 1,
    },
    content: {
      schemaVersion: 1,
      curriculumFramework: 'cv_5512_secondary',
      curriculumNotice: 'Bản dự thảo tham khảo CV 5512. Giáo viên rà soát trước khi dạy.',
      missingSourceInfo: [],
      generalInfo: {
        lessonTitle: 'Định lí Pythagore và ứng dụng thực tiễn',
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
        requiredOutcomes: ['Tính được độ dài cạnh chưa biết của tam giác vuông.'],
        generalCompetencies: ['Giao tiếp và hợp tác nhóm'],
        specificCompetencies: ['Tư duy và lập luận toán học'],
        qualities: ['Chăm chỉ, trung thực'],
      },
      equipmentAndMaterials: {
        teacherEquipment: ['Thước thẳng, ê-ke, phiếu học tập'],
        referenceMaterials: ['SGK Toán 8'],
        studentMaterials: ['Vở ghi, bộ đồ dùng học tập'],
        practicalTools: ['Giấy kẻ ô vuông'],
        note: 'Gợi ý tham khảo theo điều kiện lớp học.',
      },
      activities: [
        {
          id: 'act-1',
          stageKey: 'warm_up',
          title: 'Hoạt động 1: Khởi động',
          durationMinutes: 5,
          objective: 'Tạo tình huống thực tiễn đo chiều dài chiếc thang.',
          content: 'Bài toán chiếc thang dựng vào tường.',
          teacherActivities: 'Nêu câu hỏi mở và dẫn dắt học sinh.',
          studentActivities: 'Trao đổi nhanh theo cặp và dự đoán.',
          guidingQuestions: ['Biết chiều cao tường 4m và chân thang cách tường 3m, thang dài bao nhiêu?'],
          expectedProduct: 'Câu trả lời dự đoán ban đầu.',
          assessmentMethod: 'Nhận xét miệng.',
        },
        {
          id: 'act-2',
          stageKey: 'knowledge_formation',
          title: 'Hoạt động 2: Hình thành kiến thức',
          durationMinutes: 20,
          objective: 'Khám phá mối liên hệ bình phương 3 cạnh tam giác vuông.',
          content: 'Thực hành đo đạc và kiểm nghiệm định lí Pythagore.',
          teacherActivities: 'Phát phiếu học tập và hướng dẫn thảo luận nhóm.',
          studentActivities: 'Thực hành đo, tính tổng bình phương hai cạnh góc vuông.',
          guidingQuestions: ['Nhận xét về tổng $a^2 + b^2$ và $c^2$?'],
          expectedProduct: 'Phiếu học tập hoàn thiện và phát biểu định lí.',
          assessmentMethod: 'Đánh giá sản phẩm nhóm.',
        },
        {
          id: 'act-3',
          stageKey: 'practice',
          title: 'Hoạt động 3: Luyện tập – Vận dụng',
          durationMinutes: 20,
          objective: 'Vận dụng tính độ dài cạnh tam giác vuông trong bài toán thực tế.',
          content: 'Giải bài tập áp dụng và kiểm tra nhanh cuối tiết.',
          teacherActivities: 'Giao bài tập cá nhân và nhận xét bài làm trên bảng.',
          studentActivities: 'Giải bài tập vào vở và trình bày.',
          guidingQuestions: ['Làm sao nhận biết cạnh huyền trong tam giác vuông?'],
          expectedProduct: 'Lời giải chính xác của học sinh.',
          assessmentMethod: 'Chấm chéo và nhận xét của giáo viên.',
        },
      ],
      assessment: {
        checkQuestions: [
          {
            id: 'chk-1',
            question: 'Tam giác vuông có hai cạnh góc vuông là 6 cm và 8 cm. Tính cạnh huyền.',
            suggestedAnswer: '10 cm vì $6^2 + 8^2 = 100 = 10^2$.',
          },
        ],
        criteria: ['Xác định đúng cạnh huyền và áp dụng đúng công thức.'],
        expectedTeacherFeedback: 'Tuyên dương học sinh làm đúng, lưu ý đơn vị độ dài.',
      },
      postLessonReflection: '',
    },
  };
}

function createSampleWeeklyMaterial(periodCount = 4): TeacherWeeklyLessonPlanMaterial {
  const periods = Array.from({ length: periodCount }, (_, idx) => ({
    periodId: `per-stable-${idx + 1}`,
    periodNumber: idx + 1,
    lessonTitle:
      idx === 0
        ? 'Cộng hai số nguyên'
        : idx === 1
        ? 'Luyện tập cộng hai số nguyên'
        : idx === 2
        ? 'Trừ hai số nguyên'
        : `Luyện tập tổng hợp tiết ${idx + 1}`,
    learningObjectives: [`Nắm vững quy tắc tính toán trọng tâm của tiết ${idx + 1}.`],
    expectedOutcomes: [`Vận dụng giải được bài tập cơ bản và thực tiễn của tiết ${idx + 1}.`],
    teachingContent: `Nội dung trọng tâm và ví dụ minh họa chi tiết cho tiết ${idx + 1}, môn Toán học lớp 6 (tiếng Việt đầy đủ dấu).`,
    teacherActivities: `Tổ chức hoạt động nhóm, đặt câu hỏi gợi mở và chuẩn hóa kiến thức cho tiết ${idx + 1}.`,
    studentActivities: `Thảo luận nhóm, trình bày kết quả và hoàn thành phiếu học tập tiết ${idx + 1}.`,
    assessment: 'Quan sát, hỏi đáp nhanh và chấm phiếu học tập.',
    durationMinutes: idx === periodCount - 1 ? 40 : 45,
    additionalNotes: `Ghi chú phân hóa học sinh tiết ${idx + 1}.`,
    linkedLessonPlanId: null,
    linkedLessonPlanTitle: null,
  }));

  return {
    id: '33333333-3333-4333-8333-333333333301',
    ownerUserId: '11111111-1111-4111-8111-111111111101',
    materialType: 'lesson_plan_weekly',
    title: 'Kế hoạch tuần 5 – Toán học Lớp 6',
    status: 'draft',
    createdAt: '2026-11-20T08:00:00.000Z',
    updatedAt: '2026-11-20T11:00:00.000Z',
    serverUpdatedAt: '2026-11-20T11:00:00.000Z',
    metadata: {
      education_level: 'lower_secondary',
      grade: '6',
      subject: 'Toán học',
      textbook: 'Kết nối tri thức với cuộc sống',
      academic_year: '2025-2026',
      semester: '1',
      week_number: 5,
      period_count: periods.length,
      total_duration_minutes: periods.reduce((s, p) => s + p.durationMinutes, 0),
      curriculum_framework: 'cv_5512_secondary',
      source_mode: 'ai_assisted',
      source_request_id: 'req-weekly-001',
      schema_version: 1,
    },
    content: {
      schemaVersion: 1,
      curriculumFramework: 'cv_5512_secondary',
      curriculumNotice: 'Bản dự thảo kế hoạch tuần tham khảo CV 5512. Giáo viên đối chiếu phân phối chương trình trước khi dạy.',
      missingSourceInfo: [],
      educationLevel: 'lower_secondary',
      grade: '6',
      subject: 'Toán học',
      academicYear: '2025-2026',
      semester: '1',
      weekNumber: 5,
      textbookSeries: 'Kết nối tri thức với cuộc sống',
      plannedPeriodCount: periodCount,
      weeklyObjectives: [
        'Thực hiện thành thạo phép cộng, phép trừ số nguyên.',
        'Vận dụng giải quyết bài toán thực tiễn liên quan đến nhiệt độ, độ cao.',
      ],
      weeklyPeriods: periods,
      requiredMaterials: ['SGK Toán 6', 'Bảng phụ, phiếu học tập nhóm'],
      assessmentNotes: 'Đánh giá thường xuyên qua phiếu học tập và 10 phút kiểm tra cuối tuần.',
      teacherNotes: 'Hỗ trợ nhóm học sinh yếu về quy tắc dấu.',
      postTeachingReflection: '',
    },
  };
}

describe('EDUFLOW V2 – PHASE 03B: KẾ HOẠCH TUẦN, KHO GIÁO ÁN & XUẤT WORD/PDF (MOCK & REAL FILE TESTS)', () => {
  const rootDir = path.resolve(__dirname, '../../..');
  const TEACHER_ID = '11111111-1111-4111-8111-111111111101';

  describe('1. Mô hình dữ liệu Kế hoạch tuần, validation, thời lượng & ID ổn định', () => {
    it('Validate đầu vào 11 trường, giữ nguyên số tiết GV nhập và cảnh báo khi lệch tổng số tiết bài học', () => {
      const validInput: WeeklyLessonPlanGenerateInput = {
        educationLevel: 'lower_secondary',
        grade: '6',
        subject: 'Toán học',
        textbookSeries: 'Kết nối tri thức với cuộc sống',
        academicYear: '2025-2026',
        semester: '1',
        weekNumber: 5,
        plannedPeriodCount: 4,
        defaultPeriodDurationMinutes: 45,
        lessons: [
          { ...createEmptyWeeklyLessonInput(0, 45), lessonTitle: 'Cộng hai số nguyên', periodCount: 2 },
          { ...createEmptyWeeklyLessonInput(1, 45), lessonTitle: 'Trừ hai số nguyên', periodCount: 1 },
        ],
        requiredOutcomes: 'Thực hiện phép cộng trừ số nguyên.',
        additionalNotes: '',
        detailLevel: 'standard',
        teachingMethod: 'blended',
      };

      const res = validateWeeklyLessonPlanInput(validInput);
      expect(res.valid).toBe(true);
      // Tổng tiết bài học = 3 != plannedPeriodCount = 4 -> cảnh báo không phá hủy
      expect(res.warnings.length).toBeGreaterThan(0);

      // Lệch cấp học - khối lớp -> từ chối
      expect(
        validateWeeklyLessonPlanInput({ ...validInput, educationLevel: 'primary', grade: '6' }).valid
      ).toBe(false);

      // Không có bài học nào -> từ chối
      expect(validateWeeklyLessonPlanInput({ ...validInput, lessons: [] }).valid).toBe(false);
    });

    it('Chuẩn hóa JSON kế hoạch tuần tạo periodId ổn định không trùng, ép trống postTeachingReflection và đánh giá thời lượng chính xác', () => {
      const weekly = createSampleWeeklyMaterial(4);
      const rawFromAi = {
        ...weekly.content,
        postTeachingReflection: 'AI tự bịa nhận xét sau tuần dạy.',
        weeklyPeriods: weekly.content.weeklyPeriods.map((p) => ({
          ...p,
          periodId: 'dup-id',
        })),
      };

      const norm = validateAndNormalizeWeeklyPlanContent(rawFromAi, undefined, {
        preservePostTeachingReflection: false,
      });
      expect(norm.ok).toBe(true);
      if (norm.ok) {
        expect(norm.data.postTeachingReflection).toBe('');
        const ids = norm.data.weeklyPeriods.map((p) => p.periodId);
        expect(new Set(ids).size).toBe(4);
        // Cho phép thời lượng từng tiết khác nhau (45, 45, 45, 40)
        expect(norm.data.weeklyPeriods[0].durationMinutes).toBe(45);
        expect(norm.data.weeklyPeriods[3].durationMinutes).toBe(40);

        const timing = evaluateWeeklyPlanTiming({
          plannedPeriodCount: 5,
          weeklyPeriods: norm.data.weeklyPeriods,
        });
        expect(timing.totalDurationMinutes).toBe(175);
        expect(timing.hasMismatch).toBe(true);
        expect(timing.plannedPeriods).toBe(5);
      }

      const emptyPeriod = createEmptyWeeklyPeriod(3, 35);
      expect(emptyPeriod.periodId).toMatch(/^per-/);
      expect(emptyPeriod.durationMinutes).toBe(35);
    });

    it('Liên kết Kế hoạch tuần -> Biểu mẫu Giáo án theo tiết bằng periodId ổn định (không gọi AI tự động)', () => {
      const weekly = createSampleWeeklyMaterial(4);
      const targetPeriod = weekly.content.weeklyPeriods[1];
      const prefill = buildPeriodPrefillFromWeeklyPeriod(weekly, targetPeriod);

      expect(prefill.sourceWeeklyMaterialId).toBe(weekly.id);
      expect(prefill.sourcePeriodId).toBe(targetPeriod.periodId);
      expect(prefill.prefillInput.lessonTitle).toBe(targetPeriod.lessonTitle);
      expect(prefill.prefillInput.grade).toBe('6');
      expect(prefill.prefillInput.subject).toBe('Toán học');
      expect(prefill.prefillInput.periodCount).toBe(1);
    });
  });

  describe('2. Service Kế hoạch tuần, Kho giáo án hợp nhất & Bảo mật sao chép (Mock Supabase)', () => {
    it('generateWeeklyLessonPlan gửi đúng taskType lesson_plan.generate_weekly và không tự khai báo user_id/planCode', async () => {
      const weekly = createSampleWeeklyMaterial(2);
      const invokeSpy = vi.fn(async (_fn: string, opts: { body: Record<string, unknown> }) => {
        expect(opts.body.taskType).toBe('lesson_plan.generate_weekly');
        expect(opts.body).not.toHaveProperty('user_id');
        expect(opts.body).not.toHaveProperty('planCode');
        return {
          data: {
            success: true,
            material: {
              id: weekly.id,
              owner_user_id: TEACHER_ID,
              material_type: 'lesson_plan_weekly',
              title: weekly.title,
              status: 'draft',
              content: weekly.content,
              metadata: weekly.metadata,
              created_at: weekly.createdAt,
              updated_at: weekly.updatedAt,
            },
          },
          error: null,
        };
      });

      const mockSb = {
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { user: { id: TEACHER_ID } } },
            error: null,
          })),
        },
        functions: { invoke: invokeSpy },
      } as unknown as SupabaseClient;

      const input: WeeklyLessonPlanGenerateInput = {
        educationLevel: 'lower_secondary',
        grade: '6',
        subject: 'Toán học',
        textbookSeries: 'Kết nối tri thức với cuộc sống',
        academicYear: '2025-2026',
        semester: '1',
        weekNumber: 5,
        plannedPeriodCount: 2,
        defaultPeriodDurationMinutes: 45,
        lessons: [
          { ...createEmptyWeeklyLessonInput(0, 45), lessonTitle: 'Cộng hai số nguyên', periodCount: 2 },
        ],
        requiredOutcomes: '',
        additionalNotes: '',
        detailLevel: 'standard',
        teachingMethod: 'blended',
      };

      const res = await generateWeeklyLessonPlan(input, '44444444-4444-4444-8444-444444444401', mockSb);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.materialType).toBe('lesson_plan_weekly');
        expect(res.data.content.weeklyPeriods).toHaveLength(2);
      }
    });

    it('Kho giáo án hợp nhất đọc cả tiết & tuần; Sao chép chặn tài khoản FREE, tạo ID mới & xóa source_request_id khi hợp lệ; Lưu trữ không xóa dữ liệu', async () => {
      const periodMat = createSamplePeriodMaterial();
      const weeklyMat = createSampleWeeklyMaterial(2);

      // Chặn sao chép nếu không có quyền gói (FREE / hết hạn)
      const blockedDup = await duplicateLessonMaterial(periodMat, { canCreateNew: false });
      expect(blockedDup.ok).toBe(false);
      if (!blockedDup.ok) expect(blockedDup.errorCode).toBe('FEATURE_LOCKED');

      const insertedPayloads: Record<string, unknown>[] = [];
      const mockSb = {
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { user: { id: TEACHER_ID } } },
            error: null,
          })),
        },
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              in: vi.fn(() => ({
                order: vi.fn(async () => ({
                  data: [
                    {
                      id: periodMat.id,
                      owner_user_id: TEACHER_ID,
                      material_type: 'lesson_plan_period',
                      title: periodMat.title,
                      status: periodMat.status,
                      content: periodMat.content,
                      metadata: periodMat.metadata,
                      created_at: periodMat.createdAt,
                      updated_at: periodMat.updatedAt,
                    },
                    {
                      id: weeklyMat.id,
                      owner_user_id: TEACHER_ID,
                      material_type: 'lesson_plan_weekly',
                      title: weeklyMat.title,
                      status: weeklyMat.status,
                      content: weeklyMat.content,
                      metadata: weeklyMat.metadata,
                      created_at: weeklyMat.createdAt,
                      updated_at: weeklyMat.updatedAt,
                    },
                  ],
                  error: null,
                })),
              })),
            })),
          })),
          insert: vi.fn((payload: Record<string, unknown>) => {
            insertedPayloads.push(payload);
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({
                  data: {
                    ...payload,
                    id: '99999999-9999-4999-8999-999999999999',
                    created_at: '2026-11-20T12:00:00.000Z',
                    updated_at: '2026-11-20T12:00:00.000Z',
                  },
                  error: null,
                })),
              })),
            };
          }),
          update: vi.fn((patch: Record<string, unknown>) => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(() => ({
                  single: vi.fn(async () => ({
                    data: {
                      id: periodMat.id,
                      owner_user_id: TEACHER_ID,
                      material_type: 'lesson_plan_period',
                      title: periodMat.title,
                      status: patch.status,
                      content: periodMat.content,
                      metadata: periodMat.metadata,
                      created_at: periodMat.createdAt,
                      updated_at: '2026-11-20T12:05:00.000Z',
                    },
                    error: null,
                  })),
                })),
                eq: vi.fn(() => ({
                  select: vi.fn(() => ({
                    maybeSingle: vi.fn(async () => ({
                      data: {
                        id: weeklyMat.id,
                        owner_user_id: TEACHER_ID,
                        material_type: 'lesson_plan_weekly',
                        title: weeklyMat.title,
                        status: weeklyMat.status,
                        content: patch.content,
                        metadata: weeklyMat.metadata,
                        created_at: weeklyMat.createdAt,
                        updated_at: '2026-11-20T12:10:00.000Z',
                      },
                      error: null,
                    })),
                  })),
                })),
              })),
            })),
          })),
        })),
      } as unknown as SupabaseClient;

      // 1. Đọc danh sách hợp nhất
      const listRes = await listAllMyLessonMaterials(mockSb);
      expect(listRes.ok).toBe(true);
      if (listRes.ok) {
        expect(listRes.data).toHaveLength(2);
        expect(listRes.data.map((m) => m.materialType)).toEqual([
          'lesson_plan_period',
          'lesson_plan_weekly',
        ]);
      }

      // 2. Sao chép hợp lệ
      const dupRes = await duplicateLessonMaterial(periodMat, {
        canCreateNew: true,
        customClient: mockSb,
      });
      expect(dupRes.ok).toBe(true);
      if (dupRes.ok) {
        expect(dupRes.data.id).not.toBe(periodMat.id);
        expect(dupRes.data.title).toContain('(Bản sao)');
        expect(dupRes.data.status).toBe('draft');
      }
      expect(insertedPayloads.length).toBe(1);
      expect((insertedPayloads[0]?.metadata as Record<string, unknown>)?.source_request_id).toBeUndefined();

      // 3. Đưa vào lưu trữ (archived) không xóa bản ghi
      const archiveRes = await updateLessonMaterialStatus(periodMat.id, 'archived', mockSb);
      expect(archiveRes.ok).toBe(true);
      if (archiveRes.ok) {
        expect(archiveRes.data.status).toBe('archived');
      }

      // 4. Gắn liên kết periodPlan -> weeklyPeriod bằng periodId ổn định
      const linkRes = await linkPeriodPlanToWeeklyPeriod(
        weeklyMat,
        weeklyMat.content.weeklyPeriods[0].periodId,
        periodMat,
        mockSb
      );
      expect(linkRes.ok).toBe(true);
      if (linkRes.ok) {
        expect(linkRes.data.content.weeklyPeriods[0].linkedLessonPlanId).toBe(periodMat.id);
      }
    });
  });

  describe('3. Kiểm thử Xuất Word (.docx) thật & Xuất PDF (.pdf) thật (tiếng Việt, bảng, đa trang, quy tắc tên file)', () => {
    it('Tên file xuất chuẩn quy tắc EduFlow và không dùng UUID', () => {
      const periodMat = createSamplePeriodMaterial();
      const weeklyMat = createSampleWeeklyMaterial(4);

      const periodDocxName = buildLessonExportFilename(periodMat, 'docx');
      const weeklyPdfName = buildLessonExportFilename(weeklyMat, 'pdf');

      expect(periodDocxName).toMatch(/^EduFlow_GiaoAn_Toan_hoc_Lop8_.*\.docx$/);
      expect(periodDocxName).not.toContain('22222222');
      expect(weeklyPdfName).toBe('EduFlow_KeHoachTuan_Toan_hoc_Lop6_Tuan05.pdf');
      expect(weeklyPdfName).not.toContain('33333333');

      // Mô hình render chung dùng cho cả Word và PDF
      const periodModel = buildLessonExportDocument(periodMat);
      expect(periodModel.sections.length).toBe(5);
      expect(periodModel.draftNotice).not.toMatch(/đạt chuẩn Bộ GD/i);
    });

    it('Xuất file Microsoft Word (.docx) OOXML thật cho cả Giáo án tiết & Kế hoạch tuần, mở được bằng JSZip + mammoth với đủ tiếng Việt & cấu trúc bảng', async () => {
      const periodMat = createSamplePeriodMaterial();
      const weeklyMat = createSampleWeeklyMaterial(6);

      // 1. Giáo án theo tiết (.docx)
      const periodBytes = await generateLessonMaterialDocxBuffer(periodMat);
      expect(periodBytes.byteLength).toBeGreaterThan(4000);
      // Chữ ký tệp ZIP/OOXML thật: PK\x03\x04 (KHÔNG phải HTML đổi đuôi!)
      expect(periodBytes[0]).toBe(0x50);
      expect(periodBytes[1]).toBe(0x4b);

      const periodZip = await JSZip.loadAsync(periodBytes);
      expect(periodZip.file('[Content_Types].xml')).not.toBeNull();
      expect(periodZip.file('word/document.xml')).not.toBeNull();
      const docXml = await periodZip.file('word/document.xml')!.async('string');
      expect(docXml).toContain('<w:tbl');
      expect(docXml).toContain('<w:tblHeader');
      expect(docXml).toContain('<w:cantSplit');

      const extractedPeriod = await mammoth.extractRawText({ buffer: Buffer.from(periodBytes) });
      expect(extractedPeriod.value).toContain('ĐỊNH LÍ PYTHAGORE');
      expect(extractedPeriod.value).toContain('Hoạt động 1: Khởi động');
      expect(extractedPeriod.value).toContain('V. ĐIỀU CHỈNH SAU BÀI DẠY');

      // 2. Kế hoạch tuần (.docx)
      const weeklyBytes = await generateLessonMaterialDocxBuffer(weeklyMat);
      expect(weeklyBytes[0]).toBe(0x50);
      expect(weeklyBytes[1]).toBe(0x4b);
      const extractedWeekly = await mammoth.extractRawText({ buffer: Buffer.from(weeklyBytes) });
      expect(extractedWeekly.value).toContain('KẾ HOẠCH DẠY HỌC THEO TUẦN');
      expect(extractedWeekly.value).toContain('Cộng hai số nguyên');
      expect(extractedWeekly.value).toContain('Trừ hai số nguyên');
    });

    it('Xuất file PDF (.pdf) chuẩn ISO 32000 thật cho cả Giáo án tiết & Kế hoạch tuần dài nhiều trang, đọc được bằng pdfjs-dist và không mất chữ tiếng Việt', async () => {
      const periodMat = createSamplePeriodMaterial();
      const longWeeklyMat = createSampleWeeklyMaterial(10);

      // 1. Giáo án tiết (.pdf)
      const periodPdf = await generateLessonMaterialPdfBinary(periodMat);
      expect(periodPdf.bytes.byteLength).toBeGreaterThan(2000);
      const header = new TextDecoder().decode(periodPdf.bytes.slice(0, 8));
      expect(header).toMatch(/^%PDF-1\.[4-7]/);

      const loadedPeriod = await pdfjsLib.getDocument({ data: periodPdf.bytes }).promise;
      expect(loadedPeriod.numPages).toBe(periodPdf.pageCount);
      let fullPeriodText = '';
      for (let i = 1; i <= loadedPeriod.numPages; i++) {
        const page = await loadedPeriod.getPage(i);
        const content = await page.getTextContent();
        fullPeriodText += content.items.map((it: any) => it.str || '').join(' ') + '\n';
      }
      expect(fullPeriodText).toContain('ĐỊNH LÍ PYTHAGORE');
      expect(fullPeriodText).toContain('Trang 1 /');

      // 2. Kế hoạch tuần dài 10 tiết -> tự ngắt nhiều trang sạch sẽ
      const weeklyPdf = await generateLessonMaterialPdfBinary(longWeeklyMat);
      expect(weeklyPdf.pageCount).toBeGreaterThanOrEqual(2);
      const loadedWeekly = await pdfjsLib.getDocument({ data: weeklyPdf.bytes }).promise;
      expect(loadedWeekly.numPages).toBe(weeklyPdf.pageCount);
      let fullWeeklyText = '';
      for (let i = 1; i <= loadedWeekly.numPages; i++) {
        const page = await loadedWeekly.getPage(i);
        const content = await page.getTextContent();
        fullWeeklyText += content.items.map((it: any) => it.str || '').join(' ') + '\n';
      }
      expect(fullWeeklyText).toContain('Cộng hai số nguyên');
      expect(fullWeeklyText).toContain('Luyện tập tổng hợp tiết 10');
    });
  });

  describe('4. Kiểm tra hợp đồng mở rộng AI Gateway, bảo mật & responsive Phase 03B', () => {
    it('Edge Function ai-teaching-assistant hỗ trợ lesson_plan.generate_weekly với quyền lesson_plan.create_weekly & quota cấu hình được', () => {
      const edgeSrc = fs.readFileSync(
        path.join(rootDir, 'supabase/functions/ai-teaching-assistant/index.ts'),
        'utf8'
      );

      expect(edgeSrc).toContain('lesson_plan.generate_weekly');
      expect(edgeSrc).toContain('lesson_plan.create_weekly');
      expect(edgeSrc).toContain('lesson_plan_weekly');
      expect(edgeSrc).toContain('WEEKLY_PLAN_QUOTA_UNITS');
      expect(edgeSrc).toContain("postTeachingReflection: ''");
    });

    it('Các component mới chuẩn responsive, không lộ tên bảng DB và không chứa khóa bí mật', () => {
      const files = [
        'src/components/lesson-plan/WeeklyLessonPlanCreatorView.tsx',
        'src/components/lesson-plan/WeeklyLessonPlanEditor.tsx',
        'src/components/lesson-plan/LessonMaterialLibraryView.tsx',
      ];
      for (const rel of files) {
        const code = fs.readFileSync(path.join(rootDir, rel), 'utf8');
        expect(code).toContain('min-h-[44px]');
        expect(code).not.toContain('VITE_GEMINI_API_KEY');
        expect(code).not.toContain('service_role');
        expect(code).not.toContain('teacher_materials');
        expect(code).not.toContain('ai_usage');
      }
    });
  });
});
