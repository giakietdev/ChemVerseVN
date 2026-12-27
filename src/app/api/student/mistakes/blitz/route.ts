import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { apiErrorResponse } from "@/lib/api-error";
import { hasActiveExamSessionForUser } from "@/lib/active-exam-lock";
import { buildMistakeBlitzDeck } from "@/lib/student-mistakes";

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
    const rawLimit = searchParams.get("limit");
    const parsedLimit = rawLimit ? Number(rawLimit) : 12;
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(12, Math.max(1, Math.floor(parsedLimit)))
      : 12;

    const deck = await buildMistakeBlitzDeck(auth.user.id, { topicId, limit });

    return NextResponse.json({
      ok: true,
      ...deck,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      { route: "GET /api/student/mistakes/blitz", userId: auth.user.id },
      "Không thể tạo bộ thẻ Blitz 60s lúc này."
    );
  }
}
