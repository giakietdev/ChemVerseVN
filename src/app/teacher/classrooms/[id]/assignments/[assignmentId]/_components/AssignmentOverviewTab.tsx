"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import type {
  AssignmentAnalyticsResult,
  AssignmentStudentRow,
  AssignmentStudentStatus,
} from "@/lib/assignment-analytics";

interface AssignmentOverviewTabProps {
  analytics: AssignmentAnalyticsResult;
  onSwitchToItems: () => void;
  onRefreshAnalytics?: () => void | Promise<void>;
}

type StudentFilter = "ALL" | AssignmentStudentStatus;

function formatDurationMinutes(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 60) return `${seconds} giây`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins}p ${rem}s` : `${mins} phút`;
}

function StudentStatusBadge({ student }: { student: AssignmentStudentRow }) {
  if (student.status === "SUBMITTED") {
    const tone = student.isLate
      ? "bg-warning-soft text-warning-ink border-warning/30"
      : "bg-success-soft text-success-ink border-success/30";
    return (
      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${tone}`}>
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{student.isLate ? "Nộp muộn" : "Đã nộp"}</span>
      </span>
    );
  }
  if (student.status === "IN_PROGRESS") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-accent-soft text-accent-ink border border-accent/25 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Đang làm</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-subtle text-ink-muted border border-line whitespace-nowrap">
      Chưa nộp
    </span>
  );
}

function IntegrityBadge({ student }: { student: AssignmentStudentRow }) {
  if (student.status !== "SUBMITTED" || student.integrityScore === null) {
    return <span className="text-ink-muted">—</span>;
  }
  const score = student.integrityScore;
  const violations = student.violationsCount ?? 0;

  if (score >= 90 && violations === 0) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-success-soft text-success-ink border border-success/30 text-xs font-semibold tabular-nums whitespace-nowrap">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>{score}%</span>
      </span>
    );
  }
  const isWarning = score >= 70;
  const Icon = isWarning ? AlertTriangle : ShieldAlert;
  const tone = isWarning
    ? "bg-warning-soft text-warning-ink border-warning/30"
    : "bg-phenol-soft text-phenol-ink border-phenol/30";

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold tabular-nums whitespace-nowrap ${tone}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>
        {score}%{violations > 0 ? ` · ${violations} lỗi` : ""}
      </span>
    </span>
  );
}

export function AssignmentOverviewTab({
  analytics,
  onSwitchToItems,
  onRefreshAnalytics,
}: AssignmentOverviewTabProps) {
  const [statusFilter, setStatusFilter] = useState<StudentFilter>("ALL");
  const [waivingStudentId, setWaivingStudentId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const { summary, students, items } = analytics;

  const handleGrantExtraAttempt = async (student: AssignmentStudentRow) => {
    setWaivingStudentId(student.studentId);
    setActionFeedback(null);
    try {
      const res = await fetch(
        `/api/classrooms/${encodeURIComponent(analytics.classroom.id)}/assignments/${encodeURIComponent(analytics.assignment.id)}/reset-attempt`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentId: student.studentId }),
        }
      );
      const json = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !json.ok) {
        setActionFeedback({
          type: "error",
          message: json.error || "Không thể cấp thêm lượt làm bài.",
        });
        return;
      }
      setActionFeedback({
        type: "success",
        message: `${student.fullName}: ${json.message || "Đã cấp thêm 1 lượt làm bài cho học sinh."}`,
      });
      await onRefreshAnalytics?.();
    } catch {
      setActionFeedback({
        type: "error",
        message: "Lỗi kết nối khi cấp thêm lượt làm bài.",
      });
    } finally {
      setWaivingStudentId(null);
    }
  };

  const highErrorItemsCount = useMemo(
    () => items.filter((item) => item.errorRate > 40).length,
    [items]
  );

  const filteredStudents = useMemo(
    () => (statusFilter === "ALL" ? students : students.filter((s) => s.status === statusFilter)),
    [students, statusFilter]
  );

  const distributionTiers = [
    { ...summary.scoreDistribution.gioi, barClass: "bg-success", textClass: "text-success-ink" },
    { ...summary.scoreDistribution.kha, barClass: "bg-accent", textClass: "text-accent-ink" },
    { ...summary.scoreDistribution.trungBinh, barClass: "bg-warning", textClass: "text-warning-ink" },
    { ...summary.scoreDistribution.yeu, barClass: "bg-phenol", textClass: "text-phenol-ink" },
  ];

  const filterOptions: Array<{ id: StudentFilter; label: string; count: number }> = [
    { id: "ALL", label: "Tất cả", count: summary.totalMembers },
    { id: "SUBMITTED", label: "Đã nộp", count: summary.submittedCount },
    { id: "IN_PROGRESS", label: "Đang làm", count: summary.inProgressCount },
    { id: "NOT_STARTED", label: "Chưa nộp", count: summary.notStartedCount },
  ];

  return (
    <div className="space-y-6 animate-panel-in min-w-0">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-card p-4 space-y-1">
          <div className="text-xs text-ink-secondary">Tiến độ nộp bài</div>
          <div className="font-display text-2xl font-bold text-ink tabular-nums">
            {summary.submittedCount} / {summary.totalMembers}
          </div>
          <div className="text-xs text-ink-muted tabular-nums">
            Hoàn thành {summary.completionRate}% · {summary.inProgressCount} đang làm
          </div>
        </div>

        <div className="surface-card p-4 space-y-1">
          <div className="text-xs text-ink-secondary">Điểm trung bình</div>
          <div className="font-display text-2xl font-bold text-accent-ink tabular-nums">
            {summary.avgScore.toFixed(2)} / {analytics.exam.totalScore}
          </div>
          <div className="text-xs text-ink-muted tabular-nums">
            Trung vị: {summary.medianScore.toFixed(2)} điểm
          </div>
        </div>

        <div className="surface-card p-4 space-y-1">
          <div className="text-xs text-ink-secondary">Điểm cao nhất / thấp nhất</div>
          <div className="font-display text-2xl font-bold text-ink tabular-nums">
            <span className="text-success-ink">{summary.highestScore.toFixed(2)}</span>
            <span className="text-ink-muted font-normal mx-1.5">/</span>
            <span className="text-phenol-ink">{summary.lowestScore.toFixed(2)}</span>
          </div>
          <div className="text-xs text-ink-muted tabular-nums">
            Tính trên {summary.submittedCount} học sinh đã nộp
          </div>
        </div>

        <div className="surface-card p-4 space-y-1">
          <div className="text-xs text-ink-secondary">Câu có tỷ lệ sai &gt; 40%</div>
          <div className="font-display text-2xl font-bold text-phenol-ink tabular-nums">
            {highErrorItemsCount} / {items.length} câu
          </div>
          <button
            type="button"
            onClick={onSwitchToItems}
            className="text-xs font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer transition-colors"
          >
            Xem phân tích từng câu
          </button>
        </div>
      </div>

      {/* 4-tier score distribution */}
      <section className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              Phổ điểm 4 mức đánh giá
            </h2>
            <p className="text-xs text-ink-secondary mt-0.5">
              Phân bố điểm tổng theo quy tắc{" "}
              {analytics.assignment.gradingMethod === "LATEST" ? "lần nộp gần nhất" : "điểm cao nhất"}
            </p>
          </div>
          <span className="text-xs font-medium text-ink-secondary tabular-nums">
            Đã nộp: {summary.submittedCount} học sinh
          </span>
        </div>

        <div className="space-y-3">
          {distributionTiers.map((tier) => (
            <div key={tier.key} className="space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-ink">{tier.label}</span>
                <span className={`font-semibold tabular-nums ${tier.textClass}`}>
                  {tier.count} học sinh ({tier.pct.toFixed(1)}%)
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-subtle overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${tier.barClass}`}
                  style={{ width: `${Math.min(100, tier.pct)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Student list table */}
      <section className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
            <Users className="w-5 h-5 text-accent shrink-0" />
            <span>Danh sách bài làm của học sinh</span>
          </h2>

          <div
            role="tablist"
            aria-label="Lọc trạng thái học sinh"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-subtle border border-line"
          >
            {filterOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === opt.id}
                onClick={() => setStatusFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  statusFilter === opt.id
                    ? "bg-surface text-accent-ink shadow-sm"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {opt.label} ({opt.count})
              </button>
            ))}
          </div>
        </div>

        {actionFeedback && (
          <div
            role="status"
            className={`px-4 py-2.5 rounded-xl border text-xs font-medium ${
              actionFeedback.type === "success"
                ? "bg-success-soft text-success-ink border-success/30"
                : "bg-phenol-soft text-phenol-ink border-phenol/30"
            }`}
          >
            {actionFeedback.message}
          </div>
        )}

        <div className="surface-card overflow-hidden">
          <div className="w-full max-w-full overflow-x-auto">
            <table className="w-full min-w-[780px] text-left border-collapse text-sm">
              <thead>
                <tr className="bg-subtle text-ink-secondary border-b border-line text-xs">
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Học sinh</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Trạng thái</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Phần I</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Phần II</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Phần III</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Tổng điểm</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Lượt làm</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Thời gian</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Độ tin cậy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 px-4 text-center text-ink-muted">
                      Không có học sinh nào ở trạng thái đã chọn.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((st) => (
                    <tr key={st.studentId} className="hover:bg-subtle/60 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-ink">{st.fullName}</div>
                        <div className="text-xs text-ink-muted">{st.email}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StudentStatusBadge student={st} />
                      </td>
                      <td className="py-3 px-4 tabular-nums text-ink-secondary whitespace-nowrap">
                        {st.part1Score !== null ? st.part1Score.toFixed(2) : "—"}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-ink-secondary whitespace-nowrap">
                        {st.part2Score !== null ? st.part2Score.toFixed(2) : "—"}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-ink-secondary whitespace-nowrap">
                        {st.part3Score !== null ? st.part3Score.toFixed(2) : "—"}
                      </td>
                      <td className="py-3 px-4 font-display font-bold text-base text-accent-ink tabular-nums whitespace-nowrap">
                        {st.totalScore !== null ? st.totalScore.toFixed(2) : "—"}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-ink-secondary whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span>{st.attemptsCount > 0 ? `${st.attemptsCount} lượt` : "—"}</span>
                          {analytics.assignment.maxAttempts > 0 && st.expiredAttemptsCount > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-warning-soft text-warning-ink border border-warning/30 text-[11px] font-semibold">
                                Hết giờ: {st.expiredAttemptsCount}
                              </span>
                              <button
                                type="button"
                                disabled={waivingStudentId === st.studentId}
                                onClick={() => void handleGrantExtraAttempt(st)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-soft text-accent-ink border border-accent/25 hover:bg-accent hover:text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3 shrink-0" />
                                <span>
                                  {waivingStudentId === st.studentId
                                    ? "Đang cấp..."
                                    : "Cấp thêm 1 lượt"}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 tabular-nums text-ink-secondary whitespace-nowrap">
                        {formatDurationMinutes(st.timeSpentSeconds)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <IntegrityBadge student={st} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
