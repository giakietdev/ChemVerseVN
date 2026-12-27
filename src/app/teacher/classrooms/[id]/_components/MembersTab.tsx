"use client";

import React from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Unlock,
  UserCheck,
} from "lucide-react";
import type { ClassroomMember, ToastState } from "../_types";
import { getErrorMessage } from "../_utils";

interface MembersTabProps {
  classroomId: string;
  classCode?: string;
  isJoinLocked?: boolean;
  copiedCode?: boolean;
  togglingJoinLock?: boolean;
  members: ClassroomMember[];
  pendingMembersCount: number;
  onCopyCode?: () => void;
  onToggleJoinLock?: () => void;
  onRefresh: () => Promise<void>;
  showToast: (message: string, tone?: ToastState["tone"]) => void;
}

export function MembersTab({
  classroomId,
  classCode,
  isJoinLocked = false,
  copiedCode = false,
  togglingJoinLock = false,
  members,
  pendingMembersCount,
  onCopyCode,
  onToggleJoinLock,
  onRefresh,
  showToast,
}: MembersTabProps) {
  const handleApproveStudent = async (memberId: string) => {
    try {
      const res = await fetch(`/api/classrooms/${classroomId}/members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, status: "APPROVED" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (json.ok) {
        showToast(json.message || "Đã duyệt học sinh vào lớp.");
        await onRefresh();
      } else {
        showToast(json.error || "Không thể duyệt học sinh.", "error");
      }
    } catch (err: unknown) {
      showToast(
        getErrorMessage(err, "Lỗi kết nối khi duyệt học sinh."),
        "error"
      );
    }
  };

  const handleApproveAll = async () => {
    try {
      const res = await fetch(`/api/classrooms/${classroomId}/members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "APPROVE_ALL" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (json.ok) {
        showToast(json.message || "Đã duyệt toàn bộ học sinh chờ duyệt.");
        await onRefresh();
      } else {
        showToast(json.error || "Không thể duyệt toàn bộ học sinh.", "error");
      }
    } catch (err: unknown) {
      showToast(
        getErrorMessage(err, "Lỗi kết nối khi duyệt toàn bộ học sinh."),
        "error"
      );
    }
  };

  const handleRemoveMember = async (memberId: string, studentName: string) => {
    if (!confirm(`Xác nhận xóa học sinh "${studentName}" khỏi lớp học này?`))
      return;
    try {
      const res = await fetch(
        `/api/classrooms/${classroomId}/members?memberId=${memberId}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (json.ok) {
        showToast(json.message || "Đã xóa học sinh khỏi lớp.");
        await onRefresh();
      } else {
        showToast(json.error || "Không thể xóa học sinh.", "error");
      }
    } catch (err: unknown) {
      showToast(
        getErrorMessage(err, "Lỗi kết nối khi xóa học sinh."),
        "error"
      );
    }
  };

  return (
    <div className="space-y-5 animate-panel-in min-w-0">
      {/* Join-code + Lock toggle + CSV guidance + Approve All panel */}
      <div className="surface-card p-5 space-y-4 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                <KeyRound className="w-4 h-4 text-accent shrink-0" />
                <span>Mời học sinh bằng mã lớp</span>
              </span>
              {classCode && (
                <span className="font-code text-sm font-semibold px-2.5 py-0.5 rounded-lg bg-accent-soft text-accent-ink border border-accent/25 tabular-nums">
                  {classCode}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                  isJoinLocked
                    ? "bg-warning-soft text-warning-ink border-warning/30"
                    : "bg-success-soft text-success-ink border-success/30"
                }`}
              >
                {isJoinLocked ? (
                  <>
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>Đã khóa mã</span>
                  </>
                ) : (
                  <>
                    <Unlock className="w-3 h-3 shrink-0" />
                    <span>Đang mở mã</span>
                  </>
                )}
              </span>
            </div>

            <p className="text-sm text-ink-secondary leading-relaxed">
              Học sinh tự nhập mã lớp tại cổng học sinh để gửi yêu cầu tham gia, sau đó giáo viên phê duyệt để bảo vệ quyền riêng tư tài khoản. Sau khi đủ sĩ số, bấm khóa mã lớp để chặn yêu cầu ngoài danh sách.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {classCode && onCopyCode && (
              <button
                type="button"
                onClick={onCopyCode}
                className="btn-secondary !min-h-10 !py-2 !px-3.5 text-sm"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-success shrink-0" />
                ) : (
                  <Copy className="w-4 h-4 text-ink-muted shrink-0" />
                )}
                <span>{copiedCode ? "Đã sao chép mã" : "Sao chép mã lớp"}</span>
              </button>
            )}

            {onToggleJoinLock && (
              <button
                type="button"
                disabled={togglingJoinLock}
                onClick={onToggleJoinLock}
                className={`btn-secondary !min-h-10 !py-2 !px-3.5 text-sm ${
                  isJoinLocked
                    ? "!border-warning/40 !text-warning-ink hover:!bg-warning-soft"
                    : ""
                }`}
              >
                {isJoinLocked ? (
                  <Unlock className="w-4 h-4 text-warning shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-ink-muted shrink-0" />
                )}
                <span>
                  {togglingJoinLock
                    ? "Đang cập nhật..."
                    : isJoinLocked
                    ? "Mở khóa mã lớp"
                    : "Khóa mã lớp"}
                </span>
              </button>
            )}

            {pendingMembersCount > 0 && (
              <button
                type="button"
                onClick={() => void handleApproveAll()}
                className="h-10 px-4 rounded-xl bg-warning-soft hover:bg-warning/20 text-warning-ink border border-warning/30 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer transition-colors shrink-0 whitespace-nowrap tabular-nums"
              >
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>Duyệt tất cả ({pendingMembersCount} học sinh chờ)</span>
              </button>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-line flex items-start gap-2.5 text-xs text-ink-secondary">
          <FileSpreadsheet className="w-4 h-4 text-copper shrink-0 mt-0.5" />
          <span>
            Cần đưa nhanh cả lớp (40–45 học sinh) vào đầu năm học? Gửi danh sách cột{" "}
            <span className="font-code text-ink">fullName, email, grade</span>{" "}
            (định dạng CSV) cho Quản trị viên nhà trường để nhập tài khoản và gán lớp theo lô.
          </span>
        </div>
      </div>

      {/* Table danh sách học sinh */}
      <div className="surface-card overflow-hidden">
        <div className="w-full max-w-full overflow-x-auto">
          <table className="w-full min-w-[680px] text-left border-collapse text-sm">
            <thead>
              <tr className="bg-subtle text-ink-secondary border-b border-line text-xs">
                <th className="py-3 px-4 font-semibold whitespace-nowrap">
                  Họ và tên học sinh
                </th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">
                  Email
                </th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">
                  Khối / bộ sách
                </th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">
                  Trạng thái
                </th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">
                  Tiến độ làm bài
                </th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">
                  Điểm TB lớp
                </th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-surface">
              {members.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 px-4 text-center text-ink-muted"
                  >
                    Chưa có học sinh nào trong lớp học này. Hãy chia sẻ mã lớp{" "}
                    {classCode ? `(${classCode}) ` : ""}để học sinh gửi yêu cầu
                    tham gia.
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr
                    key={m.id}
                    className="hover:bg-subtle/60 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-semibold text-ink whitespace-nowrap">
                      {m.student.fullName}
                    </td>
                    <td className="py-3.5 px-4 text-ink-secondary whitespace-nowrap">
                      {m.student.email}
                    </td>
                    <td className="py-3.5 px-4 text-ink-secondary whitespace-nowrap tabular-nums">
                      Lớp {m.student.grade} · {m.student.textbookSeries}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {m.status === "APPROVED" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-soft text-success-ink border border-success/30 text-xs font-medium whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Chính thức</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-soft text-warning-ink border border-warning/30 text-xs font-medium whitespace-nowrap">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>Chờ giáo viên duyệt</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-ink-secondary whitespace-nowrap tabular-nums">
                      {m.stats
                        ? `${m.stats.completedAssignments}/${m.stats.totalAssignments} đề (${m.stats.completionRate}%)`
                        : "0 đề"}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-accent-ink whitespace-nowrap tabular-nums">
                      {m.stats ? `${m.stats.averageScore.toFixed(2)} đ` : "—"}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {m.status === "PENDING" && (
                          <button
                            type="button"
                            onClick={() => void handleApproveStudent(m.id)}
                            className="px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Duyệt vào lớp
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleRemoveMember(m.id, m.student.fullName)
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-phenol-soft hover:bg-phenol/15 text-phenol-ink border border-phenol/30 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Xóa khỏi lớp
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
