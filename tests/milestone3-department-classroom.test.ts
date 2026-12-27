import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "../src/lib/auth-shared";
import { signChemSessionToken } from "../src/lib/auth";
import { prisma } from "../src/lib/prisma";
import {
  buildExamMetadataUpdate,
  canTeacherEditExam,
  canTeacherReadExam,
  resolveExamVisibility,
} from "../src/app/api/teacher/exams/[id]/_helpers";
import { GET as myExamsGet } from "../src/app/api/teacher/my-exams/route";
import {
  DELETE as teacherExamDelete,
  GET as teacherExamGet,
  PATCH as teacherExamPatch,
} from "../src/app/api/teacher/exams/[id]/route";
import { POST as teacherExamClonePost } from "../src/app/api/teacher/exams/[id]/clone/route";
import {
  GET as classroomsGet,
  POST as classroomsPost,
} from "../src/app/api/classrooms/route";
import { POST as classroomJoinPost } from "../src/app/api/classrooms/join/route";
import { PATCH as classroomByIdPatch } from "../src/app/api/classrooms/[id]/route";
import {
  PATCH as classroomAssignmentsPatch,
  POST as classroomAssignmentsPost,
} from "../src/app/api/classrooms/[id]/assignments/route";
import { PATCH as classroomMembersPatch } from "../src/app/api/classrooms/[id]/members/route";

type MockUserRole = "STUDENT" | "TEACHER" | "ADMIN";

async function makeAuthedRequest(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    role: MockUserRole;
    userId: string;
  }
): Promise<NextRequest> {
  const method = options.method || "GET";
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const token = await signChemSessionToken({
    userId: options.userId,
    email: `${options.userId}@gmail.com`,
    fullName: `User ${options.userId}`,
    role: options.role,
    grade: 12,
    sessionId: `sess-${options.userId}`,
    deviceFingerprint: "test-fp",
  });
  headers.cookie = `${SESSION_COOKIE_NAME}=${token}`;

  return new NextRequest(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function makeSampleQuestion(overrides: Record<string, unknown> = {}) {
  return {
    id: "q-1",
    examId: "exam-dept",
    topicId: "topic-ester",
    type: "MULTIPLE_CHOICE" as const,
    partNumber: 1,
    orderIndex: 1,
    cognitiveLevel: "THONG_HIEU",
    stem: "Ester nào sau đây có công thức \\ce{CH3COOC2H5}?",
    optionsJson: JSON.stringify({
      A: "Ethyl acetate",
      B: "Methyl acetate",
      C: "Methyl formate",
      D: "Ethyl formate",
    }),
    correctOption: "A",
    statementsJson: null,
    shortAnswerValue: null,
    shortAnswerTolerance: null,
    shortAnswerUnit: null,
    explanation: "Ethyl acetate có công thức \\ce{CH3COOC2H5}.",
    conservationMethod: "Nhận diện nhóm chức ester",
    commonMisconception: "Nhầm gốc alcohol với gốc acid",
    createdAt: new Date("2026-04-01T08:00:00Z"),
    ...overrides,
  };
}

describe("Milestone 3 Pillar 2 — Department Exam Bank, Clone & Classroom Join Lock", () => {
  const prevJwtSecret = process.env.JWT_SECRET;

  const origUserFindUnique = prisma.user.findUnique;
  const origExamFindMany = prisma.exam.findMany;
  const origExamFindUnique = prisma.exam.findUnique;
  const origExamFindFirst = prisma.exam.findFirst;
  const origExamUpdate = prisma.exam.update;
  const origClassroomFindMany = prisma.classroom.findMany;
  const origClassroomFindFirst = prisma.classroom.findFirst;
  const origClassroomFindUnique = prisma.classroom.findUnique;
  const origClassroomUpdate = prisma.classroom.update;
  const origMemberFindUnique = prisma.classroomMember.findUnique;
  const origMemberCreate = prisma.classroomMember.create;
  const origMemberUpdateMany = prisma.classroomMember.updateMany;
  const origAssignmentCreate = prisma.classroomAssignment.create;
  const origAssignmentFindUnique = prisma.classroomAssignment.findUnique;
  const origAssignmentUpdate = prisma.classroomAssignment.update;
  const origTransaction = prisma.$transaction;

  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-milestone3-dept-classroom-key-32b";

    (prisma.user as unknown as Record<string, unknown>).findUnique = async ({
      where,
    }: {
      where: { id: string };
    }) => {
      const id = where.id;
      let role: MockUserRole = "STUDENT";
      if (id.includes("admin")) role = "ADMIN";
      else if (id.includes("teacher")) role = "TEACHER";
      return {
        id,
        email: `${id}@gmail.com`,
        fullName: `Test ${id}`,
        role,
        grade: 12,
        textbookSeries: "KNTT",
        isEmailVerified: true,
        isLocked: false,
        activeSessionId: `sess-${id}`,
        activeDeviceFingerprint: "test-fp",
      };
    };
  });

  afterEach(() => {
    process.env.JWT_SECRET = prevJwtSecret;
    prisma.user.findUnique = origUserFindUnique;
    prisma.exam.findMany = origExamFindMany;
    prisma.exam.findUnique = origExamFindUnique;
    prisma.exam.findFirst = origExamFindFirst;
    prisma.exam.update = origExamUpdate;
    prisma.classroom.findMany = origClassroomFindMany;
    prisma.classroom.findFirst = origClassroomFindFirst;
    prisma.classroom.findUnique = origClassroomFindUnique;
    prisma.classroom.update = origClassroomUpdate;
    prisma.classroomMember.findUnique = origMemberFindUnique;
    prisma.classroomMember.create = origMemberCreate;
    prisma.classroomMember.updateMany = origMemberUpdateMany;
    prisma.classroomAssignment.create = origAssignmentCreate;
    prisma.classroomAssignment.findUnique = origAssignmentFindUnique;
    prisma.classroomAssignment.update = origAssignmentUpdate;
    prisma.$transaction = origTransaction;
  });

  it("1. Pure 3-tier visibility & metadata guards behave accurately", () => {
    assert.equal(
      resolveExamVisibility({ isPublished: true, isDepartmentShared: false }),
      "PUBLIC"
    );
    assert.equal(
      resolveExamVisibility({ isPublished: false, isDepartmentShared: true }),
      "DEPARTMENT"
    );
    assert.equal(
      resolveExamVisibility({ isPublished: false, isDepartmentShared: false }),
      "PRIVATE"
    );

    const teacherA = { id: "teacher-a", role: "TEACHER" };
    const teacherB = { id: "teacher-b", role: "TEACHER" };
    const admin = { id: "admin-1", role: "ADMIN" };

    const deptExam = {
      createdById: "teacher-a",
      isPublished: false,
      isDepartmentShared: true,
    };
    const privateExam = {
      createdById: "teacher-a",
      isPublished: false,
      isDepartmentShared: false,
    };

    assert.equal(canTeacherReadExam(teacherB, deptExam), true);
    assert.equal(canTeacherEditExam(teacherB, deptExam), false);
    assert.equal(canTeacherReadExam(teacherB, privateExam), false);
    assert.equal(canTeacherReadExam(teacherA, privateExam), true);
    assert.equal(canTeacherEditExam(teacherA, privateExam), true);
    assert.equal(canTeacherEditExam(admin, privateExam), true);

    // Block sharing or publishing 0-question exams
    const blockDept = buildExamMetadataUpdate({ isDepartmentShared: true }, 0);
    assert.equal(blockDept.ok, false);
    const blockPub = buildExamMetadataUpdate({ isPublished: true }, 0);
    assert.equal(blockPub.ok, false);

    // Allow sharing once questions exist
    const allowDept = buildExamMetadataUpdate(
      { isPublished: false, isDepartmentShared: true },
      5
    );
    assert.equal(allowDept.ok, true);
    if (allowDept.ok) {
      assert.equal(allowDept.data.isPublished, false);
      assert.equal(allowDept.data.isDepartmentShared, true);
    }
  });

  it("2. GET /api/teacher/my-exams returns 3-state visibility, createdBy, canEdit, and canClone", async () => {
    let capturedArgs: Record<string, unknown> | null = null;
    (prisma.exam as unknown as Record<string, unknown>).findMany = async (
      args: Record<string, unknown>
    ) => {
      capturedArgs = args;
      return [
        {
          id: "exam-own-private",
          code: "CV-2026-001",
          title: "Đề nháp cá nhân",
          description: "Nháp",
          grade: 12,
          textbookSeries: "KNTT",
          durationMinutes: 50,
          totalScore: 10,
          isPublished: false,
          isDepartmentShared: false,
          isAiGenerated: false,
          createdById: "teacher-b",
          createdBy: { id: "teacher-b", fullName: "Cô Bình" },
          createdAt: new Date("2026-04-02T00:00:00Z"),
          _count: { questions: 10, submissions: 0 },
        },
        {
          id: "exam-dept-a",
          code: "CV-2026-002",
          title: "Đề kiểm tra chung Tổ Hóa",
          description: "Chỉ giáo viên thấy",
          grade: 12,
          textbookSeries: "KNTT",
          durationMinutes: 45,
          totalScore: 10,
          isPublished: false,
          isDepartmentShared: true,
          isAiGenerated: false,
          createdById: "teacher-a",
          createdBy: { id: "teacher-a", fullName: "Thầy An" },
          createdAt: new Date("2026-04-01T00:00:00Z"),
          _count: { questions: 28, submissions: 5 },
        },
      ];
    };

    const req = await makeAuthedRequest("http://localhost/api/teacher/my-exams", {
      role: "TEACHER",
      userId: "teacher-b",
    });
    const res = await myExamsGet(req);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.exams.length, 2);

    assert.equal((capturedArgs as { take?: number } | null)?.take, 100);

    const own = json.exams[0];
    assert.equal(own.visibility, "PRIVATE");
    assert.equal(own.canEdit, true);
    assert.equal(own.canClone, true);

    const dept = json.exams[1];
    assert.equal(dept.visibility, "DEPARTMENT");
    assert.equal(dept.isDepartmentShared, true);
    assert.equal(dept.isPublished, false);
    assert.equal(dept.createdBy.fullName, "Thầy An");
    assert.equal(dept.canEdit, false);
    assert.equal(dept.canClone, true);
  });

  it("3. Teacher B can GET Department exam (read-only), gets 403 on PATCH/DELETE and on Private exam", async () => {
    const deptExam = {
      id: "exam-dept",
      code: "CV-DEPT-1",
      title: "Đề Tổ Hóa Ester",
      description: "Nội bộ",
      grade: 12,
      textbookSeries: "KNTT",
      durationMinutes: 50,
      totalScore: 10,
      isPublished: false,
      isDepartmentShared: true,
      isAiGenerated: false,
      createdById: "teacher-a",
      createdBy: { id: "teacher-a", fullName: "Thầy An", email: "a@gmail.com", role: "TEACHER" },
      createdAt: new Date("2026-04-01T00:00:00Z"),
      questions: [makeSampleQuestion()],
      _count: { questions: 1, submissions: 0 },
    };

    const privateExam = {
      ...deptExam,
      id: "exam-priv",
      isDepartmentShared: false,
    };

    (prisma.exam as unknown as Record<string, unknown>).findUnique = async ({
      where,
    }: {
      where: { id: string };
    }) => {
      if (where.id === "exam-dept") return deptExam;
      if (where.id === "exam-priv") return privateExam;
      return null;
    };

    // GET Department exam -> 200 with canEdit: false, canClone: true
    const getDeptReq = await makeAuthedRequest("http://localhost/api/teacher/exams/exam-dept", {
      role: "TEACHER",
      userId: "teacher-b",
    });
    const getDeptRes = await teacherExamGet(getDeptReq, {
      params: Promise.resolve({ id: "exam-dept" }),
    });
    assert.equal(getDeptRes.status, 200);
    const getDeptJson = await getDeptRes.json();
    assert.equal(getDeptJson.exam.canEdit, false);
    assert.equal(getDeptJson.exam.canClone, true);
    assert.equal(getDeptJson.exam.isDepartmentShared, true);

    // GET Private exam -> 403
    const getPrivReq = await makeAuthedRequest("http://localhost/api/teacher/exams/exam-priv", {
      role: "TEACHER",
      userId: "teacher-b",
    });
    const getPrivRes = await teacherExamGet(getPrivReq, {
      params: Promise.resolve({ id: "exam-priv" }),
    });
    assert.equal(getPrivRes.status, 403);

    // PATCH Department exam by non-owner -> 403
    const patchReq = await makeAuthedRequest("http://localhost/api/teacher/exams/exam-dept", {
      method: "PATCH",
      role: "TEACHER",
      userId: "teacher-b",
      body: { title: "Sửa lậu" },
    });
    const patchRes = await teacherExamPatch(patchReq, {
      params: Promise.resolve({ id: "exam-dept" }),
    });
    assert.equal(patchRes.status, 403);

    // DELETE question on Department exam by non-owner -> 403
    const delReq = await makeAuthedRequest(
      "http://localhost/api/teacher/exams/exam-dept?questionId=q-1",
      {
        method: "DELETE",
        role: "TEACHER",
        userId: "teacher-b",
      }
    );
    const delRes = await teacherExamDelete(delReq, {
      params: Promise.resolve({ id: "exam-dept" }),
    });
    assert.equal(delRes.status, 403);
  });

  it("4. POST /api/teacher/exams/[id]/clone clones Department exam (201) and blocks Private exam (403)", async () => {
    const q1 = makeSampleQuestion();
    const deptExam = {
      id: "exam-dept",
      code: "CV-DEPT-1",
      title: "Đề Tổ Hóa Ester",
      description: "Đề chung",
      grade: 12,
      textbookSeries: "KNTT",
      durationMinutes: 50,
      totalScore: 10,
      isPublished: false,
      isDepartmentShared: true,
      isAiGenerated: false,
      createdById: "teacher-a",
      createdBy: { id: "teacher-a", fullName: "Thầy An", email: "a@gmail.com", role: "TEACHER" },
      createdAt: new Date("2026-04-01T00:00:00Z"),
      questions: [q1],
      _count: { questions: 1, submissions: 0 },
    };
    const privateExam = { ...deptExam, id: "exam-priv", isDepartmentShared: false };

    (prisma.exam as unknown as Record<string, unknown>).findUnique = async ({
      where,
    }: {
      where: { id: string };
    }) => {
      if (where.id === "exam-dept") return deptExam;
      if (where.id === "exam-priv") return privateExam;
      return null;
    };

    let createdExamPayload: Record<string, unknown> | null = null;
    let createdQuestionsPayload: Array<Record<string, unknown>> = [];
    (prisma as unknown as Record<string, unknown>).$transaction = async (
      fn: (tx: unknown) => Promise<unknown>
    ) => {
      const tx = {
        exam: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            createdExamPayload = data;
            return {
              id: "exam-cloned-1",
              ...data,
              createdAt: new Date("2026-04-05T00:00:00Z"),
            };
          },
        },
        question: {
          createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
            createdQuestionsPayload = data;
            return { count: data.length };
          },
        },
      };
      return fn(tx);
    };

    // Clone Department exam -> 201
    const cloneDeptReq = await makeAuthedRequest(
      "http://localhost/api/teacher/exams/exam-dept/clone",
      {
        method: "POST",
        role: "TEACHER",
        userId: "teacher-b",
        body: {},
      }
    );
    const cloneDeptRes = await teacherExamClonePost(cloneDeptReq, {
      params: Promise.resolve({ id: "exam-dept" }),
    });
    assert.equal(cloneDeptRes.status, 201);
    const cloneJson = await cloneDeptRes.json();
    assert.equal(cloneJson.ok, true);
    assert.equal(cloneJson.editQuestionsUrl, "/teacher/questions?examId=exam-cloned-1");
    assert.equal(cloneJson.exam.title, "Đề Tổ Hóa Ester (Bản sao)");
    assert.equal(cloneJson.exam.isPublished, false);
    assert.equal(cloneJson.exam.isDepartmentShared, false);
    assert.equal(cloneJson.exam.createdById, "teacher-b");
    assert.match(String((createdExamPayload as { code?: string } | null)?.code), /^CLONE-\d{4}-/);
    assert.equal(createdQuestionsPayload.length, 1);
    assert.equal(createdQuestionsPayload[0].examId, "exam-cloned-1");
    assert.equal(createdQuestionsPayload[0].topicId, "topic-ester");
    assert.equal(createdQuestionsPayload[0].conservationMethod, q1.conservationMethod);
    assert.equal(createdQuestionsPayload[0].commonMisconception, q1.commonMisconception);

    // Clone another teacher's PRIVATE exam -> 403
    const clonePrivReq = await makeAuthedRequest(
      "http://localhost/api/teacher/exams/exam-priv/clone",
      {
        method: "POST",
        role: "TEACHER",
        userId: "teacher-b",
        body: {},
      }
    );
    const clonePrivRes = await teacherExamClonePost(clonePrivReq, {
      params: Promise.resolve({ id: "exam-priv" }),
    });
    assert.equal(clonePrivRes.status, 403);
  });

  it("5. Classroom join lock blocks new students with 403 CLASSROOM_JOIN_LOCKED while allowing existing members", async () => {
    const lockedClassroom = {
      id: "cls-locked",
      name: "Hóa 12A1",
      classCode: "CHEM12",
      grade: 12,
      textbookSeries: "KNTT",
      description: "",
      teacherId: "teacher-a",
      isActive: true,
      isJoinLocked: true,
      teacher: { id: "teacher-a", fullName: "Thầy An", email: "a@gmail.com" },
    };

    (prisma.classroom as unknown as Record<string, unknown>).findUnique = async () =>
      lockedClassroom;

    let memberCreateCalled = false;
    (prisma as unknown as Record<string, unknown>).$transaction = async (
      fn: (tx: unknown) => Promise<unknown>
    ) => {
      const tx = {
        classroomMember: {
          findUnique: async ({
            where,
          }: {
            where: { classroomId_studentId: { studentId: string } };
          }) => {
            if (where.classroomId_studentId.studentId === "student-existing") {
              return {
                id: "mem-existing",
                classroomId: "cls-locked",
                studentId: "student-existing",
                status: "APPROVED",
                joinedAt: new Date("2026-03-01T00:00:00Z"),
              };
            }
            return null;
          },
          create: async () => {
            memberCreateCalled = true;
            return null;
          },
        },
      };
      return fn(tx);
    };

    // New student via /api/classrooms/join -> 403 CLASSROOM_JOIN_LOCKED
    const newJoinReq = await makeAuthedRequest("http://localhost/api/classrooms/join", {
      method: "POST",
      role: "STUDENT",
      userId: "student-new",
      body: { classCode: "CHEM12" },
    });
    const newJoinRes = await classroomJoinPost(newJoinReq);
    assert.equal(newJoinRes.status, 403);
    const newJoinJson = await newJoinRes.json();
    assert.equal(newJoinJson.code, "CLASSROOM_JOIN_LOCKED");
    assert.equal(memberCreateCalled, false);

    // Existing member via /api/classrooms/join -> 200 alreadyMember: true
    const existingJoinReq = await makeAuthedRequest("http://localhost/api/classrooms/join", {
      method: "POST",
      role: "STUDENT",
      userId: "student-existing",
      body: { classCode: "CHEM12" },
    });
    const existingJoinRes = await classroomJoinPost(existingJoinReq);
    assert.equal(existingJoinRes.status, 200);
    const existingJoinJson = await existingJoinRes.json();
    assert.equal(existingJoinJson.ok, true);
    assert.equal(existingJoinJson.alreadyMember, true);

    // P2-1: POST /api/classrooms now strictly requires TEACHER/ADMIN (students must use /api/classrooms/join)
    const newJoinDirectReq = await makeAuthedRequest("http://localhost/api/classrooms", {
      method: "POST",
      role: "STUDENT",
      userId: "student-new",
      body: { classCode: "CHEM12" },
    });
    const newJoinDirectRes = await classroomsPost(newJoinDirectReq);
    assert.equal(newJoinDirectRes.status, 403);
    assert.equal((await newJoinDirectRes.json()).code, "FORBIDDEN_ROLE");
    assert.equal(memberCreateCalled, false);
  });

  it("6. Classroom PATCH toggles isJoinLocked, GET returns it, APPROVE_ALL & assignment shuffle defaults work", async () => {
    const classroomRow = {
      id: "cls-1",
      name: "Hóa 12A1",
      classCode: "CHEM12",
      grade: 12,
      textbookSeries: "KNTT",
      description: "",
      teacherId: "teacher-b",
      isActive: true,
      isJoinLocked: false,
      createdAt: new Date("2026-04-01T00:00:00Z"),
      teacher: { id: "teacher-b", fullName: "Cô Bình", email: "teacher-b@gmail.com" },
      members: [],
      assignments: [],
      announcements: [],
    };

    (prisma.classroom as unknown as Record<string, unknown>).findFirst = async () =>
      classroomRow;
    (prisma.classroom as unknown as Record<string, unknown>).findUnique = async () =>
      classroomRow;
    (prisma.classroom as unknown as Record<string, unknown>).findMany = async () => [
      { ...classroomRow, isJoinLocked: true },
    ];
    (prisma.exam as unknown as Record<string, unknown>).findMany = async () => [];

    let patchedData: Record<string, unknown> | null = null;
    (prisma.classroom as unknown as Record<string, unknown>).update = async ({
      data,
    }: {
      data: Record<string, unknown>;
    }) => {
      patchedData = data;
      return { ...classroomRow, ...data };
    };

    // PATCH isJoinLocked: true
    const lockReq = await makeAuthedRequest("http://localhost/api/classrooms/cls-1", {
      method: "PATCH",
      role: "TEACHER",
      userId: "teacher-b",
      body: { isJoinLocked: true },
    });
    const lockRes = await classroomByIdPatch(lockReq, {
      params: Promise.resolve({ id: "cls-1" }),
    });
    assert.equal(lockRes.status, 200);
    assert.equal((patchedData as { isJoinLocked?: boolean } | null)?.isJoinLocked, true);
    assert.equal((await lockRes.json()).classroom.isJoinLocked, true);

    // GET /api/classrooms exposes isJoinLocked
    const listReq = await makeAuthedRequest("http://localhost/api/classrooms", {
      role: "TEACHER",
      userId: "teacher-b",
    });
    const listRes = await classroomsGet(listReq);
    assert.equal(listRes.status, 200);
    assert.equal((await listRes.json()).classrooms[0].isJoinLocked, true);

    // APPROVE_ALL batch member approval
    (prisma.classroomMember as unknown as Record<string, unknown>).updateMany = async () => ({
      count: 4,
    });
    const approveAllReq = await makeAuthedRequest(
      "http://localhost/api/classrooms/cls-1/members",
      {
        method: "PATCH",
        role: "TEACHER",
        userId: "teacher-b",
        body: { action: "APPROVE_ALL" },
      }
    );
    const approveAllRes = await classroomMembersPatch(approveAllReq, {
      params: Promise.resolve({ id: "cls-1" }),
    });
    assert.equal(approveAllRes.status, 200);
    assert.equal((await approveAllRes.json()).updatedCount, 4);

    // Assigning DEPARTMENT exam owned by teacher-a triggers Q2-A auto-clone snapshot with default shuffleQuestions=true, shuffleOptions=true
    (prisma.exam as unknown as Record<string, unknown>).findFirst = async ({
      where,
    }: {
      where: { OR: Array<{ id?: string }> };
    }) => {
      const targetId = where.OR[0]?.id;
      if (targetId === "exam-dept") {
        return {
          id: "exam-dept",
          code: "CV-DEPT",
          title: "Đề Tổ Hóa",
          description: "Đề nội bộ tổ",
          grade: 12,
          textbookSeries: "KNTT",
          durationMinutes: 50,
          totalScore: 10,
          isAiGenerated: false,
          isPublished: false,
          isDepartmentShared: true,
          createdById: "teacher-a",
          _count: { questions: 28 },
        };
      }
      return {
        id: "exam-priv",
        code: "CV-PRIV",
        title: "Đề riêng tư",
        description: "",
        grade: 12,
        textbookSeries: "KNTT",
        durationMinutes: 50,
        totalScore: 10,
        isAiGenerated: false,
        isPublished: false,
        isDepartmentShared: false,
        createdById: "teacher-a",
        _count: { questions: 28 },
      };
    };

    (prisma.question as unknown as Record<string, unknown>).findMany = async () => [
      {
        id: "q-1",
        topicId: null,
        type: "MULTIPLE_CHOICE",
        partNumber: 1,
        orderIndex: 1,
        cognitiveLevel: "NHAN_BIET",
        stem: "Câu 1",
        optionsJson: JSON.stringify({ A: "1", B: "2", C: "3", D: "4" }),
        correctOption: "A",
        statementsJson: null,
        shortAnswerValue: null,
        shortAnswerTolerance: null,
        shortAnswerUnit: null,
        explanation: "Giải thích",
        conservationMethod: null,
        commonMisconception: null,
      },
    ];

    let createdAssignmentData: Record<string, unknown> | null = null;
    (prisma as unknown as Record<string, unknown>).$transaction = async (
      fn: (tx: unknown) => Promise<unknown>
    ) => {
      const tx = {
        exam: {
          create: async ({ data }: { data: Record<string, unknown> }) => ({
            id: "exam-snap-1",
            ...data,
          }),
        },
        question: {
          createMany: async () => ({ count: 1 }),
        },
        classroomAssignment: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            createdAssignmentData = data;
            return {
              id: "asg-1",
              ...data,
              createdAt: new Date("2026-04-05T00:00:00Z"),
              exam: {
                id: String(data.examId),
                code: "SNAP-2026-ABCDEF",
                title: "Đề Tổ Hóa",
                durationMinutes: 50,
                totalScore: 10,
              },
            };
          },
        },
      };
      return fn(tx);
    };

    const assignDeptReq = await makeAuthedRequest(
      "http://localhost/api/classrooms/cls-1/assignments",
      {
        method: "POST",
        role: "TEACHER",
        userId: "teacher-b",
        body: {
          examId: "exam-dept",
          dueDate: new Date(Date.now() + 86400 * 1000).toISOString(),
        },
      }
    );
    const assignDeptRes = await classroomAssignmentsPost(assignDeptReq, {
      params: Promise.resolve({ id: "cls-1" }),
    });
    assert.equal(assignDeptRes.status, 200);
    const assignDeptJson = await assignDeptRes.json();
    assert.equal(assignDeptJson.clonedFromExamId, "exam-dept");
    assert.equal(assignDeptJson.assignment.examId, "exam-snap-1");
    assert.equal(assignDeptJson.assignment.shuffleQuestions, true);
    assert.equal(assignDeptJson.assignment.shuffleOptions, true);
    assert.equal(
      (createdAssignmentData as { shuffleQuestions?: boolean } | null)?.shuffleQuestions,
      true
    );
    assert.equal(
      (createdAssignmentData as { shuffleOptions?: boolean } | null)?.shuffleOptions,
      true
    );

    // Assigning another teacher's PRIVATE exam -> 403 DRAFT_EXAM_FORBIDDEN
    const assignPrivReq = await makeAuthedRequest(
      "http://localhost/api/classrooms/cls-1/assignments",
      {
        method: "POST",
        role: "TEACHER",
        userId: "teacher-b",
        body: {
          examId: "exam-priv",
          dueDate: new Date(Date.now() + 86400 * 1000).toISOString(),
        },
      }
    );
    const assignPrivRes = await classroomAssignmentsPost(assignPrivReq, {
      params: Promise.resolve({ id: "cls-1" }),
    });
    assert.equal(assignPrivRes.status, 403);
    assert.equal((await assignPrivRes.json()).code, "DRAFT_EXAM_FORBIDDEN");

    // PATCH assignment updates shuffleQuestions & shuffleOptions and validates boolean type
    (prisma.classroomAssignment as unknown as Record<string, unknown>).findUnique = async () => ({
      id: "asg-1",
      classroomId: "cls-1",
      startTime: new Date("2026-04-01T00:00:00Z"),
      dueDate: new Date("2026-04-10T00:00:00Z"),
    });
    (prisma.classroomAssignment as unknown as Record<string, unknown>).update = async ({
      data,
    }: {
      data: Record<string, unknown>;
    }) => ({
      id: "asg-1",
      ...data,
    });

    const patchBadShuffleReq = await makeAuthedRequest(
      "http://localhost/api/classrooms/cls-1/assignments",
      {
        method: "PATCH",
        role: "TEACHER",
        userId: "teacher-b",
        body: { assignmentId: "asg-1", shuffleQuestions: "yes" },
      }
    );
    const patchBadShuffleRes = await classroomAssignmentsPatch(patchBadShuffleReq, {
      params: Promise.resolve({ id: "cls-1" }),
    });
    assert.equal(patchBadShuffleRes.status, 400);

    const patchGoodShuffleReq = await makeAuthedRequest(
      "http://localhost/api/classrooms/cls-1/assignments",
      {
        method: "PATCH",
        role: "TEACHER",
        userId: "teacher-b",
        body: { assignmentId: "asg-1", shuffleQuestions: false, shuffleOptions: true },
      }
    );
    const patchGoodShuffleRes = await classroomAssignmentsPatch(patchGoodShuffleReq, {
      params: Promise.resolve({ id: "cls-1" }),
    });
    assert.equal(patchGoodShuffleRes.status, 200);
    const patchGoodJson = await patchGoodShuffleRes.json();
    assert.equal(patchGoodJson.assignment.shuffleQuestions, false);
    assert.equal(patchGoodJson.assignment.shuffleOptions, true);
  });

  it("7. UI components adhere to Vibrant Lab Studio guardrails & <= 400 line budget", () => {
    const uiFiles = [
      "src/app/teacher/dashboard/_components/MyExamsSection.tsx",
      "src/app/teacher/questions/_components/ExamMetadataSection.tsx",
      "src/app/teacher/questions/page.tsx",
      "src/app/teacher/classrooms/[id]/_components/ClassroomHeroBanner.tsx",
      "src/app/teacher/classrooms/[id]/_components/MembersTab.tsx",
      "src/app/teacher/classrooms/[id]/page.tsx",
    ];
    for (const rel of uiFiles) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      const lines = src.split(/\r?\n/).length;
      assert.ok(lines <= 400, `${rel} has ${lines} lines (expected <= 400)`);
      assert.doesNotMatch(src, /transition-all/, `${rel} must not use transition-all`);
      assert.doesNotMatch(src, /font-black/, `${rel} must not use font-black`);
      assert.doesNotMatch(src, /tracking-wider/, `${rel} must not use tracking-wider`);
    }
  });
});
