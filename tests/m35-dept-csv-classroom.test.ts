import test from "node:test";
import assert from "node:assert/strict";
import { CSV_UTF8_BOM, escapeCsvCell } from "../src/lib/csv-escape";
import {
  CSV_UTF8_BOM as GRADEBOOK_BOM,
  escapeCsvCell as gradebookEscapeCsvCell,
  filterSubmissionsForAssignment,
  type GradebookSubmissionInput,
} from "../src/lib/classroom-helpers/gradebook";
import {
  buildImportedCredentialsCsv,
  buildSampleRosterCsv,
} from "../src/lib/csv-student-import";
import {
  computeAssignmentAnalytics,
  type ComputeAssignmentAnalyticsInput,
  type Part3ItemAnalytics,
} from "../src/lib/assignment-analytics";

test("P1-3 SSOT CSV — escapeCsvCell neutralizes OWASP formulas including leading whitespace/NBSP/tab", () => {
  assert.equal(GRADEBOOK_BOM, CSV_UTF8_BOM);
  assert.equal(gradebookEscapeCsvCell, escapeCsvCell);

  // Direct formula triggers
  assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(escapeCsvCell("-2+3"), "'-2+3");
  assert.equal(escapeCsvCell("@SUM(1+1)"), "'@SUM(1+1)");
  assert.equal(escapeCsvCell("\t123"), "'\t123");

  // Leading spaces, NBSP (\u00A0), and tab before formula operators
  assert.equal(escapeCsvCell("   =HYPERLINK(\"http://evil\")"), "\"'   =HYPERLINK(\"\"http://evil\"\")\"");
  assert.equal(escapeCsvCell("\u00A0+1+1"), "'\u00A0+1+1");
  assert.equal(escapeCsvCell("\t-10"), "'\t-10");
  assert.equal(escapeCsvCell(" \u00A0@SUM(A1)"), "' \u00A0@SUM(A1)");

  // Safe values remain unmodified
  assert.equal(escapeCsvCell("Nguyễn Văn An"), "Nguyễn Văn An");
  assert.equal(escapeCsvCell("an.nguyen@gmail.com"), "an.nguyen@gmail.com");
  assert.equal(escapeCsvCell("THPT A, B"), "\"THPT A, B\"");
});

test("P1-3 SSOT CSV — buildImportedCredentialsCsv sanitizes email & tempPassword columns", () => {
  const csv = buildImportedCredentialsCsv([
    {
      fullName: " =EVIL_NAME",
      email: "+evil@gmail.com",
      tempPassword: "=CMD('calc')",
      school: "\u00A0-THPT Hack",
    },
  ]);

  assert.ok(csv.startsWith(CSV_UTF8_BOM));
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines.length, 2);
  const dataRow = lines[1];
  assert.ok(dataRow.includes("' =EVIL_NAME"), `Expected sanitized fullName in: ${dataRow}`);
  assert.ok(dataRow.includes("'+evil@gmail.com"), `Expected sanitized email in: ${dataRow}`);
  assert.ok(dataRow.includes("'=CMD('calc')"), `Expected sanitized tempPassword in: ${dataRow}`);
  assert.ok(dataRow.includes("'\u00A0-THPT Hack"), `Expected sanitized school in: ${dataRow}`);

  const sampleCsv = buildSampleRosterCsv();
  assert.ok(sampleCsv.startsWith(CSV_UTF8_BOM));
  assert.ok(sampleCsv.includes("fullName,email,school,phoneNumber,password"));
});

test("P2-3 Legacy Fallback Cutoff — filterSubmissionsForAssignment rejects pre-assignment practice submissions", () => {
  const joinedAtMs = new Date("2026-05-01T00:00:00.000Z").getTime();
  const assignmentCreatedAtMs = new Date("2026-05-10T08:00:00.000Z").getTime();

  const preAssignmentPractice: GradebookSubmissionInput = {
    id: "sub-old-practice",
    userId: "st-1",
    examId: "exam-1",
    assignmentId: null,
    part1Score: 4,
    part2Score: 3,
    part3Score: 1,
    totalScore: 8,
    timeSpentSeconds: 600,
    submittedAt: new Date("2026-05-05T10:00:00.000Z"), // After joinedAt, BEFORE assignmentCreatedAt
  };

  const postAssignmentLegacy: GradebookSubmissionInput = {
    ...preAssignmentPractice,
    id: "sub-after-created",
    totalScore: 9,
    submittedAt: new Date("2026-05-10T09:00:00.000Z"), // After assignmentCreatedAt
  };

  // Non-teacher-owned exam: old practice submission must be rejected
  const nonOwnedFiltered = filterSubmissionsForAssignment([preAssignmentPractice], {
    assignmentId: "asg-1",
    joinedAtMs,
    isTeacherOwnedExam: false,
    assignmentCreatedAtMs,
  });
  assert.equal(nonOwnedFiltered.length, 0);

  // Teacher-owned exam: old practice submission BEFORE assignmentCreatedAtMs must ALSO be rejected
  const teacherOwnedFiltered = filterSubmissionsForAssignment([preAssignmentPractice], {
    assignmentId: "asg-1",
    joinedAtMs,
    isTeacherOwnedExam: true,
    assignmentCreatedAtMs,
  });
  assert.equal(teacherOwnedFiltered.length, 0);

  // Legacy submission AFTER assignmentCreatedAtMs is accepted
  const acceptedLegacy = filterSubmissionsForAssignment(
    [preAssignmentPractice, postAssignmentLegacy],
    {
      assignmentId: "asg-1",
      joinedAtMs,
      isTeacherOwnedExam: true,
      assignmentCreatedAtMs,
    }
  );
  assert.deepEqual(
    acceptedLegacy.map((s) => s.id),
    ["sub-after-created"]
  );

  // Explicit assignmentId always takes precedence
  const explicitSub: GradebookSubmissionInput = {
    ...preAssignmentPractice,
    id: "sub-explicit",
    assignmentId: "asg-1",
  };
  const explicitResult = filterSubmissionsForAssignment(
    [preAssignmentPractice, postAssignmentLegacy, explicitSub],
    {
      assignmentId: "asg-1",
      joinedAtMs,
      isTeacherOwnedExam: false,
      assignmentCreatedAtMs,
    }
  );
  assert.deepEqual(
    explicitResult.map((s) => s.id),
    ["sub-explicit"]
  );
});

test("P1-3 Projector Harassment Filter + Q1-A expiredAttemptsCount in computeAssignmentAnalytics", () => {
  const now = new Date("2026-05-10T10:00:00.000Z");

  const input: ComputeAssignmentAnalyticsInput = {
    now,
    classroom: {
      id: "cls-1",
      name: "Hóa 12A1",
      classCode: "HOA12A",
      grade: 12,
      textbookSeries: "KNTT",
      teacherId: "teacher-1",
    },
    assignment: {
      id: "asg-1",
      title: "Kiểm tra 15 phút",
      startTime: new Date("2026-05-10T08:00:00.000Z"),
      dueDate: new Date("2026-05-11T08:00:00.000Z"),
      createdAt: new Date("2026-05-10T07:55:00.000Z"),
      allowLateSubmission: false,
      showAnswerAfterSubmit: true,
      maxAttempts: 1,
      gradingMethod: "HIGHEST",
    },
    exam: {
      id: "exam-1",
      code: "CHEM-01",
      title: "Đề 15 phút",
      durationMinutes: 15,
      totalScore: 10,
      createdById: "teacher-1",
      questions: [
        {
          id: "q-p3",
          type: "SHORT_ANSWER",
          partNumber: 3,
          orderIndex: 1,
          stem: "Tính khối lượng muối (gam).",
          shortAnswerValue: 12.5,
          shortAnswerTolerance: 0.05,
          shortAnswerUnit: "gam",
          explanation: "m = 12.5g",
        },
      ],
    },
    members: [
      {
        studentId: "st-harass",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-harass", fullName: "Học sinh A", email: "a@gmail.com" },
      },
      {
        studentId: "st-numeric",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-numeric", fullName: "Học sinh B", email: "b@gmail.com" },
      },
      {
        studentId: "st-longnum",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-longnum", fullName: "Học sinh C", email: "c@gmail.com" },
      },
      {
        studentId: "st-expired",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-expired", fullName: "Học sinh D", email: "d@gmail.com" },
      },
    ],
    submissions: [
      {
        id: "sub-1",
        userId: "st-harass",
        examId: "exam-1",
        assignmentId: "asg-1",
        answersJson: JSON.stringify({ part3: { "1": "Chửi bậy lên tivi lớp!" } }),
        part1Score: 0,
        part2Score: 0,
        part3Score: 0,
        totalScore: 0,
        timeSpentSeconds: 120,
        submittedAt: new Date("2026-05-10T08:30:00.000Z"),
      },
      {
        id: "sub-2",
        userId: "st-numeric",
        examId: "exam-1",
        assignmentId: "asg-1",
        answersJson: JSON.stringify({ part3: { "1": "-14,5" } }),
        part1Score: 0,
        part2Score: 0,
        part3Score: 0,
        totalScore: 0,
        timeSpentSeconds: 150,
        submittedAt: new Date("2026-05-10T08:35:00.000Z"),
      },
      {
        id: "sub-3",
        userId: "st-longnum",
        examId: "exam-1",
        assignmentId: "asg-1",
        answersJson: JSON.stringify({ part3: { "1": "1234567890123" } }), // 13 chars > 12
        part1Score: 0,
        part2Score: 0,
        part3Score: 0,
        totalScore: 0,
        timeSpentSeconds: 160,
        submittedAt: new Date("2026-05-10T08:40:00.000Z"),
      },
    ],
    attempts: [
      // Explicitly EXPIRED attempt for st-expired
      {
        id: "att-1",
        userId: "st-expired",
        examId: "exam-1",
        classroomId: "cls-1",
        assignmentId: "asg-1",
        status: "EXPIRED",
        startedAt: new Date("2026-05-10T08:00:00.000Z"),
        expiresAt: new Date("2026-05-10T08:15:00.000Z"),
      },
      // Stale IN_PROGRESS attempt (expiresAt <= now) for st-expired -> counts as expired!
      {
        id: "att-2",
        userId: "st-expired",
        examId: "exam-1",
        classroomId: "cls-1",
        assignmentId: "asg-1",
        status: "IN_PROGRESS",
        startedAt: new Date("2026-05-10T09:00:00.000Z"),
        expiresAt: new Date("2026-05-10T09:15:00.000Z"),
      },
      // WAIVED attempt -> must NOT count as expired
      {
        id: "att-3",
        userId: "st-expired",
        examId: "exam-1",
        classroomId: "cls-1",
        assignmentId: "asg-1",
        status: "WAIVED",
        startedAt: new Date("2026-05-10T08:20:00.000Z"),
        expiresAt: new Date("2026-05-10T08:35:00.000Z"),
      },
      // Different assignment -> must NOT count
      {
        id: "att-other",
        userId: "st-expired",
        examId: "exam-1",
        classroomId: "cls-1",
        assignmentId: "asg-other",
        status: "EXPIRED",
        startedAt: new Date("2026-05-10T08:00:00.000Z"),
        expiresAt: new Date("2026-05-10T08:15:00.000Z"),
      },
      // Active IN_PROGRESS attempt for st-numeric -> must NOT count as expired
      {
        id: "att-active",
        userId: "st-numeric",
        examId: "exam-1",
        classroomId: "cls-1",
        assignmentId: "asg-1",
        status: "IN_PROGRESS",
        startedAt: new Date("2026-05-10T09:55:00.000Z"),
        expiresAt: new Date("2026-05-10T10:10:00.000Z"),
      },
    ],
  };

  const result = computeAssignmentAnalytics(input);
  const part3 = result.items[0] as Part3ItemAnalytics;

  // All 3 submitted answers are wrong, but ONLY the valid short numeric "-14,5" enters topWrongAnswers
  assert.equal(part3.wrongCount, 3);
  assert.deepEqual(part3.topWrongAnswers, [{ value: "-14,5", count: 1 }]);

  const expiredStudent = result.students.find((s) => s.studentId === "st-expired");
  assert.ok(expiredStudent);
  assert.equal(expiredStudent.status, "NOT_STARTED");
  assert.equal(expiredStudent.expiredAttemptsCount, 2);

  const numericStudent = result.students.find((s) => s.studentId === "st-numeric");
  assert.ok(numericStudent);
  assert.equal(numericStudent.expiredAttemptsCount, 0);
});
