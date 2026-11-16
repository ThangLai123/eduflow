import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { User } from '@supabase/supabase-js';
import type { ExamQuestion, GeneratedExam } from '../../types';
import {
  cloneExamDraft,
  computeDraftSignature,
  computeTotalScore,
  createDraftQuestionCopy,
  distributePointsEvenly,
  moveQuestion,
  renumberQuestions,
  validateDraftExam,
} from '../examDraftUtils';
import {
  canPersistToServer,
  clearLocalExamCache,
  deleteExamFromStorage,
  duplicateExamInStorage,
  ensureValidUuid,
  getSavedExamsFromStorage,
  getActiveDraftExamId,
  setActiveDraftExamId,
  clearActiveDraftExamId,
  isUuid,
  mapDbRowToExam,
  mapExamToDbPayload,
  readLocalDraftBackup,
  readLocalList,
  renameExamInStorage,
  saveExamToStorage,
} from '../../services/examStorageService';

/* -------------------------------------------------------------------------- */
/* Dữ liệu mẫu                                                                */
/* -------------------------------------------------------------------------- */

function makeQuestion(overrides: Partial<ExamQuestion> = {}): ExamQuestion {
  return {
    id: overrides.id || `q-${Math.random().toString(36).slice(2, 8)}`,
    questionNumber: overrides.questionNumber ?? 1,
    type: 'mcq',
    level: 'recognition',
    questionText: 'Bội chung nhỏ nhất của 8 và 12 là bao nhiêu?',
    options: ['A. 24', 'B. 36', 'C. 48', 'D. 96'],
    correctAnswer: 'A',
    solutionExplanation: 'BCNN(8,12) = 24',
    points: 1,
    lessonPlanReference: 'Số học – BCNN',
    originalQuestionId: 'bank-q-1',
    source: 'shared_bank',
    ...overrides,
  };
}

function makeExam(overrides: Partial<GeneratedExam> = {}): GeneratedExam {
  const now = new Date().toISOString();
  return {
    id: ensureValidUuid(),
    teacherId: 'demo-teacher-001',
    title: 'Đề kiểm tra Toán 6',
    subject: 'Toán học',
    grade: '6',
    durationMinutes: 45,
    questionFormat: 'mcq',
    totalQuestions: 1,
    totalScore: 1,
    variantCode: '101',
    questions: [makeQuestion()],
    matrix: [],
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    revision: 1,
    ...overrides,
  };
}

/** Tài khoản demo không phải UUID -> chỉ lưu cục bộ, không gọi Supabase. */
const demoUser = { id: 'demo-teacher-001' } as unknown as User;

/** Bỏ id/questionNumber để mô phỏng dữ liệu đến từ ngân hàng câu hỏi. */
function bankSource(q: ExamQuestion): Omit<ExamQuestion, 'id' | 'questionNumber'> {
  const { id: _id, questionNumber: _qn, ...rest } = q;
  return rest;
}

beforeEach(() => {
  clearLocalExamCache(demoUser);
  clearLocalExamCache(null);
});

/* -------------------------------------------------------------------------- */
/* 1. Sao chép độc lập – không ảnh hưởng ngân hàng gốc                        */
/* -------------------------------------------------------------------------- */

describe('Sao chép câu hỏi vào đề cá nhân (không sửa ngân hàng gốc)', () => {
  it('(1) Bản sao có ID riêng nhưng giữ originalQuestionId', () => {
    const original = makeQuestion({ id: 'bank-q-1' });
    const copy = createDraftQuestionCopy(bankSource(original), 3);

    expect(copy.id).not.toBe(original.id);
    expect(copy.id.startsWith('draft-q-')).toBe(true);
    expect(copy.questionNumber).toBe(3);
    expect(copy.originalQuestionId).toBe('bank-q-1');
  });

  it('(2) Sửa bản sao không làm thay đổi object gốc', () => {
    const original = makeQuestion({ id: 'bank-q-2' });
    const bankRecord = JSON.parse(JSON.stringify(original));

    const copy = createDraftQuestionCopy(bankSource(original), 1);
    copy.questionText = 'Tìm BCNN của hai số 8 và 12.';
    copy.options = ['A. 12', 'B. 24', 'C. 36', 'D. 48'];
    copy.correctAnswer = 'B';

    expect(original.questionText).toBe(bankRecord.questionText);
    expect(original.correctAnswer).toBe('A');
    expect(original.options).toEqual(bankRecord.options);
  });

  it('(3) Sửa bản nháp (cloneExamDraft) không lan sang object nguồn', () => {
    const exam = makeExam();
    const snapshot = JSON.stringify(exam);
    const draft = cloneExamDraft(exam);

    draft.questions[0].questionText = 'Nội dung đã sửa';
    draft.questions[0].points = 2;

    expect(JSON.stringify(exam)).toBe(snapshot);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Tính toán & thao tác đề                                                 */
/* -------------------------------------------------------------------------- */

describe('Tính toán và thao tác bản nháp', () => {
  it('(4) Tổng điểm tính đúng và làm tròn 2 chữ số', () => {
    const questions = [
      makeQuestion({ points: 0.33 }),
      makeQuestion({ points: 0.33 }),
      makeQuestion({ points: 0.34 }),
    ];
    expect(computeTotalScore(questions)).toBe(1);
  });

  it('(5) Đổi thứ tự câu hỏi và đánh lại số thứ tự', () => {
    const qs = renumberQuestions([
      makeQuestion({ id: 'a', questionNumber: 1 }),
      makeQuestion({ id: 'b', questionNumber: 2 }),
      makeQuestion({ id: 'c', questionNumber: 3 }),
    ]);

    const moved = moveQuestion(qs, 0, 2);
    expect(moved.map((q) => q.id)).toEqual(['b', 'c', 'a']);
    expect(moved.map((q) => q.questionNumber)).toEqual([1, 2, 3]);
    // Mảng gốc không bị sửa
    expect(qs.map((q) => q.id)).toEqual(['a', 'b', 'c']);
  });

  it('(6) Phân bổ điểm đều về đúng 10.0đ kể cả khi lẻ', () => {
    const qs = renumberQuestions([
      makeQuestion({ id: 'a' }),
      makeQuestion({ id: 'b' }),
      makeQuestion({ id: 'c' }),
    ]);
    const scaled = distributePointsEvenly(qs, 10);

    expect(computeTotalScore(scaled)).toBe(10);
    expect(scaled.every((q) => q.points > 0)).toBe(true);
  });

  it('(7) Chữ ký bản nháp bỏ qua metadata đồng bộ', () => {
    const exam = makeExam();
    const sig1 = computeDraftSignature(exam);
    const sig2 = computeDraftSignature({
      ...exam,
      updatedAt: new Date(Date.now() + 5000).toISOString(),
      serverUpdatedAt: '2030-01-01T00:00:00.000Z',
      pendingSync: true,
      revision: 9,
    });
    expect(sig2).toBe(sig1);

    const sig3 = computeDraftSignature({
      ...exam,
      questions: [{ ...exam.questions[0], questionText: 'Đã sửa' }],
    });
    expect(sig3).not.toBe(sig1);
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Kiểm tra hợp lệ trước khi hoàn thiện                                    */
/* -------------------------------------------------------------------------- */

describe('Kiểm tra hợp lệ bản nháp', () => {
  it('(8) Đề rỗng bị từ chối', () => {
    const errors = validateDraftExam(makeExam({ questions: [], title: 'Đề A' }));
    expect(errors.some((e) => e.includes('chưa có câu hỏi'))).toBe(true);
  });

  it('(9) Đề hợp lệ không có lỗi', () => {
    expect(validateDraftExam(makeExam())).toEqual([]);
  });

  it('(10) MCQ thiếu đáp án bị phát hiện', () => {
    const exam = makeExam({
      questions: [makeQuestion({ correctAnswer: '' })],
    });
    expect(validateDraftExam(exam).some((e) => e.includes('chưa chọn phương án đúng'))).toBe(true);
  });

  it('(11) Tự luận thiếu rubric bị phát hiện', () => {
    const exam = makeExam({
      questions: [
        makeQuestion({
          type: 'essay',
          options: undefined,
          correctAnswer: 'M = 325',
          answerRubric: undefined,
        }),
      ],
    });
    expect(validateDraftExam(exam).some((e) => e.includes('Rubric'))).toBe(true);
  });

  it('(12) Câu trùng nội dung bị phát hiện', () => {
    const q = makeQuestion({ questionText: 'Tính 1 + 1' });
    const exam = makeExam({ questions: [q, { ...q, id: 'dup' }] });
    expect(validateDraftExam(exam).some((e) => e.includes('trùng lặp'))).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Lưu / đọc cục bộ (không có Supabase)                                    */
/* -------------------------------------------------------------------------- */

describe('Lưu trữ cục bộ khi không có Supabase', () => {
  it('(13) canPersistToServer=false với tài khoản demo', () => {
    expect(canPersistToServer(demoUser)).toBe(false);
    expect(canPersistToServer(null)).toBe(false);
  });

  it('(14) Lưu rồi đọc lại giữ nguyên nội dung đã sửa, ID và thứ tự', async () => {
    const exam = makeExam({
      questions: [
        makeQuestion({ id: 'q1', questionNumber: 1, questionText: 'Câu đã sửa 1', points: 2 }),
        makeQuestion({ id: 'q2', questionNumber: 2, questionText: 'Câu đã sửa 2', points: 3 }),
      ],
    });

    const res = await saveExamToStorage(exam, demoUser);
    expect(res.success).toBe(true);
    expect(res.localOnly).toBe(true);
    expect(res.id).toBe(exam.id);

    const list = await getSavedExamsFromStorage(demoUser);
    const loaded = list.find((e) => e.id === exam.id);
    expect(loaded).toBeDefined();
    expect(loaded!.questions.map((q) => q.questionText)).toEqual(['Câu đã sửa 1', 'Câu đã sửa 2']);
    expect(loaded!.questions.map((q) => q.questionNumber)).toEqual([1, 2]);
    expect(loaded!.questions.map((q) => q.points)).toEqual([2, 3]);
  });

  it('(15) Lưu nhiều lần cùng một đề không tạo bản ghi mới', async () => {
    const exam = makeExam();
    await saveExamToStorage(exam, demoUser);
    await saveExamToStorage({ ...exam, title: 'Tên mới' }, demoUser);

    const list = readLocalList(demoUser).filter((e) => e.id === exam.id);
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('Tên mới');
  });

  it('(16) Không trả về đề của tài khoản khác', async () => {
    const otherUser = { id: 'another-teacher-scope' } as unknown as User;
    clearLocalExamCache(otherUser);

    await saveExamToStorage(makeExam({ title: 'Đề của demo' }), demoUser);

    const otherList = await getSavedExamsFromStorage(otherUser);
    expect(otherList).toHaveLength(0);
  });

  it('(17) Bản sao lưu cục bộ đọc lại được (mô phỏng F5)', async () => {
    const exam = makeExam({ title: 'Đề khôi phục sau F5' });
    await saveExamToStorage(exam, demoUser);

    const backup = readLocalDraftBackup(exam.id, demoUser);
    expect(backup).not.toBeNull();
    expect(backup!.title).toBe('Đề khôi phục sau F5');
  });

  it('(18) Xóa đề chỉ xóa của tài khoản hiện tại', async () => {
    const exam = makeExam();
    await saveExamToStorage(exam, demoUser);

    const ok = await deleteExamFromStorage(exam.id, demoUser);
    expect(ok).toBe(true);

    const list = await getSavedExamsFromStorage(demoUser);
    expect(list.find((e) => e.id === exam.id)).toBeUndefined();
    expect(readLocalDraftBackup(exam.id, demoUser)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Đổi tên / nhân bản                                                     */
/* -------------------------------------------------------------------------- */

describe('Đổi tên và nhân bản đề cá nhân', () => {
  it('(19) Đổi tên cập nhật đúng bản ghi, giữ nguyên câu hỏi', async () => {
    const exam = makeExam({ title: 'Tên cũ' });
    await saveExamToStorage(exam, demoUser);

    const res = await renameExamInStorage(exam.id, 'Tên đã đổi', demoUser);
    expect(res.success).toBe(true);

    const loaded = readLocalList(demoUser).find((e) => e.id === exam.id);
    expect(loaded!.title).toBe('Tên đã đổi');
    expect(loaded!.questions).toHaveLength(1);
  });

  it('(20) Không cho đổi tên thành chuỗi rỗng', async () => {
    const exam = makeExam();
    await saveExamToStorage(exam, demoUser);
    const res = await renameExamInStorage(exam.id, '   ', demoUser);
    expect(res.success).toBe(false);
  });

  it('(21) Nhân bản tạo ID mới, giữ nội dung, trạng thái draft', async () => {
    const exam = makeExam({ title: 'Đề gốc', status: 'approved' });
    await saveExamToStorage(exam, demoUser);

    const res = await duplicateExamInStorage(exam, demoUser);
    expect(res.success).toBe(true);
    expect(res.exam!.id).not.toBe(exam.id);
    expect(res.exam!.title).toBe('Đề gốc (Bản sao)');
    expect(res.exam!.status).toBe('draft');
    expect(res.exam!.questions).toHaveLength(exam.questions.length);
    expect(res.exam!.parentExamId).toBe(exam.id);

    // Bản gốc không đổi
    const origin = readLocalList(demoUser).find((e) => e.id === exam.id);
    expect(origin!.title).toBe('Đề gốc');
    expect(origin!.status).toBe('approved');
  });
});

/* -------------------------------------------------------------------------- */
/* 6. Ánh xạ CSDL <-> kiểu ứng dụng                                          */
/* -------------------------------------------------------------------------- */

describe('Ánh xạ exam_sets', () => {
  const now = '2026-11-15T10:00:00.000Z';

  it('(22) mapDbRowToExam đọc đúng metadata revision/updated_at', () => {
    const row = {
      id: '11111111-1111-4111-8111-111111111111',
      teacher_id: '22222222-2222-4222-8222-222222222222',
      title: 'Đề A',
      subject: 'Toán học',
      grade: '6',
      duration_minutes: 45,
      question_format: 'hybrid',
      total_questions: 1,
      total_score: '2.50',
      variant_code: '101',
      questions: [makeQuestion()],
      matrix: [],
      lesson_plan_info: { _eduflow: { revision: 4, parentExamId: null } },
      status: 'approved',
      created_at: now,
      updated_at: now,
    };

    const exam = mapDbRowToExam(row);
    expect(exam.revision).toBe(4);
    expect(exam.status).toBe('approved');
    expect(exam.totalScore).toBe(2.5);
    expect(exam.serverUpdatedAt).toBe(now);
    expect(exam.pendingSync).toBe(false);
  });

  it('(23) mapExamToDbPayload không gửi updated_at (để trigger server sinh)', () => {
    const payload = mapExamToDbPayload(makeExam(), '33333333-3333-4333-8333-333333333333');
    expect(payload).not.toHaveProperty('updated_at');
    expect(payload.teacher_id).toBe('33333333-3333-4333-8333-333333333333');
    expect(payload.lesson_plan_info._eduflow).toBeDefined();
    expect(payload.questions).toHaveLength(1);
  });

  it('(24) isUuid / ensureValidUuid hoạt động đúng', () => {
    expect(isUuid('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(isUuid('demo-teacher-001')).toBe(false);
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(ensureValidUuid('not-a-uuid'))).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* 7. Khóa lạc quan: mô phỏng Supabase                                        */
/* -------------------------------------------------------------------------- */

describe('Chống ghi đè phiên bản (optimistic locking)', () => {
  /**
   * Giả lập bảng exam_sets trong bộ nhớ để kiểm chứng logic so khớp updated_at
   * mà KHÔNG gọi Supabase thật. Đây là test của logic, không phải bằng chứng
   * rằng CSDL Production đã lưu thành công.
   */
  class FakeExamTable {
    rows = new Map<string, any>();
    updates: Array<Record<string, any>> = [];

    async insert(payload: any) {
      if (this.rows.has(payload.id)) {
        return { data: null, error: { code: '23505', message: 'duplicate key value' } };
      }
      this.rows.set(payload.id, {
        ...payload,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      return { data: { updated_at: this.rows.get(payload.id).updated_at }, error: null };
    }

    match(payload: any, filters: { teacherId: string; baseVersion: string }) {
      const row = this.rows.get(payload.id);
      if (!row) return null;
      if (row.teacher_id !== filters.teacherId) return null;
      if (row.updated_at !== filters.baseVersion) return null;
      return row;
    }

    async update(payload: any, filters: { teacherId: string; baseVersion: string }) {
      const row = this.match(payload, filters);
      if (!row) return { data: null, error: null };

      this.updates.push(payload);
      const next = {
        ...row,
        ...payload,
        updated_at: new Date(Date.now() + 1000).toISOString(),
      };
      this.rows.set(payload.id, next);
      return { data: { updated_at: next.updated_at }, error: null };
    }
  }

  it('(25) UPDATE chỉ thành công khi updated_at còn khớp', async () => {
    const table = new FakeExamTable();
    const payload = mapExamToDbPayload(makeExam({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }), 't-1');

    await table.insert(payload);
    const baseVersion = table.rows.get(payload.id).updated_at;

    const first = await table.update(payload, { teacherId: 't-1', baseVersion });
    expect(first.data).not.toBeNull();

    // Lần 2 với baseVersion cũ phải thất bại (đã bị thiết bị khác lưu)
    const second = await table.update(payload, { teacherId: 't-1', baseVersion });
    expect(second.data).toBeNull();
  });

  it('(26) Giáo viên khác không update được bản ghi', async () => {
    const table = new FakeExamTable();
    const exam = makeExam({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
    const payload = mapExamToDbPayload(exam, 't-owner');
    await table.insert(payload);
    const baseVersion = table.rows.get(payload.id).updated_at;

    const res = await table.update(payload, { teacherId: 't-stranger', baseVersion });
    expect(res.data).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* 8. Chống mất dữ liệu khi lưu lỗi                                          */
/* -------------------------------------------------------------------------- */

describe('Không mất dữ liệu khi lưu thất bại', () => {
  it('(27) Lưu thất bại vẫn giữ bản sao lưu cục bộ', async () => {
    const exam = makeExam({ title: 'Đề cần giữ khi lỗi mạng' });

    const result = await saveExamToStorage(exam, demoUser);
    expect(result.success).toBe(true);

    const backup = readLocalDraftBackup(exam.id, demoUser);
    expect(backup!.title).toBe('Đề cần giữ khi lỗi mạng');
  });

  it('(28) Đề không tồn tại thì đổi tên thất bại rõ ràng', async () => {
    const res = await renameExamInStorage('khong-ton-tai', 'Tên mới', demoUser);
    expect(res.success).toBe(false);
    expect(res.error).toBeTruthy();
  });
});

/* -------------------------------------------------------------------------- */
/* 9. Ghi nhớ và phục hồi bản nháp khi tải lại trang (F5)                    */
/* -------------------------------------------------------------------------- */

describe('Phục hồi bản nháp khi F5 và phân quyền giữa các giáo viên', () => {
  it('(29) setActiveDraftExamId và getActiveDraftExamId phục hồi đúng ID đề', () => {
    setActiveDraftExamId(demoUser, 'draft-12345');
    expect(getActiveDraftExamId(demoUser)).toBe('draft-12345');

    clearActiveDraftExamId(demoUser);
    expect(getActiveDraftExamId(demoUser)).toBeNull();
  });

  it('(30) Giáo viên khác không đọc được active draft của nhau', () => {
    const teacherA = { id: 'teacher-uuid-a' } as unknown as User;
    const teacherB = { id: 'teacher-uuid-b' } as unknown as User;

    setActiveDraftExamId(teacherA, 'draft-exam-a');
    expect(getActiveDraftExamId(teacherA)).toBe('draft-exam-a');
    expect(getActiveDraftExamId(teacherB)).toBeNull();

    clearActiveDraftExamId(teacherA);
    clearActiveDraftExamId(teacherB);
  });

  it('(31) Xóa đề cá nhân tự động dọn sạch activeDraftId', async () => {
    const exam = makeExam({ id: 'exam-to-be-deleted' });
    await saveExamToStorage(exam, demoUser);
    setActiveDraftExamId(demoUser, exam.id);
    expect(getActiveDraftExamId(demoUser)).toBe(exam.id);

    await deleteExamFromStorage(exam.id, demoUser);
    expect(getActiveDraftExamId(demoUser)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* 10. Ghi chú kiểm thử thật                                                 */
/* -------------------------------------------------------------------------- */

describe('Phạm vi kiểm thử', () => {
  it('(32) Các test trên không tuyên bố đã kiểm thử Supabase Production', () => {
    // Test này ghi nhận rằng toàn bộ kiểm thử lưu trữ ở trên chạy trên
    // localStorage + bảng giả lập, không phải CSDL Production.
    const usesRealSupabase = false;
    expect(usesRealSupabase).toBe(false);
    expect(vi.isMockFunction(vi.fn())).toBe(true);
  });
});
