import { NextRequest, NextResponse } from "next/server";
import { reportServerException } from "@/lib/api-error";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { resolveClassroomByIdOrCode } from "@/lib/classroom-helpers";
import {
  buildAssignmentScoresCsv,
  getAssignmentAnalytics,
} from "@/lib/assignment-analytics";

export const dynamic = "force-dynamic";

function sanitizeFilenameSegment(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "export";
}

/**
 * GET /api/classrooms/[id]/assignments/[assignmentId]/analytics
 * Trả về phân tích chi tiết 3 phần cho 1 bài kiểm tra hoặc xuất file CSV điểm (?format=csv)
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; assignmentId: string }> }
) {
  const auth = await requireAuthenticatedApi(req, ["TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  const { id, assignmentId } = await params;

  try {
    const classroom = await resolveClassroomByIdOrCode(id);
    if (!classroom) {
      return NextResponse.json(
        { ok: false, error: "Không tìm thấy lớp học." },
        { status: 404 }
      );
    }

    if (auth.user.role !== "ADMIN" && classroom.teacherId !== auth.user.id) {
      return NextResponse.json(
        {
          ok: false,
          error: "Bạn chỉ có quyền xem phân tích bài kiểm tra của lớp do mình phụ trách.",
        },
        { status: 403 }
      );
    }

    const analytics = await getAssignmentAnalytics(classroom.id, assignmentId);
    if (!analytics) {
      return NextResponse.json(
        { ok: false, error: "Không tìm thấy bài kiểm tra trong lớp học này." },
        { status: 404 }
      );
    }

    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format")?.toLowerCase();

    if (format === "csv") {
      const csvContent = buildAssignmentScoresCsv(analytics);
      const safeClassCode = sanitizeFilenameSegment(analytics.classroom.classCode);
      const safeExamCode = sanitizeFilenameSegment(analytics.exam.code);
      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="Phan_Tich_Diem_${safeClassCode}_${safeExamCode}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({
      ok: true,
      analytics,
    });
  } catch (error: unknown) {
    reportServerException(error, {
      route: "GET /api/classrooms/[id]/assignments/[assignmentId]/analytics",
    });
    return NextResponse.json(
      { ok: false, error: "Lỗi khi tổng hợp dữ liệu phân tích bài kiểm tra." },
      { status: 500 }
    );
  }
}
