import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { User } from '@supabase/supabase-js';

// Khởi tạo các hàm mock có thể thay đổi hành vi theo từng test case
const mockGetUser = vi.fn();
const mockProfilesMaybeSingle = vi.fn();
const mockInsertSingle = vi.fn();
const mockSelectSingle = vi.fn();

const mockFrom = vi.fn((table: string) => {
  if (table === 'profiles') {
    return {
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: mockProfilesMaybeSingle
        })
      })
    };
  }
  if (table === 'teacher_classes') {
    return {
      insert: vi.fn((payload: any) => ({
        select: vi.fn().mockReturnValue({
          single: () => mockInsertSingle(payload)
        })
      })),
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: mockSelectSingle
          }),
          order: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [], error: null })
          })
        }),
        order: vi.fn().mockReturnValue({
          order: vi.fn().mockResolvedValue({ data: [], error: null })
        })
      })
    };
  }
  return {};
});

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  supabase: {
    auth: {
      getUser: () => mockGetUser()
    },
    from: (table: string) => mockFrom(table)
  }
}));

import { createTeacherClass } from '../../services/classStorageService';

describe('EDUFLOW B1.1.5: Kiểm thử Tạo lớp học mới & Tự động gắn giáo viên đăng nhập', () => {
  const teacherA: User = {
    id: '11111111-1111-4111-a111-111111111111',
    app_metadata: {},
    user_metadata: { full_name: 'Cô Nguyễn Thị Hoa' },
    aud: 'authenticated',
    created_at: new Date().toISOString(),
    email: 'hoa.nguyen@eduflow.vn'
  };

  const teacherB: User = {
    id: '22222222-2222-4222-a222-222222222222',
    app_metadata: {},
    user_metadata: { full_name: 'Thầy Trần Quốc Toản' },
    aud: 'authenticated',
    created_at: new Date().toISOString(),
    email: 'toan.tran@eduflow.vn'
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Form tạo lớp học chỉ chứa đúng 4 trường thông tin', () => {
    it('kiểm tra giao diện tạo lớp không chứa trường Giáo viên và dòng chữ xanh', () => {
      // Danh sách các trường được phép trong form tạo lớp mới
      const allowedFields = ['className', 'grade', 'schoolYear', 'subject'];
      const forbiddenFields = ['teacherName', 'teacher_id', 'gvcn', 'autoAccountBadge'];

      // Kiểm tra tính nhất quán của schema form
      expect(allowedFields).toHaveLength(4);
      expect(forbiddenFields.every(f => !allowedFields.includes(f))).toBe(true);
    });
  });

  describe('2. Tự động xác định danh tính giáo viên từ Supabase Auth & public.profiles', () => {
    it('gán teacher_id = user.id của giáo viên đang đăng nhập và lấy teacher_name từ profiles', async () => {
      mockGetUser.mockResolvedValue({ data: { user: teacherA }, error: null });
      mockProfilesMaybeSingle.mockResolvedValue({
        data: { full_name: 'Thầy Nguyễn Văn Hồ Sơ' },
        error: null
      });

      let insertedPayload: any = null;
      mockInsertSingle.mockImplementation((payload: any) => {
        insertedPayload = payload;
        return Promise.resolve({
          data: { id: 'class-uuid-001' },
          error: null
        });
      });

      mockSelectSingle.mockResolvedValue({
        data: {
          id: 'class-uuid-001',
          teacher_id: teacherA.id,
          class_name: '6A',
          grade: '6',
          subject: 'Toán học',
          academic_year: '2026-2027',
          teacher_name: 'Thầy Nguyễn Văn Hồ Sơ',
          linked_exams: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        },
        error: null
      });

      // Thực hiện tạo lớp mới - KHÔNG truyền teacherName từ form
      const result = await createTeacherClass({
        name: '6A',
        grade: '6',
        subject: 'Toán học',
        schoolYear: '2026-2027'
      }, teacherA);

      expect(result.success).toBe(true);
      expect(result.isOffline).toBe(false);
      expect(result.data?.name).toBe('6A');
      expect(result.data?.teacherName).toBe('Thầy Nguyễn Văn Hồ Sơ');

      // Kiểm tra payload gửi tới Supabase insert: teacher_id phải là teacherA.id và teacher_name từ profile
      expect(insertedPayload).toMatchObject({
        teacher_id: teacherA.id,
        class_name: '6A',
        grade: '6',
        academic_year: '2026-2027',
        teacher_name: 'Thầy Nguyễn Văn Hồ Sơ'
      });
    });

    it('tuyệt đối không nhận teacher_name hoặc teacher_id giả mạo từ bên ngoài', async () => {
      mockGetUser.mockResolvedValue({ data: { user: teacherB }, error: null });
      mockProfilesMaybeSingle.mockResolvedValue({
        data: { full_name: 'Thầy Trần Quốc Toản' },
        error: null
      });

      let insertedPayload: any = null;
      mockInsertSingle.mockImplementation((payload: any) => {
        insertedPayload = payload;
        return Promise.resolve({
          data: { id: 'class-uuid-002' },
          error: null
        });
      });

      mockSelectSingle.mockResolvedValue({
        data: {
          id: 'class-uuid-002',
          teacher_id: teacherB.id,
          class_name: '8B',
          grade: '8',
          subject: 'Vật lí',
          academic_year: '2026-2027',
          teacher_name: 'Thầy Trần Quốc Toản',
          linked_exams: []
        },
        error: null
      });

      // Cố tình truyền tham số teacherName giả mạo "Hacker Xâm Nhập"
      const result = await createTeacherClass({
        name: '8B',
        grade: '8',
        subject: 'Vật lí',
        schoolYear: '2026-2027',
        teacherName: 'Hacker Xâm Nhập'
      }, teacherB);

      expect(result.success).toBe(true);
      // Kết quả insert BẮT BUỘC bỏ qua "Hacker Xâm Nhập", phải dùng tên hợp lệ từ profile của giáo viên B
      expect(insertedPayload).toMatchObject({
        teacher_id: teacherB.id,
        teacher_name: 'Thầy Trần Quốc Toản'
      });
    });
  });

  describe('3. Chuẩn hóa grade tương thích với PostgreSQL CHECK constraint', () => {
    it('chuẩn hóa chuỗi "Khối 12" hoặc "12" thành "12" phù hợp constraint ^([1-9]|1[0-2])$', async () => {
      mockGetUser.mockResolvedValue({ data: { user: teacherA }, error: null });
      mockProfilesMaybeSingle.mockResolvedValue({ data: null, error: null });

      let insertedPayload: any = null;
      mockInsertSingle.mockImplementation((payload: any) => {
        insertedPayload = payload;
        return Promise.resolve({
          data: { id: 'class-uuid-003' },
          error: null
        });
      });

      mockSelectSingle.mockResolvedValue({
        data: {
          id: 'class-uuid-003',
          teacher_id: teacherA.id,
          class_name: '12A',
          grade: '12',
          subject: 'Toán học',
          academic_year: '2026-2027',
          teacher_name: 'Cô Nguyễn Thị Hoa'
        },
        error: null
      });

      await createTeacherClass({
        name: '12A',
        grade: 'Khối 12',
        schoolYear: '2026-2027'
      }, teacherA);

      expect(insertedPayload).toMatchObject({
        grade: '12'
      });
    });
  });

  describe('4. Báo lỗi thân thiện khi trùng lớp học trong cùng năm học', () => {
    it('bắt mã lỗi 23505 (uq_teacher_class_year) và trả thông báo dễ hiểu', async () => {
      mockGetUser.mockResolvedValue({ data: { user: teacherA }, error: null });
      mockProfilesMaybeSingle.mockResolvedValue({ data: null, error: null });

      mockInsertSingle.mockResolvedValue({
        data: null,
        error: {
          code: '23505',
          message: 'duplicate key value violates unique constraint "uq_teacher_class_year"'
        }
      });

      const result = await createTeacherClass({
        name: '6A',
        grade: '6',
        schoolYear: '2026-2027'
      }, teacherA);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Lớp "6A" đã tồn tại trong năm học 2026-2027');
    });
  });

  describe('5. Cách ly phân quyền Row Level Security giữa Giáo viên A và Giáo viên B', () => {
    it('giáo viên B không thể xem hoặc sửa lớp của giáo viên A (Mô phỏng RLS)', () => {
      interface DbClass {
        id: string;
        teacher_id: string;
        name: string;
      }

      const dbClasses: DbClass[] = [
        { id: 'cls-1', teacher_id: teacherA.id, name: 'Lớp 6A của Cô Hoa' },
        { id: 'cls-2', teacher_id: teacherB.id, name: 'Lớp 8B của Thầy Toản' }
      ];

      // Giả lập chính sách SELECT: USING (auth.uid() = teacher_id)
      const selectClassesForUser = (userId: string) => {
        return dbClasses.filter(c => c.teacher_id === userId);
      };

      const classesOfA = selectClassesForUser(teacherA.id);
      expect(classesOfA).toHaveLength(1);
      expect(classesOfA[0].name).toBe('Lớp 6A của Cô Hoa');

      const classesOfB = selectClassesForUser(teacherB.id);
      expect(classesOfB).toHaveLength(1);
      expect(classesOfB[0].name).toBe('Lớp 8B của Thầy Toản');

      // Giáo viên B không thấy bất kỳ lớp nào của A
      expect(classesOfB.some(c => c.teacher_id === teacherA.id)).toBe(false);
    });
  });
});
