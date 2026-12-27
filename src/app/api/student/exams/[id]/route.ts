import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { captureServerException, logStructuredEvent } from "@/lib/observability";
import { scheduleBackgroundTask } from "@/lib/background";
import {
  gradeFullExam,
  sanitizeGradingResultForHiddenAnswers,
  type QuestionGradingInput,
} from "@/lib/exam-grading";
import {
  buildShuffledExamView,
  mapCanonicalAnswersToShuffledView,
  remapSanitizedGradingToShuffledView,
  type ExamShuffleConfig,
} from "@/lib/exam-shuffle";
import {
  buildExamSubmissionScopeWhere,
  computeCanViewExamAnswers,
  countConsumedClassroomAttempts,
  getOrCreateExamAttempt,
  resolveStudentExamAccess,
} from "@/lib/student-exam-access";

export const dynamic = "force-dynamic";

interface RawExamQuestion extends QuestionGradingInput {
  examId: string | null;
  topicId: string | null;
  optionsJson: string | null;
  createdAt: Date;
}

function parseJsonSafe(raw: string | null, event: string, questionId: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (parseErr) {
    logStructuredEvent("warn", event, {
      questionId,
      error: parseErr instanceof Error ? parseErr.message : String(parseErr),
    });
    return null;
  }
}

function formatExamQuestionsForViewer(
  questions: RawExamQuestion[],
  canViewAnswers: boolean
) {
  return questions.map((q) => {
    const options = parseJsonSafe(
      q.optionsJson,
      "student_exam_question_options_parse_failed",
      q.id
    );
    const rawStatements = parseJsonSafe(
      q.statementsJson ?? null,
      "student_exam_question_statements_parse_failed",
      q.id
    );

    let statements: unknown = null;
    if (Array.isArray(rawStatements)) {
      statements = canViewAnswers
        ? rawStatements
        : rawStatements.map((s) => {
            const item = s as { key?: unknown; text?: unknown };
            return { key: item.key, text: item.text };
          });
    }

    if (canViewAnswers) {
      return { ...q, options, statements };
    }

    return {
      id: q.id,
      examId: q.examId,
      topicId: q.topicId,
      type: q.type,
      partNumber: q.partNumber,
      orderIndex: q.orderIndex,
      cognitiveLevel: q.cognitiveLevel,
      stem: q.stem,
      options,
      statements,
      shortAnswerUnit: q.shortAnswerUnit,
      shortAnswerTolerance: null,
      correctOption: null,
      shortAnswerValue: null,
      explanation: "",
      conservationMethod: null,
      commonMisconception: null,
      createdAt: q.createdAt,
    };
  });
}

function hydrateLatestSubmission(
  questions: RawExamQuestion[],
  latestSubmissionRaw: {
    id: string;
    answersJson: string;
    submittedAt: Date;
    timeSpentSeconds: number;
    violationsCount: number;
    integrityScore: number;
  },
  canViewAnswers: boolean,
  reviewShuffleConfig?: ExamShuffleConfig | null
) {
  let parsedAnswers: {
    part1?: Record<string, string>;
    part2?: Record<string, Record<string, boolean | null | undefined>>;
    part3?: Record<string, string | number>;
  } = {};

  try {
    const rawAns: unknown = JSON.parse(latestSubmissionRaw.answersJson || "{}");
    if (rawAns && typeof rawAns === "object") {
      parsedAnswers = rawAns as typeof parsedAnswers;
    }
  } catch (parseErr) {
    logStructuredEvent("warn", "student_exam_latest_submission_answers_parse_failed", {
      submissionId: latestSubmissionRaw.id,
      error: parseErr instanceof Error ? parseErr.message : String(parseErr),
    });
  }

  const rawGrading = gradeFullExam(questions, parsedAnswers);
  const baseGrading = canViewAnswers
    ? rawGrading
    : sanitizeGradingResultForHiddenAnswers(rawGrading);

  const shouldRemapReview = Boolean(
    !canViewAnswers &&
      reviewShuffleConfig?.seed &&
      (reviewShuffleConfig.shuffleQuestions || reviewShuffleConfig.shuffleOptions)
  );

  const displayAnswers = shouldRemapReview
    ? mapCanonicalAnswersToShuffledView(questions, parsedAnswers, reviewShuffleConfig!)
    : parsedAnswers;

  const hydratedGrading = shouldRemapReview
    ? remapSanitizedGradingToShuffledView(questions, baseGrading, reviewShuffleConfig!)
    : baseGrading;

  return {
    id: latestSubmissionRaw.id,
    submittedAt: latestSubmissionRaw.submittedAt,
    timeSpentSeconds: latestSubmissionRaw.timeSpentSeconds,
    violationsCount: latestSubmissionRaw.violationsCount,
    integrityScore: latestSubmissionRaw.integrityScore,
    answers: {
      part1: displayAnswers.part1 || {},
      part2: displayAnswers.part2 || {},
      part3: Object.fromEntries(
        Object.entries(displayAnswers.part3 || {}).map(([k, v]) => [k, v ?? ""])
      ),
    },
    gradingResult: hydratedGrading,
  };
}

function computeAttemptMeta(params: {
  role: string;
  assignmentInfo: {
    maxAttempts: number;
    allowLateSubmission: boolean;
    dueDate: Date;
  } | null;
  attemptsCount: number;
  expiredAttemptsCount: number;
  now: Date;
}) {
  const { role, assignmentInfo, attemptsCount, expiredAttemptsCount, now } = params;
  const isTeacherOrAdmin = role === "TEACHER" || role === "ADMIN";
  const maxAttempts = assignmentInfo ? (assignmentInfo.maxAttempts ?? 1) : 0;
  const consumedAttempts =
    !isTeacherOrAdmin && maxAttempts > 0
      ? countConsumedClassroomAttempts(attemptsCount, expiredAttemptsCount)
      : attemptsCount;
  const isOverdueLocked = Boolean(
    !isTeacherOrAdmin &&
      assignmentInfo &&
      assignmentInfo.allowLateSubmission === false &&
      now > assignmentInfo.dueDate
  );
  const canRetake =
    !isOverdueLocked && (!assignmentInfo || maxAttempts === 0 || consumedAttempts < maxAttempts);
  const remainingAttempts =
    !assignmentInfo || maxAttempts === 0 ? null : Math.max(0, maxAttempts - consumedAttempts);

  return { maxAttempts, consumedAttempts, isOverdueLocked, canRetake, remainingAttempts };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    const mode = req.nextUrl.searchParams.get("mode")?.trim() || null;
    const classroomParam =
      req.nextUrl.searchParams.get("classroomId")?.trim() ||
      req.nextUrl.searchParams.get("class")?.trim() ||
      null;
    const assignmentIdParam = req.nextUrl.searchParams.get("assignmentId")?.trim() || null;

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
        { ok: false, error: "Không tìm thấy đề thi hoặc đề thi chưa được xuất bản." },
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
      enforceDueDate: false,
    });
    if (!access.ok) {
      return access.response;
    }

    const { assignedClassroomId, assignmentInfo, showAnswerAfterSubmit } = access;
    const scopedAssignmentId = assignmentInfo?.id ?? null;
    const submissionScopeWhere = buildExamSubmissionScopeWhere({
      examId: exam.id,
      userId: auth.user.id,
      assignmentId: scopedAssignmentId,
    });

    const [attemptsCount, expiredAttemptsCount, latestSubmissionRaw] = await Promise.all([
      prisma.examSubmission.count({
        where: submissionScopeWhere,
      }),
      typeof prisma.examAttempt.count === "function"
        ? prisma.examAttempt.count({
            where: {
              examId: exam.id,
              userId: auth.user.id,
              assignmentId: scopedAssignmentId,
              OR: [
                { status: "EXPIRED" },
                { status: "IN_PROGRESS", expiresAt: { lte: now } },
              ],
            },
          })
        : Promise.resolve(0),
      prisma.examSubmission.findFirst({
        where: submissionScopeWhere,
        orderBy: { submittedAt: "desc" },
      }),
    ]);

    const isTeacherOrAdmin = auth.user.role === "TEACHER" || auth.user.role === "ADMIN";
    const initialAttemptMeta = computeAttemptMeta({
      role: auth.user.role,
      assignmentInfo,
      attemptsCount,
      expiredAttemptsCount,
      now,
    });
    const { maxAttempts, consumedAttempts, isOverdueLocked } = initialAttemptMeta;
    let { canRetake, remainingAttempts } = initialAttemptMeta;
    const isRetakeMode = mode === "retake";

    const wantsToTakeExam =
      !isOverdueLocked &&
      ((!latestSubmissionRaw && (maxAttempts === 0 || consumedAttempts < maxAttempts)) ||
        (isRetakeMode && canRetake));

    const canViewAnswers = computeCanViewExamAnswers({
      role: auth.user.role,
      userId: auth.user.id,
      examCreatedById: exam.createdById,
      isRetakeMode,
      hasSubmitted: attemptsCount > 0,
      showAnswerAfterSubmit,
    });

    const attempt = wantsToTakeExam
      ? await getOrCreateExamAttempt({
          examId: exam.id,
          userId: auth.user.id,
          classroomId: assignedClassroomId,
          assignmentId: scopedAssignmentId,
          durationMinutes: exam.durationMinutes,
          maxAttempts: !isTeacherOrAdmin && assignmentInfo ? maxAttempts : 0,
          shuffleQuestions: !canViewAnswers && Boolean(assignmentInfo?.shuffleQuestions),
          shuffleOptions: !canViewAnswers && Boolean(assignmentInfo?.shuffleOptions),
          now,
        })
      : null;

    if (wantsToTakeExam && !attempt) {
      canRetake = false;
      remainingAttempts = 0;
    }

    const isTakingExam = Boolean(wantsToTakeExam && attempt);

    const submittedAttemptForReview =
      !isTakingExam && !isRetakeMode && !canViewAnswers && latestSubmissionRaw
        ? await prisma.examAttempt.findUnique({
            where: { submissionId: latestSubmissionRaw.id },
            select: {
              shuffleSeed: true,
              shuffleQuestions: true,
              shuffleOptions: true,
            },
          })
        : null;

    const reviewShuffleConfig: ExamShuffleConfig | null =
      submittedAttemptForReview?.shuffleSeed &&
      (submittedAttemptForReview.shuffleQuestions || submittedAttemptForReview.shuffleOptions)
        ? {
            seed: submittedAttemptForReview.shuffleSeed,
            shuffleQuestions: Boolean(submittedAttemptForReview.shuffleQuestions),
            shuffleOptions: Boolean(submittedAttemptForReview.shuffleOptions),
          }
        : null;

    const formattedQuestions = formatExamQuestionsForViewer(exam.questions, canViewAnswers);
    const shouldApplyActiveShuffle = Boolean(
      isTakingExam &&
        attempt?.shuffleSeed &&
        (attempt.shuffleQuestions || attempt.shuffleOptions) &&
        !canViewAnswers
    );

    const parsedQuestions = shouldApplyActiveShuffle
      ? buildShuffledExamView(formattedQuestions, {
          seed: attempt!.shuffleSeed,
          shuffleQuestions: attempt!.shuffleQuestions,
          shuffleOptions: attempt!.shuffleOptions,
        })
      : reviewShuffleConfig
        ? buildShuffledExamView(formattedQuestions, reviewShuffleConfig)
        : formattedQuestions;

    const latestSubmission =
      !isRetakeMode && latestSubmissionRaw
        ? hydrateLatestSubmission(
            exam.questions,
            latestSubmissionRaw,
            canViewAnswers,
            reviewShuffleConfig
          )
        : null;

    const publicAttempt = attempt
      ? {
          id: attempt.id,
          startedAt: attempt.startedAt,
          expiresAt: attempt.expiresAt,
          remainingSeconds: attempt.remainingSeconds,
          serverNow: attempt.serverNow,
          shuffleQuestions: shouldApplyActiveShuffle && attempt.shuffleQuestions,
          shuffleOptions: shouldApplyActiveShuffle && attempt.shuffleOptions,
        }
      : null;

    return NextResponse.json({
      ok: true,
      exam: {
        id: exam.id,
        code: exam.code,
        title: exam.title,
        description: exam.description,
        grade: exam.grade,
        textbookSeries: exam.textbookSeries,
        durationMinutes: exam.durationMinutes,
        totalScore: exam.totalScore,
        isPublished: exam.isPublished,
        isAiGenerated: exam.isAiGenerated,
        createdById: exam.createdById,
        createdAt: exam.createdAt,
        assignedClassroomId,
        assignmentInfo,
        attemptsCount,
        maxAttempts,
        canRetake,
        remainingAttempts,
        canViewAnswers,
        showAnswerAfterSubmit,
        isOverdueLocked,
        attempt: publicAttempt,
        latestSubmission,
        submissions:
          !isRetakeMode && latestSubmissionRaw
            ? [
                {
                  id: latestSubmissionRaw.id,
                  part1Score: latestSubmissionRaw.part1Score,
                  part2Score: latestSubmissionRaw.part2Score,
                  part3Score: latestSubmissionRaw.part3Score,
                  totalScore: latestSubmissionRaw.totalScore,
                  timeSpentSeconds: latestSubmissionRaw.timeSpentSeconds,
                  violationsCount: latestSubmissionRaw.violationsCount,
                  integrityScore: latestSubmissionRaw.integrityScore,
                  submittedAt: latestSubmissionRaw.submittedAt,
                },
              ]
            : [],
        questions: parsedQuestions,
      },
    });
  } catch (error) {
    scheduleBackgroundTask(() =>
      captureServerException(error, { route: "GET /api/student/exams/[id]" })
    );
    return NextResponse.json(
      { ok: false, error: "Không thể tải nội dung đề thi. Vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
