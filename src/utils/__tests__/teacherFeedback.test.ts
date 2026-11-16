import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTeacherFeedback, listMyFeedback } from '../../services/teacherFeedbackService';

const mocked = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: { auth: { getUser: mocked.getUser }, from: mocked.from },
}));

describe('Teacher feedback – Supabase schema thật', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.getUser.mockResolvedValue({ data: { user: { id: 'teacher-1', email: 'teacher@example.com', user_metadata: {} } }, error: null });
  });

  it('chỉ gửi góp ý từ auth.uid và dùng cột message trên Production', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    mocked.from.mockReturnValue({ insert });
    await createTeacherFeedback({ category: 'feature', title: 'Cải thiện tìm kiếm', content: 'Tôi muốn có bộ lọc theo năm học.', teacherName: 'Giáo viên A' });
    expect(mocked.from).toHaveBeenCalledWith('teacher_feedback');
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      teacher_id: 'teacher-1', teacher_name: 'Giáo viên A',
      category: 'feature', message: 'Tôi muốn có bộ lọc theo năm học.',
    }));
    expect(insert.mock.calls[0][0]).not.toHaveProperty('content');
  });

  it('chỉ truy vấn góp ý theo tài khoản đang đăng nhập', async () => {
    const order = vi.fn().mockResolvedValue({ data: [], error: null });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    mocked.from.mockReturnValue({ select });
    expect(await listMyFeedback()).toEqual([]);
    expect(eq).toHaveBeenCalledWith('teacher_id', 'teacher-1');
    expect(select.mock.calls[0][0]).toContain('admin_reply');
  });

  it('không cho phiên chưa đăng nhập gửi góp ý', async () => {
    mocked.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(createTeacherFeedback({ category: 'other', title: 'Góp ý mới', content: 'Tôi muốn góp ý cho EduFlow.' })).rejects.toThrow(/đăng nhập/);
    expect(mocked.from).not.toHaveBeenCalled();
  });
});
