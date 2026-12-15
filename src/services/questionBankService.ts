import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { QuestionBankItem, QuestionBankFilter, QuestionImportPreviewItem } from '../types';
import type { User } from '@supabase/supabase-js';
import { getGradesForEducationLevel, isGradeInEducationLevel } from '../utils/educationLevelHelper';
import { getSubjectAliases, isMatchingSubject } from '../utils/subjectHelper';

const STORAGE_KEY_PREFIX = 'eduflow_qb_';

// Bộ nhớ trong bộ nhớ tạm (In-memory fallback) cho môi trường Node/Vitest
const memoryStore: Record<string, string> = {};

function safeGetStorage(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch (_e) {}
  return memoryStore[key] || null;
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch (_e) {}
  memoryStore[key] = value;
}

/** Lỗi tải ngân hàng câu hỏi (mất kết nối/quyền). Giao diện hiển thị lỗi, không thay bằng câu hỏi mẫu. */
export class QuestionBankLoadError extends Error {
  constructor(message = 'Không tải được ngân hàng câu hỏi. Vui lòng thử lại.') {
    super(message);
    this.name = 'QuestionBankLoadError';
  }
}

/**
 * Tải danh sách câu hỏi từ CSDL Supabase hoặc Local Cache
 */
export async function fetchQuestionBank(
  param1?: User | null | QuestionBankFilter,
  param2?: QuestionBankFilter | User | null
): Promise<QuestionBankItem[]> {
  let user: User | null = null;
  let filters: QuestionBankFilter = {};

  if (param1 && typeof param1 === 'object' && ('id' in param1 || 'email' in param1)) {
    user = param1 as User;
    if (param2 && typeof param2 === 'object' && !('id' in param2)) {
      filters = param2 as QuestionBankFilter;
    }
  } else if (param1 && typeof param1 === 'object') {
    filters = param1 as QuestionBankFilter;
    if (param2 && typeof param2 === 'object' && ('id' in param2 || 'email' in param2)) {
      user = param2 as User;
    }
  } else if (param2 && typeof param2 === 'object') {
    if ('id' in param2 || 'email' in param2) {
      user = param2 as User;
    } else {
      filters = param2 as QuestionBankFilter;
    }
  }
  if (!filters) filters = {};

  const teacherId = user?.id || 'guest';
  const storageKey = `${STORAGE_KEY_PREFIX}${teacherId}_${filters.educationLevel || 'all'}`;

  // 1. Thử truy vấn từ Supabase nếu có kết nối
  if (isSupabaseConfigured() && supabase) {
    try {
      let query = supabase.from('question_bank').select('*');

      // Lọc khối lớp theo cấp học
      if (filters.grade && filters.grade !== 'all') {
        query = query.eq('grade', filters.grade);
      } else if (filters.allowedGrades && filters.allowedGrades.length > 0) {
        query = query.in('grade', filters.allowedGrades);
      } else if (filters.educationLevel) {
        const allowed = getGradesForEducationLevel(filters.educationLevel);
        if (allowed.length > 0) {
          query = query.in('grade', allowed);
        }
      }

      // Lọc môn học theo quy chuẩn từng cấp học
      if (!filters.isAdmin && (filters.educationLevel === 'lower_secondary' || filters.educationLevel === 'upper_secondary')) {
        const targetSub = filters.teacherSubject?.trim() || (filters.subject !== 'all' ? filters.subject?.trim() : '');
        if (targetSub) {
          const aliases = getSubjectAliases(targetSub);
          query = aliases.length === 1 ? query.eq('subject', aliases[0]) : query.in('subject', aliases);
        }
      } else if (filters.educationLevel === 'primary') {
        // Tiểu học: Xem tất cả các môn, hoặc lọc nếu giáo viên chủ động chọn 1 môn
        if (filters.subject && filters.subject !== 'all') {
          const aliases = getSubjectAliases(filters.subject);
          query = aliases.length === 1 ? query.eq('subject', aliases[0]) : query.in('subject', aliases);
        }
      } else if (filters.subject && filters.subject !== 'all') {
        const aliases = getSubjectAliases(filters.subject);
        query = aliases.length === 1 ? query.eq('subject', aliases[0]) : query.in('subject', aliases);
      }
      if (filters.level && filters.level !== 'all') {
        query = query.eq('level', filters.level);
      }
      if (filters.questionType && filters.questionType !== 'all') {
        query = query.eq('question_type', filters.questionType);
      }
      if (filters.status && filters.status !== 'all') {
        query = query.eq('status', filters.status);
      }

      const timeoutPromise = new Promise<{ data: null; error: Error }>((_, reject) =>
        setTimeout(() => reject(new Error('Supabase request timeout')), 15000)
      );
      const queryPromise = query.order('created_at', { ascending: false });
      const { data, error } = (await Promise.race([queryPromise, timeoutPromise])) as any;

      if (error) throw new QuestionBankLoadError();
      {
        const mapped: QuestionBankItem[] = data.map((d: any) => ({
          id: d.id,
          teacherId: d.teacher_id,
          isShared: Boolean(d.is_shared),
          educationLevel: d.education_level || 'secondary',
          subject: d.subject,
          grade: String(d.grade || '6'),
          chapter: d.chapter || '',
          topic: d.topic,
          lesson: d.lesson,
          curriculumStandard: d.curriculum_standard || 'GDPT 2018',
          textbook: d.textbook || 'Chung',
          requiredOutcome: d.required_outcome,
          questionText: d.question_text,
          questionType: d.question_type || 'mcq',
          level: d.level,
          options: Array.isArray(d.options) ? d.options : [],
          subQuestions: Array.isArray(d.sub_questions) ? d.sub_questions : [],
          correctAnswer: d.correct_answer || '',
          solutionExplanation: d.solution_explanation,
          answerRubric: d.answer_rubric && typeof d.answer_rubric === 'object' ? d.answer_rubric : undefined,
          points: Number(d.points) || 1.0,
          source: d.source,
          status: d.status,
          isVerified: Boolean(d.is_verified),
          isActive: d.is_active !== undefined ? Boolean(d.is_active) : true,
          rejectionReason: d.rejection_reason,
          version: d.version,
          imageUrl: d.image_url,
          createdAt: d.created_at,
          updatedAt: d.updated_at
        }));

        // Dữ liệu thật từ Supabase (có thể rỗng). Không chèn câu hỏi mẫu.
        return applyClientFilters(mapped, filters);
      }
    } catch (err) {
      console.warn('Lỗi kết nối Supabase Question Bank:', err);
      throw err instanceof QuestionBankLoadError ? err : new QuestionBankLoadError();
    }
  }

  // 2. Chưa cấu hình Supabase: chỉ đọc câu hỏi đã lưu cục bộ trên thiết bị (không có dữ liệu mẫu)
  let localList: QuestionBankItem[] = [];
  try {
    const raw = safeGetStorage(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    localList = Array.isArray(parsed) ? parsed.filter((q: QuestionBankItem) => !String(q?.id || '').startsWith('seed-')) : [];
  } catch {
    localList = [];
  }

  return applyClientFilters(localList, filters);
}

/**
 * Lọc câu hỏi phía client (search text, topic, lesson)
 */
function applyClientFilters(items: QuestionBankItem[], filters: QuestionBankFilter): QuestionBankItem[] {
  return items.filter((item) => {
    // 1. Kiểm tra cấp học và khối lớp
    if (filters.grade && filters.grade !== 'all') {
      if (item.grade !== filters.grade) return false;
    } else if (filters.allowedGrades && filters.allowedGrades.length > 0) {
      if (!filters.allowedGrades.includes(item.grade)) return false;
    } else if (filters.educationLevel) {
      if (!isGradeInEducationLevel(item.grade, filters.educationLevel)) return false;
    }

    // 2. Kiểm tra môn học theo từng cấp học
    if (!filters.isAdmin && (filters.educationLevel === 'lower_secondary' || filters.educationLevel === 'upper_secondary')) {
      const targetSub = filters.teacherSubject?.trim() || (filters.subject !== 'all' ? filters.subject?.trim() : '');
      if (!targetSub || !isMatchingSubject(item.subject, targetSub)) return false;
    } else if (filters.educationLevel === 'primary') {
      // Tiểu học: cho phép xem tất cả môn, nếu người dùng chọn 1 môn cụ thể thì lọc đúng môn đó
      if (filters.subject && filters.subject !== 'all' && !isMatchingSubject(item.subject, filters.subject)) {
        return false;
      }
    } else if (filters.subject && filters.subject !== 'all') {
      if (!isMatchingSubject(item.subject, filters.subject)) return false;
    }
    if (filters.level && filters.level !== 'all' && item.level !== filters.level) return false;
    if (filters.questionType && filters.questionType !== 'all' && item.questionType !== filters.questionType) return false;
    if (filters.status && filters.status !== 'all' && item.status !== filters.status) return false;

    if (filters.topic && item.topic.toLowerCase() !== filters.topic.toLowerCase()) return false;
    if (filters.lesson && !item.lesson.toLowerCase().includes(filters.lesson.toLowerCase())) return false;

    if (filters.searchQuery) {
      const q = filters.searchQuery.toLowerCase().trim();
      const matchText = item.questionText.toLowerCase().includes(q);
      const matchLesson = item.lesson.toLowerCase().includes(q);
      const matchTopic = item.topic.toLowerCase().includes(q);
      if (!matchText && !matchLesson && !matchTopic) return false;
    }

    return true;
  });
}

/**
 * Thêm một câu hỏi mới vào ngân hàng (thủ công)
 */
export async function createQuestionInBank(
  question: Omit<QuestionBankItem, 'id'>,
  user: User | null
): Promise<QuestionBankItem & { success: boolean }> {
  const teacherId = user?.id || 'guest';
  const newId = `qb-${Date.now()}`;
  const newItem: QuestionBankItem = {
    ...question,
    id: newId,
    teacherId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  // 1. Thêm vào Supabase nếu có
  if (isSupabaseConfigured() && supabase && user) {
    try {
      const { data, error } = await supabase.from('question_bank').insert({
        teacher_id: user.id,
        is_shared: question.isShared,
        subject: question.subject,
        grade: question.grade,
        topic: question.topic,
        lesson: question.lesson,
        required_outcome: question.requiredOutcome,
        question_text: question.questionText,
        question_type: question.questionType,
        level: question.level,
        options: question.options,
        correct_answer: question.correctAnswer,
        solution_explanation: question.solutionExplanation,
        points: question.points,
        source: question.source,
        status: question.status,
        is_verified: question.isVerified,
      }).select('id').single();

      if (!error && data) {
        newItem.id = data.id;
      }
    } catch (err: any) {
      console.warn('Lỗi ghi Supabase Question Bank:', err.message);
    }
  }

  // 2. Thêm vào Local Cache
  try {
    const storageKey = `${STORAGE_KEY_PREFIX}${teacherId}`;
    const raw = safeGetStorage(storageKey);
    const list: QuestionBankItem[] = raw ? JSON.parse(raw) : [];
    list.unshift(newItem);
    safeSetStorage(storageKey, JSON.stringify(list));
  } catch (err) {
    console.warn('Lỗi ghi local cache:', err);
  }

  return { ...newItem, success: true };
}

/**
 * Cập nhật thông tin / trạng thái kiểm duyệt của câu hỏi
 */
export async function updateQuestionInBank(
  id: string,
  updates: Partial<QuestionBankItem>,
  user: User | null
): Promise<Partial<QuestionBankItem> & { success: boolean; error?: string }> {
  const teacherId = user?.id || 'guest';

  // 1. Cập nhật Supabase
  if (isSupabaseConfigured() && supabase && user) {
    try {
      await supabase.from('question_bank').update({
        ...updates,
        question_text: updates.questionText,
        question_type: updates.questionType,
        correct_answer: updates.correctAnswer,
        solution_explanation: updates.solutionExplanation,
        is_shared: updates.isShared,
        is_verified: updates.isVerified,
        updated_at: new Date().toISOString()
      }).eq('id', id);
    } catch (err: any) {
      console.warn('Lỗi cập nhật Supabase Question Bank:', err.message);
    }
  }

  // 2. Cập nhật Local Cache
  let targetItem: QuestionBankItem | undefined;
  try {
    const storageKey = `${STORAGE_KEY_PREFIX}${teacherId}`;
    const raw = safeGetStorage(storageKey);
    if (raw) {
      const list: QuestionBankItem[] = JSON.parse(raw);
      const updated = list.map((item) => {
        if (item.id === id) {
          targetItem = { ...item, ...updates, updatedAt: new Date().toISOString() };
          return targetItem;
        }
        return item;
      });
      safeSetStorage(storageKey, JSON.stringify(updated));
    }
  } catch (err) {
    console.warn('Lỗi cập nhật cache:', err);
  }

  return { ...(targetItem || updates), success: true };
}

/**
 * Xóa một câu hỏi khỏi ngân hàng
 */
export async function deleteQuestionFromBank(id: string, user: User | null): Promise<boolean> {
  const teacherId = user?.id || 'guest';

  // Quy tắc RLS: Không cho phép tài khoản thông thường xóa câu hỏi chung hệ thống
  if (id.startsWith('seed-')) {
    throw new Error('Bạn không có quyền xóa câu hỏi dùng chung của hệ thống.');
  }

  if (isSupabaseConfigured() && supabase && user) {
    try {
      await supabase.from('question_bank').delete().eq('id', id);
    } catch (err) {
      console.warn('Lỗi xóa câu hỏi Supabase:', err);
    }
  }

  try {
    const storageKey = `${STORAGE_KEY_PREFIX}${teacherId}`;
    const raw = safeGetStorage(storageKey);
    if (raw) {
      const list: QuestionBankItem[] = JSON.parse(raw);
      const target = list.find((item) => item.id === id);
      if (target && target.isShared && target.teacherId && target.teacherId !== user?.id) {
        throw new Error('Bạn không có quyền xóa câu hỏi dùng chung của hệ thống.');
      }
      const filtered = list.filter((item) => item.id !== id);
      safeSetStorage(storageKey, JSON.stringify(filtered));
    }
  } catch (err: any) {
    if (err.message && err.message.includes('quyền')) throw err;
  }

  return true;
}

/**
 * Nhập hàng loạt câu hỏi từ danh sách xem trước (Preview List) đã duyệt
 */
export async function batchImportQuestionsToBank(
  approvedItems: QuestionImportPreviewItem[],
  user: User | null
): Promise<{ successCount: number; failedCount: number }> {
  let successCount = 0;
  let failedCount = 0;

  for (const item of approvedItems) {
    if (!item.isValid) {
      failedCount++;
      continue;
    }

    try {
      await createQuestionInBank(item, user);
      successCount++;
    } catch {
      failedCount++;
    }
  }

  return { successCount, failedCount };
}

// Re-export shared bank services for A3.2
export * from './sharedQuestionBankService';
