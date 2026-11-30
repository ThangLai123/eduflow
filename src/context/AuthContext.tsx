import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { clearInMemoryBackupCache } from '../utils/localBackupStorage';
import { clearPwaCachesOnSignOut } from '../utils/pwaManager';
import { formatAuthErrorVi } from '../utils/authErrorUx';
import type { TeacherProfile, EducationLevel } from '../types';

interface AuthContextType {
  user: User | null;
  profile: TeacherProfile | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  signUp: (email: string, password: string, fullName: string, schoolName?: string, subject?: string, educationLevel?: EducationLevel, captchaToken?: string | null) => Promise<{ error: string | null; success: boolean }>;
  signIn: (email: string, password: string, captchaToken?: string | null) => Promise<{ error: string | null; success: boolean }>;
  signInAsDemo: (teacherName?: string, schoolName?: string, subject?: string, educationLevel?: EducationLevel) => Promise<{ error: string | null; success: boolean }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string, captchaToken?: string | null) => Promise<{ error: string | null; success: boolean }>;
  changePassword: (newPassword: string) => Promise<{ error: string | null; success: boolean }>;
  updateProfile: (updates: Partial<TeacherProfile>) => Promise<{ error: string | null; success: boolean }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const LOCAL_SESSION_KEY = 'eduflow_local_session';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<TeacherProfile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const isConfigured = isSupabaseConfigured();

  // Phase 06B: Dedup fetchProfile khi getSession + onAuthStateChange kích hoạt đồng thời
  const inFlightProfileUserIdRef = useRef<string | null>(null);

  // Tải thông tin hồ sơ giáo viên từ bảng profiles
  const fetchProfile = useCallback(async (userId: string, userEmail?: string, userMetadata?: Record<string, any>) => {
    if (!supabase) return;
    if (inFlightProfileUserIdRef.current === userId) return;
    inFlightProfileUserIdRef.current = userId;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, school_name, subject, education_level, created_at, updated_at')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        console.warn('Lỗi khi tải hồ sơ giáo viên:', error.message);
      }

      if (data) {
        setProfile({
          id: data.id,
          email: userEmail || data.email,
          full_name: data.full_name || '',
          school_name: data.school_name || '',
          subject: data.subject || '',
          education_level: data.education_level || null,
          created_at: data.created_at,
          updated_at: data.updated_at,
        });
      } else {
        // Dự phòng khi vừa đăng ký mà trigger chưa hoàn tất hoặc chưa có dòng profile
        const fallbackProfile: TeacherProfile = {
          id: userId,
          email: userEmail,
          full_name: userMetadata?.full_name || '',
          school_name: userMetadata?.school_name || '',
          subject: userMetadata?.subject || '',
          education_level: userMetadata?.education_level || null,
        };
        setProfile(fallbackProfile);

        // Tạo bản ghi profile nếu chưa tồn tại
        await supabase.from('profiles').upsert({
          id: userId,
          full_name: fallbackProfile.full_name,
          school_name: fallbackProfile.school_name,
          subject: fallbackProfile.subject,
          education_level: fallbackProfile.education_level || null,
        });
      }
    } catch (err) {
      console.error('Không thể truy vấn hồ sơ giáo viên:', err);
    } finally {
      if (inFlightProfileUserIdRef.current === userId) {
        inFlightProfileUserIdRef.current = null;
      }
    }
  }, []);

  // Khởi tạo phiên và lắng nghe thay đổi trạng thái xác thực
  useEffect(() => {
    if (!isConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    // Lấy phiên làm việc hiện tại
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!isMounted) return;
      if (session?.user) {
        setSession(session);
        setUser(session.user);
        fetchProfile(session.user.id, session.user.email, session.user.user_metadata).finally(() => {
          if (isMounted) setLoading(false);
        });
      } else {
        const localSaved = localStorage.getItem(LOCAL_SESSION_KEY);
        if (localSaved) {
          try {
            const parsed = JSON.parse(localSaved);
            if (parsed?.user) {
              setUser(parsed.user);
              setProfile(parsed.profile);
            }
          } catch {
            localStorage.removeItem(LOCAL_SESSION_KEY);
          }
        }
        setLoading(false);
      }
    });

    // Lắng nghe sự kiện đăng nhập / đăng xuất / làm mới token
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!isMounted) return;
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        await fetchProfile(session.user.id, session.user.email, session.user.user_metadata);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [isConfigured]);

  // Đăng ký tài khoản mới
  const signUp = async (
    email: string,
    password: string,
    fullName: string,
    schoolName: string = '',
    subject: string = '',
    educationLevel?: EducationLevel,
    captchaToken?: string | null
  ) => {
    if (!isConfigured || !supabase) {
      return {
        error: 'Chưa cấu hình Supabase. Vui lòng cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY trong file .env.local hoặc .env.',
        success: false,
      };
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          ...(captchaToken ? { captchaToken } : {}),
          data: {
            full_name: fullName,
            school_name: schoolName,
            subject: subject,
            education_level: educationLevel || null,
          },
        },
      });

      if (error) {
        return { error: formatAuthErrorVi(error.message, 'Đăng ký tài khoản chưa thành công.'), success: false };
      }

      if (data.user) {
        // Lưu thông tin profile ban đầu
        await supabase.from('profiles').upsert({
          id: data.user.id,
          full_name: fullName,
          school_name: schoolName,
          subject: subject,
          education_level: educationLevel || null,
        });

        await fetchProfile(data.user.id, data.user.email, {
          full_name: fullName,
          school_name: schoolName,
          subject: subject,
          education_level: educationLevel || null,
        });
      }

      return { error: null, success: true };
    } catch (err: any) {
      return { error: err.message || 'Lỗi không xác định khi đăng ký', success: false };
    }
  };

  // Đăng nhập
  const signIn = async (email: string, password: string, captchaToken?: string | null) => {
    if (!isConfigured || !supabase) {
      return {
        error: 'Chưa cấu hình Supabase. Vui lòng cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY trong file .env.local hoặc .env.',
        success: false,
      };
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
        ...(captchaToken ? { options: { captchaToken } } : {}),
      });

      if (error) {
        return { error: formatAuthErrorVi(error.message, 'Đăng ký tài khoản chưa thành công.'), success: false };
      }

      if (data.user) {
        await fetchProfile(data.user.id, data.user.email, data.user.user_metadata);
      }

      return { error: null, success: true };
    } catch (err: any) {
      return { error: err.message || 'Lỗi không xác định khi đăng nhập', success: false };
    }
  };

  // Đăng nhập tài khoản Demo giáo viên (Trải nghiệm nhanh không cần chờ xác thực email)
  const signInAsDemo = async (
    teacherName: string = 'Thầy Nguyễn Văn An',
    schoolName: string = 'THCS Chu Văn An',
    subject: string = 'Toán học',
    educationLevel: EducationLevel = 'lower_secondary'
  ) => {
    const demoUser = {
      id: 'demo-teacher-001',
      app_metadata: {},
      user_metadata: { full_name: teacherName, school_name: schoolName, subject: subject, education_level: educationLevel },
      aud: 'authenticated',
      created_at: new Date().toISOString(),
      email: 'giaovien.demo@eduflow.vn',
      role: 'authenticated',
    } as User;

    const demoProfile: TeacherProfile = {
      id: 'demo-teacher-001',
      email: 'giaovien.demo@eduflow.vn',
      full_name: teacherName,
      school_name: schoolName,
      subject: subject,
      education_level: educationLevel,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    try {
      localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify({ user: demoUser, profile: demoProfile }));
    } catch {
      // ignore
    }

    setUser(demoUser);
    setProfile(demoProfile);
    return { error: null, success: true };
  };

  // Đăng xuất
  const signOut = async () => {
    try {
      localStorage.removeItem(LOCAL_SESSION_KEY);
      clearInMemoryBackupCache();
      await clearPwaCachesOnSignOut();
      if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      setUser(null);
      setProfile(null);
      setSession(null);
    }
  };

  // Quên mật khẩu
  const resetPassword = async (email: string, captchaToken?: string | null) => {
    if (!isConfigured || !supabase) {
      return {
        error: 'Chưa cấu hình Supabase. Vui lòng cấu hình VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY trong file .env.local hoặc .env.',
        success: false,
      };
    }

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
        ...(captchaToken ? { captchaToken } : {}),
      });

      if (error) {
        return { error: formatAuthErrorVi(error.message, 'Không thể gửi email khôi phục mật khẩu.'), success: false };
      }

      return { error: null, success: true };
    } catch (err: any) {
      return { error: formatAuthErrorVi(err?.message, 'Lỗi gửi yêu cầu khôi phục mật khẩu.'), success: false };
    }
  };

  // Đổi mật khẩu cho tài khoản giáo viên đang đăng nhập
  const changePassword = async (newPassword: string) => {
    if (!isConfigured || !supabase || !user || user.id === 'demo-teacher-001') {
      return {
        error: 'Chức năng đổi mật khẩu chỉ áp dụng cho tài khoản giáo viên thật đã đăng nhập.',
        success: false,
      };
    }
    if (newPassword.length < 6) {
      return { error: 'Mật khẩu mới cần có tối thiểu 6 ký tự.', success: false };
    }
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        return { error: formatAuthErrorVi(error.message, 'Không thể đổi mật khẩu lúc này.'), success: false };
      }
      return { error: null, success: true };
    } catch (err: any) {
      return { error: formatAuthErrorVi(err?.message, 'Không thể đổi mật khẩu lúc này.'), success: false };
    }
  };

  // Cập nhật thông tin hồ sơ giáo viên
  const updateProfile = async (updates: Partial<TeacherProfile>) => {
    if (!isConfigured || !supabase || !user) {
      // Hỗ trợ cập nhật cho phiên Demo cục bộ
      if (user?.id === 'demo-teacher-001') {
        const updated = profile ? { ...profile, ...updates } : null;
        setProfile(updated);
        try {
          localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify({ user, profile: updated }));
        } catch {}
        return { error: null, success: true };
      }

      return {
        error: 'Chưa đăng nhập hoặc chưa cấu hình Supabase.',
        success: false,
      };
    }

    try {
      const payload: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };
      if (updates.full_name !== undefined) payload.full_name = updates.full_name;
      if (updates.school_name !== undefined) payload.school_name = updates.school_name;
      if (updates.subject !== undefined) payload.subject = updates.subject;
      if (updates.education_level !== undefined) payload.education_level = updates.education_level;

      const { error } = await supabase
        .from('profiles')
        .update(payload)
        .eq('id', user.id);

      if (error) {
        return { error: formatAuthErrorVi(error.message, 'Đăng ký tài khoản chưa thành công.'), success: false };
      }

      // Đồng bộ user_metadata trên Supabase Auth (tùy chọn nhưng hữu ích)
      if (updates.education_level !== undefined) {
        try {
          await supabase.auth.updateUser({
            data: { education_level: updates.education_level }
          });
        } catch (_metaErr) {
          // Bỏ qua lỗi cập nhật metadata phụ
        }
      }

      setProfile((prev) => (prev ? { ...prev, ...updates } : null));
      return { error: null, success: true };
    } catch (err: any) {
      return { error: err.message || 'Lỗi khi cập nhật thông tin hồ sơ', success: false };
    }
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id, user.email, user.user_metadata);
    }
  };

  const authContextValue = useMemo<AuthContextType>(
    () => ({
      user,
      profile,
      session,
      loading,
      isConfigured,
      signUp,
      signIn,
      signInAsDemo,
      signOut,
      resetPassword,
      changePassword,
      updateProfile,
      refreshProfile,
    }),
    [user, profile, session, loading, isConfigured]
  );

  return (
    <AuthContext.Provider value={authContextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth phải được sử dụng bên trong AuthProvider');
  }
  return context;
};
