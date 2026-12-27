import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signChemSessionToken } from "../src/lib/auth";
import { gradeFullExam, type QuestionGradingInput } from "../src/lib/exam-grading";
import {
  buildShuffledExamView,
  canonicalizeSubmittedAnswers,
  createSeededRng,
  generateShuffleSeed,
} from "../src/lib/exam-shuffle";
import {
  canTeacherAccessExam,
  resolveStudentExamAccess,
} from "../src/lib/student-exam-access";
import { buildExamDraftStorageKey } from "../src/app/student/exam/[id]/_hooks/useExamDraftStorage";
import { GET as getStudentExam } from "../src/app/api/student/exams/[id]/route";
import { POST as submitStudentExam } from "../src/app/api/student/exams/[id]/submit/route";

interface SampleQuestion extends QuestionGradingInput {
  examId: string;
  topicId: string | null;
  optionsJson: string | null;
  options?: Record<string, string> | null;
  statements?: Array<{
    key: "a" | "b" | "c" | "d";
    text: string;
    isTrue?: boolean;
    trapExplanation?: string;
  }> | null;
  createdAt: Date;
}

interface MockUserRecord {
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

function buildFullThpt2025ExamQuestions(): SampleQuestion[] {
  const questions: SampleQuestion[] = [];
  const createdAt = new Date("2026-12-01T00:00:00.000Z");
  const correctKeys = ["A", "B", "C", "D"] as const;

  // Part I: 18 MULTIPLE_CHOICE (orderIndex 1..18)
  for (let i = 1; i <= 18; i += 1) {
    const options = {
      A: `Phương án gốc A của câu ${i}`,
      B: `Phương án gốc B của câu ${i}`,
      C: `Phương án gốc C của câu ${i}`,
      D: `Phương án gốc D của câu ${i}`,
    };
    questions.push({
      id: `q-p1-${i}`,
      examId: "exam-shuffle-1",
      topicId: null,
      type: "MULTIPLE_CHOICE",
      partNumber: 1,
      orderIndex: i,
      cognitiveLevel: i <= 10 ? "NHAN_BIET" : "THONG_HIEU",
      stem: `Câu hỏi Phần I số ${i}: Chất nào là ester?`,
      optionsJson: JSON.stringify(options),
      options,
      correctOption: correctKeys[(i - 1) % 4],
      statementsJson: null,
      statements: null,
      shortAnswerValue: null,
      shortAnswerTolerance: null,
      shortAnswerUnit: null,
      explanation: `Giải thích Phần I câu ${i}`,
      conservationMethod: null,
      commonMisconception: null,
      createdAt,
    });
  }

  // Part II: 4 TRUE_FALSE_GROUP (orderIndex 19..22)
  for (let j = 1; j <= 4; j += 1) {
    const orderIndex = 18 + j;
    const statements = [
      { key: "a" as const, text: `Mệnh đề a (nhận biết) của câu ${orderIndex}`, isTrue: true, trapExplanation: "Bẫy a" },
      { key: "b" as const, text: `Mệnh đề b (thông hiểu) của câu ${orderIndex}`, isTrue: false, trapExplanation: "Bẫy b" },
      { key: "c" as const, text: `Mệnh đề c (vận dụng) của câu ${orderIndex}`, isTrue: true, trapExplanation: "Bẫy c" },
      { key: "d" as const, text: `Mệnh đề d (vận dụng cao) của câu ${orderIndex}`, isTrue: j % 2 === 0, trapExplanation: "Bẫy d" },
    ];
    questions.push({
      id: `q-p2-${j}`,
      examId: "exam-shuffle-1",
      topicId: null,
      type: "TRUE_FALSE_GROUP",
      partNumber: 2,
      orderIndex,
      cognitiveLevel: "VAN_DUNG",
      stem: `Thí nghiệm Phần II câu ${orderIndex}`,
      optionsJson: null,
      options: null,
      correctOption: null,
      statementsJson: JSON.stringify(statements),
      statements,
      shortAnswerValue: null,
      shortAnswerTolerance: null,
      shortAnswerUnit: null,
      explanation: `Giải thích Phần II câu ${orderIndex}`,
      conservationMethod: "Bảo toàn nguyên tố",
      commonMisconception: null,
      createdAt,
    });
  }

  // Part III: 6 SHORT_ANSWER (orderIndex 23..28)
  for (let k = 1; k <= 6; k += 1) {
    const orderIndex = 22 + k;
    questions.push({
      id: `q-p3-${k}`,
      examId: "exam-shuffle-1",
      topicId: null,
      type: "SHORT_ANSWER",
      partNumber: 3,
      orderIndex,
      cognitiveLevel: "VAN_DUNG",
      stem: `Tính khối lượng gam ở câu ${orderIndex}`,
      optionsJson: null,
      options: null,
      correctOption: null,
      statementsJson: null,
      statements: null,
      shortAnswerValue: Number((k * 10.5).toFixed(2)),
      shortAnswerTolerance: 0.05,
      shortAnswerUnit: "gam",
      explanation: `Giải thích Phần III câu ${orderIndex}`,
      conservationMethod: "Bảo toàn khối lượng",
      commonMisconception: null,
      createdAt,
    });
  }

  return questions;
}

async function buildAuthedRequest(
  url: string,
  user: MockUserRecord,
  init?: { method?: string; body?: unknown }
): Promise<NextRequest> {
  const token = await signChemSessionToken({
    userId: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    grade: user.grade,
    sessionId: user.activeSessionId,
    deviceFingerprint: user.activeDeviceFingerprint ?? "test-device",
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

test("M3-1 — generateShuffleSeed & createSeededRng determinism", () => {
  const seed1 = generateShuffleSeed();
  const seed2 = generateShuffleSeed();
  assert.match(seed1, /^[0-9a-f]{16}$/);
  assert.match(seed2, /^[0-9a-f]{16}$/);
  assert.notEqual(seed1, seed2);

  const rngA1 = createSeededRng("chemverse-seed-a");
  const rngA2 = createSeededRng("chemverse-seed-a");
  const rngB = createSeededRng("chemverse-seed-b");

  const seqA1 = Array.from({ length: 10 }, () => rngA1());
  const seqA2 = Array.from({ length: 10 }, () => rngA2());
  const seqB = Array.from({ length: 10 }, () => rngB());

  assert.deepEqual(seqA1, seqA2);
  assert.notDeepEqual(seqA1, seqB);
  for (const val of seqA1) {
    assert.ok(val >= 0 && val < 1);
  }
});

test("M3-1 — Deterministic F5 invariance, part grouping preservation, and different seeds produce different views", () => {
  const canonical = buildFullThpt2025ExamQuestions();
  const cfgA = { seed: "a1b2c3d4e5f60708", shuffleQuestions: true, shuffleOptions: true };
  const cfgB = { seed: "ffeeddccbbaa9988", shuffleQuestions: true, shuffleOptions: true };

  const viewA1 = buildShuffledExamView(canonical, cfgA);
  const viewA2 = buildShuffledExamView(canonical, cfgA);
  const viewB = buildShuffledExamView(canonical, cfgB);

  // F5 reload invariance: identical order, IDs, and relabeled options
  assert.deepEqual(viewA1, viewA2);

  // Sequential display orderIndex 1..28 and strict Part I / II / III boundaries
  assert.deepEqual(
    viewA1.map((q) => q.orderIndex),
    Array.from({ length: 28 }, (_, idx) => idx + 1)
  );
  assert.ok(viewA1.slice(0, 18).every((q) => q.partNumber === 1));
  assert.ok(viewA1.slice(18, 22).every((q) => q.partNumber === 2));
  assert.ok(viewA1.slice(22, 28).every((q) => q.partNumber === 3));

  // No canonicalOrderIndex property leaked
  for (const q of viewA1) {
    assert.equal("canonicalOrderIndex" in q, false);
  }

  // Different seeds produce different question order and Part I option order
  assert.notDeepEqual(
    viewA1.map((q) => q.id),
    viewB.map((q) => q.id)
  );

  const optSignaturesA = viewA1
    .filter((q) => q.partNumber === 1)
    .map((q) => `${q.id}:${JSON.stringify(q.options)}`)
    .sort();
  const optSignaturesB = viewB
    .filter((q) => q.partNumber === 1)
    .map((q) => `${q.id}:${JSON.stringify(q.options)}`)
    .sort();
  assert.notDeepEqual(optSignaturesA, optSignaturesB);

  // Part II statements a, b, c, d ALWAYS preserve original cognitive progression order
  const canonicalById = new Map(canonical.map((q) => [q.id, q]));
  for (const q of viewA1.filter((item) => item.partNumber === 2)) {
    const orig = canonicalById.get(q.id)!;
    assert.deepEqual(q.statements, orig.statements);
    assert.deepEqual(
      q.statements?.map((s) => s.key),
      ["a", "b", "c", "d"]
    );
  }
});

test("M3-1 — canonicalizeSubmittedAnswers + gradeFullExam exact round-trip accuracy", () => {
  const canonical = buildFullThpt2025ExamQuestions();
  const config = { seed: "deadbeef12345678", shuffleQuestions: true, shuffleOptions: true };
  const shuffled = buildShuffledExamView(canonical, config);

  const canonicalById = new Map(canonical.map((q) => [q.id, q]));

  // Simulate student answering in display coordinates:
  // - Part I: answer first 12 canonical questions correctly, remaining 6 intentionally wrong
  // - Part II: canonical q19 (4/4=1.0), q20 (3/4=0.5), q21 (2/4=0.25), q22 (1/4=0.1)
  // - Part III: answer odd canonical Part III correctly (using comma decimal for some), even wrong
  const displayAnswers: {
    part1: Record<string, string>;
    part2: Record<string, Record<string, boolean>>;
    part3: Record<string, string>;
  } = { part1: {}, part2: {}, part3: {} };

  const expectedCanonicalAnswers: {
    part1: Record<string, string>;
    part2: Record<string, Record<string, boolean>>;
    part3: Record<string, string>;
  } = { part1: {}, part2: {}, part3: {} };

  for (const dispQ of shuffled) {
    const orig = canonicalById.get(dispQ.id)!;
    const dispKey = String(dispQ.orderIndex);
    const canonKey = String(orig.orderIndex);

    if (dispQ.partNumber === 1) {
      const wantCorrect = orig.orderIndex <= 12;
      const targetCanonKey = orig.correctOption!;
      const targetCanonText = orig.options![targetCanonKey];

      const entries = Object.entries(dispQ.options!);
      const matchEntry = entries.find(([, text]) => text === targetCanonText);
      const wrongEntry = entries.find(([, text]) => text !== targetCanonText);
      assert.ok(matchEntry && wrongEntry);

      if (wantCorrect) {
        displayAnswers.part1[dispKey] = matchEntry[0];
        expectedCanonicalAnswers.part1[canonKey] = targetCanonKey;
      } else {
        displayAnswers.part1[dispKey] = wrongEntry[0];
        const wrongCanonKey = Object.entries(orig.options!).find(
          ([, text]) => text === wrongEntry[1]
        )![0];
        expectedCanonicalAnswers.part1[canonKey] = wrongCanonKey;
      }
    } else if (dispQ.partNumber === 2) {
      const targetCorrectCount = 23 - orig.orderIndex; // 19->4, 20->3, 21->2, 22->1
      const subAnswers: Record<string, boolean> = {};
      orig.statements!.forEach((st, idx) => {
        subAnswers[st.key] = idx < targetCorrectCount ? Boolean(st.isTrue) : !st.isTrue;
      });
      displayAnswers.part2[dispKey] = subAnswers;
      expectedCanonicalAnswers.part2[canonKey] = { ...subAnswers };
    } else if (dispQ.partNumber === 3) {
      const wantCorrect = orig.orderIndex % 2 === 1; // 23, 25, 27
      const valStr = wantCorrect
        ? String(orig.shortAnswerValue).replace(".", ",") // Vietnamese decimal comma
        : "999.9";
      displayAnswers.part3[dispKey] = valStr;
      expectedCanonicalAnswers.part3[canonKey] = valStr;
    }
  }

  const canonicalized = canonicalizeSubmittedAnswers(canonical, displayAnswers, config);
  assert.deepEqual(canonicalized, expectedCanonicalAnswers);

  const gradedFromShuffled = gradeFullExam(canonical, canonicalized);
  const gradedDirectCanonical = gradeFullExam(canonical, expectedCanonicalAnswers);

  assert.deepEqual(gradedFromShuffled, gradedDirectCanonical);
  assert.equal(gradedFromShuffled.correctCountPart1, 12);
  assert.equal(gradedFromShuffled.part1Score, 3.0);
  assert.equal(gradedFromShuffled.correctStatementsPart2, 10); // 4+3+2+1
  assert.equal(gradedFromShuffled.part2Score, 1.85); // 1.0 + 0.5 + 0.25 + 0.1
  assert.equal(gradedFromShuffled.correctCountPart3, 3);
  assert.equal(gradedFromShuffled.part3Score, 0.75);
  assert.equal(gradedFromShuffled.totalScore, 5.6);
});

test("M3-1 — No-shuffle backward compatibility & partial shuffle flags", () => {
  const canonical = buildFullThpt2025ExamQuestions();
  const rawLegacy = {
    part1: { "q-p1-1": "A", "2": "B" },
    part2: { "19": { a: true, b: false } },
    part3: { "23": "10.5" },
  };

  // seed: null -> unchanged
  assert.deepEqual(
    buildShuffledExamView(canonical, {
      seed: null,
      shuffleQuestions: true,
      shuffleOptions: true,
    }),
    canonical
  );
  assert.equal(
    canonicalizeSubmittedAnswers(canonical, rawLegacy, {
      seed: null,
      shuffleQuestions: true,
      shuffleOptions: true,
    }),
    rawLegacy
  );

  // both flags false -> unchanged
  assert.deepEqual(
    buildShuffledExamView(canonical, {
      seed: "1122334455667788",
      shuffleQuestions: false,
      shuffleOptions: false,
    }),
    canonical
  );
  assert.equal(
    canonicalizeSubmittedAnswers(canonical, rawLegacy, {
      seed: "1122334455667788",
      shuffleQuestions: false,
      shuffleOptions: false,
    }),
    rawLegacy
  );

  // shuffleOptions ONLY -> canonical question ID order stays identical, options shuffle
  const optionsOnly = buildShuffledExamView(canonical, {
    seed: "1122334455667788",
    shuffleQuestions: false,
    shuffleOptions: true,
  });
  assert.deepEqual(
    optionsOnly.map((q) => q.id),
    canonical.map((q) => q.id)
  );
});

test("M3-1 — attemptId-scoped draft storage key isolation & backward compatibility", () => {
  // Backward compatible when attemptId omitted
  assert.equal(
    buildExamDraftStorageKey({ userId: "stu-1", examId: "exam-1", assignmentId: "asg-1" }),
    "chemverse_exam_draft_stu-1_exam-1_asg-1"
  );
  assert.equal(
    buildExamDraftStorageKey({ userId: "stu-1", examId: "exam-1", assignmentId: null }),
    "chemverse_exam_draft_stu-1_exam-1_practice"
  );

  // Isolated per attemptId so retakes with new shuffleSeed never hydrate stale letters
  const attempt1Key = buildExamDraftStorageKey({
    userId: "stu-1",
    examId: "exam-1",
    assignmentId: "asg-1",
    attemptId: "att-101",
  });
  const attempt2Key = buildExamDraftStorageKey({
    userId: "stu-1",
    examId: "exam-1",
    assignmentId: "asg-1",
    attemptId: "att-202",
  });
  assert.equal(attempt1Key, "chemverse_exam_draft_stu-1_exam-1_asg-1_att-101");
  assert.equal(attempt2Key, "chemverse_exam_draft_stu-1_exam-1_asg-1_att-202");
  assert.notEqual(attempt1Key, attempt2Key);
});

test("M3-1 — Department-shared exam preview access for TEACHER vs strict block for STUDENT", async (t) => {
  // TEACHER B can preview department-shared unpublished exam of TEACHER A
  assert.equal(
    canTeacherAccessExam({
      role: "TEACHER",
      userId: "teacher-B",
      isPublished: false,
      isDepartmentShared: true,
      createdById: "teacher-A",
    }),
    true
  );

  // TEACHER B remains blocked from private unpublished draft of TEACHER A
  assert.equal(
    canTeacherAccessExam({
      role: "TEACHER",
      userId: "teacher-B",
      isPublished: false,
      isDepartmentShared: false,
      createdById: "teacher-A",
    }),
    false
  );

  // STUDENT remains strictly blocked from isDepartmentShared && !isPublished unless assigned in APPROVED classroom
  const restore = patchPrisma({
    classroomAssignment: {
      findMany: async () => [],
      findFirst: async () => null,
    },
  });
  t.after(restore);

  const studentRes = await resolveStudentExamAccess({
    exam: {
      id: "exam-dept-1",
      isPublished: false,
      isDepartmentShared: true,
      createdById: "teacher-A",
    },
    user: { id: "stu-1", role: "STUDENT" },
    classroomParam: null,
    assignmentIdParam: null,
  });
  assert.equal(studentRes.ok, false);
  if (!studentRes.ok) {
    assert.equal(studentRes.response.status, 403);
  }
});

test("M3-1 — GET + POST /submit route round-trip: F5 invariance, canonical DB storage, and canonical post-submit review", async (t) => {
  const student: MockUserRecord = {
    id: "stu-m3-1",
    email: "student.m3@gmail.com",
    fullName: "Pham Minh D",
    role: "STUDENT",
    grade: 12,
    textbookSeries: "KNTT",
    isEmailVerified: true,
    isLocked: false,
    activeSessionId: "sess-m3-1",
    activeDeviceFingerprint: null,
  };

  const questions = buildFullThpt2025ExamQuestions();
  const mockExam = {
    id: "exam-shuffle-1",
    code: "THPT2025-SHUF-01",
    title: "Đề kiểm tra trộn chống nhìn bài",
    description: "Mô tả",
    grade: 12,
    textbookSeries: "KNTT",
    durationMinutes: 50,
    totalScore: 10.0,
    isPublished: true,
    isDepartmentShared: false,
    isAiGenerated: false,
    createdById: "teacher-1",
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    questions,
  };

  const assignmentRecord = {
    id: "asg-shuf-1",
    classroomId: "cls-shuf-1",
    examId: "exam-shuffle-1",
    maxAttempts: 2,
    gradingMethod: "HIGHEST",
    startTime: new Date("2026-01-01T00:00:00.000Z"),
    dueDate: new Date("2027-01-01T00:00:00.000Z"),
    allowLateSubmission: true,
    showAnswerAfterSubmit: true,
    shuffleQuestions: true,
    shuffleOptions: true,
    title: "Bài kiểm tra có trộn đề",
  };

  interface AttemptRow {
    id: string;
    examId: string;
    userId: string;
    classroomId: string | null;
    assignmentId: string | null;
    status: string;
    shuffleSeed: string | null;
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
    startedAt: Date;
    expiresAt: Date;
    submittedAt: Date | null;
    submissionId: string | null;
  }

  const attempts: AttemptRow[] = [];
  const submissions: Array<{
    id: string;
    answersJson: string;
    part1Score: number;
    part2Score: number;
    part3Score: number;
    totalScore: number;
    timeSpentSeconds: number;
    violationsCount: number;
    integrityScore: number;
    submittedAt: Date;
  }> = [];

  let attSeq = 1;
  let subSeq = 1;

  const examAttemptDelegate = {
    findFirst: async (args: { where: { id?: string; status?: string; userId?: string } }) => {
      return (
        attempts.find((a) => {
          if (args.where.id && a.id !== args.where.id) return false;
          if (args.where.status && a.status !== args.where.status) return false;
          if (args.where.userId && a.userId !== args.where.userId) return false;
          return true;
        }) ?? null
      );
    },
    create: async (args: { data: Omit<AttemptRow, "id" | "submittedAt" | "submissionId"> }) => {
      const row: AttemptRow = {
        id: `att-m3-${attSeq++}`,
        ...args.data,
        submittedAt: null,
        submissionId: null,
      };
      attempts.push(row);
      return row;
    },
    update: async (args: { where: { id: string }; data: Partial<AttemptRow> }) => {
      const found = attempts.find((a) => a.id === args.where.id);
      if (found) Object.assign(found, args.data);
      return found ?? null;
    },
    updateMany: async () => ({ count: 0 }),
  };

  const examSubmissionDelegate = {
    count: async () => submissions.length,
    findFirst: async () => submissions[submissions.length - 1] ?? null,
    create: async (args: {
      data: {
        answersJson: string;
        part1Score: number;
        part2Score: number;
        part3Score: number;
        totalScore: number;
        timeSpentSeconds: number;
        violationsCount: number;
        integrityScore: number;
      };
    }) => {
      const row = {
        id: `sub-m3-${subSeq++}`,
        ...args.data,
        submittedAt: new Date(),
      };
      submissions.push(row);
      return row;
    },
  };

  const txStub = {
    $executeRaw: async () => 1,
    examAttempt: examAttemptDelegate,
    examSubmission: examSubmissionDelegate,
    xpLedger: {
      findUnique: async () => null,
      aggregate: async () => ({ _sum: { amount: 0 } }),
      create: async (args: { data: Record<string, unknown> }) => ({ id: "xp-1", ...args.data }),
    },
    studentGamification: {
      findUnique: async () => null,
      upsert: async (args: { create: Record<string, unknown> }) => args.create,
    },
  };

  const restore = patchPrisma({
    user: { findUnique: async () => student },
    exam: { findFirst: async () => mockExam },
    classroom: { findFirst: async () => ({ id: "cls-shuf-1", teacherId: "teacher-1" }) },
    classroomMember: { findUnique: async () => ({ status: "APPROVED" }) },
    classroomAssignment: {
      findFirst: async () => assignmentRecord,
      findMany: async () => [assignmentRecord],
    },
    examAttempt: examAttemptDelegate,
    examSubmission: examSubmissionDelegate,
    liveProctorSession: {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    xpLedger: txStub.xpLedger,
    studentGamification: txStub.studentGamification,
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(txStub),
  });
  t.after(restore);

  // 1. First GET starts shuffled attempt
  const get1Res = await getStudentExam(
    await buildAuthedRequest(
      "http://localhost/api/student/exams/exam-shuffle-1?classroomId=cls-shuf-1&assignmentId=asg-shuf-1",
      student
    ),
    { params: Promise.resolve({ id: "exam-shuffle-1" }) }
  );
  assert.equal(get1Res.status, 200);
  const get1Json = await get1Res.json();
  assert.equal(get1Json.ok, true);
  assert.equal(attempts.length, 1);
  assert.ok(attempts[0].shuffleSeed, "ExamAttempt must persist shuffleSeed");
  assert.equal(get1Json.exam.attempt.shuffleQuestions, true);
  assert.equal(get1Json.exam.attempt.shuffleOptions, true);
  assert.equal("shuffleSeed" in get1Json.exam.attempt, false);

  const displayedQuestions1 = get1Json.exam.questions as SampleQuestion[];
  assert.equal(displayedQuestions1.length, 28);
  assert.ok(displayedQuestions1.every((q) => q.correctOption === null));
  assert.ok(displayedQuestions1.every((q) => !("canonicalOrderIndex" in q)));

  // 2. F5 reload reuses existing IN_PROGRESS attempt with exact same question/option order
  const get2Res = await getStudentExam(
    await buildAuthedRequest(
      "http://localhost/api/student/exams/exam-shuffle-1?classroomId=cls-shuf-1&assignmentId=asg-shuf-1",
      student
    ),
    { params: Promise.resolve({ id: "exam-shuffle-1" }) }
  );
  assert.equal(get2Res.status, 200);
  const get2Json = await get2Res.json();
  assert.equal(attempts.length, 1);
  assert.deepEqual(
    (get2Json.exam.questions as SampleQuestion[]).map((q) => ({
      id: q.id,
      orderIndex: q.orderIndex,
      options: q.options,
    })),
    displayedQuestions1.map((q) => ({
      id: q.id,
      orderIndex: q.orderIndex,
      options: q.options,
    }))
  );

  // 3. Submit ALL correct answers in display coordinates -> should earn perfect 10.00 score!
  const canonicalById = new Map(questions.map((q) => [q.id, q]));
  const perfectDisplayAnswers: {
    part1: Record<string, string>;
    part2: Record<string, Record<string, boolean>>;
    part3: Record<string, string>;
  } = { part1: {}, part2: {}, part3: {} };

  for (const dispQ of displayedQuestions1) {
    const orig = canonicalById.get(dispQ.id)!;
    if (dispQ.partNumber === 1) {
      const correctText = orig.options![orig.correctOption!];
      const matchKey = Object.entries(dispQ.options!).find(([, t]) => t === correctText)![0];
      perfectDisplayAnswers.part1[String(dispQ.orderIndex)] = matchKey;
    } else if (dispQ.partNumber === 2) {
      const subMap: Record<string, boolean> = {};
      for (const st of orig.statements!) {
        subMap[st.key] = Boolean(st.isTrue);
      }
      perfectDisplayAnswers.part2[String(dispQ.orderIndex)] = subMap;
    } else if (dispQ.partNumber === 3) {
      perfectDisplayAnswers.part3[String(dispQ.orderIndex)] = String(orig.shortAnswerValue);
    }
  }

  const submitRes = await submitStudentExam(
    await buildAuthedRequest(
      "http://localhost/api/student/exams/exam-shuffle-1/submit",
      student,
      {
        method: "POST",
        body: {
          answers: perfectDisplayAnswers,
          classroomId: "cls-shuf-1",
          assignmentId: "asg-shuf-1",
          attemptId: attempts[0].id,
        },
      }
    ),
    { params: Promise.resolve({ id: "exam-shuffle-1" }) }
  );
  assert.equal(submitRes.status, 200);
  const submitJson = await submitRes.json();
  assert.equal(submitJson.ok, true);
  assert.equal(submitJson.wasShuffled, true);
  assert.equal(submitJson.gradingResult.totalScore, 10);
  assert.equal(submitJson.gradingResult.part1Score, 4.5);
  assert.equal(submitJson.gradingResult.part2Score, 4.0);
  assert.equal(submitJson.gradingResult.part3Score, 1.5);

  // Stored ExamSubmission.answersJson is canonical (matches canonical correct options)
  const storedCanonical = JSON.parse(submissions[0].answersJson);
  assert.deepEqual(storedCanonical, submitJson.canonicalAnswers);
  for (const q of questions.filter((item) => item.partNumber === 1)) {
    assert.equal(storedCanonical.part1[String(q.orderIndex)], q.correctOption);
  }

  // 4. Post-submit GET returns canonical question order & canonical latestSubmission
  const reviewRes = await getStudentExam(
    await buildAuthedRequest(
      "http://localhost/api/student/exams/exam-shuffle-1?classroomId=cls-shuf-1&assignmentId=asg-shuf-1",
      student
    ),
    { params: Promise.resolve({ id: "exam-shuffle-1" }) }
  );
  assert.equal(reviewRes.status, 200);
  const reviewJson = await reviewRes.json();
  assert.equal(reviewJson.exam.attempt, null);
  assert.deepEqual(
    (reviewJson.exam.questions as SampleQuestion[]).map((q) => q.id),
    questions.map((q) => q.id)
  );
  assert.equal(reviewJson.exam.latestSubmission.gradingResult.totalScore, 10);
});

test("M3-1 — Privileged viewer (exam-owner TEACHER) gets unshuffled attempt & exact canonical submit", async (t) => {
  const teacherOwner: MockUserRecord = {
    id: "teacher-owner-1",
    email: "teacher.owner@gmail.com",
    fullName: "Thay Hoa",
    role: "TEACHER",
    grade: 12,
    textbookSeries: "KNTT",
    isEmailVerified: true,
    isLocked: false,
    activeSessionId: "sess-teacher-1",
    activeDeviceFingerprint: null,
  };

  const questions = buildFullThpt2025ExamQuestions();
  const mockExam = {
    id: "exam-shuffle-1",
    code: "THPT2025-SHUF-01",
    title: "Đề kiểm tra giáo viên tạo",
    description: "Mô tả",
    grade: 12,
    textbookSeries: "KNTT",
    durationMinutes: 50,
    totalScore: 10.0,
    isPublished: true,
    isDepartmentShared: false,
    isAiGenerated: false,
    createdById: teacherOwner.id,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    questions,
  };

  const assignmentRecord = {
    id: "asg-shuf-owner",
    classroomId: "cls-owner-1",
    examId: "exam-shuffle-1",
    maxAttempts: 1,
    gradingMethod: "HIGHEST",
    startTime: new Date("2026-01-01T00:00:00.000Z"),
    dueDate: new Date("2027-01-01T00:00:00.000Z"),
    allowLateSubmission: true,
    showAnswerAfterSubmit: true,
    shuffleQuestions: true,
    shuffleOptions: true,
    title: "Bài giao có bật trộn đề",
  };

  const attempts: Array<{
    id: string;
    examId: string;
    userId: string;
    classroomId: string | null;
    assignmentId: string | null;
    status: string;
    shuffleSeed: string | null;
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
    startedAt: Date;
    expiresAt: Date;
    submittedAt: Date | null;
    submissionId: string | null;
  }> = [];

  const examAttemptDelegate = {
    findFirst: async (args: { where: { id?: string; status?: string } }) =>
      attempts.find((a) => {
        if (args.where.id && a.id !== args.where.id) return false;
        if (args.where.status && a.status !== args.where.status) return false;
        return true;
      }) ?? null,
    create: async (args: {
      data: Omit<(typeof attempts)[number], "id" | "submittedAt" | "submissionId">;
    }) => {
      const row = {
        id: `att-owner-${attempts.length + 1}`,
        ...args.data,
        submittedAt: null,
        submissionId: null,
      };
      attempts.push(row);
      return row;
    },
    update: async (args: { where: { id: string }; data: Partial<(typeof attempts)[number]> }) => {
      const found = attempts.find((a) => a.id === args.where.id);
      if (found) Object.assign(found, args.data);
      return found ?? null;
    },
    updateMany: async () => ({ count: 0 }),
  };

  const examSubmissionDelegate = {
    count: async () => 0,
    findFirst: async () => null,
    create: async (args: { data: Record<string, unknown> }) => ({
      id: "sub-owner-1",
      ...args.data,
      submittedAt: new Date(),
    }),
  };

  const txStub = {
    $executeRaw: async () => 1,
    examAttempt: examAttemptDelegate,
    examSubmission: examSubmissionDelegate,
    xpLedger: {
      findUnique: async () => null,
      aggregate: async () => ({ _sum: { amount: 0 } }),
      create: async (args: { data: Record<string, unknown> }) => ({ id: "xp-o1", ...args.data }),
    },
    studentGamification: {
      findUnique: async () => null,
      upsert: async (args: { create: Record<string, unknown> }) => args.create,
    },
  };

  const restore = patchPrisma({
    user: { findUnique: async () => teacherOwner },
    exam: { findFirst: async () => mockExam },
    classroom: { findFirst: async () => ({ id: "cls-owner-1", teacherId: teacherOwner.id }) },
    classroomAssignment: {
      findFirst: async () => assignmentRecord,
      findMany: async () => [assignmentRecord],
    },
    examAttempt: examAttemptDelegate,
    examSubmission: examSubmissionDelegate,
    liveProctorSession: {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    xpLedger: txStub.xpLedger,
    studentGamification: txStub.studentGamification,
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(txStub),
  });
  t.after(restore);

  const getRes = await getStudentExam(
    await buildAuthedRequest(
      "http://localhost/api/student/exams/exam-shuffle-1?classroomId=cls-owner-1&assignmentId=asg-shuf-owner",
      teacherOwner
    ),
    { params: Promise.resolve({ id: "exam-shuffle-1" }) }
  );
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();

  // Attempt must NOT persist shuffleSeed or shuffle flags when viewer has canViewAnswers === true
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].shuffleSeed, null);
  assert.equal(attempts[0].shuffleQuestions, false);
  assert.equal(attempts[0].shuffleOptions, false);
  assert.equal(getJson.exam.attempt.shuffleQuestions, false);
  assert.equal(getJson.exam.attempt.shuffleOptions, false);
  assert.deepEqual(
    (getJson.exam.questions as SampleQuestion[]).map((q) => q.id),
    questions.map((q) => q.id)
  );

  // Submitting canonical answers must NOT be scrambled and must score 10.00 with wasShuffled: false
  const canonicalPerfect: {
    part1: Record<string, string>;
    part2: Record<string, Record<string, boolean>>;
    part3: Record<string, string>;
  } = { part1: {}, part2: {}, part3: {} };
  for (const q of questions) {
    if (q.partNumber === 1) {
      canonicalPerfect.part1[String(q.orderIndex)] = q.correctOption!;
    } else if (q.partNumber === 2) {
      canonicalPerfect.part2[String(q.orderIndex)] = Object.fromEntries(
        q.statements!.map((s) => [s.key, Boolean(s.isTrue)])
      );
    } else if (q.partNumber === 3) {
      canonicalPerfect.part3[String(q.orderIndex)] = String(q.shortAnswerValue);
    }
  }

  const submitRes = await submitStudentExam(
    await buildAuthedRequest(
      "http://localhost/api/student/exams/exam-shuffle-1/submit",
      teacherOwner,
      {
        method: "POST",
        body: {
          answers: canonicalPerfect,
          classroomId: "cls-owner-1",
          assignmentId: "asg-shuf-owner",
          attemptId: attempts[0].id,
        },
      }
    ),
    { params: Promise.resolve({ id: "exam-shuffle-1" }) }
  );
  assert.equal(submitRes.status, 200);
  const submitJson = await submitRes.json();
  assert.equal(submitJson.ok, true);
  assert.equal(submitJson.wasShuffled, false);
  assert.equal(submitJson.gradingResult.totalScore, 10);
});
