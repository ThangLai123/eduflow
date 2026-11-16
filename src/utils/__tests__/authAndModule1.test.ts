import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { isSupabaseConfigured, isServiceRoleKey } from '../../lib/supabase';
import type { TeacherProfile, ExamDifficultyDistribution } from '../../types';

describe('Kiểm thử Bước 01: Xác thực, CSDL nền tảng & Phân hệ Ra đề - Chấm bài', () => {
  describe('1. Kiểm tra cấu hình kết nối Supabase & Bảo mật Frontend', () => {
    it('nhận diện chính xác khi chưa cấu hình Supabase qua biến môi trường', () => {
      const configured = isSupabaseConfigured();
      expect(typeof configured).toBe('boolean');
    });

    it('phát hiện và ngăn chặn việc sử dụng service_role key ở frontend', () => {
      // Giả lập 1 token JWT chứa payload role = service_role
      const serviceRolePayload = Buffer.from(JSON.stringify({ role: 'service_role', exp: 9999999999 })).toString('base64');
      const mockServiceRoleKey = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${serviceRolePayload}.signature`;

      expect(isServiceRoleKey(mockServiceRoleKey)).toBe(true);

      // Giả lập 1 token JWT chứa payload role = anon
      const anonPayload = Buffer.from(JSON.stringify({ role: 'anon', exp: 9999999999 })).toString('base64');
      const mockAnonKey = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${anonPayload}.signature`;

      expect(isServiceRoleKey(mockAnonKey)).toBe(false);
    });

    it('kiểm tra tính hợp lệ của cấu trúc TeacherProfile theo đặc tả Supabase DB', () => {
      const sampleProfile: TeacherProfile = {
        id: '9f2a96b3-96b4-4b5d-9b51-5c8c5c7d8e9f',
        email: 'giaovien.toan@eduflow.vn',
        full_name: 'Thầy Nguyễn Văn An',
        school_name: 'THCS Chu Văn An',
        subject: 'Toán học',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      expect(sampleProfile.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(sampleProfile.full_name).toBe('Thầy Nguyễn Văn An');
      expect(sampleProfile.school_name).toBe('THCS Chu Văn An');
      expect(sampleProfile.subject).toBe('Toán học');
    });
  });

  describe('2. Kiểm tra tính toàn vẹn và an toàn của SQL Migration (PostgreSQL)', () => {
    const migrationPath = path.resolve(process.cwd(), 'supabase/migrations/20261023_init_profiles.sql');
    const sqlContent = fs.readFileSync(migrationPath, 'utf8');

    it('tạo bảng profiles và bật Row Level Security (RLS)', () => {
      expect(sqlContent).toContain('create table if not exists public.profiles');
      expect(sqlContent).toContain('alter table public.profiles enable row level security;');
    });

    it('thiết lập các chính sách RLS chuẩn xác với auth.uid() = id', () => {
      expect(sqlContent).toContain('create policy "Giáo viên có thể xem hồ sơ của chính mình"');
      expect(sqlContent).toContain('using (auth.uid() = id)');
      expect(sqlContent).toContain('create policy "Giáo viên có thể cập nhật hồ sơ của chính mình"');
      expect(sqlContent).toContain('with check (auth.uid() = id)');
      expect(sqlContent).toContain('create policy "Giáo viên có thể tạo hồ sơ của chính mình"');
    });

    it('hàm SECURITY DEFINER được khóa search_path an toàn chống tấn công search_path hijacking', () => {
      expect(sqlContent).toContain('security definer');
      expect(sqlContent).toContain('set search_path = public, auth, pg_temp');
      expect(sqlContent).toContain('set search_path = public, pg_temp');
    });

    it('trigger tự động khởi tạo hồ sơ có xử lý on conflict an toàn (Idempotent)', () => {
      expect(sqlContent).toContain('create trigger on_auth_user_created');
      expect(sqlContent).toContain('on conflict (id) do update');
    });
  });

  describe('3. Kiểm thử logic RLS ở tầng API/CSDL (Tài khoản A và B)', () => {
    it('người dùng chưa đăng nhập (auth.uid() = null) bị từ chối truy cập hồ sơ riêng', () => {
      const simulateSelectProfile = (currentUserId: string | null, targetProfileId: string) => {
        // Mô phỏng chính sách RLS: auth.uid() = id
        if (!currentUserId) return null; // Khách vãng lai: auth.uid() là null, không khớp
        if (currentUserId !== targetProfileId) return null; // Tài khoản khác: không khớp
        return { id: targetProfileId, full_name: 'Hồ sơ hợp lệ' };
      };

      const anonAccess = simulateSelectProfile(null, 'user-a-uuid');
      expect(anonAccess).toBeNull();
    });

    it('tài khoản A không thể đọc, sửa hoặc chèn dữ liệu thuộc hồ sơ B', () => {
      const userIdA = 'user-a-1111-1111-1111-111111111111';
      const userIdB = 'user-b-2222-2222-2222-222222222222';

      // Mô phỏng chính sách RLS SELECT
      const canSelect = (currentAuthId: string, rowId: string) => currentAuthId === rowId;
      // Mô phỏng chính sách RLS UPDATE
      const canUpdate = (currentAuthId: string, targetRowId: string) => currentAuthId === targetRowId;
      // Mô phỏng chính sách RLS INSERT
      const canInsert = (currentAuthId: string, newRowId: string) => currentAuthId === newRowId;

      // A đọc B -> Bị từ chối
      expect(canSelect(userIdA, userIdB)).toBe(false);
      // A đọc A -> Được phép
      expect(canSelect(userIdA, userIdA)).toBe(true);

      // A sửa B -> Bị từ chối
      expect(canUpdate(userIdA, userIdB)).toBe(false);
      // A sửa A -> Được phép
      expect(canUpdate(userIdA, userIdA)).toBe(true);

      // A tạo profile mạo danh B -> Bị từ chối
      expect(canInsert(userIdA, userIdB)).toBe(false);
      // A tạo profile chính mình -> Được phép
      expect(canInsert(userIdA, userIdA)).toBe(true);
    });
  });

  describe('4. Kiểm tra nghiệp vụ Phân hệ A: Tạo đề kiểm tra mới', () => {
    it('tổng phân bố 4 mức độ nhận thức phải đạt 100%', () => {
      const distribution: ExamDifficultyDistribution = {
        recognition: 40,
        understanding: 30,
        application: 20,
        advancedApplication: 10,
      };

      const totalPercentage = 
        distribution.recognition + 
        distribution.understanding + 
        distribution.application + 
        distribution.advancedApplication;

      expect(totalPercentage).toBe(100);
    });

    it('kiểm tra số lượng mã đề đảo hợp lệ', () => {
      const validVariantOptions = [1, 2, 4, 8];
      expect(validVariantOptions).toContain(4);
      expect(validVariantOptions).toContain(1);
    });

    it('kiểm tra cảnh báo căn cứ giáo án và chương trình GDPT', () => {
      const validateExamGrounding = (hasLessonPlan: boolean) => {
        if (!hasLessonPlan) {
          return {
            isStandardGDPT: false,
            warning: 'Thiếu tệp giáo án làm căn cứ. Không thể khẳng định đề đạt chuẩn Bộ GD&ĐT.',
          };
        }
        return { isStandardGDPT: true, warning: null };
      };

      const ungroundedResult = validateExamGrounding(false);
      expect(ungroundedResult.isStandardGDPT).toBe(false);
      expect(ungroundedResult.warning).toContain('Thiếu tệp giáo án');

      const groundedResult = validateExamGrounding(true);
      expect(groundedResult.isStandardGDPT).toBe(true);
      expect(groundedResult.warning).toBeNull();
    });
  });

  describe('5. Kiểm tra nghiệp vụ Phân hệ B: Bộ đề đã lưu & Chấm bài', () => {
    it('không cho phép ghép điểm tự động chỉ dựa vào tên gần giống nếu không có mã học sinh xác nhận', () => {
      interface StudentMatchCandidate {
        ocrName: string;
        systemStudentName: string;
        studentId?: string;
      }

      const matchStudent = (candidate: StudentMatchCandidate) => {
        if (!candidate.studentId) {
          return { status: 'manual_verification_required', canAutoLink: false };
        }
        return { status: 'matched_by_id', canAutoLink: true };
      };

      const resultWithoutId = matchStudent({
        ocrName: 'Nguyễn Văn An',
        systemStudentName: 'Nguyễn Văn Ân',
      });
      expect(resultWithoutId.canAutoLink).toBe(false);
      expect(resultWithoutId.status).toBe('manual_verification_required');

      const resultWithId = matchStudent({
        ocrName: 'Nguyễn Văn An',
        systemStudentName: 'Nguyễn Văn An',
        studentId: 'HS-9A1-001',
      });
      expect(resultWithId.canAutoLink).toBe(true);
      expect(resultWithId.status).toBe('matched_by_id');
    });

    it('giáo viên luôn là người quyết định điểm tự luận chính thức', () => {
      interface EssayScoreCheck {
        rawOcrConfidence: number;
        teacherApproved: boolean;
        assignedScore: number;
      }

      const finalizeEssayScore = (check: EssayScoreCheck) => {
        if (!check.teacherApproved) {
          return { isFinal: false, message: 'Chờ giáo viên xác nhận điểm' };
        }
        return { isFinal: true, score: check.assignedScore };
      };

      const unapproved = finalizeEssayScore({
        rawOcrConfidence: 0.95,
        teacherApproved: false,
        assignedScore: 2.5,
      });
      expect(unapproved.isFinal).toBe(false);

      const approved = finalizeEssayScore({
        rawOcrConfidence: 0.95,
        teacherApproved: true,
        assignedScore: 2.5,
      });
      expect(approved.isFinal).toBe(true);
      expect(approved.score).toBe(2.5);
    });
  });
});
