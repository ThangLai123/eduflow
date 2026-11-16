import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { User } from '@supabase/supabase-js';

const storageMap = new Map<string, string>();
if (typeof global.localStorage === 'undefined') {
  // @ts-expect-error polyfill
  global.localStorage = {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, val: string) => { storageMap.set(key, val); },
    removeItem: (key: string) => { storageMap.delete(key); },
    clear: () => { storageMap.clear(); }
  };
}

const mockGetUser = vi.fn();
const mockFrom = vi.fn();

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: () => true,
  supabase: {
    auth: {
      getUser: () => mockGetUser()
    },
    from: (table: string) => mockFrom(table)
  }
}));

import {
  addStudentToTeacherClass,
  fetchTeacherClasses
} from '../../services/classStorageService';

describe('B1.1.6 - EduFlowModal and Add Student Service', () => {
  beforeEach(() => {
    storageMap.clear();
    vi.clearAllMocks();
  });

  it('addStudentToTeacherClass should successfully insert student into class_students when authenticated', async () => {
    const mockUser: User = {
      id: 'teacher-uuid-123',
      email: 'giaovien@eduflow.vn',
      user_metadata: { full_name: 'Cô Nguyễn Thị Hoa' },
      app_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString()
    };

    mockGetUser.mockResolvedValue({
      data: { user: mockUser },
      error: null
    });

    const mockClassId = 'class-uuid-6a';

    mockFrom.mockImplementation((tableName: string) => {
      if (tableName === 'class_students') {
        return {
          select: vi.fn((fields: string) => {
            if (fields === 'id, full_name') {
              return {
                eq: vi.fn().mockReturnThis(),
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
              };
            }
            if (fields === 'stt') {
              return {
                eq: vi.fn().mockReturnThis(),
                order: vi.fn().mockReturnThis(),
                limit: vi.fn().mockReturnThis(),
                maybeSingle: vi.fn().mockResolvedValue({ data: { stt: 2 }, error: null })
              };
            }
            return {
              eq: vi.fn().mockReturnThis(),
              order: vi.fn().mockReturnThis()
            };
          }),
          insert: vi.fn((payload: any) => ({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: {
                  id: 'student-uuid-999',
                  class_id: mockClassId,
                  stt: 3,
                  student_code: payload.student_code,
                  full_name: payload.full_name,
                  gender: payload.gender,
                  date_of_birth: payload.date_of_birth,
                  status: payload.status,
                  avg_score: null,
                  scores: {}
                },
                error: null
              })
            })
          }))
        };
      }
      return {};
    });

    const result = await addStudentToTeacherClass(mockClassId, {
      name: 'Nguyễn Văn Minh',
      studentCode: 'HS0603',
      gender: 'Nam',
      dob: '15/08/2014',
      status: 'Đang học'
    }, mockUser);

    expect(result.success).toBe(true);
    expect(result.isOffline).toBe(false);
    expect(result.data?.name).toBe('Nguyễn Văn Minh');
    expect(result.data?.studentCode).toBe('HS0603');
    expect(result.data?.stt).toBe(3);
  });

  it('addStudentToTeacherClass should reject duplicate student_code within same class', async () => {
    const mockUser: User = {
      id: 'teacher-uuid-123',
      email: 'giaovien@eduflow.vn',
      user_metadata: { full_name: 'Cô Nguyễn Thị Hoa' },
      app_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString()
    };

    mockGetUser.mockResolvedValue({
      data: { user: mockUser },
      error: null
    });

    const mockClassId = 'class-uuid-6a';

    mockFrom.mockImplementation((tableName: string) => {
      if (tableName === 'class_students') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: 'existing-id', full_name: 'Trần Văn An' },
              error: null
            })
          }))
        };
      }
      return {};
    });

    const result = await addStudentToTeacherClass(mockClassId, {
      name: 'Nguyễn Văn Minh',
      studentCode: 'HS0601',
      gender: 'Nam',
      dob: '15/08/2014'
    }, mockUser);

    expect(result.success).toBe(false);
    expect(result.error).toContain('đã tồn tại trong lớp này');
  });

  it('fetchTeacherClasses should calculate studentCount accurately from class_students list', async () => {
    const mockUser: User = {
      id: 'teacher-uuid-123',
      email: 'giaovien@eduflow.vn',
      user_metadata: { full_name: 'Cô Nguyễn Thị Hoa' },
      app_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString()
    };

    mockGetUser.mockResolvedValue({
      data: { user: mockUser },
      error: null
    });

    mockFrom.mockImplementation((tableName: string) => {
      if (tableName === 'teacher_classes') {
        return {
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 'class-6a-id',
                  class_name: 'Lớp 6A',
                  grade: '6',
                  subject: 'Toán học',
                  academic_year: '2026-2027',
                  teacher_name: 'Cô Hoa',
                  class_students: [
                    { id: 's1', stt: 1, full_name: 'Lê Văn An', student_code: 'HS01' },
                    { id: 's2', stt: 2, full_name: 'Hoàng Kim Chi', student_code: 'HS02' },
                    { id: 's3', stt: 3, full_name: 'Nguyễn Văn Cường', student_code: 'HS03' }
                  ],
                  linked_exams: []
                }
              ],
              error: null
            })
          })
        };
      }
      return {};
    });

    const classes = await fetchTeacherClasses(mockUser);
    expect(classes.length).toBe(1);
    expect(classes[0].name).toBe('Lớp 6A');
    expect(classes[0].studentCount).toBe(3);
    expect(classes[0].students.length).toBe(3);
    expect(classes[0].students[2].name).toBe('Nguyễn Văn Cường');
  });

  it('B1.1.7: addStudentToTeacherClass should successfully insert student with null student_code when code is omitted', async () => {
    const mockUser: User = {
      id: 'teacher-uuid-123',
      email: 'giaovien@eduflow.vn',
      user_metadata: { full_name: 'Cô Nguyễn Thị Hoa' },
      app_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString()
    };

    mockGetUser.mockResolvedValue({
      data: { user: mockUser },
      error: null
    });

    const mockClassId = 'class-uuid-6a';
    let capturedInsertPayload: any = null;

    mockFrom.mockImplementation((tableName: string) => {
      if (tableName === 'class_students') {
        return {
          select: vi.fn((fields: string) => {
            if (fields === 'stt') {
              return {
                eq: vi.fn().mockReturnThis(),
                order: vi.fn().mockReturnThis(),
                limit: vi.fn().mockReturnThis(),
                maybeSingle: vi.fn().mockResolvedValue({ data: { stt: 5 }, error: null })
              };
            }
            return {
              eq: vi.fn().mockReturnThis(),
              order: vi.fn().mockReturnThis()
            };
          }),
          insert: vi.fn((payload: any) => {
            capturedInsertPayload = payload;
            return {
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'student-uuid-autogen-123',
                    class_id: mockClassId,
                    stt: 6,
                    student_code: payload.student_code,
                    full_name: payload.full_name,
                    gender: payload.gender,
                    date_of_birth: payload.date_of_birth,
                    status: payload.status,
                    avg_score: null,
                    scores: {}
                  },
                  error: null
                })
              })
            };
          })
        };
      }
      return {};
    });

    const result = await addStudentToTeacherClass(mockClassId, {
      name: 'Phạm Minh Châu',
      gender: 'Nữ',
      dob: '05/03/2014',
      status: 'Đang học'
    }, mockUser);

    expect(result.success).toBe(true);
    expect(result.isOffline).toBe(false);
    expect(capturedInsertPayload.student_code).toBeNull();
    expect(capturedInsertPayload.full_name).toBe('Phạm Minh Châu');
    expect(result.data?.id).toBe('student-uuid-autogen-123');
    expect(result.data?.studentCode).toBeUndefined();
    expect(result.data?.stt).toBe(6);
  });
});
