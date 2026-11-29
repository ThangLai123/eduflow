import {
  getCurriculumFrameworkLabel,
  type LessonPlanActivityStage,
  type TeacherLessonPlanMaterial,
} from '../types/lessonPlan';
import {
  evaluateWeeklyPlanTiming,
  getSemesterLabel,
  type TeacherLessonMaterial,
  type TeacherWeeklyLessonPlanMaterial,
} from '../types/weeklyLessonPlan';
import {
  getLectureDetailLevelLabel,
  getLectureTeachingStyleLabel,
  type TeacherLectureMaterial,
} from '../types/lectureContent';
import {
  COGNITIVE_LEVEL_META,
  QUICK_QUESTION_OPTION_LETTERS,
  QUICK_QUESTION_PURPOSE_META,
  QUICK_QUESTION_TYPE_META,
  getQuestionDisplayAnswer,
  type TeacherQuickQuestionsMaterial,
} from '../types/quickQuestions';
import { getEducationLevelShortLabel } from './educationLevelHelper';
import { normalizeMathText } from './examPdfExporter';
import { normalizeExportUnicode } from './documentExportTheme';

// ==============================================================================
// EDUFLOW V2 – MÔ HÌNH RENDER DÙNG CHUNG CHO XUẤT WORD (.DOCX), PDF & IN ẤN
// ==============================================================================
// - Dùng chung 1 cấu trúc chuẩn hóa cho cả Word và PDF để tránh sai lệch nội dung.
// - Hỗ trợ đầy đủ 4 loại học liệu cá nhân:
//   1. Giáo án theo tiết (`lesson_plan_period`)
//   2. Kế hoạch dạy học theo tuần (`lesson_plan_weekly`)
//   3. Bài thuyết giảng AI gói PLUS (`lecture_content`)
//   4. Bộ câu hỏi hỏi đáp nhanh gói PLUS (`quick_questions` - bản Học sinh & Giáo viên)
// - Chuẩn hóa tên file hợp lệ, không dùng UUID làm tên file hiển thị cho giáo viên.
// ==============================================================================

export type QuickQuestionsExportVariant = 'student' | 'teacher';

export interface LessonExportOptions {
  exportVariant?: QuickQuestionsExportVariant;
  schoolName?: string;
  teacherName?: string;
}

export type TeacherExportableMaterial =
  | TeacherLessonMaterial
  | TeacherLectureMaterial
  | TeacherQuickQuestionsMaterial;

export interface ExportTableBlock {
  kind: 'table';
  headers: string[];
  colWidthsPercent: number[];
  rows: string[][];
}

export interface ExportBulletListBlock {
  kind: 'bullet_list';
  subHeading?: string;
  items: string[];
}

export interface ExportParagraphBlock {
  kind: 'paragraph';
  label?: string;
  text: string;
  italic?: boolean;
}

export type ExportSectionBlock =
  | ExportTableBlock
  | ExportBulletListBlock
  | ExportParagraphBlock;

export interface ExportDocumentSection {
  heading: string;
  blocks: ExportSectionBlock[];
}

export interface NormalizedExportDocument {
  docType: 'period' | 'weekly' | 'lecture' | 'quick_questions';
  superTitle: string;
  documentTitle: string;
  frameworkLabel: string;
  draftNotice: string;
  metadataRows: Array<{ label: string; value: string }>;
  sections: ExportDocumentSection[];
  footerNote: string;
}

const STAGE_LABELS: Record<LessonPlanActivityStage, string> = {
  warm_up: 'Mở đầu / Khởi động',
  knowledge_formation: 'Hình thành kiến thức',
  practice: 'Luyện tập / Thực hành',
  application: 'Vận dụng / Mở rộng',
  custom: 'Hoạt động bổ sung',
};

function cleanText(raw?: string | null): string {
  if (!raw) return '';
  return normalizeExportUnicode(normalizeMathText(String(raw))).trim();
}

/**
 * Chuyển tiếng Việt có dấu sang không dấu an toàn cho tên tệp trên mọi hệ điều hành.
 */
export function slugifyFilenameSegment(raw: string, maxLen = 40): string {
  const noDiacritics = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');

  const cleaned = noDiacritics
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');

  return (cleaned || 'TaiLieu').slice(0, maxLen).replace(/_+$/, '');
}

/**
 * Tạo tên tệp chuẩn theo quy tắc EduFlow V2:
 * - Giáo án tiết   : EduFlow_GiaoAn_<Mon>_<Lop>_<TenBai>.docx|.pdf
 * - Kế hoạch tuần  : EduFlow_KeHoachTuan_<Mon>_<Lop>_TuanXX.docx|.pdf
 * - Bài thuyết giảng: EduFlow_BaiThuyetGiang_<Mon>_<Lop>_<TenBai>.docx|.pdf
 */
function isQuickQuestionsMaterial(
  material: TeacherExportableMaterial
): material is TeacherQuickQuestionsMaterial {
  return 'material_type' in material && material.material_type === 'quick_questions';
}

export function buildLessonExportFilename(
  material: TeacherExportableMaterial,
  ext: 'docx' | 'pdf',
  options?: LessonExportOptions
): string {
  if (isQuickQuestionsMaterial(material)) {
    const subjectPart = slugifyFilenameSegment(material.subject || material.structured_content.subject || 'MonHoc', 24);
    const gradePart = `Lop${slugifyFilenameSegment(material.grade || material.structured_content.grade || '', 8)}`;
    const lessonPart = slugifyFilenameSegment(
      material.lesson_title || material.structured_content.lessonTitle || material.title,
      34
    );
    const variantPart = options?.exportVariant === 'teacher' ? 'GiaoVien' : 'HocSinh';
    return `EduFlow_HoiDap_${variantPart}_${subjectPart}_${gradePart}_${lessonPart}.${ext}`;
  }

  const baseMaterial = material as TeacherLessonMaterial | TeacherLectureMaterial;
  const subjectPart = slugifyFilenameSegment(baseMaterial.metadata.subject || 'MonHoc', 24);
  const gradePart = `Lop${slugifyFilenameSegment(baseMaterial.metadata.grade || '', 8)}`;

  if (baseMaterial.materialType === 'lesson_plan_weekly') {
    const weekNum = Math.max(
      1,
      Number(baseMaterial.content.weekNumber || baseMaterial.metadata.week_number || 1)
    );
    const weekPart = `Tuan${String(weekNum).padStart(2, '0')}`;
    return `EduFlow_KeHoachTuan_${subjectPart}_${gradePart}_${weekPart}.${ext}`;
  }

  if (baseMaterial.materialType === 'lecture_content') {
    const titlePart = slugifyFilenameSegment(baseMaterial.title || 'BaiThuyetGiang', 42);
    return `EduFlow_BaiThuyetGiang_${subjectPart}_${gradePart}_${titlePart}.${ext}`;
  }

  const titlePart = slugifyFilenameSegment(baseMaterial.title || 'BaiHoc', 42);
  return `EduFlow_GiaoAn_${subjectPart}_${gradePart}_${titlePart}.${ext}`;
}

function buildPeriodExportDocument(
  material: TeacherLessonPlanMaterial,
  options?: LessonExportOptions
): NormalizedExportDocument {
  const { content } = material;
  const g = content.generalInfo;
  const totalActMin = content.activities.reduce(
    (sum, a) => sum + Math.max(0, Number(a.durationMinutes) || 0),
    0
  );

  const metadataRows: Array<{ label: string; value: string }> = [
    ...(options?.schoolName?.trim()
      ? [{ label: 'Trường', value: cleanText(options.schoolName) }]
      : []),
    ...(options?.teacherName?.trim()
      ? [{ label: 'Giáo viên', value: cleanText(options.teacherName) }]
      : []),
    {
      label: 'Cấp học / Khối lớp',
      value: `${getEducationLevelShortLabel(g.educationLevel)} – Lớp ${g.grade}`,
    },
    { label: 'Môn học', value: cleanText(g.subject) || 'Chưa ghi' },
    {
      label: 'Bộ sách giáo khoa',
      value: cleanText(g.textbookSeries) || 'Không chỉ định bộ sách cụ thể',
    },
    {
      label: 'Thời lượng',
      value: `${g.periodCount} tiết (${g.periodDurationMinutes} phút/tiết • Tổng ${g.periodCount * g.periodDurationMinutes} phút)`,
    },
  ];
  if (g.teachingDate) {
    metadataRows.push({ label: 'Ngày dạy dự kiến', value: g.teachingDate });
  }

  const objBlocks: ExportSectionBlock[] = [];
  if (content.objectives.knowledge.length > 0) {
    objBlocks.push({
      kind: 'bullet_list',
      subHeading: '1. Kiến thức',
      items: content.objectives.knowledge.map(cleanText).filter(Boolean),
    });
  }
  if (content.objectives.requiredOutcomes.length > 0) {
    objBlocks.push({
      kind: 'bullet_list',
      subHeading: '2. Yêu cầu cần đạt',
      items: content.objectives.requiredOutcomes.map(cleanText).filter(Boolean),
    });
  }
  const competencies = [
    ...content.objectives.generalCompetencies.map((c) => `Năng lực chung: ${cleanText(c)}`),
    ...content.objectives.specificCompetencies.map((c) => `Năng lực đặc thù: ${cleanText(c)}`),
  ].filter(Boolean);
  if (competencies.length > 0) {
    objBlocks.push({
      kind: 'bullet_list',
      subHeading: '3. Năng lực',
      items: competencies,
    });
  }
  if (content.objectives.qualities.length > 0) {
    objBlocks.push({
      kind: 'bullet_list',
      subHeading: '4. Phẩm chất',
      items: content.objectives.qualities.map(cleanText).filter(Boolean),
    });
  }
  if (objBlocks.length === 0) {
    objBlocks.push({ kind: 'paragraph', text: '(Giáo viên bổ sung mục tiêu bài học.)', italic: true });
  }

  const eqBlocks: ExportSectionBlock[] = [];
  const teacherItems = [
    ...content.equipmentAndMaterials.teacherEquipment,
    ...content.equipmentAndMaterials.referenceMaterials,
  ]
    .map(cleanText)
    .filter(Boolean);
  if (teacherItems.length > 0) {
    eqBlocks.push({ kind: 'bullet_list', subHeading: '1. Đối với giáo viên', items: teacherItems });
  }
  const studentItems = [
    ...content.equipmentAndMaterials.studentMaterials,
    ...content.equipmentAndMaterials.practicalTools,
  ]
    .map(cleanText)
    .filter(Boolean);
  if (studentItems.length > 0) {
    eqBlocks.push({ kind: 'bullet_list', subHeading: '2. Đối với học sinh', items: studentItems });
  }
  if (content.equipmentAndMaterials.note) {
    eqBlocks.push({
      kind: 'paragraph',
      label: 'Ghi chú thực tế',
      text: cleanText(content.equipmentAndMaterials.note),
      italic: true,
    });
  }

  const timeAllocationRows = content.activities.map((act, idx) => [
    String(idx + 1),
    cleanText(act.title),
    STAGE_LABELS[act.stageKey] || 'Hoạt động',
    `${act.durationMinutes} phút`,
  ]);
  timeAllocationRows.push(['', 'Tổng thời lượng phân bổ', '', `${totalActMin} phút`]);

  const activityDetailRows = content.activities.map((act, idx) => {
    const col1 = [
      `${idx + 1}. ${cleanText(act.title)} (${act.durationMinutes} phút)`,
      act.objective ? `Mục tiêu: ${cleanText(act.objective)}` : '',
      act.content ? `Nội dung: ${cleanText(act.content)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const questionsPart =
      act.guidingQuestions.length > 0
        ? `\nCâu hỏi gợi mở:\n${act.guidingQuestions.map((q) => `- ${cleanText(q)}`).join('\n')}`
        : '';

    const col2 = `${cleanText(act.teacherActivities)}${questionsPart}`.trim() || '—';
    const col3 = cleanText(act.studentActivities) || '—';
    const col4 = [
      act.expectedProduct ? `Sản phẩm: ${cleanText(act.expectedProduct)}` : '',
      act.assessmentMethod ? `Đánh giá: ${cleanText(act.assessmentMethod)}` : '',
    ]
      .filter(Boolean)
      .join('\n') || '—';

    return [col1, col2, col3, col4];
  });

  const assessmentBlocks: ExportSectionBlock[] = [];
  if (content.assessment.checkQuestions.length > 0) {
    assessmentBlocks.push({
      kind: 'table',
      headers: ['STT', 'Câu hỏi kiểm tra / củng cố', 'Gợi ý đáp án / hướng dẫn'],
      colWidthsPercent: [8, 46, 46],
      rows: content.assessment.checkQuestions.map((q, idx) => [
        String(idx + 1),
        cleanText(q.question),
        cleanText(q.suggestedAnswer) || '—',
      ]),
    });
  }
  if (content.assessment.criteria.length > 0) {
    assessmentBlocks.push({
      kind: 'bullet_list',
      subHeading: 'Tiêu chí đánh giá học sinh',
      items: content.assessment.criteria.map(cleanText).filter(Boolean),
    });
  }
  if (content.assessment.expectedTeacherFeedback) {
    assessmentBlocks.push({
      kind: 'paragraph',
      label: 'Dự kiến nhận xét, củng cố của giáo viên',
      text: cleanText(content.assessment.expectedTeacherFeedback),
    });
  }
  if (assessmentBlocks.length === 0) {
    assessmentBlocks.push({ kind: 'paragraph', text: '(Giáo viên bổ sung nội dung kiểm tra đánh giá.)', italic: true });
  }

  return {
    docType: 'period',
    superTitle: 'KẾ HOẠCH BÀI DẠY',
    documentTitle: cleanText(material.title) || 'Kế hoạch bài dạy',
    frameworkLabel: getCurriculumFrameworkLabel(content.curriculumFramework),
    draftNotice:
      cleanText(content.curriculumNotice) ||
      'Tài liệu dự thảo hỗ trợ giáo viên biên soạn; giáo viên kiểm tra và điều chỉnh theo yêu cầu chuyên môn của nhà trường.',
    metadataRows,
    sections: [
      { heading: 'I. MỤC TIÊU BÀI HỌC', blocks: objBlocks },
      { heading: 'II. THIẾT BỊ DẠY HỌC VÀ HỌC LIỆU', blocks: eqBlocks },
      {
        heading: 'III. TIẾN TRÌNH DẠY HỌC',
        blocks: [
          {
            kind: 'table',
            headers: ['STT', 'Tên hoạt động', 'Giai đoạn', 'Thời lượng'],
            colWidthsPercent: [8, 47, 30, 15],
            rows: timeAllocationRows,
          },
          {
            kind: 'table',
            headers: [
              'Hoạt động & Mục tiêu',
              'Hoạt động của Giáo viên',
              'Hoạt động của Học sinh',
              'Sản phẩm & Đánh giá',
            ],
            colWidthsPercent: [22, 31, 27, 20],
            rows: activityDetailRows,
          },
        ],
      },
      { heading: 'IV. KIỂM TRA, ĐÁNH GIÁ VÀ CỦNG CỐ', blocks: assessmentBlocks },
      {
        heading: 'V. ĐIỀU CHỈNH SAU BÀI DẠY',
        blocks: [
          {
            kind: 'paragraph',
            text:
              cleanText(content.postLessonReflection) ||
              '(Để trống – Giáo viên tự ghi nhận thực tế sau khi giảng dạy trên lớp.)',
            italic: !cleanText(content.postLessonReflection),
          },
        ],
      },
    ],
    footerNote: 'Xuất từ EduFlow – Bản dự thảo tham khảo cho giáo viên tự rà soát chuyên môn.',
  };
}

function buildWeeklyExportDocument(
  material: TeacherWeeklyLessonPlanMaterial
): NormalizedExportDocument {
  const { content } = material;
  const timing = evaluateWeeklyPlanTiming(content);

  const metadataRows: Array<{ label: string; value: string }> = [
    {
      label: 'Cấp học / Khối lớp',
      value: `${getEducationLevelShortLabel(content.educationLevel)} – Lớp ${content.grade}`,
    },
    { label: 'Môn học', value: cleanText(content.subject) || 'Chưa ghi' },
    {
      label: 'Năm học / Học kỳ / Tuần',
      value: `${cleanText(content.academicYear)} • ${getSemesterLabel(content.semester)} • Tuần ${content.weekNumber}`,
    },
    {
      label: 'Bộ sách giáo khoa',
      value: cleanText(content.textbookSeries) || 'Không chỉ định bộ sách cụ thể',
    },
    {
      label: 'Tổng số tiết & thời lượng',
      value: `${timing.actualPeriods} tiết (${timing.totalDurationMinutes} phút) • Dự kiến GV nhập: ${timing.plannedPeriods} tiết`,
    },
  ];

  const overviewRows = content.weeklyPeriods.map((p, idx) => [
    `Tiết ${p.periodNumber || idx + 1}`,
    cleanText(p.lessonTitle),
    `${p.durationMinutes} phút`,
    p.learningObjectives.map(cleanText).filter(Boolean).join('; ') || '—',
  ]);
  overviewRows.push([
    'Tổng',
    `${timing.actualPeriods} tiết`,
    `${timing.totalDurationMinutes} phút`,
    timing.warnings.length > 0 ? timing.warnings.join(' ') : 'Phân bổ nhất quán',
  ]);

  const detailRows = content.weeklyPeriods.map((p, idx) => {
    const col1 = [
      `Tiết ${p.periodNumber || idx + 1}: ${cleanText(p.lessonTitle)}`,
      `Thời lượng: ${p.durationMinutes} phút`,
      p.expectedOutcomes.length > 0
        ? `YCCĐ: ${p.expectedOutcomes.map(cleanText).join('; ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const col2 = [
      p.teachingContent ? `Nội dung: ${cleanText(p.teachingContent)}` : '',
      p.teacherActivities ? `GV: ${cleanText(p.teacherActivities)}` : '',
    ]
      .filter(Boolean)
      .join('\n') || '—';

    const col3 = cleanText(p.studentActivities) || '—';
    const col4 = [
      p.assessment ? `Đánh giá: ${cleanText(p.assessment)}` : '',
      p.additionalNotes ? `Ghi chú: ${cleanText(p.additionalNotes)}` : '',
    ]
      .filter(Boolean)
      .join('\n') || '—';

    return [col1, col2, col3, col4];
  });

  const sections: ExportDocumentSection[] = [
    {
      heading: 'I. MỤC TIÊU CHUNG CỦA TUẦN HỌC',
      blocks:
        content.weeklyObjectives.length > 0
          ? [{ kind: 'bullet_list', items: content.weeklyObjectives.map(cleanText).filter(Boolean) }]
          : [{ kind: 'paragraph', text: '(Giáo viên bổ sung mục tiêu tuần học.)', italic: true }],
    },
    {
      heading: 'II. THIẾT BỊ, HỌC LIỆU CẦN CHUẨN BỊ TRONG TUẦN',
      blocks:
        content.requiredMaterials.length > 0
          ? [{ kind: 'bullet_list', items: content.requiredMaterials.map(cleanText).filter(Boolean) }]
          : [{ kind: 'paragraph', text: '(Gợi ý học liệu sẽ do giáo viên điều chỉnh theo điều kiện nhà trường.)', italic: true }],
    },
    {
      heading: 'III. BẢNG PHÂN BỔ THỜI GIAN & TIẾN TRÌNH CÁC TIẾT TRONG TUẦN',
      blocks: [
        {
          kind: 'table',
          headers: ['Tiết', 'Tên bài học', 'Thời lượng', 'Mục tiêu trọng tâm'],
          colWidthsPercent: [12, 33, 15, 40],
          rows: overviewRows,
        },
        {
          kind: 'table',
          headers: [
            'Tiết & Yêu cầu cần đạt',
            'Nội dung & Hoạt động GV',
            'Hoạt động của Học sinh',
            'Đánh giá & Ghi chú',
          ],
          colWidthsPercent: [22, 32, 26, 20],
          rows: detailRows,
        },
      ],
    },
    {
      heading: 'IV. KIỂM TRA ĐÁNH GIÁ & GHI CHÚ GIÁO VIÊN',
      blocks: [
        {
          kind: 'paragraph',
          label: 'Phương án kiểm tra, đánh giá tuần',
          text: cleanText(content.assessmentNotes) || '(Giáo viên bổ sung phương án kiểm tra đánh giá.)',
          italic: !cleanText(content.assessmentNotes),
        },
        ...(content.teacherNotes
          ? [{ kind: 'paragraph' as const, label: 'Ghi chú bổ sung', text: cleanText(content.teacherNotes) }]
          : []),
      ],
    },
    {
      heading: 'V. ĐIỀU CHỈNH SAU TUẦN DẠY',
      blocks: [
        {
          kind: 'paragraph',
          text:
            cleanText(content.postTeachingReflection) ||
            '(Để trống – Giáo viên tự ghi nhận điều chỉnh thực tế sau khi kết thúc tuần dạy.)',
          italic: !cleanText(content.postTeachingReflection),
        },
      ],
    },
  ];

  return {
    docType: 'weekly',
    superTitle: 'KẾ HOẠCH DẠY HỌC THEO TUẦN',
    documentTitle:
      cleanText(material.title) ||
      `Kế hoạch tuần ${content.weekNumber} – ${cleanText(content.subject)} Lớp ${content.grade}`,
    frameworkLabel: getCurriculumFrameworkLabel(content.curriculumFramework),
    draftNotice:
      cleanText(content.curriculumNotice) ||
      'Bản dự thảo kế hoạch dạy học theo tuần; giáo viên đối chiếu phân phối chương trình và yêu cầu nhà trường trước khi sử dụng.',
    metadataRows,
    sections,
    footerNote: 'Xuất từ EduFlow – Bản dự thảo tham khảo cho giáo viên tự rà soát chuyên môn.',
  };
}

function buildLectureExportDocument(
  material: TeacherLectureMaterial
): NormalizedExportDocument {
  const { content } = material;
  const g = content.generalInfo;
  const op = content.opening;
  const cl = content.closing;

  const totalPlannedMin =
    Math.max(0, Number(op.durationMinutes) || 0) +
    content.sections.reduce((s, sec) => s + Math.max(0, Number(sec.durationMinutes) || 0), 0) +
    Math.max(0, Number(cl.durationMinutes) || 0);

  const metadataRows: Array<{ label: string; value: string }> = [
    {
      label: 'Cấp học / Khối lớp',
      value: `${getEducationLevelShortLabel(g.educationLevel)} – Lớp ${g.grade}`,
    },
    { label: 'Môn học', value: cleanText(g.subject) || 'Chưa ghi' },
    {
      label: 'Bộ sách giáo khoa',
      value: cleanText(g.textbookSeries) || 'Không chỉ định bộ sách cụ thể',
    },
    {
      label: 'Thời lượng bài giảng',
      value: `${g.durationMinutes} phút (Phân bổ thực tế: ${totalPlannedMin} phút)`,
    },
    {
      label: 'Phong cách & Mức độ',
      value: `${getLectureTeachingStyleLabel(g.teachingStyle)} • ${getLectureDetailLevelLabel(g.detailLevel)}`,
    },
  ];

  if (g.sourceReference.sourceMode === 'saved_lesson_plan' && g.sourceReference.sourceTitle) {
    metadataRows.push({
      label: 'Giáo án nguồn tham chiếu',
      value: cleanText(g.sourceReference.sourceTitle),
    });
  }

  const openingBlocks: ExportSectionBlock[] = [];
  if (op.greetingAndIntro) {
    openingBlocks.push({
      kind: 'paragraph',
      label: 'Lời giới thiệu',
      text: cleanText(op.greetingAndIntro),
    });
  }
  if (op.hookSituation) {
    openingBlocks.push({
      kind: 'paragraph',
      label: 'Tình huống gợi mở',
      text: cleanText(op.hookSituation),
    });
  }
  if (op.priorKnowledgeReview.length > 0) {
    openingBlocks.push({
      kind: 'bullet_list',
      subHeading: 'Kiến thức cần nhắc lại',
      items: op.priorKnowledgeReview.map(cleanText).filter(Boolean),
    });
  }
  if (op.teacherGoalStatement) {
    openingBlocks.push({
      kind: 'paragraph',
      label: 'Mục tiêu giáo viên truyền đạt',
      text: cleanText(op.teacherGoalStatement),
    });
  }
  if (op.leadInScript) {
    openingBlocks.push({
      kind: 'paragraph',
      label: 'Lời dẫn vào bài mới',
      text: cleanText(op.leadInScript),
      italic: true,
    });
  }
  if (openingBlocks.length === 0) {
    openingBlocks.push({ kind: 'paragraph', text: '(Chưa có nội dung mở đầu.)', italic: true });
  }

  const timeRows: string[][] = [
    ['Mở đầu', 'Dẫn nhập & gợi mở bài học', `${op.durationMinutes} phút`],
    ...content.sections.map((sec, idx) => [
      `Phần ${idx + 1}`,
      cleanText(sec.title),
      `${sec.durationMinutes} phút`,
    ]),
    ['Tổng kết', 'Tóm tắt, ghi nhớ & lời kết', `${cl.durationMinutes} phút`],
    ['Tổng cộng', `${content.sections.length} phần kiến thức`, `${totalPlannedMin} phút`],
  ];

  const sectionExports: ExportDocumentSection[] = content.sections.map((sec, idx) => {
    const blocks: ExportSectionBlock[] = [];

    if (sec.coreKnowledge.length > 0) {
      blocks.push({
        kind: 'bullet_list',
        subHeading: '1. Kiến thức trọng tâm',
        items: sec.coreKnowledge.map(cleanText).filter(Boolean),
      });
    }
    if (sec.explanationContent) {
      blocks.push({
        kind: 'paragraph',
        label: '2. Nội dung giải thích',
        text: cleanText(sec.explanationContent),
      });
    }
    if (sec.suggestedTeacherScript) {
      blocks.push({
        kind: 'paragraph',
        label: '3. Lời thuyết giảng gợi ý cho giáo viên',
        text: cleanText(sec.suggestedTeacherScript),
      });
    }
    if (sec.illustrativeExamples.length > 0) {
      blocks.push({
        kind: 'table',
        headers: ['Ví dụ minh họa', 'Lời giải / Phân tích', 'Cách triển khai trên lớp'],
        colWidthsPercent: [34, 38, 28],
        rows: sec.illustrativeExamples.map((ex, exIdx) => [
          `${exIdx + 1}. ${cleanText(ex.title)}\n${cleanText(ex.problemOrSituation)}`.trim(),
          cleanText(ex.solutionOrExplanation) || '—',
          cleanText(ex.deliverySteps) || '—',
        ]),
      });
    }
    if (sec.exampleDeliveryGuide) {
      blocks.push({
        kind: 'paragraph',
        label: 'Hướng dẫn triển khai ví dụ',
        text: cleanText(sec.exampleDeliveryGuide),
      });
    }
    if (sec.commonMisconceptions.length > 0) {
      blocks.push({
        kind: 'bullet_list',
        subHeading: '4. Lưu ý / lỗi hiểu sai thường gặp',
        items: sec.commonMisconceptions.map(cleanText).filter(Boolean),
      });
    }
    const inter = sec.interactionSuggestion;
    if (
      inter.thinkingScenario ||
      inter.teacherFacilitation ||
      inter.shortClassActivity ||
      inter.expectedStudentResponses
    ) {
      blocks.push({
        kind: 'table',
        headers: ['Tình huống & Gợi mở', 'Hoạt động ngắn', 'Dự kiến phản hồi học sinh'],
        colWidthsPercent: [38, 32, 30],
        rows: [
          [
            [
              inter.thinkingScenario ? `Tình huống: ${cleanText(inter.thinkingScenario)}` : '',
              inter.teacherFacilitation ? `GV gợi mở: ${cleanText(inter.teacherFacilitation)}` : '',
            ]
              .filter(Boolean)
              .join('\n') || '—',
            cleanText(inter.shortClassActivity) || '—',
            cleanText(inter.expectedStudentResponses) || '—',
          ],
        ],
      });
    }
    if (sec.transitionToNext) {
      blocks.push({
        kind: 'paragraph',
        label: 'Câu chuyển tiếp sang phần tiếp theo',
        text: cleanText(sec.transitionToNext),
        italic: true,
      });
    }

    return {
      heading: `III.${idx + 1}. ${cleanText(sec.title).toUpperCase()} (${sec.durationMinutes} PHÚT)`,
      blocks:
        blocks.length > 0
          ? blocks
          : [{ kind: 'paragraph', text: '(Giáo viên bổ sung nội dung phần này.)', italic: true }],
    };
  });

  const closingBlocks: ExportSectionBlock[] = [];
  if (cl.knowledgeSummary.length > 0) {
    closingBlocks.push({
      kind: 'bullet_list',
      subHeading: '1. Tóm tắt kiến thức',
      items: cl.knowledgeSummary.map(cleanText).filter(Boolean),
    });
  }
  if (cl.keyTakeaways.length > 0) {
    closingBlocks.push({
      kind: 'bullet_list',
      subHeading: '2. Kiến thức cốt lõi cần ghi nhớ',
      items: cl.keyTakeaways.map(cleanText).filter(Boolean),
    });
  }
  if (cl.closingScript) {
    closingBlocks.push({
      kind: 'paragraph',
      label: '3. Lời kết bài giảng',
      text: cleanText(cl.closingScript),
    });
  }
  if (cl.nextStepSuggestion) {
    closingBlocks.push({
      kind: 'paragraph',
      label: '4. Chuyển sang luyện tập / bài tiếp theo',
      text: cleanText(cl.nextStepSuggestion),
    });
  }
  if (cl.teacherNotes) {
    closingBlocks.push({
      kind: 'paragraph',
      label: '5. Lưu ý dành riêng cho giáo viên',
      text: cleanText(cl.teacherNotes),
      italic: true,
    });
  }
  if (closingBlocks.length === 0) {
    closingBlocks.push({ kind: 'paragraph', text: '(Chưa có nội dung tổng kết.)', italic: true });
  }

  return {
    docType: 'lecture',
    superTitle: 'TÀI LIỆU HỖ TRỢ THUYẾT GIẢNG TRÊN LỚP',
    documentTitle: cleanText(material.title) || 'Bài thuyết giảng',
    frameworkLabel: `Trợ lý thuyết giảng EduFlow PLUS • ${getEducationLevelShortLabel(g.educationLevel)}`,
    draftNotice:
      cleanText(content.pedagogicalNotice) ||
      'Nội dung thuyết giảng gợi ý hỗ trợ giáo viên chuẩn bị bài dạy; giáo viên rà soát chuyên môn trước khi sử dụng.',
    metadataRows,
    sections: [
      {
        heading: 'I. MỤC TIÊU BÀI THUYẾT GIẢNG & PHÂN BỔ THỜI GIAN',
        blocks: [
          ...(g.learningObjectives.length > 0
            ? [
                {
                  kind: 'bullet_list' as const,
                  subHeading: 'Mục tiêu cần đạt',
                  items: g.learningObjectives.map(cleanText).filter(Boolean),
                },
              ]
            : []),
          {
            kind: 'table',
            headers: ['Giai đoạn', 'Nội dung chính', 'Thời lượng'],
            colWidthsPercent: [20, 62, 18],
            rows: timeRows,
          },
        ],
      },
      {
        heading: `II. MỞ ĐẦU BÀI GIẢNG (${op.durationMinutes} PHÚT)`,
        blocks: openingBlocks,
      },
      ...sectionExports,
      {
        heading: `IV. TỔNG KẾT & CHUYỂN TIẾP CUỐI BÀI (${cl.durationMinutes} PHÚT)`,
        blocks: closingBlocks,
      },
    ],
    footerNote: 'Xuất từ EduFlow PLUS – Tài liệu hỗ trợ thuyết giảng dành cho giáo viên.',
  };
}

function buildQuickQuestionsExportDocument(
  material: TeacherQuickQuestionsMaterial,
  options?: LessonExportOptions
): NormalizedExportDocument {
  const isTeacher = options?.exportVariant === 'teacher';
  const sc = material.structured_content;
  const purposeLabel = QUICK_QUESTION_PURPOSE_META[sc.purpose]?.label || sc.purpose;

  const metadataRows: Array<{ label: string; value: string }> = [
    { label: 'Môn học', value: cleanText(sc.subject) },
    { label: 'Khối / Lớp', value: `${cleanText(sc.grade)} (${getEducationLevelShortLabel(sc.educationLevel)})` },
    { label: 'Bộ sách', value: cleanText(sc.textbookSeries) },
    { label: 'Bài học', value: cleanText(sc.lessonTitle) },
    { label: 'Mục đích sử dụng', value: purposeLabel },
    { label: 'Số lượng câu hỏi', value: `${sc.questions.length} câu` },
  ];

  if (sc.previousLessonTitle) {
    metadataRows.push({ label: 'Bài học trước (ôn tập)', value: cleanText(sc.previousLessonTitle) });
  }

  const questionBlocks: ExportSectionBlock[] = [];
  if (isTeacher && sc.teacherSummary) {
    questionBlocks.push({
      kind: 'paragraph',
      label: 'Tóm tắt sư phạm cho giáo viên',
      text: cleanText(sc.teacherSummary),
    });
  }

  sc.questions.forEach((q, idx) => {
    const headerSuffix = isTeacher
      ? ` [${QUICK_QUESTION_TYPE_META[q.type].label} • ${COGNITIVE_LEVEL_META[q.cognitiveLevel].label}]`
      : '';
    questionBlocks.push({
      kind: 'paragraph',
      label: `Câu ${idx + 1}${headerSuffix}`,
      text: cleanText(q.prompt),
    });

    if (q.type === 'mcq') {
      questionBlocks.push({
        kind: 'bullet_list',
        items: q.options.map(
          (opt, optIdx) => `${QUICK_QUESTION_OPTION_LETTERS[optIdx]}. ${cleanText(opt)}`
        ),
      });
    } else if (q.type === 'true_false') {
      questionBlocks.push({
        kind: 'paragraph',
        text: '[ ] Đúng      [ ] Sai',
      });
    } else if (!isTeacher && (q.type === 'short_answer' || q.type === 'open_ended')) {
      questionBlocks.push({
        kind: 'paragraph',
        text: 'Trả lời: ....................................................................................',
        italic: true,
      });
    }

    if (isTeacher) {
      questionBlocks.push({
        kind: 'paragraph',
        label: 'Đáp án',
        text: cleanText(getQuestionDisplayAnswer(q)),
      });
      if (q.type === 'short_answer' && q.acceptableAnswers.length > 1) {
        questionBlocks.push({
          kind: 'paragraph',
          label: 'Chấp nhận thêm',
          text: q.acceptableAnswers.slice(1).map(cleanText).join('; '),
        });
      }
      if (q.type === 'oral' && q.followUpPrompt) {
        questionBlocks.push({
          kind: 'paragraph',
          label: 'Gợi mở tiếp',
          text: cleanText(q.followUpPrompt),
        });
      }
      if (q.explanation) {
        questionBlocks.push({
          kind: 'paragraph',
          label: 'Giải thích',
          text: cleanText(q.explanation),
        });
      }
      if (q.hint) {
        questionBlocks.push({
          kind: 'paragraph',
          label: 'Gợi ý cho học sinh',
          text: cleanText(q.hint),
          italic: true,
        });
      }
      if (q.teacherNote) {
        questionBlocks.push({
          kind: 'paragraph',
          label: 'Ghi chú giáo viên',
          text: cleanText(q.teacherNote),
          italic: true,
        });
      }
    }
  });

  return {
    docType: 'quick_questions',
    superTitle: isTeacher
      ? 'BỘ CÂU HỎI HỎI ĐÁP NHANH & ĐÁP ÁN (BẢN GIÁO VIÊN)'
      : 'PHIẾU CÂU HỎI HỎI ĐÁP NHANH (BẢN HỌC SINH)',
    documentTitle: cleanText(material.title || sc.title),
    frameworkLabel: `Trợ lý hỏi đáp nhanh EduFlow PLUS • ${getEducationLevelShortLabel(sc.educationLevel)}`,
    draftNotice: isTeacher
      ? 'Bản dành cho giáo viên gồm đầy đủ đáp án, giải thích và gợi ý điều phối lớp học.'
      : 'Phiếu câu hỏi dành cho học sinh (đã ẩn toàn bộ đáp án, giải thích và ghi chú giáo viên).',
    metadataRows,
    sections: [
      {
        heading: isTeacher ? 'NỘI DUNG CÂU HỎI & ĐÁP ÁN CHI TIẾT' : 'NỘI DUNG CÂU HỎI',
        blocks: questionBlocks,
      },
    ],
    footerNote: isTeacher
      ? 'Xuất từ EduFlow PLUS – Bản giáo viên.'
      : 'Xuất từ EduFlow PLUS – Phiếu học sinh.',
  };
}

export function buildLessonExportDocument(
  material: TeacherExportableMaterial,
  options?: LessonExportOptions
): NormalizedExportDocument {
  if (isQuickQuestionsMaterial(material)) {
    return buildQuickQuestionsExportDocument(material, options);
  }
  const baseMaterial = material as TeacherLessonMaterial | TeacherLectureMaterial;
  if (baseMaterial.materialType === 'lesson_plan_weekly') {
    return buildWeeklyExportDocument(baseMaterial);
  }
  if (baseMaterial.materialType === 'lecture_content') {
    return buildLectureExportDocument(baseMaterial);
  }
  return buildPeriodExportDocument(baseMaterial, options);
}
