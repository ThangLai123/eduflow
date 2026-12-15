import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { ClassItem, StudentRecord, EducationLevel } from '../types';
import type { User } from '@supabase/supabase-js';
import { 
  getGradesForEducationLevel, 
  isGradeInEducationLevel, 
  validateGradeForLevel
} from '../utils/educationLevelHelper';
import { getCurrentSchoolYear } from '../utils/schoolYear';

const CLASSES_STORAGE_KEY = 'eduflow_classes_data';

const inMemoryStore: Record<string, string> = {};

function getStorageItem(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch (_e) {}
  return inMemoryStore[key] || null;
}

function setStorageItem(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
      return;
    }
  } catch (_e) {}
  inMemoryStore[key] = value;
}

/** Lỗi tải danh sách lớp từ Supabase (mất kết nối, lỗi quyền...). Giao diện hiển thị lỗi + Thử lại. */
export class ClassLoadError extends Error {
  constructor(message = 'Không tải được danh sách lớp. Vui lòng thử lại.') {
    super(message);
    this.name = 'ClassLoadError';
  }
}

export function isUuid(str?: string): boolean {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

function generateUuid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (_e) {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// Các bản cũ của EduFlow từng tự ghi 3 lớp demo (6A1/9A/12A1 "(Demo)") vào bộ nhớ trình duyệt.
// Chỉ loại đúng các bản ghi demo đó khi đọc; không đụng lớp do giáo viên tạo.
const LEGACY_DEMO_CLASS_IDS = new Set(['class-6a1', 'class-9a', 'class-12a1']);

export function isLegacyDemoClass(c: Pick<ClassItem, 'id' | 'name'> | null | undefined): boolean {
  return !!c && LEGACY_DEMO_CLASS_IDS.has(c.id) && /\(Demo\)\s*$/.test(c.name || '');
}

// ==============================================================================
// 1. CÁC HÀM XỬ LÝ BẤT ĐỒNG BỘ VỚI SUPABASE DATABASE (CHÍNH THỨC CHO GIÁO VIÊN)
// ==============================================================================

/**
 * Tải danh sách lớp học của giáo viên từ bảng public.teacher_classes trên Supabase.
 * - Nếu giáo viên đã đăng nhập và bảng tồn tại: trả về danh sách lớp và học sinh thật.
 * - Nếu giáo viên chưa có lớp nào: trả về mảng rỗng [] (không hiển thị dữ liệu demo).
 * - Nếu chưa đăng nhập (khách vãng lai / test): trả về dữ liệu bộ nhớ cục bộ.
 */
export async function fetchTeacherClasses(
  user: User | null,
  educationLevel?: EducationLevel | null
): Promise<ClassItem[]> {

  if (user && isSupabaseConfigured() && supabase) {
    try {
      let query = supabase
        .from('teacher_classes')
        .select(`
          id,
          class_name,
          grade,
          subject,
          academic_year,
          teacher_name,
          linked_exams,
          created_at,
          updated_at,
          class_students (
            id,
            stt,
            student_code,
            full_name,
            date_of_birth,
            gender,
            status,
            avg_score,
            scores,
            created_at
          )
        `)
        .order('created_at', { ascending: false });

      // Lọc tự động theo cấp học của giáo viên ngay trong truy vấn Supabase (Section II & III & VI)
      if (educationLevel) {
        const allowedGrades = getGradesForEducationLevel(educationLevel);
        if (allowedGrades.length > 0) {
          query = query.in('grade', allowedGrades);
        }
      }

      const { data, error } = await query;

      if (error) {
        console.warn('[ClassStorageService] Lỗi khi truy vấn teacher_classes trên Supabase:', error.message);
        // Không thay bằng dữ liệu cũ/dữ liệu mẫu: giao diện hiển thị lỗi và cho thử lại.
        throw new ClassLoadError();
      }

      // Ánh xạ bản ghi CSDL Supabase sang cấu trúc ClassItem
      const realClasses: ClassItem[] = (data || []).map((row: any) => {
        const rawStudents = (row.class_students || []) as any[];
        // Sắp xếp học sinh theo số thứ tự (stt) tăng dần
        rawStudents.sort((a, b) => (a.stt || 0) - (b.stt || 0));

        const students: StudentRecord[] = rawStudents.map((st, idx) => {
          const parsedAvg = (typeof st.avg_score === 'number' && !isNaN(st.avg_score))
            ? st.avg_score
            : (st.avg_score !== null && st.avg_score !== undefined && !isNaN(Number(st.avg_score)))
            ? Number(st.avg_score)
            : calculateStudentAverageScore(st.scores || {});

          return {
            id: st.id,
            stt: st.stt || idx + 1,
            studentCode: st.student_code || '',
            name: st.full_name,
            gender: st.gender || 'Nam',
            dob: st.date_of_birth || '',
            status: st.status || 'Đang học',
            avgScore: parsedAvg !== null ? parsedAvg : undefined,
            scores: st.scores || {}
          };
        });

        return {
          id: row.id,
          name: row.class_name,
          grade: row.grade,
          schoolYear: row.academic_year,
          subject: row.subject,
          teacherName: row.teacher_name || user.user_metadata?.full_name || 'Giáo viên',
          studentCount: students.length, // Sĩ số tính trực tiếp từ dữ liệu học sinh thật
          students,
          linkedExams: Array.isArray(row.linked_exams) ? row.linked_exams : [],
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          isOffline: false
        };
      });

      return realClasses;
    } catch (err) {
      if (err instanceof ClassLoadError) throw err;
      console.error('[ClassStorageService] Ngoại lệ khi tải danh sách lớp từ Supabase:', err);
      throw new ClassLoadError();
    }
  }

  // Khách vãng lai / Chế độ offline không đăng nhập
  return getStoredClasses(educationLevel).map(c => ({ ...c, isOffline: true }));
}

/**
 * Lấy thông tin họ tên giáo viên thực tế từ Supabase Auth và bảng public.profiles
 */
export async function getAuthenticatedTeacherName(currentUser?: User | null): Promise<{
  userId: string | null;
  teacherName: string;
  email: string | null;
  isAuthenticated: boolean;
}> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      userId: currentUser?.id || null,
      teacherName: currentUser?.user_metadata?.full_name || 'Giáo viên EduFlow',
      email: currentUser?.email || null,
      isAuthenticated: false
    };
  }

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const activeUser = (!authError && authData?.user) ? authData.user : currentUser;

    if (!activeUser) {
      return {
        userId: null,
        teacherName: 'Giáo viên EduFlow (Chưa đăng nhập)',
        email: null,
        isAuthenticated: false
      };
    }

    // Truy vấn bảng public.profiles theo UUID thật của tài khoản
    const { data: prof } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', activeUser.id)
      .maybeSingle();

    let name = prof?.full_name?.trim();
    if (!name) {
      name = activeUser.user_metadata?.full_name?.trim() || 
             (activeUser.email ? activeUser.email.split('@')[0] : 'Giáo viên EduFlow');
    }

    return {
      userId: activeUser.id,
      teacherName: name,
      email: activeUser.email || null,
      isAuthenticated: true
    };
  } catch (err) {
    console.warn('[ClassStorageService] Không thể lấy thông tin giáo viên từ Supabase:', err);
    return {
      userId: currentUser?.id || null,
      teacherName: currentUser?.user_metadata?.full_name || 'Giáo viên EduFlow',
      email: currentUser?.email || null,
      isAuthenticated: !!currentUser
    };
  }
}

/**
 * Tạo lớp học mới và lưu trữ trên PostgreSQL Supabase
 * - Luôn lấy teacher_id từ UUID thực tế của Supabase Auth (auth.uid())
 * - Tự động tra cứu họ tên giáo viên từ bảng public.profiles
 * - Kiểm tra phản hồi INSERT và SELECT lại bản ghi trước khi báo thành công
 * - Nếu chưa đăng nhập: lưu tạm offline, trả về isOffline: true (không báo lưu Supabase)
 */
export async function createTeacherClass(
  params: {
    name: string;
    grade: string;
    subject?: string;
    schoolYear?: string;
    teacherName?: string;
  },
  user: User | null,
  educationLevel?: EducationLevel | null
): Promise<{ success: boolean; data?: ClassItem; isOffline?: boolean; error?: string }> {
  const className = params.name.trim();
  const rawGrade = params.grade.trim();
  // Chuẩn hóa grade để phù hợp với ràng buộc CHECK (grade ~ '^([1-9]|1[0-2])$')
  const gradeMatch = rawGrade.match(/\b([1-9]|1[0-2])\b/);
  const grade = gradeMatch ? gradeMatch[1] : rawGrade;
  const subject = params.subject?.trim() || 'Toán học';
  const schoolYear = params.schoolYear?.trim() || '2026-2027';

  if (!className) {
    return { success: false, error: 'Vui lòng nhập tên lớp học.' };
  }

  // Ràng buộc nghiệp vụ Section III: Xác thực khối lớp phù hợp với cấp học của giáo viên
  if (educationLevel) {
    const validation = validateGradeForLevel(grade, educationLevel);
    if (!validation.valid) {
      return { success: false, error: validation.message || 'Khối lớp không phù hợp với cấp học của Thầy/Cô.' };
    }
  }

  // 1. Xác minh tài khoản đăng nhập thực tế bằng Supabase Auth
  let verifiedUser: User | null = user;
  if (isSupabaseConfigured() && supabase) {
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (!authError && authData?.user) {
        verifiedUser = authData.user;
      }
    } catch (e) {
      console.warn('[ClassStorageService] Lỗi khi gọi supabase.auth.getUser():', e);
    }
  }

  // 2. Nếu đã đăng nhập thành công và có Supabase Cloud:
  if (verifiedUser && isSupabaseConfigured() && supabase) {
    try {
      // BẮT BUỘC: Gán teacher_id từ UUID phiên đăng nhập thực tế của tài khoản (verifiedUser.id)
      const teacherId = verifiedUser.id;

      // BẮT BUỘC: Lấy họ tên giáo viên tự động từ public.profiles theo UUID tài khoản đăng nhập thật.
      // Tuyệt đối KHÔNG lấy từ form người dùng nhập hay cho phép giả mạo.
      let verifiedTeacherName = 'Giáo viên';
      try {
        const { data: profileRecord, error: profErr } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', teacherId)
          .maybeSingle();

        if (!profErr && profileRecord?.full_name?.trim()) {
          verifiedTeacherName = profileRecord.full_name.trim();
        } else {
          verifiedTeacherName = verifiedUser.user_metadata?.full_name?.trim() || 
                                (verifiedUser.email ? verifiedUser.email.split('@')[0] : 'Giáo viên');
        }
      } catch (_e) {
        verifiedTeacherName = verifiedUser.user_metadata?.full_name?.trim() || 
                              (verifiedUser.email ? verifiedUser.email.split('@')[0] : 'Giáo viên');
      }

      // INSERT vào public.teacher_classes với teacher_id là auth.uid() thật
      const { data, error } = await supabase
        .from('teacher_classes')
        .insert({
          teacher_id: teacherId,
          class_name: className,
          grade,
          subject,
          academic_year: schoolYear,
          teacher_name: verifiedTeacherName,
          linked_exams: []
        })
        .select()
        .single();

      if (error) {
        if (error.code === '23505' || error.message?.includes('uq_teacher_class_year')) {
          return { success: false, error: `Lớp "${className}" đã tồn tại trong năm học ${schoolYear}. Thầy/Cô vui lòng chọn tên khác.` };
        }
        return { success: false, error: error.message };
      }

      if (!data?.id) {
        return { success: false, error: 'Không nhận được dữ liệu lớp học sau khi lưu.' };
      }

      // SELECT lại bản ghi để xác thực chắc chắn trước khi báo thành công
      const { data: verifiedRecord, error: verifyErr } = await supabase
        .from('teacher_classes')
        .select('*')
        .eq('id', data.id)
        .eq('teacher_id', teacherId)
        .single();

      if (verifyErr || !verifiedRecord) {
        return { success: false, error: 'Không thể xác thực bản ghi lớp học trên Supabase sau khi tạo.' };
      }

      const createdItem: ClassItem = {
        id: verifiedRecord.id,
        name: verifiedRecord.class_name,
        grade: verifiedRecord.grade,
        schoolYear: verifiedRecord.academic_year,
        subject: verifiedRecord.subject,
        teacherName: verifiedRecord.teacher_name,
        studentCount: 0,
        students: [],
        linkedExams: [],
        createdAt: verifiedRecord.created_at,
        updatedAt: verifiedRecord.updated_at,
        isOffline: false
      };

      return { success: true, data: createdItem, isOffline: false };
    } catch (err: any) {
      return { success: false, error: err.message || 'Không thể kết nối cơ sở dữ liệu.' };
    }
  }

  // 3. Fallback ngoại tuyến / LocalStorage khi chưa đăng nhập (Ghi rõ isOffline, KHÔNG báo lưu Supabase)
  const offlineTeacherName = 'Giáo viên (Bản nháp thiết bị)';
  const localCreated = saveClass({
    name: className,
    grade,
    subject,
    schoolYear,
    teacherName: offlineTeacherName
  });
  return { success: true, data: { ...localCreated, isOffline: true }, isOffline: true };
}

/**
 * Xóa một lớp học khỏi Supabase
 */
export async function deleteTeacherClass(
  classId: string,
  user: User | null
): Promise<{ success: boolean; error?: string }> {
  if (user && isSupabaseConfigured() && supabase) {
    try {
      const { error } = await supabase
        .from('teacher_classes')
        .delete()
        .eq('id', classId);

      if (error) {
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  deleteClass(classId);
  return { success: true };
}

/**
 * Thêm một học sinh vào lớp trên Supabase (chống trùng mã học sinh)
 */
export async function addStudentToTeacherClass(
  classId: string,
  student: {
    name: string;
    studentCode?: string;
    gender?: 'Nam' | 'Nữ';
    dob?: string;
    status?: 'Đang học' | 'Nghỉ học' | 'Chuyển trường';
  },
  user: User | null
): Promise<{ success: boolean; data?: StudentRecord; isOffline?: boolean; error?: string }> {
  const name = student.name.trim();
  const code = student.studentCode?.trim();

  if (!name) {
    return { success: false, error: 'Vui lòng nhập họ và tên học sinh.' };
  }

  let verifiedUser: User | null = user;
  if (isSupabaseConfigured() && supabase) {
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (!authError && authData?.user) {
        verifiedUser = authData.user;
      }
    } catch (_e) {}
  }

  if (verifiedUser && isSupabaseConfigured() && supabase) {
    try {
      // 1. Kiểm tra chống trùng mã học sinh trong cùng lớp
      if (code) {
        const { data: existingCode } = await supabase
          .from('class_students')
          .select('id, full_name')
          .eq('class_id', classId)
          .eq('student_code', code)
          .maybeSingle();

        if (existingCode) {
          return {
            success: false,
            error: `Mã học sinh "${code}" đã tồn tại trong lớp này (học sinh: ${existingCode.full_name}).`
          };
        }
      }

      // 2. Tìm STT kế tiếp
      const { data: maxSttRow } = await supabase
        .from('class_students')
        .select('stt')
        .eq('class_id', classId)
        .order('stt', { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextStt = (maxSttRow?.stt || 0) + 1;
      const finalCode = code || null;

      // 3. Lưu vào CSDL
      const { data, error } = await supabase
        .from('class_students')
        .insert({
          class_id: classId,
          stt: nextStt,
          student_code: finalCode,
          full_name: name,
          gender: student.gender || 'Nam',
          date_of_birth: student.dob || '',
          status: student.status || 'Đang học',
          avg_score: null,
          scores: {}
        })
        .select()
        .single();

      if (error) {
        if (error.code === '23505') {
          return { success: false, error: `Mã học sinh "${finalCode}" đã tồn tại trong lớp này.` };
        }
        return { success: false, error: error.message };
      }

      const newStudent: StudentRecord = {
        id: data.id,
        stt: data.stt,
        studentCode: data.student_code || undefined,
        name: data.full_name,
        gender: data.gender,
        dob: data.date_of_birth || '',
        status: data.status,
        scores: {}
      };

      return { success: true, data: newStudent, isOffline: false };
    } catch (err: any) {
      return { success: false, error: err.message || 'Lỗi khi thêm học sinh vào CSDL.' };
    }
  }

  // Fallback Local (ghi rõ trạng thái chưa đồng bộ)
  const localStudent = addStudentToClass(classId, {
    id: generateUuid(),
    studentCode: student.studentCode?.trim() || undefined,
    name,
    gender: student.gender || 'Nam',
    dob: student.dob || '',
    status: student.status || 'Đang học',
    scores: {}
  });
  return { success: true, data: localStudent, isOffline: true };
}

/**
 * Cập nhật thông tin học sinh trong lớp trên Supabase (hoặc LocalStorage nếu offline)
 */
export async function updateStudentInTeacherClass(
  classId: string,
  studentId: string,
  updates: {
    name?: string;
    studentCode?: string;
    gender?: 'Nam' | 'Nữ';
    dob?: string;
    status?: 'Đang học' | 'Nghỉ học' | 'Chuyển trường';
  },
  user: User | null
): Promise<{ success: boolean; data?: StudentRecord; isOffline?: boolean; error?: string }> {
  const name = updates.name?.trim();
  const code = updates.studentCode?.trim();

  if (name !== undefined && !name) {
    return { success: false, error: 'Họ và tên học sinh không được để trống.' };
  }

  if (user && isSupabaseConfigured() && supabase) {
    try {
      // 1. Nếu cập nhật mã định danh, kiểm tra xem có bị trùng với học sinh khác trong lớp không
      if (code) {
        const { data: existingCode } = await supabase
          .from('class_students')
          .select('id, full_name')
          .eq('class_id', classId)
          .eq('student_code', code)
          .neq('id', studentId)
          .maybeSingle();

        if (existingCode) {
          return {
            success: false,
            error: `Mã học sinh "${code}" đã thuộc về học sinh khác (${existingCode.full_name}) trong lớp.`
          };
        }
      }

      const payload: any = {};
      if (name !== undefined) payload.full_name = name;
      if (code !== undefined) payload.student_code = code ? code : null;
      if (updates.gender !== undefined) payload.gender = updates.gender;
      if (updates.dob !== undefined) payload.date_of_birth = updates.dob;
      if (updates.status !== undefined) payload.status = updates.status;

      const { data, error } = await supabase
        .from('class_students')
        .update(payload)
        .eq('id', studentId)
        .eq('class_id', classId)
        .select()
        .single();

      if (error) {
        return { success: false, error: error.message };
      }

      const updatedRecord: StudentRecord = {
        id: data.id,
        stt: data.stt,
        studentCode: data.student_code,
        name: data.full_name,
        gender: data.gender,
        dob: data.date_of_birth || '',
        status: data.status,
        avgScore: typeof data.avg_score === 'number' ? data.avg_score : undefined,
        scores: data.scores || {}
      };

      return { success: true, data: updatedRecord, isOffline: false };
    } catch (err: any) {
      return { success: false, error: err.message || 'Lỗi khi cập nhật học sinh trên CSDL.' };
    }
  }

  // Fallback Local (ghi rõ trạng thái chưa đồng bộ)
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (cls) {
    const idx = cls.students.findIndex(s => s.id === studentId);
    if (idx >= 0) {
      const existing = cls.students[idx];
      const updated: StudentRecord = {
        ...existing,
        name: name !== undefined ? name : existing.name,
        studentCode: code !== undefined ? code : existing.studentCode,
        gender: updates.gender || existing.gender,
        dob: updates.dob !== undefined ? updates.dob : existing.dob,
        status: updates.status || existing.status
      };
      cls.students[idx] = updated;
      cls.updatedAt = new Date().toISOString();
      setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
      return { success: true, data: updated, isOffline: true };
    }
  }
  return { success: false, error: 'Không tìm thấy học sinh để cập nhật.' };
}

/**
 * Xóa một học sinh khỏi lớp trên Supabase
 */
export async function deleteStudentFromTeacherClass(
  classId: string,
  studentId: string,
  user: User | null
): Promise<{ success: boolean; isOffline?: boolean; error?: string }> {
  if (user && isSupabaseConfigured() && supabase) {
    try {
      const { error } = await supabase
        .from('class_students')
        .delete()
        .eq('id', studentId)
        .eq('class_id', classId);

      if (error) {
        return { success: false, error: error.message };
      }
      return { success: true, isOffline: false };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  deleteStudent(classId, studentId);
  return { success: true, isOffline: true };
}

/**
 * Import danh sách học sinh vào lớp (từ Excel / CSV) lên Supabase
 */
export async function importStudentsToTeacherClass(
  classId: string,
  importedList: Array<{ name: string; studentCode?: string; gender?: 'Nam' | 'Nữ'; dob?: string }>,
  user: User | null
): Promise<{ success: boolean; count?: number; isOffline?: boolean; error?: string }> {
  if (!importedList || importedList.length === 0) {
    return { success: false, error: 'Danh sách học sinh import trống.' };
  }

  if (user && isSupabaseConfigured() && supabase) {
    try {
      // 1. Lấy danh sách mã học sinh hiện có trong lớp để đối soát trùng
      const { data: existingStudents } = await supabase
        .from('class_students')
        .select('student_code, stt')
        .eq('class_id', classId);

      const existingCodes = new Set((existingStudents || []).map(s => s.student_code).filter(Boolean));
      let currentMaxStt = (existingStudents || []).reduce((max, s) => Math.max(max, s.stt || 0), 0);

      const payloads: any[] = [];
      const seenBatchCodes = new Set<string>();

      for (const item of importedList) {
        currentMaxStt++;
        let code = item.studentCode?.trim();
        if (code) {
          if (existingCodes.has(code) || seenBatchCodes.has(code)) {
            // Nếu trùng mã, tạo mã phụ tự động
            code = `${code}_${currentMaxStt}`;
          }
          seenBatchCodes.add(code);
        } else {
          code = `HS${String(currentMaxStt).padStart(2, '0')}`;
        }

        payloads.push({
          class_id: classId,
          stt: currentMaxStt,
          student_code: code,
          full_name: item.name.trim(),
          gender: item.gender || 'Nam',
          date_of_birth: item.dob || '',
          status: 'Đang học',
          avg_score: null,
          scores: {}
        });
      }

      const { error: insertErr } = await supabase
        .from('class_students')
        .insert(payloads);

      if (insertErr) {
        return { success: false, error: insertErr.message };
      }

      return { success: true, count: payloads.length, isOffline: false };
    } catch (err: any) {
      return { success: false, error: err.message || 'Lỗi khi import học sinh vào Supabase.' };
    }
  }

  // Fallback Local (ghi rõ trạng thái chưa đồng bộ)
  importStudentsToClass(classId, importedList);
  return { success: true, count: importedList.length, isOffline: true };
}

/**
 * Tính điểm trung bình của một học sinh từ đối tượng scores JSONB
 * Hỗ trợ các định dạng: số đơn lẻ (ví dụ: 8.5), mảng số (ví dụ: [8, 9]), hoặc chuỗi số
 */
export function calculateStudentAverageScore(scoresObj: Record<string, any>): number | null {
  if (!scoresObj || typeof scoresObj !== 'object') return null;
  const numbers: number[] = [];

  for (const [, val] of Object.entries(scoresObj)) {
    if (typeof val === 'number' && !isNaN(val)) {
      numbers.push(val);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'number' && !isNaN(item)) {
          numbers.push(item);
        }
      }
    } else if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val.replace(',', '.'));
      if (!isNaN(parsed)) {
        numbers.push(parsed);
      }
    }
  }

  if (numbers.length === 0) return null;
  const sum = numbers.reduce((acc, curr) => acc + curr, 0);
  return Number((sum / numbers.length).toFixed(1));
}

/**
 * Ghi kết quả điểm số vào sổ điểm lớp học (hỗ trợ Supabase Cloud & Offline cache)
 * Bảo đảm:
 * - Kiểm tra phiên đăng nhập Supabase thật
 * - Kiểm tra lớp thuộc quyền sở hữu của giáo viên đang đăng nhập (RLS Protection)
 * - Khớp chính xác học sinh bằng UUID (class_students.id)
 * - Giữ nguyên các đầu điểm khác trong scores JSONB
 * - Không xóa điểm cũ khi chỉ cập nhật một đầu điểm
 * - Báo cáo lỗi chi tiết nếu lưu thất bại một phần
 */
export async function saveScoresForTeacherClass(
  classId: string,
  examId: string,
  scores: Array<{ studentName?: string; studentId?: string; score: number }>,
  examMeta: { title: string; subject: string; date?: string; totalQuestions?: number; examType?: string },
  user: User | null
): Promise<{
  success: boolean;
  updatedCount: number;
  averageScore: number;
  isOffline?: boolean;
  error?: string;
  failedStudents?: Array<{ id: string; name: string; error: string }>;
}> {
  if (user && isSupabaseConfigured() && supabase) {
    try {
      // 1. Kiểm tra phiên đăng nhập Supabase thật
      let verifiedUser: User | null = user;
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (!authError && authData?.user) {
          verifiedUser = authData.user;
        }
      } catch (_e) {}

      if (!verifiedUser) {
        return {
          success: false,
          updatedCount: 0,
          averageScore: 0,
          error: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại để lưu điểm.'
        };
      }

      // 2. Kiểm tra lớp thuộc quyền sở hữu của giáo viên đang đăng nhập (RLS Protection - Section VII & IX)
      const { data: classRow, error: classErr } = await supabase
        .from('teacher_classes')
        .select('id, teacher_id, class_name, subject, linked_exams')
        .eq('id', classId)
        .single();

      if (classErr || !classRow) {
        return {
          success: false,
          updatedCount: 0,
          averageScore: 0,
          error: 'Không tìm thấy lớp học trên CSDL hoặc Thầy/Cô không có quyền truy cập.'
        };
      }

      if (classRow.teacher_id !== verifiedUser.id) {
        return {
          success: false,
          updatedCount: 0,
          averageScore: 0,
          error: 'Bảo mật RLS: Thầy/Cô không thể ghi điểm vào lớp học thuộc tài khoản giáo viên khác!'
        };
      }

      // 3. Lấy danh sách học sinh hiện có của lớp từ Supabase
      const { data: studentsData, error: stErr } = await supabase
        .from('class_students')
        .select('id, student_code, full_name, scores, avg_score')
        .eq('class_id', classId);

      if (stErr || !studentsData || studentsData.length === 0) {
        return {
          success: false,
          updatedCount: 0,
          averageScore: 0,
          error: stErr?.message || 'Không tìm thấy học sinh nào trong lớp để lưu điểm.'
        };
      }

      let updatedCount = 0;
      let totalScoreSum = 0;
      let scoreCount = 0;
      const failedStudents: Array<{ id: string; name: string; error: string }> = [];

      // 4. Cập nhật điểm cho từng học sinh dựa vào UUID (class_students.id)
      for (const st of studentsData) {
        // Ưu tiên khớp chính xác bằng UUID studentId
        // Nếu không có studentId, chỉ khớp theo tên khi không có học sinh khác trùng tên trong lớp
        const exactNameMatches = studentsData.filter(
          s => s.full_name && s.full_name.trim().toLowerCase() === st.full_name?.trim().toLowerCase()
        );
        const matched = scores.find(s =>
          (s.studentId && s.studentId === st.id) ||
          (!s.studentId && exactNameMatches.length === 1 && s.studentName && s.studentName.trim().toLowerCase() === st.full_name?.trim().toLowerCase())
        );

        if (matched && matched.score !== null && matched.score !== undefined) {
          // Kiểm tra điểm số hợp lệ 0 - 10
          if (typeof matched.score !== 'number' || isNaN(matched.score) || matched.score < 0 || matched.score > 10) {
            failedStudents.push({
              id: st.id,
              name: st.full_name,
              error: `Điểm ${matched.score} không nằm trong thang điểm 0–10 hợp lệ.`
            });
            continue;
          }

          // Bảo toàn các đầu điểm khác trong scores JSONB
          const studentScores = { ...(st.scores || {}) } as Record<string, any>;
          studentScores[examId] = matched.score;

          // Tính lại ĐTB học sinh
          const studentAvg = calculateStudentAverageScore(studentScores);
          if (studentAvg !== null) {
            totalScoreSum += studentAvg;
            scoreCount++;
          }

          // Ghi lên Supabase
          const { error: updErr } = await supabase
            .from('class_students')
            .update({
              scores: studentScores,
              avg_score: studentAvg
            })
            .eq('id', st.id)
            .eq('class_id', classId);

          if (updErr) {
            failedStudents.push({ id: st.id, name: st.full_name, error: updErr.message });
          } else {
            updatedCount++;
          }
        }
      }

      if (updatedCount === 0 && failedStudents.length > 0) {
        return {
          success: false,
          updatedCount: 0,
          averageScore: 0,
          isOffline: false,
          error: `Ghi dữ liệu Supabase thất bại: ${failedStudents.map(f => `${f.name} (${f.error})`).join('; ')}`
        };
      }

      const classAvg = scoreCount > 0 ? Number((totalScoreSum / scoreCount).toFixed(1)) : 0;

      // 5. Cập nhật linked_exams trên bảng teacher_classes mà không tạo bản ghi trùng
      const existingExams = (classRow.linked_exams || []) as any[];
      const foundExamIdx = existingExams.findIndex(e => e.examId === examId);
      const examRecord = {
        examId,
        title: examMeta.title,
        subject: examMeta.subject,
        date: examMeta.date || new Date().toISOString().split('T')[0],
        totalQuestions: examMeta.totalQuestions || 10,
        status: 'graded' as const,
        averageScore: classAvg,
        examType: examMeta.examType || 'regular'
      };

      if (foundExamIdx >= 0) {
        existingExams[foundExamIdx] = examRecord;
      } else {
        existingExams.unshift(examRecord);
      }

      const { error: linkErr } = await supabase
        .from('teacher_classes')
        .update({ linked_exams: existingExams })
        .eq('id', classId);

      if (linkErr) {
        console.warn('[ClassStorageService] Lỗi cập nhật linked_exams:', linkErr.message);
      }

      // 6. Cập nhật bộ nhớ đệm cục bộ của giáo viên để giao diện hiển thị tức thì
      try {
        const cached = getStoredClasses();
        const foundLocal = cached.find(c => c.id === classId);
        if (foundLocal) {
          const localExamIdx = foundLocal.linkedExams.findIndex(e => e.examId === examId);
          if (localExamIdx >= 0) {
            foundLocal.linkedExams[localExamIdx] = examRecord;
          } else {
            foundLocal.linkedExams.unshift(examRecord);
          }
          foundLocal.students.forEach(s => {
            const m = scores.find(sc => (sc.studentId && sc.studentId === s.id) || (sc.studentName && sc.studentName.trim().toLowerCase() === s.name.trim().toLowerCase()));
            if (m && m.score !== null && m.score !== undefined) {
              if (!s.scores) s.scores = {};
              s.scores[examId] = m.score;
              s.avgScore = calculateStudentAverageScore(s.scores) ?? undefined;
            }
          });
          setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(cached));
        }
      } catch (_e) {}

      if (failedStudents.length > 0) {
        return {
          success: true,
          updatedCount,
          averageScore: classAvg,
          isOffline: false,
          error: `Đã lưu thành công ${updatedCount} học sinh, nhưng có ${failedStudents.length} học sinh gặp lỗi: ${failedStudents.map(f => `${f.name} (${f.error})`).join('; ')}`,
          failedStudents
        };
      }

      return {
        success: true,
        updatedCount,
        averageScore: classAvg,
        isOffline: false
      };
    } catch (err: any) {
      return {
        success: false,
        updatedCount: 0,
        averageScore: 0,
        error: err.message || 'Lỗi ngoại lệ khi lưu điểm vào Supabase.'
      };
    }
  }

  // Fallback Local (ghi rõ trạng thái chưa đồng bộ)
  linkExamToClass(classId, {
    id: examId,
    title: examMeta.title,
    subject: examMeta.subject,
    date: examMeta.date,
    totalQuestions: examMeta.totalQuestions
  });
  const localRes = saveScoresForClass(classId, examId, scores);
  return { success: true, updatedCount: localRes.updatedCount, averageScore: localRes.averageScore, isOffline: true };
}

// ==============================================================================
// 2. CÁC HÀM XỬ LÝ ĐỒNG BỘ CỤC BỘ (GIỮ NGUYÊN TƯƠNG THÍCH CHO UNIT TESTS & TEST CŨ)
// ==============================================================================

/**
 * Lấy toàn bộ danh sách lớp học từ bộ nhớ cục bộ
 */
export function getStoredClasses(educationLevel?: EducationLevel | null): ClassItem[] {
  let list: ClassItem[] = [];
  try {
    const raw = getStorageItem(CLASSES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      list = parsed.filter((c: ClassItem) => !isLegacyDemoClass(c));
      if (list.length !== parsed.length) {
        setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(list));
      }
    }
  } catch (_err) {
    list = [];
  }
  if (educationLevel) {
    return list.filter(c => isGradeInEducationLevel(c.grade, educationLevel));
  }
  return list;
}

/**
 * Lưu hoặc cập nhật một lớp học trong bộ nhớ cục bộ
 */
export function saveClass(classData: Partial<ClassItem> & { name: string; grade: string }): ClassItem {
  const currentList = getStoredClasses();
  const now = new Date().toISOString();

  let targetClass: ClassItem;
  if (classData.id) {
    const existingIndex = currentList.findIndex(c => c.id === classData.id);
    if (existingIndex >= 0) {
      targetClass = {
        ...currentList[existingIndex],
        ...classData,
        updatedAt: now
      };
      currentList[existingIndex] = targetClass;
    } else {
      targetClass = {
        id: classData.id,
        name: classData.name,
        grade: classData.grade,
        schoolYear: classData.schoolYear || getCurrentSchoolYear(),
        subject: classData.subject || 'Toán học',
        teacherName: classData.teacherName || 'Giáo viên bộ môn',
        studentCount: classData.students?.length || 0,
        students: classData.students || [],
        linkedExams: classData.linkedExams || [],
        createdAt: now,
        updatedAt: now
      };
      currentList.push(targetClass);
    }
  } else {
    const newId = `class-${Date.now()}`;
    targetClass = {
      id: newId,
      name: classData.name,
      grade: classData.grade,
      schoolYear: classData.schoolYear || getCurrentSchoolYear(),
      subject: classData.subject || 'Toán học',
      teacherName: classData.teacherName || 'Giáo viên bộ môn',
      studentCount: classData.students?.length || 0,
      students: classData.students || [],
      linkedExams: [],
      createdAt: now,
      updatedAt: now
    };
    currentList.push(targetClass);
  }

  setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
  return targetClass;
}

/**
 * Xóa một lớp học trong bộ nhớ cục bộ
 */
export function deleteClass(classId: string): void {
  const currentList = getStoredClasses();
  const filtered = currentList.filter(c => c.id !== classId);
  setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(filtered));
}

/**
 * Thêm một học sinh vào lớp trong bộ nhớ cục bộ
 */
export function addStudentToClass(classId: string, student: Omit<StudentRecord, 'stt'>): StudentRecord {
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (!cls) throw new Error('Không tìm thấy lớp học.');

  const nextStt = cls.students.length + 1;
  const newStudent: StudentRecord = {
    ...student,
    stt: nextStt
  };

  cls.students.push(newStudent);
  cls.studentCount = cls.students.length;
  cls.updatedAt = new Date().toISOString();

  setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
  return newStudent;
}

/**
 * Cập nhật thông tin học sinh trong lớp
 */
export function updateStudent(classId: string, student: StudentRecord): void {
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (!cls) return;

  const idx = cls.students.findIndex(s => s.id === student.id);
  if (idx >= 0) {
    cls.students[idx] = student;
    cls.updatedAt = new Date().toISOString();
    setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
  }
}

/**
 * Cập nhật thông tin học sinh theo studentId trong bộ nhớ cục bộ
 */
export function updateStudentInClass(
  classId: string,
  studentId: string,
  updates: Partial<StudentRecord>
): StudentRecord | null {
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (!cls) return null;

  const idx = cls.students.findIndex(s => s.id === studentId || s.studentCode === studentId);
  if (idx >= 0) {
    cls.students[idx] = { ...cls.students[idx], ...updates };
    cls.updatedAt = new Date().toISOString();
    setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
    return cls.students[idx];
  }
  return null;
}

/**
 * Xóa học sinh khỏi lớp và sắp xếp lại STT
 */
export function deleteStudent(classId: string, studentId: string): void {
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (!cls) return;

  cls.students = cls.students
    .filter(s => s.id !== studentId)
    .map((s, idx) => ({ ...s, stt: idx + 1 }));
  cls.studentCount = cls.students.length;
  cls.updatedAt = new Date().toISOString();

  setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
}

/**
 * Import danh sách học sinh vào lớp trong bộ nhớ cục bộ
 */
export function importStudentsToClass(
  classId: string,
  importedList: Array<{ name: string; studentCode?: string; id?: string; gender?: 'Nam' | 'Nữ'; dob?: string }>
): void {
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (!cls) throw new Error('Không tìm thấy lớp học.');

  const startStt = cls.students.length;
  const newStudents: StudentRecord[] = importedList.map((item, idx) => ({
    stt: startStt + idx + 1,
    id: item.id || `HS${cls.grade}${String(startStt + idx + 1).padStart(2, '0')}`,
    studentCode: item.studentCode || item.id || `HS${cls.grade}${String(startStt + idx + 1).padStart(2, '0')}`,
    name: item.name.trim(),
    gender: item.gender || 'Nam',
    dob: item.dob || '',
    status: 'Đang học',
    scores: {}
  }));

  cls.students = [...cls.students, ...newStudents];
  cls.studentCount = cls.students.length;
  cls.updatedAt = new Date().toISOString();

  setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
}

/**
 * Liên kết một bộ đề thi với lớp học
 */
export function linkExamToClass(
  classId: string,
  exam: { id: string; title: string; subject: string; date?: string; totalQuestions?: number }
): void {
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (!cls) return;

  const existing = cls.linkedExams.find(e => e.examId === exam.id);
  if (!existing) {
    cls.linkedExams.unshift({
      examId: exam.id,
      title: exam.title,
      subject: exam.subject,
      date: exam.date || new Date().toISOString().split('T')[0],
      totalQuestions: exam.totalQuestions || 10,
      status: 'pending'
    });
    cls.updatedAt = new Date().toISOString();
    setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));
  }
}

/**
 * Ghi kết quả điểm số vào sổ điểm của lớp (Liên kết Chấm bài & Nhập điểm)
 */
export function saveScoresForClass(
  classId: string,
  examId: string,
  scores: Array<{ studentName?: string; studentId?: string; score: number }>
): { updatedCount: number; averageScore: number } {
  const currentList = getStoredClasses();
  const cls = currentList.find(c => c.id === classId);
  if (!cls) throw new Error('Không tìm thấy lớp học.');

  let updatedCount = 0;
  let totalScoreSum = 0;
  let scoreCount = 0;

  cls.students.forEach(student => {
    const matched = scores.find(s => 
      (s.studentId && (s.studentId === student.id || s.studentId === student.studentCode)) ||
      (s.studentName && s.studentName.trim().toLowerCase() === student.name.trim().toLowerCase())
    );

    if (matched && matched.score !== null && matched.score !== undefined) {
      if (!student.scores) student.scores = {};
      student.scores[examId] = matched.score;
      updatedCount++;
    }

    if (student.scores) {
      const values = Object.values(student.scores).filter((v): v is number => typeof v === 'number');
      if (values.length > 0) {
        student.avgScore = Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1));
        totalScoreSum += student.avgScore;
        scoreCount++;
      }
    }
  });

  const examInfo = cls.linkedExams.find(e => e.examId === examId);
  const classAvg = scoreCount > 0 ? Number((totalScoreSum / scoreCount).toFixed(1)) : 0;
  if (examInfo) {
    examInfo.status = 'graded';
    examInfo.averageScore = classAvg;
  }

  cls.updatedAt = new Date().toISOString();
  setStorageItem(CLASSES_STORAGE_KEY, JSON.stringify(currentList));

  return { updatedCount, averageScore: classAvg };
}
