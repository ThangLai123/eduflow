// ==============================================================================
// EDUFLOW V2 – TASK MODULE: lesson_plan.generate_weekly (GÓI BASIC & PLUS)
// ==============================================================================

export interface WeeklyLessonInputRow {
  id: string;
  lessonTitle: string;
  periodCount: number;
  durationMinutes: number;
  focusContent: string;
  specialNotes: string;
}

export interface WeeklyPlanInputPayload {
  educationLevel: 'primary' | 'lower_secondary' | 'upper_secondary';
  grade: string;
  subject: string;
  textbookSeries: string;
  academicYear: string;
  semester: '1' | '2' | 'full_year';
  weekNumber: number;
  plannedPeriodCount: number;
  defaultPeriodDurationMinutes: number;
  lessons: WeeklyLessonInputRow[];
  requiredOutcomes: string;
  additionalNotes: string;
  detailLevel: 'concise' | 'standard' | 'detailed';
  teachingMethod: 'individual' | 'group' | 'discussion' | 'practice' | 'blended';
}

export function validateWeeklyInputPayload(
  raw: unknown
): { ok: true; data: WeeklyPlanInputPayload } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'Dữ liệu kế hoạch tuần không hợp lệ.' };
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
    return { ok: false, message: 'Môn học không hợp lệ.' };
  }

  const academicYear = String(obj.academicYear || '').trim();
  if (!academicYear || academicYear.length > 20) {
    return { ok: false, message: 'Năm học không hợp lệ.' };
  }

  const semesterRaw = String(obj.semester || '1');
  const semester = (
    ['1', '2', 'full_year'].includes(semesterRaw) ? semesterRaw : '1'
  ) as WeeklyPlanInputPayload['semester'];

  const weekNumber = Number(obj.weekNumber);
  if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 40) {
    return { ok: false, message: 'Tuần học phải là số nguyên từ 1 đến 40.' };
  }

  const plannedPeriodCount = Number(obj.plannedPeriodCount);
  if (!Number.isInteger(plannedPeriodCount) || plannedPeriodCount < 1 || plannedPeriodCount > 20) {
    return { ok: false, message: 'Số tiết dự kiến trong tuần phải từ 1 đến 20.' };
  }

  const defaultDur = Number(
    obj.defaultPeriodDurationMinutes ?? (educationLevel === 'primary' ? 35 : 45)
  );
  if (!Number.isFinite(defaultDur) || defaultDur < 25 || defaultDur > 90) {
    return { ok: false, message: 'Thời lượng tiết mặc định phải từ 25 đến 90 phút.' };
  }

  const rawLessons = Array.isArray(obj.lessons) ? obj.lessons : [];
  if (rawLessons.length === 0 || rawLessons.length > 15) {
    return { ok: false, message: 'Danh sách bài học trong tuần phải có từ 1 đến 15 mục.' };
  }

  const lessons: WeeklyLessonInputRow[] = [];
  for (let i = 0; i < rawLessons.length; i++) {
    const item = rawLessons[i] as Record<string, unknown>;
    const lessonTitle = String(item?.lessonTitle || '').trim();
    if (!lessonTitle || lessonTitle.length > 200) {
      return { ok: false, message: `Bài học số ${i + 1} có tên bài không hợp lệ.` };
    }
    const periodCount = Number(item?.periodCount ?? 1);
    if (!Number.isInteger(periodCount) || periodCount < 1 || periodCount > 10) {
      return { ok: false, message: `Bài học số ${i + 1} có số tiết không hợp lệ.` };
    }
    const durationMinutes = Number(item?.durationMinutes ?? defaultDur);
    if (!Number.isFinite(durationMinutes) || durationMinutes < 25 || durationMinutes > 90) {
      return { ok: false, message: `Bài học số ${i + 1} có thời lượng tiết không hợp lệ.` };
    }
    lessons.push({
      id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : `les-${i + 1}`,
      lessonTitle,
      periodCount,
      durationMinutes,
      focusContent: String(item?.focusContent || '').trim().slice(0, 600),
      specialNotes: String(item?.specialNotes || '').trim().slice(0, 400),
    });
  }

  const requiredOutcomes = String(obj.requiredOutcomes || '').trim();
  const additionalNotes = String(obj.additionalNotes || '').trim();
  if (requiredOutcomes.length > 2000 || additionalNotes.length > 2000) {
    return { ok: false, message: 'Yêu cầu cần đạt hoặc ghi chú bổ sung vượt quá 2000 ký tự.' };
  }

  const detailRaw = String(obj.detailLevel || 'standard');
  const detailLevel = (
    ['concise', 'standard', 'detailed'].includes(detailRaw) ? detailRaw : 'standard'
  ) as WeeklyPlanInputPayload['detailLevel'];
  const methodRaw = String(obj.teachingMethod || 'blended');
  const teachingMethod = (
    ['individual', 'group', 'discussion', 'practice', 'blended'].includes(methodRaw)
      ? methodRaw
      : 'blended'
  ) as WeeklyPlanInputPayload['teachingMethod'];

  return {
    ok: true,
    data: {
      educationLevel: educationLevel as WeeklyPlanInputPayload['educationLevel'],
      grade,
      subject,
      textbookSeries: String(obj.textbookSeries || '').trim().slice(0, 120),
      academicYear,
      semester,
      weekNumber,
      plannedPeriodCount,
      defaultPeriodDurationMinutes: defaultDur,
      lessons,
      requiredOutcomes,
      additionalNotes,
      detailLevel,
      teachingMethod,
    },
  };
}

export function buildWeeklyLessonPlanPrompt(input: WeeklyPlanInputPayload): string {
  const isPrimary = input.educationLevel === 'primary';
  const frameworkName = isPrimary
    ? 'Công văn 2345/BGDĐT-GDTH (Tiểu học)'
    : 'Công văn 5512/BGDĐT-GDTrH (THCS/THPT)';
  const levelLabel = isPrimary
    ? 'Tiểu học'
    : input.educationLevel === 'lower_secondary'
    ? 'THCS'
    : 'THPT';
  const lessonsBlock = input.lessons
    .map(
      (l, i) =>
        `${i + 1}. "${l.lessonTitle}" — ${l.periodCount} tiết (${l.durationMinutes} phút/tiết)` +
        (l.focusContent ? ` | Trọng tâm: ${l.focusContent}` : '') +
        (l.specialNotes ? ` | Yêu cầu riêng: ${l.specialNotes}` : '')
    )
    .join('\n');

  return `
Bạn là chuyên gia sư phạm Việt Nam hỗ trợ giáo viên soạn DỰ THẢO KẾ HOẠCH DẠY HỌC THEO TUẦN.

NGUYÊN TẮC BẮT BUỘC:
1. Tham khảo cấu trúc ${frameworkName} cho cấp ${levelLabel}, môn ${input.subject} lớp ${input.grade}. Đây là BẢN DỰ THẢO, KHÔNG khẳng định "đạt chuẩn Bộ GD&ĐT".
2. Phân bổ rõ từng tiết học vào mảng "weeklyPeriods". Nếu một bài kéo dài nhiều tiết (VD: 2 tiết), PHẢI tách rõ từng tiết với mục tiêu riêng cho từng tiết.
3. TUYỆT ĐỐI KHÔNG tự bịa nội dung/số trang sách giáo khoa hay tự suy luận tiến độ phân phối chương trình ngoài danh sách bài giáo viên cung cấp. Nếu thiếu thông tin nguồn, ghi rõ vào "missingSourceInfo".
4. Bảo toàn đúng thời lượng từng tiết giáo viên đã cung cấp (không ép các tiết phải bằng nhau nếu giáo viên nhập khác nhau).
5. Trường "postTeachingReflection" BẮT BUỘC để chuỗi rỗng "".
6. Trả về DUY NHẤT 1 JSON hợp lệ bằng tiếng Việt (không bọc markdown).

THÔNG TIN TUẦN HỌC:
- Cấp học: ${levelLabel} | Khối: Lớp ${input.grade} | Môn: ${input.subject}
- Bộ sách: ${input.textbookSeries || 'Không chỉ định cụ thể'}
- Năm học: ${input.academicYear} | Học kỳ: ${input.semester} | Tuần: ${input.weekNumber}
- Số tiết dự kiến giáo viên nhập: ${input.plannedPeriodCount} tiết
- Mức độ chi tiết: ${input.detailLevel} | Phương pháp ưu tiên: ${input.teachingMethod}
- Danh sách bài học trong tuần:
${lessonsBlock}
- Yêu cầu cần đạt chung: ${input.requiredOutcomes || '(Chưa cung cấp)'}
- Ghi chú bổ sung: ${input.additionalNotes || '(Không có)'}

CẤU TRÚC JSON BẮT BUỘC:
{
  "curriculumNotice": "Bản dự thảo kế hoạch tuần tham khảo ${frameworkName}. Giáo viên cần rà soát và đối chiếu phân phối chương trình trước khi dạy.",
  "missingSourceInfo": [],
  "weeklyObjectives": ["..."],
  "weeklyPeriods": [
    {
      "periodId": "per-1",
      "periodNumber": 1,
      "lessonTitle": "...",
      "learningObjectives": ["..."],
      "expectedOutcomes": ["..."],
      "teachingContent": "...",
      "teacherActivities": "...",
      "studentActivities": "...",
      "assessment": "...",
      "durationMinutes": ${input.defaultPeriodDurationMinutes},
      "additionalNotes": ""
    }
  ],
  "requiredMaterials": ["..."],
  "assessmentNotes": "...",
  "teacherNotes": "...",
  "postTeachingReflection": ""
}
`.trim();
}

export function normalizeWeeklyAiJson(
  raw: unknown,
  input: WeeklyPlanInputPayload
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.weeklyPeriods) || obj.weeklyPeriods.length === 0) return null;

  const framework = input.educationLevel === 'primary' ? 'cv_2345_primary' : 'cv_5512_secondary';
  const periods = obj.weeklyPeriods
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map((p, idx) => ({
      periodId: `per-${crypto.randomUUID()}`,
      periodNumber: idx + 1,
      lessonTitle:
        typeof p.lessonTitle === 'string' && p.lessonTitle.trim()
          ? p.lessonTitle.trim()
          : `Tiết ${idx + 1}`,
      learningObjectives: Array.isArray(p.learningObjectives) ? p.learningObjectives : [],
      expectedOutcomes: Array.isArray(p.expectedOutcomes) ? p.expectedOutcomes : [],
      teachingContent: typeof p.teachingContent === 'string' ? p.teachingContent.trim() : '',
      teacherActivities: typeof p.teacherActivities === 'string' ? p.teacherActivities.trim() : '',
      studentActivities: typeof p.studentActivities === 'string' ? p.studentActivities.trim() : '',
      assessment: typeof p.assessment === 'string' ? p.assessment.trim() : '',
      durationMinutes: Math.max(
        1,
        Number(p.durationMinutes) || input.defaultPeriodDurationMinutes
      ),
      additionalNotes: typeof p.additionalNotes === 'string' ? p.additionalNotes.trim() : '',
      linkedLessonPlanId: null,
      linkedLessonPlanTitle: null,
    }));

  if (periods.length === 0) return null;

  return {
    schemaVersion: 1,
    curriculumFramework: framework,
    curriculumNotice:
      typeof obj.curriculumNotice === 'string' && obj.curriculumNotice.trim()
        ? obj.curriculumNotice.trim()
        : 'Bản dự thảo kế hoạch dạy học theo tuần. Giáo viên cần đối chiếu phân phối chương trình trước khi giảng dạy.',
    missingSourceInfo: Array.isArray(obj.missingSourceInfo) ? obj.missingSourceInfo : [],
    educationLevel: input.educationLevel,
    grade: input.grade,
    subject: input.subject,
    academicYear: input.academicYear,
    semester: input.semester,
    weekNumber: input.weekNumber,
    textbookSeries: input.textbookSeries,
    plannedPeriodCount: input.plannedPeriodCount,
    weeklyObjectives: Array.isArray(obj.weeklyObjectives) ? obj.weeklyObjectives : [],
    weeklyPeriods: periods,
    requiredMaterials: Array.isArray(obj.requiredMaterials) ? obj.requiredMaterials : [],
    assessmentNotes: typeof obj.assessmentNotes === 'string' ? obj.assessmentNotes.trim() : '',
    teacherNotes: typeof obj.teacherNotes === 'string' ? obj.teacherNotes.trim() : '',
    postTeachingReflection: '',
  };
}

export function buildWeeklyMetadata(
  input: WeeklyPlanInputPayload,
  normalizedContent: Record<string, unknown>,
  requestId: string,
  aiModel: string
): Record<string, unknown> {
  const framework = input.educationLevel === 'primary' ? 'cv_2345_primary' : 'cv_5512_secondary';
  return {
    education_level: input.educationLevel,
    grade: input.grade,
    subject: input.subject,
    textbook: input.textbookSeries || '',
    academic_year: input.academicYear,
    semester: input.semester,
    week_number: input.weekNumber,
    period_count: Array.isArray(normalizedContent.weeklyPeriods)
      ? normalizedContent.weeklyPeriods.length
      : input.plannedPeriodCount,
    total_duration_minutes: Array.isArray(normalizedContent.weeklyPeriods)
      ? (normalizedContent.weeklyPeriods as Array<{ durationMinutes?: number }>).reduce(
          (sum, p) => sum + (Number(p.durationMinutes) || 0),
          0
        )
      : 0,
    detail_level: input.detailLevel,
    teaching_method: input.teachingMethod,
    curriculum_framework: framework,
    source_mode: 'ai_assisted',
    source_request_id: requestId,
    ai_model: aiModel,
    schema_version: 1,
  };
}
