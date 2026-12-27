import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/session-guard";
import {
  calculateBattleXp,
  getVietnamDateKey,
  XP_REWARDS,
} from "@/lib/gamification";
import {
  awardStudentXp,
  getStudentGamificationSnapshot,
  verifySoloBattleToken,
} from "@/lib/gamification-server";
import { redisGetJson } from "@/lib/redis-cas";
import { getRoomEndsAt, type BattleRoom } from "@/lib/chembattle";
import { apiErrorResponse } from "@/lib/api-error";

export const dynamic = "force-dynamic";

async function handlePvpBattleXp(
  userId: string,
  rawRoomCode: string,
  now: Date
): Promise<NextResponse> {
  const cleanRoomCode = rawRoomCode.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32);
  if (!cleanRoomCode) {
    return NextResponse.json(
      { ok: false, code: "INVALID_BATTLE_ROOM", error: "Mã phòng ChemBattle PvP không hợp lệ." },
      { status: 400 }
    );
  }

  const room = await redisGetJson<BattleRoom>(`chemverse:chembattle:room:${cleanRoomCode}`);
  const player = room?.players?.[userId];
  if (!room || !player) {
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_BATTLE_ROOM",
        error: "Không tìm thấy phòng đấu ChemBattle hợp lệ cho tài khoản của bạn.",
      },
      { status: 400 }
    );
  }

  const endsAt = getRoomEndsAt(room);
  const isFinished =
    room.status === "finished" || (endsAt !== null && now.getTime() >= endsAt);
  if (!isFinished) {
    return NextResponse.json(
      {
        ok: false,
        code: "BATTLE_NOT_FINISHED",
        error: "Trận đấu PvP chưa kết thúc nên chưa thể nhận thưởng XP.",
      },
      { status: 400 }
    );
  }

  // Suy diễn chỉ số hoàn toàn từ trạng thái máy chủ (bỏ qua mọi thông số client gửi lên)
  const serverCorrectCount = Math.min(20, Math.max(0, Math.floor((player.score || 0) / 100)));
  const serverMaxCombo = Math.min(serverCorrectCount, Math.max(0, Math.floor(player.combo || 0)));
  const amount = calculateBattleXp(serverCorrectCount, serverMaxCombo);

  const award = await awardStudentXp({
    userId,
    sourceType: "CHEMBATTLE",
    sourceKey: `battle:pvp:${room.code}`,
    amount,
    metadata: {
      mode: "pvp",
      roomCode: room.code,
      correctCount: serverCorrectCount,
      maxCombo: serverMaxCombo,
    },
    now,
  });

  const snapshot = await getStudentGamificationSnapshot(userId, now);
  return NextResponse.json({
    ok: true,
    awarded: award.awarded,
    alreadyAwarded: award.alreadyAwarded,
    cappedOut: award.cappedOut,
    snapshot,
  });
}

async function handleSoloBattleXp(
  userId: string,
  payload: Record<string, unknown>,
  now: Date
): Promise<NextResponse> {
  const rawToken =
    typeof payload.matchToken === "string"
      ? payload.matchToken.trim()
      : typeof payload.matchId === "string"
        ? payload.matchId.trim()
        : "";

  const verified = verifySoloBattleToken(rawToken, userId, now);
  if (!verified.ok) {
    return NextResponse.json(
      { ok: false, code: verified.code, error: verified.message },
      { status: 400 }
    );
  }

  const { correctCount, maxCombo } = payload;
  const statsValid =
    typeof correctCount === "number" &&
    Number.isFinite(correctCount) &&
    correctCount >= 0 &&
    typeof maxCombo === "number" &&
    Number.isFinite(maxCombo) &&
    maxCombo >= 0;

  if (!statsValid) {
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_BATTLE_STATS",
        error: "Số câu đúng và chuỗi combo phải là số không âm hợp lệ.",
      },
      { status: 400 }
    );
  }

  const safeCorrect = Math.min(20, Math.max(0, Math.floor(correctCount)));
  const safeCombo = Math.min(safeCorrect, Math.max(0, Math.floor(maxCombo)));
  const dateKey = getVietnamDateKey(now);
  // Chế độ Solo vs Bot kẹp trần an toàn tối đa 60 XP/trận
  const amount = Math.min(
    XP_REWARDS.CHEMBATTLE_SOLO_MATCH_MAX,
    calculateBattleXp(safeCorrect, safeCombo)
  );

  const award = await awardStudentXp({
    userId,
    sourceType: "CHEMBATTLE",
    sourceKey: `battle:solo:${dateKey}:${verified.token}`,
    amount,
    metadata: {
      mode: "solo",
      matchToken: verified.token,
      correctCount: safeCorrect,
      maxCombo: safeCombo,
    },
    now,
  });

  const snapshot = await getStudentGamificationSnapshot(userId, now);
  return NextResponse.json({
    ok: true,
    awarded: award.awarded,
    alreadyAwarded: award.alreadyAwarded,
    cappedOut: award.cappedOut,
    snapshot,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedApi(req, ["STUDENT", "TEACHER", "ADMIN"]);
  if (!auth.ok) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", error: "Dữ liệu yêu cầu không hợp lệ." },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { ok: false, code: "INVALID_PAYLOAD", error: "Payload kết quả trận đấu không hợp lệ." },
      { status: 400 }
    );
  }

  const payload = body as Record<string, unknown>;
  const rawRoomCode = typeof payload.roomCode === "string" ? payload.roomCode.trim() : "";

  try {
    const now = new Date();
    if (rawRoomCode) {
      return await handlePvpBattleXp(auth.user.id, rawRoomCode, now);
    }
    return await handleSoloBattleXp(auth.user.id, payload, now);
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      { route: "POST /api/student/gamification/battle-xp", userId: auth.user.id },
      "Không thể ghi nhận điểm kinh nghiệm ChemBattle."
    );
  }
}
