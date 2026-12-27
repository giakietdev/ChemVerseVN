import { prisma } from "@/lib/prisma";

export const ACTIVE_PROCTOR_WINDOW_MS = 5 * 60 * 1000;

/**
 * SSOT kiểm tra học sinh có đang trong phiên làm bài thi trực tuyến không
 * (ExamAttempt đang IN_PROGRESS chưa hết hạn hoặc LiveProctorSession đang ACTIVE trong 5 phút gần nhất).
 * Dùng chung cho AI Tutor và toàn bộ hệ sinh thái Kho lỗi sai / Blitz 60s.
 */
export async function hasActiveExamSessionForUser(
  userId: string,
  now: Date = new Date()
): Promise<boolean> {
  const proctorCutoff = new Date(now.getTime() - ACTIVE_PROCTOR_WINDOW_MS);
  const [activeAttempt, activeProctor] = await Promise.all([
    prisma.examAttempt.findFirst({
      where: {
        userId,
        status: "IN_PROGRESS",
        expiresAt: { gt: now },
      },
      select: { id: true },
    }),
    prisma.liveProctorSession.findFirst({
      where: {
        studentId: userId,
        status: "ACTIVE",
        updatedAt: { gt: proctorCutoff },
      },
      select: { id: true },
    }),
  ]);

  return Boolean(activeAttempt || activeProctor);
}
