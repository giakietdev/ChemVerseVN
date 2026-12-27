"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Calendar,
  Download,
  MonitorPlay,
  Users,
} from "lucide-react";
import type { AssignmentAnalyticsResult } from "@/lib/assignment-analytics";
import { AssignmentOverviewTab } from "./_components/AssignmentOverviewTab";
import { AssignmentItemAnalysisTab } from "./_components/AssignmentItemAnalysisTab";
import { ProjectorReviewModal } from "./_components/ProjectorReviewModal";

type ActiveTab = "OVERVIEW" | "ITEMS";

export default function TeacherAssignmentAnalyticsPage({
  params,
}: {
  params: Promise<{ id: string; assignmentId: string }>;
}) {
  const { id, assignmentId } = use(params);

  const [analytics, setAnalytics] = useState<AssignmentAnalyticsResult | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("OVERVIEW");
  const [projectorOpen, setProjectorOpen] = useState(false);
  const [projectorStartId, setProjectorStartId] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/classrooms/${encodeURIComponent(id)}/assignments/${encodeURIComponent(assignmentId)}/analytics`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        analytics?: AssignmentAnalyticsResult;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.analytics) {
        setError(json.error || "Không thể tải dữ liệu phân tích bài kiểm tra.");
        return;
      }
      setAnalytics(json.analytics);
    } catch {
      setError("Lỗi kết nối khi tải dữ liệu phân tích bài kiểm tra.");
    } finally {
      setLoading(false);
    }
  }, [id, assignmentId]);

  useEffect(() => {
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const handleDownloadCsv = useCallback(() => {
    window.open(
      `/api/classrooms/${encodeURIComponent(id)}/assignments/${encodeURIComponent(assignmentId)}/analytics?format=csv`,
      "_blank"
    );
  }, [id, assignmentId]);

  const handleOpenProjector = useCallback((questionId?: string) => {
    setProjectorStartId(questionId ?? null);
    setProjectorOpen(true);
  }, []);

  if (loading) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-20 text-center text-ink-secondary text-sm">
        <div className="w-9 h-9 border-2 border-accent border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        Đang tải dữ liệu phân tích bài kiểm tra...
      </main>
    );
  }

  if (error || !analytics) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-16 space-y-6">
        <Link
          href={`/teacher/classrooms/${id}`}
          className="inline-flex items-center gap-2 text-sm font-medium text-ink-secondary hover:text-accent transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại lớp học</span>
        </Link>

        <div className="surface-card p-6 flex items-start gap-3 text-phenol-ink bg-phenol-soft border-phenol/30">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-2">
            <p className="font-semibold text-sm">
              {error || "Không tìm thấy bài kiểm tra."}
            </p>
            <button
              type="button"
              onClick={() => void fetchAnalytics()}
              className="btn-secondary text-xs"
            >
              Thử tải lại
            </button>
          </div>
        </div>
      </main>
    );
  }

  const gradingLabel =
    analytics.assignment.gradingMethod === "LATEST"
      ? "Lấy điểm lần cuối"
      : "Lấy điểm cao nhất";

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-24 space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center justify-between gap-3">
        <Link
          href={`/teacher/classrooms/${analytics.classroom.id}`}
          className="inline-flex items-center gap-2 text-sm font-medium text-ink-secondary hover:text-accent transition-colors"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>
            Quay lại lớp {analytics.classroom.name} (
            <span className="font-code">{analytics.classroom.classCode}</span>)
          </span>
        </Link>
      </div>

      {/* Assignment Header Card */}
      <section className="surface-card p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-subtle text-ink border border-line text-xs font-code font-semibold">
              {analytics.exam.code}
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-accent-soft text-accent-ink border border-accent/20 text-xs font-medium">
              {gradingLabel}
            </span>
            <span className="text-xs text-ink-muted tabular-nums">
              {analytics.exam.questionCount} câu ·{" "}
              {analytics.exam.durationMinutes} phút
            </span>
          </div>

          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink">
            {analytics.assignment.title}
          </h1>

          <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Calendar className="w-3.5 h-3.5 text-ink-muted shrink-0" />
              Hạn nộp:{" "}
              <strong className="font-semibold text-ink">
                {new Date(analytics.assignment.dueDate).toLocaleString("vi-VN")}
              </strong>
            </span>
            <span className="tabular-nums">
              Đã nộp:{" "}
              <strong className="font-semibold text-ink">
                {analytics.summary.submittedCount} /{" "}
                {analytics.summary.totalMembers}
              </strong>{" "}
              học sinh
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="btn-secondary text-sm"
          >
            <Download className="w-4 h-4 shrink-0 text-ink-muted" />
            <span>Xuất CSV điểm</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenProjector()}
            className="btn-primary text-sm"
          >
            <MonitorPlay className="w-4 h-4 shrink-0" />
            <span>Chiếu chữa bài</span>
          </button>
        </div>
      </section>

      {/* Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Phân tích bài kiểm tra"
        className="flex items-center gap-1 border-b border-line overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "OVERVIEW"}
          onClick={() => setActiveTab("OVERVIEW")}
          className={`shrink-0 whitespace-nowrap px-4 py-3 text-sm flex items-center gap-2 border-b-2 -mb-px transition-colors cursor-pointer ${
            activeTab === "OVERVIEW"
              ? "border-accent text-accent-ink font-semibold bg-accent-soft/50 rounded-t-xl"
              : "border-transparent text-ink-secondary hover:text-ink hover:bg-subtle/70 font-medium rounded-t-xl"
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>Tổng quan &amp; Danh sách HS</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "ITEMS"}
          onClick={() => setActiveTab("ITEMS")}
          className={`shrink-0 whitespace-nowrap px-4 py-3 text-sm flex items-center gap-2 border-b-2 -mb-px transition-colors cursor-pointer ${
            activeTab === "ITEMS"
              ? "border-accent text-accent-ink font-semibold bg-accent-soft/50 rounded-t-xl"
              : "border-transparent text-ink-secondary hover:text-ink hover:bg-subtle/70 font-medium rounded-t-xl"
          }`}
        >
          <BarChart3 className="w-4 h-4 shrink-0" />
          <span>Phân tích từng câu</span>
          <span className="px-2 py-0.5 rounded-full bg-subtle text-ink-muted text-xs tabular-nums">
            {analytics.items.length}
          </span>
        </button>
      </div>

      {/* Tab Panels */}
      {activeTab === "OVERVIEW" ? (
        <AssignmentOverviewTab
          analytics={analytics}
          onSwitchToItems={() => setActiveTab("ITEMS")}
          onRefreshAnalytics={fetchAnalytics}
        />
      ) : (
        <AssignmentItemAnalysisTab
          items={analytics.items}
          submittedCount={analytics.summary.submittedCount}
          onOpenProjectorAt={(qId) => handleOpenProjector(qId)}
        />
      )}

      {/* Anonymized Classroom Projector Modal (strictly aggregate item stats only) */}
      <ProjectorReviewModal
        isOpen={projectorOpen}
        assignmentTitle={analytics.assignment.title}
        examCode={analytics.exam.code}
        submittedCount={analytics.summary.submittedCount}
        items={analytics.items}
        initialQuestionId={projectorStartId}
        onClose={() => setProjectorOpen(false)}
      />
    </main>
  );
}
