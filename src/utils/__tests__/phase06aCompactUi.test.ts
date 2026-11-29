import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');

describe('EduFlow V2 Phase 06A – Compact UI Design System & Guardrails', () => {
  it('defines Compact UI tokens and utility classes in index.css without breaking Vietnamese font', () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, 'src/index.css'), 'utf8');
    expect(css).toContain('Be Vietnam Pro');
    expect(css).toContain('--ef-topbar-h:');
    expect(css).toContain('--ef-sidebar-w:');
    expect(css).toContain('.ef-btn-primary');
    expect(css).toContain('.ef-btn-secondary');
    expect(css).toContain('.ef-input');
  });

  it('wires shared DocumentExportToolbar across all 5 document editors/views', () => {
    const targets = [
      'src/components/quick-questions/QuickQuestionsEditor.tsx',
      'src/components/lesson-plan/LessonPlanEditor.tsx',
      'src/components/lesson-plan/WeeklyLessonPlanEditor.tsx',
      'src/components/lecture/LectureEditor.tsx',
      'src/components/exam-creator/SmartAssessmentView.tsx',
    ];
    for (const rel of targets) {
      const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
      expect(src, `${rel} must import & render DocumentExportToolbar`).toContain('DocumentExportToolbar');
    }
  });

  it('uses compact desktop heights while preserving 44px mobile touch targets on Sidebar, Topbar, and QuickQuestions', () => {
    const sidebar = fs.readFileSync(path.join(ROOT_DIR, 'src/components/layout/AppSidebar.tsx'), 'utf8');
    expect(sidebar).toContain('lg:w-[228px]');
    expect(sidebar).toContain('min-h-[44px]');
    expect(sidebar).toContain('lg:h-9');

    const topbar = fs.readFileSync(path.join(ROOT_DIR, 'src/components/layout/AppTopbar.tsx'), 'utf8');
    expect(topbar).toContain('h-[52px]');
    expect(topbar).toContain('sm:h-8');
    expect(topbar).toContain('min-h-[44px]');

    const qqView = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/quick-questions/QuickQuestionsView.tsx'),
      'utf8'
    );
    expect(qqView).toContain('Trợ lý hỏi đáp nhanh');
    expect(qqView).not.toContain('Trợ lý AI tạo câu hỏi hỏi đáp nhanh trên lớp');
    expect(qqView).toContain('sm:h-8');
    expect(qqView).toContain('min-h-[44px]');
  });

  it('preserves classroom readability in Presenter Modes (never shrinks presentation typography)', () => {
    const qqPresenter = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/quick-questions/QuickQuestionsPresenterMode.tsx'),
      'utf8'
    );
    expect(qqPresenter).toMatch(/text-(2|3)xl/);

    const lecPresenter = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/lecture/LecturePresenterMode.tsx'),
      'utf8'
    );
    expect(lecPresenter).toMatch(/text-(2|3)xl/);
  });

  it('keeps DocumentExportToolbar keyboard-accessible and semantically structured', () => {
    const toolbar = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/ui/DocumentExportToolbar.tsx'),
      'utf8'
    );
    expect(toolbar).toContain('aria-haspopup="menu"');
    expect(toolbar).toContain('role="menu"');
    expect(toolbar).toContain('role="menuitem"');
    expect(toolbar).toContain('Escape');
  });
});
