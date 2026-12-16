import type { ExamMatrixItem, ExamQuestion } from '../types';

export function generateMatrixFromQuestions(
  questions: ExamQuestion[],
  defaultTopic: string
): ExamMatrixItem[] {
  const item: ExamMatrixItem = {
    topic: defaultTopic,
    recognitionCount: 0,
    recognitionPoints: 0,
    understandingCount: 0,
    understandingPoints: 0,
    applicationCount: 0,
    applicationPoints: 0,
    advancedCount: 0,
    advancedPoints: 0,
    totalQuestions: questions.length,
    totalPoints: 0
  };

  for (const q of questions) {
    item.totalPoints += q.points;
    if (q.level === 'recognition') {
      item.recognitionCount++;
      item.recognitionPoints += q.points;
    } else if (q.level === 'understanding') {
      item.understandingCount++;
      item.understandingPoints += q.points;
    } else if (q.level === 'application') {
      item.applicationCount++;
      item.applicationPoints += q.points;
    } else if (q.level === 'advanced') {
      item.advancedCount++;
      item.advancedPoints += q.points;
    }
  }

  item.recognitionPoints = Number(item.recognitionPoints.toFixed(2));
  item.understandingPoints = Number(item.understandingPoints.toFixed(2));
  item.applicationPoints = Number(item.applicationPoints.toFixed(2));
  item.advancedPoints = Number(item.advancedPoints.toFixed(2));
  item.totalPoints = Number(item.totalPoints.toFixed(2));

  return [item];
}
