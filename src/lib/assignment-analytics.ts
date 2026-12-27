import { prisma } from "@/lib/prisma";
import { evaluateShortAnswer } from "@/lib/exam-grading";
import {
  CSV_UTF8_BOM,
  escapeCsvCell,
  filterSubmissionsForAssignment,
  selectSubmissionByGradingMethod,
  type GradebookSubmissionInput,
} from "@/lib/classroom-helpers/gradebook";

export type AssignmentStudentStatus = "SUBMITTED" | "IN_PROGRESS" | "NOT_STARTED";

export interface AnalyticsMemberInput {
  studentId: string;
  joinedAt: Date | string;
  student: {
    id: string;
    fullName: string;
    email: string;
    grade?: number;
    textbookSeries?: string;
  };
}

export interface AnalyticsQuestionInput {
  id: string;
  type: "MULTIPLE_CHOICE" | "TRUE_FALSE_GROUP" | "SHORT_ANSWER" | string;
  partNumber: number;
  orderIndex: number;
  cognitiveLevel?: string | null;
  stem: string;
  optionsJson?: string | null;
  correctOption?: string | null;
  statementsJson?: string | null;
  shortAnswerValue?: number | null;
  shortAnswerTolerance?: number | null;
  shortAnswerUnit?: string | null;
  explanation: string;
  conservationMethod?: string | null;
  commonMisconception?: string | null;
}

export interface AnalyticsSubmissionInput {
  id: string;
  userId: string;
  examId: string;
  classroomId?: string | null;
  assignmentId?: string | null;
  answersJson: string;
  part1Score: number;
  part2Score: number;
  part3Score: number;
  totalScore: number;
  timeSpentSeconds: number | null;
  integrityScore?: number | null;
  violationsCount?: number | null;
  submittedAt: Date | string;
}

export interface AnalyticsAttemptInput {
  id: string;
  userId: string;
  examId: string;
  classroomId?: string | null;
  assignmentId?: string | null;
  status: string;
  startedAt: Date | string;
  expiresAt: Date | string;
}

export interface ComputeAssignmentAnalyticsInput {
  classroom: {
    id: string;
    name: string;
    classCode: string;
    grade: number;
    textbookSeries: string;
    teacherId?: string;
  };
  assignment: {
    id: string;
    title: string;
    instructions?: string;
    startTime: Date | string;
    dueDate: Date | string;
    createdAt?: Date | string;
    allowLateSubmission: boolean;
    showAnswerAfterSubmit: boolean;
    maxAttempts: number;
    gradingMethod: string;
  };
  exam: {
    id: string;
    code: string;
    title: string;
    durationMinutes: number;
    totalScore: number;
    createdById?: string | null;
    questions: AnalyticsQuestionInput[];
  };
  members: AnalyticsMemberInput[];
  submissions: AnalyticsSubmissionInput[];
  attempts: AnalyticsAttemptInput[];
  now?: Date;
}

export interface AssignmentStudentRow {
  studentId: string;
  fullName: string;
  email: string;
  status: AssignmentStudentStatus;
  submissionId: string | null;
  part1Score: number | null;
  part2Score: number | null;
  part3Score: number | null;
  totalScore: number | null;
  attemptsCount: number;
  expiredAttemptsCount: number;
  timeSpentSeconds: number | null;
  integrityScore: number | null;
  violationsCount: number | null;
  submittedAt: string | null;
  isLate: boolean;
  attemptExpiresAt: string | null;
}

export interface ScoreTierBucket {
  key: "GIOI" | "KHA" | "TRUNG_BINH" | "YEU";
  label: string;
  count: number;
  pct: number;
}

export interface OptionBucket {
  count: number;
  pct: number;
}

export interface Part1ItemAnalytics {
  questionId: string;
  partNumber: 1;
  orderIndex: number;
  type: "MULTIPLE_CHOICE";
  cognitiveLevel: string;
  stem: string;
  options: Record<"A" | "B" | "C" | "D", string>;
  correctOption: "A" | "B" | "C" | "D" | null;
  optionDistribution: {
    A: OptionBucket;
    B: OptionBucket;
    C: OptionBucket;
    D: OptionBucket;
    BLANK: OptionBucket;
  };
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  totalSubmitted: number;
  errorRate: number;
  explanation: string;
  conservationMethod: string | null;
  commonMisconception: string | null;
}

export interface Part2StatementAnalytics {
  key: string;
  text: string;
  isTrue: boolean;
  trapExplanation: string | null;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  errorRate: number;
}

export interface Part2ItemAnalytics {
  questionId: string;
  partNumber: 2;
  orderIndex: number;
  type: "TRUE_FALSE_GROUP";
  cognitiveLevel: string;
  stem: string;
  statements: Part2StatementAnalytics[];
  overallErrorRate: number;
  errorRate: number;
  totalSubmitted: number;
  explanation: string;
  conservationMethod: string | null;
  commonMisconception: string | null;
}

export interface Part3ItemAnalytics {
  questionId: string;
  partNumber: 3;
  orderIndex: number;
  type: "SHORT_ANSWER";
  cognitiveLevel: string;
  stem: string;
  expectedValue: number | null;
  tolerance: number;
  unit: string | null;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  totalSubmitted: number;
  errorRate: number;
  topWrongAnswers: Array<{ value: string; count: number }>;
  explanation: string;
  conservationMethod: string | null;
  commonMisconception: string | null;
}

export type AssignmentItemAnalytics =
  | Part1ItemAnalytics
  | Part2ItemAnalytics
  | Part3ItemAnalytics;

export interface AssignmentAnalyticsResult {
  classroom: {
    id: string;
    name: string;
    classCode: string;
    grade: number;
    textbookSeries: string;
  };
  assignment: {
    id: string;
    title: string;
    instructions: string;
    startTime: string;
    dueDate: string;
    allowLateSubmission: boolean;
    showAnswerAfterSubmit: boolean;
    maxAttempts: number;
    gradingMethod: string;
  };
  exam: {
    id: string;
    code: string;
    title: string;
    durationMinutes: number;
    totalScore: number;
    questionCount: number;
  };
  summary: {
    totalMembers: number;
    submittedCount: number;
    inProgressCount: number;
    notStartedCount: number;
    completionRate: number;
    avgScore: number;
    medianScore: number;
    highestScore: number;
    lowestScore: number;
    scoreDistribution: {
      gioi: ScoreTierBucket;
      kha: ScoreTierBucket;
      trungBinh: ScoreTierBucket;
      yeu: ScoreTierBucket;
    };
  };
  students: AssignmentStudentRow[];
  items: AssignmentItemAnalytics[];
}

interface CanonicalAnswersPayload {
  part1?: Record<string, string>;
  part2?: Record<string, Record<string, boolean | null | undefined>>;
  part3?: Record<string, string | number>;
}

interface ParsedStatement {
  key: string;
  text: string;
  isTrue: boolean;
  trapExplanation?: string;
}

type NormalizedSubmission = GradebookSubmissionInput & {
  answersJson: string;
  integrityScore: number;
  violationsCount: number;
};

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function calcPct(count: number, total: number): number {
  if (total <= 0) return 0;
  return round1((count / total) * 100);
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function computeMedian(scores: number[]): number {
  if (scores.length === 0) return 0;
  const sorted = [...scores].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return round2(sorted[mid]);
  }
  return round2((sorted[mid - 1] + sorted[mid]) / 2);
}

function buildScoreDistribution(scores: number[]): AssignmentAnalyticsResult["summary"]["scoreDistribution"] {
  let gioi = 0;
  let kha = 0;
  let trungBinh = 0;
  let yeu = 0;

  for (const score of scores) {
    if (score >= 8.0) gioi += 1;
    else if (score >= 6.5) kha += 1;
    else if (score >= 5.0) trungBinh += 1;
    else yeu += 1;
  }

  const total = scores.length;
  return {
    gioi: { key: "GIOI", label: "Giỏi (≥ 8,0)", count: gioi, pct: calcPct(gioi, total) },
    kha: { key: "KHA", label: "Khá (6,5 – 7,9)", count: kha, pct: calcPct(kha, total) },
    trungBinh: {
      key: "TRUNG_BINH",
      label: "Trung bình (5,0 – 6,4)",
      count: trungBinh,
      pct: calcPct(trungBinh, total),
    },
    yeu: { key: "YEU", label: "Yếu (< 5,0)", count: yeu, pct: calcPct(yeu, total) },
  };
}

function normalizeOptions(raw: string | null | undefined): Record<"A" | "B" | "C" | "D", string> {
  const parsed = parseJsonSafe<Record<string, unknown>>(raw, {});
  return {
    A: typeof parsed.A === "string" ? parsed.A : "",
    B: typeof parsed.B === "string" ? parsed.B : "",
    C: typeof parsed.C === "string" ? parsed.C : "",
    D: typeof parsed.D === "string" ? parsed.D : "",
  };
}

function normalizeCorrectOption(raw: string | null | undefined): "A" | "B" | "C" | "D" | null {
  const upper = (raw || "").trim().toUpperCase();
  if (upper === "A" || upper === "B" || upper === "C" || upper === "D") {
    return upper;
  }
  return null;
}

function analyzePart1Question(
  q: AnalyticsQuestionInput,
  winningAnswers: CanonicalAnswersPayload[]
): Part1ItemAnalytics {
  const counts = { A: 0, B: 0, C: 0, D: 0, BLANK: 0 };
  const qKey = String(q.orderIndex);

  for (const ans of winningAnswers) {
    const rawChoice = ans.part1?.[qKey] ?? ans.part1?.[q.id];
    const choice = typeof rawChoice === "string" ? rawChoice.trim().toUpperCase() : "";
    if (choice === "A" || choice === "B" || choice === "C" || choice === "D") {
      counts[choice] += 1;
    } else {
      counts.BLANK += 1;
    }
  }

  const totalSubmitted = winningAnswers.length;
  const correctOption = normalizeCorrectOption(q.correctOption);
  const correctCount = correctOption ? counts[correctOption] : 0;
  const wrongCount = Math.max(0, totalSubmitted - correctCount);

  return {
    questionId: q.id,
    partNumber: 1,
    orderIndex: q.orderIndex,
    type: "MULTIPLE_CHOICE",
    cognitiveLevel: q.cognitiveLevel || "THONG_HIEU",
    stem: q.stem,
    options: normalizeOptions(q.optionsJson),
    correctOption,
    optionDistribution: {
      A: { count: counts.A, pct: calcPct(counts.A, totalSubmitted) },
      B: { count: counts.B, pct: calcPct(counts.B, totalSubmitted) },
      C: { count: counts.C, pct: calcPct(counts.C, totalSubmitted) },
      D: { count: counts.D, pct: calcPct(counts.D, totalSubmitted) },
      BLANK: { count: counts.BLANK, pct: calcPct(counts.BLANK, totalSubmitted) },
    },
    correctCount,
    wrongCount,
    blankCount: counts.BLANK,
    totalSubmitted,
    errorRate: calcPct(wrongCount, totalSubmitted),
    explanation: q.explanation,
    conservationMethod: q.conservationMethod ?? null,
    commonMisconception: q.commonMisconception ?? null,
  };
}

function analyzePart2Question(
  q: AnalyticsQuestionInput,
  winningAnswers: CanonicalAnswersPayload[]
): Part2ItemAnalytics {
  const rawStatements = parseJsonSafe<ParsedStatement[]>(q.statementsJson, []);
  const statementsList = Array.isArray(rawStatements) ? rawStatements : [];
  const totalSubmitted = winningAnswers.length;
  const qKey = String(q.orderIndex);

  let totalCorrectSlots = 0;

  const statements: Part2StatementAnalytics[] = statementsList.map((st) => {
    let correctCount = 0;
    let wrongCount = 0;
    let blankCount = 0;

    for (const ans of winningAnswers) {
      const qAns = ans.part2?.[qKey] ?? ans.part2?.[q.id] ?? {};
      const val = qAns[st.key];
      if (val === undefined || val === null) {
        blankCount += 1;
      } else if (Boolean(val) === Boolean(st.isTrue)) {
        correctCount += 1;
      } else {
        wrongCount += 1;
      }
    }

    totalCorrectSlots += correctCount;
    const incorrectOrBlank = wrongCount + blankCount;

    return {
      key: st.key,
      text: st.text,
      isTrue: Boolean(st.isTrue),
      trapExplanation: st.trapExplanation ?? null,
      correctCount,
      wrongCount,
      blankCount,
      errorRate: calcPct(incorrectOrBlank, totalSubmitted),
    };
  });

  const denominator = Math.max(statements.length, 4) * totalSubmitted;
  const effectiveSlots = statements.length * totalSubmitted;
  const overallErrorRate =
    effectiveSlots > 0
      ? calcPct(effectiveSlots - totalCorrectSlots, effectiveSlots)
      : calcPct(0, denominator);

  return {
    questionId: q.id,
    partNumber: 2,
    orderIndex: q.orderIndex,
    type: "TRUE_FALSE_GROUP",
    cognitiveLevel: q.cognitiveLevel || "THONG_HIEU",
    stem: q.stem,
    statements,
    overallErrorRate,
    errorRate: overallErrorRate,
    totalSubmitted,
    explanation: q.explanation,
    conservationMethod: q.conservationMethod ?? null,
    commonMisconception: q.commonMisconception ?? null,
  };
}

function parseFiniteNumber(val: number | null | undefined, fallback: number): number {
  return val !== undefined && val !== null && Number.isFinite(val) ? val : fallback;
}

const SAFE_PART3_WRONG_ANSWER_RE = /^-?\d+(?:[.,]\d+)?$/;

function analyzePart3Question(
  q: AnalyticsQuestionInput,
  winningAnswers: CanonicalAnswersPayload[]
): Part3ItemAnalytics {
  const totalSubmitted = winningAnswers.length;
  const expectedValue =
    q.shortAnswerValue !== undefined &&
    q.shortAnswerValue !== null &&
    Number.isFinite(q.shortAnswerValue)
      ? q.shortAnswerValue
      : null;
  const tolerance = parseFiniteNumber(q.shortAnswerTolerance, 0.05);
  const qKey = String(q.orderIndex);

  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  const wrongValueCounts = new Map<string, number>();

  for (const ans of winningAnswers) {
    const rawVal = ans.part3?.[qKey] ?? ans.part3?.[q.id];
    const trimmed = rawVal === undefined || rawVal === null ? "" : String(rawVal).trim();

    if (!trimmed) {
      blankCount += 1;
      continue;
    }

    const isCorrect =
      expectedValue !== null && evaluateShortAnswer(trimmed, expectedValue, tolerance).isCorrect;

    if (isCorrect) {
      correctCount += 1;
    } else {
      wrongCount += 1;
      // P1-3: Chỉ gom đáp án số ngắn vào topWrongAnswers để chặn chữ quấy rối lên ProjectorReviewModal
      if (trimmed.length <= 12 && SAFE_PART3_WRONG_ANSWER_RE.test(trimmed)) {
        wrongValueCounts.set(trimmed, (wrongValueCounts.get(trimmed) ?? 0) + 1);
      }
    }
  }

  const topWrongAnswers = Array.from(wrongValueCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([value, count]) => ({ value, count }));

  return {
    questionId: q.id,
    partNumber: 3,
    orderIndex: q.orderIndex,
    type: "SHORT_ANSWER",
    cognitiveLevel: q.cognitiveLevel || "VAN_DUNG",
    stem: q.stem,
    expectedValue,
    tolerance,
    unit: q.shortAnswerUnit ?? null,
    correctCount,
    wrongCount,
    blankCount,
    totalSubmitted,
    errorRate: calcPct(wrongCount + blankCount, totalSubmitted),
    topWrongAnswers,
    explanation: q.explanation,
    conservationMethod: q.conservationMethod ?? null,
    commonMisconception: q.commonMisconception ?? null,
  };
}

function isAttemptInAssignmentScope(
  a: AnalyticsAttemptInput,
  assignmentId: string,
  classroomId: string,
  examId: string
): boolean {
  if (a.examId !== examId) return false;
  if (a.assignmentId === assignmentId) return true;
  return (
    (a.assignmentId === null || a.assignmentId === undefined) &&
    (!a.classroomId || a.classroomId === classroomId)
  );
}

function classifyStudentAttempt(
  attemptsForStudent: AnalyticsAttemptInput[],
  assignmentId: string,
  classroomId: string,
  examId: string,
  nowMs: number
): AnalyticsAttemptInput | undefined {
  const active = attemptsForStudent.filter((a) => {
    if (!isAttemptInAssignmentScope(a, assignmentId, classroomId, examId)) return false;
    if (a.status !== "IN_PROGRESS") return false;
    return toDate(a.expiresAt).getTime() > nowMs;
  });

  if (active.length === 0) return undefined;
  active.sort((a, b) => toDate(b.startedAt).getTime() - toDate(a.startedAt).getTime());
  return active[0];
}

function countExpiredAttemptsForStudent(
  attemptsForStudent: AnalyticsAttemptInput[],
  assignmentId: string,
  classroomId: string,
  examId: string,
  nowMs: number
): number {
  let count = 0;
  for (const a of attemptsForStudent) {
    if (!isAttemptInAssignmentScope(a, assignmentId, classroomId, examId)) continue;
    if (
      a.status === "EXPIRED" ||
      (a.status === "IN_PROGRESS" && toDate(a.expiresAt).getTime() <= nowMs)
    ) {
      count += 1;
    }
  }
  return count;
}

const STATUS_SORT_ORDER: Record<AssignmentStudentStatus, number> = {
  SUBMITTED: 0,
  IN_PROGRESS: 1,
  NOT_STARTED: 2,
};

function groupSubmissionsByUser(
  submissions: AnalyticsSubmissionInput[],
  examId: string
): Map<string, NormalizedSubmission[]> {
  const map = new Map<string, NormalizedSubmission[]>();
  for (const sub of submissions) {
    if (sub.examId !== examId) continue;
    const normalized: NormalizedSubmission = {
      id: sub.id,
      userId: sub.userId,
      examId: sub.examId,
      classroomId: sub.classroomId ?? null,
      assignmentId: sub.assignmentId ?? null,
      answersJson: sub.answersJson,
      part1Score: sub.part1Score,
      part2Score: sub.part2Score,
      part3Score: sub.part3Score,
      totalScore: sub.totalScore,
      timeSpentSeconds: sub.timeSpentSeconds,
      integrityScore: sub.integrityScore ?? 100,
      violationsCount: sub.violationsCount ?? 0,
      submittedAt: toDate(sub.submittedAt),
    };
    const list = map.get(sub.userId);
    if (list) list.push(normalized);
    else map.set(sub.userId, [normalized]);
  }
  return map;
}

function groupAttemptsByUser(
  attempts: AnalyticsAttemptInput[]
): Map<string, AnalyticsAttemptInput[]> {
  const map = new Map<string, AnalyticsAttemptInput[]>();
  for (const att of attempts) {
    const list = map.get(att.userId);
    if (list) list.push(att);
    else map.set(att.userId, [att]);
  }
  return map;
}

function buildStudentRow(
  member: AnalyticsMemberInput,
  params: {
    input: ComputeAssignmentAnalyticsInput;
    submissionsByUser: Map<string, NormalizedSubmission[]>;
    attemptsByUser: Map<string, AnalyticsAttemptInput[]>;
    dueDateMs: number;
    nowMs: number;
    isTeacherOwnedExam: boolean;
  }
): { row: AssignmentStudentRow; winningAnswers?: CanonicalAnswersPayload } {
  const { input, submissionsByUser, attemptsByUser, dueDateMs, nowMs, isTeacherOwnedExam } = params;
  const rawSubs = submissionsByUser.get(member.studentId) ?? [];
  const assignmentCreatedAtMs = input.assignment.createdAt
    ? toDate(input.assignment.createdAt).getTime()
    : undefined;
  const filteredSubs = filterSubmissionsForAssignment(rawSubs, {
    assignmentId: input.assignment.id,
    joinedAtMs: toDate(member.joinedAt).getTime(),
    isTeacherOwnedExam,
    assignmentCreatedAtMs,
  }) as NormalizedSubmission[];

  const studentAttempts = attemptsByUser.get(member.studentId) ?? [];
  const expiredAttemptsCount = countExpiredAttemptsForStudent(
    studentAttempts,
    input.assignment.id,
    input.classroom.id,
    input.exam.id,
    nowMs
  );

  const winning = selectSubmissionByGradingMethod(filteredSubs, input.assignment.gradingMethod);
  if (winning) {
    return {
      winningAnswers: parseJsonSafe<CanonicalAnswersPayload>(winning.answersJson, {}),
      row: {
        studentId: member.studentId,
        fullName: member.student.fullName,
        email: member.student.email,
        status: "SUBMITTED",
        submissionId: winning.id,
        part1Score: round2(winning.part1Score),
        part2Score: round2(winning.part2Score),
        part3Score: round2(winning.part3Score),
        totalScore: round2(winning.totalScore),
        attemptsCount: filteredSubs.length,
        expiredAttemptsCount,
        timeSpentSeconds: winning.timeSpentSeconds ?? 0,
        integrityScore: winning.integrityScore,
        violationsCount: winning.violationsCount,
        submittedAt: winning.submittedAt.toISOString(),
        isLate: winning.submittedAt.getTime() > dueDateMs,
        attemptExpiresAt: null,
      },
    };
  }

  const activeAttempt = classifyStudentAttempt(
    studentAttempts,
    input.assignment.id,
    input.classroom.id,
    input.exam.id,
    nowMs
  );

  return {
    row: {
      studentId: member.studentId,
      fullName: member.student.fullName,
      email: member.student.email,
      status: activeAttempt ? "IN_PROGRESS" : "NOT_STARTED",
      submissionId: null,
      part1Score: null,
      part2Score: null,
      part3Score: null,
      totalScore: null,
      attemptsCount: 0,
      expiredAttemptsCount,
      timeSpentSeconds: null,
      integrityScore: null,
      violationsCount: null,
      submittedAt: null,
      isLate: false,
      attemptExpiresAt: activeAttempt ? toDate(activeAttempt.expiresAt).toISOString() : null,
    },
  };
}

function compareStudentRows(a: AssignmentStudentRow, b: AssignmentStudentRow): number {
  if (a.status !== b.status) {
    return STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
  }
  if (a.status === "SUBMITTED" && b.status === "SUBMITTED") {
    const scoreDiff = (b.totalScore ?? 0) - (a.totalScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return (a.timeSpentSeconds ?? 0) - (b.timeSpentSeconds ?? 0);
  }
  return a.fullName.localeCompare(b.fullName, "vi");
}

function analyzeExamItems(
  questions: AnalyticsQuestionInput[],
  winningAnswers: CanonicalAnswersPayload[]
): AssignmentItemAnalytics[] {
  const sorted = [...questions].sort(
    (a, b) => a.partNumber - b.partNumber || a.orderIndex - b.orderIndex
  );
  const items: AssignmentItemAnalytics[] = [];
  for (const q of sorted) {
    if (q.partNumber === 1 || (!q.partNumber && q.type === "MULTIPLE_CHOICE")) {
      items.push(analyzePart1Question(q, winningAnswers));
    } else if (q.partNumber === 2 || (!q.partNumber && q.type === "TRUE_FALSE_GROUP")) {
      items.push(analyzePart2Question(q, winningAnswers));
    } else if (q.partNumber === 3 || (!q.partNumber && q.type === "SHORT_ANSWER")) {
      items.push(analyzePart3Question(q, winningAnswers));
    }
  }
  return items;
}

/**
 * Hàm thuần tính toán toàn bộ thống kê bài kiểm tra:
 * - Phân loại SUBMITTED / IN_PROGRESS / NOT_STARTED cho từng học sinh APPROVED
 * - Chọn bài nộp thắng cuộc theo gradingMethod (HIGHEST / LATEST)
 * - Tính phổ điểm 4 mức (Giỏi / Khá / Trung bình / Yếu), trung bình, trung vị, cao nhất, thấp nhất
 * - Phân tích chi tiết từng câu cả 3 Phần (tính cả bỏ trống vào tỷ lệ sai)
 */
export function computeAssignmentAnalytics(
  input: ComputeAssignmentAnalyticsInput
): AssignmentAnalyticsResult {
  const nowMs = (input.now ?? new Date()).getTime();
  const dueDateMs = toDate(input.assignment.dueDate).getTime();
  const isTeacherOwnedExam = Boolean(
    input.classroom.teacherId && input.exam.createdById === input.classroom.teacherId
  );

  const submissionsByUser = groupSubmissionsByUser(input.submissions, input.exam.id);
  const attemptsByUser = groupAttemptsByUser(input.attempts);

  const studentRows: AssignmentStudentRow[] = [];
  const winningAnswers: CanonicalAnswersPayload[] = [];
  const submittedScores: number[] = [];

  for (const member of input.members) {
    const built = buildStudentRow(member, {
      input,
      submissionsByUser,
      attemptsByUser,
      dueDateMs,
      nowMs,
      isTeacherOwnedExam,
    });
    studentRows.push(built.row);
    if (built.winningAnswers && built.row.totalScore !== null) {
      winningAnswers.push(built.winningAnswers);
      submittedScores.push(built.row.totalScore);
    }
  }

  studentRows.sort(compareStudentRows);

  const submittedCount = submittedScores.length;
  const inProgressCount = studentRows.filter((s) => s.status === "IN_PROGRESS").length;
  const notStartedCount = studentRows.filter((s) => s.status === "NOT_STARTED").length;
  const totalMembers = studentRows.length;

  const avgScore =
    submittedCount > 0
      ? round2(submittedScores.reduce((acc, s) => acc + s, 0) / submittedCount)
      : 0;
  const items = analyzeExamItems(input.exam.questions, winningAnswers);

  return {
    classroom: {
      id: input.classroom.id,
      name: input.classroom.name,
      classCode: input.classroom.classCode,
      grade: input.classroom.grade,
      textbookSeries: input.classroom.textbookSeries,
    },
    assignment: {
      id: input.assignment.id,
      title: input.assignment.title,
      instructions: input.assignment.instructions ?? "",
      startTime: toDate(input.assignment.startTime).toISOString(),
      dueDate: toDate(input.assignment.dueDate).toISOString(),
      allowLateSubmission: input.assignment.allowLateSubmission,
      showAnswerAfterSubmit: input.assignment.showAnswerAfterSubmit,
      maxAttempts: input.assignment.maxAttempts ?? 1,
      gradingMethod: input.assignment.gradingMethod ?? "HIGHEST",
    },
    exam: {
      id: input.exam.id,
      code: input.exam.code,
      title: input.exam.title,
      durationMinutes: input.exam.durationMinutes,
      totalScore: input.exam.totalScore,
      questionCount: items.length,
    },
    summary: {
      totalMembers,
      submittedCount,
      inProgressCount,
      notStartedCount,
      completionRate: totalMembers > 0 ? Math.round((submittedCount / totalMembers) * 100) : 0,
      avgScore,
      medianScore: computeMedian(submittedScores),
      highestScore: submittedCount > 0 ? round2(Math.max(...submittedScores)) : 0,
      lowestScore: submittedCount > 0 ? round2(Math.min(...submittedScores)) : 0,
      scoreDistribution: buildScoreDistribution(submittedScores),
    },
    students: studentRows,
    items,
  };
}

/**
 * Tải dữ liệu phân tích 1 bài kiểm tra từ DB bằng tối đa 3 truy vấn (0 N+1):
 * - Query 1: Assignment + Classroom + APPROVED Members + Exam + Questions
 * - Query 2 & 3 (song song): ExamSubmissions + Active ExamAttempts
 */
export async function getAssignmentAnalytics(
  classroomId: string,
  assignmentId: string
): Promise<AssignmentAnalyticsResult | null> {
  const now = new Date();

  const assignment = await prisma.classroomAssignment.findFirst({
    where: {
      id: assignmentId,
      classroomId,
    },
    include: {
      classroom: {
        select: {
          id: true,
          name: true,
          classCode: true,
          grade: true,
          textbookSeries: true,
          teacherId: true,
          members: {
            where: { status: "APPROVED" },
            select: {
              studentId: true,
              joinedAt: true,
              student: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  grade: true,
                  textbookSeries: true,
                },
              },
            },
            orderBy: { joinedAt: "asc" },
          },
        },
      },
      exam: {
        select: {
          id: true,
          code: true,
          title: true,
          durationMinutes: true,
          totalScore: true,
          createdById: true,
          questions: {
            select: {
              id: true,
              type: true,
              partNumber: true,
              orderIndex: true,
              cognitiveLevel: true,
              stem: true,
              optionsJson: true,
              correctOption: true,
              statementsJson: true,
              shortAnswerValue: true,
              shortAnswerTolerance: true,
              shortAnswerUnit: true,
              explanation: true,
              conservationMethod: true,
              commonMisconception: true,
            },
            orderBy: [{ partNumber: "asc" }, { orderIndex: "asc" }],
          },
        },
      },
    },
  });

  if (!assignment) {
    return null;
  }

  const studentIds = assignment.classroom.members.map((m) => m.studentId);

  const [submissions, attempts] =
    studentIds.length > 0
      ? await Promise.all([
          prisma.examSubmission.findMany({
            where: {
              userId: { in: studentIds },
              examId: assignment.examId,
              OR: [{ assignmentId: assignment.id }, { assignmentId: null }],
            },
            select: {
              id: true,
              userId: true,
              examId: true,
              classroomId: true,
              assignmentId: true,
              answersJson: true,
              part1Score: true,
              part2Score: true,
              part3Score: true,
              totalScore: true,
              timeSpentSeconds: true,
              integrityScore: true,
              violationsCount: true,
              submittedAt: true,
            },
            orderBy: { submittedAt: "desc" },
            take: 5000,
          }),
          prisma.examAttempt.findMany({
            where: {
              userId: { in: studentIds },
              examId: assignment.examId,
              status: { in: ["IN_PROGRESS", "EXPIRED"] },
              OR: [
                { assignmentId: assignment.id },
                { assignmentId: null, classroomId: assignment.classroomId },
              ],
            },
            select: {
              id: true,
              userId: true,
              examId: true,
              classroomId: true,
              assignmentId: true,
              status: true,
              startedAt: true,
              expiresAt: true,
            },
            orderBy: { startedAt: "desc" },
            take: 2000,
          }),
        ])
      : [[], []];

  return computeAssignmentAnalytics({
    classroom: {
      id: assignment.classroom.id,
      name: assignment.classroom.name,
      classCode: assignment.classroom.classCode,
      grade: assignment.classroom.grade,
      textbookSeries: assignment.classroom.textbookSeries,
      teacherId: assignment.classroom.teacherId,
    },
    assignment: {
      id: assignment.id,
      title: assignment.title,
      instructions: assignment.instructions,
      startTime: assignment.startTime,
      dueDate: assignment.dueDate,
      createdAt: assignment.createdAt,
      allowLateSubmission: assignment.allowLateSubmission,
      showAnswerAfterSubmit: assignment.showAnswerAfterSubmit,
      maxAttempts: assignment.maxAttempts,
      gradingMethod: assignment.gradingMethod,
    },
    exam: assignment.exam,
    members: assignment.classroom.members,
    submissions,
    attempts,
    now,
  });
}

function formatStudentStatusCsv(student: AssignmentStudentRow): string {
  if (student.status === "SUBMITTED") {
    return student.isLate ? "Đã nộp (muộn)" : "Đã nộp";
  }
  if (student.status === "IN_PROGRESS") {
    return "Đang làm";
  }
  return "Chưa nộp";
}

/**
 * Tạo chuỗi CSV điểm chi tiết cho một bài kiểm tra (có UTF-8 BOM và escape chống Formula Injection)
 */
export function buildAssignmentScoresCsv(analytics: AssignmentAnalyticsResult): string {
  const headers = [
    "STT",
    "Họ tên",
    "Email",
    "Trạng thái",
    "Điểm Phần I",
    "Phần II",
    "Phần III",
    "Tổng điểm",
    "Số lượt",
    "Thời gian làm (phút)",
    "Độ tin cậy (%)",
    "Thời điểm nộp",
  ];

  const lines = [headers.map(escapeCsvCell).join(",")];

  analytics.students.forEach((st, idx) => {
    const minutesStr =
      st.timeSpentSeconds !== null ? (st.timeSpentSeconds / 60).toFixed(1) : "";
    const submittedAtStr = st.submittedAt
      ? new Date(st.submittedAt).toLocaleString("vi-VN")
      : "";

    const row = [
      idx + 1,
      st.fullName,
      st.email,
      formatStudentStatusCsv(st),
      st.part1Score !== null ? st.part1Score.toFixed(2) : "",
      st.part2Score !== null ? st.part2Score.toFixed(2) : "",
      st.part3Score !== null ? st.part3Score.toFixed(2) : "",
      st.totalScore !== null ? st.totalScore.toFixed(2) : "",
      st.attemptsCount,
      minutesStr,
      st.integrityScore !== null ? st.integrityScore : "",
      submittedAtStr,
    ];

    lines.push(row.map(escapeCsvCell).join(","));
  });

  return CSV_UTF8_BOM + lines.join("\r\n");
}
