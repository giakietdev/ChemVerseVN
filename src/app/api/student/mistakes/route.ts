import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { apiErrorResponse } from "@/lib/api-error";
import { hasActiveExamSessionForUser } from "@/lib/active-exam-lock";
import { getSafeStudentMistakes } from "@/lib/student-mistakes";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    if (auth.user.role === "STUDENT" && (await hasActiveExamSessionForUser(auth.user.id))) {
      return NextResponse.json(
        {
          ok: false,
          code: "MISTAKES_BLOCKED_DURING_EXAM",
          error:
            "Kho lỗi sai và chế độ Gỡ Mìn tạm khóa trong thời gian bạn đang làm bài kiểm tra.",
        },
        { status: 403 }
      );
    }

    const { searchParams } = req.nextUrl;
    const topicId = searchParams.get("topicId")?.trim() || null;
    const rawStatus = (searchParams.get("status") || "ACTIVE").trim().toUpperCase();
    const status =
      rawStatus === "MASTERED" || rawStatus === "ALL" || rawStatus === "ACTIVE"
        ? (rawStatus as "ACTIVE" | "MASTERED" | "ALL")
        : "ACTIVE";

    const rawPart = searchParams.get("partNumber");
    const parsedPart = rawPart ? Number(rawPart) : null;
    const partNumber =
      parsedPart && Number.isInteger(parsedPart) && [1, 2, 3].includes(parsedPart)
        ? parsedPart
        : null;

    const result = await getSafeStudentMistakes(auth.user.id, {
      topicId,
      status,
      partNumber,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      { route: "GET /api/student/mistakes", userId: auth.user.id },
      "Không thể tải danh sách kho lỗi sai lúc này."
    );
  }
}
