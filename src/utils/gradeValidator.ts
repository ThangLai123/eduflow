import type { RowStatus } from '../types';

export interface ScoreValidationResult {
  isValid: boolean;
  numericValue: number | null;
  errorMessage?: string;
}

/**
 * Chuẩn hóa và kiểm tra điểm số:
 * - Thang điểm 0 - 10
 * - Tối đa 1 chữ số thập phân
 * - Chấp nhận cả dấu phẩy (,) và dấu chấm (.)
 * - KHÔNG tự động làm tròn nếu sai định dạng
 */
export function validateScore(rawScore: string): ScoreValidationResult {
  const trimmed = rawScore.trim();

  if (!trimmed) {
    return { isValid: false, numericValue: null, errorMessage: 'Chưa nhập điểm' };
  }

  // Chuẩn hóa dấu phẩy thành dấu chấm
  const normalized = trimmed.replace(',', '.');

  // Kiểm tra nếu có ký tự không hợp lệ hoặc nhiều dấu chấm
  if (!/^[-+]?[0-9]*\.?[0-9]+$/.test(normalized)) {
    return {
      isValid: false,
      numericValue: null,
      errorMessage: 'Ký tự không phải là số hợp lệ'
    };
  }

  const num = Number(normalized);

  if (isNaN(num)) {
    return { isValid: false, numericValue: null, errorMessage: 'Giá trị không xác định' };
  }

  // Điểm âm
  if (num < 0) {
    return { isValid: false, numericValue: null, errorMessage: 'Điểm không được âm' };
  }

  // Điểm lớn hơn 10
  if (num > 10) {
    return { isValid: false, numericValue: null, errorMessage: 'Điểm không được vượt quá 10' };
  }

  // Kiểm tra số chữ số thập phân: tối đa 1 chữ số
  if (normalized.includes('.')) {
    const parts = normalized.split('.');
    const decimalPart = parts[1] || '';
    if (decimalPart.length > 1) {
      // Ví dụ: 8.55 hoặc 8,55 -> KHÔNG tự làm tròn, báo lỗi
      return {
        isValid: false,
        numericValue: null,
        errorMessage: 'Tối đa một chữ số thập phân (không tự làm tròn)'
      };
    }
  }

  // Thỏa mãn chuẩn: thang 0 - 10, tối đa 1 chữ số thập phân
  return {
    isValid: true,
    numericValue: num
  };
}

/**
 * Đánh giá trạng thái của một dòng học sinh
 */
export function evaluateRow(
  studentName: string,
  rawScore: string
): {
  status: RowStatus;
  statusMessage: string;
  numericValue: number | null;
} {
  const hasName = studentName.trim().length > 0;
  const hasScore = rawScore.trim().length > 0;

  // 1. Dòng hoàn toàn trống
  if (!hasName && !hasScore) {
    return {
      status: 'empty',
      statusMessage: 'Dòng trống',
      numericValue: null
    };
  }

  // 2. Có họ tên nhưng thiếu điểm
  if (hasName && !hasScore) {
    return {
      status: 'missing_score',
      statusMessage: 'Thiếu điểm',
      numericValue: null
    };
  }

  // 3. Có điểm nhưng thiếu họ tên
  if (!hasName && hasScore) {
    const scoreVal = validateScore(rawScore);
    return {
      status: 'missing_name',
      statusMessage: 'Thiếu họ tên',
      numericValue: scoreVal.numericValue
    };
  }

  // 4. Có cả họ tên và điểm -> Kiểm tra điểm hợp lệ
  const scoreResult = validateScore(rawScore);
  if (!scoreResult.isValid) {
    return {
      status: 'invalid_score',
      statusMessage: scoreResult.errorMessage || 'Điểm không hợp lệ',
      numericValue: null
    };
  }

  // 5. Hợp lệ hoàn toàn
  return {
    status: 'valid',
    statusMessage: 'Hợp lệ',
    numericValue: scoreResult.numericValue
  };
}
