import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

describe('EDUFLOW RESPONSIVE MASTER AUDIT & IMPLEMENTATION TEST SUITE', () => {
  const rootDir = path.resolve(__dirname, '../../..');

  it('1. src/index.css: Không dùng overflow-x: hidden trên html/body, có 100dvh và chặn iOS zoom với 16px', () => {
    const cssPath = path.join(rootDir, 'src/index.css');
    const cssContent = fs.readFileSync(cssPath, 'utf8');

    // Rule: Không dùng overflow-x: hidden trên html, body để che lỗi
    const htmlBodyRegex = /(?:html|body)[^{]*\{[^}]*overflow-x\s*:\s*hidden/i;
    expect(cssContent).not.toMatch(htmlBodyRegex);

    // Rule: Hỗ trợ 100dvh trên root
    expect(cssContent).toContain('100dvh');

    // Rule: Chặn iOS auto zoom bằng font-size 16px trên mobile
    expect(cssContent).toContain('font-size: 16px !important');
    expect(cssContent).toMatch(/@media[^{]*(?:max-width:\s*(?:639|767)px)/i);
  });

  it('2. src/App.tsx: Shell layout hỗ trợ 100dvh và iOS safe-area-inset-bottom', () => {
    const appPath = path.join(rootDir, 'src/App.tsx');
    const appContent = fs.readFileSync(appPath, 'utf8');

    expect(appContent).toContain('100dvh');
    expect(appContent).toContain('safe-area-inset-bottom');
  });

  it('3. src/components/layout/AppSidebar.tsx: Mobile drawer dùng 100dvh, safe area và nút >= 44px', () => {
    const sidebarPath = path.join(rootDir, 'src/components/layout/AppSidebar.tsx');
    const sidebarContent = fs.readFileSync(sidebarPath, 'utf8');

    expect(sidebarContent).toContain('100dvh');
    expect(sidebarContent).toContain('safe-area-inset-bottom');
    expect(sidebarContent).toContain('min-h-[44px]');
  });

  it('4. src/components/layout/AppTopbar.tsx: Notification dropdown co giãn an toàn trên 320px và nút >= 44px', () => {
    const topbarPath = path.join(rootDir, 'src/components/layout/AppTopbar.tsx');
    // Chuông thông báo tách sang NotificationBell.tsx (dùng trong AppTopbar)
    const topbarContent = fs.readFileSync(topbarPath, 'utf8') + fs.readFileSync(path.join(rootDir, 'src/components/layout/NotificationBell.tsx'), 'utf8');

    expect(topbarContent).toContain('min-h-[44px]');
    expect(topbarContent).toContain('w-[calc(100vw-24px)]');
  });

  it('5. src/components/GradingView.tsx: Cột STT, Điểm và inputMode decimal tối ưu cho 320px', () => {
    const gradingPath = path.join(rootDir, 'src/components/GradingView.tsx');
    const gradingContent = fs.readFileSync(gradingPath, 'utf8');

    expect(gradingContent).toContain('inputMode="decimal"');
    expect(gradingContent).toContain('w-8 sm:w-12');
    expect(gradingContent).toContain('w-20 sm:w-28 md:w-36');
  });

  it('6. src/components/ClassManagementView.tsx: Có bộ chọn lớp nhanh cho mobile (< lg) và bảng có scroll hint', () => {
    const classPath = path.join(rootDir, 'src/components/ClassManagementView.tsx');
    const classContent = fs.readFileSync(classPath, 'utf8');

    expect(classContent).toContain('lg:hidden');
    expect(classContent).toContain('min-w-[620px]');
    expect(classContent).toContain('Cuộn ngang để xem đầy đủ cột');
  });

  it('7. src/components/AnalyticsView.tsx: Chart containers và cards có min-w-0 chống vỡ Recharts', () => {
    const analyticsPath = path.join(rootDir, 'src/components/AnalyticsView.tsx');
    const analyticsContent = fs.readFileSync(analyticsPath, 'utf8');

    expect(analyticsContent).toContain('min-w-0');
    expect(analyticsContent).toContain('ResponsiveContainer');
  });

  it('8. src/components/AuthModal.tsx: Hiển thị đầy đủ chữ "Tiểu học" không bị cắt, responsive 1 sang 3 cột', () => {
    const authPath = path.join(rootDir, 'src/components/AuthModal.tsx');
    const authContent = fs.readFileSync(authPath, 'utf8');

    // Không còn cắt opt.label.split(' ')[0] làm mất chữ "học"
    expect(authContent).not.toContain("opt.label.split(' ')[0]");
    expect(authContent).toContain('grid-cols-1 sm:grid-cols-3');
    expect(authContent).toContain('max-h-[90dvh]');
  });

  it('9. src/components/exam-creator/ManualQuestionPickerView.tsx: Có tab switcher Ngân hàng / Bản nháp trên mobile', () => {
    const pickerPath = path.join(rootDir, 'src/components/exam-creator/ManualQuestionPickerView.tsx');
    const pickerContent = fs.readFileSync(pickerPath, 'utf8');

    expect(pickerContent).toContain('mobileTab');
    expect(pickerContent).toContain('lg:hidden');
  });

  it('10. src/components/exam-creator/FinalizeExamUnifiedView.tsx: Tab bar có cuộn ngang chống tràn trên mobile', () => {
    const finalizePath = path.join(rootDir, 'src/components/exam-creator/FinalizeExamUnifiedView.tsx');
    const finalizeContent = fs.readFileSync(finalizePath, 'utf8');

    expect(finalizeContent).toContain('overflow-x-auto no-scrollbar');
  });
});
