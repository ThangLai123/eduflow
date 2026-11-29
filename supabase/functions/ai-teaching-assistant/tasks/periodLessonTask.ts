// ==============================================================================
// EDUFLOW V2 – TASK MODULE: lesson_plan.generate_period (GÓI BASIC & PLUS)
// ==============================================================================

export interface LessonPlanInputPayload {
  educationLevel: 'primary' | 'lower_secondary' | 'upper_secondary';
  grade: string;
  subject: string;
  lessonTitle: string;
  textbookSeries: string;
  periodCount: number;
  periodDurationMinutes: number;
  weekNumber?: number | null;
  teachingDate?: string;
  requiredOutcomes: string;
  additionalNotes: string;
  detailLevel: 'concise' | 'standard' | 'detailed';
  teachingMethod: 'individual' | 'group' | 'discussion' | 'practice' | 'blended';
  includeInteractiveQuestions: boolean;
  includeConsolidationExercises: boolean;
}

export function validateInputPayload(
  raw: unknown
): { ok: true; data: LessonPlanInputPayload } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'Dữ liệu bài học không hợp lệ.' };
  }
  const obj = raw as Record<string, unknown>;
  const educationLevel = String(obj.educationLevel || '');
  if (!['primary', 'lower_secondary', 'upper_secondary'].includes(educationLevel)) {
    return { ok: false, message: 'Cấp học không hợp lệ.' };
  }

  const grade = String(obj.grade || '').trim();
  const validGradesByLevel: Record<string, string[]> = {
    primary: ['1', '2', '3', '4', '5'],
    lower_secondary: ['6', '7', '8', '9'],
    upper_secondary: ['10', '11', '12'],
  };
  if (!validGradesByLevel[educationLevel].includes(grade)) {
    return { ok: false, message: `Khối lớp ${grade} không khớp cấp học đã chọn.` };
  }

  const subject = String(obj.subject || '').trim();
  if (!subject || subject.length > 100) {
    return { ok: false, message: 'Môn học không được để trống và tối đa 100 ký tự.' };
  }

  const lessonTitle = String(obj.lessonTitle || '').trim();
  if (lessonTitle.length < 2 || lessonTitle.length > 200) {
    return { ok: false, message: 'Tên bài học phải từ 2 đến 200 ký tự.' };
  }

  const textbookSeries = String(obj.textbookSeries || '').trim();
  if (textbookSeries.length > 120) {
    return { ok: false, message: 'Tên bộ sách giáo khoa tối đa 120 ký tự.' };
  }

  const periodCount = Number(obj.periodCount ?? 1);
  if (!Number.isInteger(periodCount) || periodCount < 1 || periodCount > 6) {
    return { ok: false, message: 'Số tiết phải là số nguyên từ 1 đến 6.' };
  }

  const periodDurationMinutes = Number(
    obj.periodDurationMinutes ?? (educationLevel === 'primary' ? 35 : 45)
  );
  if (
    !Number.isFinite(periodDurationMinutes) ||
    periodDurationMinutes < 25 ||
    periodDurationMinutes > 90
  ) {
    return { ok: false, message: 'Thời lượng một tiết phải từ 25 đến 90 phút.' };
  }

  const requiredOutcomes = String(obj.requiredOutcomes || '').trim();
  if (requiredOutcomes.length > 2000) {
    return { ok: false, message: 'Yêu cầu cần đạt vượt quá giới hạn 2000 ký tự.' };
  }

  const additionalNotes = String(obj.additionalNotes || '').trim();
  if (additionalNotes.length > 2000) {
    return { ok: false, message: 'Thông tin bổ sung vượt quá giới hạn 2000 ký tự.' };
  }

  const detailLevelRaw = String(obj.detailLevel || 'standard');
  const detailLevel = (
    ['concise', 'standard', 'detailed'].includes(detailLevelRaw) ? detailLevelRaw : 'standard'
  ) as LessonPlanInputPayload['detailLevel'];

  const teachingMethodRaw = String(obj.teachingMethod || 'blended');
  const teachingMethod = (
    ['individual', 'group', 'discussion', 'practice', 'blended'].includes(teachingMethodRaw)
      ? teachingMethodRaw
      : 'blended'
  ) as LessonPlanInputPayload['teachingMethod'];

  return {
    ok: true,
    data: {
      educationLevel: educationLevel as LessonPlanInputPayload['educationLevel'],
      grade,
      subject,
      lessonTitle,
      textbookSeries,
      periodCount,
      periodDurationMinutes,
      weekNumber: typeof obj.weekNumber === 'number' ? obj.weekNumber : null,
      teachingDate:
        typeof obj.teachingDate === 'string' ? obj.teachingDate.trim().slice(0, 30) : '',
      requiredOutcomes,
      additionalNotes,
      detailLevel,
      teachingMethod,
      includeInteractiveQuestions: Boolean(obj.includeInteractiveQuestions),
      includeConsolidationExercises: Boolean(obj.includeConsolidationExercises),
    },
  };
}

export function buildLessonPlanPrompt(input: LessonPlanInputPayload): string {
  const isPrimary = input.educationLevel === 'primary';
  const frameworkName = isPrimary
    ? 'Công văn 2345/BGDĐT-GDTH (Kế hoạch bài dạy cấp Tiểu học)'
    : 'Công văn 5512/BGDĐT-GDTrH (Kế hoạch bài dạy cấp THCS/THPT)';

  const levelLabel = isPrimary
    ? 'Tiểu học'
    : input.educationLevel === 'lower_secondary'
    ? 'THCS'
    : 'THPT';

  const detailInstruction =
    input.detailLevel === 'concise'
      ? 'Trình bày ngắn gọn, súc tích, bám sát trọng tâm.'
      : input.detailLevel === 'detailed'
      ? 'Trình bày chi tiết, có gợi ý lời dẫn sư phạm, câu hỏi dẫn dắt và dự kiến sản phẩm học tập rõ ràng.'
      : 'Trình bày đầy đủ, rõ ràng, cân đối thời lượng giữa các hoạt động.';

  const methodMap: Record<LessonPlanInputPayload['teachingMethod'], string> = {
    individual: 'Làm việc cá nhân',
    group: 'Hoạt động nhóm hợp tác',
    discussion: 'Thảo luận – vấn đáp',
    practice: 'Thực hành – luyện tập',
    blended: 'Kết hợp linh hoạt cá nhân, nhóm và thực hành',
  };

  return `
Bạn là chuyên gia sư phạm Việt Nam hỗ trợ giáo viên soạn DỰ THẢO Kế hoạch bài dạy (giáo án) theo tiết.

NGUYÊN TẮC SƯ PHẠM BẮT BUỘC:
1. Tham khảo khung cấu trúc của ${frameworkName}, điều chỉnh linh hoạt theo cấp ${levelLabel}, môn ${input.subject} lớp ${input.grade} — không ép cứng một khuôn mẫu cho mọi bài.
2. Đây là BẢN DỰ THẢO HỖ TRỢ, TUYỆT ĐỐI KHÔNG khẳng định "đạt chuẩn Bộ GD&ĐT" nếu chưa đối chiếu nguồn chính thức.
3. TUYỆT ĐỐI KHÔNG bịa số trang sách giáo khoa, số tiết phân phối chương trình, hay trích dẫn nguyên văn SGK nếu giáo viên không cung cấp. Nếu thiếu thông tin nguồn, hãy liệt kê rõ vào mảng "missingSourceInfo".
4. KHÔNG tự khẳng định trường học đã có sẵn máy chiếu/thiết bị điện tử; ghi rõ thiết bị mang tính gợi ý tham khảo.
5. Trường "postLessonReflection" (Điều chỉnh sau bài dạy) BẮT BUỘC để chuỗi rỗng "" — KHÔNG giả lập rằng tiết học đã diễn ra.
6. Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ bằng tiếng Việt (không bọc markdown).

THÔNG TIN BÀI HỌC DO GIÁO VIÊN CUNG CẤP:
- Cấp học: ${levelLabel}
- Khối lớp: Lớp ${input.grade}
- Môn học: ${input.subject}
- Tên bài học: ${input.lessonTitle}
- Bộ sách giáo khoa: ${input.textbookSeries || 'Giáo viên chưa chỉ định bộ sách'}
- Số tiết: ${input.periodCount} tiết (${input.periodDurationMinutes} phút/tiết, tổng ${input.periodCount * input.periodDurationMinutes} phút)
- Mức độ chi tiết: ${detailInstruction}
- Phương pháp tổ chức ưu tiên: ${methodMap[input.teachingMethod]}
- Câu hỏi tương tác trong bài: ${input.includeInteractiveQuestions ? 'Có' : 'Không bắt buộc'}
- Bài tập củng cố: ${input.includeConsolidationExercises ? 'Có' : 'Không bắt buộc'}
- Yêu cầu cần đạt giáo viên cung cấp: ${input.requiredOutcomes || '(Chưa cung cấp — hãy dự thảo mục tiêu phù hợp nội dung bài và ghi chú thiếu YCCĐ nguồn vào missingSourceInfo)'}
- Thông tin bổ sung: ${input.additionalNotes || '(Không có)'}

CẤU TRÚC JSON BẮT BUỘC TRẢ VỀ:
{
  "curriculumNotice": "Lưu ý bản dự thảo tham khảo khung ${frameworkName}, cần giáo viên rà soát trước khi dạy.",
  "missingSourceInfo": ["Liệt kê thông tin nguồn còn thiếu nếu có"],
  "generalInfo": {
    "lessonTitle": "${input.lessonTitle.replace(/"/g, '\\"')}",
    "subject": "${input.subject.replace(/"/g, '\\"')}",
    "educationLevel": "${input.educationLevel}",
    "grade": "${input.grade}",
    "textbookSeries": "${input.textbookSeries.replace(/"/g, '\\"')}",
    "periodCount": ${input.periodCount},
    "periodDurationMinutes": ${input.periodDurationMinutes},
    "teachingDate": "${(input.teachingDate || '').replace(/"/g, '\\"')}"
  },
  "objectives": {
    "knowledge": ["..."],
    "requiredOutcomes": ["..."],
    "generalCompetencies": ["..."],
    "specificCompetencies": ["..."],
    "qualities": ["..."]
  },
  "equipmentAndMaterials": {
    "teacherEquipment": ["..."],
    "referenceMaterials": ["..."],
    "studentMaterials": ["..."],
    "practicalTools": ["..."],
    "note": "Thiết bị/học liệu mang tính gợi ý, giáo viên điều chỉnh theo điều kiện thực tế."
  },
  "activities": [
    {
      "id": "act-1",
      "stageKey": "warm_up",
      "title": "Hoạt động 1: Khởi động",
      "durationMinutes": 5,
      "objective": "...",
      "content": "...",
      "teacherActivities": "...",
      "studentActivities": "...",
      "guidingQuestions": ["..."],
      "expectedProduct": "...",
      "assessmentMethod": "..."
    },
    {
      "id": "act-2",
      "stageKey": "knowledge_formation",
      "title": "Hoạt động 2: Hình thành kiến thức",
      "durationMinutes": 15,
      "objective": "...",
      "content": "...",
      "teacherActivities": "...",
      "studentActivities": "...",
      "guidingQuestions": ["..."],
      "expectedProduct": "...",
      "assessmentMethod": "..."
    },
    {
      "id": "act-3",
      "stageKey": "practice",
      "title": "Hoạt động 3: Luyện tập",
      "durationMinutes": 15,
      "objective": "...",
      "content": "...",
      "teacherActivities": "...",
      "studentActivities": "...",
      "guidingQuestions": ["..."],
      "expectedProduct": "...",
      "assessmentMethod": "..."
    },
    {
      "id": "act-4",
      "stageKey": "application",
      "title": "Hoạt động 4: Vận dụng",
      "durationMinutes": 10,
      "objective": "...",
      "content": "...",
      "teacherActivities": "...",
      "studentActivities": "...",
      "guidingQuestions": ["..."],
      "expectedProduct": "...",
      "assessmentMethod": "..."
    }
  ],
  "assessment": {
    "checkQuestions": [
      { "id": "chk-1", "question": "...", "suggestedAnswer": "..." }
    ],
    "criteria": ["..."],
    "expectedTeacherFeedback": "..."
  },
  "postLessonReflection": ""
}
`.trim();
}

export function normalizeAiJson(
  raw: unknown,
  input: LessonPlanInputPayload
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.activities) || obj.activities.length === 0) return null;

  const framework = input.educationLevel === 'primary' ? 'cv_2345_primary' : 'cv_5512_secondary';
  return {
    schemaVersion: 1,
    curriculumFramework: framework,
    curriculumNotice:
      typeof obj.curriculumNotice === 'string' && obj.curriculumNotice.trim()
        ? obj.curriculumNotice.trim()
        : framework === 'cv_2345_primary'
        ? 'Bản dự thảo AI tham khảo khung Kế hoạch bài dạy Tiểu học (CV 2345/BGDĐT-GDTH). Giáo viên cần kiểm tra trước khi sử dụng.'
        : 'Bản dự thảo AI tham khảo khung Kế hoạch bài dạy THCS/THPT (CV 5512/BGDĐT-GDTrH). Giáo viên cần kiểm tra trước khi sử dụng.',
    missingSourceInfo: Array.isArray(obj.missingSourceInfo) ? obj.missingSourceInfo : [],
    generalInfo: {
      lessonTitle: input.lessonTitle,
      subject: input.subject,
      educationLevel: input.educationLevel,
      grade: input.grade,
      textbookSeries: input.textbookSeries,
      periodCount: input.periodCount,
      periodDurationMinutes: input.periodDurationMinutes,
      teachingDate: input.teachingDate || '',
    },
    objectives: obj.objectives && typeof obj.objectives === 'object' ? obj.objectives : {},
    equipmentAndMaterials:
      obj.equipmentAndMaterials && typeof obj.equipmentAndMaterials === 'object'
        ? obj.equipmentAndMaterials
        : {},
    activities: obj.activities,
    assessment: obj.assessment && typeof obj.assessment === 'object' ? obj.assessment : {},
    postLessonReflection: '',
  };
}

export function buildPeriodMetadata(
  input: LessonPlanInputPayload,
  requestId: string,
  aiModel: string
): Record<string, unknown> {
  const framework = input.educationLevel === 'primary' ? 'cv_2345_primary' : 'cv_5512_secondary';
  return {
    education_level: input.educationLevel,
    grade: input.grade,
    subject: input.subject,
    textbook: input.textbookSeries || '',
    period_count: input.periodCount,
    period_duration_minutes: input.periodDurationMinutes,
    week_number: input.weekNumber ?? null,
    detail_level: input.detailLevel,
    teaching_method: input.teachingMethod,
    curriculum_framework: framework,
    source_mode: 'ai_assisted',
    source_request_id: requestId,
    ai_model: aiModel,
    schema_version: 1,
  };
}
