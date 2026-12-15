/**
 * Năm học hiện tại theo lịch Việt Nam: năm học mới bắt đầu từ tháng 8.
 * Ví dụ: 15/12/2026 -> "2026-2027"; 10/05/2027 -> "2026-2027".
 * Dùng làm giá trị mặc định thay cho năm học viết cứng.
 */
export function getCurrentSchoolYear(now: Date = new Date()): string {
  const y = now.getFullYear();
  const start = now.getMonth() >= 7 ? y : y - 1;
  return `${start}-${start + 1}`;
}

/** Học kỳ theo ngày: tháng 8 → tháng 1 là Học kỳ I, còn lại Học kỳ II. */
export function getSemesterForDate(date: Date = new Date()): 'Học kỳ I' | 'Học kỳ II' {
  const m = date.getMonth();
  return m >= 7 || m === 0 ? 'Học kỳ I' : 'Học kỳ II';
}
