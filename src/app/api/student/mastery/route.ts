import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { apiErrorResponse } from "@/lib/api-error";
import { computeStudentTopicMastery } from "@/lib/student-mastery";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const mastery = await computeStudentTopicMastery(auth.user.id);
    return NextResponse.json({
      ok: true,
      ...mastery,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      { route: "GET /api/student/mastery", userId: auth.user.id },
      "Không thể tải bản đồ độ thông thạo 13 chuyên đề lúc này."
    );
  }
}
