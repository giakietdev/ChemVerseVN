import { NextRequest, NextResponse } from "next/server";
import { reportServerException } from "@/lib/api-error";
import { prisma } from "@/lib/prisma";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import { resolveClassroomByIdOrCode } from "@/lib/classroom-helpers";

export const dynamic = "force-dynamic";

/**
 * POST /api/classrooms/[id]/assignments/[assignmentId]/reset-attempt
 * Giáo viên chủ lớp (hoặc ADMIN) cấp thêm 1 lượt làm bài cho học sinh bị hết giờ
 * bằng cách chuyển 1 ExamAttempt EXPIRED (hoặc IN_PROGRESS đã quá hạn) gần nhất sang WAIVED.
 */
export async function POST(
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
          error: "Bạn chỉ có quyền cấp thêm lượt làm bài cho lớp do mình phụ trách.",
        },
        { status: 403 }
      );
    }

    const assignment = await prisma.classroomAssignment.findFirst({
      where: {
        id: assignmentId,
        classroomId: classroom.id,
      },
      select: {
        id: true,
        examId: true,
        classroomId: true,
      },
    });

    if (!assignment) {
      return NextResponse.json(
        { ok: false, error: "Không tìm thấy bài kiểm tra thuộc lớp học này." },
        { status: 404 }
      );
    }

    const body = (await req.json().catch(() => null)) as { studentId?: unknown } | null;
    const studentId = typeof body?.studentId === "string" ? body.studentId.trim() : "";

    if (!studentId) {
      return NextResponse.json(
        { ok: false, error: "Thiếu mã học sinh (studentId) cần cấp thêm lượt." },
        { status: 400 }
      );
    }

    const now = new Date();
    const expiredAttempt = await prisma.examAttempt.findFirst({
      where: {
        userId: studentId,
        examId: assignment.examId,
        assignmentId: assignment.id,
        OR: [
          { status: "EXPIRED" },
          { status: "IN_PROGRESS", expiresAt: { lte: now } },
        ],
      },
      orderBy: { startedAt: "desc" },
      select: { id: true },
    });

    if (!expiredAttempt) {
      return NextResponse.json(
        {
          ok: false,
          code: "NO_EXPIRED_ATTEMPT",
          error: "Học sinh này không có lượt làm bài hết giờ nào để cấp lại.",
        },
        { status: 404 }
      );
    }

    await prisma.examAttempt.update({
      where: { id: expiredAttempt.id },
      data: { status: "WAIVED" },
    });

    return NextResponse.json({
      ok: true,
      waivedAttemptId: expiredAttempt.id,
      message: "Đã cấp thêm 1 lượt làm bài cho học sinh.",
    });
  } catch (error: unknown) {
    reportServerException(error, {
      route: "POST /api/classrooms/[id]/assignments/[assignmentId]/reset-attempt",
    });
    return NextResponse.json(
      { ok: false, error: "Không thể cấp thêm lượt làm bài lúc này." },
      { status: 500 }
    );
  }
}
