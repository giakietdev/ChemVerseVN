import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { signSoloBattleToken } from "@/lib/gamification-server";
import { apiErrorResponse } from "@/lib/api-error";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const now = new Date();
    const matchToken = signSoloBattleToken(auth.user.id, now);
    return NextResponse.json({
      ok: true,
      matchToken,
      issuedAt: now.getTime(),
      minElapsedSeconds: 8,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      { route: "POST /api/student/chembattle/solo-start", userId: auth.user.id },
      "Không thể khởi tạo phiên đấu ChemBattle Solo lúc này."
    );
  }
}
