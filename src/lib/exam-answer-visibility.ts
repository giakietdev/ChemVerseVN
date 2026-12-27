import { prisma } from "@/lib/prisma";

export interface ExamVisibilityExamRow {
  id: string;
  isPublished: boolean;
}

export interface ExamVisibilityAssignmentRow {
  examId: string;
  showAnswerAfterSubmit: boolean;
}

export interface ExamVisibilitySubmissionRow {
  examId: string;
}

/**
 * Pure SSOT helper computing which examIds must have answers/diagnostics blocked for a student:
 * (a) ANY approved classroom assignment for `examId` has `showAnswerAfterSubmit === false`
 *     (blocks even when `exam.isPublished === true` — prevents leaking a PUBLIC exam assigned as a closed test), OR
 * (b) `!exam.isPublished` (or exam missing) AND (no approved assignment with `showAnswerAfterSubmit === true`
 *     OR the student has no `ExamSubmission` for `examId`).
 */
export function computeBlockedAnswerExamIdsFromData(params: {
  examIds: Iterable<string>;
  exams: ExamVisibilityExamRow[];
  approvedAssignments: ExamVisibilityAssignmentRow[];
  submissions: ExamVisibilitySubmissionRow[];
}): Set<string> {
  const uniqueIds = Array.from(
    new Set(
      Array.from(params.examIds).filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    )
  );
  const blocked = new Set<string>();
  if (uniqueIds.length === 0) {
    return blocked;
  }

  const examMap = new Map<string, ExamVisibilityExamRow>();
  for (const exam of params.exams) {
    examMap.set(exam.id, exam);
  }

  const hiddenByAssignment = new Set<string>();
  const allowedByAssignment = new Set<string>();
  for (const assignment of params.approvedAssignments) {
    if (assignment.showAnswerAfterSubmit === false) {
      hiddenByAssignment.add(assignment.examId);
    } else {
      allowedByAssignment.add(assignment.examId);
    }
  }

  const submittedExamIds = new Set<string>();
  for (const sub of params.submissions) {
    submittedExamIds.add(sub.examId);
  }

  for (const examId of uniqueIds) {
    if (hiddenByAssignment.has(examId)) {
      blocked.add(examId);
      continue;
    }

    const exam = examMap.get(examId);
    if (!exam || !exam.isPublished) {
      if (!allowedByAssignment.has(examId) || !submittedExamIds.has(examId)) {
        blocked.add(examId);
      }
    }
  }

  return blocked;
}

/**
 * Returns all `examId`s assigned to any `APPROVED` classroom of `userId` where
 * `showAnswerAfterSubmit === false` — regardless of whether `Exam.isPublished` is true or false.
 */
export async function getHiddenAnswerExamIdsForStudent(
  userId: string
): Promise<Set<string>> {
  const rows = await prisma.classroomAssignment.findMany({
    where: {
      showAnswerAfterSubmit: false,
      classroom: {
        members: {
          some: {
            studentId: userId,
            status: "APPROVED",
          },
        },
      },
    },
    select: { examId: true },
  });

  return new Set(rows.map((row) => row.examId));
}

/**
 * DB-backed SSOT resolver for blocked answer examIds for a student across all surfaces
 * (Mistake Bank, Blitz 60s, Mastery Map, AI Tutor Learning Profile).
 */
export async function resolveBlockedAnswerExamIds(
  userId: string,
  examIds: string[]
): Promise<Set<string>> {
  const uniqueIds = Array.from(
    new Set(
      examIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    )
  );
  if (uniqueIds.length === 0) {
    return new Set<string>();
  }

  const [exams, approvedAssignments, submissions] = await Promise.all([
    prisma.exam.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, isPublished: true },
    }),
    prisma.classroomAssignment.findMany({
      where: {
        examId: { in: uniqueIds },
        classroom: {
          members: {
            some: {
              studentId: userId,
              status: "APPROVED",
            },
          },
        },
      },
      select: { examId: true, showAnswerAfterSubmit: true },
    }),
    prisma.examSubmission.findMany({
      where: {
        userId,
        examId: { in: uniqueIds },
      },
      select: { examId: true },
    }),
  ]);

  return computeBlockedAnswerExamIdsFromData({
    examIds: uniqueIds,
    exams,
    approvedAssignments,
    submissions,
  });
}
