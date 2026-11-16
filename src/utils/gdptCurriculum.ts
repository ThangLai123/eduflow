/**
 * THAM CHIẾU YÊU CẦU CẦN ĐẠT CHƯƠNG TRÌNH GIÁO DỤC PHỔ THÔNG (GDPT 2018 - BỘ GD&ĐT)
 * Cơ sở pháp lý và chuẩn kiến thức kỹ năng để AI làm căn cứ tạo câu hỏi.
 */

export interface GdptTopicBenchmark {
  subject: string;
  grade: string;
  topicKeyword: string[];
  topicName: string;
  requirements: string[]; // Yêu cầu cần đạt chính thức
  source: string;
}

export const GDPT_BENCHMARKS: GdptTopicBenchmark[] = [
  // 1. TOÁN 6 - SỐ NGUYÊN
  {
    subject: 'Toán học',
    grade: '6',
    topicKeyword: ['số nguyên', 'phép cộng', 'phép trừ', 'cộng trừ', 'tập hợp z'],
    topicName: 'Số nguyên – Phép cộng và phép trừ số nguyên (Toán 6 - GDPT 2018)',
    requirements: [
      'Nhận biết được số nguyên âm, số nguyên dương, số 0 và tập hợp các số nguyên Z.',
      'Biểu diễn được các số nguyên trên trục số; so sánh được hai số nguyên.',
      'Thực hiện được phép cộng hai số nguyên cùng dấu và hai số nguyên khác dấu.',
      'Thực hiện được phép trừ hai số nguyên (quy tắc trừ bằng cộng với số đối: a - b = a + (-b)).',
      'Vận dụng được các tính chất giao hoán, kết hợp của phép cộng số nguyên trong tính toán hợp lý.',
      'Hiểu và vận dụng được quy tắc dấu ngoặc khi thực hiện phép tính có dấu ngoặc.',
      'Vận dụng được phép cộng, trừ số nguyên để giải quyết một số bài toán thực tiễn đơn giản (tính nhiệt độ, độ cao, tiền lãi/lỗ).'
    ],
    source: 'Chương trình Giáo dục phổ thông 2018 môn Toán ban hành kèm Thông tư 32/2018/TT-BGDĐT'
  },
  // 2. TOÁN 6 - SỐ TỰ NHIÊN
  {
    subject: 'Toán học',
    grade: '6',
    topicKeyword: ['số tự nhiên', 'ước', 'bội', 'ước chung', 'nguyên tố'],
    topicName: 'Số tự nhiên và Tính chia hết (Toán 6 - GDPT 2018)',
    requirements: [
      'Thực hiện được các phép tính cộng, trừ, nhân, chia trong tập hợp số tự nhiên.',
      'Vận dụng được quan hệ chia hết, dấu hiệu chia hết cho 2, 3, 5, 9.',
      'Nhận biết được số nguyên tố, hợp số; phân tích một số ra thừa số nguyên tố.',
      'Tìm được ƯCLN và BCNN của hai hoặc ba số tự nhiên.'
    ],
    source: 'Chương trình GDPT 2018 môn Toán – Thông tư 32/2018/TT-BGDĐT'
  },
  // 3. TOÁN 6 - PHÂN SỐ
  {
    subject: 'Toán học',
    grade: '6',
    topicKeyword: ['phân số', 'quy đồng', 'rút gọn', 'hỗn số'],
    topicName: 'Phân số và Các phép tính về phân số (Toán 6 - GDPT 2018)',
    requirements: [
      'Nhận biết được khái niệm phân số với tử và mẫu là các số nguyên.',
      'Thực hiện được rút gọn phân số, quy đồng mẫu số nhiều phân số.',
      'Thực hiện được phép cộng, trừ, nhân, chia phân số.',
      'Vận dụng tính chất phép tính phân số để tính nhanh, giải toán thực tiễn.'
    ],
    source: 'Chương trình GDPT 2018 môn Toán – Thông tư 32/2018/TT-BGDĐT'
  },
  // 4. TOÁN 7 - SỐ HỮU TỈ
  {
    subject: 'Toán học',
    grade: '7',
    topicKeyword: ['số hữu tỉ', 'tập hợp q', 'số thập phân'],
    topicName: 'Số hữu tỉ và các phép tính (Toán 7 - GDPT 2018)',
    requirements: [
      'Nhận biết được số hữu tỉ và tập hợp các số hữu tỉ Q.',
      'Biểu diễn được số hữu tỉ trên trục số; so sánh hai số hữu tỉ.',
      'Thực hiện được các phép tính cộng, trừ, nhân, chia trong tập hợp số hữu tỉ.',
      'Vận dụng quy tắc chuyển vế, quy tắc dấu ngoặc trong giải toán.'
    ],
    source: 'Chương trình GDPT 2018 môn Toán – Thông tư 32/2018/TT-BGDĐT'
  },
  // 5. TOÁN 8 - HẰNG ĐẲNG THỨC & ĐA THỨC
  {
    subject: 'Toán học',
    grade: '8',
    topicKeyword: ['hằng đẳng thức', 'đa thức', 'phân tích đa thức'],
    topicName: 'Hằng đẳng thức đáng nhớ & Đa thức (Toán 8 - GDPT 2018)',
    requirements: [
      'Nhận biết và vận dụng thành thạo 7 hằng đẳng thức đáng nhớ.',
      'Thực hiện được các phép tính cộng, trừ, nhân, chia đa thức.',
      'Phân tích được đa thức thành nhân tử bằng các phương pháp cơ bản.'
    ],
    source: 'Chương trình GDPT 2018 môn Toán – Thông tư 32/2018/TT-BGDĐT'
  },
  // 6. TOÁN 9 - CĂN BẬC HAI & HỆ PHƯƠNG TRÌNH
  {
    subject: 'Toán học',
    grade: '9',
    topicKeyword: ['căn bậc hai', 'hệ phương trình', 'phương trình bậc hai', 'vi-et'],
    topicName: 'Căn bậc hai & Hệ phương trình bậc nhất hai ẩn (Toán 9 - GDPT 2018)',
    requirements: [
      'Hiểu khái niệm và tính chất căn bậc hai số học của một số không âm.',
      'Thực hiện các phép biến đổi đơn giản căn thức bậc hai (đưa thừa số ra/vào dấu căn, khử mẫu, trục căn thức).',
      'Giải được hệ hai phương trình bậc nhất hai ẩn bằng phương pháp thế hoặc cộng đại số.'
    ],
    source: 'Chương trình GDPT 2018 môn Toán – Thông tư 32/2018/TT-BGDĐT'
  }
];

/**
 * Tìm kiếm căn cứ Chương trình GDPT phù hợp theo môn, khối lớp và tên bài học / giáo án.
 */
export function findGdptCurriculumReference(
  subject: string,
  grade: string,
  lessonTitle: string = ''
): {
  isVerified: boolean;
  topicName: string;
  requirements: string[];
  source: string;
  warningNotice?: string;
} {
  const normTitle = lessonTitle.toLowerCase();
  const normSubject = subject.toLowerCase();

  // Tìm trong kho tiêu chuẩn GDPT đã được kiểm chứng
  const matched = GDPT_BENCHMARKS.find((b) => {
    const matchSubject = b.subject.toLowerCase() === normSubject || normSubject.includes(b.subject.toLowerCase());
    const matchGrade = b.grade === grade;
    if (!matchSubject || !matchGrade) return false;

    // Kiểm tra từ khóa bài học
    if (!normTitle) return true;
    return b.topicKeyword.some((kw) => normTitle.includes(kw));
  });

  if (matched) {
    return {
      isVerified: true,
      topicName: matched.topicName,
      requirements: matched.requirements,
      source: matched.source
    };
  }

  // Trường hợp chưa có sẵn cơ sở dữ liệu benchmark cho bài học cụ thể này
  return {
    isVerified: false,
    topicName: `Môn ${subject} - Lớp ${grade}: ${lessonTitle || 'Tài liệu giáo án giáo viên tải lên'}`,
    requirements: [
      'Bám sát 100% mục tiêu bài học và kiến thức nêu trong tệp giáo án do giáo viên tải lên.',
      'Tuân thủ mức độ nhận thức (Nhận biết, Thông hiểu, Vận dụng, Vận dụng cao) theo phân bố đã chọn.',
      'Không tự ý đưa câu hỏi nằm ngoài phạm vi nội dung giáo án đã được trích xuất.'
    ],
    source: 'Tài liệu giáo án cá nhân giáo viên (Chưa nạp bộ đối chiếu GDPT tự động cho chuyên đề này)',
    warningNotice: 'Hệ thống chưa có bộ đối sánh chuẩn GDPT tự động cho chủ đề này. AI sẽ sử dụng 100% nội dung giáo án giáo viên tải lên làm căn cứ duy nhất để tạo đề.'
  };
}
