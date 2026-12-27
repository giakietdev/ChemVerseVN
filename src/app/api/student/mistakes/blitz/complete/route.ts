import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { apiErrorResponse } from "@/lib/api-error";
import {
  completeMistakeBlitzSession,
  MistakeServiceError,
  type BlitzItemAnswerInput,
} from "@/lib/student-mistakes";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = (await req.json()) as {
      sessionId?: unknown;
      results?: unknown;
    };

    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
    if (!sessionId) {
      return NextResponse.json(
        { ok: false, code: "INVALID_SESSION_ID", error: "Thiếu mã phiên Blitz 60s." },
        { status: 400 }
      );
    }

    if (!Array.isArray(body?.results)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_RESULTS", error: "Danh sách câu trả lời không hợp lệ." },
        { status: 400 }
      );
    }

    const result = await completeMistakeBlitzSession(auth.user.id, {
      sessionId,
      results: body.results as BlitzItemAnswerInput[],
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (error: unknown) {
    if (error instanceof MistakeServiceError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status }
      );
    }
    return apiErrorResponse(
      error,
      { route: "POST /api/student/mistakes/blitz/complete", userId: auth.user.id },
      "Không thể ghi nhận kết quả phiên Blitz 60s lúc này."
    );
  }
}
