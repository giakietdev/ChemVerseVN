"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Lightbulb, MonitorPlay } from "lucide-react";
import { ChemFormula } from "@/components/chem/ChemFormula";
import type {
  AssignmentItemAnalytics,
  Part1ItemAnalytics,
  Part2ItemAnalytics,
  Part3ItemAnalytics,
} from "@/lib/assignment-analytics";

interface AssignmentItemAnalysisTabProps {
  items: AssignmentItemAnalytics[];
  submittedCount: number;
  onOpenProjectorAt: (questionId: string) => void;
}

type SortMode = "error_desc" | "order_asc";
type PartFilter = "ALL" | 1 | 2 | 3;

const PART_LABELS: Record<1 | 2 | 3, string> = {
  1: "Phần I · Trắc nghiệm",
  2: "Phần II · Đúng/Sai",
  3: "Phần III · Trả lời ngắn",
};

const OPTION_KEYS: Array<"A" | "B" | "C" | "D"> = ["A", "B", "C", "D"];

function ErrorRateBadge({ errorRate }: { errorRate: number }) {
  const toneClass =
    errorRate > 40
      ? "bg-phenol-soft text-phenol-ink border-phenol/30"
      : errorRate > 20
        ? "bg-warning-soft text-warning-ink border-warning/30"
        : "bg-success-soft text-success-ink border-success/30";
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border tabular-nums ${toneClass}`}>
      Tỷ lệ sai: {errorRate.toFixed(1)}%
    </span>
  );
}

function Part1AnalysisBody({ item }: { item: Part1ItemAnalytics }) {
  let topDistractor: "A" | "B" | "C" | "D" | null = null;
  let maxWrong = 0;
  for (const key of OPTION_KEYS) {
    if (key === item.correctOption) continue;
    if (item.optionDistribution[key].count > maxWrong) {
      maxWrong = item.optionDistribution[key].count;
      topDistractor = key;
    }
  }

  return (
    <div className="space-y-2.5">
      {OPTION_KEYS.map((key) => {
        const bucket = item.optionDistribution[key];
        const isCorrect = item.correctOption === key;
        const isTopDistractor = !isCorrect && key === topDistractor && bucket.count > 0;
        const rowClass = isCorrect
          ? "bg-success-soft border-success/30"
          : isTopDistractor
            ? "bg-phenol-soft border-phenol/30"
            : "bg-subtle border-line";
        const barClass = isCorrect ? "bg-success" : isTopDistractor ? "bg-phenol" : "bg-accent/70";

        return (
          <div key={key} className={`p-3 rounded-xl border space-y-1.5 ${rowClass}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="text-sm text-ink leading-relaxed flex-1 min-w-0">
                <strong className="font-semibold mr-1.5">{key}.</strong>
                <ChemFormula content={item.options[key] || ""} />
              </div>
              <div className="flex items-center gap-2 shrink-0 text-xs font-semibold tabular-nums">
                {isCorrect && (
                  <span className="inline-flex items-center gap-1 text-success-ink">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Đáp án đúng
                  </span>
                )}
                {isTopDistractor && (
                  <span className="inline-flex items-center gap-1 text-phenol-ink">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Nhiễu chọn nhiều
                  </span>
                )}
                <span className="text-ink-secondary">
                  {bucket.count} ({bucket.pct.toFixed(1)}%)
                </span>
              </div>
            </div>
            <div className="w-full h-1.5 rounded-full bg-surface overflow-hidden">
              <div
                className={`h-full rounded-full transition-[width] duration-200 ${barClass}`}
                style={{ width: `${Math.min(100, bucket.pct)}%` }}
              />
            </div>
          </div>
        );
      })}
      {item.optionDistribution.BLANK.count > 0 && (
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-subtle border border-line text-xs text-ink-secondary tabular-nums">
          <span>Bỏ trống (chưa chọn đáp án)</span>
          <strong className="font-semibold text-ink">
            {item.optionDistribution.BLANK.count} HS ({item.optionDistribution.BLANK.pct.toFixed(1)}%)
          </strong>
        </div>
      )}
    </div>
  );
}

function Part2AnalysisBody({ item }: { item: Part2ItemAnalytics }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[580px] text-left border-collapse text-sm">
        <thead>
          <tr className="bg-subtle text-ink-secondary border-b border-line text-xs">
            <th className="py-2.5 px-3 font-semibold">Mệnh đề</th>
            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Đáp án</th>
            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Đúng</th>
            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Sai</th>
            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Bỏ trống</th>
            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Tỷ lệ sai</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line bg-surface">
          {item.statements.map((st) => (
            <tr key={st.key}>
              <td className="py-2.5 px-3 text-ink leading-relaxed">
                <strong className="font-semibold mr-1">{st.key})</strong>
                <ChemFormula content={st.text} />
              </td>
              <td className="py-2.5 px-3 whitespace-nowrap">
                <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${st.isTrue ? "bg-success-soft text-success-ink" : "bg-phenol-soft text-phenol-ink"}`}>
                  {st.isTrue ? "Đúng" : "Sai"}
                </span>
              </td>
              <td className="py-2.5 px-3 tabular-nums text-success-ink font-medium whitespace-nowrap">{st.correctCount}</td>
              <td className="py-2.5 px-3 tabular-nums text-phenol-ink font-medium whitespace-nowrap">{st.wrongCount}</td>
              <td className="py-2.5 px-3 tabular-nums text-ink-muted whitespace-nowrap">{st.blankCount}</td>
              <td className={`py-2.5 px-3 tabular-nums font-semibold whitespace-nowrap ${st.errorRate > 40 ? "text-phenol-ink" : "text-ink"}`}>
                {st.errorRate.toFixed(1)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Part3AnalysisBody({ item }: { item: Part3ItemAnalytics }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-subtle border border-line text-sm">
        <div>
          <span className="text-ink-secondary">Đáp án chuẩn: </span>
          <strong className="font-semibold text-success-ink tabular-nums">
            {item.expectedValue !== null ? item.expectedValue : "Chưa thiết lập"}
            {item.unit ? ` ${item.unit}` : ""}
          </strong>
          <span className="text-xs text-ink-muted ml-1.5 tabular-nums">(dung sai ±{item.tolerance})</span>
        </div>
        <div className="flex items-center gap-3 text-xs font-semibold tabular-nums ml-auto">
          <span className="text-success-ink">Đúng: {item.correctCount}</span>
          <span className="text-phenol-ink">Sai: {item.wrongCount}</span>
          <span className="text-ink-muted">Bỏ trống: {item.blankCount}</span>
        </div>
      </div>
      {item.topWrongAnswers.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-ink-secondary">Các giá trị học sinh điền sai phổ biến nhất:</div>
          <div className="flex flex-wrap gap-2">
            {item.topWrongAnswers.map((wa) => (
              <span key={wa.value} className="px-2.5 py-1 rounded-lg bg-phenol-soft text-phenol-ink border border-phenol/25 text-xs font-semibold tabular-nums">
                {wa.value} · {wa.count} HS
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function AssignmentItemAnalysisTab({
  items,
  submittedCount,
  onOpenProjectorAt,
}: AssignmentItemAnalysisTabProps) {
  const [sortMode, setSortMode] = useState<SortMode>("error_desc");
  const [partFilter, setPartFilter] = useState<PartFilter>("ALL");

  const displayedItems = useMemo(() => {
    const filtered = partFilter === "ALL" ? items : items.filter((item) => item.partNumber === partFilter);
    return [...filtered].sort((a, b) => {
      if (sortMode === "error_desc" && b.errorRate !== a.errorRate) {
        return b.errorRate - a.errorRate;
      }
      return a.partNumber - b.partNumber || a.orderIndex - b.orderIndex;
    });
  }, [items, partFilter, sortMode]);

  return (
    <div className="space-y-5 animate-panel-in min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Lọc theo phần đề thi" className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-subtle border border-line">
          {([
            { id: "ALL", label: "Tất cả" },
            { id: 1, label: "Phần I" },
            { id: 2, label: "Phần II" },
            { id: 3, label: "Phần III" },
          ] as const).map((tab) => (
            <button
              key={String(tab.id)}
              type="button"
              role="tab"
              aria-selected={partFilter === tab.id}
              onClick={() => setPartFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                partFilter === tab.id ? "bg-surface text-accent-ink shadow-sm" : "text-ink-secondary hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div role="tablist" aria-label="Sắp xếp câu hỏi" className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line">
          {([
            { id: "error_desc", label: "Sai nhiều nhất" },
            { id: "order_asc", label: "Thứ tự đề gốc" },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={sortMode === tab.id}
              onClick={() => setSortMode(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                sortMode === tab.id ? "bg-surface text-accent-ink shadow-sm" : "text-ink-secondary hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {submittedCount === 0 && (
        <div className="surface-card p-6 text-sm text-ink-secondary text-center">
          Chưa có học sinh nào nộp bài. Tỷ lệ sai và phân bố phương án sẽ tự động cập nhật khi có bài nộp đầu tiên.
        </div>
      )}

      <div className="space-y-4">
        {displayedItems.map((item) => (
          <article key={item.questionId} className="surface-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display font-bold text-base text-ink tabular-nums">Câu {item.orderIndex}</span>
                <span className="px-2 py-0.5 rounded-md bg-subtle text-ink-secondary text-xs font-medium">
                  {PART_LABELS[item.partNumber]}
                </span>
                <ErrorRateBadge errorRate={item.errorRate} />
              </div>
              <button
                type="button"
                onClick={() => onOpenProjectorAt(item.questionId)}
                className="h-8 px-3 rounded-lg bg-accent-soft hover:bg-accent text-accent-ink hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <MonitorPlay className="w-3.5 h-3.5 shrink-0" />
                <span>Chiếu từ câu này</span>
              </button>
            </div>

            <div className="text-base text-ink leading-relaxed">
              <ChemFormula content={item.stem} />
            </div>

            {item.type === "MULTIPLE_CHOICE" && <Part1AnalysisBody item={item} />}
            {item.type === "TRUE_FALSE_GROUP" && <Part2AnalysisBody item={item} />}
            {item.type === "SHORT_ANSWER" && <Part3AnalysisBody item={item} />}

            {(item.conservationMethod || item.commonMisconception) && (
              <div className="p-3 rounded-xl bg-subtle text-xs text-ink-secondary space-y-1">
                {item.conservationMethod && (
                  <div className="flex items-start gap-2">
                    <Lightbulb className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                    <span><strong className="font-semibold text-ink">Phương pháp giải nhanh: </strong>{item.conservationMethod}</span>
                  </div>
                )}
                {item.commonMisconception && (
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                    <span><strong className="font-semibold text-ink">Lỗi sai phổ biến: </strong>{item.commonMisconception}</span>
                  </div>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
