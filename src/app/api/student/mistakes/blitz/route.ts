import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { apiErrorResponse } from "@/lib/api-error";
import { buildMistakeBlitzDeck } from "@/lib/student-mistakes";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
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
