import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('THIẾT KẾ LẠI TRANG CHỦ GIÁO VIÊN (PUBLIC LANDING REDESIGN)', () => {
  const landingPath = path.resolve(process.cwd(), 'src/components/PublicLandingView.tsx');
  const authModalPath = path.resolve(process.cwd(), 'src/components/AuthModal.tsx');
  const appPath = path.resolve(process.cwd(), 'src/App.tsx');

  const landingCode = fs.readFileSync(landingPath, 'utf8');
  const authModalCode = fs.readFileSync(authModalPath, 'utf8');
  const appCode = fs.readFileSync(appPath, 'utf8');

  describe('1. Kiểm tra Header công khai (Public Header)', () => {
    it('chứa Logo EduFlow ở bên trái', () => {
      expect(landingCode).toContain('/branding/eduflow-logo.png');
    });

    it('chứa đúng nút Đăng nhập và Đăng ký ở bên phải', () => {
      expect(landingCode).toMatch(/Đăng nhập/);
      expect(landingCode).toMatch(/Đăng ký/);
    });

    it('loại bỏ hoàn toàn 4 mục điều hướng dư thừa', () => {
      expect(landingCode).not.toContain('Tổng quan hệ thống');
      expect(landingCode).not.toContain('4 Phân hệ chính');
      expect(landingCode).not.toContain('Chuẩn GDPT 2018');
      expect(landingCode).not.toContain('Bảo mật đám mây');
    });

    it('không có dropdown hay navigation không cần thiết', () => {
      expect(landingCode).not.toContain('<nav');
    });
  });

  describe('2. Kiểm tra Hero Section và 3 Thẻ chức năng', () => {
    it('chứa đúng tiêu đề và mô tả ngắn chuẩn EduFlow', () => {
      expect(landingCode).toContain('EduFlow – Phần mềm hỗ trợ giáo viên');
      expect(landingCode).toContain(
        'Nhập điểm nhanh, tổng hợp dữ liệu và tạo đề kiểm tra trên cùng một nền tảng.'
      );
    });

    it('hiển thị đúng Thẻ 1: Nhập điểm & Quản lý lớp', () => {
      expect(landingCode).toContain('Nhập điểm & Quản lý lớp');
      expect(landingCode).toContain(
        'Nhập điểm bằng bàn phím, giọng nói hoặc OCR. Quản lý lớp và xuất Excel nhanh chóng.'
      );
    });

    it('hiển thị đúng Thẻ 2: Tổng hợp & Phân tích', () => {
      expect(landingCode).toContain('Tổng hợp & Phân tích');
      expect(landingCode).toContain(
        'Tổng hợp và phân tích dữ liệu từ lớp học hoặc tệp Excel/PDF.'
      );
    });

    it('hiển thị đúng Thẻ 3: Ra đề & Ngân hàng', () => {
      expect(landingCode).toContain('Ra đề & Ngân hàng');
      expect(landingCode).toContain(
        'Tìm kiếm, tải đề thi, tạo đề từ ngân hàng câu hỏi hoặc AI theo giáo án.'
      );
    });

    it('bố cục 3 thẻ hiển thị dạng lưới 3 cột trên desktop (grid-cols-1 md:grid-cols-3)', () => {
      expect(landingCode).toContain('grid grid-cols-1 md:grid-cols-3');
    });

    it('đã loại bỏ các slogan quảng cáo và thống kê chưa kiểm chứng', () => {
      expect(landingCode).not.toContain('Hệ sinh thái phần mềm hỗ trợ Giáo viên');
      expect(landingCode).not.toContain('Nền tảng số thế hệ mới dành riêng cho Giáo viên');
      expect(landingCode).not.toContain('Tiết kiệm 70% thời gian');
      expect(landingCode).not.toContain('Kho kế hoạch bài dạy');
      expect(landingCode).not.toContain('4 Phân hệ chuyên sâu');
    });
  });

  describe('3. Loại bỏ Đăng nhập Demo và Form hiển thị sẵn', () => {
    it('không hiển thị form đăng nhập hoặc đăng ký trực tiếp trên trang chủ', () => {
      // Form phải nằm trong Modal chứ không nằm trực tiếp trong body trang
      expect(landingCode).not.toContain('<form');
    });

    it('loại bỏ hoàn toàn nút trải nghiệm Demo trên trang chủ', () => {
      expect(landingCode).not.toContain('Trải nghiệm nhanh bằng tài khoản Giáo viên (Demo)');
      expect(landingCode).not.toContain('signInAsDemo');
    });

    it('không lưu cứng tài khoản admin hay email/mật khẩu mặc định', () => {
      expect(landingCode).not.toMatch(/value=["']admin["']/);
      expect(authModalCode).not.toMatch(/useState\(["']admin/);
    });
  });

  describe('4. Kiểm tra AuthModal (Modal Đăng nhập / Đăng ký)', () => {
    it('hỗ trợ đóng modal bằng phím Escape', () => {
      expect(authModalCode).toContain("e.key === 'Escape'");
      expect(authModalCode).toContain("window.addEventListener('keydown'");
    });

    it('hỗ trợ cuộn trên thiết bị di động (max-h-[90vh] overflow-y-auto)', () => {
      expect(authModalCode).toContain('max-h-[90vh]');
      expect(authModalCode).toContain('overflow-y-auto');
    });

    it('hỗ trợ bật/tắt hiển thị mật khẩu (showPassword)', () => {
      expect(authModalCode).toContain('showPassword');
      expect(authModalCode).toContain('Eye');
      expect(authModalCode).toContain('EyeOff');
    });

    it('giữ đầy đủ các trường đăng ký bao gồm 3 cấp học theo B1.2', () => {
      expect(authModalCode).toContain('fullName');
      expect(authModalCode).toContain('schoolName');
      expect(authModalCode).toContain('subject');
      expect(authModalCode).toContain('educationLevel');
      expect(authModalCode).toContain('EDUCATION_LEVEL_OPTIONS');
    });
  });

  describe('5. Tích hợp trong App.tsx', () => {
    it('truyền callback mở modal đăng nhập và đăng ký vào PublicLandingView', () => {
      expect(appCode).toContain('onOpenLogin');
      expect(appCode).toContain('onOpenRegister');
    });

    it('truyền initialMode đồng bộ cho AuthModal', () => {
      expect(appCode).toContain('initialMode={authMode}');
    });
  });

  describe('6. Nhận diện thương hiệu mới (Logo, Favicon & Brand Assets)', () => {
    const sidebarPath = path.resolve(process.cwd(), 'src/components/layout/AppSidebar.tsx');
    const sidebarCode = fs.readFileSync(sidebarPath, 'utf8');
    const indexPath = path.resolve(process.cwd(), 'index.html');
    const indexCode = fs.readFileSync(indexPath, 'utf8');

    it('Sidebar hiển thị logo EduFlow đầy đủ (eduflow-logo.png) với kích thước vừa vặn và không chứa slogan', () => {
      expect(sidebarCode).toContain('/branding/eduflow-logo.png');
      expect(sidebarCode).not.toContain('Smarter Grading, Simpler Workflow');
      expect(sidebarCode).toContain('h-16 sm:h-[68px]');
    });

    it('Header trang chủ công khai sử dụng logo đầy đủ với chiều cao chuẩn 36-44px', () => {
      expect(landingCode).toContain('/branding/eduflow-logo.png');
      expect(landingCode).toMatch(/h-9\s+sm:h-10\s+md:h-\[42px\]/);
      expect(landingCode).not.toContain('Smarter Grading, Simpler Workflow');
    });

    it('index.html có tiêu đề chuẩn và liên kết đến các favicon mới', () => {
      expect(indexCode).toContain('<title>EduFlow – Phần mềm hỗ trợ giáo viên</title>');
      expect(indexCode).toContain('/favicon.ico');
      expect(indexCode).toContain('/favicon-32x32.png');
      expect(indexCode).toContain('/branding/eduflow-icon.png');
    });

    it('AuthModal sử dụng icon gọn gàng (eduflow-icon.png) cho hộp thoại xác thực', () => {
      expect(authModalCode).toContain('/branding/eduflow-icon.png');
    });

    it('toàn bộ các tệp favicon và logo mới tồn tại vật lý trên ổ đĩa', () => {
      const publicDir = path.resolve(process.cwd(), 'public');
      const brandingDir = path.resolve(publicDir, 'branding');

      expect(fs.existsSync(path.resolve(brandingDir, 'eduflow-logo.png'))).toBe(true);
      expect(fs.existsSync(path.resolve(brandingDir, 'eduflow-icon.png'))).toBe(true);
      expect(fs.existsSync(path.resolve(brandingDir, 'favicon-32.png'))).toBe(true);
      expect(fs.existsSync(path.resolve(brandingDir, 'favicon-192.png'))).toBe(true);
      expect(fs.existsSync(path.resolve(brandingDir, 'favicon-512.png'))).toBe(true);
      expect(fs.existsSync(path.resolve(publicDir, 'favicon.ico'))).toBe(true);
      expect(fs.existsSync(path.resolve(publicDir, 'favicon-32x32.png'))).toBe(true);
      expect(fs.existsSync(path.resolve(publicDir, 'favicon-16x16.png'))).toBe(true);
      expect(fs.existsSync(path.resolve(publicDir, 'apple-touch-icon.png'))).toBe(true);
    });
  });
});

