import type {
  ExcelRawRecord,
  BenchmarkCutoffs,
  SchoolWideStats,
  GradeBlockAggregateItem,
  ClassBreakdownItem,
  GroupDistribution,
  OfficialDistribution,
  SchoolReportScope,
  AnalysisMode,
  ScoreDistribution
} from '../types';
import {
  DEFAULT_BENCHMARK_CUTOFFS,
  classifyBenchmarkScore,
  classifyOfficialEvaluation,
  detectGradeBlock,
  getStudentUniqueKey
} from './gradeClassifier';
import { getCurrentSchoolYear } from './schoolYear';

/**
 * Tính toán phân bố theo nhóm điểm tham khảo (Mode A)
 * Công thức: Tỷ lệ (%) = (số HS thuộc nhóm / tổng số HS có kết quả hợp lệ) * 100
 */
export function calculateGroupDistribution(
  validRecords: ExcelRawRecord[],
  cutoffs: BenchmarkCutoffs = DEFAULT_BENCHMARK_CUTOFFS
): GroupDistribution {
  const counts = {
    xuatSac: 0,
    gioi: 0,
    kha: 0,
    trungBinh: 0,
    yeu: 0
  };

  validRecords.forEach((r) => {
    if (r.scoreNumeric === null || r.scoreNumeric === undefined) return;
    const group = classifyBenchmarkScore(r.scoreNumeric, cutoffs);
    if (group === 'xuat_sac') counts.xuatSac++;
    else if (group === 'gioi') counts.gioi++;
    else if (group === 'kha') counts.kha++;
    else if (group === 'trung_binh') counts.trungBinh++;
    else if (group === 'yeu') counts.yeu++;
  });

  const total = validRecords.length;

  return {
    xuatSac: {
      count: counts.xuatSac,
      percentage: total > 0 ? Number(((counts.xuatSac / total) * 100).toFixed(1)) : 0
    },
    gioi: {
      count: counts.gioi,
      percentage: total > 0 ? Number(((counts.gioi / total) * 100).toFixed(1)) : 0
    },
    kha: {
      count: counts.kha,
      percentage: total > 0 ? Number(((counts.kha / total) * 100).toFixed(1)) : 0
    },
    trungBinh: {
      count: counts.trungBinh,
      percentage: total > 0 ? Number(((counts.trungBinh / total) * 100).toFixed(1)) : 0
    },
    yeu: {
      count: counts.yeu,
      percentage: total > 0 ? Number(((counts.yeu / total) * 100).toFixed(1)) : 0
    }
  };
}

/**
 * Tính toán phân bố kết quả đánh giá học tập chính thức (Mode B)
 */
export function calculateOfficialDistribution(validRecords: ExcelRawRecord[]): OfficialDistribution {
  const counts = {
    tot: 0,
    kha: 0,
    dat: 0,
    chuaDat: 0,
    chuaDuDuLieu: 0
  };

  validRecords.forEach((r) => {
    const level = r.officialEvaluation || classifyOfficialEvaluation(r.scoreRaw);
    if (level === 'tot') counts.tot++;
    else if (level === 'kha') counts.kha++;
    else if (level === 'dat') counts.dat++;
    else if (level === 'chua_dat') counts.chuaDat++;
    else counts.chuaDuDuLieu++;
  });

  const totalAssessed = counts.tot + counts.kha + counts.dat + counts.chuaDat;

  return {
    tot: {
      count: counts.tot,
      percentage: totalAssessed > 0 ? Number(((counts.tot / totalAssessed) * 100).toFixed(1)) : 0
    },
    kha: {
      count: counts.kha,
      percentage: totalAssessed > 0 ? Number(((counts.kha / totalAssessed) * 100).toFixed(1)) : 0
    },
    dat: {
      count: counts.dat,
      percentage: totalAssessed > 0 ? Number(((counts.dat / totalAssessed) * 100).toFixed(1)) : 0
    },
    chuaDat: {
      count: counts.chuaDat,
      percentage: totalAssessed > 0 ? Number(((counts.chuaDat / totalAssessed) * 100).toFixed(1)) : 0
    },
    chuaDuDuLieu: {
      count: counts.chuaDuDuLieu,
      percentage: 0 // Hiển thị riêng, không đưa vào mẫu số của tỷ lệ phân bố
    }
  };
}

/**
 * Tính toán thống kê chi tiết cho một lớp học
 */
export function calculateClassStats(
  className: string,
  records: ExcelRawRecord[],
  cutoffs: BenchmarkCutoffs = DEFAULT_BENCHMARK_CUTOFFS
): ClassBreakdownItem {
  const classRecs = records.filter(
    (r) => (r.className || 'Chung').trim().toLowerCase() === className.trim().toLowerCase()
  );

  const allValidRecords = classRecs.filter((r) => r.status === 'valid');
  const validRecords = classRecs.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
  const errorRecords = classRecs.filter((r) => r.status !== 'valid');

  // Đếm học sinh duy nhất trong lớp (không tính trùng 1 học sinh nhiều lần nếu có nhiều môn)
  const uniqueStudentsSet = new Set<string>();
  classRecs.forEach((r) => {
    uniqueStudentsSet.add(getStudentUniqueKey(r));
  });

  let sum = 0;
  let minScore = 10;
  let maxScore = 0;

  const scoreDist: ScoreDistribution = { under5: 0, from5To7: 0, from7To9: 0, from9To10: 0 };

  validRecords.forEach((r) => {
    const s = r.scoreNumeric as number;
    sum += s;
    if (s < minScore) minScore = s;
    if (s > maxScore) maxScore = s;

    if (s < 5) scoreDist.under5++;
    else if (s < 7) scoreDist.from5To7++;
    else if (s < 9) scoreDist.from7To9++;
    else scoreDist.from9To10++;
  });

  const validCount = validRecords.length;
  const averageScore = validCount > 0 ? Number((sum / validCount).toFixed(2)) : 0;
  const gradeBlock = classRecs[0]?.gradeBlock || detectGradeBlock(className);

  const benchmarkDistribution = calculateGroupDistribution(validRecords, cutoffs);
  const officialDistribution = calculateOfficialDistribution(allValidRecords);

  const lowScoreRate = benchmarkDistribution.yeu.percentage;
  const isLowScoreAlert = lowScoreRate >= 15.0; // Cảnh báo khi tỷ lệ điểm yếu >= 15%

  return {
    className,
    gradeBlock,
    validCount,
    averageScore,
    minScore: validCount > 0 ? minScore : 0,
    maxScore: validCount > 0 ? maxScore : 0,
    distribution: scoreDist,
    benchmarkDistribution,
    officialDistribution,
    missingDataCount: errorRecords.length,
    totalStudents: uniqueStudentsSet.size,
    isLowScoreAlert,
    lowScoreRate
  };
}

/**
 * Tính toán thống kê theo từng Khối lớp
 */
export function calculateGradeBlockStats(
  gradeBlock: string,
  records: ExcelRawRecord[],
  cutoffs: BenchmarkCutoffs = DEFAULT_BENCHMARK_CUTOFFS
): GradeBlockAggregateItem {
  const blockRecs = records.filter((r) => {
    const gb = r.gradeBlock || detectGradeBlock(r.className);
    return gb.toLowerCase() === gradeBlock.toLowerCase();
  });

  // Tìm các lớp thuộc khối này
  const classNames = Array.from(new Set(blockRecs.map((r) => (r.className || 'Chung').trim()))).sort();
  const classItems = classNames.map((cls) => calculateClassStats(cls, blockRecs, cutoffs));

  const allValidRecords = blockRecs.filter((r) => r.status === 'valid');
  const validRecords = blockRecs.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
  const errorRecords = blockRecs.filter((r) => r.status !== 'valid');

  // Đếm học sinh duy nhất trong toàn khối
  const uniqueStudentKeys = new Set<string>();
  blockRecs.forEach((r) => {
    uniqueStudentKeys.add(getStudentUniqueKey(r));
  });

  let sum = 0;
  let minScore = 10;
  let maxScore = 0;

  validRecords.forEach((r) => {
    const s = r.scoreNumeric as number;
    sum += s;
    if (s < minScore) minScore = s;
    if (s > maxScore) maxScore = s;
  });

  const validCount = validRecords.length;
  const averageScore = validCount > 0 ? Number((sum / validCount).toFixed(2)) : null;

  const lowPerformingClasses = classItems.filter((c) => c.isLowScoreAlert).map((c) => c.className);

  return {
    gradeBlock,
    classesCount: classNames.length,
    totalUniqueStudents: uniqueStudentKeys.size,
    validStudents: validCount,
    missingDataCount: errorRecords.length,
    averageScore,
    minScore: validCount > 0 ? minScore : null,
    maxScore: validCount > 0 ? maxScore : null,
    benchmarkDistribution: calculateGroupDistribution(validRecords, cutoffs),
    officialDistribution: calculateOfficialDistribution(allValidRecords),
    classes: classItems,
    lowPerformingClasses
  };
}

/**
 * Tính toán Dashboard Báo cáo Toàn Trường / Theo Khối / Theo Lớp
 */
export function computeSchoolWideStats(
  records: ExcelRawRecord[],
  options?: {
    scope?: SchoolReportScope;
    analysisMode?: AnalysisMode;
    schoolYear?: string;
    semester?: string;
    subject?: string;
    cutoffs?: BenchmarkCutoffs;
    expectedClassesCount?: number;
  }
): SchoolWideStats {
  const scope = options?.scope || 'school';
  const analysisMode = options?.analysisMode || 'score_benchmark';
  const schoolYear = options?.schoolYear || getCurrentSchoolYear();
  const semester = options?.semester || 'Cả năm';
  const subject = options?.subject || 'Tất cả môn';
  const cutoffs = options?.cutoffs || DEFAULT_BENCHMARK_CUTOFFS;

  if (records.length === 0) {
    return {
      scope,
      analysisMode,
      schoolYear,
      semester,
      subject,
      totalClasses: 0,
      totalUniqueStudents: 0,
      validStudents: 0,
      missingDataCount: 0,
      averageScore: null,
      minScore: null,
      maxScore: null,
      benchmarkDistribution: {
        xuatSac: { count: 0, percentage: 0 },
        gioi: { count: 0, percentage: 0 },
        kha: { count: 0, percentage: 0 },
        trungBinh: { count: 0, percentage: 0 },
        yeu: { count: 0, percentage: 0 }
      },
      officialDistribution: {
        tot: { count: 0, percentage: 0 },
        kha: { count: 0, percentage: 0 },
        dat: { count: 0, percentage: 0 },
        chuaDat: { count: 0, percentage: 0 },
        chuaDuDuLieu: { count: 0, percentage: 0 }
      },
      gradeBlocks: [],
      classes: [],
      hasSufficientOfficialData: false,
      cutoffs
    };
  }

  // 1. Phân loại theo khối và lớp
  const gradeBlocksMap = new Map<string, ExcelRawRecord[]>();
  const classesMap = new Map<string, ExcelRawRecord[]>();
  const uniqueStudentsSet = new Set<string>();

  records.forEach((r) => {
    uniqueStudentsSet.add(getStudentUniqueKey(r));

    const gb = r.gradeBlock || detectGradeBlock(r.className);
    const gbList = gradeBlocksMap.get(gb) || [];
    gbList.push(r);
    gradeBlocksMap.set(gb, gbList);

    const cls = (r.className || 'Chung').trim();
    const clsList = classesMap.get(cls) || [];
    clsList.push(r);
    classesMap.set(cls, clsList);
  });

  // 2. Thống kê theo từng khối lớp
  // Sắp xếp thứ tự các khối một cách logic (Khối 6, Khối 7, Khối 8, Khối 9, Khối 10, Khối 11, Khối 12)
  const sortedGradeBlockNames = Array.from(gradeBlocksMap.keys()).sort((a, b) => {
    const numA = parseInt(a.replace(/\D/g, ''), 10) || 99;
    const numB = parseInt(b.replace(/\D/g, ''), 10) || 99;
    return numA - numB;
  });

  const gradeBlocks: GradeBlockAggregateItem[] = sortedGradeBlockNames.map((gb) =>
    calculateGradeBlockStats(gb, records, cutoffs)
  );

  // 3. Thống kê theo từng lớp
  const sortedClassNames = Array.from(classesMap.keys()).sort();
  const classes: ClassBreakdownItem[] = sortedClassNames.map((cls) =>
    calculateClassStats(cls, records, cutoffs)
  );

  // 4. Chỉ số toàn trường
  const allValidRecords = records.filter((r) => r.status === 'valid');
  const validRecords = records.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
  const errorRecords = records.filter((r) => r.status !== 'valid');

  let sum = 0;
  let minScore = 10;
  let maxScore = 0;

  validRecords.forEach((r) => {
    const s = r.scoreNumeric as number;
    sum += s;
    if (s < minScore) minScore = s;
    if (s > maxScore) maxScore = s;
  });

  const validCount = allValidRecords.length;
  const numericCount = validRecords.length;
  const averageScore = numericCount > 0 ? Number((sum / numericCount).toFixed(2)) : null;

  const benchmarkDist = calculateGroupDistribution(validRecords, cutoffs);
  const officialDist = calculateOfficialDistribution(allValidRecords);

  // Đánh giá xem có đủ dữ liệu đánh giá chính thức không
  const officialCount = officialDist.tot.count + officialDist.kha.count + officialDist.dat.count + officialDist.chuaDat.count;
  const hasSufficientOfficialData = validCount > 0 && officialCount / validCount >= 0.5;

  // Cảnh báo nếu một số lớp chưa nộp đủ dữ liệu
  let missingClassesWarning: string | undefined = undefined;
  if (options?.expectedClassesCount && sortedClassNames.length < options.expectedClassesCount) {
    missingClassesWarning = `Báo cáo mới phản ánh ${sortedClassNames.length}/${options.expectedClassesCount} lớp đã tải dữ liệu.`;
  }

  return {
    scope,
    analysisMode,
    schoolYear,
    semester,
    subject,
    totalClasses: sortedClassNames.length,
    totalUniqueStudents: uniqueStudentsSet.size,
    validStudents: validCount,
    missingDataCount: errorRecords.length,
    averageScore,
    minScore: validCount > 0 ? minScore : null,
    maxScore: validCount > 0 ? maxScore : null,
    benchmarkDistribution: benchmarkDist,
    officialDistribution: officialDist,
    gradeBlocks,
    classes,
    hasSufficientOfficialData,
    cutoffs,
    missingClassesWarning
  };
}
