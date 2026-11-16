import { supabase } from '../lib/supabase';

export type FeedbackCategory = 'ui' | 'grading' | 'analytics' | 'exam_bank' | 'bug' | 'feature' | 'other';
export type FeedbackStatus = 'new' | 'reviewing' | 'resolved' | 'closed';

export const FEEDBACK_CATEGORIES: Record<FeedbackCategory, string> = {
  ui: 'Giao diện',
  grading: 'Nhập điểm & Quản lý lớp',
  analytics: 'Tổng hợp & Phân tích',
  exam_bank: 'Ra đề & Ngân hàng',
  bug: 'Báo lỗi hệ thống',
  feature: 'Đề xuất tính năng',
  other: 'Khác',
};

export const FEEDBACK_STATUSES: Record<FeedbackStatus, string> = {
  new: 'Mới gửi',
  reviewing: 'Đang xử lý',
  resolved: 'Đã giải quyết',
  closed: 'Đã đóng',
};

export interface TeacherFeedback {
  id: string;
  teacher_id: string;
  category: FeedbackCategory;
  title: string;
  message: string;
  status: FeedbackStatus;
  created_at: string;
  updated_at: string;
  admin_read_at: string | null;
  admin_reply: string | null;
  admin_replied_at: string | null;
}

const columns = 'id,teacher_id,category,title,message,status,created_at,updated_at,admin_read_at,admin_reply,admin_replied_at';

function client() {
  if (!supabase) throw new Error('EduFlow chưa kết nối Supabase.');
  return supabase;
}

export async function listMyFeedback(): Promise<TeacherFeedback[]> {
  const db = client();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) throw new Error('Vui lòng đăng nhập bằng tài khoản giáo viên thật.');
  const { data, error } = await db.from('teacher_feedback').select(columns)
    .eq('teacher_id', user.id).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as TeacherFeedback[];
}

export async function createTeacherFeedback(input: {
  category: FeedbackCategory;
  title: string;
  content: string;
  teacherName?: string;
}): Promise<void> {
  const db = client();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) throw new Error('Vui lòng đăng nhập bằng tài khoản giáo viên thật.');
  const title = input.title.trim();
  const content = input.content.trim();
  if (title.length < 5 || title.length > 150) throw new Error('Tiêu đề cần từ 5 đến 150 ký tự.');
  if (content.length < 10 || content.length > 5000) throw new Error('Nội dung cần từ 10 đến 5000 ký tự.');
  const { error } = await db.from('teacher_feedback').insert({
    teacher_id: user.id,
    teacher_name: input.teacherName?.trim() || user.user_metadata?.full_name || '',
    teacher_email: user.email || '',
    category: input.category,
    title,
    message: content,
  });
  if (error) throw new Error(error.message);
}
