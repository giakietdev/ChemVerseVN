import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeIntegrityScore } from "@/lib/exam-grading";
import { generateShuffleSeed } from "@/lib/exam-shuffle";

export interface ResolvedAssignmentInfo {
  id: string;
  classroomId: string;
  maxAttempts: number;
  gradingMethod: string;
  startTime: Date;
  dueDate: Date;
  allowLateSubmission: boolean;
  showAnswerAfterSubmit: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  title: string;
}

export interface StudentExamAccessInput {
  exam: {
    id: string;
    isPublished: boolean;
    isDepartmentShared?: boolean;
    createdById: string | null;
  };
  user: {
    id: string;
    role: string;
  };
  classroomParam: string | null;
  assignmentIdParam: string | null;
  now?: Date;
  enforceDueDate?: boolean;
}

export type StudentExamAccessResult =
  | {
      ok: true;
      assignedClassroomId: string | null;
      assignmentInfo: ResolvedAssignmentInfo | null;
      showAnswerAfterSubmit: boolean;
      isPrivilegedViewer: boolean;
    }
  | {
      ok: false;
      response: NextResponse;
    };

const ASSIGNMENT_SELECT = {
  id: true,
  classroomId: true,
  maxAttempts: true,
  gradingMethod: true,
  startTime: true,
  dueDate: true,
  allowLateSubmission: true,
  showAnswerAfterSubmit: true,
  shuffleQuestions: true,
  shuffleOptions: true,
  title: true,
} as const;

const ASSIGNMENT_WITH_OWNER_SELECT = {
  ...ASSIGNMENT_SELECT,
  classroom: {
    select: { teacherId: true },
  },
} as const;

export const EXAM_SUBMIT_GRACE_SECONDS = 60;

export interface ServerAttemptTiming {
  elapsedSeconds: number;
  remainingSeconds: number;
  isExpired: boolean;
  isBeyondGrace: boolean;
}

export interface ExamAttemptPayload {
  id: string;
  startedAt: string;
  expiresAt: string;
  remainingSeconds: number;
  serverNow: string;
  shuffleSeed: string | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
}

export function computeServerAttemptTiming(params: {
  startedAt: Date;
  expiresAt: Date;
  now: Date;
  graceSeconds?: number;
}): ServerAttemptTiming {
  const graceSeconds = params.graceSeconds ?? EXAM_SUBMIT_GRACE_SECONDS;
  const nowMs = params.now.getTime();
  const startedMs = params.startedAt.getTime();
  const expiresMs = params.expiresAt.getTime();

  const elapsedSeconds = Math.max(0, Math.round((nowMs - startedMs) / 1000));
  const remainingSeconds = Math.max(0, Math.ceil((expiresMs - nowMs) / 1000));
  const isExpired = nowMs > expiresMs;
  const isBeyondGrace = nowMs > expiresMs + graceSeconds * 1000;

  return {
    elapsedSeconds,
    remainingSeconds,
    isExpired,
    isBeyondGrace,
  };
}

export function buildExamSubmissionScopeWhere(params: {
  examId: string;
  userId: string;
  assignmentId: string | null;
}): { examId: string; userId: string; assignmentId: string | null } {
  return {
    examId: params.examId,
    userId: params.userId,
    assignmentId: params.assignmentId ?? null,
  };
}

export function countConsumedClassroomAttempts(
  submittedCount: number,
  expiredCount: number
): number {
  const safeSubmitted = Number.isFinite(submittedCount) ? Math.max(0, Math.round(submittedCount)) : 0;
  const safeExpired = Number.isFinite(expiredCount) ? Math.max(0, Math.round(expiredCount)) : 0;
  return safeSubmitted + safeExpired;
}

export function countSubmittedExamAnswers(
  answers:
    | {
        part1?: Record<string, unknown>;
        part2?: Record<string, Record<string, unknown>>;
        part3?: Record<string, unknown>;
      }
    | null
    | undefined
): number {
  if (!answers || typeof answers !== "object") {
    return 0;
  }

  let count = 0;

  if (answers.part1 && typeof answers.part1 === "object" && !Array.isArray(answers.part1)) {
    for (const val of Object.values(answers.part1)) {
      if (typeof val === "string" && val.trim().length > 0) {
        count += 1;
      }
    }
  }

  if (answers.part2 && typeof answers.part2 === "object" && !Array.isArray(answers.part2)) {
    for (const subMap of Object.values(answers.part2)) {
      if (!subMap || typeof subMap !== "object" || Array.isArray(subMap)) continue;
      for (const subVal of Object.values(subMap)) {
        if (typeof subVal === "boolean") {
          count += 1;
        }
      }
    }
  }

  if (answers.part3 && typeof answers.part3 === "object" && !Array.isArray(answers.part3)) {
    for (const val of Object.values(answers.part3)) {
      if (typeof val === "number" && Number.isFinite(val)) {
        count += 1;
      } else if (typeof val === "string" && val.trim().length > 0) {
        count += 1;
      }
    }
  }

  return count;
}

function toExamAttemptPayload(
  attempt: {
    id: string;
    startedAt: Date;
    expiresAt: Date;
    shuffleSeed: string | null;
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
  },
  now: Date
): ExamAttemptPayload {
  const timing = computeServerAttemptTiming({
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    now,
  });

  return {
    id: attempt.id,
    startedAt: attempt.startedAt.toISOString(),
    expiresAt: attempt.expiresAt.toISOString(),
    remainingSeconds: timing.remainingSeconds,
    serverNow: now.toISOString(),
    shuffleSeed: attempt.shuffleSeed ?? null,
    shuffleQuestions: Boolean(attempt.shuffleQuestions),
    shuffleOptions: Boolean(attempt.shuffleOptions),
  };
}

export async function getOrCreateExamAttempt(params: {
  examId: string;
  userId: string;
  classroomId: string | null;
  assignmentId: string | null;
  durationMinutes: number;
  maxAttempts?: number;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  now?: Date;
}): Promise<ExamAttemptPayload | null> {
  const now = params.now ?? new Date();
  const assignmentId = params.assignmentId ?? null;
  const classroomId = params.classroomId ?? null;
  const durationMs = Math.max(1, params.durationMinutes || 50) * 60 * 1000;
  const maxAttempts = params.maxAttempts ?? 0;
  const attemptLockKey = `attempt:${params.examId}:${assignmentId ?? "practice"}:${params.userId}`;

  // Sequential awaits only inside interactive $transaction (PM-011)
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${attemptLockKey}))`;

    await tx.examAttempt.updateMany({
      where: {
        userId: params.userId,
        examId: params.examId,
        assignmentId,
        status: "IN_PROGRESS",
        expiresAt: { lte: now },
      },
      data: { status: "EXPIRED" },
    });

    const existing = await tx.examAttempt.findFirst({
      where: {
        userId: params.userId,
        examId: params.examId,
        assignmentId,
        status: "IN_PROGRESS",
        expiresAt: { gt: now },
      },
      orderBy: { startedAt: "desc" },
    });

    if (existing) {
      return toExamAttemptPayload(existing, now);
    }

    if (maxAttempts > 0) {
      const submittedCount = await tx.examSubmission.count({
        where: buildExamSubmissionScopeWhere({
          examId: params.examId,
          userId: params.userId,
          assignmentId,
        }),
      });

      const expiredCount =
        typeof tx.examAttempt.count === "function"
          ? await tx.examAttempt.count({
              where: {
                userId: params.userId,
                examId: params.examId,
                assignmentId,
                status: "EXPIRED",
              },
            })
          : 0;

      if (countConsumedClassroomAttempts(submittedCount, expiredCount) >= maxAttempts) {
        return null;
      }
    }

    const shuffleQuestions = Boolean(params.shuffleQuestions);
    const shuffleOptions = Boolean(params.shuffleOptions);
    const shuffleSeed =
      shuffleQuestions || shuffleOptions ? generateShuffleSeed() : null;

    const expiresAt = new Date(now.getTime() + durationMs);
    const created = await tx.examAttempt.create({
      data: {
        examId: params.examId,
        userId: params.userId,
        classroomId,
        assignmentId,
        status: "IN_PROGRESS",
        shuffleSeed,
        shuffleQuestions,
        shuffleOptions,
        startedAt: now,
        expiresAt,
      },
    });

    return toExamAttemptPayload(created, now);
  });
}

export function canTeacherAccessExam(params: {
  role: string;
  userId: string;
  isPublished: boolean;
  isDepartmentShared?: boolean;
  createdById: string | null;
}): boolean {
  if (params.role === "ADMIN") return true;
  if (params.role === "TEACHER") {
    return (
      params.isPublished ||
      Boolean(params.isDepartmentShared) ||
      params.createdById === params.userId
    );
  }
  return true;
}

export function reconcileProctoringMetrics(params: {
  clientViolationsCount: unknown;
  clientIntegrityScore: unknown;
  serverSessions: Array<{ violationsCount: number; integrityScore: number }>;
}): { violationsCount: number; integrityScore: number } {
  const clientViolations = Number.isFinite(Number(params.clientViolationsCount))
    ? Math.max(0, Math.round(Number(params.clientViolationsCount)))
    : 0;
  const clientIntegrity = normalizeIntegrityScore(params.clientIntegrityScore);

  let violationsCount = clientViolations;
  let integrityScore = clientIntegrity;

  for (const session of params.serverSessions) {
    if (Number.isFinite(session.violationsCount)) {
      violationsCount = Math.max(violationsCount, Math.max(0, Math.round(session.violationsCount)));
    }
    if (Number.isFinite(session.integrityScore)) {
      integrityScore = Math.min(integrityScore, normalizeIntegrityScore(session.integrityScore));
    }
  }

  return { violationsCount, integrityScore };
}

export function computeCanViewExamAnswers(params: {
  role: string;
  userId: string;
  examCreatedById: string | null;
  isRetakeMode: boolean;
  hasSubmitted: boolean;
  showAnswerAfterSubmit: boolean;
}): boolean {
  if (params.role === "ADMIN") return true;
  if (params.examCreatedById && params.examCreatedById === params.userId) {
    return true;
  }
  return !params.isRetakeMode && params.hasSubmitted && params.showAnswerAfterSubmit;
}

async function resolveExplicitClassroom(
  classroomParam: string | null
): Promise<{ ok: true; classroom: { id: string; teacherId: string } | null } | { ok: false; response: NextResponse }> {
  if (!classroomParam) {
    return { ok: true, classroom: null };
  }
  const classroom = await prisma.classroom.findFirst({
    where: {
      OR: [{ id: classroomParam }, { classCode: classroomParam.toUpperCase() }],
    },
    select: { id: true, teacherId: true },
  });
  if (!classroom) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Không tìm thấy lớp học được chỉ định." },
        { status: 404 }
      ),
    };
  }
  return { ok: true, classroom };
}

async function resolveExplicitAssignment(params: {
  examId: string;
  assignmentIdParam: string | null;
  resolvedClassroomId: string | null;
}): Promise<
  | {
      ok: true;
      assignment: ResolvedAssignmentInfo | null;
      classroomId: string | null;
      ownerTeacherId: string | null;
    }
  | { ok: false; response: NextResponse }
> {
  const { examId, assignmentIdParam, resolvedClassroomId } = params;
  if (assignmentIdParam) {
    const found = await prisma.classroomAssignment.findFirst({
      where: {
        id: assignmentIdParam,
        examId,
        ...(resolvedClassroomId ? { classroomId: resolvedClassroomId } : {}),
      },
      select: ASSIGNMENT_WITH_OWNER_SELECT,
    });
    if (!found) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, error: "Không tìm thấy bài kiểm tra được giao trong lớp học." },
          { status: 404 }
        ),
      };
    }
    const { classroom, ...assignment } = found;
    return {
      ok: true,
      assignment,
      classroomId: found.classroomId,
      ownerTeacherId: classroom?.teacherId ?? null,
    };
  }

  if (resolvedClassroomId) {
    const found = await prisma.classroomAssignment.findFirst({
      where: { classroomId: resolvedClassroomId, examId },
      select: ASSIGNMENT_WITH_OWNER_SELECT,
      orderBy: { createdAt: "desc" },
    });
    if (!found) {
      return {
        ok: true,
        assignment: null,
        classroomId: resolvedClassroomId,
        ownerTeacherId: null,
      };
    }
    const { classroom, ...assignment } = found;
    return {
      ok: true,
      assignment,
      classroomId: resolvedClassroomId,
      ownerTeacherId: classroom?.teacherId ?? null,
    };
  }

  return { ok: true, assignment: null, classroomId: null, ownerTeacherId: null };
}

async function resolveStudentRoleAccess(params: {
  exam: { id: string; isPublished: boolean };
  userId: string;
  resolvedClassroomId: string | null;
  explicitAssignment: ResolvedAssignmentInfo | null;
  now: Date;
  enforceDueDate: boolean;
}): Promise<StudentExamAccessResult> {
  const { exam, userId, resolvedClassroomId, explicitAssignment, now, enforceDueDate } = params;

  if (resolvedClassroomId) {
    const membership = await prisma.classroomMember.findUnique({
      where: {
        classroomId_studentId: {
          classroomId: resolvedClassroomId,
          studentId: userId,
        },
      },
      select: { status: true },
    });

    if (!membership || membership.status !== "APPROVED") {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            code: "CLASSROOM_NOT_APPROVED",
            error: "Bạn chưa được giáo viên duyệt tham gia lớp học này để làm bài thi.",
          },
          { status: 403 }
        ),
      };
    }
  }

  const approvedAssignments = await prisma.classroomAssignment.findMany({
    where: {
      examId: exam.id,
      classroom: {
        members: {
          some: { studentId: userId, status: "APPROVED" },
        },
      },
    },
    select: ASSIGNMENT_SELECT,
    orderBy: { createdAt: "desc" },
  });

  if (!exam.isPublished && approvedAssignments.length === 0) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Đề thi chưa được xuất bản hoặc chưa được giao cho lớp của bạn." },
        { status: 403 }
      ),
    };
  }

  const assignmentInfo = explicitAssignment ?? approvedAssignments[0] ?? null;
  const assignedClassroomId = assignmentInfo?.classroomId ?? resolvedClassroomId;

  if (assignmentInfo && now < assignmentInfo.startTime) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "ASSIGNMENT_NOT_STARTED",
          error: "Bài kiểm tra chưa đến thời gian mở đề.",
        },
        { status: 403 }
      ),
    };
  }

  if (enforceDueDate && assignmentInfo && assignmentInfo.allowLateSubmission === false && now > assignmentInfo.dueDate) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "ASSIGNMENT_OVERDUE",
          error: "Bài kiểm tra đã quá hạn nộp và không cho phép nộp muộn.",
        },
        { status: 403 }
      ),
    };
  }

  const hidesAnswer =
    assignmentInfo?.showAnswerAfterSubmit === false ||
    approvedAssignments.some((a) => a.showAnswerAfterSubmit === false);

  return {
    ok: true,
    assignedClassroomId,
    assignmentInfo,
    showAnswerAfterSubmit: !hidesAnswer,
    isPrivilegedViewer: false,
  };
}

export async function resolveStudentExamAccess(
  input: StudentExamAccessInput
): Promise<StudentExamAccessResult> {
  const { exam, user, classroomParam, assignmentIdParam, enforceDueDate = false } = input;
  const now = input.now ?? new Date();
  const isAdmin = user.role === "ADMIN";
  const isTeacher = user.role === "TEACHER";

  if (isTeacher && !canTeacherAccessExam({
    role: user.role,
    userId: user.id,
    isPublished: exam.isPublished,
    isDepartmentShared: exam.isDepartmentShared,
    createdById: exam.createdById,
  })) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: "DRAFT_EXAM_FORBIDDEN",
          error: "Bạn không có quyền xem hoặc truy cập đề thi nháp của giáo viên khác.",
        },
        { status: 403 }
      ),
    };
  }

  const classroomRes = await resolveExplicitClassroom(classroomParam);
  if (!classroomRes.ok) {
    return classroomRes;
  }

  if (isTeacher && classroomRes.classroom && classroomRes.classroom.teacherId !== user.id) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Bạn không có quyền truy cập lớp học của giáo viên khác." },
        { status: 403 }
      ),
    };
  }

  const assignmentRes = await resolveExplicitAssignment({
    examId: exam.id,
    assignmentIdParam,
    resolvedClassroomId: classroomRes.classroom?.id ?? null,
  });
  if (!assignmentRes.ok) {
    return assignmentRes;
  }

  // P1-6: Chặn IDOR assignmentId chéo giáo viên ngay cả khi client bỏ trống classroomId
  const assignmentOwnerTeacherId =
    assignmentRes.ownerTeacherId ?? classroomRes.classroom?.teacherId ?? null;
  if (
    isTeacher &&
    assignmentRes.assignment &&
    assignmentOwnerTeacherId !== user.id
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "Bạn không có quyền truy cập bài kiểm tra của lớp học khác." },
        { status: 403 }
      ),
    };
  }

  if (!isAdmin && !isTeacher) {
    return resolveStudentRoleAccess({
      exam,
      userId: user.id,
      resolvedClassroomId: assignmentRes.classroomId,
      explicitAssignment: assignmentRes.assignment,
      now,
      enforceDueDate,
    });
  }

  let assignmentInfo = assignmentRes.assignment;
  let assignedClassroomId = assignmentRes.classroomId;

  if (!assignmentInfo) {
    assignmentInfo = await prisma.classroomAssignment.findFirst({
      where: {
        examId: exam.id,
        ...(isTeacher ? { classroom: { teacherId: user.id } } : {}),
      },
      select: ASSIGNMENT_SELECT,
      orderBy: { createdAt: "desc" },
    });
    if (assignmentInfo) {
      assignedClassroomId = assignmentInfo.classroomId;
    }
  }

  return {
    ok: true,
    assignedClassroomId,
    assignmentInfo,
    showAnswerAfterSubmit: true,
    isPrivilegedViewer: isAdmin || (exam.createdById !== null && exam.createdById === user.id),
  };
}
