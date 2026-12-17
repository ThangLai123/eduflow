const integerPattern = /^[+-]?\d{1,12}$/;
const operand = String.raw`(\(\s*[+-]?\d{1,12}\s*\)|[+-]?\d{1,12})`;
const expression = new RegExp(String.raw`^tính\s+(?:giá trị của biểu thức\s+)?${operand}\s*([+\-×*])\s*${operand}\s*[.?!]?$`, 'iu');

const normalize = (value: string) => value.replace(/[−–]/g, '-').trim();

function integer(value: unknown): bigint | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const raw = normalize(String(value));
  return integerPattern.test(raw) ? BigInt(raw) : null;
}

// Check direct integer calculations. Other questions still use their task's normal validation.
export function checkIntegerAnswer(question: Record<string, unknown>): boolean | null {
  const prompt = question.questionText ?? question.prompt;
  if (typeof prompt !== 'string') return null;
  const operands = expression.exec(normalize(prompt));
  if (!operands) return null;
  const readOperand = (value: string) => BigInt(value.replace(/[()\s]/g, ''));
  const first = readOperand(operands[1]);
  const second = readOperand(operands[3]);
  const expected = operands[2] === '+' ? first + second : operands[2] === '-' ? first - second : first * second;
  if (question.type === 'short_answer') {
    const answer = integer(question.correctAnswer);
    return answer === null ? null : answer === expected;
  }
  if (question.type !== 'mcq' || !Array.isArray(question.options)) return null;
  const answers = question.options.map((option) => typeof option === 'string' ? integer(option.replace(/^[A-D][.)]\s*/i, '')) : null);
  const answer = /^[A-D]$/i.test(String(question.correctAnswer)) ? 'ABCD'.indexOf(String(question.correctAnswer).toUpperCase()) : -1;
  if (answers.some((value) => value === null) || answer < 0) return null;
  return answers[answer] === expected && answers.filter((value) => value === expected).length === 1;
}
