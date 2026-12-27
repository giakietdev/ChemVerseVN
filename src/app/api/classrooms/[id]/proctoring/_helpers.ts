export function computeNextProctorState(params: {
  existing: {
    status: string;
    teacherAction: string | null;
    examId: string;
    assignmentId?: string | null;
    violationsCount: number;
    integrityScore: number;
  } | null;
  incomingStatus: string;
  incomingExamId: string | undefined;
  incomingAssignmentId?: string | null;
  eventType: string | undefined;
  parsedViolations: number;
  parsedIntegrity: number;
}): {
  status: string;
  isDisqualifiedLocked: boolean;
  shouldClearTeacherAction: boolean;
  isDifferentExam: boolean;
  isFreshExamOrAssignment: boolean;
  isNewAttemptCycle: boolean;
  violationsCount: number;
  integrityScore: number;
} {
  const {
    existing,
    incomingStatus,
    incomingExamId,
    incomingAssignmentId,
    eventType,
    parsedViolations,
    parsedIntegrity,
  } = params;

  if (!existing) {
    return {
      status: incomingStatus,
      isDisqualifiedLocked: false,
      shouldClearTeacherAction: false,
      isDifferentExam: false,
      isFreshExamOrAssignment: false,
      isNewAttemptCycle: false,
      violationsCount: parsedViolations,
      integrityScore: parsedIntegrity,
    };
  }

  const isDifferentExam = Boolean(
    incomingExamId && existing.examId && existing.examId !== incomingExamId
  );
  const isDifferentAssignment = Boolean(
    incomingAssignmentId &&
      existing.assignmentId &&
      existing.assignmentId !== incomingAssignmentId
  );
  const isFreshExamOrAssignment = isDifferentExam || isDifferentAssignment;
  const isRetakeStart =
    existing.status === "SUBMITTED" &&
    (eventType === "SESSION_START" || incomingStatus === "ACTIVE");
  const isNewAttemptCycle = isFreshExamOrAssignment || isRetakeStart;
  const isSessionStart = eventType === "SESSION_START" || isRetakeStart;

  // P0-3 + P1 Anti-Cheat:
  // - Trong cùng 1 bài thi/bài giao, SESSION_START (F5) không bao giờ được gỡ DISQUALIFIED / FORCE_SUBMIT.
  // - Khi chuyển sang đề thi khác hoặc bài giao khác (isFreshExamOrAssignment), mở khóa & reset sạch cho bài mới.
  const isDisqualifiedLocked =
    !isFreshExamOrAssignment &&
    (existing.status === "DISQUALIFIED" || existing.teacherAction === "FORCE_SUBMIT");

  const status = isDisqualifiedLocked ? "DISQUALIFIED" : incomingStatus;
  const shouldClearTeacherAction =
    (isNewAttemptCycle || isSessionStart) && !isDisqualifiedLocked;

  const violationsCount = isNewAttemptCycle
    ? parsedViolations
    : Math.max(existing.violationsCount, parsedViolations);
  const integrityScore = isNewAttemptCycle
    ? parsedIntegrity
    : Math.min(existing.integrityScore, parsedIntegrity);

  return {
    status,
    isDisqualifiedLocked,
    shouldClearTeacherAction,
    isDifferentExam,
    isFreshExamOrAssignment,
    isNewAttemptCycle,
    violationsCount,
    integrityScore,
  };
}
