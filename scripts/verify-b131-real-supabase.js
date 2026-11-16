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

async function runB131Verification() {
  console.log('\n=============================================================');
  console.log(' EDUFLOW - B1.3.1: NGHIỆM THU VỚI CƠ SỞ DỮ LIỆU SUPABASE THẬT');
  console.log('=============================================================\n');

  const env = loadEnv();
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;

  console.log(`[Supabase Target] ${url}`);
  const client = createClient(url, anonKey);

  const timestamp = Date.now();
  const emailA = `gv_thcs_a_${timestamp}@eduflow.vn`;
  const emailB = `gv_thcs_b_${timestamp}@eduflow.vn`;
  const password = `Teacher@EduFlow2026!`;

  // 1. ĐĂNG KÝ VÀ TẠO 2 TÀI KHOẢN GIÁO VIÊN THẬT
  console.log('\n--- 1. TẠO 2 TÀI KHOẢN GIÁO VIÊN THẬT TRÊN SUPABASE AUTH ---');
  const { data: signUpA, error: errSignUpA } = await client.auth.signUp({
    email: emailA,
    password,
    options: {
      data: {
        full_name: 'Thầy Nguyễn Văn THCS',
        school_name: 'THCS Thăng Long',
        subject: 'Toán học',
        education_level: 'lower_secondary'
      }
    }
  });

  if (errSignUpA || !signUpA.user) {
    console.error('Lỗi tạo tài khoản A:', errSignUpA?.message);
    return;
  }
  const teacherA = signUpA.user;
  console.log(`✓ Tài khoản A đăng ký thành công: ${emailA} (ID: ${teacherA.id})`);

  const { data: signUpB, error: errSignUpB } = await client.auth.signUp({
    email: emailB,
    password,
    options: {
      data: {
        full_name: 'Cô Trần Thị THPT',
        school_name: 'THPT Chu Văn An',
        subject: 'Toán học',
        education_level: 'upper_secondary'
      }
    }
  });

  if (errSignUpB || !signUpB.user) {
    console.error('Lỗi tạo tài khoản B:', errSignUpB?.message);
    return;
  }
  const teacherB = signUpB.user;
  console.log(`✓ Tài khoản B đăng ký thành công: ${emailB} (ID: ${teacherB.id})`);

  // Tạo client riêng cho từng giáo viên đã đăng nhập
  const clientA = createClient(url, anonKey);
  const { data: sessionA, error: errSignInA } = await clientA.auth.signInWithPassword({
    email: emailA,
    password
  });
  if (errSignInA || !sessionA.session) {
    console.error('Lỗi đăng nhập A:', errSignInA?.message);
    return;
  }
  console.log('✓ Giáo viên A đăng nhập thành công vào Supabase!');

  const clientB = createClient(url, anonKey);
  const { data: sessionB, error: errSignInB } = await clientB.auth.signInWithPassword({
    email: emailB,
    password
  });
  if (errSignInB || !sessionB.session) {
    console.error('Lỗi đăng nhập B:', errSignInB?.message);
    return;
  }
  console.log('✓ Giáo viên B đăng nhập thành công vào Supabase!');

  // 2. KIỂM TRA HỒ SƠ VÀ CẤU TRÚC BẢNG PUBLIC.PROFILES
  console.log('\n--- 2. XÁC MINH CẤU TRÚC VÀ DỮ LIỆU BẢNG PUBLIC.PROFILES ---');
  const { data: profileA, error: errProfA } = await clientA
    .from('profiles')
    .select('*')
    .eq('id', teacherA.id)
    .single();

  if (errProfA) {
    console.error('Lỗi đọc profiles của A:', errProfA.message);
  } else {
    console.log('✓ Đọc thành công hồ sơ Giáo viên A từ public.profiles:');
    console.log('  - Các cột thực tế trong profiles:', Object.keys(profileA));
    console.log('  - full_name:', profileA.full_name);
    console.log('  - school_name:', profileA.school_name);
    console.log('  - subject:', profileA.subject);
    console.log('  - education_level:', profileA.education_level);
    console.log('  - Cột email có trong profiles không?', 'email' in profileA ? 'CÓ' : 'KHÔNG (Email nằm trong auth.users)');
    console.log('  - Cột role có trong profiles không?', 'role' in profileA ? 'CÓ' : 'KHÔNG (Role nằm trong admin_users)');
  }

  // 3. TẠO LỚP 6A VÀ 2 HỌC SINH CHO GIÁO VIÊN A (THCS)
  console.log('\n--- 3. TẠO LỚP 6A VÀ 2 HỌC SINH CHO GIÁO VIÊN A (KHỐI 6) ---');
  const { data: class6A, error: errClass6A } = await clientA
    .from('teacher_classes')
    .insert({
      teacher_id: teacherA.id,
      class_name: 'Lớp 6A',
      grade: '6',
      subject: 'Toán học',
      academic_year: '2026-2027',
      teacher_name: 'Thầy Nguyễn Văn THCS'
    })
    .select()
    .single();

  if (errClass6A) {
    console.error('Lỗi tạo lớp 6A:', errClass6A.message);
    return;
  }
  console.log(`✓ Đã tạo thành công Lớp 6A trên PostgreSQL: ID = ${class6A.id}, Khối = ${class6A.grade}`);

  const { data: students6A, error: errStudents } = await clientA
    .from('class_students')
    .insert([
      {
        class_id: class6A.id,
        stt: 1,
        student_code: 'HS001',
        full_name: 'Nguyễn Văn An',
        gender: 'Nam',
        date_of_birth: '2014-05-10',
        status: 'Đang học',
        scores: { 'mieng': [8, 9], '15phut': [8.5], 'giuaky': [9] }
      },
      {
        class_id: class6A.id,
        stt: 2,
        student_code: 'HS002',
        full_name: 'Trần Thị Bình',
        gender: 'Nữ',
        date_of_birth: '2014-08-15',
        status: 'Đang học',
        scores: { 'mieng': [9, 10], '15phut': [9.5], 'giuaky': [9.5] }
      }
    ])
    .select();

  if (errStudents) {
    console.error('Lỗi thêm học sinh:', errStudents.message);
  } else {
    console.log(`✓ Đã thêm thành công ${students6A.length} học sinh vào Lớp 6A trên PostgreSQL:`);
    students6A.forEach(s => console.log(`  - STT ${s.stt}: ${s.full_name} (${s.gender}, sinh ${s.date_of_birth})`));
    console.log('  - Các cột thực tế trong class_students:', Object.keys(students6A[0]));
    console.log('  - Cột teacher_id có trong class_students không?', 'teacher_id' in students6A[0] ? 'CÓ' : 'KHÔNG (Liên kết qua class_id)');
  }

  // 4. KIỂM THỬ RLS BẢO VỆ GIỮA GIÁO VIÊN A VÀ GIÁO VIÊN B
  console.log('\n--- 4. KIỂM THỬ RLS: GIÁO VIÊN B KHÔNG THỂ XEM / SỬA / XÓA LỚP CỦA A ---');
  // B cố gắng SELECT lớp của A
  const { data: bReadAClass, error: errBReadClass } = await clientB
    .from('teacher_classes')
    .select('*')
    .eq('id', class6A.id);

  console.log(`  - Giáo viên B đọc lớp của A: Số bản ghi trả về = ${bReadAClass?.length || 0} (Kỳ vọng: 0 do RLS)`);

  // B cố gắng SELECT học sinh của A
  const { data: bReadAStudents } = await clientB
    .from('class_students')
    .select('*')
    .eq('class_id', class6A.id);

  console.log(`  - Giáo viên B đọc học sinh của A: Số bản ghi trả về = ${bReadAStudents?.length || 0} (Kỳ vọng: 0 do RLS)`);

  // B cố gắng UPDATE lớp của A
  const { data: bUpdateClass, error: errBUpdate } = await clientB
    .from('teacher_classes')
    .update({ class_name: 'Lớp bị chiếm đoạt' })
    .eq('id', class6A.id)
    .select();

  console.log(`  - Giáo viên B sửa lớp của A: Số bản ghi sửa được = ${bUpdateClass?.length || 0} (Kỳ vọng: 0 do RLS)`);

  // B cố gắng DELETE lớp của A
  const { data: bDeleteClass } = await clientB
    .from('teacher_classes')
    .delete()
    .eq('id', class6A.id)
    .select();

  console.log(`  - Giáo viên B xóa lớp của A: Số bản ghi xóa được = ${bDeleteClass?.length || 0} (Kỳ vọng: 0 do RLS)`);

  // 5. KIỂM THỬ CHUYỂN CẤP HỌC (THCS -> TIỂU HỌC -> THPT -> THCS)
  console.log('\n--- 5. KIỂM THỬ CHUYỂN CẤP HỌC TRÊN SUPABASE THẬT ---');
  // Bước 5.1: Đổi sang Tiểu học (primary)
  console.log('-> Bước 5.1: Giáo viên A đổi cấp học sang "primary" (Tiểu học)');
  const { error: errUpdatePri } = await clientA
    .from('profiles')
    .update({ education_level: 'primary' })
    .eq('id', teacherA.id);

  if (errUpdatePri) console.error('Lỗi đổi sang primary:', errUpdatePri.message);

  // Truy vấn lớp học theo bộ lọc cấp Tiểu học (khối 1-5)
  const { data: primaryClasses } = await clientA
    .from('teacher_classes')
    .select('*')
    .in('grade', ['1', '2', '3', '4', '5']);

  console.log(`  ✓ Truy vấn lớp Tiểu học (1-5): Số lớp trả về = ${primaryClasses?.length || 0} (Trạng thái trống trung thực)`);

  // Kiểm tra Lớp 6A có bị xóa không?
  const { data: check6AStillExists } = await clientA
    .from('teacher_classes')
    .select('id, class_name, grade')
    .eq('id', class6A.id);

  console.log(`  ✓ Kiểm tra an toàn: Lớp 6A vẫn tồn tại trong Database: ${check6AStillExists?.length === 1 ? 'CÓ (Không bị xóa)' : 'MẤT'}`);

  // Bước 5.2: Đổi sang THPT (upper_secondary)
  console.log('-> Bước 5.2: Giáo viên A đổi cấp học sang "upper_secondary" (THPT)');
  await clientA
    .from('profiles')
    .update({ education_level: 'upper_secondary' })
    .eq('id', teacherA.id);

  const { data: thptClasses } = await clientA
    .from('teacher_classes')
    .select('*')
    .in('grade', ['10', '11', '12']);

  console.log(`  ✓ Truy vấn lớp THPT (10-12): Số lớp trả về = ${thptClasses?.length || 0} (Trạng thái trống trung thực)`);

  // Bước 5.3: Đổi lại về THCS (lower_secondary)
  console.log('-> Bước 5.3: Giáo viên A đổi lại về "lower_secondary" (THCS)');
  await clientA
    .from('profiles')
    .update({ education_level: 'lower_secondary' })
    .eq('id', teacherA.id);

  const { data: thcsClasses } = await clientA
    .from('teacher_classes')
    .select('*, class_students(*)')
    .in('grade', ['6', '7', '8', '9']);

  console.log(`  ✓ Truy vấn lớp THCS (6-9): Số lớp hiển thị trở lại = ${thcsClasses?.length || 0}`);
  if (thcsClasses && thcsClasses.length > 0) {
    const cls = thcsClasses[0];
    console.log(`  ✓ Lớp ${cls.class_name} (Khối ${cls.grade}) - Số học sinh nguyên vẹn: ${cls.class_students.length} học sinh`);
  }

  // 6. KIỂM THỬ TRUY VẤN QUESTION_BANK THẬT
  console.log('\n--- 6. KIỂM THỬ NGÂN HÀNG CÂU HỎI THẬT (QUESTION_BANK) ---');
  const { data: sharedQuestions, error: errQB } = await clientA
    .from('question_bank')
    .select('id, subject, grade, level, question_type, status, is_shared, is_verified, is_active')
    .eq('is_shared', true)
    .eq('status', 'approved')
    .eq('is_verified', true)
    .eq('is_active', true)
    .in('grade', ['6', '7', '8', '9'])
    .limit(5);

  if (errQB) {
    console.log('Ghi chú truy vấn question_bank:', errQB.message);
  } else {
    console.log(`✓ Truy vấn ngân hàng câu hỏi dùng chung THCS (6-9): tìm thấy ${sharedQuestions.length} câu hỏi`);
    if (sharedQuestions.length > 0) {
      console.log('  Mẫu câu hỏi đầu tiên:', sharedQuestions[0]);
    }
  }

  console.log('\n=============================================================');
  console.log(' HOÀN TẤT KIỂM THỬ VỚI SUPABASE THẬT!');
  console.log('=============================================================\n');
}

runB131Verification().catch(console.error);
