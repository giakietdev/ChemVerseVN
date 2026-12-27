import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getJwtSecret } from "@/lib/auth-shared";
import {
  getHiddenAnswerExamIdsForStudent,
  resolveBlockedAnswerExamIds,
} from "@/lib/exam-answer-visibility";
import {
  evaluateShortAnswer,
  type FullGradingResult,
  type TrueFalseStatement,
} from "@/lib/exam-grading";
import {
  calculateMistakeBlitzXp,
  DEFAULT_STARTING_XP,
  getVietnamDateKey,
} from "@/lib/gamification";
import {
  acquireUserXpLock,
  awardStudentXpInTx,
} from "@/lib/gamification-server";

export class MistakeServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = "MISTAKE_ERROR") {
    super(message);
    this.name = "MistakeServiceError";
    this.status = status;
    this.code = code;
  }
}

export type MistakeStatus = "ACTIVE" | "MASTERED";
export type ValidSubKey = "" | "a" | "b" | "c" | "d";
export type StatementSubKey = "a" | "b" | "c" | "d";

const STATEMENT_KEYS: ReadonlySet<string> = new Set(["a", "b", "c", "d"]);
const BLITZ_SESSION_TTL_MS = 15 * 60 * 1000;
const BLITZ_SESSION_CLOCK_SKEW_MS = 5 * 1000;

export type VerifyBlitzSessionResult =
  | { ok: true; issuedAtMs: number; elapsedMs: number }
  | {
      ok: false;
      code: "INVALID_SESSION_ID" | "BLITZ_SESSION_EXPIRED";
      message: string;
    };

/**
 * Ký mã phiên Blitz 60s bằng HMAC-SHA256 gắn chặt với `userId` và thời điểm phát hành:
 * định dạng `b1_<issuedAt36>_<nonce>_<sig16>`.
 */
export function signBlitzSessionId(userId: string, now: Date = new Date()): string {
  const issuedAt36 = Math.max(0, Math.floor(now.getTime())).toString(36);
  const nonce = crypto.randomBytes(5).toString("hex");
  const payload = `blitz:v1:${userId}:${issuedAt36}:${nonce}`;
  const sig16 = crypto
    .createHmac("sha256", getJwtSecret())
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  return `b1_${issuedAt36}_${nonce}_${sig16}`;
}

export function verifyBlitzSessionId(
  sessionId: string,
  userId: string,
  now: Date = new Date()
): VerifyBlitzSessionResult {
  const trimmed = (sessionId || "").trim();
  const match = /^b1_([0-9a-z]{4,12})_([0-9a-f]{8,16})_([0-9a-f]{16})$/.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      code: "INVALID_SESSION_ID",
      message: "Mã phiên Blitz 60s không hợp lệ hoặc đã bị chỉnh sửa.",
    };
  }

  const [, issuedAt36, nonce, providedSig] = match;
  const issuedAtMs = Number.parseInt(issuedAt36, 36);
  if (!Number.isFinite(issuedAtMs) || issuedAtMs <= 0) {
    return {
      ok: false,
      code: "INVALID_SESSION_ID",
      message: "Mã phiên Blitz 60s không hợp lệ.",
    };
  }

  const payload = `blitz:v1:${userId}:${issuedAt36}:${nonce}`;
  const expectedSig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  const actualBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return {
      ok: false,
      code: "INVALID_SESSION_ID",
      message: "Chữ ký phiên Blitz 60s không khớp tài khoản hiện tại.",
    };
  }

  const elapsedMs = now.getTime() - issuedAtMs;
  if (elapsedMs < -BLITZ_SESSION_CLOCK_SKEW_MS || elapsedMs > BLITZ_SESSION_TTL_MS) {
    return {
      ok: false,
      code: "BLITZ_SESSION_EXPIRED",
      message: "Phiên Blitz 60s đã hết hạn (quá 15 phút). Vui lòng bắt đầu lượt mới.",
    };
  }

  return {
    ok: true,
    issuedAtMs,
    elapsedMs: Math.max(0, elapsedMs),
  };
}

export interface MistakeQuestionInput {
  id: string;
  partNumber: number;
  orderIndex: number;
  type: string;
  topicId?: string | null;
  examId?: string | null;
  statementsJson?: string | null;
}

export interface WrongMistakeEntry {
  questionId: string;
  subKey: ValidSubKey;
  topicId: string | null;
  examId: string | null;
  lastWrongAnswer: string | null;
}

export interface RecordExamMistakesParams {
  userId: string;
  examId: string;
  questions: MistakeQuestionInput[];
  gradingResult: FullGradingResult;
  canViewAnswers: boolean;
  showAnswerAfterSubmit: boolean;
  isDisqualified: boolean;
  now?: Date;
}

export interface SafeStudentMistakeItem {
  id: string;
  questionId: string;
  subKey: ValidSubKey;
  topicId: string | null;
  topicTitle: string | null;
  topicCode: string | null;
  topicGrade: number | null;
  topicElementSymbol: string | null;
  topicColorAccent: string | null;
  examId: string | null;
  examTitle: string | null;
  examCode: string | null;
  partNumber: number;
  questionType: string;
  cognitiveLevel: string;
  stem: string;
  options: Record<string, string> | null;
  statement: { key: StatementSubKey; text: string; trapExplanation: string | null } | null;
  shortAnswerUnit: string | null;
  wrongCount: number;
  consecutiveRight: number;
  status: MistakeStatus;
  lastWrongAnswer: string | null;
  lastWrongAt: string;
  lastReviewedAt: string | null;
  masteredAt: string | null;
}

export interface SafeStudentMistakesResult {
  mistakes: SafeStudentMistakeItem[];
  summary: { totalCount: number; activeCount: number; masteredCount: number };
  topics: Array<{
    id: string;
    title: string;
    grade: number;
    elementSymbol: string;
    activeCount: number;
    totalCount: number;
  }>;
}

export interface BlitzDeckItem {
  id: string;
  questionId: string;
  subKey: StatementSubKey;
  source: "MISTAKE" | "PUBLIC_TOPUP";
  mistakeId: string | null;
  topicId: string | null;
  topicTitle: string | null;
  topicGrade: number | null;
  stem: string;
  statementText: string;
  isTrue: boolean;
  trapExplanation: string;
  consecutiveRight: number;
}

export interface BlitzDeckResult {
  sessionId: string;
  items: BlitzDeckItem[];
  fromMistakeCount: number;
  fromTopUpCount: number;
}

export interface MistakeReviewInput {
  mistakeId: string;
  answer?: string | number | boolean | null;
  markMastered?: boolean;
  now?: Date;
}

export interface MistakeReviewResult {
  mistakeId: string;
  isCorrect: boolean;
  mastered: boolean;
  status: MistakeStatus;
  consecutiveRight: number;
  wrongCount: number;
  correctAnswer: string | null;
  explanation: string;
  trapExplanation: string | null;
  conservationMethod: string | null;
}

export interface BlitzItemAnswerInput {
  questionId: string;
  subKey: string;
  answer: boolean;
}

export interface CompleteBlitzInput {
  sessionId: string;
  results: BlitzItemAnswerInput[];
  now?: Date;
}

export interface CompleteBlitzResult {
  sessionId: string;
  totalVerified: number;
  correctCount: number;
  maxCombo: number;
  masteredCount: number;
  xpAwarded: number;
  alreadyAwarded: boolean;
  cappedOut: boolean;
  totalXp: number;
  itemResults: Array<{
    questionId: string;
    subKey: StatementSubKey;
    isCorrect: boolean;
    correctValue: boolean;
    trapExplanation: string;
    masteredNow: boolean;
  }>;
}

function parseStatementsSafe(raw: string | null | undefined): TrueFalseStatement[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TrueFalseStatement =>
        Boolean(item) &&
        typeof item === "object" &&
        STATEMENT_KEYS.has(String((item as TrueFalseStatement).key).toLowerCase())
    );
  } catch {
    return [];
  }
}

function parseOptionsSafe(raw: string | null | undefined): Record<string, string> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v;
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

function normalizeStatementSubKey(raw: string | null | undefined): StatementSubKey | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  return STATEMENT_KEYS.has(lower) ? (lower as StatementSubKey) : null;
}

function formatSimpleWrongAnswer(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed.slice(0, 120) : null;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  if (typeof raw === "boolean") return raw ? "true" : "false";
  return null;
}

function parseBooleanAnswer(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const v = raw.trim().toLowerCase();
    if (["true", "đ", "d", "đúng", "dung", "1"].includes(v)) return true;
    if (["false", "s", "sai", "0"].includes(v)) return false;
  }
  return null;
}

function resolveQuestionPart(q: { partNumber: number; type: string }): 1 | 2 | 3 | 0 {
  if (q.partNumber === 1 || (!q.partNumber && q.type === "MULTIPLE_CHOICE")) return 1;
  if (q.partNumber === 2 || (!q.partNumber && q.type === "TRUE_FALSE_GROUP")) return 2;
  if (q.partNumber === 3 || (!q.partNumber && q.type === "SHORT_ANSWER")) return 3;
  return 0;
}

function extractPart2Entries(
  q: MistakeQuestionInput,
  subResults: Record<string, { user: boolean | null; isMatch: boolean }>,
  fallbackExamId?: string | null
): WrongMistakeEntry[] {
  const out: WrongMistakeEntry[] = [];
  for (const [rawKey, subRes] of Object.entries(subResults)) {
    const subKey = normalizeStatementSubKey(rawKey);
    if (!subKey || subRes.isMatch) continue;
    out.push({
      questionId: q.id,
      subKey,
      topicId: q.topicId ?? null,
      examId: q.examId ?? fallbackExamId ?? null,
      lastWrongAnswer: subRes.user === null || subRes.user === undefined ? null : String(subRes.user),
    });
  }
  return out;
}

/**
 * Pure helper trích xuất danh sách lỗi sai từ kết quả `gradeFullExam`.
 */
export function extractWrongMistakeEntries(
  questions: MistakeQuestionInput[],
  gradingResult: FullGradingResult,
  fallbackExamId?: string | null
): WrongMistakeEntry[] {
  if (!Array.isArray(questions) || !gradingResult?.questionResults) return [];

  const entries: WrongMistakeEntry[] = [];
  const seen = new Set<string>();
  const addEntry = (entry: WrongMistakeEntry) => {
    const key = `${entry.questionId}::${entry.subKey}`;
    if (!seen.has(key)) {
      seen.add(key);
      entries.push(entry);
    }
  };

  for (const q of questions) {
    const qRes = gradingResult.questionResults[q.orderIndex];
    if (!qRes) continue;

    const part = resolveQuestionPart(q);
    if (part === 2) {
      for (const e of extractPart2Entries(q, qRes.subResults ?? {}, fallbackExamId)) addEntry(e);
    } else if ((part === 1 || part === 3) && !qRes.isCorrect) {
      addEntry({
        questionId: q.id,
        subKey: "",
        topicId: q.topicId ?? null,
        examId: q.examId ?? fallbackExamId ?? null,
        lastWrongAnswer: formatSimpleWrongAnswer(qRes.userAnswer),
      });
    }
  }

  return entries;
}

/**
 * Ghi nhận lỗi sai sau khi nộp đề thi.
 * CỔNG BẢO MẬT CỨNG: chặn tuyệt đối nếu không được xem đáp án hoặc bị kỷ luật phòng thi.
 */
export async function recordExamSubmissionMistakes(
  params: RecordExamMistakesParams
): Promise<{ recorded: number }> {
  if (
    !params.canViewAnswers ||
    !params.showAnswerAfterSubmit ||
    params.isDisqualified ||
    params.gradingResult?.answersHidden === true
  ) {
    return { recorded: 0 };
  }

  const prismaLike = prisma as unknown as {
    studentMistake?: { upsert?: typeof prisma.studentMistake.upsert };
    $executeRaw?: typeof prisma.$executeRaw;
  };
  const delegate = prismaLike.studentMistake;

  if (typeof delegate?.upsert !== "function") return { recorded: 0 };

  const entries = extractWrongMistakeEntries(params.questions, params.gradingResult, params.examId);
  if (entries.length === 0) return { recorded: 0 };

  const now = params.now ?? new Date();

  // P1-4A: Gom toàn bộ bản ghi lỗi sai thành 1 câu lệnh PostgreSQL bulk upsert duy nhất (giảm N round-trips -> 1 query)
  if (typeof prismaLike.$executeRaw === "function") {
    const ids = entries.map(() => crypto.randomUUID());
    const questionIds = entries.map((e) => e.questionId);
    const subKeys = entries.map((e) => e.subKey);
    const topicIds = entries.map((e) => e.topicId);
    const examIds = entries.map((e) => e.examId);
    const lastWrongAnswers = entries.map((e) => e.lastWrongAnswer);

    await prismaLike.$executeRaw`
      INSERT INTO "StudentMistake" (
        "id",
        "userId",
        "questionId",
        "subKey",
        "topicId",
        "examId",
        "wrongCount",
        "consecutiveRight",
        "status",
        "lastWrongAnswer",
        "lastWrongAt",
        "createdAt",
        "updatedAt"
      )
      SELECT
        t."id",
        ${params.userId},
        t."questionId",
        t."subKey",
        t."topicId",
        t."examId",
        1,
        0,
        'ACTIVE',
        t."lastWrongAnswer",
        ${now},
        ${now},
        ${now}
      FROM unnest(
        ${ids}::text[],
        ${questionIds}::text[],
        ${subKeys}::text[],
        ${topicIds}::text[],
        ${examIds}::text[],
        ${lastWrongAnswers}::text[]
      ) AS t("id", "questionId", "subKey", "topicId", "examId", "lastWrongAnswer")
      ON CONFLICT ("userId", "questionId", "subKey")
      DO UPDATE SET
        "topicId" = COALESCE(EXCLUDED."topicId", "StudentMistake"."topicId"),
        "examId" = COALESCE(EXCLUDED."examId", "StudentMistake"."examId"),
        "wrongCount" = "StudentMistake"."wrongCount" + 1,
        "consecutiveRight" = 0,
        "status" = 'ACTIVE',
        "lastWrongAnswer" = EXCLUDED."lastWrongAnswer",
        "lastWrongAt" = EXCLUDED."lastWrongAt",
        "masteredAt" = NULL,
        "updatedAt" = EXCLUDED."updatedAt"
    `;

    return { recorded: entries.length };
  }

  for (const entry of entries) {
    await delegate.upsert({
      where: {
        userId_questionId_subKey: {
          userId: params.userId,
          questionId: entry.questionId,
          subKey: entry.subKey,
        },
      },
      create: {
        userId: params.userId,
        questionId: entry.questionId,
        subKey: entry.subKey,
        topicId: entry.topicId,
        examId: entry.examId,
        wrongCount: 1,
        consecutiveRight: 0,
        status: "ACTIVE",
        lastWrongAnswer: entry.lastWrongAnswer,
        lastWrongAt: now,
      },
      update: {
        topicId: entry.topicId ?? undefined,
        examId: entry.examId ?? undefined,
        wrongCount: { increment: 1 },
        consecutiveRight: 0,
        status: "ACTIVE",
        lastWrongAnswer: entry.lastWrongAnswer,
        lastWrongAt: now,
        masteredAt: null,
      },
    });
  }

  return { recorded: entries.length };
}

interface RawMistakeTopic {
  id: string;
  code: string;
  title: string;
  grade: number;
  elementSymbol: string;
  colorAccent: string;
}

interface RawSafeMistakeRow {
  id: string;
  questionId: string;
  subKey: string;
  topicId: string | null;
  examId: string | null;
  wrongCount: number;
  consecutiveRight: number;
  status: string;
  lastWrongAnswer: string | null;
  lastWrongAt: Date;
  lastReviewedAt: Date | null;
  masteredAt: Date | null;
  topic: RawMistakeTopic | null;
  question: {
    id: string;
    examId: string | null;
    topicId: string | null;
    type: string;
    partNumber: number;
    cognitiveLevel: string;
    stem: string;
    optionsJson: string | null;
    statementsJson: string | null;
    shortAnswerUnit: string | null;
    topic: RawMistakeTopic | null;
    exam: { id: string; code: string; title: string; isPublished: boolean } | null;
  };
}

function serializeSafeMistakeRow(row: RawSafeMistakeRow): SafeStudentMistakeItem {
  const topic = row.topic ?? row.question.topic;
  const subKey = (normalizeStatementSubKey(row.subKey) ?? "") as ValidSubKey;
  const statements =
    row.question.type === "TRUE_FALSE_GROUP" ? parseStatementsSafe(row.question.statementsJson) : [];
  const stmt = subKey ? statements.find((s) => s.key.toLowerCase() === subKey) : null;

  return {
    id: row.id,
    questionId: row.questionId,
    subKey,
    topicId: topic?.id ?? row.topicId ?? null,
    topicTitle: topic?.title ?? null,
    topicCode: topic?.code ?? null,
    topicGrade: topic?.grade ?? null,
    topicElementSymbol: topic?.elementSymbol ?? null,
    topicColorAccent: topic?.colorAccent ?? null,
    examId: row.question.exam?.id ?? row.examId ?? null,
    examTitle: row.question.exam?.title ?? null,
    examCode: row.question.exam?.code ?? null,
    partNumber: row.question.partNumber,
    questionType: row.question.type,
    cognitiveLevel: row.question.cognitiveLevel,
    stem: row.question.stem,
    options: row.question.type === "MULTIPLE_CHOICE" ? parseOptionsSafe(row.question.optionsJson) : null,
    // P1-1: Ẩn trapExplanation khỏi danh sách GET /mistakes (chỉ trả sau khi học sinh nộp bài ở POST /review)
    statement: stmt && subKey ? { key: subKey as StatementSubKey, text: stmt.text, trapExplanation: null } : null,
    shortAnswerUnit: row.question.shortAnswerUnit ?? null,
    wrongCount: row.wrongCount,
    consecutiveRight: row.consecutiveRight,
    status: row.status === "MASTERED" ? "MASTERED" : "ACTIVE",
    lastWrongAnswer: row.lastWrongAnswer ?? null,
    lastWrongAt: row.lastWrongAt.toISOString(),
    lastReviewedAt: row.lastReviewedAt ? row.lastReviewedAt.toISOString() : null,
    masteredAt: row.masteredAt ? row.masteredAt.toISOString() : null,
  };
}

export async function getSafeStudentMistakes(
  userId: string,
  filters?: {
    topicId?: string | null;
    status?: "ACTIVE" | "MASTERED" | "ALL" | null;
    partNumber?: number | null;
    limit?: number;
  }
): Promise<SafeStudentMistakesResult> {
  const rawRows = await prisma.studentMistake.findMany({
    where: { userId },
    orderBy: [{ status: "asc" }, { lastWrongAt: "desc" }],
    include: {
      topic: { select: { id: true, code: true, title: true, grade: true, elementSymbol: true, colorAccent: true } },
      question: {
        select: {
          id: true, examId: true, topicId: true, type: true, partNumber: true, cognitiveLevel: true,
          stem: true, optionsJson: true, statementsJson: true, shortAnswerUnit: true,
          topic: { select: { id: true, code: true, title: true, grade: true, elementSymbol: true, colorAccent: true } },
          exam: { select: { id: true, code: true, title: true, isPublished: true } },
        },
      },
    },
  });

  const candidateExamIds = rawRows
    .map((r) => r.question.exam?.id ?? r.examId)
    .filter((id): id is string => Boolean(id));
  const blockedExamIds = await resolveBlockedAnswerExamIds(userId, candidateExamIds);
  const safeRows = rawRows.filter((row) => {
    const eid = row.question.exam?.id ?? row.examId;
    return !(eid && blockedExamIds.has(eid));
  });

  const topicBuckets = new Map<string, { id: string; title: string; grade: number; elementSymbol: string; activeCount: number; totalCount: number }>();
  let activeCount = 0;
  let masteredCount = 0;

  for (const row of safeRows) {
    const isActive = row.status !== "MASTERED";
    if (isActive) activeCount += 1;
    else masteredCount += 1;
    const topic = row.topic ?? row.question.topic;
    if (topic) {
      const b = topicBuckets.get(topic.id) ?? { id: topic.id, title: topic.title, grade: topic.grade, elementSymbol: topic.elementSymbol, activeCount: 0, totalCount: 0 };
      b.totalCount += 1;
      if (isActive) b.activeCount += 1;
      topicBuckets.set(topic.id, b);
    }
  }

  const wantedTopicId = filters?.topicId?.trim() || null;
  const wantedStatus = filters?.status ?? "ACTIVE";
  const wantedPart = typeof filters?.partNumber === "number" && [1, 2, 3].includes(filters.partNumber) ? filters.partNumber : null;
  const maxItems = Math.min(100, Math.max(1, filters?.limit ?? 60));

  const filtered = safeRows
    .filter((row) => {
      if (wantedStatus !== "ALL" && row.status !== wantedStatus) return false;
      if (wantedTopicId && (row.topicId ?? row.question.topicId ?? null) !== wantedTopicId) return false;
      if (wantedPart !== null && row.question.partNumber !== wantedPart) return false;
      return true;
    })
    .slice(0, maxItems);

  const topics = Array.from(topicBuckets.values()).sort((a, b) =>
    b.activeCount !== a.activeCount ? b.activeCount - a.activeCount : a.grade !== b.grade ? a.grade - b.grade : a.title.localeCompare(b.title)
  );

  return {
    mistakes: filtered.map(serializeSafeMistakeRow),
    summary: { totalCount: safeRows.length, activeCount, masteredCount },
    topics,
  };
}

function collectPublicBlitzTopUpItems(
  publicQuestions: Array<{
    id: string;
    stem: string;
    statementsJson: string | null;
    explanation: string;
    topicId: string | null;
    topic: { id: string; title: string; grade: number } | null;
  }>,
  seen: Set<string>,
  needed: number
): BlitzDeckItem[] {
  const pool: BlitzDeckItem[] = [];
  for (const q of publicQuestions) {
    for (const stmt of parseStatementsSafe(q.statementsJson)) {
      const subKey = normalizeStatementSubKey(stmt.key);
      if (!subKey) continue;
      const key = `${q.id}:${subKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pool.push({
        id: `pub-${q.id}-${subKey}`,
        questionId: q.id,
        subKey,
        source: "PUBLIC_TOPUP",
        mistakeId: null,
        topicId: q.topic?.id ?? q.topicId ?? null,
        topicTitle: q.topic?.title ?? null,
        topicGrade: q.topic?.grade ?? null,
        stem: q.stem,
        statementText: stmt.text,
        isTrue: Boolean(stmt.isTrue),
        trapExplanation: stmt.trapExplanation?.trim() || q.explanation || "Xem lại lý thuyết chuẩn GDPT 2018 của mệnh đề này.",
        consecutiveRight: 0,
      });
    }
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, needed);
}

export async function buildMistakeBlitzDeck(
  userId: string,
  options?: { topicId?: string | null; limit?: number }
): Promise<BlitzDeckResult> {
  const limit = Math.min(12, Math.max(1, options?.limit ?? 12));
  const wantedTopicId = options?.topicId?.trim() || null;

  const [activeMistakes, hiddenExamIds] = await Promise.all([
    prisma.studentMistake.findMany({
      where: {
        userId,
        status: "ACTIVE",
        ...(wantedTopicId ? { topicId: wantedTopicId } : {}),
        question: { type: "TRUE_FALSE_GROUP" },
      },
      orderBy: [{ wrongCount: "desc" }, { lastWrongAt: "desc" }],
      take: limit * 2,
      include: {
        topic: { select: { id: true, title: true, grade: true } },
        question: {
          select: {
            id: true, stem: true, statementsJson: true, explanation: true, topicId: true,
            topic: { select: { id: true, title: true, grade: true } },
            exam: { select: { id: true, isPublished: true } },
          },
        },
      },
    }),
    getHiddenAnswerExamIdsForStudent(userId),
  ]);

  const candidateExamIds = activeMistakes
    .map((m) => m.question.exam?.id ?? m.examId)
    .filter((id): id is string => Boolean(id));
  const blockedExamIds = await resolveBlockedAnswerExamIds(userId, candidateExamIds);
  for (const hiddenId of hiddenExamIds) {
    blockedExamIds.add(hiddenId);
  }

  const deck: BlitzDeckItem[] = [];
  const seen = new Set<string>();

  for (const m of activeMistakes) {
    if (deck.length >= limit) break;
    const eid = m.question.exam?.id ?? m.examId;
    if (eid && blockedExamIds.has(eid)) continue;
    const subKey = normalizeStatementSubKey(m.subKey);
    const dedupeKey = subKey ? `${m.questionId}:${subKey}` : "";
    if (!subKey || seen.has(dedupeKey)) continue;
    const stmt = parseStatementsSafe(m.question.statementsJson).find((s) => s.key.toLowerCase() === subKey);
    if (!stmt) continue;

    const topic = m.topic ?? m.question.topic;
    seen.add(dedupeKey);
    deck.push({
      id: `m-${m.id}`,
      questionId: m.questionId,
      subKey,
      source: "MISTAKE",
      mistakeId: m.id,
      topicId: topic?.id ?? m.topicId ?? null,
      topicTitle: topic?.title ?? null,
      topicGrade: topic?.grade ?? null,
      stem: m.question.stem,
      statementText: stmt.text,
      isTrue: Boolean(stmt.isTrue),
      trapExplanation: stmt.trapExplanation?.trim() || m.question.explanation || "Xem lại điều kiện phản ứng và bản chất hóa học của mệnh đề.",
      consecutiveRight: m.consecutiveRight,
    });
  }

  const fromMistakeCount = deck.length;
  if (deck.length < limit) {
    const hiddenIds = Array.from(hiddenExamIds);
    const publicQuestions = await prisma.question.findMany({
      where: {
        type: "TRUE_FALSE_GROUP",
        ...(wantedTopicId ? { topicId: wantedTopicId } : {}),
        exam: {
          isPublished: true,
          ...(hiddenIds.length > 0 ? { id: { notIn: hiddenIds } } : {}),
        },
      },
      orderBy: [{ createdAt: "desc" }],
      take: 24,
      select: {
        id: true, stem: true, statementsJson: true, explanation: true, topicId: true,
        topic: { select: { id: true, title: true, grade: true } },
      },
    });
    deck.push(...collectPublicBlitzTopUpItems(publicQuestions, seen, limit - deck.length));
  }

  const sessionId = signBlitzSessionId(userId);
  return { sessionId, items: deck, fromMistakeCount, fromTopUpCount: deck.length - fromMistakeCount };
}

function gradeSingleMistakeReview(params: {
  question: {
    type: string;
    partNumber: number;
    correctOption: string | null;
    statementsJson: string | null;
    shortAnswerValue: number | null;
    shortAnswerTolerance: number | null;
    shortAnswerUnit: string | null;
  };
  subKey: string;
  answer: string | number | boolean | null | undefined;
  markMastered: boolean;
}): { isCorrect: boolean; correctAnswer: string | null; trapExplanation: string | null } {
  const { question: q, subKey, answer, markMastered } = params;
  const part = resolveQuestionPart(q);

  if (part === 1) {
    const correctAnswer = q.correctOption ?? null;
    if (markMastered) return { isCorrect: true, correctAnswer, trapExplanation: null };
    const candidate = typeof answer === "string" ? answer.trim().toUpperCase() : "";
    if (!candidate) throw new MistakeServiceError("Vui lòng chọn một phương án A, B, C hoặc D.", 400, "EMPTY_ANSWER");
    return {
      isCorrect: Boolean(q.correctOption && candidate === q.correctOption.trim().toUpperCase()),
      correctAnswer,
      trapExplanation: null,
    };
  }

  if (part === 2) {
    const normalizedSub = normalizeStatementSubKey(subKey);
    const stmt = normalizedSub ? parseStatementsSafe(q.statementsJson).find((s) => s.key.toLowerCase() === normalizedSub) : null;
    if (!stmt) throw new MistakeServiceError("Không tìm thấy mệnh đề Đúng/Sai tương ứng.", 404, "STATEMENT_NOT_FOUND");
    const correctAnswer = stmt.isTrue ? "Đúng" : "Sai";
    const trapExplanation = stmt.trapExplanation ?? null;
    if (markMastered) return { isCorrect: true, correctAnswer, trapExplanation };
    const parsedBool = parseBooleanAnswer(answer);
    if (parsedBool === null) throw new MistakeServiceError("Vui lòng chọn Đúng hoặc Sai.", 400, "INVALID_BOOLEAN_ANSWER");
    return { isCorrect: parsedBool === Boolean(stmt.isTrue), correctAnswer, trapExplanation };
  }

  const expected = q.shortAnswerValue;
  const correctAnswer = expected !== null && expected !== undefined
    ? `${expected}${q.shortAnswerUnit ? ` ${q.shortAnswerUnit}` : ""}`
    : null;
  if (markMastered) return { isCorrect: true, correctAnswer, trapExplanation: null };
  if (answer === undefined || answer === null || String(answer).trim() === "") {
    throw new MistakeServiceError("Vui lòng nhập đáp số để kiểm tra.", 400, "EMPTY_ANSWER");
  }
  const isCorrect =
    expected !== null && expected !== undefined
      ? evaluateShortAnswer(typeof answer === "boolean" ? String(answer) : answer, expected, q.shortAnswerTolerance ?? 0.05).isCorrect
      : false;
  return { isCorrect, correctAnswer, trapExplanation: null };
}

export async function submitMistakeReviewResult(
  userId: string,
  input: MistakeReviewInput
): Promise<MistakeReviewResult> {
  const mistakeId = input.mistakeId?.trim();
  if (!mistakeId) throw new MistakeServiceError("Thiếu mã câu lỗi sai cần ôn tập.", 400, "MISSING_MISTAKE_ID");

  const mistake = await prisma.studentMistake.findFirst({
    where: { id: mistakeId, userId },
    include: {
      question: {
        select: {
          id: true, type: true, partNumber: true, correctOption: true, statementsJson: true,
          shortAnswerValue: true, shortAnswerTolerance: true, shortAnswerUnit: true,
          explanation: true, conservationMethod: true,
          exam: { select: { id: true, isPublished: true } },
        },
      },
    },
  });

  if (!mistake) {
    throw new MistakeServiceError("Không tìm thấy mục lỗi sai trong sổ tay của bạn.", 404, "MISTAKE_NOT_FOUND");
  }

  const examId = mistake.question.exam?.id ?? mistake.examId;
  if (examId) {
    const blocked = await resolveBlockedAnswerExamIds(userId, [examId]);
    if (blocked.has(examId)) {
      throw new MistakeServiceError("Bài kiểm tra này hiện đang ẩn đáp án nên không thể ôn lại lúc này.", 403, "MISTAKE_EXAM_HIDDEN");
    }
  }

  const now = input.now ?? new Date();
  const markMastered = input.markMastered === true;
  const graded = gradeSingleMistakeReview({
    question: mistake.question,
    subKey: mistake.subKey,
    answer: input.answer,
    markMastered,
  });

  const nextConsecutive = markMastered ? Math.max(2, mistake.consecutiveRight) : graded.isCorrect ? mistake.consecutiveRight + 1 : 0;
  const mastered = markMastered || nextConsecutive >= 2;

  const updated = await prisma.studentMistake.update({
    where: { id: mistake.id },
    data: graded.isCorrect
      ? {
          consecutiveRight: nextConsecutive,
          status: mastered ? "MASTERED" : "ACTIVE",
          lastReviewedAt: now,
          masteredAt: mastered ? now : mistake.masteredAt,
        }
      : {
          wrongCount: { increment: 1 },
          consecutiveRight: 0,
          status: "ACTIVE",
          lastWrongAnswer: formatSimpleWrongAnswer(input.answer),
          lastWrongAt: now,
          lastReviewedAt: now,
          masteredAt: null,
        },
  });

  return {
    mistakeId: updated.id,
    isCorrect: graded.isCorrect,
    mastered,
    status: updated.status === "MASTERED" ? "MASTERED" : "ACTIVE",
    consecutiveRight: updated.consecutiveRight,
    wrongCount: updated.wrongCount,
    correctAnswer: graded.correctAnswer,
    explanation: mistake.question.explanation,
    trapExplanation: graded.trapExplanation,
    conservationMethod: mistake.question.conservationMethod ?? null,
  };
}

function normalizeBlitzAnswerInputs(
  results: BlitzItemAnswerInput[]
): Array<{ questionId: string; subKey: StatementSubKey; answer: boolean }> {
  const deduped: Array<{ questionId: string; subKey: StatementSubKey; answer: boolean }> = [];
  const seen = new Set<string>();
  for (const raw of results.slice(0, 24)) {
    if (!raw || typeof raw !== "object") continue;
    const questionId = typeof raw.questionId === "string" ? raw.questionId.trim() : "";
    const subKey = normalizeStatementSubKey(raw.subKey);
    const answer = parseBooleanAnswer(raw.answer);
    if (!questionId || !subKey || answer === null) continue;
    const key = `${questionId}:${subKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({ questionId, subKey, answer });
  }
  return deduped;
}

async function applyBlitzMistakeUpdateInTx(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    question: { id: string; topicId: string | null; examId: string | null };
    subKey: StatementSubKey;
    answer: boolean;
    isCorrect: boolean;
    existingMistake: { id: string; consecutiveRight: number; status: string } | null;
    now: Date;
  }
): Promise<boolean> {
  const { userId, question, subKey, answer, isCorrect, existingMistake, now } = params;
  if (isCorrect) {
    if (!existingMistake) return false;
    const nextConsecutive = existingMistake.consecutiveRight + 1;
    const masteredNow = existingMistake.status !== "MASTERED" && nextConsecutive >= 2;
    await tx.studentMistake.update({
      where: { id: existingMistake.id },
      data: {
        consecutiveRight: nextConsecutive,
        status: nextConsecutive >= 2 ? "MASTERED" : "ACTIVE",
        lastReviewedAt: now,
        ...(nextConsecutive >= 2 ? { masteredAt: now } : {}),
      },
    });
    return masteredNow;
  }

  await tx.studentMistake.upsert({
    where: { userId_questionId_subKey: { userId, questionId: question.id, subKey } },
    create: {
      userId,
      questionId: question.id,
      subKey,
      topicId: question.topicId ?? null,
      examId: question.examId ?? null,
      wrongCount: 1,
      consecutiveRight: 0,
      status: "ACTIVE",
      lastWrongAnswer: answer ? "true" : "false",
      lastWrongAt: now,
      lastReviewedAt: now,
    },
    update: {
      wrongCount: { increment: 1 },
      consecutiveRight: 0,
      status: "ACTIVE",
      lastWrongAnswer: answer ? "true" : "false",
      lastWrongAt: now,
      lastReviewedAt: now,
      masteredAt: null,
    },
  });
  return false;
}

export async function completeMistakeBlitzSession(
  userId: string,
  input: CompleteBlitzInput
): Promise<CompleteBlitzResult> {
  const cleanSessionId = (input.sessionId || "").trim().slice(0, 64);
  if (!cleanSessionId) {
    throw new MistakeServiceError("Thiếu mã phiên Blitz 60s hợp lệ.", 400, "INVALID_SESSION_ID");
  }
  if (!Array.isArray(input.results)) {
    throw new MistakeServiceError("Danh sách kết quả Blitz không hợp lệ.", 400, "INVALID_RESULTS");
  }

  const now = input.now ?? new Date();
  const verification = verifyBlitzSessionId(cleanSessionId, userId, now);
  if (!verification.ok) {
    throw new MistakeServiceError(verification.message, 400, verification.code);
  }

  const dedupedInputs = normalizeBlitzAnswerInputs(input.results);
  if (dedupedInputs.length >= 3) {
    const minElapsedMs = Math.min(2500, dedupedInputs.length * 350);
    if (verification.elapsedMs < minElapsedMs) {
      throw new MistakeServiceError(
        "Tốc độ nộp bài Blitz 60s bất thường. Vui lòng hoàn thành tự nhiên.",
        400,
        "BLITZ_SUBMIT_TOO_FAST"
      );
    }
  }

  const dateKey = getVietnamDateKey(now);
  const sourceKey = `blitz:${dateKey}:${cleanSessionId}`;

  const questionIds = Array.from(new Set(dedupedInputs.map((i) => i.questionId)));
  const questions =
    questionIds.length > 0
      ? await prisma.question.findMany({
          where: { id: { in: questionIds }, type: "TRUE_FALSE_GROUP" },
          select: {
            id: true, examId: true, topicId: true, type: true, statementsJson: true, explanation: true,
            exam: { select: { id: true, isPublished: true } },
          },
        })
      : [];

  const candidateExamIds = questions
    .map((q) => q.exam?.id ?? q.examId)
    .filter((id): id is string => Boolean(id));
  const blockedExamIds =
    candidateExamIds.length > 0
      ? await resolveBlockedAnswerExamIds(userId, candidateExamIds)
      : new Set<string>();
  const questionMap = new Map(questions.map((q) => [q.id, q]));

  // P1-1: Gom kiểm tra idempotency + cập nhật StudentMistake + cộng XP vào 1 $transaction tuần tự (PM-011)
  // có khóa pg_advisory_xact_lock để triệt tiêu hoàn toàn race double-submit tăng consecutiveRight 0 -> 2 MASTERED.
  return prisma.$transaction(async (tx) => {
    await acquireUserXpLock(tx, userId);

    const existingLedger = await tx.xpLedger.findUnique({
      where: {
        userId_sourceKey: {
          userId,
          sourceKey,
        },
      },
      select: { id: true },
    });

    if (existingLedger) {
      const existingProfile = await tx.studentGamification.findUnique({
        where: { userId },
        select: { xp: true },
      });
      return {
        sessionId: cleanSessionId,
        totalVerified: 0,
        correctCount: 0,
        maxCombo: 0,
        masteredCount: 0,
        xpAwarded: 0,
        alreadyAwarded: true,
        cappedOut: false,
        totalXp: existingProfile?.xp ?? DEFAULT_STARTING_XP,
        itemResults: [],
      };
    }

    const existingMistakes =
      questionIds.length > 0
        ? await tx.studentMistake.findMany({
            where: { userId, questionId: { in: questionIds } },
            select: { id: true, questionId: true, subKey: true, consecutiveRight: true, status: true },
          })
        : [];
    const mistakeMap = new Map(
      existingMistakes.map((m) => [`${m.questionId}:${m.subKey.toLowerCase()}`, m])
    );

    let totalVerified = 0;
    let correctCount = 0;
    let currentCombo = 0;
    let maxCombo = 0;
    let masteredCount = 0;
    const itemResults: CompleteBlitzResult["itemResults"] = [];

    for (const item of dedupedInputs) {
      const q = questionMap.get(item.questionId);
      if (!q) continue;
      const examId = q.exam?.id ?? q.examId;
      if (examId && blockedExamIds.has(examId)) continue;

      const existingMistake = mistakeMap.get(`${item.questionId}:${item.subKey}`) ?? null;
      const isAllowed = q.exam?.isPublished === true || Boolean(existingMistake);
      if (!isAllowed) continue;

      const stmt = parseStatementsSafe(q.statementsJson).find((s) => s.key.toLowerCase() === item.subKey);
      if (!stmt) continue;

      const correctValue = Boolean(stmt.isTrue);
      const isCorrect = item.answer === correctValue;
      totalVerified += 1;
      if (isCorrect) {
        correctCount += 1;
        currentCombo += 1;
        if (currentCombo > maxCombo) maxCombo = currentCombo;
      } else {
        currentCombo = 0;
      }

      const masteredNow = await applyBlitzMistakeUpdateInTx(tx, {
        userId,
        question: q,
        subKey: item.subKey,
        answer: item.answer,
        isCorrect,
        existingMistake,
        now,
      });
      if (masteredNow) masteredCount += 1;

      itemResults.push({
        questionId: q.id,
        subKey: item.subKey,
        isCorrect,
        correctValue,
        trapExplanation: stmt.trapExplanation?.trim() || q.explanation || "Ôn lại kiến thức trọng tâm của mệnh đề này.",
        masteredNow,
      });
    }

    const serverXp = calculateMistakeBlitzXp(correctCount, maxCombo);
    const xpRes = await awardStudentXpInTx(tx, {
      userId,
      sourceType: "MISTAKE_BLITZ",
      sourceKey,
      amount: serverXp,
      metadata: { sessionId: cleanSessionId, totalVerified, correctCount, maxCombo, masteredCount },
      now,
      recordZeroForIdempotency: true,
    });

    return {
      sessionId: cleanSessionId,
      totalVerified,
      correctCount,
      maxCombo,
      masteredCount,
      xpAwarded: xpRes.awarded,
      alreadyAwarded: xpRes.alreadyAwarded,
      cappedOut: xpRes.cappedOut,
      totalXp: xpRes.xp,
      itemResults,
    };
  });
}
