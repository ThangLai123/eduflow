import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function loadEnv() {
  const envFiles = ['.env.local', '.env'];
  const env = {};
  for (const file of envFiles) {
    const fullPath = path.join(rootDir, file);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!env[key]) env[key] = val;
        }
      }
    }
  }
  return env;
}

// Hàm tính ĐTB chuẩn EduFlow
function calculateStudentAvg(scoresObj) {
  if (!scoresObj || typeof scoresObj !== 'object') return null;
  const values = [];
  for (const val of Object.values(scoresObj)) {
    if (typeof val === 'number' && !isNaN(val)) {
      values.push(val);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'number' && !isNaN(item)) values.push(item);
      }
    }
  }
  if (values.length === 0) return null;
  const sum = values.reduce((acc, curr) => acc + curr, 0);
  return Number((sum / values.length).toFixed(1));
}

async function runB141Verification() {
  console.log('\n========================================================================');
  console.log(' EDUFLOW – B1.4.1: KIỂM THỬ THỰC TẾ NHẬP ĐIỂM & LƯU SUPABASE DATABASE');
  console.log('========================================================================\n');

  const env = loadEnv();
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !anonKey) {
    console.error('Lỗi: Thiếu VITE_SUPABASE_URL hoặc VITE_SUPABASE_ANON_KEY trong file .env');
    process.exit(1);
  }

  console.log(`[Supabase Target] ${url}`);
  const client = createClient(url, anonKey);

  const timestamp = Date.now();
  const emailA = `gv_thcs_b141_a_${timestamp}@eduflow.vn`;
  const emailB = `gv_thcs_b141_b_${timestamp}@eduflow.vn`;
  const password = `Teacher@EduFlow2026!`;

  // --------------------------------------------------------------------------
  // BƯỚC 1: ĐĂNG KÝ VÀ ĐĂNG NHẬP GIÁO VIÊN THCS (TEACHER A)
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 1: ĐĂNG KÝ VÀ ĐĂNG NHẬP GIÁO VIÊN THCS (TEACHER A) ---');
  const { data: signUpA, error: errSignUpA } = await client.auth.signUp({
    email: emailA,
    password,
    options: {
      data: {
        full_name: 'Thầy Nguyễn Văn THCS A',
        school_name: 'THCS Thực Nghiệm',
        subject: 'Toán học',
        education_level: 'lower_secondary'
      }
    }
  });

  if (errSignUpA || !signUpA.user) {
    console.error('Lỗi tạo tài khoản Giáo viên A:', errSignUpA?.message);
    process.exit(1);
  }
  const teacherA = signUpA.user;
  console.log(`✓ Tài khoản A tạo thành công: ${emailA} (UUID: ${teacherA.id})`);

  const clientA = createClient(url, anonKey);
  const { data: sessionA, error: errSignInA } = await clientA.auth.signInWithPassword({
    email: emailA,
    password
  });
  if (errSignInA || !sessionA.session) {
    console.error('Lỗi đăng nhập Giáo viên A:', errSignInA?.message);
    process.exit(1);
  }
  console.log('✓ Giáo viên A đăng nhập thành công với JWT phiên thật.');

  // --------------------------------------------------------------------------
  // BƯỚC 2: TẠO LỚP KHỐI 6 VÀ THÊM 2 HỌC SINH THẬT
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 2: TẠO LỚP 6A VÀ 2 HỌC SINH THẬT TRÊN SUPABASE ---');
  const className = `Lớp 6A - Khảo sát ${timestamp.toString().slice(-4)}`;
  const { data: classA, error: errClassA } = await clientA
    .from('teacher_classes')
    .insert({
      teacher_id: teacherA.id,
      class_name: className,
      grade: '6',
      subject: 'Toán học',
      academic_year: '2025-2026',
      teacher_name: 'Thầy Nguyễn Văn THCS A',
      linked_exams: []
    })
    .select()
    .single();

  if (errClassA || !classA) {
    console.error('Lỗi tạo lớp học:', errClassA?.message);
    process.exit(1);
  }
  console.log(`✓ Lớp học tạo thành công: ${classA.class_name} (Class UUID: ${classA.id})`);

  // Thêm 2 học sinh thật vào bảng public.class_students
  const { data: studentA, error: errStudentA } = await clientA
    .from('class_students')
    .insert({
      class_id: classA.id,
      stt: 1,
      full_name: 'Nguyễn Văn An',
      gender: 'Nam',
      date_of_birth: '2014-05-10',
      status: 'Đang học',
      scores: {},
      avg_score: null
    })
    .select()
    .single();

  const { data: studentB, error: errStudentB } = await clientA
    .from('class_students')
    .insert({
      class_id: classA.id,
      stt: 2,
      full_name: 'Trần Thị Bình',
      gender: 'Nữ',
      date_of_birth: '2014-08-15',
      status: 'Đang học',
      scores: {},
      avg_score: null
    })
    .select()
    .single();

  if (errStudentA || errStudentB || !studentA || !studentB) {
    console.error('Lỗi thêm học sinh:', errStudentA?.message || errStudentB?.message);
    process.exit(1);
  }
  console.log(`✓ Học sinh A: ${studentA.full_name} (UUID: ${studentA.id})`);
  console.log(`✓ Học sinh B: ${studentB.full_name} (UUID: ${studentB.id})`);

  // --------------------------------------------------------------------------
  // BƯỚC 3 & 4 & 5: NHẬP ĐIỂM ĐẦU ĐIỂM 'tx1' (A = 8, B = 9) VÀ LƯU SUPABASE
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 3, 4, 5: NHẬP ĐIỂM tx1 (A = 8, B = 9) VÀ LƯU SUPABASE ---');
  const examId1 = 'tx1';
  const examTitle1 = 'Kiểm tra thường xuyên 1 (ĐGTX 1)';

  // Cập nhật học sinh A (UUID matching)
  const scoreMapA1 = { [examId1]: 8 };
  const avgA1 = calculateStudentAvg(scoreMapA1);
  const { error: updErrA1 } = await clientA
    .from('class_students')
    .update({ scores: scoreMapA1, avg_score: avgA1 })
    .eq('id', studentA.id)
    .eq('class_id', classA.id);

  // Cập nhật học sinh B (UUID matching)
  const scoreMapB1 = { [examId1]: 9 };
  const avgB1 = calculateStudentAvg(scoreMapB1);
  const { error: updErrB1 } = await clientA
    .from('class_students')
    .update({ scores: scoreMapB1, avg_score: avgB1 })
    .eq('id', studentB.id)
    .eq('class_id', classA.id);

  if (updErrA1 || updErrB1) {
    console.error('Lỗi lưu điểm tx1:', updErrA1?.message || updErrB1?.message);
    process.exit(1);
  }

  // Cập nhật linked_exams trên teacher_classes
  const classAvg1 = Number(((avgA1 + avgB1) / 2).toFixed(1));
  const linkedExamEntry1 = {
    examId: examId1,
    title: examTitle1,
    subject: 'Toán học',
    date: new Date().toISOString().split('T')[0],
    totalQuestions: 10,
    status: 'graded',
    averageScore: classAvg1,
    examType: 'regular'
  };

  const { error: linkErr1 } = await clientA
    .from('teacher_classes')
    .update({ linked_exams: [linkedExamEntry1] })
    .eq('id', classA.id);

  if (linkErr1) {
    console.error('Lỗi cập nhật linked_exams:', linkErr1.message);
    process.exit(1);
  }
  console.log(`✓ Điểm tx1 đã lưu thành công lên Supabase: A = 8 (ĐTB: ${avgA1}), B = 9 (ĐTB: ${avgB1}), ĐTB lớp: ${classAvg1}`);

  // --------------------------------------------------------------------------
  // BƯỚC 6 & 7: MÔ PHỎNG F5 - TẢI LẠI TỪ DATABASE VÀ KIỂM TRA BỀN VỮNG
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 6 & 7: MÔ PHỎNG F5 - TẢI LẠI TỪ DATABASE VÀ KIỂM TRA ---');
  const { data: reloadStudents1, error: reloadErr1 } = await clientA
    .from('class_students')
    .select('id, full_name, scores, avg_score')
    .eq('class_id', classA.id)
    .order('stt');

  if (reloadErr1 || !reloadStudents1 || reloadStudents1.length !== 2) {
    console.error('Lỗi nạp lại danh sách học sinh sau F5:', reloadErr1?.message);
    process.exit(1);
  }

  const reloadedA1 = reloadStudents1.find(s => s.id === studentA.id);
  const reloadedB1 = reloadStudents1.find(s => s.id === studentB.id);

  console.log(`✓ [Sau F5] Học sinh A: ${reloadedA1.full_name} -> scores: ${JSON.stringify(reloadedA1.scores)} (avg: ${reloadedA1.avg_score})`);
  console.log(`✓ [Sau F5] Học sinh B: ${reloadedB1.full_name} -> scores: ${JSON.stringify(reloadedB1.scores)} (avg: ${reloadedB1.avg_score})`);

  if (reloadedA1.scores[examId1] !== 8 || reloadedB1.scores[examId1] !== 9) {
    console.error('Lỗi: Dữ liệu sau F5 không khớp!');
    process.exit(1);
  }
  console.log('✓ XÁC NHẬN: F5 dữ liệu vẫn tồn tại chính xác tuyệt đối trên Supabase.');

  // --------------------------------------------------------------------------
  // BƯỚC 8 & 9 & 10: SỬA ĐIỂM HỌC SINH A TỪ 8 THÀNH 8.5 (B VẪN LÀ 9)
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 8, 9, 10: SỬA ĐIỂM HỌC SINH A THÀNH 8.5 (GIỮ NGUYÊN B = 9) ---');
  const updatedScoresA = { ...(reloadedA1.scores || {}), [examId1]: 8.5 };
  const updatedAvgA = calculateStudentAvg(updatedScoresA);

  const { error: updErrA2 } = await clientA
    .from('class_students')
    .update({ scores: updatedScoresA, avg_score: updatedAvgA })
    .eq('id', studentA.id)
    .eq('class_id', classA.id);

  if (updErrA2) {
    console.error('Lỗi cập nhật điểm học sinh A thành 8.5:', updErrA2.message);
    process.exit(1);
  }

  // Cập nhật lại ĐTB của lớp
  const newClassAvg = Number(((updatedAvgA + Number(reloadedB1.avg_score)) / 2).toFixed(1));
  await clientA
    .from('teacher_classes')
    .update({
      linked_exams: [{
        ...linkedExamEntry1,
        averageScore: newClassAvg
      }]
    })
    .eq('id', classA.id);

  // F5 lần 2
  const { data: reloadStudents2 } = await clientA
    .from('class_students')
    .select('id, full_name, scores, avg_score')
    .eq('class_id', classA.id)
    .order('stt');

  const reloadedA2 = reloadStudents2.find(s => s.id === studentA.id);
  const reloadedB2 = reloadStudents2.find(s => s.id === studentB.id);

  console.log(`✓ [Sau F5 lần 2] Học sinh A: ${reloadedA2.scores[examId1]} (avg: ${reloadedA2.avg_score})`);
  console.log(`✓ [Sau F5 lần 2] Học sinh B: ${reloadedB2.scores[examId1]} (avg: ${reloadedB2.avg_score})`);

  if (reloadedA2.scores[examId1] !== 8.5 || reloadedB2.scores[examId1] !== 9) {
    console.error('Lỗi: Cập nhật điểm học sinh A bị sai lệch điểm học sinh B!');
    process.exit(1);
  }
  console.log('✓ XÁC NHẬN: Điểm học sinh A đã là 8.5, điểm học sinh B vẫn bảo toàn là 9.0.');

  // --------------------------------------------------------------------------
  // BƯỚC 11: THÊM ĐẦU ĐIỂM MỚI 'gk' - KIỂM TRA BẢO TOÀN CÁC ĐẦU ĐIỂM KHÁC
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 11: THÊM ĐẦU ĐIỂM THỨ HAI (gk) - BẢO TOÀN ĐẦU ĐIỂM tx1 ---');
  const examId2 = 'gk';
  const examTitle2 = 'Kiểm tra Giữa kỳ (ĐGGK)';

  // Thêm điểm gk cho học sinh A = 9.5 và học sinh B = 8.5
  const multiScoresA = { ...reloadedA2.scores, [examId2]: 9.5 };
  const multiScoresB = { ...reloadedB2.scores, [examId2]: 8.5 };
  const multiAvgA = calculateStudentAvg(multiScoresA);
  const multiAvgB = calculateStudentAvg(multiScoresB);

  await clientA
    .from('class_students')
    .update({ scores: multiScoresA, avg_score: multiAvgA })
    .eq('id', studentA.id);

  await clientA
    .from('class_students')
    .update({ scores: multiScoresB, avg_score: multiAvgB })
    .eq('id', studentB.id);

  // Cập nhật linked_exams không trùng lặp
  const { data: currentClassRow } = await clientA
    .from('teacher_classes')
    .select('linked_exams')
    .eq('id', classA.id)
    .single();

  const existingExams = (currentClassRow?.linked_exams || []);
  const examEntry2 = {
    examId: examId2,
    title: examTitle2,
    subject: 'Toán học',
    date: new Date().toISOString().split('T')[0],
    totalQuestions: 15,
    status: 'graded',
    averageScore: Number(((multiAvgA + multiAvgB) / 2).toFixed(1)),
    examType: 'midterm'
  };

  // Tránh duplicate
  const exIdx = existingExams.findIndex(e => e.examId === examId2);
  if (exIdx >= 0) existingExams[exIdx] = examEntry2;
  else existingExams.unshift(examEntry2);

  await clientA.from('teacher_classes').update({ linked_exams: existingExams }).eq('id', classA.id);

  // Đọc lại từ Supabase
  const { data: reloadStudents3 } = await clientA
    .from('class_students')
    .select('id, full_name, scores, avg_score')
    .eq('class_id', classA.id);

  const reloadedA3 = reloadStudents3.find(s => s.id === studentA.id);
  const reloadedB3 = reloadStudents3.find(s => s.id === studentB.id);

  console.log(`✓ Học sinh A scores:`, reloadedA3.scores, `(ĐTB: ${reloadedA3.avg_score})`);
  console.log(`✓ Học sinh B scores:`, reloadedB3.scores, `(ĐTB: ${reloadedB3.avg_score})`);

  if (reloadedA3.scores['tx1'] !== 8.5 || reloadedA3.scores['gk'] !== 9.5) {
    console.error('Lỗi: Đầu điểm cũ tx1 bị ghi đè hoặc mất khi thêm đầu điểm gk!');
    process.exit(1);
  }
  console.log('✓ XÁC NHẬN: Đầu điểm tx1 (8.5) và gk (9.5) cùng tồn tại song song trong scores JSONB.');

  // --------------------------------------------------------------------------
  // BƯỚC 12: TÍCH HỢP TỔNG HỢP & PHÂN TÍCH (ANALYTICS READ)
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 12: KIỂM TRA TỔNG HỢP & PHÂN TÍCH ĐỌC ĐIỂM THẬT ---');
  // Mô phỏng logic đọc của AnalyticsView:
  // AnalyticsView gọi fetchTeacherClasses và nạp managedClasses:
  const { data: analyticsQuery, error: analyticsErr } = await clientA
    .from('teacher_classes')
    .select(`
      id,
      class_name,
      grade,
      subject,
      academic_year,
      linked_exams,
      class_students (
        id,
        stt,
        full_name,
        scores,
        avg_score
      )
    `)
    .eq('id', classA.id)
    .single();

  if (analyticsErr || !analyticsQuery) {
    console.error('Lỗi khi Analytics đọc dữ liệu lớp:', analyticsErr?.message);
    process.exit(1);
  }

  const analyticsStudents = analyticsQuery.class_students.map(st => {
    const calcAvg = typeof st.avg_score === 'number'
      ? st.avg_score
      : calculateStudentAvg(st.scores);
    return {
      name: st.full_name,
      avgScore: calcAvg,
      scores: st.scores
    };
  });

  console.log(`✓ Tổng hợp & Phân tích nạp ${analyticsStudents.length} học sinh:`);
  analyticsStudents.forEach(st => {
    console.log(`   - ${st.name}: ĐTB = ${st.avgScore} | Đầu điểm: ${JSON.stringify(st.scores)}`);
  });

  const classOverallAvg = Number(
    (analyticsStudents.reduce((sum, s) => sum + s.avgScore, 0) / analyticsStudents.length).toFixed(1)
  );
  console.log(`✓ ĐTB toàn lớp đọc được trong Phân tích: ${classOverallAvg}`);

  // --------------------------------------------------------------------------
  // BƯỚC 13: KIỂM THỬ BẢO MẬT RLS (TEACHER B KHÔNG THỂ SỬA ĐIỂM CỦA TEACHER A)
  // --------------------------------------------------------------------------
  console.log('\n--- BƯỚC 13: BẢO MẬT RLS - GIÁO VIÊN B KHÔNG THỂ SỬA ĐIỂM LỚP GIÁO VIÊN A ---');
  const { data: signUpB, error: errSignUpB } = await client.auth.signUp({
    email: emailB,
    password,
    options: {
      data: {
        full_name: 'Cô Trần Thị THCS B',
        school_name: 'THCS Chu Văn An',
        subject: 'Văn học',
        education_level: 'lower_secondary'
      }
    }
  });

  if (errSignUpB || !signUpB.user) {
    console.error('Lỗi tạo tài khoản Giáo viên B:', errSignUpB?.message);
    process.exit(1);
  }
  const teacherB = signUpB.user;
  console.log(`✓ Tài khoản Giáo viên B tạo thành công: ${emailB} (UUID: ${teacherB.id})`);

  const clientB = createClient(url, anonKey);
  const { error: errSignInB } = await clientB.auth.signInWithPassword({
    email: emailB,
    password
  });
  if (errSignInB) {
    console.error('Lỗi đăng nhập Giáo viên B:', errSignInB.message);
    process.exit(1);
  }
  console.log('✓ Giáo viên B đăng nhập thành công.');

  // Thử nghiệm 13.1: Giáo viên B cố gắng truy vấn lớp của Giáo viên A
  const { data: classesSeenByB } = await clientB
    .from('teacher_classes')
    .select('id, class_name')
    .eq('id', classA.id);

  console.log(`✓ Số lượng lớp của A mà B có thể thấy qua RLS: ${classesSeenByB?.length || 0}`);
  if (classesSeenByB && classesSeenByB.length > 0) {
    console.error('Lỗi RLS: Giáo viên B nhìn thấy lớp học của Giáo viên A!');
    process.exit(1);
  }

  // Thử nghiệm 13.2: Giáo viên B cố tình gửi UPDATE điểm vào học sinh của Giáo viên A
  console.log('⚡ Giáo viên B gửi lệnh UPDATE điểm học sinh A thành 1.0...');
  const { data: hackRes, error: hackErr } = await clientB
    .from('class_students')
    .update({ scores: { tx1: 1.0 }, avg_score: 1.0 })
    .eq('id', studentA.id)
    .select();

  console.log(`✓ Kết quả UPDATE từ Giáo viên B: records updated = ${hackRes?.length || 0}`);

  // Kiểm tra lại bằng tài khoản A xem điểm có bị B thay đổi hay không
  const { data: checkAfterHack } = await clientA
    .from('class_students')
    .select('scores, avg_score')
    .eq('id', studentA.id)
    .single();

  if (checkAfterHack.scores['tx1'] === 1.0) {
    console.error('LỖI BẢO MẬT NGHIÊM TRỌNG: Giáo viên B đã sửa được điểm của Giáo viên A!');
    process.exit(1);
  }

  console.log(`✓ Điểm của học sinh A vẫn an toàn: tx1 = ${checkAfterHack.scores['tx1']} (avg: ${checkAfterHack.avg_score})`);
  console.log('✓ XÁC NHẬN BẢO MẬT RLS HOẠT ĐỘNG HOÀN TOÀN: Giáo viên B tuyệt đối không thể xem hoặc sửa điểm của lớp Giáo viên A.');

  console.log('\n========================================================================');
  console.log(' TẤT CẢ 13 KỊCH BẢN KIỂM THỬ THỰC TẾ B1.4.1 TRÊN SUPABASE ĐÃ ĐẠT 100%!');
  console.log('========================================================================\n');
}

runB141Verification().catch(err => {
  console.error('Lỗi ngoại lệ trong quá trình kiểm thử:', err);
  process.exit(1);
});
