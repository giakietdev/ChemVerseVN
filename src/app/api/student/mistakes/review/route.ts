import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { apiErrorResponse } from "@/lib/api-error";
import {
  MistakeServiceError,
  submitMistakeReviewResult,
} from "@/lib/student-mistakes";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = (await req.json()) as {
      mistakeId?: unknown;
      answer?: string | number | boolean | null;
      markMastered?: unknown;
    };

    const mistakeId = typeof body?.mistakeId === "string" ? body.mistakeId.trim() : "";
    if (!mistakeId) {
      return NextResponse.json(
        { ok: false, code: "MISSING_MISTAKE_ID", error: "Thiếu mã mục lỗi sai cần ôn tập." },
        { status: 400 }
      );
    }

    const result = await submitMistakeReviewResult(auth.user.id, {
      mistakeId,
      answer: body.answer,
      markMastered: body.markMastered === true,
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
      { route: "POST /api/student/mistakes/review", userId: auth.user.id },
      "Không thể chấm lại câu hỏi lỗi sai lúc này."
    );
  }
}
