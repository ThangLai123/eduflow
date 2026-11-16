import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Đọc biến môi trường từ .env.local hoặc .env
function loadEnv() {
  const envFiles = ['.env.local', '.env'];
  const env = {};

  for (const file of envFiles) {
    const fullPath = path.join(rootDir, file);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          // Xóa dấu nháy kép / đơn nếu có
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!env[key]) {
            env[key] = val;
          }
        }
      }
    }
  }
  return env;
}

// Kiểm tra service_role key
function isServiceRoleKey(key) {
  try {
    if (!key || !key.includes('.')) return false;
    const parts = key.split('.');
    if (parts.length >= 2) {
      const base64Url = parts[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = Buffer.from(base64, 'base64').toString('utf8');
      const payload = JSON.parse(jsonPayload);
      return payload.role === 'service_role';
    }
  } catch {
    return false;
  }
  return false;
}

async function runVerification() {
  console.log('\n=============================================================');
  console.log(' EDUFLOW - CÔNG CỤ KIỂM THỬ KẾT NỐI VÀ RLS SUPABASE');
  console.log('=============================================================\n');

  const env = loadEnv();
  const supabaseUrl = (env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseAnonKey = (
    env.VITE_SUPABASE_ANON_KEY || 
    env.VITE_SUPABASE_PUBLISHABLE_KEY || 
    process.env.VITE_SUPABASE_ANON_KEY || 
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 
    ''
  ).trim();

  // 1. Kiểm tra cấu hình
  console.log('1. KIỂM TRA BIẾN MÔI TRƯỜNG:');
  console.log(`   - File .env.local: ${fs.existsSync(path.join(rootDir, '.env.local')) ? 'Đã tìm thấy' : 'Chưa có'}`);
  console.log(`   - File .env:       ${fs.existsSync(path.join(rootDir, '.env')) ? 'Đã tìm thấy' : 'Chưa có'}`);
  console.log(`   - VITE_SUPABASE_URL: ${supabaseUrl ? supabaseUrl : '(Trống)'}`);
  console.log(`   - VITE_SUPABASE_ANON_KEY: ${supabaseAnonKey ? `${supabaseAnonKey.slice(0, 15)}...${supabaseAnonKey.slice(-10)}` : '(Trống)'}`);

  const isConfigured = 
    supabaseUrl && 
    supabaseAnonKey && 
    !supabaseUrl.includes('your-project-ref') && 
    !supabaseUrl.includes('your-project-id') &&
    !supabaseAnonKey.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...') &&
    !supabaseAnonKey.includes('your-anon-key-here');

  if (!isConfigured) {
    console.log('\n[CHƯA CẤU HÌNH SUPABASE THẬT]');
    console.log('Hệ thống đang phát hiện chưa có thông tin kết nối Supabase hợp lệ.');
    console.log('Vui lòng làm theo hướng dẫn sau để kết nối:');
    console.log('-------------------------------------------------------------');
    console.log('Bước 1: Truy cập https://supabase.com và tạo một Project mới.');
    console.log('Bước 2: Vào menu Project Settings -> API.');
    console.log('Bước 3: Sao chép Project URL và anon public key (hoặc Publishable Key).');
    console.log('Bước 4: Tạo file .env.local trong thư mục D:\\ToolNhapDiem\\eduflow-web với nội dung:');
    console.log('        VITE_SUPABASE_URL=https://<your-project-id>.supabase.co');
    console.log('        VITE_SUPABASE_ANON_KEY=<your-anon-key>');
    console.log('Bước 5: Vào mục SQL Editor trên Supabase Dashboard và chạy script trong file:');
    console.log('        supabase/migrations/20261023_init_profiles.sql');
    console.log('Bước 6: Chạy lại lệnh: node scripts/verify-supabase.js');
    console.log('-------------------------------------------------------------\n');
    process.exit(1);
  }

  // 2. Kiểm tra an toàn service_role
  if (isServiceRoleKey(supabaseAnonKey)) {
    console.error('\n[LỖI BẢO MẬT NGHIÊM TRỌNG]:');
    console.error('Bạn đang sử dụng khóa service_role trong biến môi trường frontend!');
    console.error('Khóa service_role có quyền bypass toàn bộ RLS, không được phép đưa vào client.');
    console.error('Vui lòng đổi lại thành anon public key (hoặc publishable key) trong .env.local.\n');
    process.exit(1);
  }

  console.log('\n2. KẾT NỐI VÀ KIỂM TRA BẢNG PROFILES:');
  const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  });

  // Kiểm tra bảng profiles có tồn tại không
  const { data: testQuery, error: testError } = await anonClient
    .from('profiles')
    .select('id')
    .limit(1);

  if (testError && testError.message.includes('relation "public.profiles" does not exist')) {
    console.error('\n[LỖI DATABASE]: Bảng "profiles" chưa tồn tại trong cơ sở dữ liệu!');
    console.error('Vui lòng mở SQL Editor trên Supabase và chạy file:');
    console.error('supabase/migrations/20261023_init_profiles.sql\n');
    process.exit(1);
  }

  console.log('   ✓ Bảng public.profiles đã tồn tại và sẵn sàng.');

  // 3. Kiểm thử người dùng chưa đăng nhập không truy cập được dữ liệu riêng
  console.log('\n3. KIỂM THỬ RLS VỚI NGƯỜI DÙNG CHƯA ĐĂNG NHẬP (ANONYMOUS):');
  const { data: anonData, error: anonError } = await anonClient
    .from('profiles')
    .select('*');

  if (anonError) {
    console.log(`   ✓ Khách vãng lai bị chặn truy cập: ${anonError.message}`);
  } else if (!anonData || anonData.length === 0) {
    console.log('   ✓ RLS hoạt động: Khách vãng lai nhận 0 dòng dữ liệu hồ sơ.');
  } else {
    console.error('   ❌ LỖI RLS: Khách vãng lai đọc được dữ liệu hồ sơ giáo viên! Kiểm tra lại chính sách SELECT.');
    process.exit(1);
  }

  // 4. Kiểm thử đăng ký & đăng nhập 2 tài khoản thật
  const timestamp = Date.now();
  const emailA = `test_teacher_a_${timestamp}@eduflow.vn`;
  const emailB = `test_teacher_b_${timestamp}@eduflow.vn`;
  const password = `EduFlow@Test${timestamp}`;

  console.log('\n4. KIỂM THỬ TẠO 2 TÀI KHOẢN GIÁO VIÊN THẬT (A VÀ B):');
  console.log(`   - Tài khoản A: ${emailA}`);
  console.log(`   - Tài khoản B: ${emailB}`);

  // Đăng ký A
  const clientA = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  });
  const { data: signUpA, error: errSignUpA } = await clientA.auth.signUp({
    email: emailA,
    password: password,
    options: {
      data: {
        full_name: 'Giáo viên A (Toán)',
        school_name: 'THCS Thăng Long',
        subject: 'Toán học',
      },
    },
  });

  if (errSignUpA) {
    console.error(`   ❌ Lỗi đăng ký tài khoản A: ${errSignUpA.message}`);
    process.exit(1);
  }
  const userA = signUpA.user;
  console.log(`   ✓ Tài khoản A đăng ký thành công (ID: ${userA?.id})`);

  // Đăng ký B
  const clientB = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
  });
  const { data: signUpB, error: errSignUpB } = await clientB.auth.signUp({
    email: emailB,
    password: password,
    options: {
      data: {
        full_name: 'Giáo viên B (Văn)',
        school_name: 'THCS Trưng Vương',
        subject: 'Ngữ văn',
      },
    },
  });

  if (errSignUpB) {
    console.error(`   ❌ Lỗi đăng ký tài khoản B: ${errSignUpB.message}`);
    process.exit(1);
  }
  const userB = signUpB.user;
  console.log(`   ✓ Tài khoản B đăng ký thành công (ID: ${userB?.id})`);

  // Kiểm tra nếu Supabase yêu cầu xác minh email qua hộp thư
  if (!signUpA.session && userA && !userA.confirmed_at) {
    console.log('\n   [LƯU Ý EMAIL CONFIRMATION]:');
    console.log('   Supabase đang bật tính năng "Confirm email" bắt buộc.');
    console.log('   Để test tự động suôn sẻ hoặc trong môi trường dev, bạn có thể:');
    console.log('   Supabase Dashboard -> Authentication -> Providers -> Email -> Tắt "Confirm email".');
  }

  // 5. Kiểm thử Đăng nhập A
  console.log('\n5. KIỂM THỬ ĐĂNG NHẬP VÀ ĐỌC HỒ SƠ:');
  const { data: signInA, error: errSignInA } = await clientA.auth.signInWithPassword({
    email: emailA,
    password: password,
  });

  if (errSignInA) {
    console.log(`   ℹ Đăng nhập trực tiếp yêu cầu xác nhận email: ${errSignInA.message}`);
  } else {
    console.log('   ✓ Tài khoản A đăng nhập thành công!');
    
    // Tự động trigger kiểm tra profile A
    const { data: profileA, error: errProfileA } = await clientA
      .from('profiles')
      .select('*')
      .eq('id', userA.id)
      .single();

    if (errProfileA) {
      console.log(`   ℹ Chưa tải được dòng profile qua trigger (có thể trigger chưa được cài hoặc email chưa xác nhận): ${errProfileA.message}`);
    } else {
      console.log(`   ✓ Trigger hoạt động tốt: Tìm thấy hồ sơ của A: "${profileA.full_name}" - ${profileA.school_name}`);
    }
  }

  // 6. KIỂM THỬ RLS LIÊN TÀI KHOẢN (A KHÔNG THỂ XEM / SỬA HỒ SƠ B)
  console.log('\n6. KIỂM THỬ RLS NGĂN TÀI KHOẢN A TRUY CẬP DỮ LIỆU CỦA B:');
  if (userA && userB && signInA?.session) {
    // A cố đọc hồ sơ của B
    const { data: readBFromA } = await clientA
      .from('profiles')
      .select('*')
      .eq('id', userB.id);

    if (!readBFromA || readBFromA.length === 0) {
      console.log('   ✓ RLS BẢO VỆ THÀNH CÔNG: Tài khoản A không thể đọc hồ sơ của B (trả về rỗng).');
    } else {
      console.error('   ❌ LỖI RLS: Tài khoản A ĐỌC ĐƯỢC hồ sơ của B!');
    }

    // A cố sửa hồ sơ của B
    const { data: updateBFromA, error: errUpdateB } = await clientA
      .from('profiles')
      .update({ full_name: 'A ĐÃ HACK TÊN B' })
      .eq('id', userB.id)
      .select();

    if (errUpdateB || !updateBFromA || updateBFromA.length === 0) {
      console.log('   ✓ RLS BẢO VỆ THÀNH CÔNG: Tài khoản A không thể cập nhật hồ sơ của B.');
    } else {
      console.error('   ❌ LỖI RLS: Tài khoản A SỬA ĐƯỢC hồ sơ của B!');
    }

    // A cố chèn dữ liệu mạo danh B
    const { error: errInsertFakeB } = await clientA
      .from('profiles')
      .insert({
        id: userB.id,
        full_name: 'Fake B',
      });

    if (errInsertFakeB) {
      console.log('   ✓ RLS BẢO VỆ THÀNH CÔNG: Tài khoản A không thể tạo dữ liệu mạo danh ID của B.');
    }
  } else {
    console.log('   ℹ Bỏ qua kiểm thử tương tác trực tiếp A - B do phiên đăng nhập cần xác nhận email.');
  }

  // 7. KIỂM THỬ QUÊN MẬT KHẨU
  console.log('\n7. KIỂM THỬ GỬI YÊU CẦU QUÊN MẬT KHẨU:');
  const { error: resetErr } = await anonClient.auth.resetPasswordForEmail(emailA);
  if (!resetErr) {
    console.log('   ✓ Gửi yêu cầu đặt lại mật khẩu thành công qua Supabase Auth.');
  } else {
    console.log(`   ℹ Yêu cầu đặt lại mật khẩu: ${resetErr.message}`);
  }

  console.log('\n=============================================================');
  console.log(' KẾT THÚC KIỂM THỬ SUPABASE THẬT');
  console.log('=============================================================\n');
}

runVerification().catch((err) => {
  console.error('\nLỗi ngoại lệ trong quá trình kiểm thử:', err);
  process.exit(1);
});
