import { expect, test } from "@playwright/test";
import { createAuthedApiClient, loginViaUi, SEED_ACCOUNTS } from "./helpers/auth";

const BASE_EXAM_CODE = "THPT2025-HOA-001";

interface CreatedExamResponse {
  ok?: boolean;
  exam?: { id: string; code: string; title: string; isPublished: boolean; isDepartmentShared?: boolean };
}

interface CreatedClassroomResponse {
  ok?: boolean;
  classroom?: { id: string; classCode: string; isJoinLocked?: boolean };
}

interface CreatedAssignmentResponse {
  ok?: boolean;
  assignment?: { id: string; shuffleQuestions?: boolean; shuffleOptions?: boolean };
}

test.describe("Milestone 3 School-Ready Flows (Shuffle, Dept Bank, Lock, Analytics, Mistakes & Mastery)", () => {
  test("runs full school department, shuffle, analytics CSV, mistake bank, blitz, and mastery lifecycle", async ({
    page,
    baseURL,
  }) => {
    const resolvedBaseUrl = baseURL ?? "http://127.0.0.1:3000";
    const teacher = await createAuthedApiClient(
      resolvedBaseUrl,
      SEED_ACCOUNTS.teacher.email,
      SEED_ACCOUNTS.teacher.password,
      "E2E Teacher M3"
    );
    const student = await createAuthedApiClient(
      resolvedBaseUrl,
      SEED_ACCOUNTS.student10.email,
      SEED_ACCOUNTS.student10.password,
      "E2E Student10 M3"
    );

    let clonedExamId: string | null = null;
    let classroomId: string | null = null;

    try {
      // 1. Resolve THPT2025-HOA-001 UUID -> clone -> private draft -> share to Department only
      const listExamsRes = await teacher.context.get("/api/teacher/my-exams");
      expect(listExamsRes.status()).toBe(200);
      const listExamsBody = (await listExamsRes.json()) as {
        ok?: boolean;
        exams?: Array<{ id: string; code: string }>;
      };
      const baseExam = (listExamsBody.exams ?? []).find(
        (ex) => ex.code === BASE_EXAM_CODE
      );
      expect(baseExam?.id, `Missing seeded exam ${BASE_EXAM_CODE}`).toBeTruthy();

      const cloneRes = await teacher.context.post(
        `/api/teacher/exams/${baseExam!.id}/clone`,
        { data: { title: `E2E M3 Dept Exam ${Date.now()}` } }
      );
      expect(cloneRes.status()).toBe(201);
      const cloneBody = (await cloneRes.json()) as CreatedExamResponse;
      expect(cloneBody.ok).toBe(true);
      clonedExamId = cloneBody.exam!.id;
      expect(cloneBody.exam!.isPublished).toBe(false);

      const deptPatch = await teacher.context.patch(`/api/teacher/exams/${clonedExamId}`, {
        data: { isPublished: false, isDepartmentShared: true },
      });
      expect(deptPatch.status()).toBe(200);

      // Student must NOT see Department-only exam in public list or direct GET
      const directStudentGet = await student.context.get(`/api/student/exams/${clonedExamId}`);
      expect([403, 404]).toContain(directStudentGet.status());

      // 2. Teacher creates classroom, locks join code -> student blocked with CLASSROOM_JOIN_LOCKED
      const createClassRes = await teacher.context.post("/api/classrooms", {
        data: {
          name: `Hóa 10 M3 E2E ${Date.now()}`,
          grade: 10,
          textbookSeries: "KNTT",
          description: "Phòng kiểm thử Milestone 3",
        },
      });
      expect([200, 201]).toContain(createClassRes.status());
      const classBody = (await createClassRes.json()) as CreatedClassroomResponse;
      expect(classBody.ok).toBe(true);
      classroomId = classBody.classroom!.id;
      const classCode = classBody.classroom!.classCode;

      const lockRes = await teacher.context.patch(`/api/classrooms/${classroomId}`, {
        data: { isJoinLocked: true },
      });
      expect(lockRes.status()).toBe(200);

      const blockedJoin = await student.context.post("/api/classrooms/join", {
        data: { classCode },
      });
      expect(blockedJoin.status()).toBe(403);
      const blockedJoinJson = (await blockedJoin.json()) as { code?: string };
      expect(blockedJoinJson.code).toBe("CLASSROOM_JOIN_LOCKED");

      // Unlock, student joins, teacher approves all
      const unlockRes = await teacher.context.patch(`/api/classrooms/${classroomId}`, {
        data: { isJoinLocked: false },
      });
      expect(unlockRes.status()).toBe(200);

      const okJoin = await student.context.post("/api/classrooms/join", {
        data: { classCode },
      });
      expect([200, 201]).toContain(okJoin.status());

      const approveAllRes = await teacher.context.patch(`/api/classrooms/${classroomId}/members`, {
        data: { action: "APPROVE_ALL" },
      });
      expect(approveAllRes.status()).toBe(200);

      // 3. Teacher assigns Department-shared exam with shuffle enabled
      const dueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const assignRes = await teacher.context.post(`/api/classrooms/${classroomId}/assignments`, {
        data: {
          examId: clonedExamId,
          title: "Kiểm tra M3 Trộn đề",
          dueDate,
          allowLateSubmission: true,
          showAnswerAfterSubmit: true,
          maxAttempts: 2,
          gradingMethod: "HIGHEST",
          shuffleQuestions: true,
          shuffleOptions: true,
        },
      });
      expect([200, 201]).toContain(assignRes.status());
      const assignBody = (await assignRes.json()) as CreatedAssignmentResponse;
      expect(assignBody.ok).toBe(true);
      const assignmentId = assignBody.assignment!.id;
      expect(assignBody.assignment!.shuffleQuestions).toBe(true);
      expect(assignBody.assignment!.shuffleOptions).toBe(true);

      // 4. Student loads shuffled exam twice (F5 invariance), then submits
      const examUrl = `/api/student/exams/${clonedExamId}?classroomId=${classroomId}&assignmentId=${assignmentId}`;
      const firstLoad = await student.context.get(examUrl);
      expect(firstLoad.status()).toBe(200);
      const firstJson = (await firstLoad.json()) as {
        ok?: boolean;
        exam?: {
          attempt?: { id: string; shuffleQuestions?: boolean; shuffleOptions?: boolean };
          questions?: Array<{ id: string; orderIndex: number; partNumber: number }>;
        };
      };
      expect(firstJson.exam?.attempt?.shuffleQuestions).toBe(true);
      expect(firstJson.exam?.attempt?.shuffleOptions).toBe(true);
      const attemptId = firstJson.exam!.attempt!.id;
      const firstQuestionIds = (firstJson.exam?.questions ?? []).map((q) => q.id);
      expect(firstQuestionIds.length).toBeGreaterThan(0);

      const reloadLoad = await student.context.get(examUrl);
      expect(reloadLoad.status()).toBe(200);
      const reloadJson = (await reloadLoad.json()) as typeof firstJson;
      const reloadQuestionIds = (reloadJson.exam?.questions ?? []).map((q) => q.id);
      expect(reloadQuestionIds).toEqual(firstQuestionIds);

      const submitRes = await student.context.post(`/api/student/exams/${clonedExamId}/submit`, {
        data: {
          attemptId,
          classroomId,
          assignmentId,
          answers: { part1: { "1": "A" }, part2: {}, part3: {} },
          violationsCount: 0,
          integrityScore: 100,
        },
      });
      expect(submitRes.status()).toBe(200);
      const submitJson = (await submitRes.json()) as {
        ok?: boolean;
        wasShuffled?: boolean;
        canViewAnswers?: boolean;
      };
      expect(submitJson.ok).toBe(true);
      expect(submitJson.wasShuffled).toBe(true);
      expect(submitJson.canViewAnswers).toBe(true);

      // 5. Verify Student Mistake Bank, Blitz deck & 13-Topic Mastery APIs
      const mistakesRes = await student.context.get("/api/student/mistakes");
      expect(mistakesRes.status()).toBe(200);
      const mistakesJson = (await mistakesRes.json()) as {
        ok?: boolean;
        summary?: { activeCount: number };
      };
      expect(mistakesJson.ok).toBe(true);
      expect(mistakesJson.summary!.activeCount).toBeGreaterThan(0);

      const blitzRes = await student.context.get("/api/student/mistakes/blitz");
      expect(blitzRes.status()).toBe(200);
      const blitzJson = (await blitzRes.json()) as {
        ok?: boolean;
        sessionId?: string;
        items?: Array<{ questionId: string; subKey: string }>;
      };
      expect(blitzJson.ok).toBe(true);
      expect(blitzJson.sessionId).toBeTruthy();
      expect((blitzJson.items ?? []).length).toBeGreaterThan(0);

      const masteryRes = await student.context.get("/api/student/mastery");
      expect(masteryRes.status()).toBe(200);
      const masteryJson = (await masteryRes.json()) as {
        ok?: boolean;
        topics?: Array<{ id: string }>;
      };
      expect(masteryJson.ok).toBe(true);
      expect((masteryJson.topics ?? []).length).toBeGreaterThanOrEqual(1);

      // 6. Verify Teacher Assignment Analytics JSON + UTF-8 BOM CSV
      const analyticsRes = await teacher.context.get(
        `/api/classrooms/${classroomId}/assignments/${assignmentId}/analytics`
      );
      expect(analyticsRes.status()).toBe(200);
      const analyticsJson = (await analyticsRes.json()) as {
        ok?: boolean;
        analytics?: {
          summary: { submittedCount: number };
          items: Array<{ partNumber: number; errorRate: number }>;
        };
      };
      expect(analyticsJson.ok).toBe(true);
      expect(analyticsJson.analytics?.summary.submittedCount).toBe(1);
      expect((analyticsJson.analytics?.items ?? []).length).toBeGreaterThan(0);

      const csvRes = await teacher.context.get(
        `/api/classrooms/${classroomId}/assignments/${assignmentId}/analytics?format=csv`
      );
      expect(csvRes.status()).toBe(200);
      const csvText = await csvRes.text();
      expect(csvText.startsWith("\uFEFF")).toBe(true);
      expect(csvText).toContain(SEED_ACCOUNTS.student10.email);

      // 7. Quick UI render checks (Teacher Analytics + Projector + Student Mistakes)
      await loginViaUi(
        page,
        SEED_ACCOUNTS.teacher.email,
        SEED_ACCOUNTS.teacher.password,
        /\/teacher\/dashboard/
      );
      await page.goto(
        `/teacher/classrooms/${classroomId}/assignments/${assignmentId}`,
        { waitUntil: "domcontentloaded" }
      );
      await expect(
        page.getByRole("heading", { name: "Kiểm tra M3 Trộn đề" })
      ).toBeVisible({ timeout: 15_000 });
      await page.getByRole("button", { name: /Chiếu chữa bài/ }).click();
      const projectorDialog = page.getByRole("dialog", {
        name: "Chế độ chiếu chữa bài ẩn danh",
      });
      await expect(projectorDialog).toBeVisible();
      await expect(projectorDialog).not.toContainText(
        SEED_ACCOUNTS.student10.email
      );
      await page.keyboard.press("Escape");
      await expect(projectorDialog).toBeHidden();

      await page.context().clearCookies();
      await loginViaUi(
        page,
        SEED_ACCOUNTS.student10.email,
        SEED_ACCOUNTS.student10.password,
        /\/student\/dashboard/
      );
      await page.goto("/student/mistakes", { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: /Kho lỗi sai/i })
      ).toBeVisible({
        timeout: 15_000,
      });
    } finally {
      await teacher.dispose();
      await student.dispose();
      if (classroomId || clonedExamId) {
        const cleanupClient = await createAuthedApiClient(
          resolvedBaseUrl,
          SEED_ACCOUNTS.teacher.email,
          SEED_ACCOUNTS.teacher.password,
          "E2E Teacher M3 Cleanup"
        ).catch(() => null);
        if (cleanupClient) {
          if (classroomId) {
            await cleanupClient.context
              .delete(`/api/classrooms/${classroomId}`)
              .catch(() => undefined);
          }
          if (clonedExamId) {
            await cleanupClient.context
              .delete(`/api/teacher/my-exams?id=${clonedExamId}`)
              .catch(() => undefined);
          }
          await cleanupClient.dispose();
        }
      }
    }
  });
});
