import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAssignmentScoresCsv,
  computeAssignmentAnalytics,
  type ComputeAssignmentAnalyticsInput,
  type Part1ItemAnalytics,
  type Part2ItemAnalytics,
  type Part3ItemAnalytics,
} from "../src/lib/assignment-analytics";
import {
  buildClassroomGradebookCsv,
  CSV_UTF8_BOM,
  escapeCsvCell,
} from "../src/lib/classroom-helpers/gradebook";

function buildBaseFixture(
  overrides?: Partial<ComputeAssignmentAnalyticsInput>
): ComputeAssignmentAnalyticsInput {
  const now = new Date("2026-05-10T10:00:00.000Z");

  return {
    now,
    classroom: {
      id: "cls-1",
      name: "Hóa 12A1",
      classCode: "CHEM12",
      grade: 12,
      textbookSeries: "KNTT",
      teacherId: "teacher-1",
    },
    assignment: {
      id: "asg-1",
      title: "Kiểm tra Ester - Lipid",
      instructions: "Làm bài nghiêm túc",
      startTime: new Date("2026-05-09T00:00:00.000Z"),
      dueDate: new Date("2026-05-12T23:59:59.000Z"),
      allowLateSubmission: true,
      showAnswerAfterSubmit: true,
      maxAttempts: 3,
      gradingMethod: "HIGHEST",
    },
    exam: {
      id: "exam-1",
      code: "THPT2025-HOA-001",
      title: "Đề kiểm tra chương 1 Hóa 12",
      durationMinutes: 50,
      totalScore: 10,
      createdById: "teacher-1",
      questions: [
        {
          id: "q1",
          type: "MULTIPLE_CHOICE",
          partNumber: 1,
          orderIndex: 1,
          cognitiveLevel: "NHAN_BIET",
          stem: "Chất nào sau đây là ester?",
          optionsJson: JSON.stringify({
            A: "\\ce{CH3COOC2H5}",
            B: "\\ce{CH3COOH}",
            C: "\\ce{C2H5OH}",
            D: "\\ce{CH3CHO}",
          }),
          correctOption: "A",
          explanation: "Ethyl acetate là ester đơn chức.",
          conservationMethod: "Nhận diện nhóm chức -COO-",
          commonMisconception: "Nhầm carboxylic acid với ester",
        },
        {
          id: "q2",
          type: "TRUE_FALSE_GROUP",
          partNumber: 2,
          orderIndex: 19,
          cognitiveLevel: "THONG_HIEU",
          stem: "Cho phản ứng xà phòng hóa ethyl acetate bằng NaOH.",
          statementsJson: JSON.stringify([
            { key: "a", text: "Phản ứng xảy ra một chiều.", isTrue: true, trapExplanation: "Thủy phân trong môi trường kiềm là một chiều." },
            { key: "b", text: "Thu được muối sodium acetate.", isTrue: true, trapExplanation: "Sản phẩm gồm CH3COONa và C2H5OH." },
            { key: "c", text: "Phản ứng không cần đun nóng.", isTrue: false, trapExplanation: "Cần đun nóng để tăng tốc độ phản ứng." },
            { key: "d", text: "Sản phẩm hữu cơ duy nhất là ethanol.", isTrue: false, trapExplanation: "Còn tạo muối CH3COONa." },
          ]),
          explanation: "Phản ứng xà phòng hóa xảy ra một chiều khi đun nóng.",
          conservationMethod: "Bảo toàn khối lượng",
          commonMisconception: "Nhầm phản ứng thuận nghịch với một chiều",
        },
        {
          id: "q3",
          type: "SHORT_ANSWER",
          partNumber: 3,
          orderIndex: 23,
          cognitiveLevel: "VAN_DUNG",
          stem: "Tính khối lượng muối thu được (gam).",
          shortAnswerValue: 12.5,
          shortAnswerTolerance: 0.05,
          shortAnswerUnit: "gam",
          explanation: "m = n * M = 12.5 gam.",
          conservationMethod: "Bảo toàn khối lượng",
          commonMisconception: "Quên nhân hệ số tỉ lệ mol",
        },
      ],
    },
    members: [
      {
        studentId: "st-1",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-1", fullName: "Nguyễn Văn An", email: "an@gmail.com", grade: 12 },
      },
      {
        studentId: "st-2",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-2", fullName: "Trần Thị Bình", email: "binh@gmail.com", grade: 12 },
      },
      {
        studentId: "st-3",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-3", fullName: "Lê Minh Châu", email: "chau@gmail.com", grade: 12 },
      },
      {
        studentId: "st-4",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-4", fullName: "Phạm Quốc Dũng", email: "dung@gmail.com", grade: 12 },
      },
      {
        studentId: "st-5",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-5", fullName: "Hoàng Gia Em", email: "em@gmail.com", grade: 12 },
      },
      {
        studentId: "st-6",
        joinedAt: new Date("2026-05-01T00:00:00.000Z"),
        student: { id: "st-6", fullName: "Vũ Hải Phong", email: "phong@gmail.com", grade: 12 },
      },
    ],
    submissions: [
      // st-1: Giỏi (8.5) — đúng cả 3 câu (Part 3 dùng dấu phẩy "12,53" trong dung sai ±0.05)
      {
        id: "sub-1",
        userId: "st-1",
        examId: "exam-1",
        assignmentId: "asg-1",
        part1Score: 4.0,
        part2Score: 3.0,
        part3Score: 1.5,
        totalScore: 8.5,
        timeSpentSeconds: 1200,
        integrityScore: 100,
        violationsCount: 0,
        submittedAt: new Date("2026-05-10T08:00:00.000Z"),
        answersJson: JSON.stringify({
          part1: { "1": "A" },
          part2: { "19": { a: true, b: true, c: false, d: false } },
          part3: { "23": "12,53" },
        }),
      },
      // st-2: Khá (7.0) — Part 1 chọn sai B, Part 2 sai b & bỏ trống d, Part 3 điền sai "14.2"
      {
        id: "sub-2",
        userId: "st-2",
        examId: "exam-1",
        assignmentId: "asg-1",
        part1Score: 3.0,
        part2Score: 3.0,
        part3Score: 1.0,
        totalScore: 7.0,
        timeSpentSeconds: 1500,
        integrityScore: 85,
        violationsCount: 1,
        submittedAt: new Date("2026-05-10T08:30:00.000Z"),
        answersJson: JSON.stringify({
          part1: { "1": "B" },
          part2: { "19": { a: true, b: false, c: false } },
          part3: { "23": "14.2" },
        }),
      },
      // st-3: Trung bình (5.5) — Part 1 bỏ trống, Part 2 đúng a/b/c sai d, Part 3 điền sai "14.2"
      {
        id: "sub-3",
        userId: "st-3",
        examId: "exam-1",
        assignmentId: "asg-1",
        part1Score: 2.5,
        part2Score: 2.0,
        part3Score: 1.0,
        totalScore: 5.5,
        timeSpentSeconds: 1800,
        integrityScore: 95,
        violationsCount: 0,
        submittedAt: new Date("2026-05-10T09:00:00.000Z"),
        answersJson: JSON.stringify({
          part1: {},
          part2: { "19": { a: true, b: true, c: false, d: true } },
          part3: { "23": "14.2" },
        }),
      },
      // st-4: Yếu (4.0) — Part 1 sai C, Part 2 bỏ trống toàn bộ, Part 3 bỏ trống
      {
        id: "sub-4",
        userId: "st-4",
        examId: "exam-1",
        assignmentId: "asg-1",
        part1Score: 2.0,
        part2Score: 1.5,
        part3Score: 0.5,
        totalScore: 4.0,
        timeSpentSeconds: 900,
        integrityScore: 60,
        violationsCount: 3,
        submittedAt: new Date("2026-05-10T09:15:00.000Z"),
        answersJson: JSON.stringify({
          part1: { "1": "C" },
          part2: {},
          part3: { "23": "   " },
        }),
      },
    ],
    attempts: [
      // st-5: active IN_PROGRESS (expiresAt > now)
      {
        id: "att-5",
        userId: "st-5",
        examId: "exam-1",
        classroomId: "cls-1",
        assignmentId: "asg-1",
        status: "IN_PROGRESS",
        startedAt: new Date("2026-05-10T09:40:00.000Z"),
        expiresAt: new Date("2026-05-10T10:30:00.000Z"),
      },
      // st-6: expired IN_PROGRESS attempt (expiresAt <= now) => MUST be NOT_STARTED
      {
        id: "att-6",
        userId: "st-6",
        examId: "exam-1",
        classroomId: "cls-1",
        assignmentId: "asg-1",
        status: "IN_PROGRESS",
        startedAt: new Date("2026-05-10T08:00:00.000Z"),
        expiresAt: new Date("2026-05-10T09:00:00.000Z"),
      },
    ],
    ...overrides,
  };
}

test("computeAssignmentAnalytics classifies SUBMITTED / IN_PROGRESS / NOT_STARTED and 4-tier score distribution", () => {
  const result = computeAssignmentAnalytics(buildBaseFixture());

  assert.equal(result.summary.totalMembers, 6);
  assert.equal(result.summary.submittedCount, 4);
  assert.equal(result.summary.inProgressCount, 1);
  assert.equal(result.summary.notStartedCount, 1);
  assert.equal(result.summary.completionRate, 67);

  // Scores: [8.5, 7.0, 5.5, 4.0] => avg 6.25, median (5.5+7.0)/2 = 6.25, high 8.5, low 4.0
  assert.equal(result.summary.avgScore, 6.25);
  assert.equal(result.summary.medianScore, 6.25);
  assert.equal(result.summary.highestScore, 8.5);
  assert.equal(result.summary.lowestScore, 4.0);

  // 4-tier distribution: 1 each = 25%
  assert.equal(result.summary.scoreDistribution.gioi.count, 1);
  assert.equal(result.summary.scoreDistribution.gioi.pct, 25);
  assert.equal(result.summary.scoreDistribution.kha.count, 1);
  assert.equal(result.summary.scoreDistribution.trungBinh.count, 1);
  assert.equal(result.summary.scoreDistribution.yeu.count, 1);

  const st5 = result.students.find((s) => s.studentId === "st-5");
  const st6 = result.students.find((s) => s.studentId === "st-6");
  assert.equal(st5?.status, "IN_PROGRESS");
  assert.equal(st6?.status, "NOT_STARTED");
});

test("computeAssignmentAnalytics calculates all 3 Parts honestly with blank answers counted toward errorRate", () => {
  const result = computeAssignmentAnalytics(buildBaseFixture());
  assert.equal(result.items.length, 3);

  // Part I: 1 A (correct), 1 B, 1 C, 1 BLANK => 1/4 correct, 3/4 errorRate = 75%
  const p1 = result.items[0] as Part1ItemAnalytics;
  assert.equal(p1.type, "MULTIPLE_CHOICE");
  assert.equal(p1.optionDistribution.A.count, 1);
  assert.equal(p1.optionDistribution.B.count, 1);
  assert.equal(p1.optionDistribution.C.count, 1);
  assert.equal(p1.optionDistribution.D.count, 0);
  assert.equal(p1.optionDistribution.BLANK.count, 1);
  assert.equal(p1.correctCount, 1);
  assert.equal(p1.blankCount, 1);
  assert.equal(p1.errorRate, 75);

  // Part II: 4 statements x 4 submitted = 16 slots
  // st-1: a✓ b✓ c✓ d✓ (4)
  // st-2: a✓ b✗ c✓ d_blank (2)
  // st-3: a✓ b✓ c✓ d✗ (3)
  // st-4: all blank (0)
  // Statement a: 3 correct, 0 wrong, 1 blank => errorRate = 25%
  // Statement b: 2 correct, 1 wrong, 1 blank => errorRate = 50%
  // Statement c: 3 correct, 0 wrong, 1 blank => errorRate = 25%
  // Statement d: 1 correct, 1 wrong, 2 blank => errorRate = 75%
  // Overall: 9 correct / 16 slots => 7 incorrect/blank => 43.8%
  const p2 = result.items[1] as Part2ItemAnalytics;
  assert.equal(p2.type, "TRUE_FALSE_GROUP");
  const stA = p2.statements.find((s) => s.key === "a");
  const stB = p2.statements.find((s) => s.key === "b");
  const stD = p2.statements.find((s) => s.key === "d");
  assert.equal(stA?.correctCount, 3);
  assert.equal(stA?.blankCount, 1);
  assert.equal(stA?.errorRate, 25);
  assert.equal(stB?.wrongCount, 1);
  assert.equal(stB?.blankCount, 1);
  assert.equal(stB?.errorRate, 50);
  assert.equal(stD?.correctCount, 1);
  assert.equal(stD?.wrongCount, 1);
  assert.equal(stD?.blankCount, 2);
  assert.equal(stD?.errorRate, 75);
  assert.equal(p2.overallErrorRate, 43.8);
  assert.equal(p2.errorRate, 43.8);

  // Part III: st-1 "12,53" (within ±0.05 of 12.5 => correct), st-2 "14.2" (wrong),
  // st-3 "14.2" (wrong), st-4 "   " (blank) => 1 correct, 2 wrong, 1 blank => errorRate = 75%
  const p3 = result.items[2] as Part3ItemAnalytics;
  assert.equal(p3.type, "SHORT_ANSWER");
  assert.equal(p3.expectedValue, 12.5);
  assert.equal(p3.tolerance, 0.05);
  assert.equal(p3.unit, "gam");
  assert.equal(p3.correctCount, 1);
  assert.equal(p3.wrongCount, 2);
  assert.equal(p3.blankCount, 1);
  assert.equal(p3.errorRate, 75);
  assert.deepEqual(p3.topWrongAnswers, [{ value: "14.2", count: 2 }]);
});

test("Part III topWrongAnswers keeps at most 5 entries sorted by frequency descending", () => {
  const base = buildBaseFixture();
  const wrongValues = ["10", "10", "10", "11", "11", "12", "13", "14", "15"];
  const members = wrongValues.map((_, idx) => ({
    studentId: `s-${idx}`,
    joinedAt: new Date("2026-05-01T00:00:00.000Z"),
    student: { id: `s-${idx}`, fullName: `HS ${idx}`, email: `hs${idx}@gmail.com` },
  }));
  const submissions = wrongValues.map((val, idx) => ({
    id: `sub-${idx}`,
    userId: `s-${idx}`,
    examId: "exam-1",
    assignmentId: "asg-1",
    part1Score: 0,
    part2Score: 0,
    part3Score: 0,
    totalScore: 0,
    timeSpentSeconds: 600,
    submittedAt: new Date("2026-05-10T08:00:00.000Z"),
    answersJson: JSON.stringify({ part3: { "23": val } }),
  }));

  const result = computeAssignmentAnalytics({
    ...base,
    members,
    submissions,
    attempts: [],
  });

  const p3 = result.items[2] as Part3ItemAnalytics;
  assert.equal(p3.topWrongAnswers.length, 5);
  assert.deepEqual(p3.topWrongAnswers[0], { value: "10", count: 3 });
  assert.deepEqual(p3.topWrongAnswers[1], { value: "11", count: 2 });
});

test("computeAssignmentAnalytics respects HIGHEST vs LATEST gradingMethod for both score and item analysis", () => {
  const base = buildBaseFixture();
  const singleMember = [base.members[0]];
  const twoSubmissions = [
    // Earlier attempt: higher score 9.0, answered Part 1 = A (correct)
    {
      id: "sub-early-high",
      userId: "st-1",
      examId: "exam-1",
      assignmentId: "asg-1",
      part1Score: 4.5,
      part2Score: 3.5,
      part3Score: 1.0,
      totalScore: 9.0,
      timeSpentSeconds: 1000,
      submittedAt: new Date("2026-05-10T08:00:00.000Z"),
      answersJson: JSON.stringify({
        part1: { "1": "A" },
        part2: { "19": { a: true, b: true, c: false, d: false } },
        part3: { "23": "12.5" },
      }),
    },
    // Later attempt: lower score 6.0, answered Part 1 = D (wrong)
    {
      id: "sub-late-low",
      userId: "st-1",
      examId: "exam-1",
      assignmentId: "asg-1",
      part1Score: 2.0,
      part2Score: 3.0,
      part3Score: 1.0,
      totalScore: 6.0,
      timeSpentSeconds: 1100,
      submittedAt: new Date("2026-05-10T09:00:00.000Z"),
      answersJson: JSON.stringify({
        part1: { "1": "D" },
        part2: { "19": { a: true, b: true, c: false, d: false } },
        part3: { "23": "12.5" },
      }),
    },
  ];

  const highestResult = computeAssignmentAnalytics({
    ...base,
    assignment: { ...base.assignment, gradingMethod: "HIGHEST" },
    members: singleMember,
    submissions: twoSubmissions,
    attempts: [],
  });
  assert.equal(highestResult.students[0].totalScore, 9.0);
  assert.equal(highestResult.students[0].attemptsCount, 2);
  assert.equal((highestResult.items[0] as Part1ItemAnalytics).errorRate, 0);

  const latestResult = computeAssignmentAnalytics({
    ...base,
    assignment: { ...base.assignment, gradingMethod: "LATEST" },
    members: singleMember,
    submissions: twoSubmissions,
    attempts: [],
  });
  assert.equal(latestResult.students[0].totalScore, 6.0);
  assert.equal(latestResult.students[0].attemptsCount, 2);
  assert.equal((latestResult.items[0] as Part1ItemAnalytics).errorRate, 100);
});

test("CSV export includes UTF-8 BOM and hardens whitespace-prefixed formula injection", () => {
  assert.equal(escapeCsvCell(" =1+1"), "' =1+1");
  assert.equal(escapeCsvCell(" =SUM(A1:A2)"), "' =SUM(A1:A2)");
  assert.equal(escapeCsvCell("+2+2"), "'+2+2");
  assert.equal(escapeCsvCell("\t+1"), "'\t+1");
  assert.equal(escapeCsvCell("\t@SUM"), "'\t@SUM");
  assert.equal(escapeCsvCell("  -10+5"), "'  -10+5");
  assert.equal(escapeCsvCell(" =SUM(A1,A2)"), `"' =SUM(A1,A2)"`);
  assert.equal(escapeCsvCell("Nguyễn Văn An"), "Nguyễn Văn An");

  const base = buildBaseFixture();
  base.members[0].student.fullName = " =1+1";
  base.members[1].student.fullName = "+2+2";
  base.members[2].student.fullName = "\t@SUM";

  const analytics = computeAssignmentAnalytics(base);
  const csv = buildAssignmentScoresCsv(analytics);

  assert.ok(csv.startsWith(CSV_UTF8_BOM), "Assignment CSV must start with UTF-8 BOM");
  assert.ok(csv.includes("' =1+1"), "Leading space before '=' must be prefixed with apostrophe");
  assert.ok(csv.includes("'+2+2"), "Leading '+' must be prefixed with apostrophe");
  assert.ok(csv.includes("'\t@SUM"), "Leading tab before '@' must be prefixed with apostrophe");

  // Also verify shared hardening in buildClassroomGradebookCsv
  const gradebookCsv = buildClassroomGradebookCsv({
    classroomId: "cls-1",
    classroomName: "Hóa 12A1",
    classCode: "CHEM12",
    grade: 12,
    textbookSeries: "KNTT",
    totalMembers: 1,
    approvedMembersCount: 1,
    pendingMembersCount: 0,
    totalAssignments: 0,
    classAverageScore: 0,
    highestStudentAverage: 0,
    overallCompletionRate: 0,
    assignments: [],
    students: [
      {
        rank: 1,
        memberId: "m1",
        studentId: "s1",
        fullName: " =SUM(A1:A2)",
        email: "\t+1@gmail.com",
        grade: 12,
        textbookSeries: "KNTT",
        membershipStatus: "APPROVED",
        joinedAt: "2026-05-01T00:00:00.000Z",
        completedAssignments: 0,
        totalAssignments: 0,
        completionRate: 0,
        totalScoreSum: 0,
        averageScore: 0,
        highestScore: 0,
        totalTimeSpentSeconds: 0,
        assignmentGrades: [],
      },
    ],
  });
  assert.ok(gradebookCsv.startsWith(CSV_UTF8_BOM));
  assert.ok(gradebookCsv.includes("' =SUM(A1:A2)"));
  assert.ok(gradebookCsv.includes("'\t+1@gmail.com"));
});
