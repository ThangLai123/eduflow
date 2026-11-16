import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { 
  QuestionBankItem, 
  QuestionBankFilter, 
  ExamQuestion, 
  QuestionType, 
  CognitiveLevel,
  EducationLevel 
} from '../types';
import type { User } from '@supabase/supabase-js';
import { getGradesForEducationLevel } from '../utils/educationLevelHelper';

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface BankTaxonomy {
  subjects: string[];
  grades: string[];
  chapters: string[];
  topics: string[];
  lessons: string[];
  curriculumStandards: string[];
  textbooks: string[];
  questionTypes: QuestionType[];
  levels: CognitiveLevel[];
}

import { 
  getSubjectAliases, 
  normalizeSubjectName, 
  isMatchingSubject, 
  getSubjectsForEducationLevel 
} from '../utils/subjectHelper';

export { getSubjectAliases, normalizeSubjectName, isMatchingSubject };

/**
 * Chuyển đổi bản ghi DB question_bank sang kiểu QuestionBankItem của frontend
 */
export function mapDbRowToQuestionItem(row: any): QuestionBankItem {
  return {
    id: row.id,
    teacherId: row.teacher_id,
    isShared: Boolean(row.is_shared),
    educationLevel: row.education_level || 'secondary',
    grade: String(row.grade || '6'),
    subject: row.subject || 'Toán học',
    chapter: row.chapter || '',
    topic: row.topic || 'Chủ đề chung',
    lesson: row.lesson || 'Bài học chung',
    curriculumStandard: row.curriculum_standard || 'GDPT 2018',
    textbook: row.textbook || 'Chung',
    requiredOutcome: row.required_outcome,
    questionText: row.question_text || '',
    questionType: (row.question_type as QuestionType) || 'mcq',
    level: (row.level as CognitiveLevel) || 'recognition',
    options: Array.isArray(row.options) ? row.options : [],
    subQuestions: Array.isArray(row.sub_questions) ? row.sub_questions : [],
    correctAnswer: row.correct_answer || '',
    solutionExplanation: row.solution_explanation || '',
    answerRubric: row.answer_rubric && typeof row.answer_rubric === 'object' ? row.answer_rubric : undefined,
    points: Number(row.points) || 1.0,
    source: row.source || 'Ngân hàng EduFlow',
    status: row.status || 'approved',
    isVerified: Boolean(row.is_verified),
    isActive: row.is_active !== undefined ? Boolean(row.is_active) : true,
    rejectionReason: row.rejection_reason,
    version: Number(row.version) || 1,
    imageUrl: row.image_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * TRUY VẤN NGÂN HÀNG CÂU HỎI DÙNG CHUNG (EduFlow Bank Admin)
 * Bắt buộc thỏa mãn đồng thời 4 điều kiện:
 *   1. status = 'approved'
 *   2. is_verified = true
 *   3. is_shared = true
 *   4. is_active = true
 * Phân trang bằng range(from, to) và không dùng dữ liệu mẫu khi thất bại.
 */
export async function fetchSharedQuestions(
  filter: QuestionBankFilter = {}
): Promise<PaginatedResult<QuestionBankItem>> {
  if (!isSupabaseConfigured() || !supabase) {
    throw new Error('Supabase chưa được cấu hình. Vui lòng kiểm tra biến môi trường kết nối.');
  }

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.max(1, Math.min(100, filter.pageSize || 10));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // Kiểm tra trường hợp thiếu cấp học (Section VI):
  // Giao diện giáo viên KHÔNG được coi educationLevel thiếu/null là quyền xem tất cả.
  // Không được trả về toàn bộ ngân hàng (khối 1-12) khi profile chưa tải xong hoặc thiếu cấp học.
  // EduFlow Bank Admin quản trị toàn bộ ngân hàng thông qua quyền isAdmin === true thực tế.
  if (!filter.isAdmin) {
    const hasSpecificGrade = filter.grade && filter.grade !== 'all';
    const hasAllowedGrades = filter.allowedGrades && filter.allowedGrades.length > 0;
    const hasEducationLevel = Boolean(filter.educationLevel);

    if (!hasSpecificGrade && !hasAllowedGrades && !hasEducationLevel) {
      console.warn('[QuestionBankService] Giáo viên chưa xác định cấp học hoặc hồ sơ đang tải, chặn trả về toàn bộ ngân hàng 1-12.');
      return {
        items: [],
        totalCount: 0,
        page,
        pageSize,
        totalPages: 0,
      };
    }

    // Với giáo viên THCS và THPT: Bắt buộc phải có môn giảng dạy hợp lệ
    if (filter.educationLevel === 'lower_secondary' || filter.educationLevel === 'upper_secondary') {
      const effectiveSubject = filter.teacherSubject?.trim() || (filter.subject !== 'all' ? filter.subject?.trim() : undefined);
      if (!effectiveSubject) {
        console.warn('[QuestionBankService] Giáo viên THCS/THPT chưa chọn môn giảng dạy, chặn trả về ngân hàng chung.');
        return {
          items: [],
          totalCount: 0,
          page,
          pageSize,
          totalPages: 0,
        };
      }
    }
  }

  // Bắt đầu query với 4 điều kiện cốt lõi của Section III
  let query = supabase
    .from('question_bank')
    .select('*', { count: 'exact' })
    .eq('is_shared', true)
    .eq('status', 'approved')
    .eq('is_verified', true)
    .eq('is_active', true);

  // Bộ lọc Khối lớp: Hỗ trợ lọc theo khối cụ thể, danh sách allowedGrades hoặc educationLevel (Section V)
  if (filter.grade && filter.grade !== 'all') {
    query = query.eq('grade', filter.grade);
  } else if (filter.allowedGrades && filter.allowedGrades.length > 0) {
    query = query.in('grade', filter.allowedGrades);
  } else if (filter.educationLevel) {
    const grades = getGradesForEducationLevel(filter.educationLevel);
    if (grades.length > 0) {
      query = query.in('grade', grades);
    }
  }

  // Bộ lọc Môn học:
  // - THCS/THPT: Luôn bắt buộc đúng môn của giáo viên
  // - Tiểu học: Xem tất cả các môn lớp 1-5, hoặc lọc nếu giáo viên chọn 1 môn cụ thể
  if (!filter.isAdmin && (filter.educationLevel === 'lower_secondary' || filter.educationLevel === 'upper_secondary')) {
    const effectiveSubject = filter.teacherSubject?.trim() || (filter.subject !== 'all' ? filter.subject?.trim() : '');
    if (effectiveSubject) {
      const aliases = getSubjectAliases(effectiveSubject);
      query = aliases.length === 1 ? query.eq('subject', aliases[0]) : query.in('subject', aliases);
    }
  } else if (filter.educationLevel === 'primary') {
    if (filter.subject && filter.subject !== 'all') {
      const aliases = getSubjectAliases(filter.subject);
      query = aliases.length === 1 ? query.eq('subject', aliases[0]) : query.in('subject', aliases);
    }
  } else if (filter.subject && filter.subject !== 'all') {
    const aliases = getSubjectAliases(filter.subject);
    if (aliases.length === 1) {
      query = query.eq('subject', aliases[0]);
    } else {
      query = query.in('subject', aliases);
    }
  }

  // Bộ lọc Chương
  if (filter.chapter && filter.chapter !== 'all' && filter.chapter.trim()) {
    query = query.ilike('chapter', `%${filter.chapter.trim()}%`);
  }

  // Bộ lọc Chủ đề
  if (filter.topic && filter.topic !== 'all' && filter.topic.trim()) {
    query = query.ilike('topic', `%${filter.topic.trim()}%`);
  }

  // Bộ lọc Bài học
  if (filter.lesson && filter.lesson !== 'all' && filter.lesson.trim()) {
    query = query.ilike('lesson', `%${filter.lesson.trim()}%`);
  }

  // Bộ lọc Mức độ nhận thức
  if (filter.level && filter.level !== 'all') {
    query = query.eq('level', filter.level);
  }

  // Bộ lọc Loại câu hỏi (4 loại)
  if (filter.questionType && filter.questionType !== 'all') {
    query = query.eq('question_type', filter.questionType);
  }

  // Bộ lọc Chương trình GDPT
  if (filter.curriculumStandard && filter.curriculumStandard !== 'all') {
    query = query.eq('curriculum_standard', filter.curriculumStandard);
  }

  // Bộ lọc Bộ sách
  if (filter.textbook && filter.textbook !== 'all') {
    query = query.eq('textbook', filter.textbook);
  }

  // Bộ lọc từ khóa nội dung
  if (filter.searchQuery && filter.searchQuery.trim()) {
    const q = filter.searchQuery.trim();
    query = query.or(`question_text.ilike.%${q}%,topic.ilike.%${q}%,lesson.ilike.%${q}%,solution_explanation.ilike.%${q}%`);
  }

  // Sắp xếp và phân trang
  query = query
    .order('created_at', { ascending: false })
    .range(from, to);

  const { data, error, count } = await query;

  if (error) {
    console.error('[SharedQuestionBankService] Lỗi truy vấn ngân hàng câu hỏi dùng chung:', error);
    throw new Error(`Không thể tải ngân hàng câu hỏi dùng chung: ${error.message}`);
  }

  const items = (data || []).map(mapDbRowToQuestionItem);
  const totalCount = count || 0;
  const totalPages = Math.ceil(totalCount / pageSize);

  return {
    items,
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

/**
 * TRUY VẤN NGÂN HÀNG CÂU HỎI CÁ NHÂN (Do giáo viên tự tạo hoặc lưu riêng)
 */
export async function fetchPersonalQuestions(
  user: User | null,
  filter: QuestionBankFilter = {}
): Promise<PaginatedResult<QuestionBankItem>> {
  if (!user) {
    return {
      items: [],
      totalCount: 0,
      page: 1,
      pageSize: filter.pageSize || 10,
      totalPages: 0,
    };
  }

  if (!isSupabaseConfigured() || !supabase) {
    throw new Error('Supabase chưa được cấu hình.');
  }

  const page = Math.max(1, filter.page || 1);
  const pageSize = Math.max(1, Math.min(100, filter.pageSize || 10));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  if (!filter.isAdmin) {
    const hasSpecificGrade = filter.grade && filter.grade !== 'all';
    const hasAllowedGrades = filter.allowedGrades && filter.allowedGrades.length > 0;
    const hasEducationLevel = Boolean(filter.educationLevel);

    if (!hasSpecificGrade && !hasAllowedGrades && !hasEducationLevel) {
      return {
        items: [],
        totalCount: 0,
        page,
        pageSize,
        totalPages: 0,
      };
    }
  }

  let query = supabase
    .from('question_bank')
    .select('*', { count: 'exact' })
    .eq('teacher_id', user.id);

  if (filter.grade && filter.grade !== 'all') {
    query = query.eq('grade', filter.grade);
  } else if (filter.allowedGrades && filter.allowedGrades.length > 0) {
    query = query.in('grade', filter.allowedGrades);
  } else if (filter.educationLevel) {
    const grades = getGradesForEducationLevel(filter.educationLevel);
    if (grades.length > 0) {
      query = query.in('grade', grades);
    }
  }

  if (filter.subject && filter.subject !== 'all') {
    const aliases = getSubjectAliases(filter.subject);
    if (aliases.length === 1) {
      query = query.eq('subject', aliases[0]);
    } else {
      query = query.in('subject', aliases);
    }
  }

  if (filter.level && filter.level !== 'all') {
    query = query.eq('level', filter.level);
  }

  if (filter.questionType && filter.questionType !== 'all') {
    query = query.eq('question_type', filter.questionType);
  }

  if (filter.status && filter.status !== 'all') {
    query = query.eq('status', filter.status);
  }

  if (filter.searchQuery && filter.searchQuery.trim()) {
    const q = filter.searchQuery.trim();
    query = query.or(`question_text.ilike.%${q}%,topic.ilike.%${q}%,lesson.ilike.%${q}%`);
  }

  query = query
    .order('created_at', { ascending: false })
    .range(from, to);

  const { data, error, count } = await query;

  if (error) {
    console.error('[SharedQuestionBankService] Lỗi truy vấn câu hỏi cá nhân:', error);
    throw new Error(`Không thể tải ngân hàng câu hỏi cá nhân: ${error.message}`);
  }

  const items = (data || []).map(mapDbRowToQuestionItem);
  const totalCount = count || 0;
  const totalPages = Math.ceil(totalCount / pageSize);

  return {
    items,
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

/**
 * THÊM CÂU HỎI MỚI VÀO NGÂN HÀNG CÁ NHÂN CỦA GIÁO VIÊN
 * Chỉ được tạo câu hỏi gắn với teacher_id của người dùng hiện tại
 */
export async function createPersonalQuestion(
  question: Omit<QuestionBankItem, 'id' | 'createdAt' | 'updatedAt'>,
  user: User | null
): Promise<QuestionBankItem> {
  if (!user) {
    throw new Error('Yêu cầu đăng nhập để lưu câu hỏi cá nhân.');
  }

  if (!isSupabaseConfigured() || !supabase) {
    throw new Error('Supabase chưa sẵn sàng.');
  }

  const payload = {
    teacher_id: user.id,
    is_shared: false, // Câu hỏi cá nhân luôn là false trừ khi được Admin kiểm duyệt
    education_level: question.educationLevel || 'secondary',
    grade: question.grade,
    subject: question.subject,
    chapter: question.chapter || '',
    topic: question.topic,
    lesson: question.lesson,
    curriculum_standard: question.curriculumStandard || 'GDPT 2018',
    textbook: question.textbook || 'Chung',
    required_outcome: question.requiredOutcome || null,
    question_text: question.questionText,
    question_type: question.questionType,
    level: question.level,
    options: question.options || [],
    sub_questions: question.subQuestions || [],
    correct_answer: question.correctAnswer,
    solution_explanation: question.solutionExplanation || '',
    answer_rubric: question.answerRubric || {},
    points: question.points || 1.0,
    source: question.source || 'Giáo viên tự tạo',
    status: question.status || 'approved',
    is_verified: question.isVerified || false,
    is_active: true,
  };

  const { data, error } = await supabase
    .from('question_bank')
    .insert(payload)
    .select()
    .single();

  if (error) {
    console.error('[SharedQuestionBankService] Lỗi tạo câu hỏi cá nhân:', error);
    throw new Error(`Không thể tạo câu hỏi cá nhân: ${error.message}`);
  }

  return mapDbRowToQuestionItem(data);
}

/**
 * CẬP NHẬT CÂU HỎI CÁ NHÂN
 * Bảo vệ: Giáo viên TUYỆT ĐỐI KHÔNG được cập nhật câu hỏi dùng chung của hệ thống.
 */
export async function updatePersonalQuestion(
  id: string,
  updates: Partial<QuestionBankItem>,
  user: User | null
): Promise<QuestionBankItem> {
  if (!user) {
    throw new Error('Yêu cầu đăng nhập để sửa câu hỏi.');
  }

  if (!isSupabaseConfigured() || !supabase) {
    throw new Error('Supabase chưa sẵn sàng.');
  }

  // 1. Kiểm tra quyền sở hữu trước khi thực hiện
  const { data: existing, error: checkError } = await supabase
    .from('question_bank')
    .select('id, teacher_id, is_shared')
    .eq('id', id)
    .single();

  if (checkError || !existing) {
    throw new Error('Không tìm thấy câu hỏi cần cập nhật.');
  }

  if (existing.is_shared && existing.teacher_id !== user.id) {
    throw new Error('Bạn không có quyền chỉnh sửa câu hỏi dùng chung của hệ thống EduFlow. Hãy dùng chức năng "Tạo bản sao riêng".');
  }

  const payload: any = {
    updated_at: new Date().toISOString(),
  };

  if (updates.questionText !== undefined) payload.question_text = updates.questionText;
  if (updates.questionType !== undefined) payload.question_type = updates.questionType;
  if (updates.grade !== undefined) payload.grade = updates.grade;
  if (updates.subject !== undefined) payload.subject = updates.subject;
  if (updates.chapter !== undefined) payload.chapter = updates.chapter;
  if (updates.topic !== undefined) payload.topic = updates.topic;
  if (updates.lesson !== undefined) payload.lesson = updates.lesson;
  if (updates.level !== undefined) payload.level = updates.level;
  if (updates.options !== undefined) payload.options = updates.options;
  if (updates.subQuestions !== undefined) payload.sub_questions = updates.subQuestions;
  if (updates.correctAnswer !== undefined) payload.correct_answer = updates.correctAnswer;
  if (updates.solutionExplanation !== undefined) payload.solution_explanation = updates.solutionExplanation;
  if (updates.answerRubric !== undefined) payload.answer_rubric = updates.answerRubric;
  if (updates.points !== undefined) payload.points = updates.points;
  if (updates.source !== undefined) payload.source = updates.source;
  if (updates.status !== undefined) payload.status = updates.status;

  const { data, error } = await supabase
    .from('question_bank')
    .update(payload)
    .eq('id', id)
    .eq('teacher_id', user.id)
    .select()
    .single();

  if (error) {
    console.error('[SharedQuestionBankService] Lỗi cập nhật câu hỏi:', error);
    throw new Error(`Không thể cập nhật câu hỏi: ${error.message}`);
  }

  return mapDbRowToQuestionItem(data);
}

/**
 * XÓA CÂU HỎI CÁ NHÂN
 * Bảo vệ: Giáo viên KHÔNG ĐƯỢC XÓA câu hỏi dùng chung.
 */
export async function deletePersonalQuestion(
  id: string,
  user: User | null
): Promise<boolean> {
  if (!user) {
    throw new Error('Yêu cầu đăng nhập để xóa câu hỏi.');
  }

  if (!isSupabaseConfigured() || !supabase) {
    throw new Error('Supabase chưa sẵn sàng.');
  }

  const { data: existing, error: checkError } = await supabase
    .from('question_bank')
    .select('id, teacher_id, is_shared')
    .eq('id', id)
    .single();

  if (checkError || !existing) {
    throw new Error('Không tìm thấy câu hỏi cần xóa.');
  }

  if (existing.is_shared && existing.teacher_id !== user.id) {
    throw new Error('Bạn không có quyền xóa câu hỏi dùng chung của hệ thống.');
  }

  const { error } = await supabase
    .from('question_bank')
    .delete()
    .eq('id', id)
    .eq('teacher_id', user.id);

  if (error) {
    console.error('[SharedQuestionBankService] Lỗi xóa câu hỏi:', error);
    throw new Error(`Không thể xóa câu hỏi: ${error.message}`);
  }

  return true;
}

/**
 * TẠO BẢN SAO TỪ CÂU HỎI CHUNG VÀO KHO CÁ NHÂN
 * Khi giáo viên muốn chỉnh sửa một câu hỏi chung cho mục đích riêng
 */
export async function duplicateSharedQuestionToPersonal(
  sharedItem: QuestionBankItem,
  user: User | null
): Promise<QuestionBankItem> {
  if (!user) {
    throw new Error('Vui lòng đăng nhập để tạo bản sao vào kho cá nhân.');
  }

  const copyPayload: Omit<QuestionBankItem, 'id' | 'createdAt' | 'updatedAt'> = {
    teacherId: user.id,
    isShared: false,
    educationLevel: sharedItem.educationLevel,
    grade: sharedItem.grade,
    subject: sharedItem.subject,
    chapter: sharedItem.chapter,
    topic: sharedItem.topic,
    lesson: sharedItem.lesson,
    curriculumStandard: sharedItem.curriculumStandard,
    textbook: sharedItem.textbook,
    requiredOutcome: sharedItem.requiredOutcome,
    questionText: sharedItem.questionText,
    questionType: sharedItem.questionType,
    level: sharedItem.level,
    options: [...sharedItem.options],
    subQuestions: sharedItem.subQuestions ? JSON.parse(JSON.stringify(sharedItem.subQuestions)) : [],
    correctAnswer: sharedItem.correctAnswer,
    solutionExplanation: sharedItem.solutionExplanation,
    answerRubric: sharedItem.answerRubric ? JSON.parse(JSON.stringify(sharedItem.answerRubric)) : undefined,
    points: sharedItem.points,
    source: `Sao chép từ Ngân hàng EduFlow (#${sharedItem.id.slice(0, 8)})`,
    status: 'approved',
    isVerified: sharedItem.isVerified,
    isActive: true,
  };

  return createPersonalQuestion(copyPayload, user);
}

/**
 * LẤY DANH MỤC THỰC TẾ TRONG CSDL ĐỂ XÂY DỰNG BỘ LỌC ĐỘNG
 * "Chỉ hiển thị bộ lọc có dữ liệu thực tế trong Database"
 */
export async function fetchAvailableTaxonomy(
  subjectFilter?: string,
  gradeFilter?: string,
  educationLevel?: EducationLevel | null
): Promise<BankTaxonomy> {
  const allowedGrades = educationLevel ? getGradesForEducationLevel(educationLevel) : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  const levelSubjects = educationLevel
    ? getSubjectsForEducationLevel(educationLevel).map((s) => s.name)
    : ['Toán học', 'Ngữ văn', 'Tiếng Anh', 'Khoa học tự nhiên', 'Lịch sử và Địa lí', 'Vật lí', 'Hóa học', 'Sinh học', 'Tin học', 'Công nghệ', 'Giáo dục công dân'];

  const fallbackTaxonomy: BankTaxonomy = {
    subjects: levelSubjects,
    grades: allowedGrades,
    chapters: [],
    topics: [],
    lessons: [],
    curriculumStandards: ['GDPT 2018', 'Thông tư 32/2018', 'Thông tư 17/2025'],
    textbooks: ['Chung', 'Cánh Diều', 'Kết nối tri thức', 'Chân trời sáng tạo'],
    questionTypes: ['mcq', 'true_false', 'short_answer', 'essay'],
    levels: ['recognition', 'understanding', 'application', 'advanced'],
  };

  if (!isSupabaseConfigured() || !supabase) {
    return fallbackTaxonomy;
  }

  try {
    let query = supabase
      .from('question_bank')
      .select('subject, grade, chapter, topic, lesson, curriculum_standard, textbook, question_type, level')
      .eq('is_shared', true)
      .eq('status', 'approved')
      .eq('is_verified', true)
      .eq('is_active', true);

    if (gradeFilter && gradeFilter !== 'all') {
      query = query.eq('grade', gradeFilter);
    } else if (educationLevel && allowedGrades.length > 0) {
      query = query.in('grade', allowedGrades);
    }

    if (subjectFilter && subjectFilter !== 'all') {
      const aliases = getSubjectAliases(subjectFilter);
      query = query.in('subject', aliases);
    }

    const { data, error } = await query.limit(500);

    if (error || !data || data.length === 0) {
      return fallbackTaxonomy;
    }

    const subjects = [...new Set(data.map(d => d.subject).filter(Boolean))];
    let grades = [...new Set(data.map(d => String(d.grade)).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    if (educationLevel && allowedGrades.length > 0) {
      grades = grades.filter(g => allowedGrades.includes(g));
    }
    const chapters = [...new Set(data.map(d => d.chapter).filter(Boolean))];
    const topics = [...new Set(data.map(d => d.topic).filter(Boolean))];
    const lessons = [...new Set(data.map(d => d.lesson).filter(Boolean))];
    const curriculumStandards = [...new Set(data.map(d => d.curriculum_standard).filter(Boolean))];
    const textbooks = [...new Set(data.map(d => d.textbook).filter(Boolean))];
    const questionTypes = [...new Set(data.map(d => d.question_type).filter(Boolean))] as QuestionType[];
    const levels = [...new Set(data.map(d => d.level).filter(Boolean))] as CognitiveLevel[];

    return {
      subjects: subjects.length > 0 ? subjects : fallbackTaxonomy.subjects,
      grades: grades.length > 0 ? grades : fallbackTaxonomy.grades,
      chapters,
      topics,
      lessons,
      curriculumStandards: curriculumStandards.length > 0 ? curriculumStandards : fallbackTaxonomy.curriculumStandards,
      textbooks: textbooks.length > 0 ? textbooks : fallbackTaxonomy.textbooks,
      questionTypes: questionTypes.length > 0 ? questionTypes : fallbackTaxonomy.questionTypes,
      levels: levels.length > 0 ? levels : fallbackTaxonomy.levels,
    };
  } catch (_e) {
    return fallbackTaxonomy;
  }
}

/**
 * BẢO TOÀN DỮ LIỆU KHI TẠO ĐỀ (Section VIII)
 * Đóng băng snapshot nội dung câu hỏi tại thời điểm đưa vào đề thi:
 * - originalQuestionId: lưu ID câu hỏi gốc
 * - snapshot frozen: questionText, options, subQuestions, correctAnswer, solutionExplanation, answerRubric, points
 * - source: 'shared_bank'
 * Khi Admin thu hồi hoặc sửa câu hỏi gốc sau này, đề thi cũ không bị thay đổi.
 */
export function convertBankQuestionToExamSnapshot(
  bankItem: QuestionBankItem,
  questionNumber: number,
  source: 'shared_bank' | 'personal_bank' = 'shared_bank'
): ExamQuestion {
  return {
    id: `exam-q-${Date.now()}-${bankItem.id}`,
    questionNumber,
    type: bankItem.questionType,
    level: bankItem.level,
    questionText: bankItem.questionText,
    options: bankItem.options && bankItem.options.length > 0 ? [...bankItem.options] : undefined,
    subQuestions: bankItem.subQuestions && bankItem.subQuestions.length > 0 
      ? JSON.parse(JSON.stringify(bankItem.subQuestions)) 
      : undefined,
    correctAnswer: bankItem.correctAnswer || '',
    solutionExplanation: bankItem.solutionExplanation || 'Xem hướng dẫn chi tiết theo chuẩn GDPT.',
    answerRubric: bankItem.answerRubric 
      ? JSON.parse(JSON.stringify(bankItem.answerRubric)) 
      : undefined,
    points: Number(bankItem.points) || 1.0,
    lessonPlanReference: `${bankItem.topic} – ${bankItem.lesson} (${bankItem.textbook || 'Chuẩn GDPT 2018'})`,
    isApproved: true,
    originalQuestionId: bankItem.id,
    source,
    snapshotCreatedAt: new Date().toISOString(),
  };
}
