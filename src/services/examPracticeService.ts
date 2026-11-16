import type { PracticeExamItem, ExamPracticeType, ExamQuestion, EducationLevel, AttachedExamFile } from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isExamMatchingEducationLevel, isExamMatchingTeacherProfile } from '../utils/educationLevelHelper';

const PRACTICE_EXAMS_STORAGE_KEY = 'eduflow_practice_exams_data';
const TEACHER_EXAMS_STORAGE_KEY = 'eduflow_teacher_uploaded_exams';

const inMemoryStore: Record<string, string> = {};

function getStorageItem(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch (_e) {}
  return inMemoryStore[key] || null;
}

function setStorageItem(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
      return;
    }
  } catch (_e) {}
  inMemoryStore[key] = value;
}

/**
 * Chuẩn hóa kiểu kỳ thi từ chuỗi Supabase sang ExamPracticeType
 */
export function normalizeExamType(raw?: string | null): ExamPracticeType {
  if (!raw) return 'final';
  const lower = raw.toLowerCase().trim();
  if (lower === '15min' || lower.includes('15p') || lower.includes('15_min') || lower.includes('15 phút')) return '15min';
  if (
    lower === 'midterm' || 
    lower.includes('mid_term') || 
    lower.includes('giữa kỳ') || 
    lower.includes('giữa') || 
    lower.includes('giua_ky') || 
    lower.includes('giua') || 
    lower === 'mid_term_1' || 
    lower === 'mid_term_2'
  ) return 'midterm';
  if (
    lower === 'final' || 
    lower.includes('final') || 
    lower.includes('cuối kỳ') || 
    lower.includes('cuối') || 
    lower.includes('cuoi_ky') || 
    lower.includes('cuoi') || 
    lower === 'final_1' || 
    lower === 'final_2'
  ) return 'final';
  if (lower === 'tuyensinh10' || lower.includes('tuyensinh') || lower.includes('tuyển sinh') || lower.includes('tuyen_sinh')) return 'tuyensinh10';
  if (lower === 'totnghiepthpt' || lower.includes('totnghiep') || lower.includes('tốt nghiệp') || lower.includes('tot_nghiep')) return 'totnghiepthpt';
  return 'topic';
}

// Kho đề thi mẫu tham khảo EduFlow (Dữ liệu tĩnh để tham khảo / kiểm thử ngoại tuyến)
export const DEFAULT_CURATED_EXAMS: PracticeExamItem[] = [
  // 1. CHUYÊN MỤC LỚP 9: ĐỀ TUYỂN SINH VÀO LỚP 10
  {
    id: 'ts10-toan-hanoi-2026',
    paperCode: 'TS10-TOAN-HN-2026',
    title: 'Đề thi thử Tuyển sinh vào Lớp 10 môn Toán năm học 2025-2026 – Sở GD&ĐT Hà Nội',
    subject: 'Toán học',
    grade: '9',
    schoolYear: '2025-2026',
    examType: 'tuyensinh10',
    durationMinutes: 120,
    totalQuestions: 5,
    totalScore: 10.0,
    province: 'Hà Nội',
    examYear: 2026,
    description: 'Bám sát định dạng cấu trúc đề thi tuyển sinh vào 10 mới của Sở GD&ĐT Hà Nội: Rút gọn biểu thức, Hệ phương trình, Toán thực tế, Hình học phẳng và Bất đẳng thức cực trị.',
    source: 'Sở GD&ĐT Hà Nội (Đề mẫu)',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    contentSnippet: 'Bài 1 (2.0 điểm): Cho hai biểu thức A và B... Bài 2 (2.0 điểm): Giải bài toán bằng cách lập phương trình... Bài 3 (2.5 điểm): Hệ phương trình và hàm số bậc nhất... Bài 4 (3.0 điểm): Cho tam giác nhọn ABC nội tiếp đường tròn...',
    questions: [
      {
        id: 'q-ts10-01',
        questionNumber: 1,
        type: 'essay',
        level: 'understanding',
        questionText: 'Cho biểu thức A = (x + 3) / (√x - 2) và B = (√x / (√x + 2)) + (4√x / (x - 4)). Rút gọn B và tìm các giá trị nguyên của x để P = B/A đạt giá trị nguyên.',
        correctAnswer: 'B = √x / (√x - 2); x ∈ {0, 1, 9}',
        solutionExplanation: 'Quy đồng mẫu thức chung (√x - 2)(√x + 2). Sau khi rút gọn ta được B = √x / (√x - 2). Suy ra P = √x / (x + 3). Biện luận tìm giá trị nguyên.',
        answerRubric: {
          totalPoints: 2.0,
          criteria: [
            { description: 'Quy đồng và rút gọn đúng biểu thức B', maxPoints: 1.0 },
            { description: 'Lập biểu thức P = B/A', maxPoints: 0.5 },
            { description: 'Tìm đúng các giá trị nguyên của x', maxPoints: 0.5 }
          ]
        },
        points: 2.0,
        lessonPlanReference: 'Đại số 9 – Biến đổi đơn giản biểu thức chứa căn bậc hai'
      },
      {
        id: 'q-ts10-02',
        questionNumber: 2,
        type: 'essay',
        level: 'application',
        questionText: 'Hai tổ công nhân cùng làm chung một công việc trong 12 giờ thì hoàn thành. Nếu tổ một làm một mình trong 4 giờ rồi tổ hai làm tiếp trong 7 giờ thì cả hai tổ hoàn thành được 50% công việc. Hỏi mỗi tổ làm một mình thì sau bao lâu xong công việc?',
        correctAnswer: 'Tổ 1: 20 giờ; Tổ 2: 30 giờ',
        solutionExplanation: 'Gọi thời gian tổ một làm một mình xong việc là x (giờ), tổ hai là y (giờ) (x, y > 12). Lập hệ phương trình: 1/x + 1/y = 1/12 và 4/x + 7/y = 1/2. Giải hệ tìm được x = 20, y = 30.',
        answerRubric: {
          totalPoints: 2.0,
          criteria: [
            { description: 'Đặt ẩn và điều kiện chính xác', maxPoints: 0.25 },
            { description: 'Lập phương trình thứ nhất và thứ hai', maxPoints: 0.75 },
            { description: 'Giải hệ phương trình và kết luận', maxPoints: 1.0 }
          ]
        },
        points: 2.0,
        lessonPlanReference: 'Đại số 9 – Giải bài toán bằng cách lập hệ phương trình'
      }
    ],
    createdAt: '2026-10-20T10:00:00Z'
  },
  {
    id: 'ts10-van-tphcm-2026',
    paperCode: 'TS10-VAN-HCM-2026',
    title: 'Đề khảo sát Tuyển sinh lớp 10 môn Ngữ văn – Cấu trúc mới Sở GD&ĐT TP.HCM',
    subject: 'Ngữ văn',
    grade: '9',
    schoolYear: '2025-2026',
    examType: 'tuyensinh10',
    durationMinutes: 120,
    totalQuestions: 3,
    totalScore: 10.0,
    province: 'TP.HCM',
    examYear: 2026,
    description: 'Cấu trúc 3 phần chuẩn GDPT 2018: Phần I Đọc hiểu văn bản thông tin/nghị luận (3.0đ); Phần II Nghị luận xã hội về tinh thần tự học (3.0đ); Phần III Nghị luận văn học (4.0đ).',
    source: 'Sở GD&ĐT TP.HCM (Đề mẫu)',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    contentSnippet: 'Phần I (3.0 điểm): Đọc ngữ liệu về sự kiên định trong kỷ nguyên số... Phần II (3.0 điểm): Viết đoạn văn nghị luận khoảng 200 chữ... Phần III (4.0 điểm): Cảm nhận vẻ đẹp tâm hồn người lính...',
    createdAt: '2026-10-18T14:30:00Z'
  },

  // 2. CHUYÊN MỤC LỚP 12: ĐỀ TỐT NGHIỆP THPT CHUẨN CẤU TRÚC MỚI BỘ GD&ĐT
  {
    id: 'thpt-toan-bocau-2026',
    paperCode: 'TNTHPT-TOAN-2026',
    title: 'Đề tham khảo Tốt nghiệp THPT 2026 môn Toán – Cấu trúc mới Bộ GD&ĐT',
    subject: 'Toán học',
    grade: '12',
    schoolYear: '2025-2026',
    examType: 'totnghiepthpt',
    durationMinutes: 90,
    totalQuestions: 22,
    totalScore: 10.0,
    province: 'Bộ GD&ĐT',
    examYear: 2026,
    variantCode: '101',
    description: 'Định dạng chuẩn cấu trúc đề thi tốt nghiệp THPT từ năm 2025: Phần 1 (12 câu trắc nghiệm 4 lựa chọn, 3.0đ); Phần 2 (4 câu trắc nghiệm Đúng/Sai đa ý, 4.0đ); Phần 3 (6 câu trả lời ngắn, 3.0đ).',
    source: 'Bộ GD&ĐT (Đề tham khảo)',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    contentSnippet: 'Phần I: 12 câu trắc nghiệm nhiều lựa chọn... Phần II: 4 câu đúng/sai (mỗi câu gồm 4 ý a, b, c, d)... Phần III: 6 câu trắc nghiệm trả lời ngắn dạng điền kết quả số...',
    questions: [
      {
        id: 'q-thpt-01',
        questionNumber: 1,
        type: 'mcq',
        level: 'recognition',
        questionText: 'Cho hàm số y = f(x) có bảng biến thiên trên đoạn [-3; 3]. Giá trị cực tiểu của hàm số đã cho bằng bao nhiêu?',
        options: ['A. -2', 'B. 1', 'C. 3', 'D. 0'],
        correctAnswer: 'A',
        solutionExplanation: 'Dựa vào bảng biến thiên, tại điểm x = 1 hàm số đạt cực tiểu và giá trị cực tiểu y_CT = -2.',
        points: 0.25,
        lessonPlanReference: 'Giải tích 12 – Cực trị của hàm số'
      },
      {
        id: 'q-thpt-02',
        questionNumber: 2,
        type: 'true_false',
        level: 'application',
        questionText: 'Trong không gian Oxyz, cho mặt cầu (S): x² + y² + z² - 2x + 4y - 6z + 5 = 0 và mặt phẳng (P): 2x - 2y + z + 1 = 0.',
        subQuestions: [
          { id: 'sub-1', statement: 'Mặt cầu (S) có tâm I(1; -2; 3) và bán kính R = 3.', correctAnswer: 'Đúng', points: 0.1 },
          { id: 'sub-2', statement: 'Khoảng cách từ tâm I đến mặt phẳng (P) bằng 4.', correctAnswer: 'Đúng', points: 0.25 },
          { id: 'sub-3', statement: 'Mặt phẳng (P) cắt mặt cầu (S) theo giao tuyến là một đường tròn.', correctAnswer: 'Sai', points: 0.25 },
          { id: 'sub-4', statement: 'Mặt phẳng tiếp xúc với mặt cầu (S) và song song với (P) có phương trình 2x - 2y + z - 2 = 0.', correctAnswer: 'Sai', points: 0.4 }
        ],
        correctAnswer: 'a-Đúng, b-Đúng, c-Sai, d-Sai',
        solutionExplanation: 'Tâm I(1; -2; 3), R = √(1 + 4 + 9 - 5) = 3. d(I, P) = |2(1) - 2(-2) + 3 + 1| / √(4 + 4 + 1) = 12 / 3 = 4. Vì d > R nên (P) không cắt (S).',
        points: 1.0,
        lessonPlanReference: 'Hình học 12 – Phương trình mặt cầu trong không gian Oxyz'
      }
    ],
    createdAt: '2026-10-22T08:30:00Z'
  },
  {
    id: 'thpt-vatli-chuyen-2026',
    paperCode: 'TNTHPT-VATLI-2026',
    title: 'Đề thi thử Tốt nghiệp THPT môn Vật lí – Chuyên ĐH Sư Phạm Hà Nội',
    subject: 'Khoa học tự nhiên (Lý - Hóa - Sinh)',
    grade: '12',
    schoolYear: '2025-2026',
    examType: 'totnghiepthpt',
    durationMinutes: 50,
    totalQuestions: 28,
    totalScore: 10.0,
    province: 'Hà Nội',
    examYear: 2026,
    variantCode: '204',
    description: 'Đề thi bám sát chương trình GDPT 2018 với các câu hỏi thực tế về Nhiệt học, Khí lí tưởng, Từ trường và Vật lí hạt nhân.',
    source: 'Trường THPT Chuyên ĐH Sư Phạm',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    contentSnippet: 'Phần 1: 18 câu trắc nghiệm nhiều lựa chọn... Phần 2: 4 câu đúng/sai... Phần 3: 6 câu điền giá trị số thực tế...',
    createdAt: '2026-10-24T11:00:00Z'
  },

  // 3. ĐỀ KIỂM TRA ĐỊNH KỲ THCS & THPT (LỚP 6, 7, 8, 10, 11)
  {
    id: 'exam-6-toan-giuaky1',
    paperCode: 'DE-TOAN6-GK1-KNTT',
    title: 'Đề kiểm tra Giữa học kỳ 1 Toán 6 – Bộ sách Kết Nối Tri Thức',
    subject: 'Toán học',
    grade: '6',
    schoolYear: '2025-2026',
    examType: 'midterm',
    durationMinutes: 60,
    totalQuestions: 15,
    totalScore: 10.0,
    description: 'Cấu trúc 70% Trắc nghiệm khách quan + 30% Tự luận: Tập hợp các số tự nhiên, Dấu hiệu chia hết, Số nguyên tố và Hình học phẳng (Hình vuông, Tam giác đều, Lục giác đều).',
    source: 'Hệ thống Ngân hàng Đề EduFlow',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    textbook: 'Kết nối tri thức',
    contentSnippet: 'Phần I (7.0 điểm): 14 câu trắc nghiệm 4 lựa chọn... Phần II (3.0 điểm): 3 câu tự luận tính toán hợp lý và bài toán thực tế...',
    createdAt: '2026-10-15T09:00:00Z'
  },
  {
    id: 'exam-7-khtn-15p',
    paperCode: 'DE-KHTN7-15P',
    title: 'Đề kiểm tra 15 phút KHTN 7 – Chủ đề: Tốc độ chuyển động',
    subject: 'Khoa học tự nhiên (Lý - Hóa - Sinh)',
    grade: '7',
    schoolYear: '2025-2026',
    examType: '15min',
    durationMinutes: 15,
    totalQuestions: 10,
    totalScore: 10.0,
    description: 'Kiểm tra nhanh công thức v = s / t, chuyển đổi đơn vị km/h sang m/s và đọc đồ thị quãng đường - thời gian.',
    source: 'Tổ bộ môn KHTN',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: false,
    curriculumStandard: 'GDPT 2018',
    contentSnippet: '10 câu trắc nghiệm khách quan đo tốc độ chuyển động bằng đồng hồ bấm giây và cổng quang điện...',
    createdAt: '2026-10-19T15:00:00Z'
  },
  {
    id: 'exam-8-toan-cuoiky1',
    paperCode: 'DE-TOAN8-CK1-DN',
    title: 'Đề kiểm tra Cuối học kỳ 1 Toán 8 – Chuẩn ma trận 4 mức độ',
    subject: 'Toán học',
    grade: '8',
    schoolYear: '2025-2026',
    examType: 'final',
    durationMinutes: 90,
    totalQuestions: 20,
    totalScore: 10.0,
    description: 'Hằng đẳng thức đáng nhớ, Phân thức đại số, Định lí Pythagore và Tứ giác (Hình thang cân, Hình bình hành, Hình thoi, Hình chữ nhật, Hình vuông).',
    source: 'Sở GD&ĐT Đà Nẵng',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    contentSnippet: 'Ma trận: Nhận biết 40%, Thông hiểu 30%, Vận dụng 20%, Vận dụng cao 10%...',
    createdAt: '2026-10-21T13:00:00Z'
  },

  // 4. ĐỀ KIỂM TRA ĐỊNH KỲ TIỂU HỌC (LỚP 1–5)
  {
    id: 'exam-4-toan-giuaky2',
    paperCode: 'DE-TOAN4-GK2-CTST',
    title: 'Đề kiểm tra Giữa học kỳ 2 Toán 4 – Bộ sách Chân Trời Sáng Tạo',
    subject: 'Toán học',
    grade: '4',
    schoolYear: '2025-2026',
    examType: 'midterm',
    durationMinutes: 40,
    totalQuestions: 10,
    totalScore: 10.0,
    description: 'Phân số và các phép tính với phân số, Rút gọn phân số, Quy đồng mẫu số và Hình học phẳng (Hình bình hành, Hình thoi).',
    source: 'Tổ chuyên môn Tiểu học EduFlow',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    textbook: 'Chân trời sáng tạo',
    contentSnippet: 'Phần 1 (4.0 điểm): 6 câu trắc nghiệm nhận biết phân số... Phần 2 (6.0 điểm): Phép cộng trừ phân số và bài toán đố thực tế...',
    createdAt: '2026-10-22T09:00:00Z'
  },
  {
    id: 'exam-5-tiengviet-cuoiky1',
    paperCode: 'DE-TV5-CK1-HN',
    title: 'Đề kiểm tra Cuối học kỳ 1 Tiếng Việt 5 – Cấu trúc mới GDPT 2018',
    subject: 'Tiếng Việt',
    grade: '5',
    schoolYear: '2025-2026',
    examType: 'final',
    durationMinutes: 45,
    totalQuestions: 8,
    totalScore: 10.0,
    description: 'Đọc hiểu văn bản truyện cảm động về tình bạn tuổi thơ, Luyện từ và câu (Từ đồng nghĩa, từ trái nghĩa) và Viết đoạn văn tả người thân.',
    source: 'Sở GD&ĐT Hà Nội (Khối Tiểu học)',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    contentSnippet: 'A. Đọc hiểu (5.0 điểm): Đọc văn bản "Hạt gạo làng ta" và trả lời câu hỏi... B. Viết (5.0 điểm): Tả một người bạn thân thiết...',
    createdAt: '2026-10-23T14:00:00Z'
  },

  // 5. ĐỀ KIỂM TRA ĐỊNH KỲ THPT (LỚP 10 & 11)
  {
    id: 'exam-10-toan-cuoiky1',
    paperCode: 'DE-TOAN10-CK1-CVA',
    title: 'Đề kiểm tra Cuối học kỳ 1 Toán 10 – Bộ sách Kết Nối Tri Thức',
    subject: 'Toán học',
    grade: '10',
    schoolYear: '2025-2026',
    examType: 'final',
    durationMinutes: 90,
    totalQuestions: 22,
    totalScore: 10.0,
    description: 'Mệnh đề và tập hợp, Bất phương trình bậc nhất hai ẩn, Hệ thức lượng trong tam giác, Vectơ và Hệ phương pháp tọa độ phẳng.',
    source: 'Trường THPT Chu Văn An',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    textbook: 'Kết nối tri thức',
    contentSnippet: 'Phần I: 12 câu trắc nghiệm nhiều lựa chọn... Phần II: 4 câu đúng sai... Phần III: 6 câu điền đáp số ngắn...',
    createdAt: '2026-10-25T10:00:00Z'
  },
  {
    id: 'exam-11-vatli-giuaky1',
    paperCode: 'DE-VATLI11-GK1-CD',
    title: 'Đề kiểm tra Giữa học kỳ 1 Vật lí 11 – Bộ sách Cánh Diều',
    subject: 'Khoa học tự nhiên (Lý - Hóa - Sinh)',
    grade: '11',
    schoolYear: '2025-2026',
    examType: 'midterm',
    durationMinutes: 45,
    totalQuestions: 20,
    totalScore: 10.0,
    description: 'Dao động cơ học: Dao động điều hòa, Phương trình li độ - vận tốc - gia tốc, Con lắc lò xo và Con lắc đơn.',
    source: 'Tổ bộ môn Vật lí THPT',
    isDemoSample: true,
    isFromSupabase: false,
    isUploadedByTeacher: false,
    hasAnswerKey: true,
    hasRubric: true,
    curriculumStandard: 'GDPT 2018',
    textbook: 'Cánh Diều',
    contentSnippet: 'Bám sát ma trận năng lực Vật lí 11 theo Thông tư 22 và định hướng GDPT 2018...',
    createdAt: '2026-10-26T16:00:00Z'
  }
];

/**
 * Lấy danh sách đề thi do giáo viên tự tải lên (lưu trong LocalStorage)
 */
export function getTeacherUploadedExams(educationLevel?: EducationLevel | null): PracticeExamItem[] {
  let list: PracticeExamItem[] = [];
  try {
    const raw = getStorageItem(TEACHER_EXAMS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = parsed.map(e => ({ ...e, isUploadedByTeacher: true }));
      }
    }
  } catch (_e) {
    list = [];
  }

  // Khả năng tương thích ngược: kiểm tra thêm kho cũ
  try {
    const legacyRaw = getStorageItem(PRACTICE_EXAMS_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (Array.isArray(legacyParsed)) {
        const legacyTeacherExams = legacyParsed.filter((e: any) => e.isUploadedByTeacher && !list.some(l => l.id === e.id));
        list = [...list, ...legacyTeacherExams];
      }
    }
  } catch (_e) {}

  if (!educationLevel) return list;
  return list.filter(e => isExamMatchingEducationLevel(e, educationLevel));
}

/**
 * Lấy danh sách đề mẫu tĩnh dùng để demo / kiểm thử
 */
export function getCuratedSampleExams(
  educationLevel?: EducationLevel | null,
  teacherSubject?: string | null
): PracticeExamItem[] {
  if (!educationLevel) return DEFAULT_CURATED_EXAMS;
  return DEFAULT_CURATED_EXAMS.filter(e => isExamMatchingTeacherProfile(e, educationLevel, teacherSubject));
}

/**
 * Lấy danh sách đề thi từ bộ nhớ cục bộ (hỗ trợ tương thích ngược cho OverviewDashboard)
 */
export function getPracticeExams(
  educationLevel?: EducationLevel | null,
  teacherSubject?: string | null
): PracticeExamItem[] {
  const teacherExams = getTeacherUploadedExams(educationLevel);
  const sampleExams = getCuratedSampleExams(educationLevel, teacherSubject);
  return [...teacherExams, ...sampleExams];
}

/**
 * Giáo viên tải lên file đề thi PDF/DOCX kèm đáp án và hướng dẫn chấm
 */
export function uploadTeacherExam(params: {
  title: string;
  subject: string;
  grade: string;
  schoolYear: string;
  examType: ExamPracticeType;
  durationMinutes: number;
  description: string;
  fileName: string;
  answerKeyContent?: string;
  rubricContent?: string;
  questions?: ExamQuestion[];
}): PracticeExamItem {
  const currentTeacherList = getTeacherUploadedExams();
  const newExam: PracticeExamItem = {
    id: `teacher-exam-${Date.now()}`,
    title: params.title,
    subject: params.subject,
    grade: params.grade,
    schoolYear: params.schoolYear || '2025-2026',
    examType: params.examType,
    durationMinutes: params.durationMinutes || 45,
    totalQuestions: params.questions?.length || 10,
    totalScore: 10.0,
    description: params.description || `Đề thi do giáo viên tải lên: ${params.fileName}`,
    source: 'Tài liệu giáo viên tải lên',
    isUploadedByTeacher: true,
    isFromSupabase: false,
    isDemoSample: false,
    uploadedFileName: params.fileName,
    hasAnswerKey: !!params.answerKeyContent,
    hasRubric: !!params.rubricContent,
    contentSnippet: params.answerKeyContent || 'Đề thi đã sẵn sàng xem trước và xuất bản.',
    questions: params.questions || [],
    createdAt: new Date().toISOString()
  };

  currentTeacherList.unshift(newExam);
  setStorageItem(TEACHER_EXAMS_STORAGE_KEY, JSON.stringify(currentTeacherList));

  // Cập nhật key cũ để đồng bộ backward compatibility
  try {
    const rawLegacy = getStorageItem(PRACTICE_EXAMS_STORAGE_KEY);
    const legacyList = rawLegacy ? JSON.parse(rawLegacy) : [];
    if (Array.isArray(legacyList)) {
      legacyList.unshift(newExam);
      setStorageItem(PRACTICE_EXAMS_STORAGE_KEY, JSON.stringify(legacyList));
    }
  } catch (_e) {}

  return newExam;
}

/**
 * Xóa một đề thi đã tải lên của giáo viên
 */
export function deletePracticeExam(examId: string): void {
  const currentList = getTeacherUploadedExams();
  const filtered = currentList.filter(e => e.id !== examId);
  setStorageItem(TEACHER_EXAMS_STORAGE_KEY, JSON.stringify(filtered));

  try {
    const legacyRaw = getStorageItem(PRACTICE_EXAMS_STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (Array.isArray(parsed)) {
        setStorageItem(PRACTICE_EXAMS_STORAGE_KEY, JSON.stringify(parsed.filter((e: any) => e.id !== examId)));
      }
    }
  } catch (_e) {}
}

/**
 * Truy vấn ngân hàng đề thi thật từ Supabase Production (bảng public.exam_papers kết nối public.exam_paper_files)
 * TUÂN THỦ NGHIÊM NGẶT:
 * 1. Chỉ lấy đề đã duyệt status = 'approved', is_shared = true, is_active = true.
 * 2. Tự động lọc theo cấp học educationLevel (Tiểu học: 1-5; THCS: 6-9 + Tuyển sinh 10; THPT: 10-12 + Tốt nghiệp THPT).
 * 3. Tuyệt đối KHÔNG giả lập dữ liệu mẫu khi Supabase trả về 0 kết quả.
 */
export async function fetchPublishedExamsFromSupabase(
  educationLevel?: EducationLevel | null,
  teacherSubject?: string | null
): Promise<{ exams: PracticeExamItem[]; error: string | null }> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      exams: [],
      error: 'Hệ thống chưa kết nối cơ sở dữ liệu Supabase.'
    };
  }

  try {
    const { data, error } = await supabase
      .from('exam_papers')
      .select(`
        id,
        paper_code,
        title,
        grade,
        education_level,
        subject,
        exam_type,
        semester,
        school_year,
        exam_year,
        province,
        organization,
        duration_minutes,
        total_points,
        structure_type,
        total_questions,
        curriculum_standard,
        textbook,
        source,
        source_url,
        source_type,
        sharing_rights,
        status,
        is_verified,
        is_shared,
        is_active,
        has_answer_key,
        has_rubric,
        metadata,
        created_at,
        updated_at,
        exam_paper_files (
          id,
          paper_id,
          file_type,
          test_code,
          file_name,
          storage_path,
          storage_bucket,
          file_format,
          file_size_bytes,
          sha256_hash,
          is_primary,
          created_at
        )
      `)
      .eq('is_shared', true)
      .eq('status', 'approved')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[ExamPracticeService] Lỗi khi truy vấn exam_papers từ Supabase:', error);
      return { exams: [], error: error.message };
    }

    if (!Array.isArray(data)) {
      return { exams: [], error: null };
    }

    const mappedExams: PracticeExamItem[] = data.map((d: any) => {
      const files: AttachedExamFile[] = Array.isArray(d.exam_paper_files)
        ? d.exam_paper_files.map((f: any) => ({
            id: f.id,
            paperId: f.paper_id,
            fileType: f.file_type || 'exam_paper',
            testCode: f.test_code,
            fileName: f.file_name,
            storagePath: f.storage_path,
            storageBucket: f.storage_bucket || 'eduflow-exam-vault',
            fileFormat: f.file_format || 'pdf',
            fileSizeBytes: f.file_size_bytes,
            isPrimary: !!f.is_primary
          }))
        : [];

      const primaryFile = files.find(f => f.isPrimary) || files[0];
      const normalizedExamType = normalizeExamType(d.exam_type);

      const hasAnswerKey = Boolean(
        d.has_answer_key ||
        files.some(f => f.fileType === 'answer_key')
      );
      const hasRubric = Boolean(
        d.has_rubric ||
        files.some(f => f.fileType === 'rubric')
      );

      return {
        id: d.id,
        paperCode: d.paper_code || undefined,
        title: d.title || 'Đề thi chính thức',
        subject: d.subject || 'Tổng hợp',
        grade: String(d.grade || '1'),
        educationLevel: d.education_level || undefined,
        schoolYear: d.school_year || (d.exam_year ? `${d.exam_year}-${d.exam_year + 1}` : '2025-2026'),
        examType: normalizedExamType,
        durationMinutes: d.duration_minutes || 60,
        totalQuestions: d.total_questions || 0,
        totalScore: Number(d.total_points || 10),
        description: d.metadata?.description || `Đề thi chính thức được phát hành: ${d.title}`,
        source: d.organization || d.source || 'Ngân hàng EduFlow',
        isUploadedByTeacher: false,
        isFromSupabase: true,
        isDemoSample: false,
        hasAnswerKey,
        hasRubric,
        province: d.province || undefined,
        examYear: d.exam_year || undefined,
        variantCode: d.paper_code || undefined,
        curriculumStandard: d.curriculum_standard || 'GDPT 2018',
        textbook: d.textbook || undefined,
        contentSnippet: `Mã đề: ${d.paper_code || '---'}. Tiêu chuẩn: ${d.curriculum_standard || 'GDPT 2018'}.${d.textbook ? ` Bộ sách: ${d.textbook}.` : ''}`,
        attachedFiles: files,
        downloadPdfUrl: primaryFile && primaryFile.fileFormat === 'pdf' ? primaryFile.storagePath : undefined,
        downloadWordUrl: primaryFile && (primaryFile.fileFormat === 'docx' || primaryFile.fileFormat === 'doc') ? primaryFile.storagePath : undefined,
        createdAt: d.created_at || new Date().toISOString()
      };
    });

    // Lọc theo cấp học và môn giảng dạy của giáo viên
    const filteredExams = educationLevel
      ? mappedExams.filter(exam => isExamMatchingTeacherProfile(exam, educationLevel, teacherSubject))
      : mappedExams;

    return { exams: filteredExams, error: null };
  } catch (err: any) {
    console.error('[ExamPracticeService] Ngoại lệ khi đọc đề từ Supabase:', err);
    return { exams: [], error: err.message || 'Lỗi không xác định khi kết nối Supabase' };
  }
}

/**
 * Lấy signed URL có thời hạn (1 giờ) từ Supabase Storage cho file đính kèm
 * Trả về thông báo lỗi nhẹ nhàng nếu bucket hoặc file chưa tồn tại
 */
export async function getAttachedExamFileUrl(
  file: AttachedExamFile
): Promise<{ success: boolean; error?: string; url?: string }> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      success: false,
      error: 'Hệ thống chưa kết nối cơ sở dữ liệu Supabase.'
    };
  }

  const bucketName = file.storageBucket || 'eduflow-exam-vault';

  try {
    const { data, error } = await supabase.storage
      .from(bucketName)
      .createSignedUrl(file.storagePath, 3600);

    if (error || !data?.signedUrl) {
      return {
        success: false,
        error: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${bucketName}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
      };
    }

    try {
      const headResponse = await fetch(data.signedUrl, { method: 'HEAD' });
      if (!headResponse.ok && headResponse.status >= 400) {
        return {
          success: false,
          error: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${bucketName}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
        };
      }
    } catch {
      // CORS có thể chặn HEAD, tiếp tục sử dụng signed URL
    }

    return { success: true, url: data.signedUrl };
  } catch (_err) {
    return {
      success: false,
      error: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${bucketName}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
    };
  }
}

/**
 * Mở xem trước file PDF/Word trực tiếp trên trình duyệt qua Signed URL
 */
export async function previewAttachedExamFile(
  file: AttachedExamFile
): Promise<{ success: boolean; error?: string; url?: string }> {
  const result = await getAttachedExamFileUrl(file);
  if (!result.success || !result.url) {
    return result;
  }

  if (typeof window !== 'undefined') {
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }

  return result;
}

/**
 * Tải file đính kèm chính thức từ Supabase Storage về máy tính
 */
export async function downloadAttachedExamFile(
  file: AttachedExamFile
): Promise<{ success: boolean; error?: string; url?: string }> {
  const result = await getAttachedExamFileUrl(file);
  if (!result.success || !result.url) {
    return result;
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const anchor = document.createElement('a');
    anchor.href = result.url;
    anchor.download = file.fileName || 'de_thi.pdf';
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  return result;
}

/**
 * Hàm tương thích ngược: Tải đề thi từ Supabase nếu có, hoặc danh sách cục bộ
 */
export async function fetchPublishedExamsAsync(educationLevel?: EducationLevel | null): Promise<PracticeExamItem[]> {
  const result = await fetchPublishedExamsFromSupabase(educationLevel);
  if (!result.error && result.exams.length > 0) {
    return result.exams;
  }
  return getPracticeExams(educationLevel);
}
