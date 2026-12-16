import type { SchoolWideStats, AiCommentaryResult, SchoolReportScope } from '../types';
import { requestAuxiliaryAi } from '../services/aiAuxiliaryService';

/**
 * Sinh nhận xét phân tích chuyên môn dựa trên quy tắc thống kê chuẩn xác (Rule-based Analysis)
 * Đảm bảo 100% tuân thủ số liệu thực tế, không bịa đặt số lượng, tỷ lệ hay tên lớp.
 */
export function generateRuleBasedCommentary(
  stats: SchoolWideStats,
  scope: SchoolReportScope = 'school',
  targetName?: string
): AiCommentaryResult {
  const isSchool = scope === 'school';
  const isGrade = scope === 'grade';
  const isClass = scope === 'class';

  const scopeTitle = isSchool
    ? 'Toàn trường'
    : isGrade
    ? (targetName || 'Khối lớp')
    : `Lớp ${targetName || 'được chọn'}`;

  const modeText = stats.analysisMode === 'score_benchmark'
    ? 'Phân nhóm theo điểm số tham khảo'
    : 'Đánh giá học tập chính thức (TT 22/2021/TT-BGDĐT)';

  // 1. TỔNG QUAN
  let overview = '';
  if (stats.validStudents === 0) {
    overview = `Hiện tại chưa có dữ liệu điểm hợp lệ trong phạm vi ${scopeTitle} (Năm học ${stats.schoolYear}, ${stats.semester}). Vui lòng tải file bảng điểm và hoàn tất cấu hình để xem kết quả.`;
  } else {
    overview = `Báo cáo kết quả học tập ${scopeTitle} (Năm học ${stats.schoolYear}, ${stats.semester}, môn: ${stats.subject}). `;
    if (isSchool) {
      overview += `Dữ liệu ghi nhận từ ${stats.totalClasses} lớp với tổng số ${stats.totalUniqueStudents} học sinh (${stats.validStudents} học sinh có kết quả hợp lệ, ${stats.missingDataCount} bản ghi thiếu hoặc cần xác minh). `;
    } else if (isGrade) {
      overview += `Khối gồm ${stats.totalClasses} lớp đã nộp điểm, tổng cộng ${stats.totalUniqueStudents} học sinh. `;
    } else if (isClass) {
      overview += `Sĩ số lớp ghi nhận ${stats.totalUniqueStudents} học sinh (${stats.validStudents} học sinh có điểm hợp lệ). `;
    }

    if (stats.averageScore !== null) {
      overview += `Điểm trung bình chung đạt ${stats.averageScore.toFixed(2)}/10 (Cao nhất: ${stats.maxScore ?? '-'}, Thấp nhất: ${stats.minScore ?? '-'}).`;
    }
  }

  // 2. PHÂN BỐ KẾT QUẢ
  let distribution = '';
  if (stats.validStudents > 0) {
    if (stats.analysisMode === 'score_benchmark') {
      const b = stats.benchmarkDistribution;
      distribution = `Phân bố học sinh theo các ngưỡng điểm tham khảo:\n` +
        `- Xuất sắc (9.0 - 10.0): ${b.xuatSac.count} học sinh (${b.xuatSac.percentage}%)\n` +
        `- Giỏi (8.0 - <9.0): ${b.gioi.count} học sinh (${b.gioi.percentage}%)\n` +
        `- Khá (6.5 - <8.0): ${b.kha.count} học sinh (${b.kha.percentage}%)\n` +
        `- Trung bình (5.0 - <6.5): ${b.trungBinh.count} học sinh (${b.trungBinh.percentage}%)\n` +
        `- Yếu (< 5.0): ${b.yeu.count} học sinh (${b.yeu.percentage}%)\n` +
        `*(Lưu ý: Phân nhóm theo điểm số mang tính chất tham khảo chuyên môn, không thay thế xếp loại học tập chính thức của Bộ GD&ĐT).*`;
    } else {
      const o = stats.officialDistribution;
      distribution = `Phân bố học sinh theo kết quả đánh giá học tập:\n` +
        `- Mức Tốt: ${o.tot.count} học sinh (${o.tot.percentage}%)\n` +
        `- Mức Khá: ${o.kha.count} học sinh (${o.kha.percentage}%)\n` +
        `- Mức Đạt: ${o.dat.count} học sinh (${o.dat.percentage}%)\n` +
        `- Mức Chưa đạt: ${o.chuaDat.count} học sinh (${o.chuaDat.percentage}%)\n` +
        `- Chưa đủ dữ liệu để xếp loại: ${o.chuaDuDuLieu.count} học sinh.`;
    }
  } else {
    distribution = 'Chưa có dữ liệu để tổng hợp phân bố.';
  }

  // 3. SO SÁNH TƯƠNG QUAN
  let comparison = '';
  if (isSchool && stats.gradeBlocks.length > 0) {
    const sortedGb = [...stats.gradeBlocks].filter((g) => g.averageScore !== null).sort((a, b) => (b.averageScore || 0) - (a.averageScore || 0));
    comparison = `So sánh giữa các khối lớp trong trường:\n`;
    sortedGb.forEach((gb) => {
      comparison += `- ${gb.gradeBlock}: ${gb.classesCount} lớp, ${gb.totalUniqueStudents} HS, Điểm TB: ${gb.averageScore?.toFixed(2) ?? '-'} (Tỷ lệ điểm < 5: ${gb.benchmarkDistribution.yeu.percentage}%)\n`;
    });
  } else if ((isGrade || isSchool) && stats.classes.length > 1) {
    const sortedClasses = [...stats.classes].filter((c) => c.validCount > 0).sort((a, b) => b.averageScore - a.averageScore);
    const topClass = sortedClasses[0];
    const bottomClass = sortedClasses[sortedClasses.length - 1];
    comparison = `So sánh giữa các lớp:\n` +
      `- Lớp có kết quả trung bình cao nhất: ${topClass?.className ?? '-'} (ĐTB: ${topClass?.averageScore ?? '-'}, Tỷ lệ Xuất sắc/Giỏi: ${(topClass ? (topClass.benchmarkDistribution?.xuatSac.percentage || 0) + (topClass.benchmarkDistribution?.gioi.percentage || 0) : 0).toFixed(1)}%).\n` +
      `- Lớp cần cải thiện: ${bottomClass?.className ?? '-'} (ĐTB: ${bottomClass?.averageScore ?? '-'}, Tỷ lệ điểm dưới 5: ${bottomClass?.benchmarkDistribution?.yeu.percentage ?? 0}%).`;
  } else {
    comparison = `Trong phạm vi lớp ${targetName || ''}, dữ liệu phản ánh kết quả nội bộ của lớp đối với các học sinh tham gia kiểm tra.`;
  }

  // 4. ĐIỂM SÁNG NỔI BẬT
  let highlights = '';
  if (stats.validStudents > 0) {
    const goodRate = stats.analysisMode === 'score_benchmark'
      ? (stats.benchmarkDistribution.xuatSac.percentage + stats.benchmarkDistribution.gioi.percentage).toFixed(1)
      : (stats.officialDistribution.tot.percentage + stats.officialDistribution.kha.percentage).toFixed(1);
    
    highlights = `- Tỷ lệ học sinh đạt kết quả Khá trở lên chiếm ${goodRate}%, phản ánh nỗ lực học tập và giảng dạy tích cực.\n` +
      `- Điểm số cao nhất ghi nhận: ${stats.maxScore ?? '-'}/10.\n` +
      `- Dữ liệu tổng hợp từ ${stats.validStudents} lượt đánh giá hợp lệ, bảo đảm tính minh bạch và chuẩn mực thống kê.`;
  } else {
    highlights = 'Chưa có thông tin điểm sáng.';
  }

  // 5. CÁC VẤN ĐỀ CẦN QUAN TÂM
  let attentionAreas = '';
  if (stats.validStudents > 0) {
    const lowRate = stats.analysisMode === 'score_benchmark'
      ? stats.benchmarkDistribution.yeu.percentage
      : stats.officialDistribution.chuaDat.percentage;

    const alertClasses = stats.classes.filter((c) => c.isLowScoreAlert);

    attentionAreas = `- Tỷ lệ học sinh ở nhóm cần phụ đạo (Điểm dưới 5 / Chưa đạt): ${lowRate}% (${stats.analysisMode === 'score_benchmark' ? stats.benchmarkDistribution.yeu.count : stats.officialDistribution.chuaDat.count} học sinh).\n`;
    if (alertClasses.length > 0) {
      attentionAreas += `- Các lớp có tỷ lệ điểm dưới 5 đáng lưu ý (>= 15%): ${alertClasses.map((c) => `${c.className} (${c.lowScoreRate}%)`).join(', ')}.\n`;
    }
    if (stats.missingDataCount > 0) {
      attentionAreas += `- Có ${stats.missingDataCount} bản ghi thiếu điểm hoặc không hợp lệ cần giáo viên bộ môn rà soát cập nhật lại.`;
    }
  } else {
    attentionAreas = 'Chưa phát hiện vấn đề cần lưu ý do chưa có dữ liệu hợp lệ.';
  }

  // 6. ĐỊNH HƯỚNG GIẢI PHÁP CHO BGH
  let recommendations = '';
  recommendations = `- Tổ chức họp chuyên môn phân tích nguyên nhân tại các lớp có tỷ lệ điểm dưới 5 còn cao để xây dựng kế hoạch bồi dưỡng kịp thời.\n` +
    `- Tăng cường kiểm tra, đánh giá thường xuyên nhằm phát hiện sớm các khoảng trống kiến thức của học sinh ở nhóm Trung bình và Yếu.\n` +
    `- Tiếp tục phát huy thế mạnh của các lớp có thành tích cao, tạo phong trào học tập thi đua giữa các khối lớp.\n` +
    `- Đôn đốc hoàn thiện các bản ghi còn thiếu trước khi chốt dữ liệu báo cáo chính thức cuối kỳ.`;

  const fullMarkdown = `### BÁO CÁO NHẬN XÉT & PHÂN TÍCH KẾT QUẢ HỌC TẬP (${scopeTitle.toUpperCase()})
*Năm học: ${stats.schoolYear} | Kỳ: ${stats.semester} | Môn: ${stats.subject}*
*Chế độ: ${modeText}*

#### 1. Tổng quan kết quả học tập
${overview}

#### 2. Phân bố số lượng và tỷ lệ học sinh
${distribution}

#### 3. So sánh tương quan
${comparison}

#### 4. Điểm sáng nổi bật
${highlights}

#### 5. Nhóm kết quả cần Ban Giám Hiệu quan tâm
${attentionAreas}

#### 6. Đề xuất định hướng giải pháp chuyên môn
${recommendations}
`;

  return {
    scopeText: scopeTitle,
    modeText,
    overview,
    distribution,
    comparison,
    highlights,
    attentionAreas,
    recommendations,
    isAiGenerated: false,
    providerNote: 'Phân tích Quy tắc Chuyên môn EduFlow (Chế độ độc lập – Không gửi dữ liệu cá nhân ra ngoài)',
    fullMarkdown
  };
}

export async function generateLearningCommentary(
  stats: SchoolWideStats, scope: SchoolReportScope, targetName?: string, signal?: AbortSignal,
): Promise<AiCommentaryResult> {
  if (stats.averageScore === null || stats.validStudents === 0) throw new Error('Chưa có đủ số liệu điểm tổng hợp để nhận xét.');
  const benchmark = stats.benchmarkDistribution;
  const official = stats.officialDistribution;
  const counts = stats.analysisMode === 'score_benchmark'
    ? [benchmark.xuatSac, benchmark.gioi, benchmark.kha, benchmark.trungBinh, benchmark.yeu].map((group) => group.count)
    : [official.tot, official.kha, official.dat, official.chuaDat].map((group) => group.count);
  const analysis = await requestAuxiliaryAi<Pick<AiCommentaryResult, 'highlights' | 'attentionAreas' | 'recommendations'>>(
    'analytics.commentary', { scope, mode: stats.analysisMode, average: stats.averageScore, counts }, signal,
  );
  const measured = generateRuleBasedCommentary(stats, scope, targetName);
  const report = measured.fullMarkdown.split('#### 4. Điểm sáng nổi bật')[0];
  return {
    ...measured, ...analysis, isAiGenerated: true,
    providerNote: 'Nhận xét OpenAI dựa trên số liệu tổng hợp đã tính trong EduFlow',
    fullMarkdown: [
      report.trimEnd(), '#### 4. Điểm sáng nổi bật', analysis.highlights,
      '#### 5. Nhóm kết quả cần Ban Giám Hiệu quan tâm', analysis.attentionAreas,
      '#### 6. Đề xuất định hướng giải pháp chuyên môn', analysis.recommendations,
    ].join('\n\n'),
  };
}
