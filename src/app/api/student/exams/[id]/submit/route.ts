import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { captureServerException, logStructuredEvent } from "@/lib/observability";
import { scheduleBackgroundTask } from "@/lib/background";
import { serializeBoundedJson } from "@/lib/payload-bounds";
import { deleteProctorSnapshots } from "@/lib/proctor-storage";
import { calculateExamSubmitXp } from "@/lib/gamification";
import { awardStudentXp } from "@/lib/gamification-server";
import { recordExamSubmissionMistakes } from "@/lib/student-mistakes";
import {
  gradeFullExam,
  sanitizeCanonicalShortAnswers,
  sanitizeGradingResultForHiddenAnswers,
  type FullGradingResult,
  type QuestionGradingInput,
} from "@/lib/exam-grading";
import {
  canonicalizeSubmittedAnswers,
  remapSanitizedGradingToShuffledView,
  type ExamAnswersPayload,
  type ExamShuffleConfig,
  type ShufflableQuestionBase,
} from "@/lib/exam-shuffle";
import {
  buildExamSubmissionScopeWhere,
  computeCanViewExamAnswers,
  computeServerAttemptTiming,
  countConsumedClassroomAttempts,
  countSubmittedExamAnswers,
  EXAM_SUBMIT_GRACE_SECONDS,
  reconcileProctoringMetrics,
  resolveStudentExamAccess,
  type ResolvedAssignmentInfo,
} from "@/lib/student-exam-access";

export const dynamic = "force-dynamic";

const MAX_ANSWERS_JSON_BYTES = 65_536;
const MAX_PROCTORING_LOG_JSON_BYTES = 32_768;

class MaxAttemptsReachedError extends Error {
  readonly maxAttempts: number;
  constructor(maxAttempts: number) {
    super(`MAX_ATTEMPTS_REACHED:${maxAttempts}`);
    this.maxAttempts = maxAttempts;
  }
}

class AttemptExpiredError extends Error {
  constructor() {
    super("EXAM_ATTEMPT_EXPIRED");
  }
}

class AttemptAlreadySubmittedError extends Error {
  constructor() {
    super("EXAM_ATTEMPT_ALREADY_SUBMITTED");
  }
}

class InvalidAttemptError extends Error {
  constructor() {
    super("INVALID_EXAM_ATTEMPT");
  }
}

class AttemptRequiredError extends Error {
  constructor() {
    super("EXAM_ATTEMPT_REQUIRED");
  }
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("PAYLOAD_TOO_LARGE");
  }
}

function prepareCanonicalAnswersForAttempt<Q extends QuestionGradingInput & ShufflableQuestionBase>(
  questions: readonly Q[],
  rawAnswers: unknown,
  activeAttempt: {
    shuffleSeed?: string | null;
    shuffleQuestions?: boolean | null;
    shuffleOptions?: boolean | null;
  } | null
): {
  canonicalAnswers: ExamAnswersPayload;
  answersJson: string;
  wasShuffled: boolean;
  shuffleConfig: ExamShuffleConfig;
} {
  const shuffleConfig: ExamShuffleConfig = {
    seed: activeAttempt?.shuffleSeed ?? null,
    shuffleQuestions: Boolean(activeAttempt?.shuffleQuestions),
    shuffleOptions: Boolean(activeAttempt?.shuffleOptions),
  };
  const wasShuffled = Boolean(
    shuffleConfig.seed && (shuffleConfig.shuffleQuestions || shuffleConfig.shuffleOptions)
  );
  const rawAnswersPayload: ExamAnswersPayload =
    rawAnswers && typeof rawAnswers === "object" && !Array.isArray(rawAnswers)
      ? (rawAnswers as ExamAnswersPayload)
      : {};
  const rawCanonical = wasShuffled
    ? canonicalizeSubmittedAnswers(questions, rawAnswersPayload, shuffleConfig)
    : rawAnswersPayload;

  // P1-3: Chặn chuỗi văn bản bất hợp lệ/quấy rối ở Phần III trước khi lưu DB & chấm điểm
  const canonicalAnswers: ExamAnswersPayload = {
    ...rawCanonical,
    ...(rawCanonical.part3 !== undefined
      ? { part3: sanitizeCanonicalShortAnswers(rawCanonical.part3) }
      : {}),
  };

  const boundedCanonicalAnswers = serializeBoundedJson(
    canonicalAnswers,
    MAX_ANSWERS_JSON_BYTES
  );
  if (!boundedCanonicalAnswers.ok) {
    throw new PayloadTooLargeError();
  }

  return {
    canonicalAnswers,
    answersJson: boundedCanonicalAnswers.json,
    wasShuffled,
    shuffleConfig,
  };
}

function buildSubmissionData(params: {
  examId: string;
  userId: string;
  classroomId: string | null;
  assignmentId: string | null;
  startedAt: Date;
  answersJson: string;
  rawGradingResult: FullGradingResult;
  timeSpentSeconds: number;
  violationsCount: number;
  integrityScore: number;
  proctoringLogJson: string | null;
}) {
  const safeTimeSpent = Number.isFinite(params.timeSpentSeconds)
    ? Math.max(0, Math.round(params.timeSpentSeconds))
    : 0;

  return {
    examId: params.examId,
    userId: params.userId,
    classroomId: params.classroomId,
    assignmentId: params.assignmentId,
    startedAt: params.startedAt,
    answersJson: params.answersJson,
    part1Score: params.rawGradingResult.part1Score,
    part2Score: params.rawGradingResult.part2Score,
    part3Score: params.rawGradingResult.part3Score,
    totalScore: params.rawGradingResult.totalScore,
    correctCountPart1: params.rawGradingResult.correctCountPart1,
    correctStatementsPart2: params.rawGradingResult.correctStatementsPart2,
    correctCountPart3: params.rawGradingResult.correctCountPart3,
    timeSpentSeconds: safeTimeSpent,
    violationsCount: params.violationsCount,
    integrityScore: params.integrityScore,
    proctoringLogJson: params.proctoringLogJson,
    misconceptionAnalysis: JSON.stringify({
      strengths: params.rawGradingResult.socraticAdvice.strengths,
      misconceptions: params.rawGradingResult.trapsDetected.map(
        (t) => `[Câu ${t.questionNumber}${t.subKey})]: ${t.trapExplanation}`
      ),
      trapsDetected: params.rawGradingResult.trapsDetected,
      radarScores: params.rawGradingResult.radarScores,
      actionItems: params.rawGradingResult.socraticAdvice.actionItems,
    }),
  };
}

function computePostSubmitMeta(params: {
  isTeacherOrAdmin: boolean;
  targetAssignment: ResolvedAssignmentInfo | null;
  newConsumedAttempts: number;
  now: Date;
}) {
  const maxAttempts = params.targetAssignment ? (params.targetAssignment.maxAttempts ?? 1) : 0;
  const withinDueWindow =
    !params.targetAssignment ||
    params.targetAssignment.allowLateSubmission !== false ||
    params.now <= params.targetAssignment.dueDate;
  const canRetake =
    params.isTeacherOrAdmin ||
    (withinDueWindow && (maxAttempts === 0 || params.newConsumedAttempts < maxAttempts));
  const remainingAttempts =
    !params.targetAssignment || maxAttempts === 0
      ? null
      : Math.max(0, maxAttempts - params.newConsumedAttempts);

  return { maxAttempts, canRetake, remainingAttempts };
}

function extractSubmitContextParams(
  req: NextRequest,
  bodyClassroomId: unknown,
  bodyAssignmentId: unknown
): { classroomParam: string | null; assignmentIdParam: string | null } {
  const classroomParam =
    (typeof bodyClassroomId === "string" && bodyClassroomId.trim()) ||
    req.nextUrl.searchParams.get("classroomId")?.trim() ||
    req.nextUrl.searchParams.get("class")?.trim() ||
    null;
  const assignmentIdParam =
    (typeof bodyAssignmentId === "string" && bodyAssignmentId.trim()) ||
    req.nextUrl.searchParams.get("assignmentId")?.trim() ||
    null;
  return { classroomParam, assignmentIdParam };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;

  try {
    const body = await req.json();
    const {
      answers,
      violationsCount = 0,
      integrityScore = 100,
      proctoringLog,
      classroomId: bodyClassroomId,
      assignmentId: bodyAssignmentId,
      attemptId: bodyAttemptId,
    } = body;

    const boundedAnswers = serializeBoundedJson(answers || {}, MAX_ANSWERS_JSON_BYTES);
    if (!boundedAnswers.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: "PAYLOAD_TOO_LARGE",
          error: "Dữ liệu bài làm vượt quá giới hạn dung lượng cho phép (64KB).",
        },
        { status: 413 }
      );
    }

    let boundedProctoringLogJson: string | null = null;
    if (proctoringLog !== undefined && proctoringLog !== null) {
      const boundedLog = serializeBoundedJson(proctoringLog, MAX_PROCTORING_LOG_JSON_BYTES);
      if (!boundedLog.ok) {
        return NextResponse.json(
          {
            ok: false,
            code: "PAYLOAD_TOO_LARGE",
            error: "Nhật ký giám sát vượt quá giới hạn dung lượng cho phép (32KB).",
          },
          { status: 413 }
        );
      }
      boundedProctoringLogJson = boundedLog.json;
    }

    const attemptIdParam =
      typeof bodyAttemptId === "string" && bodyAttemptId.trim() ? bodyAttemptId.trim() : null;

    const { classroomParam, assignmentIdParam } = extractSubmitContextParams(
      req,
      bodyClassroomId,
      bodyAssignmentId
    );

    const exam = await prisma.exam.findFirst({
      where: { OR: [{ id }, { code: id }] },
      include: {
        questions: {
          orderBy: [{ partNumber: "asc" }, { orderIndex: "asc" }],
        },
      },
    });

    if (!exam) {
      return NextResponse.json(
        { ok: false, error: "Không tìm thấy đề thi." },
        { status: 404 }
      );
    }

    const now = new Date();
    const access = await resolveStudentExamAccess({
      exam,
      user: auth.user,
      classroomParam,
      assignmentIdParam,
      now,
      enforceDueDate: true,
    });
    if (!access.ok) {
      return access.response;
    }

    const {
      assignedClassroomId,
      assignmentInfo: targetAssignment,
      showAnswerAfterSubmit,
    } = access;
    const isTeacherOrAdmin = auth.user.role === "TEACHER" || auth.user.role === "ADMIN";
    const examIdentifiers = Array.from(new Set([exam.id, exam.code, id]));
    const scopedAssignmentId = targetAssignment?.id ?? null;

    const proctorAssignmentFilter = scopedAssignmentId
      ? { OR: [{ assignmentId: scopedAssignmentId }, { assignmentId: null }] }
      : {};

    // Đối chiếu server-side LiveProctorSession để chống học sinh tự giả mạo violationsCount/integrityScore
    const serverProctorSessions = await prisma.liveProctorSession.findMany({
      where: {
        examId: { in: examIdentifiers },
        studentId: auth.user.id,
        ...(assignedClassroomId ? { classroomId: assignedClassroomId } : {}),
        ...proctorAssignmentFilter,
      },
      select: {
        violationsCount: true,
        integrityScore: true,
        status: true,
        teacherAction: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: "desc" },
      take: 5,
    });

    const reconciledProctoring = reconcileProctoringMetrics({
      clientViolationsCount: violationsCount,
      clientIntegrityScore: integrityScore,
      serverSessions: serverProctorSessions,
    });

    const submissionScopeWhere = buildExamSubmissionScopeWhere({
      examId: exam.id,
      userId: auth.user.id,
      assignmentId: scopedAssignmentId,
    });

    // P0-1 + P0-6 + P1-5: Khóa advisory theo (examId, assignmentId|practice, userId) trong $transaction
    const lockKey = `${exam.id}:${scopedAssignmentId ?? "practice"}:${auth.user.id}`;
    const maxAllowedDurationSeconds = (exam.durationMinutes || 50) * 60 + EXAM_SUBMIT_GRACE_SECONDS;

    const txResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      const activeAttempt = attemptIdParam
        ? await tx.examAttempt.findFirst({
            where: {
              id: attemptIdParam,
              userId: auth.user.id,
              examId: exam.id,
              assignmentId: scopedAssignmentId,
            },
          })
        : await tx.examAttempt.findFirst({
            where: {
              userId: auth.user.id,
              examId: exam.id,
              assignmentId: scopedAssignmentId,
              OR: [
                { status: "IN_PROGRESS" },
                { status: "DISQUALIFIED", submissionId: null },
              ],
            },
            orderBy: { startedAt: "desc" },
          });

      if (!isTeacherOrAdmin && attemptIdParam && !activeAttempt) {
        throw new InvalidAttemptError();
      }

      let serverTimeSpentSeconds = 0;
      let startedAt = now;
      const isAttemptDisqualified = activeAttempt?.status === "DISQUALIFIED";

      if (activeAttempt) {
        if (activeAttempt.status === "SUBMITTED" || activeAttempt.submissionId !== null) {
          throw new AttemptAlreadySubmittedError();
        }

        if (
          !isTeacherOrAdmin &&
          (activeAttempt.status === "EXPIRED" || activeAttempt.status === "WAIVED")
        ) {
          throw new AttemptExpiredError();
        }

        const timing = computeServerAttemptTiming({
          startedAt: activeAttempt.startedAt,
          expiresAt: activeAttempt.expiresAt,
          now,
          graceSeconds: EXAM_SUBMIT_GRACE_SECONDS,
        });

        // P0-1: Commit EXPIRED ra khỏi $transaction trước khi trả 403 (KHÔNG throw để tránh Postgres rollback)
        if (!isTeacherOrAdmin && activeAttempt.status === "IN_PROGRESS" && timing.isBeyondGrace) {
          await tx.examAttempt.update({
            where: { id: activeAttempt.id },
            data: { status: "EXPIRED" },
          });
          return { expired: true as const };
        }

        startedAt = activeAttempt.startedAt;
        serverTimeSpentSeconds = Math.min(timing.elapsedSeconds, maxAllowedDurationSeconds);
      }

      const existingCount = await tx.examSubmission.count({
        where: submissionScopeWhere,
      });

      const expiredAttemptsCount =
        !isTeacherOrAdmin &&
        targetAssignment &&
        targetAssignment.maxAttempts > 0 &&
        typeof tx.examAttempt.count === "function"
          ? await tx.examAttempt.count({
              where: {
                examId: exam.id,
                userId: auth.user.id,
                assignmentId: scopedAssignmentId,
                status: "EXPIRED",
              },
            })
          : 0;

      if (
        !isTeacherOrAdmin &&
        targetAssignment &&
        targetAssignment.maxAttempts > 0 &&
        countConsumedClassroomAttempts(existingCount, expiredAttemptsCount) >=
          targetAssignment.maxAttempts
      ) {
        throw new MaxAttemptsReachedError(targetAssignment.maxAttempts);
      }

      if (!isTeacherOrAdmin && !activeAttempt) {
        throw new AttemptRequiredError();
      }

      const {
        canonicalAnswers: canonicalizedAnswers,
        answersJson: canonicalAnswersJson,
        wasShuffled: attemptWasShuffled,
        shuffleConfig: attemptShuffleConfig,
      } = prepareCanonicalAnswersForAttempt(exam.questions, answers, activeAttempt);

      // Chấm điểm chuẩn THPT 2025 trên bài làm đã quy chiếu về thứ tự gốc (canonical)
      const gradingResult = gradeFullExam(exam.questions, canonicalizedAnswers);

      const submissionData = buildSubmissionData({
        examId: exam.id,
        userId: auth.user.id,
        classroomId: assignedClassroomId,
        assignmentId: scopedAssignmentId,
        startedAt,
        answersJson: canonicalAnswersJson,
        rawGradingResult: gradingResult,
        timeSpentSeconds: serverTimeSpentSeconds,
        violationsCount: reconciledProctoring.violationsCount,
        integrityScore: reconciledProctoring.integrityScore,
        proctoringLogJson: boundedProctoringLogJson,
      });

      const created = await tx.examSubmission.create({ data: submissionData });

      if (activeAttempt) {
        await tx.examAttempt.update({
          where: { id: activeAttempt.id },
          data: {
            status: isAttemptDisqualified ? "DISQUALIFIED" : "SUBMITTED",
            submittedAt: now,
            submissionId: created.id,
          },
        });
      }

      // P1-5: Đóng sạch mọi ExamAttempt IN_PROGRESS mồ côi khác trong cùng phạm vi
      if (typeof tx.examAttempt.updateMany === "function") {
        await tx.examAttempt.updateMany({
          where: {
            examId: exam.id,
            userId: auth.user.id,
            assignmentId: scopedAssignmentId,
            status: "IN_PROGRESS",
            ...(activeAttempt ? { id: { not: activeAttempt.id } } : {}),
          },
          data: {
            status: "WAIVED",
          },
        });
      }

      return {
        expired: false as const,
        submission: created,
        pastSubmissionsCount: existingCount,
        pastExpiredAttemptsCount: expiredAttemptsCount,
        attemptStartedAt: startedAt,
        hadActiveAttempt: Boolean(activeAttempt),
        isAttemptDisqualified,
        rawGradingResult: gradingResult,
        canonicalAnswers: canonicalizedAnswers,
        wasShuffled: attemptWasShuffled,
        shuffleConfig: attemptShuffleConfig,
      };
    });

    if (txResult.expired) {
      return NextResponse.json(
        {
          ok: false,
          code: "EXAM_ATTEMPT_EXPIRED",
          error: "Thời gian làm bài thi đã hết quá thời hạn ân hạn nộp bài.",
        },
        { status: 403 }
      );
    }

    const {
      submission,
      pastSubmissionsCount,
      pastExpiredAttemptsCount,
      attemptStartedAt,
      hadActiveAttempt,
      isAttemptDisqualified,
      rawGradingResult,
      canonicalAnswers,
      wasShuffled,
      shuffleConfig,
    } = txResult;

    // P0-3: Cập nhật trạng thái phiên giám sát trực tiếp & thu hồi sạch ảnh Blob
    // (KHÔNG lọc theo createdAt vì 1 row LiveProctorSession được tái sử dụng qua nhiều đề thi;
    // vẫn xóa ảnh Blob và tắt cameraActive kể cả với phiên DISQUALIFIED nhưng giữ nguyên status DISQUALIFIED)
    const proctorScopeWhere = {
      examId: { in: examIdentifiers },
      studentId: auth.user.id,
      ...(assignedClassroomId ? { classroomId: assignedClassroomId } : {}),
      ...proctorAssignmentFilter,
    };

    try {
      const matchedProctorRows = await prisma.liveProctorSession.findMany({
        where: proctorScopeWhere,
        select: { id: true, status: true, latestSnapshot: true, cameraActive: true },
      });

      if (matchedProctorRows.length > 0) {
        const snapshotUrls = matchedProctorRows
          .map((row) => row.latestSnapshot)
          .filter((u): u is string => typeof u === "string" && u.length > 0);

        const nonTerminalIds = matchedProctorRows
          .filter((row) => row.status !== "SUBMITTED" && row.status !== "DISQUALIFIED")
          .map((row) => row.id);

        if (nonTerminalIds.length > 0) {
          await prisma.liveProctorSession.updateMany({
            where: {
              id: { in: nonTerminalIds },
              status: { notIn: ["SUBMITTED", "DISQUALIFIED"] },
            },
            data: {
              status: "SUBMITTED",
              cameraActive: false,
              latestSnapshot: null,
              teacherAction: null,
              teacherMessage: null,
            },
          });
        }

        const terminalWithMediaIds = matchedProctorRows
          .filter(
            (row) =>
              (row.status === "DISQUALIFIED" || row.status === "SUBMITTED") &&
              (row.cameraActive || Boolean(row.latestSnapshot))
          )
          .map((row) => row.id);

        if (terminalWithMediaIds.length > 0) {
          await prisma.liveProctorSession.updateMany({
            where: {
              id: { in: terminalWithMediaIds },
            },
            data: {
              cameraActive: false,
              latestSnapshot: null,
            },
          });
        }

        if (snapshotUrls.length > 0) {
          scheduleBackgroundTask(() => deleteProctorSnapshots(snapshotUrls));
        }
      }
    } catch (e) {
      logStructuredEvent("error", "student_exam_submit_proctor_session_update_failed", {
        error: e instanceof Error ? e.message : String(e),
      });
    }

    const currentWindowStartMs = attemptStartedAt.getTime() - 60_000;
    const hasDisqualifiedSession = hadActiveAttempt
      ? serverProctorSessions.some(
          (s) =>
            (s.status === "DISQUALIFIED" || s.teacherAction === "FORCE_SUBMIT") &&
            (s.updatedAt.getTime() >= currentWindowStartMs ||
              s.createdAt.getTime() >= currentWindowStartMs)
        )
      : Boolean(
          serverProctorSessions[0] &&
            (serverProctorSessions[0].status === "DISQUALIFIED" ||
              serverProctorSessions[0].teacherAction === "FORCE_SUBMIT")
        );
    const isDisqualified = isAttemptDisqualified || hasDisqualifiedSession;

    // P2-2: Chống farm nộp trắng 0 câu nhận 50 XP nền
    const submittedAnswerCount = countSubmittedExamAnswers(canonicalAnswers);
    const examXpAmount =
      submittedAnswerCount === 0 ? 0 : calculateExamSubmitXp(rawGradingResult.totalScore);

    let xpAwarded = 0;
    if (!isDisqualified && examXpAmount > 0) {
      try {
        const xpResult = await awardStudentXp({
          userId: auth.user.id,
          sourceType: "EXAM_SUBMIT",
          sourceKey: `exam:${submission.id}`,
          amount: examXpAmount,
          metadata: {
            examId: exam.id,
            submissionId: submission.id,
            totalScore: rawGradingResult.totalScore,
          },
          now,
        });
        xpAwarded = xpResult.awarded;
      } catch (xpError) {
        logStructuredEvent("error", "student_exam_submit_xp_award_failed", {
          submissionId: submission.id,
          error: xpError instanceof Error ? xpError.message : String(xpError),
        });
      }
    }

    const canViewAnswers = computeCanViewExamAnswers({
      role: auth.user.role,
      userId: auth.user.id,
      examCreatedById: exam.createdById,
      isRetakeMode: false,
      hasSubmitted: true,
      showAnswerAfterSubmit,
    });

    if (auth.user.role === "STUDENT" && canViewAnswers && showAnswerAfterSubmit && !isDisqualified) {
      try {
        await recordExamSubmissionMistakes({
          userId: auth.user.id,
          examId: exam.id,
          questions: exam.questions,
          gradingResult: rawGradingResult,
          canViewAnswers,
          showAnswerAfterSubmit,
          isDisqualified,
          now,
        });
      } catch (mistakeError) {
        logStructuredEvent("error", "student_exam_submit_mistake_sync_failed", {
          submissionId: submission.id,
          error: mistakeError instanceof Error ? mistakeError.message : String(mistakeError),
        });
      }
    }

    const sanitizedGradingResult = canViewAnswers
      ? rawGradingResult
      : sanitizeGradingResultForHiddenAnswers(rawGradingResult);

    // P0-2: Khi ẩn đáp án trên đề trộn, giữ nguyên key theo thứ tự hiển thị trộn & không trả canonicalAnswers
    const responseGradingResult =
      !canViewAnswers && wasShuffled
        ? remapSanitizedGradingToShuffledView(
            exam.questions,
            sanitizedGradingResult,
            shuffleConfig
          )
        : sanitizedGradingResult;

    const newAttemptsCount = pastSubmissionsCount + 1;
    const newConsumedAttempts = countConsumedClassroomAttempts(
      newAttemptsCount,
      pastExpiredAttemptsCount
    );
    const { maxAttempts, canRetake, remainingAttempts } = computePostSubmitMeta({
      isTeacherOrAdmin,
      targetAssignment,
      newConsumedAttempts,
      now,
    });

    return NextResponse.json({
      ok: true,
      submissionId: submission.id,
      gradingResult: responseGradingResult,
      canonicalAnswers: canViewAnswers ? canonicalAnswers : null,
      wasShuffled,
      submittedAt: submission.submittedAt,
      canViewAnswers,
      showAnswerAfterSubmit,
      attemptsCount: newAttemptsCount,
      maxAttempts,
      canRetake,
      remainingAttempts,
      xpAwarded,
    });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return NextResponse.json(
        {
          ok: false,
          code: "PAYLOAD_TOO_LARGE",
          error: "Dữ liệu bài làm vượt quá giới hạn dung lượng cho phép (64KB).",
        },
        { status: 413 }
      );
    }

    if (error instanceof InvalidAttemptError) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_EXAM_ATTEMPT",
          error: "Mã lượt làm bài thi không hợp lệ hoặc không thuộc phiên thi của bạn.",
        },
        { status: 400 }
      );
    }

    if (error instanceof AttemptRequiredError) {
      return NextResponse.json(
        {
          ok: false,
          code: "EXAM_ATTEMPT_REQUIRED",
          error: "Bạn cần mở đề thi hợp lệ trước khi nộp bài.",
        },
        { status: 403 }
      );
    }

    if (error instanceof MaxAttemptsReachedError) {
      return NextResponse.json(
        {
          ok: false,
          code: "MAX_ATTEMPTS_REACHED",
          error: `Bạn đã sử dụng hết số lần làm bài cho phép (${error.maxAttempts} lần) của bài kiểm tra này.`,
        },
        { status: 403 }
      );
    }

    if (error instanceof AttemptExpiredError) {
      return NextResponse.json(
        {
          ok: false,
          code: "EXAM_ATTEMPT_EXPIRED",
          error: "Thời gian làm bài thi đã hết quá thời hạn ân hạn nộp bài.",
        },
        { status: 403 }
      );
    }

    if (error instanceof AttemptAlreadySubmittedError) {
      return NextResponse.json(
        {
          ok: false,
          code: "EXAM_ATTEMPT_ALREADY_SUBMITTED",
          error: "Lượt làm bài này đã được nộp trước đó.",
        },
        { status: 409 }
      );
    }

    scheduleBackgroundTask(() =>
      captureServerException(error, { route: "POST /api/student/exams/[id]/submit" })
    );
    return NextResponse.json(
      { ok: false, error: "Không thể xử lý bài nộp lúc này. Vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
