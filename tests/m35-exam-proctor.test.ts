import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  gradeFullExam,
  sanitizeCanonicalShortAnswers,
  sanitizeGradingResultForHiddenAnswers,
  sanitizeShortAnswerInput,
  type QuestionGradingInput,
} from "../src/lib/exam-grading";
import {
  buildShuffledExamView,
  canonicalizeSubmittedAnswers,
  mapCanonicalAnswersToShuffledView,
  remapSanitizedGradingToShuffledView,
  type ExamShuffleConfig,
  type ShufflableQuestionBase,
} from "../src/lib/exam-shuffle";
import {
  countConsumedClassroomAttempts,
  countSubmittedExamAnswers,
  getOrCreateExamAttempt,
  resolveStudentExamAccess,
} from "../src/lib/student-exam-access";
import { computeNextProctorState } from "../src/app/api/classrooms/[id]/proctoring/_helpers";
import { pruneExpiredOperationalRecords } from "../src/lib/retention";
import { resetRedisFallbackStoresForTests } from "../src/lib/redis";
import { prisma } from "../src/lib/prisma";

interface SampleShuffleQuestion extends QuestionGradingInput, ShufflableQuestionBase {
  options?: Record<string, string>;
}

function createSampleQuestions(): SampleShuffleQuestion[] {
  return [
    {
      id: "q-p1-1",
      partNumber: 1,
      orderIndex: 1,
      type: "MULTIPLE_CHOICE",
      cognitiveLevel: "NHAN_BIET",
      stem: "Kim loại nào sau đây là kim loại kiềm?",
      options: { A: "Na", B: "Fe", C: "Cu", D: "Ag" },
      optionsJson: JSON.stringify({ A: "Na", B: "Fe", C: "Cu", D: "Ag" }),
      correctOption: "A",
      explanation: "Na thuộc nhóm IA.",
    },
    {
      id: "q-p1-2",
      partNumber: 1,
      orderIndex: 2,
      type: "MULTIPLE_CHOICE",
      cognitiveLevel: "VAN_DUNG",
      stem: "Cho 5,6 gam Fe tác dụng với HCl dư thu được bao nhiêu mol khí H2?",
      options: { A: "0,05", B: "0,10", C: "0,15", D: "0,20" },
      optionsJson: JSON.stringify({ A: "0,05", B: "0,10", C: "0,15", D: "0,20" }),
      correctOption: "B",
      explanation: "nFe = 0,1 mol -> nH2 = 0,1 mol.",
    },
    {
      id: "q-p1-3",
      partNumber: 1,
      orderIndex: 3,
      type: "MULTIPLE_CHOICE",
      cognitiveLevel: "THONG_HIEU",
      stem: "Công thức của ethyl acetate là?",
      options: { A: "HCOOCH3", B: "CH3COOCH3", C: "CH3COOC2H5", D: "C2H5COOCH3" },
      optionsJson: JSON.stringify({
        A: "HCOOCH3",
        B: "CH3COOCH3",
        C: "CH3COOC2H5",
        D: "C2H5COOCH3",
      }),
      correctOption: "C",
      explanation: "Ethyl acetate là CH3COOC2H5.",
    },
    {
      id: "q-p2-1",
      partNumber: 2,
      orderIndex: 4,
      type: "TRUE_FALSE_GROUP",
      cognitiveLevel: "THONG_HIEU",
      stem: "Xét phản ứng xà phòng hóa chất béo:",
      statementsJson: JSON.stringify([
        { key: "a", text: "Phản ứng luôn luôn thuận nghịch.", isTrue: false, trapExplanation: "Xà phòng hóa là phản ứng một chiều." },
        { key: "b", text: "Sản phẩm thu được có glycerol.", isTrue: true, trapExplanation: "Đúng." },
        { key: "c", text: "Chất béo tan hoàn toàn trong nước.", isTrue: false, trapExplanation: "Chất béo không tan trong nước." },
        { key: "d", text: "Có thể dùng dung dịch NaOH.", isTrue: true, trapExplanation: "Đúng." },
      ]),
      explanation: "Phản ứng xà phòng hóa là phản ứng một chiều.",
    },
    {
      id: "q-p2-2",
      partNumber: 2,
      orderIndex: 5,
      type: "TRUE_FALSE_GROUP",
      cognitiveLevel: "THONG_HIEU",
      stem: "Xét điện phân dung dịch CuSO4 với điện cực trơ:",
      statementsJson: JSON.stringify([
        { key: "a", text: "Ở cathode thu được kim loại Cu.", isTrue: true, trapExplanation: "Cu2+ bị khử ở cathode." },
        { key: "b", text: "Ở anode thoát khí H2.", isTrue: false, trapExplanation: "Ở anode thoát khí O2." },
        { key: "c", text: "pH dung dịch tăng dần.", isTrue: false, trapExplanation: "Tạo H2SO4 nên pH giảm." },
        { key: "d", text: "Dung dịch nhạt màu xanh dần.", isTrue: true, trapExplanation: "Nồng độ Cu2+ giảm." },
      ]),
      explanation: "Điện phân CuSO4 tạo Cu, O2 và H2SO4.",
    },
    {
      id: "q-p3-1",
      partNumber: 3,
      orderIndex: 6,
      type: "SHORT_ANSWER",
      cognitiveLevel: "VAN_DUNG",
      stem: "Tính khối lượng muối thu được (gam).",
      shortAnswerValue: 12.5,
      shortAnswerTolerance: 0.05,
      shortAnswerUnit: "gam",
      explanation: "m = 12,5 gam.",
    },
    {
      id: "q-p3-2",
      partNumber: 3,
      orderIndex: 7,
      type: "SHORT_ANSWER",
      cognitiveLevel: "VAN_DUNG",
      stem: "Tính biến thiên enthalpy (kJ).",
      shortAnswerValue: -45.2,
      shortAnswerTolerance: 0.1,
      shortAnswerUnit: "kJ",
      explanation: "Delta H = -45,2 kJ.",
    },
  ];
}

describe("Sprint M3.5 — P0-2 Grading Sanitization & Shuffled Hidden-Answer Review", () => {
  it("sanitizeGradingResultForHiddenAnswers zeroes per-question scores, neutralizes radarScores & socraticAdvice", () => {
    const questions = createSampleQuestions();
    const raw = gradeFullExam(questions, {
      part1: { "1": "A", "2": "B", "3": "A" },
      part2: {
        "4": { a: true, b: true, c: true, d: true }, // 2 traps triggered (a, c)
        "5": { a: true, b: false, c: false, d: true },
      },
      part3: { "6": "12,5", "7": "99" },
    });

    assert.ok(raw.trapsDetected.length > 0);
    assert.ok(raw.questionResults[1].score > 0);
    assert.ok(raw.radarScores.conservationCalc > 0);
    assert.ok(
      raw.socraticAdvice.strengths.length > 0 || raw.socraticAdvice.weaknesses.length > 0
    );

    const sanitized = sanitizeGradingResultForHiddenAnswers(raw);

    assert.equal(sanitized.answersHidden, true);
    // Aggregate scores remain intact for scorecard display
    assert.equal(sanitized.totalScore, raw.totalScore);
    assert.equal(sanitized.part1Score, raw.part1Score);
    assert.equal(sanitized.part2Score, raw.part2Score);
    assert.equal(sanitized.part3Score, raw.part3Score);

    // Zero per-question oracle leak
    for (const qRes of Object.values(sanitized.questionResults)) {
      assert.equal(qRes.score, 0);
      assert.equal(qRes.isCorrect, false);
      assert.equal(qRes.correctAnswer, null);
      assert.equal(qRes.explanation, "");
      assert.equal(qRes.conservationMethod, null);
      if (qRes.subResults) {
        for (const sub of Object.values(qRes.subResults)) {
          assert.equal(sub.isMatch, false);
          assert.equal(sub.correct, undefined);
          assert.equal(sub.trap, undefined);
        }
      }
    }

    // Zero radar & trapsCount socratic advice leak
    assert.deepEqual(sanitized.trapsDetected, []);
    assert.deepEqual(sanitized.radarScores, {
      iupacTheory: 0,
      conservationCalc: 0,
      labPractical: 0,
      trueFalseHandling: 0,
    });
    assert.deepEqual(sanitized.socraticAdvice, {
      strengths: [],
      weaknesses: [],
      actionItems: [],
    });
  });

  it("mapCanonicalAnswersToShuffledView is exact inverse of canonicalizeSubmittedAnswers & remapSanitizedGradingToShuffledView aligns display order", () => {
    const canonical = createSampleQuestions();
    const config: ExamShuffleConfig = {
      seed: "m35-shuffle-seed-99",
      shuffleQuestions: true,
      shuffleOptions: true,
    };

    const shuffledView = buildShuffledExamView(canonical, config);
    const displayAnswers = {
      part1: {
        "1": "B",
        "2": "D",
        "3": "A",
      },
      part2: {
        "4": { a: true, b: false, c: true, d: false },
        "5": { a: false, b: true, c: false, d: true },
      },
      part3: {
        "6": "12,5",
        "7": "-45.2",
      },
    };

    const canonicalAnswers = canonicalizeSubmittedAnswers(canonical, displayAnswers, config);
    const roundTripDisplay = mapCanonicalAnswersToShuffledView(canonical, canonicalAnswers, config);
    assert.deepEqual(roundTripDisplay, displayAnswers);

    const rawGrading = gradeFullExam(canonical, canonicalAnswers);
    const sanitized = sanitizeGradingResultForHiddenAnswers(rawGrading);
    const remapped = remapSanitizedGradingToShuffledView(canonical, sanitized, config);

    // Every displayed question's userAnswer in remapped.questionResults must match what the student selected on screen
    for (const q of shuffledView) {
      const qRes = remapped.questionResults[q.orderIndex];
      assert.ok(qRes, `Expected remapped result for display orderIndex ${q.orderIndex}`);
      assert.equal(qRes.score, 0);
      assert.equal(qRes.isCorrect, false);
      assert.equal(qRes.correctAnswer, null);
      if (q.partNumber === 1) {
        assert.equal(qRes.userAnswer, displayAnswers.part1[String(q.orderIndex) as "1" | "2" | "3"]);
      } else if (q.partNumber === 3) {
        assert.equal(qRes.userAnswer, displayAnswers.part3[String(q.orderIndex) as "6" | "7"]);
      }
    }

    // Inactive shuffle returns inputs unchanged
    const inactiveConfig: ExamShuffleConfig = {
      seed: null,
      shuffleQuestions: false,
      shuffleOptions: false,
    };
    assert.deepEqual(
      mapCanonicalAnswersToShuffledView(canonical, displayAnswers, inactiveConfig),
      displayAnswers
    );
    assert.equal(
      remapSanitizedGradingToShuffledView(canonical, sanitized, inactiveConfig),
      sanitized
    );
  });
});

describe("Sprint M3.5 — P1-3 Short Answer Sanitization & P2-2 Blank Answer Counting", () => {
  it("sanitizeShortAnswerInput accepts only numeric strings <= 12 chars and rejects harassment/injection payloads", () => {
    assert.equal(sanitizeShortAnswerInput("12.5"), "12.5");
    assert.equal(sanitizeShortAnswerInput("  -12,75  "), "-12,75");
    assert.equal(sanitizeShortAnswerInput("0"), "0");
    assert.equal(sanitizeShortAnswerInput(42.5), "42.5");
    assert.equal(sanitizeShortAnswerInput("123456789012"), "123456789012");

    assert.equal(sanitizeShortAnswerInput("1234567890123"), ""); // 13 chars
    assert.equal(sanitizeShortAnswerInput("=CMD|' /C calc'!A0"), "");
    assert.equal(sanitizeShortAnswerInput("chửi bậy lên tivi"), "");
    assert.equal(sanitizeShortAnswerInput("12 5"), "");
    assert.equal(sanitizeShortAnswerInput("12.5.6"), "");
    assert.equal(sanitizeShortAnswerInput("NaN"), "");
    assert.equal(sanitizeShortAnswerInput(Number.NaN), "");
    assert.equal(sanitizeShortAnswerInput(Number.POSITIVE_INFINITY), "");
    assert.equal(sanitizeShortAnswerInput(null), "");
    assert.equal(sanitizeShortAnswerInput(undefined), "");
    assert.equal(sanitizeShortAnswerInput({ bad: "object" }), "");

    assert.deepEqual(
      sanitizeCanonicalShortAnswers({
        "23": " 12,5 ",
        "24": "spam text",
        "25": -3.14,
        "26": "12345678901234",
      }),
      {
        "23": "12,5",
        "25": "-3.14",
      }
    );
  });

  it("countSubmittedExamAnswers accurately distinguishes blank vs non-blank submissions", () => {
    assert.equal(countSubmittedExamAnswers(null), 0);
    assert.equal(countSubmittedExamAnswers({}), 0);
    assert.equal(
      countSubmittedExamAnswers({
        part1: { "1": "  ", "2": "" },
        part2: { "19": { a: null, b: undefined } },
        part3: { "23": "   ", "24": "" },
      }),
      0
    );
    assert.equal(
      countSubmittedExamAnswers({
        part1: { "1": "A", "2": "B" },
        part2: { "19": { a: true, b: false, c: null } },
        part3: { "23": "12.5" },
      }),
      5
    );
    assert.equal(countConsumedClassroomAttempts(1, 2), 3);
    assert.equal(countConsumedClassroomAttempts(-1, Number.NaN), 0);
  });
});

describe("Sprint M3.5 — P0-3 Proctor State Machine (Cross-Exam, Cross-Assignment, Retake & F5 Lock)", () => {
  it("unlocks and resets clean metrics when student enters Exam 2 after Exam 1 DISQUALIFIED", () => {
    const next = computeNextProctorState({
      existing: {
        status: "DISQUALIFIED",
        teacherAction: "FORCE_SUBMIT",
        examId: "exam-1",
        assignmentId: "asg-1",
        violationsCount: 4,
        integrityScore: 25,
      },
      incomingStatus: "ACTIVE",
      incomingExamId: "exam-2",
      incomingAssignmentId: "asg-2",
      eventType: "SESSION_START",
      parsedViolations: 0,
      parsedIntegrity: 100,
    });

    assert.equal(next.isDifferentExam, true);
    assert.equal(next.isFreshExamOrAssignment, true);
    assert.equal(next.isNewAttemptCycle, true);
    assert.equal(next.isDisqualifiedLocked, false);
    assert.equal(next.status, "ACTIVE");
    assert.equal(next.shouldClearTeacherAction, true);
    assert.equal(next.violationsCount, 0);
    assert.equal(next.integrityScore, 100);
  });

  it("unlocks and resets clean metrics when student enters a different assignmentId for the same exam", () => {
    const next = computeNextProctorState({
      existing: {
        status: "DISQUALIFIED",
        teacherAction: "FORCE_SUBMIT",
        examId: "exam-1",
        assignmentId: "asg-1",
        violationsCount: 3,
        integrityScore: 40,
      },
      incomingStatus: "ACTIVE",
      incomingExamId: "exam-1",
      incomingAssignmentId: "asg-2",
      eventType: "SESSION_START",
      parsedViolations: 0,
      parsedIntegrity: 100,
    });

    assert.equal(next.isDifferentExam, false);
    assert.equal(next.isFreshExamOrAssignment, true);
    assert.equal(next.isNewAttemptCycle, true);
    assert.equal(next.isDisqualifiedLocked, false);
    assert.equal(next.status, "ACTIVE");
    assert.equal(next.shouldClearTeacherAction, true);
    assert.equal(next.violationsCount, 0);
    assert.equal(next.integrityScore, 100);
  });

  it("resets violations & integrity to clean state when starting Retake Attempt 2 after SUBMITTED", () => {
    const next = computeNextProctorState({
      existing: {
        status: "SUBMITTED",
        teacherAction: "WARNING",
        examId: "exam-1",
        assignmentId: "asg-1",
        violationsCount: 2,
        integrityScore: 50,
      },
      incomingStatus: "ACTIVE",
      incomingExamId: "exam-1",
      incomingAssignmentId: "asg-1",
      eventType: "SESSION_START",
      parsedViolations: 0,
      parsedIntegrity: 100,
    });

    assert.equal(next.isFreshExamOrAssignment, false);
    assert.equal(next.isNewAttemptCycle, true);
    assert.equal(next.isDisqualifiedLocked, false);
    assert.equal(next.status, "ACTIVE");
    assert.equal(next.shouldClearTeacherAction, true);
    assert.equal(next.violationsCount, 0);
    assert.equal(next.integrityScore, 100);
  });

  it("keeps DISQUALIFIED locked if student presses F5 on the same exam & assignment", () => {
    const next = computeNextProctorState({
      existing: {
        status: "DISQUALIFIED",
        teacherAction: "FORCE_SUBMIT",
        examId: "exam-1",
        assignmentId: "asg-1",
        violationsCount: 5,
        integrityScore: 20,
      },
      incomingStatus: "ACTIVE",
      incomingExamId: "exam-1",
      incomingAssignmentId: "asg-1",
      eventType: "SESSION_START",
      parsedViolations: 0,
      parsedIntegrity: 100,
    });

    assert.equal(next.isFreshExamOrAssignment, false);
    assert.equal(next.isNewAttemptCycle, false);
    assert.equal(next.isDisqualifiedLocked, true);
    assert.equal(next.status, "DISQUALIFIED");
    assert.equal(next.shouldClearTeacherAction, false);
    assert.equal(next.violationsCount, 5);
    assert.equal(next.integrityScore, 20);
  });
});

describe("Sprint M3.5 — P0-1/P1-5 Advisory-Locked Attempt Quota, P1-6 Teacher IDOR & P0-3 Retention Blob Cleanup", () => {
  const origTransaction = prisma.$transaction;
  const origAssignmentFindFirst = prisma.classroomAssignment.findFirst;
  const origVerifDeleteMany = prisma.verificationToken.deleteMany;
  const origSimDeleteMany = prisma.simulatedEmail.deleteMany;
  const origSessionDeleteMany = prisma.sessionLog.deleteMany;
  const origProctorFindMany = prisma.liveProctorSession.findMany;
  const origProctorDeleteMany = prisma.liveProctorSession.deleteMany;
  const origFetch = globalThis.fetch;
  const prevBlobToken = process.env.BLOB_READ_WRITE_TOKEN;

  beforeEach(() => {
    resetRedisFallbackStoresForTests();
  });

  afterEach(() => {
    (prisma as unknown as Record<string, unknown>).$transaction = origTransaction;
    (prisma.classroomAssignment as unknown as Record<string, unknown>).findFirst =
      origAssignmentFindFirst;
    (prisma.verificationToken as unknown as Record<string, unknown>).deleteMany =
      origVerifDeleteMany;
    (prisma.simulatedEmail as unknown as Record<string, unknown>).deleteMany = origSimDeleteMany;
    (prisma.sessionLog as unknown as Record<string, unknown>).deleteMany = origSessionDeleteMany;
    (prisma.liveProctorSession as unknown as Record<string, unknown>).findMany =
      origProctorFindMany;
    (prisma.liveProctorSession as unknown as Record<string, unknown>).deleteMany =
      origProctorDeleteMany;
    globalThis.fetch = origFetch;
    if (prevBlobToken === undefined) {
      delete process.env.BLOB_READ_WRITE_TOKEN;
    } else {
      process.env.BLOB_READ_WRITE_TOKEN = prevBlobToken;
    }
  });

  it("getOrCreateExamAttempt acquires advisory lock, expires stale attempts, and returns null when submitted + expired >= maxAttempts", async () => {
    const callOrder: string[] = [];
    let createCalled = false;

    (prisma as unknown as Record<string, unknown>).$transaction = async (
      cb: (tx: unknown) => Promise<unknown>
    ) => {
      const mockTx = {
        $executeRaw: async () => {
          callOrder.push("advisory_lock");
          return 1;
        },
        examAttempt: {
          updateMany: async () => {
            callOrder.push("expire_stale");
            return { count: 1 };
          },
          findFirst: async () => {
            callOrder.push("find_active");
            return null;
          },
          count: async () => {
            callOrder.push("count_expired");
            return 1;
          },
          create: async () => {
            createCalled = true;
            return null;
          },
        },
        examSubmission: {
          count: async () => {
            callOrder.push("count_submitted");
            return 0;
          },
        },
      };
      return cb(mockTx);
    };

    const result = await getOrCreateExamAttempt({
      examId: "exam-1",
      userId: "stu-1",
      classroomId: "cls-1",
      assignmentId: "asg-1",
      durationMinutes: 50,
      maxAttempts: 1,
      now: new Date("2026-12-27T10:00:00.000Z"),
    });

    assert.equal(result, null);
    assert.equal(createCalled, false);
    assert.deepEqual(callOrder, [
      "advisory_lock",
      "expire_stale",
      "find_active",
      "count_submitted",
      "count_expired",
    ]);
  });

  it("resolveStudentExamAccess blocks cross-teacher assignmentId IDOR even when classroomParam is omitted", async () => {
    (prisma.classroomAssignment as unknown as Record<string, unknown>).findFirst = async () => ({
      id: "asg-other-teacher",
      classroomId: "cls-other",
      maxAttempts: 1,
      gradingMethod: "HIGHEST",
      startTime: new Date("2026-12-01T00:00:00.000Z"),
      dueDate: new Date("2026-12-31T00:00:00.000Z"),
      allowLateSubmission: true,
      showAnswerAfterSubmit: false,
      shuffleQuestions: true,
      shuffleOptions: true,
      title: "Kiểm tra 15 phút",
      classroom: { teacherId: "teacher-A" },
    });

    const denied = await resolveStudentExamAccess({
      exam: {
        id: "exam-pub",
        isPublished: true,
        createdById: null,
      },
      user: {
        id: "teacher-B",
        role: "TEACHER",
      },
      classroomParam: null,
      assignmentIdParam: "asg-other-teacher",
    });

    assert.equal(denied.ok, false);
    if (!denied.ok) {
      assert.equal(denied.response.status, 403);
    }

    const allowed = await resolveStudentExamAccess({
      exam: {
        id: "exam-pub",
        isPublished: true,
        createdById: null,
      },
      user: {
        id: "teacher-A",
        role: "TEACHER",
      },
      classroomParam: null,
      assignmentIdParam: "asg-other-teacher",
    });

    assert.equal(allowed.ok, true);
  });

  it("pruneExpiredOperationalRecords deletes Private Blob snapshots for pruned LiveProctorSession rows", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_m35_retention_token";
    const staleUrl = "https://store1.blob.vercel-storage.com/proctoring/cls-1/stu-old.jpeg";
    let deletedPayload: { urls?: string[] } | null = null;

    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      deletedPayload = JSON.parse(String(init?.body || "{}")) as { urls?: string[] };
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    (prisma.verificationToken as unknown as Record<string, unknown>).deleteMany = async () => ({
      count: 0,
    });
    (prisma.simulatedEmail as unknown as Record<string, unknown>).deleteMany = async () => ({
      count: 0,
    });
    (prisma.sessionLog as unknown as Record<string, unknown>).deleteMany = async () => ({
      count: 0,
    });
    (prisma.liveProctorSession as unknown as Record<string, unknown>).findMany = async () => [
      { latestSnapshot: staleUrl },
    ];
    (prisma.liveProctorSession as unknown as Record<string, unknown>).deleteMany = async () => ({
      count: 1,
    });

    const summary = await pruneExpiredOperationalRecords({ force: true });
    assert.equal(summary.deletedProctorSessions, 1);
    assert.deepEqual(deletedPayload, { urls: [staleUrl] });
  });
});

describe("Sprint M3.5 — Route & UI Hardening Contracts", () => {
  const rootDir = process.cwd();
  const readSrc = (rel: string) => readFileSync(path.join(rootDir, rel), "utf8");

  it("submit/route.ts commits EXPIRED outside rollback, requires attempt for students, cleans DISQUALIFIED snapshots, and zeroes blank XP", () => {
    const src = readSrc("src/app/api/student/exams/[id]/submit/route.ts");
    assert.match(src, /INVALID_EXAM_ATTEMPT/);
    assert.match(src, /EXAM_ATTEMPT_REQUIRED/);
    assert.match(src, /return\s*\{\s*expired:\s*true\s+as\s+const\s*\}/);
    assert.match(src, /if\s*\(txResult\.expired\)/);
    assert.match(src, /sanitizeCanonicalShortAnswers/);
    assert.match(src, /countSubmittedExamAnswers/);
    assert.match(src, /remapSanitizedGradingToShuffledView/);
    assert.match(src, /canonicalAnswers:\s*canViewAnswers\s*\?\s*canonicalAnswers\s*:\s*null/);
    assert.doesNotMatch(src, /createdAt:\s*\{\s*gte:\s*new Date\(attemptStartedAt/);
  });

  it("proctoring, classrooms DELETE, admin users DELETE, and exam UI enforce M3.5 contracts", () => {
    const proctorSrc = readSrc("src/app/api/classrooms/[id]/proctoring/route.ts");
    assert.match(proctorSrc, /action === "FORCE_SUBMIT"/);
    assert.match(proctorSrc, /prisma\.examAttempt\.updateMany/);
    assert.match(proctorSrc, /existing\.latestSnapshot !== storedUrl/);

    const classroomDeleteSrc = readSrc("src/app/api/classrooms/[id]/route.ts");
    assert.match(classroomDeleteSrc, /prisma\.liveProctorSession\.deleteMany/);
    assert.match(classroomDeleteSrc, /deleteProctorSnapshots/);

    const adminUserDeleteSrc = readSrc("src/app/api/admin/users/[id]/route.ts");
    assert.match(adminUserDeleteSrc, /prisma\.liveProctorSession\.deleteMany/);
    assert.match(adminUserDeleteSrc, /deleteProctorSnapshots/);

    const examPageSrc = readSrc("src/app/student/exam/[id]/page.tsx");
    assert.match(examPageSrc, /exam\.assignmentInfo\?\.id/);

    const sessionHookSrc = readSrc("src/app/student/exam/[id]/_hooks/useExamSession.ts");
    assert.match(sessionHookSrc, /json\.canViewAnswers === true && json\.wasShuffled && json\.canonicalAnswers/);
    assert.match(sessionHookSrc, /if \(json\.canViewAnswers === true\)/);
  });
});
