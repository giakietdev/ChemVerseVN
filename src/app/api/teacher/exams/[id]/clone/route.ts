import { NextRequest, NextResponse } from "next/server";
import { reportServerException } from "@/lib/api-error";
import { prisma } from "@/lib/prisma";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { createExamWithUniqueCode } from "@/lib/exam-code";
import { loadReadableExamForTeacher } from "../_helpers";

export const dynamic = "force-dynamic";

/**
 * POST /api/teacher/exams/[id]/clone
 * Nhân bản đề thi (đề của mình, đề nội bộ Tổ Hóa, hoặc đề công khai) thành bản nháp riêng tư mới
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuthenticatedApi(req, ["TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;

  try {
    const res = await loadReadableExamForTeacher(id, auth.user);
    if (!res.ok) return res.response;

    const { exam } = res;

    let body: Record<string, unknown> = {};
    try {
      const rawText = await req.text();
      if (rawText.trim()) {
        const parsed = JSON.parse(rawText) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        }
      }
    } catch {
      return NextResponse.json(
        { ok: false, error: "Dữ liệu yêu cầu nhân bản không hợp lệ." },
        { status: 400 }
      );
    }

    const customTitle = typeof body.title === "string" ? body.title.trim() : "";
    const clonedTitle = customTitle || `${exam.title} (Bản sao)`;
    const year = new Date().getFullYear();

    // PM-011: thực thi tuần tự trong $transaction (không dùng Promise.all bên trong)
    const cloned = await prisma.$transaction(async (tx) => {
      const createdExam = await createExamWithUniqueCode(`CLONE-${year}`, (code) =>
        tx.exam.create({
          data: {
            code,
            title: clonedTitle,
            description: exam.description,
            grade: exam.grade,
            textbookSeries: exam.textbookSeries,
            durationMinutes: exam.durationMinutes,
            totalScore: exam.totalScore,
            isPublished: false,
            isDepartmentShared: false,
            isAiGenerated: exam.isAiGenerated,
            createdById: auth.user.id,
          },
        })
      );

      if (exam.questions.length > 0) {
        await tx.question.createMany({
          data: exam.questions.map((q) => ({
            examId: createdExam.id,
            topicId: q.topicId,
            type: q.type,
            partNumber: q.partNumber,
            orderIndex: q.orderIndex,
            cognitiveLevel: q.cognitiveLevel,
            stem: q.stem,
            optionsJson: q.optionsJson,
            correctOption: q.correctOption,
            statementsJson: q.statementsJson,
            shortAnswerValue: q.shortAnswerValue,
            shortAnswerTolerance: q.shortAnswerTolerance,
            shortAnswerUnit: q.shortAnswerUnit,
            explanation: q.explanation,
            conservationMethod: q.conservationMethod,
            commonMisconception: q.commonMisconception,
          })),
        });
      }

      return createdExam;
    });

    return NextResponse.json(
      {
        ok: true,
        exam: {
          id: cloned.id,
          code: cloned.code,
          title: cloned.title,
          description: cloned.description,
          grade: cloned.grade,
          textbookSeries: cloned.textbookSeries,
          durationMinutes: cloned.durationMinutes,
          totalScore: cloned.totalScore,
          isPublished: cloned.isPublished,
          isDepartmentShared: cloned.isDepartmentShared,
          visibility: "PRIVATE" as const,
          isAiGenerated: cloned.isAiGenerated,
          createdById: cloned.createdById,
          questionCount: exam.questions.length,
          canEdit: true,
          canClone: true,
          createdAt: cloned.createdAt.toISOString(),
        },
        editQuestionsUrl: `/teacher/questions?examId=${cloned.id}`,
        message: `Đã nhân bản đề thi "${cloned.title}" (${cloned.code}).`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    reportServerException(error, { route: "POST /api/teacher/exams/[id]/clone" });
    return NextResponse.json(
      { ok: false, error: "Không thể nhân bản đề thi lúc này." },
      { status: 500 }
    );
  }
}
