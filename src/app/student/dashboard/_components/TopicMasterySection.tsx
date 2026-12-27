"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Layers,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { resolveThemeAccent } from "@/lib/theme-accents";
import type { TopicMasteryItem, TopicMasteryResult } from "@/lib/student-mastery";

type GradeFilter = "ALL" | 10 | 11 | 12;

function getStatusBadge(item: TopicMasteryItem): { label: string; cls: string; barColor: string } {
  if (item.status === "MASTERED") {
    return {
      label: "Thông thạo",
      cls: "bg-success-soft text-success-ink",
      barColor: "#16A34A",
    };
  }
  if (item.status === "DEVELOPING") {
    return {
      label: "Đang tiến bộ",
      cls: "bg-warning-soft text-warning-ink",
      barColor: "#D97706",
    };
  }
  if (item.status === "WEAK") {
    return {
      label: "Cần ưu tiên",
      cls: "bg-phenol-soft text-phenol-ink",
      barColor: "#E11D48",
    };
  }
  return {
    label: "Chưa bắt đầu",
    cls: "bg-subtle text-ink-muted",
    barColor: "#94A3B8",
  };
}

export function TopicMasterySection() {
  const [data, setData] = useState<TopicMasteryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>("ALL");

  useEffect(() => {
    let cancelled = false;
    const loadMastery = async () => {
      try {
        const res = await fetch("/api/student/mastery", { cache: "no-store" });
        const json = (await res.json()) as { ok?: boolean } & Partial<TopicMasteryResult>;
        if (!cancelled && res.ok && json.ok && Array.isArray(json.topics)) {
          setData({
            topics: json.topics,
            weakestTopics: json.weakestTopics ?? [],
            summary: json.summary ?? {
              totalTopics: json.topics.length,
              startedTopics: 0,
              masteredTopics: 0,
              activeMistakesTotal: 0,
              averageMastery: null,
            },
          });
        }
      } catch {
        // Giữ trải nghiệm yên tĩnh nếu mất mạng cục bộ
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadMastery();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <section className="surface-card rounded-3xl p-6 text-center text-sm text-ink-secondary">
        <Loader2 className="w-5 h-5 text-accent animate-spin mx-auto mb-2" />
        Đang tính toán bản đồ độ thông thạo 13 chuyên đề...
      </section>
    );
  }

  if (!data || data.topics.length === 0) {
    return null;
  }

  const visibleTopics =
    gradeFilter === "ALL"
      ? data.topics
      : data.topics.filter((topic) => topic.grade === gradeFilter);

  return (
    <section
      aria-label="Bản đồ độ thông thạo 13 chuyên đề"
      className="surface-card rounded-3xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-ink flex items-center gap-2">
            <Layers className="w-5 h-5 text-accent shrink-0" />
            <span>Bản đồ thông thạo 13 chuyên đề GDPT 2018</span>
          </h2>
          <p className="text-sm text-ink-secondary mt-0.5 tabular-nums">
            Tổng hợp 70% độ chính xác đề thi và 30% tiến độ bài giảng • Đã thông thạo{" "}
            <strong className="text-ink font-semibold">
              {data.summary.masteredTopics}/{data.summary.totalTopics}
            </strong>{" "}
            chuyên đề
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Lọc chuyên đề theo khối lớp"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line"
        >
          {(
            [
              { value: "ALL", label: `Tất cả ${data.summary.totalTopics}` },
              { value: 10, label: "Khối 10" },
              { value: 11, label: "Khối 11" },
              { value: 12, label: "Khối 12" },
            ] as const
          ).map((tab) => (
            <button
              key={String(tab.value)}
              type="button"
              role="tab"
              aria-selected={gradeFilter === tab.value}
              onClick={() => setGradeFilter(tab.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                gradeFilter === tab.value
                  ? "bg-surface text-accent-ink border border-line"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top 2 Weakest Topics Callout */}
      {data.weakestTopics.length > 0 && (
        <div className="p-4 sm:p-5 rounded-2xl bg-phenol-soft border border-phenol/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-phenol-ink flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Ưu tiên củng cố ngay (2 chuyên đề yếu nhất)</span>
            </h3>
            <Link
              href="/student/mistakes"
              className="text-xs font-semibold text-phenol-ink hover:underline inline-flex items-center gap-1"
            >
              <span>Mở toàn bộ kho lỗi sai</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.weakestTopics.map((topic) => {
              const lessonHref = topic.firstLessonSlug
                ? `/student/learn/${topic.firstLessonSlug}`
                : `/student/learn?grade=${topic.grade}#${topic.code}`;
              return (
                <div
                  key={topic.topicId}
                  className="p-3.5 rounded-xl bg-surface border border-phenol/20 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">
                        Lớp {topic.grade} • {topic.title}
                      </div>
                      <div className="text-xs text-ink-secondary mt-0.5 tabular-nums">
                        Độ thông thạo:{" "}
                        <strong className="text-phenol-ink">
                          {topic.masteryScore !== null ? `${topic.masteryScore}%` : "Chưa đo"}
                        </strong>{" "}
                        • {topic.activeMistakeCount} lỗi cần gỡ
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={lessonHref}
                      className="h-8 px-3 rounded-lg bg-accent-soft hover:bg-accent/15 text-accent-ink text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>Ôn bài giảng</span>
                    </Link>
                    <Link
                      href={`/student/mistakes?topicId=${topic.topicId}`}
                      className="h-8 px-3 rounded-lg bg-phenol-soft hover:bg-phenol/15 text-phenol-ink text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>Gỡ lỗi sai</span>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mastery Bars Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {visibleTopics.map((topic) => {
          const accent = resolveThemeAccent(topic.colorAccent);
          const badge = getStatusBadge(topic);
          const pct = topic.masteryScore ?? 0;
          const lessonHref = topic.firstLessonSlug
            ? `/student/learn/${topic.firstLessonSlug}`
            : `/student/learn?grade=${topic.grade}#${topic.code}`;

          return (
            <div
              key={topic.topicId}
              className="p-4 rounded-2xl bg-subtle border border-line space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-9 h-9 rounded-xl font-display font-bold text-sm flex items-center justify-center shrink-0 tabular-nums"
                    style={{ backgroundColor: accent.soft, color: accent.ink }}
                  >
                    {topic.elementSymbol}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink truncate">{topic.title}</div>
                    <div className="text-xs text-ink-muted tabular-nums">
                      Lớp {topic.grade} • Bài giảng {topic.completedLessons}/{topic.totalLessons}
                      {topic.examAccuracyPct !== null
                        ? ` • Đề thi ${Math.round(topic.examAccuracyPct)}%`
                        : ""}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-display text-sm font-bold text-ink tabular-nums">
                    {topic.masteryScore !== null ? `${topic.masteryScore}%` : "—"}
                  </div>
                  <span
                    className={`inline-block mt-0.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>
              </div>

              <div className="w-full h-2 rounded-full bg-surface border border-line overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${pct}%`, backgroundColor: badge.barColor }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <Link
                  href={lessonHref}
                  className="text-accent hover:text-accent-hover font-medium hover:underline"
                >
                  Ôn bài giảng
                </Link>
                {topic.activeMistakeCount > 0 ? (
                  <Link
                    href={`/student/mistakes?topicId=${topic.topicId}`}
                    className="text-phenol-ink font-semibold hover:underline tabular-nums"
                  >
                    Gỡ {topic.activeMistakeCount} lỗi sai
                  </Link>
                ) : (
                  <span className="text-ink-muted">Không có lỗi sai tồn đọng</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
