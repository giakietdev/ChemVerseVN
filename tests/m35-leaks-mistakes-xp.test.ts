import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signChemSessionToken } from "../src/lib/auth";
import { computeBlockedAnswerExamIdsFromData } from "../src/lib/exam-answer-visibility";
import { handleGetStudentLearningProfile } from "../src/lib/ai-tools/student-handlers";
import { computeStudentTopicMastery } from "../src/lib/student-mastery";
import {
  buildMistakeBlitzDeck,
  completeMistakeBlitzSession,
  getSafeStudentMistakes,
  MistakeServiceError,
  recordExamSubmissionMistakes,
  signBlitzSessionId,
  submitMistakeReviewResult,
  verifyBlitzSessionId,
} from "../src/lib/student-mistakes";
import { gradeFullExam } from "../src/lib/exam-grading";
import { calculateExamSubmitXp } from "../src/lib/gamification";
import {
  completeStudentDailyQuest,
  GamificationError,
  signSoloBattleToken,
  verifySoloBattleToken,
} from "../src/lib/gamification-server";
import {
  redisSetJsonNx,
  resetRedisCasFallbackStoreForTests,
} from "../src/lib/redis-cas";
import { GET as getMistakesApi } from "../src/app/api/student/mistakes/route";
import { POST as postReviewApi } from "../src/app/api/student/mistakes/review/route";
import { GET as getBlitzApi } from "../src/app/api/student/mistakes/blitz/route";
import { POST as postBlitzCompleteApi } from "../src/app/api/student/mistakes/blitz/complete/route";
import { POST as postSoloStartApi } from "../src/app/api/student/chembattle/solo-start/route";
import { POST as postBattleXpApi } from "../src/app/api/student/gamification/battle-xp/route";
import { middleware } from "../src/middleware";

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

interface MockStudentUser {
  id: string;
  email: string;
  fullName: string;
  role: "STUDENT" | "TEACHER" | "ADMIN";
  grade: number;
  textbookSeries: string;
  isEmailVerified: boolean;
  isLocked: boolean;
  activeSessionId: string;
  activeDeviceFingerprint: string | null;
}

const TEST_STUDENT: MockStudentUser = {
  id: "stu-m35-1",
  email: "m35.student@gmail.com",
  fullName: "Hoc Sinh M35",
  role: "STUDENT",
  grade: 12,
  textbookSeries: "KNTT",
  isEmailVerified: true,
  isLocked: false,
  activeSessionId: "sess-m35-1",
  activeDeviceFingerprint: null,
};

async function buildAuthedRequest(
  url: string,
  user: MockStudentUser,
  init?: { method?: string; body?: unknown }
): Promise<NextRequest> {
  const token = await signChemSessionToken({
    userId: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    grade: user.grade,
    sessionId: user.activeSessionId,
    deviceFingerprint: user.activeDeviceFingerprint ?? "m35-device",
  });
  const headers = new Headers({
    cookie: `${SESSION_COOKIE_NAME}=${token}`,
  });
  if (init?.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(url, {
    method: init?.method ?? "GET",
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

test("P0-2 SSOT: computeBlockedAnswerExamIdsFromData blocks PUBLIC hidden-answer exams and unpublished unsubmitted exams", () => {
  const blocked = computeBlockedAnswerExamIdsFromData({
    examIds: [
      "pub-hidden",
      "pub-open",
      "pub-unassigned",
      "priv-hidden-submitted",
      "priv-open-submitted",
      "priv-open-not-submitted",
      "priv-unassigned-submitted",
      "priv-mixed-assignments",
    ],
    exams: [
      { id: "pub-hidden", isPublished: true },
      { id: "pub-open", isPublished: true },
      { id: "pub-unassigned", isPublished: true },
      { id: "priv-hidden-submitted", isPublished: false },
      { id: "priv-open-submitted", isPublished: false },
      { id: "priv-open-not-submitted", isPublished: false },
      { id: "priv-unassigned-submitted", isPublished: false },
      { id: "priv-mixed-assignments", isPublished: false },
    ],
    approvedAssignments: [
      { examId: "pub-hidden", showAnswerAfterSubmit: false },
      { examId: "pub-open", showAnswerAfterSubmit: true },
      { examId: "priv-hidden-submitted", showAnswerAfterSubmit: false },
      { examId: "priv-open-submitted", showAnswerAfterSubmit: true },
      { examId: "priv-open-not-submitted", showAnswerAfterSubmit: true },
      // One classroom allows answers, another hides answers -> fail-closed BLOCKED
      { examId: "priv-mixed-assignments", showAnswerAfterSubmit: true },
      { examId: "priv-mixed-assignments", showAnswerAfterSubmit: false },
    ],
    submissions: [
      { examId: "pub-hidden" },
      { examId: "priv-hidden-submitted" },
      { examId: "priv-open-submitted" },
      { examId: "priv-unassigned-submitted" },
      { examId: "priv-mixed-assignments" },
    ],
  });

  // PUBLIC exam assigned with showAnswerAfterSubmit=false MUST be blocked!
  assert.equal(blocked.has("pub-hidden"), true);
  // PUBLIC exams with no hidden assignment are allowed
  assert.equal(blocked.has("pub-open"), false);
  assert.equal(blocked.has("pub-unassigned"), false);

  // Unpublished exams: only priv-open-submitted is allowed
  assert.equal(blocked.has("priv-hidden-submitted"), true);
  assert.equal(blocked.has("priv-open-submitted"), false);
  assert.equal(blocked.has("priv-open-not-submitted"), true);
  assert.equal(blocked.has("priv-unassigned-submitted"), true);
  assert.equal(blocked.has("priv-mixed-assignments"), true);
});

test("P0-2B: handleGetStudentLearningProfile redacts diagnostics for blocked PUBLIC hidden-answer exams", async (t) => {
  const restore = patchPrisma({
    user: {
      findUnique: async () => ({
        fullName: "Hoc Sinh M35",
        grade: 12,
        textbookSeries: "KNTT",
      }),
    },
    examSubmission: {
      findMany: async (args: { select?: Record<string, unknown> }) => {
        if (args.select && "misconceptionAnalysis" in args.select) {
          return [
            {
              id: "sub-hidden",
              examId: "exam-pub-hidden",
              totalScore: 8.5,
              part1Score: 4.0,
              part2Score: 3.0,
              part3Score: 1.5,
              misconceptionAnalysis: JSON.stringify({
                radarScores: { iupacTheory: 80, conservationCalc: 90 },
                trapsDetected: ["Bẫy xà phòng hóa"],
                weakTopics: ["Ester - Lipid"],
              }),
              submittedAt: new Date("2026-05-10T02:00:00Z"),
              exam: { code: "PUB-HID", title: "De 15 phut an dap an", grade: 12 },
            },
            {
              id: "sub-open",
              examId: "exam-pub-open",
              totalScore: 7.0,
              part1Score: 3.5,
              part2Score: 2.5,
              part3Score: 1.0,
              misconceptionAnalysis: JSON.stringify({
                radarScores: { iupacTheory: 70 },
                trapsDetected: ["Bẫy điện phân"],
                weakTopics: ["Điện hóa học"],
              }),
              submittedAt: new Date("2026-05-09T02:00:00Z"),
              exam: { code: "PUB-OPEN", title: "De tu luyen", grade: 12 },
            },
          ];
        }
        return [{ examId: "exam-pub-hidden" }, { examId: "exam-pub-open" }];
      },
    },
    exam: {
      findMany: async () => [
        { id: "exam-pub-hidden", isPublished: true },
        { id: "exam-pub-open", isPublished: true },
      ],
    },
    classroomAssignment: {
      findMany: async () => [
        { examId: "exam-pub-hidden", showAnswerAfterSubmit: false },
      ],
    },
  });
  t.after(restore);

  const profile = await handleGetStudentLearningProfile({
    id: TEST_STUDENT.id,
    role: "STUDENT",
  });
  const recentExams = profile.recentExams as Array<Record<string, unknown>>;
  assert.equal(recentExams.length, 2);

  // Blocked PUBLIC hidden-answer exam keeps score but redacts traps/radar/weakTopics
  assert.equal(recentExams[0].examId, "exam-pub-hidden");
  assert.equal(recentExams[0].totalScore, 8.5);
  assert.equal(recentExams[0].trapsDetected, null);
  assert.equal(recentExams[0].radarScores, null);
  assert.equal(recentExams[0].weakTopics, null);

  // Open exam retains full diagnostics
  assert.equal(recentExams[1].examId, "exam-pub-open");
  assert.deepEqual(recentExams[1].trapsDetected, ["Bẫy điện phân"]);
  assert.deepEqual(recentExams[1].weakTopics, ["Điện hóa học"]);
});

test("P0-2C: computeStudentTopicMastery excludes blocked exam submissions and blocked mistakes", async (t) => {
  const restore = patchPrisma({
    topic: {
      findMany: async () => [
        {
          id: "topic-1",
          code: "T1",
          elementSymbol: "Es",
          atomicNumber: 1,
          title: "Ester",
          grade: 12,
          textbookSeries: "KNTT",
          colorAccent: "#00F5D4",
          orderIndex: 1,
          lessons: [{ id: "l-1", slug: "ester", title: "Bai 1" }],
        },
      ],
    },
    lessonProgress: {
      findMany: async () => [],
    },
    examSubmission: {
      findMany: async (args: { select?: Record<string, unknown> }) => {
        if (args.select && "answersJson" in args.select) {
          return [
            {
              id: "sub-blocked",
              examId: "exam-hidden-pub",
              answersJson: JSON.stringify({ part1: { "1": "A" } }),
              exam: {
                questions: [
                  {
                    id: "q-1",
                    topicId: "topic-1",
                    partNumber: 1,
                    orderIndex: 1,
                    type: "MULTIPLE_CHOICE",
                    cognitiveLevel: "THONG_HIEU",
                    stem: "Q1",
                    correctOption: "A",
                    statementsJson: null,
                    shortAnswerValue: null,
                    shortAnswerTolerance: null,
                    shortAnswerUnit: null,
                    explanation: "Exp",
                    conservationMethod: null,
                    commonMisconception: null,
                  },
                ],
              },
            },
          ];
        }
        return [{ examId: "exam-hidden-pub" }];
      },
    },
    classroomAssignment: {
      findMany: async () => [{ examId: "exam-hidden-pub", showAnswerAfterSubmit: false }],
    },
    exam: {
      findMany: async () => [{ id: "exam-hidden-pub", isPublished: true }],
    },
    studentMistake: {
      findMany: async () => [
        { topicId: "topic-1", examId: "exam-hidden-pub" },
      ],
    },
  });
  t.after(restore);

  const mastery = await computeStudentTopicMastery(TEST_STUDENT.id);
  assert.equal(mastery.topics[0].examAttemptedItems, 0);
  assert.equal(mastery.topics[0].activeMistakeCount, 0);
  assert.equal(mastery.topics[0].masteryScore, null);
  assert.equal(mastery.topics[0].status, "UNSTARTED");
});

test("P0-2D & P1-1: Mistakes GET strips trapExplanation, hides PUBLIC hidden-answer exams, Blitz top-up excludes hidden exams, review blocks markMastered", async (t) => {
  let capturedPublicTopUpWhere: unknown = null;

  const restore = patchPrisma({
    exam: {
      findMany: async () => [
        { id: "exam-pub-hidden", isPublished: true },
        { id: "exam-pub-open", isPublished: true },
      ],
    },
    classroomAssignment: {
      findMany: async () => [{ examId: "exam-pub-hidden", showAnswerAfterSubmit: false }],
    },
    examSubmission: {
      findMany: async () => [{ examId: "exam-pub-hidden" }, { examId: "exam-pub-open" }],
    },
    studentMistake: {
      findMany: async () => [
        {
          id: "m-hidden",
          userId: TEST_STUDENT.id,
          questionId: "q-hidden",
          subKey: "a",
          topicId: "t1",
          examId: "exam-pub-hidden",
          wrongCount: 1,
          consecutiveRight: 0,
          status: "ACTIVE",
          lastWrongAnswer: "false",
          lastWrongAt: new Date("2026-05-10T01:00:00Z"),
          lastReviewedAt: null,
          masteredAt: null,
          topic: { id: "t1", code: "T1", title: "Ester", grade: 12, elementSymbol: "Es", colorAccent: "#00F5D4" },
          question: {
            id: "q-hidden",
            examId: "exam-pub-hidden",
            topicId: "t1",
            type: "TRUE_FALSE_GROUP",
            partNumber: 2,
            cognitiveLevel: "THONG_HIEU",
            stem: "Hidden PUBLIC stem",
            optionsJson: null,
            statementsJson: JSON.stringify([
              { key: "a", text: "Hidden stmt", isTrue: true, trapExplanation: "LEAKED TRAP" },
            ]),
            shortAnswerUnit: null,
            explanation: "Exp",
            topic: null,
            exam: { id: "exam-pub-hidden", code: "HID", title: "Hidden Exam", isPublished: true },
          },
        },
        {
          id: "m-open",
          userId: TEST_STUDENT.id,
          questionId: "q-open",
          subKey: "a",
          topicId: "t1",
          examId: "exam-pub-open",
          wrongCount: 1,
          consecutiveRight: 0,
          status: "ACTIVE",
          lastWrongAnswer: "false",
          lastWrongAt: new Date("2026-05-10T01:00:00Z"),
          lastReviewedAt: null,
          masteredAt: null,
          topic: { id: "t1", code: "T1", title: "Ester", grade: 12, elementSymbol: "Es", colorAccent: "#00F5D4" },
          question: {
            id: "q-open",
            examId: "exam-pub-open",
            topicId: "t1",
            type: "TRUE_FALSE_GROUP",
            partNumber: 2,
            cognitiveLevel: "THONG_HIEU",
            stem: "Open PUBLIC stem",
            optionsJson: null,
            statementsJson: JSON.stringify([
              { key: "a", text: "Open stmt", isTrue: true, trapExplanation: "SECRET HINT BEFORE SUBMIT" },
            ]),
            shortAnswerUnit: null,
            explanation: "Exp",
            topic: null,
            exam: { id: "exam-pub-open", code: "OPN", title: "Open Exam", isPublished: true },
          },
        },
      ],
      findFirst: async () => ({
        id: "m-hidden",
        userId: TEST_STUDENT.id,
        questionId: "q-hidden",
        subKey: "a",
        examId: "exam-pub-hidden",
        wrongCount: 1,
        consecutiveRight: 0,
        status: "ACTIVE",
        masteredAt: null,
        question: {
          id: "q-hidden",
          type: "TRUE_FALSE_GROUP",
          partNumber: 2,
          correctOption: null,
          statementsJson: JSON.stringify([
            { key: "a", text: "Hidden stmt", isTrue: true, trapExplanation: "SECRET" },
          ]),
          shortAnswerValue: null,
          shortAnswerTolerance: null,
          shortAnswerUnit: null,
          explanation: "Exp",
          conservationMethod: null,
          exam: { id: "exam-pub-hidden", isPublished: true },
        },
      }),
    },
    question: {
      findMany: async (args: { where?: unknown }) => {
        capturedPublicTopUpWhere = args.where;
        return [];
      },
    },
  });
  t.after(restore);

  // 1. GET mistakes filters out PUBLIC hidden-answer exam and strips trapExplanation from open exam
  const safeRes = await getSafeStudentMistakes(TEST_STUDENT.id);
  assert.equal(safeRes.mistakes.length, 1);
  assert.equal(safeRes.mistakes[0].id, "m-open");
  assert.equal(safeRes.mistakes[0].statement?.trapExplanation, null);

  // 2. Blitz deck excludes hidden PUBLIC exam from activeMistakes AND from PUBLIC_TOPUP query, and signs HMAC sessionId
  const deck = await buildMistakeBlitzDeck(TEST_STUDENT.id, { limit: 6 });
  assert.equal(deck.items.length, 1);
  assert.equal(deck.items[0].questionId, "q-open");
  assert.equal(verifyBlitzSessionId(deck.sessionId, TEST_STUDENT.id).ok, true);
  assert.deepEqual(
    (capturedPublicTopUpWhere as { exam?: { id?: { notIn?: string[] } } })?.exam?.id?.notIn,
    ["exam-pub-hidden"]
  );

  // 3. Review blocks PUBLIC hidden-answer exam EVEN when markMastered === true
  await assert.rejects(
    () =>
      submitMistakeReviewResult(TEST_STUDENT.id, {
        mistakeId: "m-hidden",
        markMastered: true,
      }),
    (err: unknown) =>
      err instanceof MistakeServiceError &&
      err.status === 403 &&
      err.code === "MISTAKE_EXAM_HIDDEN"
  );
});

test("P1-1: HMAC Blitz sign/verify, tamper, expiry, too-fast rejection, and capped-out replay idempotency", async (t) => {
  const t0 = new Date("2026-05-10T03:00:00Z");
  const validSession = signBlitzSessionId("stu-hmac", t0);

  // Valid at +10s
  const okRes = verifyBlitzSessionId(validSession, "stu-hmac", new Date(t0.getTime() + 10_000));
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.elapsedMs, 10_000);
  }

  // Tampered signature rejected
  const tampered = validSession.slice(0, -1) + (validSession.endsWith("0") ? "1" : "0");
  const tamperRes = verifyBlitzSessionId(tampered, "stu-hmac", new Date(t0.getTime() + 10_000));
  assert.equal(tamperRes.ok, false);
  if (!tamperRes.ok) assert.equal(tamperRes.code, "INVALID_SESSION_ID");

  // Cross-user rejected
  const otherUserRes = verifyBlitzSessionId(validSession, "stu-attacker", new Date(t0.getTime() + 10_000));
  assert.equal(otherUserRes.ok, false);
  if (!otherUserRes.ok) assert.equal(otherUserRes.code, "INVALID_SESSION_ID");

  // Expired (> 15m) rejected
  const expiredRes = verifyBlitzSessionId(validSession, "stu-hmac", new Date(t0.getTime() + 16 * 60_000));
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) assert.equal(expiredRes.code, "BLITZ_SESSION_EXPIRED");

  // Too-fast submit (< min(2500, 3*350) = 1050ms for 3 items) rejected before touching DB
  await assert.rejects(
    () =>
      completeMistakeBlitzSession("stu-hmac", {
        sessionId: validSession,
        now: new Date(t0.getTime() + 200),
        results: [
          { questionId: "q1", subKey: "a", answer: true },
          { questionId: "q1", subKey: "b", answer: false },
          { questionId: "q1", subKey: "c", answer: true },
        ],
      }),
    (err: unknown) =>
      err instanceof MistakeServiceError &&
      err.status === 400 &&
      err.code === "BLITZ_SUBMIT_TOO_FAST"
  );

  // Double-submit / replay after hitting daily cap (0 XP) MUST still record XpLedger and NOT mutate StudentMistake twice
  const ledgerMap = new Map<string, { amount: number; sourceType: string; dateKey: string; userId: string }>();
  ledgerMap.set("stu-hmac::blitz:2026-05-10:prior-cap", {
    userId: "stu-hmac",
    sourceType: "MISTAKE_BLITZ",
    dateKey: "2026-05-10",
    amount: 120,
  });
  let consecutiveRight = 0;
  let mistakeUpdateCalls = 0;

  const txStub = {
    $executeRaw: async () => 1,
    xpLedger: {
      findUnique: async (args: { where: { userId_sourceKey: { userId: string; sourceKey: string } } }) =>
        ledgerMap.get(`${args.where.userId_sourceKey.userId}::${args.where.userId_sourceKey.sourceKey}`) ?? null,
      aggregate: async () => ({ _sum: { amount: 120 } }),
      create: async (args: { data: { userId: string; sourceKey: string; sourceType: string; dateKey: string; amount: number } }) => {
        ledgerMap.set(`${args.data.userId}::${args.data.sourceKey}`, args.data);
        return args.data;
      },
    },
    studentGamification: {
      findUnique: async () => ({
        userId: "stu-hmac",
        xp: 120,
        currentStreak: 1,
        longestStreak: 1,
        lastStudyDate: "2026-05-10",
      }),
      upsert: async () => ({
        userId: "stu-hmac",
        xp: 120,
        currentStreak: 1,
        longestStreak: 1,
        lastStudyDate: "2026-05-10",
      }),
    },
    studentMistake: {
      findMany: async () => [
        { id: "m-cap-1", questionId: "q-pub-1", subKey: "a", consecutiveRight, status: "ACTIVE" },
      ],
      update: async (args: { data: { consecutiveRight: number } }) => {
        mistakeUpdateCalls += 1;
        consecutiveRight = args.data.consecutiveRight;
        return { id: "m-cap-1", consecutiveRight };
      },
    },
  };

  const restore = patchPrisma({
    question: {
      findMany: async () => [
        {
          id: "q-pub-1",
          examId: "exam-pub",
          topicId: "topic-1",
          type: "TRUE_FALSE_GROUP",
          statementsJson: JSON.stringify([{ key: "a", text: "Stmt a", isTrue: true, trapExplanation: "Trap" }]),
          explanation: "Exp",
          exam: { id: "exam-pub", isPublished: true },
        },
      ],
    },
    exam: { findMany: async () => [{ id: "exam-pub", isPublished: true }] },
    classroomAssignment: { findMany: async () => [] },
    examSubmission: { findMany: async () => [] },
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(txStub),
  });
  t.after(restore);

  const submitNow = new Date(t0.getTime() + 10_000);
  const first = await completeMistakeBlitzSession("stu-hmac", {
    sessionId: validSession,
    now: submitNow,
    results: [{ questionId: "q-pub-1", subKey: "a", answer: true }],
  });
  assert.equal(first.cappedOut, true);
  assert.equal(first.xpAwarded, 0);
  assert.equal(consecutiveRight, 1);
  assert.equal(mistakeUpdateCalls, 1);

  // Replay of same session even after 0 XP capped-out submit -> MUST NOT bump consecutiveRight from 1 -> 2!
  const replay = await completeMistakeBlitzSession("stu-hmac", {
    sessionId: validSession,
    now: submitNow,
    results: [{ questionId: "q-pub-1", subKey: "a", answer: true }],
  });
  assert.equal(replay.alreadyAwarded, true);
  assert.equal(replay.masteredCount, 0);
  assert.equal(consecutiveRight, 1);
  assert.equal(mistakeUpdateCalls, 1);
});

test("P1-1: All 4 /api/student/mistakes/** routes return 403 MISTAKES_BLOCKED_DURING_EXAM during active exam", async (t) => {
  const restore = patchPrisma({
    user: {
      findUnique: async () => TEST_STUDENT,
    },
    examAttempt: {
      findFirst: async () => ({ id: "attempt-active-1" }),
    },
    liveProctorSession: {
      findFirst: async () => null,
    },
  });
  t.after(restore);

  const r1 = await getMistakesApi(
    await buildAuthedRequest("http://localhost/api/student/mistakes", TEST_STUDENT)
  );
  assert.equal(r1.status, 403);
  assert.equal((await r1.json()).code, "MISTAKES_BLOCKED_DURING_EXAM");

  const r2 = await postReviewApi(
    await buildAuthedRequest("http://localhost/api/student/mistakes/review", TEST_STUDENT, {
      method: "POST",
      body: { mistakeId: "m-1", answer: "A" },
    })
  );
  assert.equal(r2.status, 403);
  assert.equal((await r2.json()).code, "MISTAKES_BLOCKED_DURING_EXAM");

  const r3 = await getBlitzApi(
    await buildAuthedRequest("http://localhost/api/student/mistakes/blitz", TEST_STUDENT)
  );
  assert.equal(r3.status, 403);
  assert.equal((await r3.json()).code, "MISTAKES_BLOCKED_DURING_EXAM");

  const r4 = await postBlitzCompleteApi(
    await buildAuthedRequest("http://localhost/api/student/mistakes/blitz/complete", TEST_STUDENT, {
      method: "POST",
      body: { sessionId: "b1_test", results: [] },
    })
  );
  assert.equal(r4.status, 403);
  assert.equal((await r4.json()).code, "MISTAKES_BLOCKED_DURING_EXAM");
});

test("P1-4A: recordExamSubmissionMistakes falls back cleanly when $executeRaw is unavailable", async (t) => {
  let upsertCalls = 0;
  const restore = patchPrisma({
    $executeRaw: undefined,
    studentMistake: {
      upsert: async () => {
        upsertCalls += 1;
        return {};
      },
    },
  });
  t.after(restore);

  const questions = [
    {
      id: "q1",
      examId: "e1",
      topicId: "t1",
      partNumber: 1,
      orderIndex: 1,
      type: "MULTIPLE_CHOICE",
      stem: "Stem",
      correctOption: "A",
      explanation: "Exp",
    },
  ];
  const gradingResult = gradeFullExam(questions, { part1: { "1": "B" } });
  const res = await recordExamSubmissionMistakes({
    userId: TEST_STUDENT.id,
    examId: "e1",
    questions,
    gradingResult,
    canViewAnswers: true,
    showAnswerAfterSubmit: true,
    isDisqualified: false,
  });
  assert.equal(res.recorded, 1);
  assert.equal(upsertCalls, 1);
});

test("P2-2: calculateExamSubmitXp returns 0 for blank submissions (answeredCount <= 0)", () => {
  assert.equal(calculateExamSubmitXp(0, 0), 0);
  assert.equal(calculateExamSubmitXp(10, 0), 0);
  assert.equal(calculateExamSubmitXp(5, -2), 0);
  assert.equal(calculateExamSubmitXp(0, 1), 50);
  assert.equal(calculateExamSubmitXp(8, 28), 130);
  assert.equal(calculateExamSubmitXp(10), 150);
});

test("P2-2: completeStudentDailyQuest verifies real user AiMessage today for quest-ai", async (t) => {
  let hasAiMessageToday = false;
  let capturedAiMessageWhere: unknown = null;

  const txStub = {
    $executeRaw: async () => 1,
    dailyQuestCompletion: {
      findUnique: async () => null,
      findMany: async () => [],
      create: async (args: { data: unknown }) => args.data,
    },
    aiMessage: {
      findFirst: async (args: { where: unknown }) => {
        capturedAiMessageWhere = args.where;
        return hasAiMessageToday ? { id: "msg-1" } : null;
      },
    },
    xpLedger: {
      findUnique: async () => null,
      create: async (args: { data: unknown }) => args.data,
    },
    studentGamification: {
      findUnique: async () => null,
      upsert: async (args: { create: unknown }) => args.create,
    },
    lessonProgress: {
      findMany: async () => [],
    },
  };

  const restore = patchPrisma({
    dailyQuestCompletion: txStub.dailyQuestCompletion,
    studentGamification: txStub.studentGamification,
    lessonProgress: txStub.lessonProgress,
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(txStub),
  });
  t.after(restore);

  const fixedNow = new Date("2026-05-10T05:00:00Z"); // 2026-05-10 12:00 VN
  await assert.rejects(
    () => completeStudentDailyQuest(TEST_STUDENT.id, "quest-ai", fixedNow),
    (err: unknown) =>
      err instanceof GamificationError &&
      err.status === 400 &&
      err.code === "QUEST_NOT_COMPLETED"
  );

  // Verify Asia/Ho_Chi_Minh start-of-day UTC boundary (2026-05-09T17:00:00.000Z)
  const whereObj = capturedAiMessageWhere as {
    sender: string;
    createdAt: { gte: Date };
    conversation: { userId: string };
  };
  assert.equal(whereObj.sender, "user");
  assert.equal(whereObj.conversation.userId, TEST_STUDENT.id);
  assert.equal(whereObj.createdAt.gte.toISOString(), "2026-05-09T17:00:00.000Z");

  // Once user asked AI today, quest-ai succeeds and awards 50 XP
  hasAiMessageToday = true;
  const ok = await completeStudentDailyQuest(TEST_STUDENT.id, "quest-ai", fixedNow);
  assert.equal(ok.awarded, 50);
  assert.equal(ok.alreadyDone, false);
});

test("P2-2: Solo ChemBattle HMAC verify & solo-start + PvP Redis room verification", async (t) => {
  const t0 = new Date("2026-05-10T04:00:00Z");
  const token = signSoloBattleToken(TEST_STUDENT.id, t0);

  // < 8s rejected
  const fast = verifySoloBattleToken(token, TEST_STUDENT.id, new Date(t0.getTime() + 3000));
  assert.equal(fast.ok, false);
  if (!fast.ok) assert.equal(fast.code, "BATTLE_SUBMIT_TOO_FAST");

  // >= 8s valid
  const ok = verifySoloBattleToken(token, TEST_STUDENT.id, new Date(t0.getTime() + 10_000));
  assert.equal(ok.ok, true);

  // Tampered or wrong user -> INVALID_BATTLE_SESSION
  const wrongUser = verifySoloBattleToken(token, "other-user", new Date(t0.getTime() + 10_000));
  assert.equal(wrongUser.ok, false);
  if (!wrongUser.ok) assert.equal(wrongUser.code, "INVALID_BATTLE_SESSION");

  // Expired (> 15m) -> BATTLE_SESSION_EXPIRED
  const expired = verifySoloBattleToken(token, TEST_STUDENT.id, new Date(t0.getTime() + 16 * 60_000));
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.code, "BATTLE_SESSION_EXPIRED");

  resetRedisCasFallbackStoreForTests();
  t.after(() => resetRedisCasFallbackStoreForTests());

  const restore = patchPrisma({
    user: { findUnique: async () => TEST_STUDENT },
  });
  t.after(restore);

  // POST /api/student/chembattle/solo-start issues a valid signed matchToken
  const startRes = await postSoloStartApi(
    await buildAuthedRequest("http://localhost/api/student/chembattle/solo-start", TEST_STUDENT, {
      method: "POST",
    })
  );
  assert.equal(startRes.status, 200);
  const startJson = await startRes.json();
  assert.equal(startJson.ok, true);
  assert.match(startJson.matchToken, /^solo_[0-9a-z]+_[0-9a-f]+_[0-9a-f]{16}$/);

  // Immediate submit with fresh matchToken is rejected with BATTLE_SUBMIT_TOO_FAST
  const tooFastRes = await postBattleXpApi(
    await buildAuthedRequest("http://localhost/api/student/gamification/battle-xp", TEST_STUDENT, {
      method: "POST",
      body: { matchToken: startJson.matchToken, correctCount: 5, maxCombo: 3 },
    })
  );
  assert.equal(tooFastRes.status, 400);
  assert.equal((await tooFastRes.json()).code, "BATTLE_SUBMIT_TOO_FAST");

  // Unfinished PvP room is rejected with BATTLE_NOT_FINISHED
  await redisSetJsonNx(
    "chemverse:chembattle:room:CBLIVE01",
    {
      code: "CBLIVE01",
      hostId: TEST_STUDENT.id,
      seed: 1,
      version: 1,
      status: "in-battle",
      createdAt: Date.now(),
      startedAt: Date.now(),
      durationSeconds: 60,
      winnerId: null,
      players: {
        [TEST_STUDENT.id]: {
          id: TEST_STUDENT.id,
          name: TEST_STUDENT.fullName,
          avatar: "🧪",
          hp: 100,
          score: 500,
          combo: 2,
          currentQIndex: 5,
          ready: true,
          lastActive: Date.now(),
        },
      },
    },
    600
  );

  const unfinishedRes = await postBattleXpApi(
    await buildAuthedRequest("http://localhost/api/student/gamification/battle-xp", TEST_STUDENT, {
      method: "POST",
      body: { roomCode: "CBLIVE01" },
    })
  );
  assert.equal(unfinishedRes.status, 400);
  assert.equal((await unfinishedRes.json()).code, "BATTLE_NOT_FINISHED");
});

test("P2-4: middleware recognizes /student/mistakes in KNOWN_STATIC_ROUTES (not 404 on Accept: text/markdown)", async () => {
  const req = new NextRequest("http://localhost/student/mistakes", {
    headers: { accept: "text/markdown" },
  });
  const res = await middleware(req);
  // Should redirect unauthenticated request to /auth/login (307), NOT return 404 Markdown!
  assert.equal(res.status, 307);
  assert.match(res.headers.get("location") ?? "", /\/auth\/login/);
});
