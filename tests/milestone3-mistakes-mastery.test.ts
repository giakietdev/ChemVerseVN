import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { prisma } from "../src/lib/prisma";
import { gradeFullExam, type QuestionGradingInput } from "../src/lib/exam-grading";
import {
  calculateMistakeBlitzXp,
  DAILY_XP_CAPS,
  XP_REWARDS,
} from "../src/lib/gamification";
import {
  completeMistakeBlitzSession,
  extractWrongMistakeEntries,
  recordExamSubmissionMistakes,
  signBlitzSessionId,
  submitMistakeReviewResult,
} from "../src/lib/student-mistakes";
import {
  computeTopicMasteryFromData,
  type TopicMasterySourceTopic,
} from "../src/lib/student-mastery";
import { GET as getMistakesApi } from "../src/app/api/student/mistakes/route";
import { POST as postReviewApi } from "../src/app/api/student/mistakes/review/route";
import { GET as getBlitzApi } from "../src/app/api/student/mistakes/blitz/route";
import { POST as postBlitzCompleteApi } from "../src/app/api/student/mistakes/blitz/complete/route";
import { GET as getMasteryApi } from "../src/app/api/student/mastery/route";

function patchPrisma(overrides: Record<string, unknown>): () => void {
  const prismaRecord = prisma as unknown as Record<string, unknown>;
  const originals = new Map<string, unknown>();
  for (const [key, value] of Object.entries(overrides)) {
    originals.set(key, prismaRecord[key]);
    prismaRecord[key] = value;
  }
  return () => {
    for (const [key, value] of originals.entries()) {
      prismaRecord[key] = value;
    }
  };
}

const SAMPLE_QUESTIONS: Array<QuestionGradingInput & { topicId: string; examId: string }> = [
  {
    id: "q-p1-1",
    examId: "exam-1",
    topicId: "topic-1",
    partNumber: 1,
    orderIndex: 1,
    type: "MULTIPLE_CHOICE",
    stem: "Ester đơn chức là chất nào?",
    correctOption: "A",
    explanation: "HCOOCH3 là ester đơn chức.",
  },
  {
    id: "q-p1-2",
    examId: "exam-1",
    topicId: "topic-1",
    partNumber: 1,
    orderIndex: 2,
    type: "MULTIPLE_CHOICE",
    stem: "Glucose có công thức là?",
    correctOption: "B",
    explanation: "Glucose có công thức C6H12O6.",
  },
  {
    id: "q-p2-1",
    examId: "exam-1",
    topicId: "topic-2",
    partNumber: 2,
    orderIndex: 3,
    type: "TRUE_FALSE_GROUP",
    stem: "Xét phản ứng xà phòng hóa ethyl acetate:",
    statementsJson: JSON.stringify([
      { key: "a", text: "Xảy ra một chiều trong môi trường kiềm", isTrue: true, trapExplanation: "Xà phòng hóa là phản ứng một chiều." },
      { key: "b", text: "Tạo ra ethanol và sodium acetate", isTrue: true, trapExplanation: "Đúng sản phẩm." },
      { key: "c", text: "Không cần đun nóng vẫn xảy ra hoàn toàn tức thì", isTrue: false, trapExplanation: "Cần đun nóng để tăng tốc độ phản ứng." },
      { key: "d", text: "Ester tan vô hạn trong nước", isTrue: false, trapExplanation: "Ester ít tan trong nước và nổi lên trên." },
    ]),
    explanation: "Phản ứng xà phòng hóa ethyl acetate.",
  },
  {
    id: "q-p3-1",
    examId: "exam-1",
    topicId: "topic-3",
    partNumber: 3,
    orderIndex: 4,
    type: "SHORT_ANSWER",
    stem: "Tính khối lượng kết tủa thu được (gam)?",
    shortAnswerValue: 12.5,
    shortAnswerTolerance: 0.05,
    shortAnswerUnit: "gam",
    explanation: "m = 12.5 gam.",
  },
];

test("M3-4 APIs — all 5 student mistake & mastery routes enforce 401 when unauthenticated", async () => {
  const r1 = await getMistakesApi(new NextRequest("http://localhost/api/student/mistakes"));
  assert.equal(r1.status, 401);

  const r2 = await postReviewApi(
    new NextRequest("http://localhost/api/student/mistakes/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mistakeId: "m1", answer: "A" }),
    })
  );
  assert.equal(r2.status, 401);

  const r3 = await getBlitzApi(new NextRequest("http://localhost/api/student/mistakes/blitz"));
  assert.equal(r3.status, 401);

  const r4 = await postBlitzCompleteApi(
    new NextRequest("http://localhost/api/student/mistakes/blitz/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: "s1", results: [] }),
    })
  );
  assert.equal(r4.status, 401);

  const r5 = await getMasteryApi(new NextRequest("http://localhost/api/student/mastery"));
  assert.equal(r5.status, 401);
});

test("extractWrongMistakeEntries & recordExamSubmissionMistakes security gates", async (t) => {
  const gradingResult = gradeFullExam(SAMPLE_QUESTIONS, {
    part1: { "1": "A", "2": "C" }, // q1 right, q2 wrong
    part2: { "3": { a: true, b: false, c: true } }, // a right, b wrong, c wrong, d blank
    part3: { "4": "99" }, // wrong
  });

  const extracted = extractWrongMistakeEntries(SAMPLE_QUESTIONS, gradingResult, "exam-1");
  assert.equal(extracted.length, 5);
  assert.deepEqual(
    extracted.map((e) => `${e.questionId}:${e.subKey}`),
    ["q-p1-2:", "q-p2-1:b", "q-p2-1:c", "q-p2-1:d", "q-p3-1:"]
  );
  assert.equal(extracted[0].lastWrongAnswer, "C");
  assert.equal(extracted[1].lastWrongAnswer, "false");
  assert.equal(extracted[3].lastWrongAnswer, null); // blank statement d
  assert.equal(extracted[4].lastWrongAnswer, "99");

  let upsertCalls = 0;
  let bulkRawCalls = 0;
  const restore = patchPrisma({
    $executeRaw: async () => {
      bulkRawCalls += 1;
      return 5;
    },
    studentMistake: {
      upsert: async () => {
        upsertCalls += 1;
        return {};
      },
    },
  });
  t.after(restore);

  // Gate 1: showAnswerAfterSubmit = false -> MUST NOT write
  const resHidden = await recordExamSubmissionMistakes({
    userId: "stu-1",
    examId: "exam-1",
    questions: SAMPLE_QUESTIONS,
    gradingResult,
    canViewAnswers: true,
    showAnswerAfterSubmit: false,
    isDisqualified: false,
  });
  assert.equal(resHidden.recorded, 0);
  assert.equal(upsertCalls, 0);
  assert.equal(bulkRawCalls, 0);

  // Gate 2: canViewAnswers = false -> MUST NOT write
  const resNoView = await recordExamSubmissionMistakes({
    userId: "stu-1",
    examId: "exam-1",
    questions: SAMPLE_QUESTIONS,
    gradingResult,
    canViewAnswers: false,
    showAnswerAfterSubmit: true,
    isDisqualified: false,
  });
  assert.equal(resNoView.recorded, 0);
  assert.equal(upsertCalls, 0);
  assert.equal(bulkRawCalls, 0);

  // Gate 3: isDisqualified = true -> MUST NOT write
  const resDisq = await recordExamSubmissionMistakes({
    userId: "stu-1",
    examId: "exam-1",
    questions: SAMPLE_QUESTIONS,
    gradingResult,
    canViewAnswers: true,
    showAnswerAfterSubmit: true,
    isDisqualified: true,
  });
  assert.equal(resDisq.recorded, 0);
  assert.equal(upsertCalls, 0);
  assert.equal(bulkRawCalls, 0);

  // Allowed submission -> records all 5 mistakes in a SINGLE bulk SQL query
  const resOk = await recordExamSubmissionMistakes({
    userId: "stu-1",
    examId: "exam-1",
    questions: SAMPLE_QUESTIONS,
    gradingResult,
    canViewAnswers: true,
    showAnswerAfterSubmit: true,
    isDisqualified: false,
  });
  assert.equal(resOk.recorded, 5);
  assert.equal(bulkRawCalls, 1);
  assert.equal(upsertCalls, 0);

  // Legacy stub guard when prisma.studentMistake is missing
  const restoreMissing = patchPrisma({ studentMistake: undefined });
  try {
    const resStubbed = await recordExamSubmissionMistakes({
      userId: "stu-1",
      examId: "exam-1",
      questions: SAMPLE_QUESTIONS,
      gradingResult,
      canViewAnswers: true,
      showAnswerAfterSubmit: true,
      isDisqualified: false,
    });
    assert.equal(resStubbed.recorded, 0);
  } finally {
    restoreMissing();
  }
});

test("submitMistakeReviewResult — 2 consecutive correct answers promote ACTIVE to MASTERED", async (t) => {
  const row = {
    id: "m-p3-1",
    userId: "stu-1",
    questionId: "q-p3-1",
    subKey: "",
    wrongCount: 1,
    consecutiveRight: 0,
    status: "ACTIVE",
    lastWrongAnswer: "99",
    lastWrongAt: new Date("2026-05-01T00:00:00Z"),
    lastReviewedAt: null as Date | null,
    masteredAt: null as Date | null,
    question: {
      id: "q-p3-1",
      type: "SHORT_ANSWER",
      partNumber: 3,
      correctOption: null,
      statementsJson: null,
      shortAnswerValue: 12.5,
      shortAnswerTolerance: 0.05,
      shortAnswerUnit: "gam",
      explanation: "m = 12.5 gam",
      conservationMethod: "Bảo toàn khối lượng",
      exam: { id: "exam-1", isPublished: true },
    },
  };

  const restore = patchPrisma({
    exam: {
      findMany: async () => [{ id: "exam-1", isPublished: true }],
    },
    classroomAssignment: {
      findMany: async () => [],
    },
    examSubmission: {
      findMany: async () => [],
    },
    studentMistake: {
      findFirst: async () => ({ ...row }),
      update: async (args: { data: Record<string, unknown> }) => {
        if (typeof args.data.consecutiveRight === "number") {
          row.consecutiveRight = args.data.consecutiveRight;
        }
        if (typeof args.data.status === "string") {
          row.status = args.data.status;
        }
        if (args.data.wrongCount && typeof args.data.wrongCount === "object") {
          row.wrongCount += (args.data.wrongCount as { increment: number }).increment;
        }
        if (args.data.masteredAt !== undefined) {
          row.masteredAt = args.data.masteredAt as Date | null;
        }
        return { ...row };
      },
    },
  });
  t.after(restore);

  // 1st correct review using Vietnamese comma decimal "12,5" -> consecutiveRight=1, still ACTIVE
  const r1 = await submitMistakeReviewResult("stu-1", {
    mistakeId: "m-p3-1",
    answer: "12,5",
  });
  assert.equal(r1.isCorrect, true);
  assert.equal(r1.consecutiveRight, 1);
  assert.equal(r1.status, "ACTIVE");
  assert.equal(r1.mastered, false);

  // Wrong answer resets streak back to 0 and increments wrongCount
  const rWrong = await submitMistakeReviewResult("stu-1", {
    mistakeId: "m-p3-1",
    answer: "10.0",
  });
  assert.equal(rWrong.isCorrect, false);
  assert.equal(rWrong.consecutiveRight, 0);
  assert.equal(rWrong.wrongCount, 2);
  assert.equal(rWrong.status, "ACTIVE");

  // 2 consecutive right answers -> transitions to MASTERED
  const r2 = await submitMistakeReviewResult("stu-1", {
    mistakeId: "m-p3-1",
    answer: "12.5",
  });
  assert.equal(r2.consecutiveRight, 1);
  assert.equal(r2.status, "ACTIVE");

  const r3 = await submitMistakeReviewResult("stu-1", {
    mistakeId: "m-p3-1",
    answer: "12.52", // within 0.05 tolerance
  });
  assert.equal(r3.isCorrect, true);
  assert.equal(r3.consecutiveRight, 2);
  assert.equal(r3.status, "MASTERED");
  assert.equal(r3.mastered, true);
  assert.ok(row.masteredAt instanceof Date);
});

test("calculateMistakeBlitzXp & completeMistakeBlitzSession — server re-grading and 120 XP daily cap", async (t) => {
  assert.equal(XP_REWARDS.MISTAKE_BLITZ_PER_CORRECT, 4);
  assert.equal(XP_REWARDS.MISTAKE_BLITZ_MAX_SESSION, 40);
  assert.equal(DAILY_XP_CAPS.MISTAKE_BLITZ, 120);

  assert.equal(calculateMistakeBlitzXp(0, 0), 0);
  assert.equal(calculateMistakeBlitzXp(-3, 5), 0);
  assert.equal(calculateMistakeBlitzXp(1, 1), 4);
  assert.equal(calculateMistakeBlitzXp(2, 2), 8);
  assert.equal(calculateMistakeBlitzXp(12, 12), 40); // capped at MISTAKE_BLITZ_MAX_SESSION

  const profileMap = new Map<
    string,
    { userId: string; xp: number; currentStreak: number; longestStreak: number; lastStudyDate: string | null }
  >();
  const ledgerMap = new Map<
    string,
    { userId: string; sourceType: string; sourceKey: string; dateKey: string; amount: number }
  >();
  const mistakes = new Map<
    string,
    { id: string; userId: string; questionId: string; subKey: string; consecutiveRight: number; status: string; wrongCount: number }
  >();
  mistakes.set("q-pub-1:a", {
    id: "m-blitz-1",
    userId: "stu-blitz",
    questionId: "q-pub-1",
    subKey: "a",
    consecutiveRight: 1,
    status: "ACTIVE",
    wrongCount: 2,
  });

  const publicQuestions = [1, 2, 3].map((idx) => ({
    id: `q-pub-${idx}`,
    examId: "exam-pub",
    topicId: "topic-1",
    type: "TRUE_FALSE_GROUP",
    statementsJson: JSON.stringify([
      { key: "a", text: `Pub ${idx}a`, isTrue: true, trapExplanation: "Trap a" },
      { key: "b", text: `Pub ${idx}b`, isTrue: false, trapExplanation: "Trap b" },
      { key: "c", text: `Pub ${idx}c`, isTrue: true, trapExplanation: "Trap c" },
      { key: "d", text: `Pub ${idx}d`, isTrue: false, trapExplanation: "Trap d" },
    ]),
    explanation: "Public explanation",
    exam: { id: "exam-pub", isPublished: true },
  }));

  const hiddenDeptQuestion = {
    id: "q-hidden-dept",
    examId: "exam-dept-draft",
    topicId: "topic-1",
    type: "TRUE_FALSE_GROUP",
    statementsJson: JSON.stringify([
      { key: "a", text: "Secret dept statement", isTrue: true, trapExplanation: "Secret" },
    ]),
    explanation: "Secret",
    exam: { id: "exam-dept-draft", isPublished: false },
  };

  const allDbQuestions = [...publicQuestions, hiddenDeptQuestion];

  const studentMistakeDelegate = {
    findMany: async () => Array.from(mistakes.values()),
    update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
      for (const m of mistakes.values()) {
        if (m.id === args.where.id) {
          if (typeof args.data.consecutiveRight === "number") m.consecutiveRight = args.data.consecutiveRight;
          if (typeof args.data.status === "string") m.status = args.data.status;
          return m;
        }
      }
      return null;
    },
    upsert: async (args: {
      where: { userId_questionId_subKey: { userId: string; questionId: string; subKey: string } };
    }) => {
      const w = args.where.userId_questionId_subKey;
      const k = `${w.questionId}:${w.subKey}`;
      const existing = mistakes.get(k);
      if (existing) {
        existing.wrongCount += 1;
        existing.consecutiveRight = 0;
        existing.status = "ACTIVE";
        return existing;
      }
      const created = {
        id: `m-new-${mistakes.size + 1}`,
        userId: w.userId,
        questionId: w.questionId,
        subKey: w.subKey,
        consecutiveRight: 0,
        status: "ACTIVE",
        wrongCount: 1,
      };
      mistakes.set(k, created);
      return created;
    },
  };

  const txStub = {
    $executeRaw: async () => 1,
    studentMistake: studentMistakeDelegate,
    xpLedger: {
      findUnique: async (args: { where: { userId_sourceKey: { userId: string; sourceKey: string } } }) =>
        ledgerMap.get(`${args.where.userId_sourceKey.userId}::${args.where.userId_sourceKey.sourceKey}`) ?? null,
      aggregate: async (args: { where: { userId: string; dateKey: string; sourceType: string } }) => {
        let sum = 0;
        for (const row of ledgerMap.values()) {
          if (
            row.userId === args.where.userId &&
            row.dateKey === args.where.dateKey &&
            row.sourceType === args.where.sourceType
          ) {
            sum += row.amount;
          }
        }
        return { _sum: { amount: sum } };
      },
      create: async (args: {
        data: { userId: string; sourceType: string; sourceKey: string; dateKey: string; amount: number };
      }) => {
        ledgerMap.set(`${args.data.userId}::${args.data.sourceKey}`, args.data);
        return args.data;
      },
    },
    studentGamification: {
      findUnique: async (args: { where: { userId: string } }) =>
        profileMap.get(args.where.userId) ?? null,
      upsert: async (args: {
        where: { userId: string };
        create: { userId: string; xp: number; currentStreak: number; longestStreak: number; lastStudyDate: string | null };
        update: { xp: number; currentStreak: number; longestStreak: number; lastStudyDate: string | null };
      }) => {
        const existing = profileMap.get(args.where.userId);
        const next = existing ? { ...existing, ...args.update } : { ...args.create };
        profileMap.set(args.where.userId, next);
        return next;
      },
    },
  };

  const restore = patchPrisma({
    exam: {
      findMany: async (args: { where: { id: { in: string[] } } }) => {
        const set = new Set(args.where.id.in);
        return [
          { id: "exam-pub", isPublished: true },
          { id: "exam-dept-draft", isPublished: false },
        ].filter((e) => set.has(e.id));
      },
    },
    question: {
      findMany: async (args: { where: { id: { in: string[] } } }) => {
        const set = new Set(args.where.id.in);
        return allDbQuestions.filter((q) => set.has(q.id));
      },
    },
    classroomAssignment: {
      findMany: async () => [],
    },
    examSubmission: {
      findMany: async () => [],
    },
    studentMistake: studentMistakeDelegate,
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(txStub),
  });
  t.after(restore);

  const perfect12 = [
    { questionId: "q-pub-1", subKey: "a", answer: true },
    { questionId: "q-pub-1", subKey: "b", answer: false },
    { questionId: "q-pub-1", subKey: "c", answer: true },
    { questionId: "q-pub-1", subKey: "d", answer: false },
    { questionId: "q-pub-2", subKey: "a", answer: true },
    { questionId: "q-pub-2", subKey: "b", answer: false },
    { questionId: "q-pub-2", subKey: "c", answer: true },
    { questionId: "q-pub-2", subKey: "d", answer: false },
    { questionId: "q-pub-3", subKey: "a", answer: true },
    { questionId: "q-pub-3", subKey: "b", answer: false },
    { questionId: "q-pub-3", subKey: "c", answer: true },
    { questionId: "q-pub-3", subKey: "d", answer: false },
    // Unpublished department question injected by malicious client -> MUST be ignored!
    { questionId: "q-hidden-dept", subKey: "a", answer: true },
  ];

  const issuedAt = new Date("2026-05-10T02:59:50Z");
  const fixedNow = new Date("2026-05-10T03:00:00Z");
  const sess1 = signBlitzSessionId("stu-blitz", issuedAt);
  const sess2 = signBlitzSessionId("stu-blitz", issuedAt);
  const sess3 = signBlitzSessionId("stu-blitz", issuedAt);
  const sess4 = signBlitzSessionId("stu-blitz", issuedAt);

  // Session 1: 12 verified correct -> 40 XP; q-pub-1:a promoted from consecutiveRight=1 -> MASTERED
  const s1 = await completeMistakeBlitzSession("stu-blitz", {
    sessionId: sess1,
    results: perfect12,
    now: fixedNow,
  });
  assert.equal(s1.totalVerified, 12);
  assert.equal(s1.correctCount, 12);
  assert.equal(s1.maxCombo, 12);
  assert.equal(s1.masteredCount, 1);
  assert.equal(s1.xpAwarded, 40);
  assert.equal(mistakes.get("q-pub-1:a")?.status, "MASTERED");

  // Duplicate sessionId -> idempotent 0 XP
  const s1Dup = await completeMistakeBlitzSession("stu-blitz", {
    sessionId: sess1,
    results: perfect12,
    now: fixedNow,
  });
  assert.equal(s1Dup.xpAwarded, 0);
  assert.equal(s1Dup.alreadyAwarded, true);

  // Session 2 (40 -> total 80) & Session 3 (40 -> total 120 cap)
  const s2 = await completeMistakeBlitzSession("stu-blitz", {
    sessionId: sess2,
    results: perfect12,
    now: fixedNow,
  });
  const s3 = await completeMistakeBlitzSession("stu-blitz", {
    sessionId: sess3,
    results: perfect12,
    now: fixedNow,
  });
  assert.equal(s2.xpAwarded, 40);
  assert.equal(s3.xpAwarded, 40);

  // Session 4 on same day -> cappedOut = true, 0 XP
  const s4 = await completeMistakeBlitzSession("stu-blitz", {
    sessionId: sess4,
    results: perfect12,
    now: fixedNow,
  });
  assert.equal(s4.xpAwarded, 0);
  assert.equal(s4.cappedOut, true);
  assert.equal(s4.totalXp, 120);
});

test("computeTopicMasteryFromData — 13-topic mastery formula and Top 2 weakest ranking", () => {
  const topics: TopicMasterySourceTopic[] = Array.from({ length: 13 }, (_, idx) => {
    const n = idx + 1;
    return {
      id: `topic-${n}`,
      code: `CHEM-T${n}`,
      elementSymbol: `E${n}`,
      atomicNumber: n,
      title: `Chuyên đề ${n}`,
      grade: n <= 4 ? 10 : n <= 8 ? 11 : 12,
      textbookSeries: "KNTT",
      colorAccent: "#00F5D4",
      orderIndex: n,
      lessons: [
        { id: `l-${n}-1`, slug: `slug-${n}-1`, title: `Bài ${n}.1` },
        { id: `l-${n}-2`, slug: `slug-${n}-2`, title: `Bài ${n}.2` },
      ],
    };
  });

  // Topic 1: Both exam (1/2 = 50%) & lessons (2/2 = 100%) -> round(50*0.7 + 100*0.3) = 65 (DEVELOPING)
  // Topic 2: Exam only (1/4 = 25%), 0 lessons -> round(25) = 25 (WEAK)
  // Topic 3: Lessons only (1/2 = 50%), 0 exams -> round(50*0.5) = 25 (WEAK, 0 active mistakes)
  // Topic 4: Both exam (2/2 = 100%) & lessons (2/2 = 100%) -> 100 (MASTERED)
  // Topics 5..13: Neither -> null (UNSTARTED)
  const result = computeTopicMasteryFromData({
    topics,
    completedLessonIds: ["l-1-1", "l-1-2", "l-3-1", "l-4-1", "l-4-2"],
    submissions: [
      {
        id: "sub-1",
        examId: "exam-m",
        answersJson: JSON.stringify({
          part1: { "1": "A", "2": "C", "4": "A", "5": "B" },
          part2: { "3": { a: true, b: true, c: true, d: true } }, // only a is true -> 1/4 = 25%
        }),
        exam: {
          questions: [
            {
              id: "qm-1",
              topicId: "topic-1",
              partNumber: 1,
              orderIndex: 1,
              type: "MULTIPLE_CHOICE",
              stem: "Q1",
              correctOption: "A",
              explanation: "Exp",
            },
            {
              id: "qm-2",
              topicId: "topic-1",
              partNumber: 1,
              orderIndex: 2,
              type: "MULTIPLE_CHOICE",
              stem: "Q2",
              correctOption: "B",
              explanation: "Exp",
            },
            {
              id: "qm-3",
              topicId: "topic-2",
              partNumber: 2,
              orderIndex: 3,
              type: "TRUE_FALSE_GROUP",
              stem: "Q3",
              statementsJson: JSON.stringify([
                { key: "a", text: "a", isTrue: true },
                { key: "b", text: "b", isTrue: false },
                { key: "c", text: "c", isTrue: false },
                { key: "d", text: "d", isTrue: false },
              ]),
              explanation: "Exp",
            },
            {
              id: "qm-4",
              topicId: "topic-4",
              partNumber: 1,
              orderIndex: 4,
              type: "MULTIPLE_CHOICE",
              stem: "Q4",
              correctOption: "A",
              explanation: "Exp",
            },
            {
              id: "qm-5",
              topicId: "topic-4",
              partNumber: 1,
              orderIndex: 5,
              type: "MULTIPLE_CHOICE",
              stem: "Q5",
              correctOption: "B",
              explanation: "Exp",
            },
          ],
        },
      },
    ],
    activeMistakeCountByTopicId: {
      "topic-1": 1,
      "topic-2": 3,
    },
  });

  assert.equal(result.topics.length, 13);
  assert.equal(result.summary.totalTopics, 13);
  assert.equal(result.summary.startedTopics, 4);
  assert.equal(result.summary.masteredTopics, 1);

  const t1 = result.topics.find((t) => t.topicId === "topic-1")!;
  const t2 = result.topics.find((t) => t.topicId === "topic-2")!;
  const t3 = result.topics.find((t) => t.topicId === "topic-3")!;
  const t4 = result.topics.find((t) => t.topicId === "topic-4")!;
  const t5 = result.topics.find((t) => t.topicId === "topic-5")!;

  assert.equal(t1.masteryScore, 65);
  assert.equal(t1.status, "DEVELOPING");

  assert.equal(t2.masteryScore, 25);
  assert.equal(t2.status, "WEAK");
  assert.equal(t2.firstLessonSlug, "slug-2-1");

  assert.equal(t3.masteryScore, 25);
  assert.equal(t3.status, "WEAK");

  assert.equal(t4.masteryScore, 100);
  assert.equal(t4.status, "MASTERED");

  assert.equal(t5.masteryScore, null);
  assert.equal(t5.status, "UNSTARTED");

  // Top 2 weakest: topic-2 (score 25, 3 active mistakes) comes before topic-3 (score 25, 0 mistakes)
  assert.equal(result.weakestTopics.length, 2);
  assert.equal(result.weakestTopics[0].topicId, "topic-2");
  assert.equal(result.weakestTopics[1].topicId, "topic-3");
});
