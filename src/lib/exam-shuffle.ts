import { randomBytes } from "node:crypto";
import type { FullGradingResult } from "./exam-grading";

export interface ExamShuffleConfig {
  seed: string | null | undefined;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}

export interface ShufflableQuestionBase {
  id: string;
  partNumber: number;
  orderIndex: number;
  type: string;
  options?: unknown;
  optionsJson?: string | null;
}

export interface ExamAnswersPayload {
  part1?: Record<string, string>;
  part2?: Record<string, Record<string, boolean | null | undefined>>;
  part3?: Record<string, string | number>;
}

const CANONICAL_OPTION_KEYS = ["A", "B", "C", "D", "E", "F"] as const;

export function generateShuffleSeed(): string {
  return randomBytes(8).toString("hex");
}

/**
 * Deterministic PRNG backed by FNV-1a 32-bit string hash + Mulberry32.
 * Returns a sequence of floats in [0, 1).
 */
export function createSeededRng(seed: string): () => number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  let state = hash >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isShuffleActive(config: ExamShuffleConfig): boolean {
  return Boolean(
    config.seed &&
      config.seed.trim().length > 0 &&
      (config.shuffleQuestions || config.shuffleOptions)
  );
}

function isPart1MultipleChoice(q: ShufflableQuestionBase): boolean {
  return q.partNumber === 1 || (!q.partNumber && q.type === "MULTIPLE_CHOICE");
}

function isPart2TrueFalse(q: ShufflableQuestionBase): boolean {
  return q.partNumber === 2 || (!q.partNumber && q.type === "TRUE_FALSE_GROUP");
}

function isPart3ShortAnswer(q: ShufflableQuestionBase): boolean {
  return q.partNumber === 3 || (!q.partNumber && q.type === "SHORT_ANSWER");
}

function extractCanonicalOptionEntries(
  q: ShufflableQuestionBase
): Array<[string, string]> | null {
  let rawObj: Record<string, unknown> | null = null;

  if (isPlainRecord(q.options)) {
    rawObj = q.options;
  } else if (typeof q.optionsJson === "string" && q.optionsJson.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(q.optionsJson);
      if (isPlainRecord(parsed)) {
        rawObj = parsed;
      }
    } catch {
      return null;
    }
  }

  if (!rawObj) return null;

  const entries: Array<[string, string]> = [];
  const seen = new Set<string>();

  for (const key of CANONICAL_OPTION_KEYS) {
    if (Object.prototype.hasOwnProperty.call(rawObj, key)) {
      entries.push([key, String(rawObj[key] ?? "")]);
      seen.add(key);
    }
  }

  const remainingKeys = Object.keys(rawObj)
    .filter((k) => !seen.has(k))
    .sort();
  for (const key of remainingKeys) {
    entries.push([key, String(rawObj[key] ?? "")]);
  }

  return entries.length > 0 ? entries : null;
}

function getDisplayOptionKey(index: number): string {
  if (index < CANONICAL_OPTION_KEYS.length) {
    return CANONICAL_OPTION_KEYS[index];
  }
  return String.fromCharCode(65 + index);
}

interface PlannedQuestionEntry<Q extends ShufflableQuestionBase> {
  question: Q;
  canonicalOrderIndex: number;
  displayOrderIndex: number;
  shuffledOptions: Record<string, string> | null;
  displayToCanonicalOption: Record<string, string> | null;
}

function computeShufflePlan<Q extends ShufflableQuestionBase>(
  questions: readonly Q[],
  config: ExamShuffleConfig
): PlannedQuestionEntry<Q>[] {
  const seed = config.seed!.trim();

  // Sort canonically by (partNumber, orderIndex) so GET and POST /submit always build identical plans.
  const canonicalSorted = [...questions].sort(
    (a, b) => a.partNumber - b.partNumber || a.orderIndex - b.orderIndex
  );

  // Group strictly by partNumber (preserving Part I, II, III boundaries).
  const partMap = new Map<number, Q[]>();
  for (const q of canonicalSorted) {
    const list = partMap.get(q.partNumber);
    if (list) {
      list.push(q);
    } else {
      partMap.set(q.partNumber, [q]);
    }
  }

  const orderedParts = Array.from(partMap.keys()).sort((a, b) => a - b);
  const arrangedQuestions: Q[] = [];

  for (const partNumber of orderedParts) {
    const group = partMap.get(partNumber) ?? [];
    if (config.shuffleQuestions && group.length > 1) {
      const partRng = createSeededRng(`${seed}:part:${partNumber}`);
      arrangedQuestions.push(...shuffleWithRng(group, partRng));
    } else {
      arrangedQuestions.push(...group);
    }
  }

  return arrangedQuestions.map((question, idx) => {
    const displayOrderIndex = idx + 1;
    let shuffledOptions: Record<string, string> | null = null;
    let displayToCanonicalOption: Record<string, string> | null = null;

    // Shuffle options ONLY for Part I MULTIPLE_CHOICE; Part II statements a/b/c/d ALWAYS keep original order.
    if (config.shuffleOptions && isPart1MultipleChoice(question)) {
      const entries = extractCanonicalOptionEntries(question);
      if (entries && entries.length > 1) {
        const optRng = createSeededRng(`${seed}:opt:${question.id}`);
        const shuffledEntries = shuffleWithRng(entries, optRng);
        shuffledOptions = {};
        displayToCanonicalOption = {};

        shuffledEntries.forEach(([origKey, text], optIdx) => {
          const displayKey = getDisplayOptionKey(optIdx);
          shuffledOptions![displayKey] = text;
          displayToCanonicalOption![displayKey] = origKey;
        });
      }
    }

    return {
      question,
      canonicalOrderIndex: question.orderIndex,
      displayOrderIndex,
      shuffledOptions,
      displayToCanonicalOption,
    };
  });
}

/**
 * Produces a deterministic per-attempt shuffled view of exam questions.
 * - Preserves Part I / II / III grouping; shuffles questions ONLY within each Part.
 * - Reassigns sequential display orderIndex (1..N) without leaking canonical order.
 * - Shuffles Part I MULTIPLE_CHOICE options and relabels A/B/C/D when shuffleOptions=true.
 * - Preserves Part II TRUE_FALSE_GROUP statement order a, b, c, d unconditionally.
 */
export function buildShuffledExamView<Q extends ShufflableQuestionBase>(
  questions: readonly Q[],
  config: ExamShuffleConfig
): Q[] {
  if (!isShuffleActive(config) || questions.length === 0) {
    return [...questions];
  }

  const plan = computeShufflePlan(questions, config);
  return plan.map((entry) => {
    const nextQuestion: Q = {
      ...entry.question,
      orderIndex: entry.displayOrderIndex,
    };

    if (entry.shuffledOptions) {
      if ("options" in nextQuestion) {
        (nextQuestion as ShufflableQuestionBase).options = entry.shuffledOptions;
      }
      if (typeof nextQuestion.optionsJson === "string") {
        (nextQuestion as ShufflableQuestionBase).optionsJson = JSON.stringify(
          entry.shuffledOptions
        );
      }
    }

    return nextQuestion;
  });
}

function resolvePlannedEntry<Q extends ShufflableQuestionBase>(
  rawKey: string,
  byDisplayOrder: Map<number, PlannedQuestionEntry<Q>>,
  byQuestionId: Map<string, PlannedQuestionEntry<Q>>,
  partMatcher: (q: ShufflableQuestionBase) => boolean
): PlannedQuestionEntry<Q> | undefined {
  if (/^\d+$/.test(rawKey)) {
    const byDisplay = byDisplayOrder.get(Number(rawKey));
    if (byDisplay && partMatcher(byDisplay.question)) {
      return byDisplay;
    }
  }
  const byId = byQuestionId.get(rawKey);
  if (byId && partMatcher(byId.question)) {
    return byId;
  }
  return undefined;
}

function canonicalizePart1Answers<Q extends ShufflableQuestionBase>(
  part1: Record<string, unknown>,
  byDisplayOrder: Map<number, PlannedQuestionEntry<Q>>,
  byQuestionId: Map<string, PlannedQuestionEntry<Q>>
): Record<string, string> {
  const canonicalPart1: Record<string, string> = {};
  for (const [rawKey, rawChoice] of Object.entries(part1)) {
    if (typeof rawChoice !== "string") continue;
    const entry = resolvePlannedEntry(rawKey, byDisplayOrder, byQuestionId, isPart1MultipleChoice);
    if (entry) {
      const normalizedDisplayKey = rawChoice.trim().toUpperCase();
      canonicalPart1[String(entry.canonicalOrderIndex)] =
        entry.displayToCanonicalOption?.[normalizedDisplayKey] ?? rawChoice;
    } else {
      canonicalPart1[rawKey] = rawChoice;
    }
  }
  return canonicalPart1;
}

function canonicalizePart2Answers<Q extends ShufflableQuestionBase>(
  part2: Record<string, unknown>,
  byDisplayOrder: Map<number, PlannedQuestionEntry<Q>>,
  byQuestionId: Map<string, PlannedQuestionEntry<Q>>
): Record<string, Record<string, boolean | null | undefined>> {
  const canonicalPart2: Record<string, Record<string, boolean | null | undefined>> = {};
  for (const [rawKey, subMap] of Object.entries(part2)) {
    if (!isPlainRecord(subMap)) continue;
    const entry = resolvePlannedEntry(rawKey, byDisplayOrder, byQuestionId, isPart2TrueFalse);
    const targetKey = entry ? String(entry.canonicalOrderIndex) : rawKey;
    canonicalPart2[targetKey] = {
      ...(subMap as Record<string, boolean | null | undefined>),
    };
  }
  return canonicalPart2;
}

function canonicalizePart3Answers<Q extends ShufflableQuestionBase>(
  part3: Record<string, unknown>,
  byDisplayOrder: Map<number, PlannedQuestionEntry<Q>>,
  byQuestionId: Map<string, PlannedQuestionEntry<Q>>
): Record<string, string | number> {
  const canonicalPart3: Record<string, string | number> = {};
  for (const [rawKey, rawVal] of Object.entries(part3)) {
    if (typeof rawVal !== "string" && typeof rawVal !== "number") continue;
    const entry = resolvePlannedEntry(rawKey, byDisplayOrder, byQuestionId, isPart3ShortAnswer);
    const targetKey = entry ? String(entry.canonicalOrderIndex) : rawKey;
    canonicalPart3[targetKey] = rawVal;
  }
  return canonicalPart3;
}

/**
 * Maps student answers from display orderIndex & display option letters back to
 * canonical question orderIndex & canonical option letters before grading/storage.
 * When shuffling is inactive, returns rawAnswers unchanged for 100% backward compatibility.
 */
export function canonicalizeSubmittedAnswers<Q extends ShufflableQuestionBase>(
  questions: readonly Q[],
  rawAnswers: ExamAnswersPayload | null | undefined,
  config: ExamShuffleConfig
): ExamAnswersPayload {
  if (!rawAnswers || typeof rawAnswers !== "object") {
    return {};
  }
  if (!isShuffleActive(config) || questions.length === 0) {
    return rawAnswers;
  }

  const plan = computeShufflePlan(questions, config);
  const byDisplayOrder = new Map<number, PlannedQuestionEntry<Q>>();
  const byQuestionId = new Map<string, PlannedQuestionEntry<Q>>();

  for (const entry of plan) {
    byDisplayOrder.set(entry.displayOrderIndex, entry);
    byQuestionId.set(entry.question.id, entry);
  }

  const canonical: ExamAnswersPayload = {};
  if (isPlainRecord(rawAnswers.part1)) {
    canonical.part1 = canonicalizePart1Answers(rawAnswers.part1, byDisplayOrder, byQuestionId);
  }
  if (isPlainRecord(rawAnswers.part2)) {
    canonical.part2 = canonicalizePart2Answers(rawAnswers.part2, byDisplayOrder, byQuestionId);
  }
  if (isPlainRecord(rawAnswers.part3)) {
    canonical.part3 = canonicalizePart3Answers(rawAnswers.part3, byDisplayOrder, byQuestionId);
  }

  return canonical;
}

function invertOptionMap(
  displayToCanonical: Record<string, string> | null
): Record<string, string> | null {
  if (!displayToCanonical) return null;
  const inverse: Record<string, string> = {};
  for (const [displayKey, canonicalKey] of Object.entries(displayToCanonical)) {
    inverse[canonicalKey.trim().toUpperCase()] = displayKey;
  }
  return inverse;
}

function resolveCanonicalPlannedEntry<Q extends ShufflableQuestionBase>(
  rawKey: string,
  byCanonicalOrder: Map<number, PlannedQuestionEntry<Q>>,
  byQuestionId: Map<string, PlannedQuestionEntry<Q>>,
  partMatcher: (q: ShufflableQuestionBase) => boolean
): PlannedQuestionEntry<Q> | undefined {
  if (/^\d+$/.test(rawKey)) {
    const byCanonical = byCanonicalOrder.get(Number(rawKey));
    if (byCanonical && partMatcher(byCanonical.question)) {
      return byCanonical;
    }
  }
  const byId = byQuestionId.get(rawKey);
  if (byId && partMatcher(byId.question)) {
    return byId;
  }
  return undefined;
}

/**
 * Nghịch đảo của `canonicalizeSubmittedAnswers`:
 * Quy chiếu đáp án đã lưu theo thứ tự gốc (canonical) ngược về thứ tự câu hỏi và chữ cái
 * phương án A/B/C/D hiển thị của lượt trộn đề, giúp học sinh xem lại bài làm sau nộp
 * khi `showAnswerAfterSubmit = false` mà không làm lộ thứ tự đề gốc.
 */
export function mapCanonicalAnswersToShuffledView<Q extends ShufflableQuestionBase>(
  questions: readonly Q[],
  canonicalAnswers: ExamAnswersPayload | null | undefined,
  config: ExamShuffleConfig
): ExamAnswersPayload {
  if (!canonicalAnswers || typeof canonicalAnswers !== "object") {
    return {};
  }
  if (!isShuffleActive(config) || questions.length === 0) {
    return canonicalAnswers;
  }

  const plan = computeShufflePlan(questions, config);
  const byCanonicalOrder = new Map<number, PlannedQuestionEntry<Q>>();
  const byQuestionId = new Map<string, PlannedQuestionEntry<Q>>();

  for (const entry of plan) {
    byCanonicalOrder.set(entry.canonicalOrderIndex, entry);
    byQuestionId.set(entry.question.id, entry);
  }

  const mapped: ExamAnswersPayload = {};

  if (isPlainRecord(canonicalAnswers.part1)) {
    const mappedPart1: Record<string, string> = {};
    for (const [rawKey, rawChoice] of Object.entries(canonicalAnswers.part1)) {
      if (typeof rawChoice !== "string") continue;
      const entry = resolveCanonicalPlannedEntry(
        rawKey,
        byCanonicalOrder,
        byQuestionId,
        isPart1MultipleChoice
      );
      if (entry) {
        const canonicalToDisplay = invertOptionMap(entry.displayToCanonicalOption);
        const normalizedCanonicalKey = rawChoice.trim().toUpperCase();
        mappedPart1[String(entry.displayOrderIndex)] =
          canonicalToDisplay?.[normalizedCanonicalKey] ?? rawChoice;
      } else {
        mappedPart1[rawKey] = rawChoice;
      }
    }
    mapped.part1 = mappedPart1;
  }

  if (isPlainRecord(canonicalAnswers.part2)) {
    const mappedPart2: Record<string, Record<string, boolean | null | undefined>> = {};
    for (const [rawKey, subMap] of Object.entries(canonicalAnswers.part2)) {
      if (!isPlainRecord(subMap)) continue;
      const entry = resolveCanonicalPlannedEntry(
        rawKey,
        byCanonicalOrder,
        byQuestionId,
        isPart2TrueFalse
      );
      const targetKey = entry ? String(entry.displayOrderIndex) : rawKey;
      mappedPart2[targetKey] = {
        ...(subMap as Record<string, boolean | null | undefined>),
      };
    }
    mapped.part2 = mappedPart2;
  }

  if (isPlainRecord(canonicalAnswers.part3)) {
    const mappedPart3: Record<string, string | number> = {};
    for (const [rawKey, rawVal] of Object.entries(canonicalAnswers.part3)) {
      if (typeof rawVal !== "string" && typeof rawVal !== "number") continue;
      const entry = resolveCanonicalPlannedEntry(
        rawKey,
        byCanonicalOrder,
        byQuestionId,
        isPart3ShortAnswer
      );
      const targetKey = entry ? String(entry.displayOrderIndex) : rawKey;
      mappedPart3[targetKey] = rawVal;
    }
    mapped.part3 = mappedPart3;
  }

  return mapped;
}

/**
 * Đánh khóa lại `sanitizedResult.questionResults` theo `displayOrderIndex` (và quy chiếu
 * lại chữ cái `userAnswer` Phần I sang chữ cái hiển thị) để khớp 100% giao diện trộn đề
 * sau khi nộp bài trong chế độ ẩn đáp án (`answersHidden === true`).
 */
export function remapSanitizedGradingToShuffledView<Q extends ShufflableQuestionBase>(
  questions: readonly Q[],
  sanitizedResult: FullGradingResult,
  config: ExamShuffleConfig
): FullGradingResult {
  if (!isShuffleActive(config) || questions.length === 0) {
    return sanitizedResult;
  }

  const plan = computeShufflePlan(questions, config);
  const byPartAndCanonical = new Map<string, PlannedQuestionEntry<Q>>();
  const byCanonicalOrder = new Map<number, PlannedQuestionEntry<Q>>();

  for (const entry of plan) {
    byPartAndCanonical.set(`${entry.question.partNumber}:${entry.canonicalOrderIndex}`, entry);
    byCanonicalOrder.set(entry.canonicalOrderIndex, entry);
  }

  const remappedResults: FullGradingResult["questionResults"] = {};

  for (const [rawKey, qRes] of Object.entries(sanitizedResult.questionResults)) {
    const canonicalNum = Number(rawKey);
    const entry =
      byPartAndCanonical.get(`${qRes.partNumber}:${canonicalNum}`) ??
      byCanonicalOrder.get(canonicalNum);

    const targetNum = entry ? entry.displayOrderIndex : canonicalNum;
    let remappedUserAnswer = qRes.userAnswer;

    if (
      entry &&
      isPart1MultipleChoice(entry.question) &&
      typeof qRes.userAnswer === "string" &&
      entry.displayToCanonicalOption
    ) {
      const canonicalToDisplay = invertOptionMap(entry.displayToCanonicalOption);
      const normalizedCanonicalKey = qRes.userAnswer.trim().toUpperCase();
      remappedUserAnswer = canonicalToDisplay?.[normalizedCanonicalKey] ?? qRes.userAnswer;
    }

    remappedResults[targetNum] = {
      ...qRes,
      userAnswer: remappedUserAnswer,
    };
  }

  return {
    ...sanitizedResult,
    questionResults: remappedResults,
  };
}
