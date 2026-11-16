import type { GeneratedExam } from '../types';
import { normalizeMathText } from './examPdfExporter';

export interface ExamWordExportOptions {
  mode?: 'exam_only' | 'answers_only' | 'combined';
}

/**
 * XUẤT ĐỀ KIỂM TRA RA FILE MICROSOFT WORD (.DOCX / .DOC)
 * Hỗ trợ định dạng tài liệu chuẩn giáo dục Việt Nam:
 * - Khung tiêu đề trường / tổ chuyên môn / mã đề
 * - 4 dạng câu hỏi: Trắc nghiệm 4 lựa chọn, Đúng/Sai đa mệnh đề, Trả lời ngắn, Tự luận
 * - Ngắt trang sang phần ĐÁP ÁN & HƯỚNG DẪN CHẤM (Rubric)
 * - MA TRẬN ĐỀ THI & BẢNG ĐẶC TẢ GDPT 2018
 */

export function exportExamToWord(exam: GeneratedExam, options?: ExamWordExportOptions): void {
  const mode = options?.mode || 'combined';

  const sanitize = (text?: string): string => {
    if (!text) return '';
    const normalized = normalizeMathText(text);
    return normalized
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/\n/g, '<br/>');
  };

  const getQuestionTypeLabel = (type: string): string => {
    switch (type) {
      case 'mcq': return 'Trắc nghiệm nhiều lựa chọn';
      case 'true_false': return 'Đúng / Sai nhiều mệnh đề';
      case 'short_answer': return 'Trả lời ngắn';
      case 'essay': return 'Tự luận';
      default: return 'Câu hỏi';
    }
  };

  // 1. Phân nhóm câu hỏi theo từng phần chuẩn GDPT 2025
  const mcqQuestions = exam.questions.filter(q => q.type === 'mcq');
  const tfQuestions = exam.questions.filter(q => q.type === 'true_false');
  const saQuestions = exam.questions.filter(q => q.type === 'short_answer');
  const essayQuestions = exam.questions.filter(q => q.type === 'essay');

  // HTML template mô phỏng tài liệu Word chuẩn với CSS in ấn
  const htmlContent = `
<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8">
  <title>${sanitize(exam.title)}</title>
  <style>
    @page Section1 {
      size: 210mm 297mm; /* A4 */
      margin: 20mm 20mm 20mm 20mm;
      mso-header-margin: 10mm;
      mso-footer-margin: 10mm;
    }
    div.Section1 { page: Section1; }
    body {
      font-family: 'Times New Roman', Times, serif;
      font-size: 13pt;
      line-height: 1.35;
      color: #000;
    }
    .header-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 15px;
    }
    .header-table td {
      vertical-align: top;
      text-align: center;
      padding: 4px;
    }
    .exam-title {
      font-size: 14pt;
      font-weight: bold;
      text-transform: uppercase;
      margin: 8px 0 4px 0;
    }
    .exam-sub {
      font-size: 12pt;
      font-style: italic;
    }
    .student-info {
      width: 100%;
      border: 1px dashed #666;
      padding: 8px 12px;
      margin: 10px 0 15px 0;
      font-size: 12pt;
    }
    .section-header {
      font-size: 13pt;
      font-weight: bold;
      margin-top: 15px;
      margin-bottom: 8px;
      text-transform: uppercase;
      background-color: #f2f2f2;
      padding: 4px 8px;
      border-left: 4px solid #173B83;
    }
    .question-block {
      margin-bottom: 14px;
      page-break-inside: avoid;
    }
    .q-number {
      font-weight: bold;
    }
    .mcq-options {
      margin-left: 20px;
      margin-top: 4px;
    }
    .opt-item {
      display: inline-block;
      width: 48%;
      margin-bottom: 4px;
    }
    .tf-table, .rubric-table, .matrix-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      margin-bottom: 10px;
      font-size: 12pt;
    }
    .tf-table th, .tf-table td,
    .rubric-table th, .rubric-table td,
    .matrix-table th, .matrix-table td {
      border: 1px solid #333;
      padding: 6px 8px;
      vertical-align: middle;
    }
    .tf-table th, .rubric-table th, .matrix-table th {
      background-color: #eaeaea;
      text-align: center;
      font-weight: bold;
    }
    .page-break {
      page-break-before: always;
      mso-break-type: page-break;
    }
    .solution-box {
      background-color: #f8fafc;
      border-left: 3px solid #10b981;
      padding: 6px 12px;
      margin-top: 4px;
      font-style: italic;
    }
  </style>
</head>
<body>
  <div class="Section1">
    ${mode !== 'answers_only' ? `
    <!-- KHUNG TIÊU ĐỀ TRƯỜNG & MÃ ĐỀ -->
    <table class="header-table">
      <tr>
        <td style="width: 45%;">
          <strong>SỞ GIÁO DỤC VÀ ĐÀO TẠO</strong><br/>
          <strong>TRƯỜNG THCS &amp; THPT EDUFLOW</strong><br/>
          <em>(Đề thi có ${exam.questions.length} câu)</em>
        </td>
        <td style="width: 55%;">
          <div class="exam-title">KIỂM TRA ${sanitize(exam.subject.toUpperCase())} – LỚP ${sanitize(exam.grade)}</div>
          <div class="exam-sub">Năm học 2025 - 2026</div>
          <div><strong>Thời gian làm bài:</strong> ${exam.durationMinutes} phút <em>(Không kể thời gian phát đề)</em></div>
          <div><strong>Mã đề thi:</strong> [${exam.variantCode || '101'}]</div>
        </td>
      </tr>
    </table>

    <!-- KHUNG THÔNG TIN HỌC SINH -->
    <table class="student-info">
      <tr>
        <td style="width: 60%;">Họ và tên thí sinh: ............................................................................</td>
        <td style="width: 40%;">Lớp: ........................</td>
      </tr>
      <tr>
        <td>Số báo danh: .....................................................................................</td>
        <td>Phòng thi: .................</td>
      </tr>
    </table>

    <hr style="border: 0; border-top: 1px solid #333; margin-bottom: 12px;" />

    <!-- PHẦN I: TRẮC NGHIỆM NHIỀU LỰA CHỌN -->
    ${mcqQuestions.length > 0 ? `
      <div class="section-header">PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${mcqQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh trả lời từ câu 1 đến câu ${mcqQuestions.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.</p>
      ${mcqQuestions.map((q, idx) => `
        <div class="question-block">
          <div><span class="q-number">Câu ${idx + 1} (${q.points}đ):</span> ${sanitize(q.questionText)}</div>
          ${q.options && q.options.length > 0 ? `
            <div class="mcq-options">
              ${q.options.map(opt => `<div class="opt-item">${sanitize(opt)}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      `).join('')}
    ` : ''}

    <!-- PHẦN II: ĐÚNG / SAI NHIỀU MỆNH ĐỀ -->
    ${tfQuestions.length > 0 ? `
      <div class="section-header">PHẦN II. Câu trắc nghiệm đúng sai (${tfQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh trả lời các câu hỏi sau. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai.</p>
      ${tfQuestions.map((q, idx) => `
        <div class="question-block">
          <div><span class="q-number">Câu ${mcqQuestions.length + idx + 1} (${q.points}đ):</span> ${sanitize(q.questionText)}</div>
          ${q.subQuestions && q.subQuestions.length > 0 ? `
            <table class="tf-table">
              <thead>
                <tr>
                  <th style="width: 10%;">Ý</th>
                  <th style="width: 70%;">Khẳng định / Mệnh đề</th>
                  <th style="width: 10%;">Đúng</th>
                  <th style="width: 10%;">Sai</th>
                </tr>
              </thead>
              <tbody>
                ${q.subQuestions.map(sub => `
                  <tr>
                    <td style="text-align: center; font-weight: bold;">${sanitize(sub.id || '')}</td>
                    <td>${sanitize(sub.statement)}</td>
                    <td></td>
                    <td></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : ''}
        </div>
      `).join('')}
    ` : ''}

    <!-- PHẦN III: TRẢ LỜI NGẮN -->
    ${saQuestions.length > 0 ? `
      <div class="section-header">PHẦN III. Câu trắc nghiệm trả lời ngắn (${saQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh điền kết quả hoặc đáp số vào ô trống tương ứng.</p>
      ${saQuestions.map((q, idx) => `
        <div class="question-block">
          <div><span class="q-number">Câu ${mcqQuestions.length + tfQuestions.length + idx + 1} (${q.points}đ):</span> ${sanitize(q.questionText)}</div>
          <div style="margin-top: 6px; padding: 6px 12px; border: 1px solid #aaa; width: 250px; background-color: #fafafa;">
            Đáp số: ................................................................
          </div>
        </div>
      `).join('')}
    ` : ''}

    <!-- PHẦN IV: TỰ LUẬN -->
    ${essayQuestions.length > 0 ? `
      <div class="section-header">PHẦN IV. Tự luận (${essayQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh trình bày chi tiết lời giải vào giấy làm bài.</p>
      ${essayQuestions.map((q, idx) => `
        <div class="question-block">
          <div><span class="q-number">Câu ${mcqQuestions.length + tfQuestions.length + saQuestions.length + idx + 1} (${q.points}đ):</span> ${sanitize(q.questionText)}</div>
          <div style="margin-top: 8px; min-height: 80px; border-bottom: 1px dotted #ccc;">
            <em>(Bài làm của thí sinh)</em>
          </div>
        </div>
      `).join('')}
    ` : ''}

    <div style="text-align: center; margin-top: 30px; font-weight: bold;">
      -------------------- HẾT --------------------<br/>
      <span style="font-size: 10pt; font-weight: normal; font-style: italic;">(Cán bộ coi thi không giải thích gì thêm)</span>
    </div>
    ` : ''}

    <!-- ===================================================================== -->
    <!-- PHẦN ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM (NGẮT TRANG NẾU CÓ CẢ 2 PHẦN) -->
    <!-- ===================================================================== -->
    ${mode !== 'exam_only' ? `
    ${mode === 'combined' ? '<div class="page-break"></div>' : ''}

    <table class="header-table">
      <tr>
        <td style="width: 45%;">
          <strong>TRƯỜNG THCS &amp; THPT EDUFLOW</strong><br/>
          <strong>TỔ BỘ MÔN: ${sanitize(exam.subject.toUpperCase())}</strong>
        </td>
        <td style="width: 55%;">
          <div class="exam-title">ĐÁP ÁN &amp; HƯỚNG DẪN CHẤM</div>
          <div class="exam-sub">Môn: ${sanitize(exam.subject)} - Lớp ${sanitize(exam.grade)} | Mã đề: ${exam.variantCode || '101'}</div>
          <div><strong>Thang điểm chuẩn:</strong> ${exam.totalScore} điểm</div>
        </td>
      </tr>
    </table>

    <hr style="border: 0; border-top: 2px solid #173B83; margin-bottom: 15px;" />

    <!-- BẢNG ĐÁP ÁN TRẮC NGHIỆM -->
    ${mcqQuestions.length > 0 ? `
      <h3 style="color: #173B83; margin-bottom: 6px;">1. BẢNG ĐÁP ÁN PHẦN I (TRẮC NGHIỆM)</h3>
      <table class="tf-table" style="text-align: center;">
        <thead>
          <tr>
            ${mcqQuestions.map((_, i) => `<th>Câu ${i + 1}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          <tr>
            ${mcqQuestions.map(q => `<td style="font-weight: bold; color: #0284c7;">${sanitize(q.correctAnswer)}</td>`).join('')}
          </tr>
        </tbody>
      </table>
    ` : ''}

    <!-- ĐÁP ÁN CHI TIẾT VÀ RUBRIC CHẤM TỪNG CÂU -->
    <h3 style="color: #173B83; margin-top: 20px; margin-bottom: 8px;">2. HƯỚNG DẪN CHẤM CHI TIẾT TỪNG CÂU</h3>

    ${exam.questions.map((q, idx) => `
      <div style="margin-bottom: 18px; padding-bottom: 12px; border-bottom: 1px solid #e2e8f0;">
        <div>
          <strong>Câu ${idx + 1} (${q.points}đ)</strong> 
          <span style="font-size: 11pt; color: #475569;">[${getQuestionTypeLabel(q.type)} • Mức: ${q.level}]</span>:
        </div>
        <div style="margin-top: 4px; color: #1e293b;">${sanitize(q.questionText)}</div>

        ${q.type === 'mcq' ? `
          <div style="margin-top: 4px;"><strong>Đáp án đúng:</strong> <span style="font-weight: bold; color: #059669;">${sanitize(q.correctAnswer)}</span></div>
        ` : ''}

        ${q.type === 'true_false' && q.subQuestions ? `
          <div style="margin-top: 6px;">
            <strong>Đáp án mệnh đề:</strong>
            <table class="tf-table">
              <thead>
                <tr>
                  <th style="width: 15%;">Mệnh đề</th>
                  <th style="width: 55%;">Nội dung</th>
                  <th style="width: 15%;">Đáp án</th>
                  <th style="width: 15%;">Điểm</th>
                </tr>
              </thead>
              <tbody>
                ${q.subQuestions.map(sub => `
                  <tr>
                    <td style="text-align: center; font-weight: bold;">${sanitize(sub.id || '')}</td>
                    <td>${sanitize(sub.statement)}</td>
                    <td style="text-align: center; font-weight: bold; color: ${sub.correctAnswer === 'Đúng' ? '#059669' : '#dc2626'};">${sanitize(sub.correctAnswer)}</td>
                    <td style="text-align: center;">${sub.points || 0.25}đ</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}

        ${q.type === 'short_answer' ? `
          <div style="margin-top: 4px;"><strong>Đáp số chuẩn:</strong> <span style="font-weight: bold; color: #0284c7;">${sanitize(q.correctAnswer)}</span></div>
        ` : ''}

        ${q.solutionExplanation ? `
          <div class="solution-box">
            <strong>Lời giải / Giải thích:</strong> ${sanitize(q.solutionExplanation)}
          </div>
        ` : ''}

        ${q.answerRubric && q.answerRubric.criteria ? `
          <div style="margin-top: 8px;">
            <strong>Tiêu chí chấm Rubric (Tự luận):</strong>
            <table class="rubric-table">
              <thead>
                <tr>
                  <th style="width: 75%;">Tiêu chí đánh giá / Bước giải</th>
                  <th style="width: 25%;">Điểm thành phần</th>
                </tr>
              </thead>
              <tbody>
                ${q.answerRubric.criteria.map((c: any) => `
                  <tr>
                    <td>${sanitize(c.criterion || c.step || '')}</td>
                    <td style="text-align: center; font-weight: bold;">${c.points}đ</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>
    `).join('')}

    <!-- MA TRẬN ĐỀ THI -->
    ${exam.matrix && exam.matrix.length > 0 ? `
      <div class="page-break"></div>
      <h3 style="color: #173B83; margin-bottom: 8px;">3. MA TRẬN ĐỀ THI THEO CHUẨN GDPT 2018</h3>
      <table class="matrix-table">
        <thead>
          <tr>
            <th rowspan="2" style="width: 30%;">Chủ đề / Đơn vị kiến thức</th>
            <th colspan="2">Nhận biết</th>
            <th colspan="2">Thông hiểu</th>
            <th colspan="2">Vận dụng</th>
            <th colspan="2">Vận dụng cao</th>
            <th colspan="2">Tổng cộng</th>
          </tr>
          <tr>
            <th>Số câu</th><th>Điểm</th>
            <th>Số câu</th><th>Điểm</th>
            <th>Số câu</th><th>Điểm</th>
            <th>Số câu</th><th>Điểm</th>
            <th>Số câu</th><th>Điểm</th>
          </tr>
        </thead>
        <tbody>
          ${exam.matrix.map(m => `
            <tr>
              <td><strong>${sanitize(m.topic)}</strong></td>
              <td style="text-align: center;">${m.recognitionCount}</td><td style="text-align: center;">${m.recognitionPoints}đ</td>
              <td style="text-align: center;">${m.understandingCount}</td><td style="text-align: center;">${m.understandingPoints}đ</td>
              <td style="text-align: center;">${m.applicationCount}</td><td style="text-align: center;">${m.applicationPoints}đ</td>
              <td style="text-align: center;">${m.advancedCount}</td><td style="text-align: center;">${m.advancedPoints}đ</td>
              <td style="text-align: center; font-weight: bold;">${m.totalQuestions}</td>
              <td style="text-align: center; font-weight: bold; color: #173B83;">${m.totalPoints}đ</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : ''}
    ` : ''}
  </div>
</body>
</html>
  `;

  // 2. Kích hoạt tải về tệp Microsoft Word (.doc mở hoàn hảo trong MS Word / Google Docs)
  const blob = new Blob(['\ufeff', htmlContent], {
    type: 'application/msword;charset=utf-8'
  });

  const sanitizedTitle = exam.title
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_');
  let suffix = 'DeKiemTra';
  if (mode === 'answers_only') suffix = 'DapAn';
  else if (mode === 'combined') suffix = 'De_Kem_DapAn';

  const fileName = `EduFlow_${suffix}_${sanitizedTitle}_${exam.grade}_Ma${exam.variantCode || '101'}.doc`;

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    URL.createObjectURL(blob);
  }
}
