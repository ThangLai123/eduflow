import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { 
  EDUCATION_LEVELS, 
  EDUCATION_LEVEL_OPTIONS,
  isValidEducationLevel,
  getEducationLevelInfo,
  getEducationLevelLabel,
  getEducationLevelShortLabel,
  getGradesForEducationLevel,
  getNumericGradesForEducationLevel,
  isGradeInEducationLevel,
  normalizeEducationLevel
} from '../educationLevelHelper';
import type { TeacherProfile } from '../../types';

describe('B1.2: Bổ sung cấp học cho tài khoản giáo viên và lưu vào Supabase', () => {
  describe('1. Kiểm tra chuẩn hóa mã Cấp học (EducationLevel)', () => {
    it('định nghĩa chính xác 3 cấp học chuẩn ISCED', () => {
      expect(EDUCATION_LEVELS.PRIMARY).toBe('primary');
      expect(EDUCATION_LEVELS.LOWER_SECONDARY).toBe('lower_secondary');
      expect(EDUCATION_LEVELS.UPPER_SECONDARY).toBe('upper_secondary');
    });

    it('kiểm tra hàm isValidEducationLevel với các mã chuẩn', () => {
      expect(isValidEducationLevel('primary')).toBe(true);
      expect(isValidEducationLevel('lower_secondary')).toBe(true);
      expect(isValidEducationLevel('upper_secondary')).toBe(true);
      
      // Không chấp nhận chuỗi tự do hoặc rỗng
      expect(isValidEducationLevel('')).toBe(false);
      expect(isValidEducationLevel(null)).toBe(false);
      expect(isValidEducationLevel(undefined)).toBe(false);
      expect(isValidEducationLevel('high_school')).toBe(false);
      expect(isValidEducationLevel('tiểu học')).toBe(false);
    });

    it('chuẩn hóa dải khối lớp cho từng cấp học', () => {
      // Tiểu học: Lớp 1 - 5
      expect(getGradesForEducationLevel('primary')).toEqual(['1', '2', '3', '4', '5']);
      expect(getNumericGradesForEducationLevel('primary')).toEqual([1, 2, 3, 4, 5]);
      
      // THCS: Lớp 6 - 9
      expect(getGradesForEducationLevel('lower_secondary')).toEqual(['6', '7', '8', '9']);
      expect(getNumericGradesForEducationLevel('lower_secondary')).toEqual([6, 7, 8, 9]);
      
      // THPT: Lớp 10 - 12
      expect(getGradesForEducationLevel('upper_secondary')).toEqual(['10', '11', '12']);
      expect(getNumericGradesForEducationLevel('upper_secondary')).toEqual([10, 11, 12]);
    });

    it('kiểm tra quan hệ giữa khối lớp và cấp học (isGradeInEducationLevel)', () => {
      expect(isGradeInEducationLevel(1, 'primary')).toBe(true);
      expect(isGradeInEducationLevel(5, 'primary')).toBe(true);
      expect(isGradeInEducationLevel(6, 'primary')).toBe(false);

      expect(isGradeInEducationLevel(6, 'lower_secondary')).toBe(true);
      expect(isGradeInEducationLevel(9, 'lower_secondary')).toBe(true);
      expect(isGradeInEducationLevel(10, 'lower_secondary')).toBe(false);

      expect(isGradeInEducationLevel(10, 'upper_secondary')).toBe(true);
      expect(isGradeInEducationLevel(12, 'upper_secondary')).toBe(true);
      expect(isGradeInEducationLevel(9, 'upper_secondary')).toBe(false);
    });

    it('hàm normalizeEducationLevel ánh xạ chính xác từ nhiều định dạng đầu vào', () => {
      expect(normalizeEducationLevel('primary')).toBe('primary');
      expect(normalizeEducationLevel('tieuhoc')).toBe('primary');
      expect(normalizeEducationLevel('Tiểu học (Lớp 1-5)')).toBe('primary');
      expect(normalizeEducationLevel('cấp 1')).toBe('primary');

      expect(normalizeEducationLevel('lower_secondary')).toBe('lower_secondary');
      expect(normalizeEducationLevel('THCS')).toBe('lower_secondary');
      expect(normalizeEducationLevel('cấp 2')).toBe('lower_secondary');

      expect(normalizeEducationLevel('upper_secondary')).toBe('upper_secondary');
      expect(normalizeEducationLevel('THPT')).toBe('upper_secondary');
      expect(normalizeEducationLevel('cấp 3')).toBe('upper_secondary');

      expect(normalizeEducationLevel('không rõ')).toBeNull();
      expect(normalizeEducationLevel(null)).toBeNull();
    });

    it('trả về nhãn hiển thị trực quan và thân thiện', () => {
      const info = getEducationLevelInfo('primary');
      expect(info?.shortLabel).toBe('Tiểu học');
      expect(getEducationLevelInfo('invalid_code')).toBeNull();

      expect(getEducationLevelLabel('primary')).toContain('Tiểu học');
      expect(getEducationLevelLabel('lower_secondary')).toContain('Trung học cơ sở');
      expect(getEducationLevelLabel('upper_secondary')).toContain('Trung học phổ thông');

      expect(getEducationLevelShortLabel('primary')).toBe('Tiểu học');
      expect(getEducationLevelShortLabel('lower_secondary')).toBe('THCS');
      expect(getEducationLevelShortLabel('upper_secondary')).toBe('THPT');
    });

    it('danh sách EDUCATION_LEVEL_OPTIONS đầy đủ 3 cấp học cho form', () => {
      expect(EDUCATION_LEVEL_OPTIONS.length).toBe(3);
      const values = EDUCATION_LEVEL_OPTIONS.map(o => o.value);
      expect(values).toContain('primary');
      expect(values).toContain('lower_secondary');
      expect(values).toContain('upper_secondary');
    });
  });

  describe('2. Kiểm tra cấu trúc TeacherProfile và tính tương thích ngược', () => {
    it('cho phép tài khoản cũ có education_level là null hoặc undefined', () => {
      const legacyProfile: TeacherProfile = {
        id: '123e4567-e89b-12d3-a456-426614174000',
        email: 'gv.cu@truonghoc.edu.vn',
        full_name: 'Cô Trần Thị Hương',
        school_name: 'THCS Lê Lợi',
        subject: 'Ngữ văn',
        education_level: null,
      };

      expect(legacyProfile.education_level).toBeNull();
      expect(legacyProfile.id).toBeDefined();
    });

    it('lưu thành công tài khoản mới với cấp học xác định', () => {
      const newProfile: TeacherProfile = {
        id: '123e4567-e89b-12d3-a456-426614174001',
        email: 'gv.thpt@truonghoc.edu.vn',
        full_name: 'Thầy Lê Văn Cường',
        school_name: 'THPT Chuyên Hà Nội - Amsterdam',
        subject: 'Toán học',
        education_level: 'upper_secondary',
      };

      expect(newProfile.education_level).toBe('upper_secondary');
      expect(getEducationLevelShortLabel(newProfile.education_level)).toBe('THPT');
    });
  });

  describe('3. Kiểm tra tính toàn vẹn và an toàn của SQL Migration B1.2.1', () => {
    const safeMigrationPath = path.resolve(process.cwd(), 'supabase/migrations/20261102_b1_2_safe_education_level.sql');
    
    it('file migration 20261102_b1_2_safe_education_level.sql tồn tại', () => {
      expect(fs.existsSync(safeMigrationPath)).toBe(true);
    });

    it('thêm cột education_level dạng an toàn (không drop bảng, cho phép NULL cho tài khoản cũ)', () => {
      const sql = fs.readFileSync(safeMigrationPath, 'utf8');
      const sqlLower = sql.toLowerCase();
      
      expect(sqlLower).toContain('alter table public.profiles');
      expect(sqlLower).toContain('add column if not exists education_level text');
      expect(sqlLower).not.toContain('drop table public.profiles');
      expect(sqlLower).not.toContain('delete from public.profiles');
    });

    it('có ràng buộc CHECK constraint đúng 3 giá trị hợp lệ', () => {
      const sql = fs.readFileSync(safeMigrationPath, 'utf8');
      const sqlLower = sql.toLowerCase();
      
      expect(sqlLower).toContain('profiles_education_level_check');
      expect(sqlLower).toContain("'primary'");
      expect(sqlLower).toContain("'lower_secondary'");
      expect(sqlLower).toContain("'upper_secondary'");
      expect(sqlLower).toContain('education_level is null or');
    });

    it('bảo toàn trigger: cập nhật in-place hàm handle_new_user, khử lỗi metadata và KHÔNG drop/create trigger trên auth.users', () => {
      const sql = fs.readFileSync(safeMigrationPath, 'utf8');
      const sqlLower = sql.toLowerCase();
      
      expect(sqlLower).toContain('create or replace function public.handle_new_user()');
      // Không được drop/re-create trigger trên auth.users
      expect(sqlLower).not.toContain('drop trigger if exists on_auth_user_created');
      expect(sqlLower).not.toContain('create trigger on_auth_user_created');
      // Khử lỗi metadata qua CASE/WHEN hoặc IF
      expect(sqlLower).toContain("new.raw_user_meta_data->>'education_level' in ('primary', 'lower_secondary', 'upper_secondary')");
    });

    it('bảo vệ RLS không bị phá vỡ và phân quyền GRANT tối thiểu an toàn', () => {
      const sql = fs.readFileSync(safeMigrationPath, 'utf8');
      const sqlLower = sql.toLowerCase();
      
      expect(sqlLower).toContain('grant select, insert, update on public.profiles to authenticated');
      expect(sqlLower).toContain('revoke delete, truncate on public.profiles from authenticated');
      expect(sqlLower).toContain('revoke all on public.profiles from anon');
      expect(sqlLower).not.toContain('grant all on public.profiles to anon');
    });

    it('cung cấp đầy đủ lệnh xác minh sau migration và script rollback an toàn đa cấp (không tự tiện drop column)', () => {
      const sql = fs.readFileSync(safeMigrationPath, 'utf8');
      const sqlLower = sql.toLowerCase();
      
      expect(sql).toContain('XÁC MINH SAU KHI CHẠY TRÊN SUPABASE SQL EDITOR');
      expect(sql).toContain('HƯỚNG DẪN ROLLBACK AN TOÀN');
      expect(sql).toContain('MỨC 1: ROLLBACK NGHIỆP VỤ');
      expect(sqlLower).toContain('drop constraint if exists profiles_education_level_check');
    });
  });
});
