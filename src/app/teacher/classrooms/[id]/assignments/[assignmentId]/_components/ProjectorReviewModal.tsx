"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Filter,
  Lightbulb,
  ShieldCheck,
  X,
} from "lucide-react";
import { ChemFormula } from "@/components/chem/ChemFormula";
import type { AssignmentItemAnalytics } from "@/lib/assignment-analytics";

/**
 * STRICT ANONYMIZATION BY TYPE:
 * Props chỉ nhận thống kê câu hỏi ẩn danh — không nhận danh sách học sinh,
 * họ tên, email hay bài nộp cá nhân.
 */
export interface ProjectorReviewModalProps {
  isOpen: boolean;
  assignmentTitle: string;
  examCode: string;
  submittedCount: number;
  items: AssignmentItemAnalytics[];
  initialQuestionId?: string | null;
  onClose: () => void;
}

const PART_NAMES: Record<1 | 2 | 3, string> = {
  1: "Phần I · Trắc nghiệm 4 lựa chọn",
  2: "Phần II · Đúng / Sai",
  3: "Phần III · Trả lời ngắn",
};
const OPTION_KEYS: Array<"A" | "B" | "C" | "D"> = ["A", "B", "C", "D"];

function ProjectorQuestionBody({
  item,
  showAnswer,
  showClassStats,
}: {
  item: AssignmentItemAnalytics;
  showAnswer: boolean;
  showClassStats: boolean;
}) {
  if (item.type === "MULTIPLE_CHOICE") {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {OPTION_KEYS.map((key) => {
            const isCorrect = showAnswer && item.correctOption === key;
            const bucket = item.optionDistribution[key];
            return (
              <div
                key={key}
                className={`p-4 rounded-2xl border-2 space-y-2 transition-colors ${
                  isCorrect ? "bg-success-soft border-success text-ink" : "bg-surface border-line text-ink"
                }`}
              >
                <div className="text-xl leading-relaxed flex items-start gap-2.5">
                  <span className={`font-display font-bold shrink-0 ${isCorrect ? "text-success-ink" : "text-accent-ink"}`}>{key}.</span>
                  <div className="flex-1 min-w-0">
                    <ChemFormula content={item.options[key] || ""} />
                  </div>
                </div>
                {showClassStats && (
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-sm text-ink-secondary tabular-nums">
                      <span>Tỷ lệ lớp chọn</span>
                      <strong className="font-semibold text-ink">{bucket.pct.toFixed(1)}% ({bucket.count} lượt)</strong>
                    </div>
                    <div className="w-full h-2 rounded-full bg-subtle overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-200 ${isCorrect ? "bg-success" : "bg-accent"}`}
                        style={{ width: `${Math.min(100, bucket.pct)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {showClassStats && item.optionDistribution.BLANK.count > 0 && (
          <div className="text-sm text-ink-secondary tabular-nums px-1">
            Bỏ trống: {item.optionDistribution.BLANK.pct.toFixed(1)}% ({item.optionDistribution.BLANK.count} lượt)
          </div>
        )}
      </div>
    );
  }

  if (item.type === "TRUE_FALSE_GROUP") {
    return (
      <div className="space-y-3">
        {item.statements.map((st) => (
          <div key={st.key} className="p-4 rounded-2xl bg-surface border-2 border-line space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="text-xl leading-relaxed text-ink flex-1 min-w-0">
                <strong className="font-display font-bold text-accent-ink mr-2">{st.key})</strong>
                <ChemFormula content={st.text} />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {showClassStats && (
                  <span className="px-3 py-1 rounded-full bg-subtle text-ink-secondary text-sm font-semibold tabular-nums">
                    Sai: {st.errorRate.toFixed(1)}%
                  </span>
                )}
                {showAnswer && (
                  <span className={`px-3 py-1 rounded-full text-sm font-bold border ${st.isTrue ? "bg-success-soft text-success-ink border-success/40" : "bg-phenol-soft text-phenol-ink border-phenol/40"}`}>
                    {st.isTrue ? "Đúng" : "Sai"}
                  </span>
                )}
              </div>
            </div>
            {showAnswer && st.trapExplanation && (
              <div className="text-base text-ink-secondary pt-2 border-t border-line leading-relaxed">
                <strong className="text-ink font-semibold">Giải thích: </strong>
                <ChemFormula content={st.trapExplanation} />
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {showClassStats && (
        <div className="p-4 rounded-2xl bg-surface border border-line space-y-3">
          <div className="flex flex-wrap items-center gap-6 text-base tabular-nums">
            <span className="text-success-ink font-semibold">Làm đúng: {item.correctCount}</span>
            <span className="text-phenol-ink font-semibold">Điền sai: {item.wrongCount}</span>
            <span className="text-ink-muted font-semibold">Bỏ trống: {item.blankCount}</span>
          </div>
          {item.topWrongAnswers.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-secondary font-medium">Đáp án sai phổ biến:</span>
              {item.topWrongAnswers.map((wa) => (
                <span key={wa.value} className="px-3 py-1 rounded-lg bg-phenol-soft text-phenol-ink border border-phenol/30 font-semibold tabular-nums">
                  {wa.value} ({wa.count})
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {showAnswer && (
        <div className="p-5 rounded-2xl bg-success-soft border-2 border-success text-xl font-display font-bold text-success-ink tabular-nums">
          Đáp án chuẩn: {item.expectedValue !== null ? item.expectedValue : "Chưa thiết lập"}
          {item.unit ? ` ${item.unit}` : ""} (dung sai ±{item.tolerance})
        </div>
      )}
    </div>
  );
}

export function ProjectorReviewModal({
  isOpen,
  assignmentTitle,
  examCode,
  submittedCount,
  items,
  initialQuestionId,
  onClose,
}: ProjectorReviewModalProps) {
  const [onlyHighError, setOnlyHighError] = useState(false);
  const [showClassStats, setShowClassStats] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);

  const visibleItems = useMemo(
    () => (onlyHighError ? items.filter((item) => item.errorRate > 40) : items),
    [items, onlyHighError]
  );

  useEffect(() => {
    if (!isOpen) return;
    setOnlyHighError(false);
    setShowAnswer(false);
    setShowClassStats(false);
    const idx = initialQuestionId ? items.findIndex((i) => i.questionId === initialQuestionId) : 0;
    setCurrentIndex(idx >= 0 ? idx : 0);
  }, [isOpen, initialQuestionId, items]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const safeIndex = visibleItems.length > 0 ? Math.min(currentIndex, visibleItems.length - 1) : 0;
  const currentItem = visibleItems[safeIndex] ?? null;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setShowAnswer(false);
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setShowAnswer(false);
        setCurrentIndex((prev) => Math.min(Math.max(0, visibleItems.length - 1), prev + 1));
      } else if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        setShowAnswer((prev) => !prev);
      } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLAnchorElement)) {
        e.preventDefault();
        setShowAnswer((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose, visibleItems.length]);

  if (!isOpen) return null;

  const toggleHighError = () => {
    setOnlyHighError((prev) => !prev);
    setCurrentIndex(0);
    setShowAnswer(false);
  };
  const stepSlide = (delta: number) => {
    setShowAnswer(false);
    setCurrentIndex((prev) => Math.min(Math.max(0, visibleItems.length - 1), Math.max(0, prev + delta)));
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Chế độ chiếu chữa bài ẩn danh" className="fixed inset-0 z-50 bg-canvas text-ink flex flex-col">
      <header className="bg-surface border-b border-line px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="px-2.5 py-1 rounded-lg bg-subtle border border-line font-code text-xs font-semibold text-ink shrink-0">{examCode}</span>
          <h2 className="font-display text-base sm:text-lg font-bold text-ink truncate">{assignmentTitle}</h2>
          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success-soft text-success-ink border border-success/30 text-xs font-semibold shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Đã ẩn danh học sinh</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleHighError}
            aria-pressed={onlyHighError}
            className={`h-9 px-3 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              onlyHighError ? "bg-phenol-soft text-phenol-ink border-phenol/40" : "bg-surface text-ink-secondary border-line-strong hover:bg-subtle"
            }`}
          >
            <Filter className="w-4 h-4 shrink-0" />
            <span>Chỉ chiếu câu sai &gt; 40%</span>
          </button>
          <button
            type="button"
            onClick={() => setShowClassStats((prev) => !prev)}
            aria-pressed={showClassStats}
            className={`h-9 px-3 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              showClassStats ? "bg-accent-soft text-accent-ink border-accent/40" : "bg-surface text-ink-secondary border-line-strong hover:bg-subtle"
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>{showClassStats ? "Ẩn thống kê % lớp chọn" : "Hiện thống kê % lớp chọn"}</span>
          </button>
          <button type="button" onClick={onClose} className="h-9 px-3 rounded-xl bg-subtle hover:bg-phenol-soft text-ink hover:text-phenol-ink text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer">
            <X className="w-4 h-4" />
            <span>Đóng (Esc)</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-10 py-8">
        <div className="max-w-5xl mx-auto space-y-6">
          {!currentItem ? (
            <div className="surface-card p-12 text-center space-y-3">
              <p className="text-xl font-display font-bold text-ink">Không có câu hỏi nào có tỷ lệ sai lớn hơn 40%.</p>
              <button type="button" onClick={toggleHighError} className="btn-secondary text-sm">Hiển thị lại toàn bộ câu hỏi</button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-display text-2xl sm:text-3xl font-bold text-accent-ink tabular-nums">Câu {currentItem.orderIndex}</span>
                  <span className="px-3 py-1 rounded-xl bg-subtle text-ink-secondary text-sm font-semibold">{PART_NAMES[currentItem.partNumber]}</span>
                  {showClassStats && (
                    <span className="px-3 py-1 rounded-full bg-phenol-soft text-phenol-ink border border-phenol/30 text-sm font-semibold tabular-nums">
                      Tỷ lệ sai: {currentItem.errorRate.toFixed(1)}% ({submittedCount} bài nộp)
                    </span>
                  )}
                </div>
                <span className="text-sm font-semibold text-ink-muted tabular-nums">Slide {safeIndex + 1} / {visibleItems.length}</span>
              </div>

              <div className="p-6 sm:p-8 rounded-3xl bg-surface border border-line text-xl sm:text-2xl leading-relaxed text-ink">
                <ChemFormula content={currentItem.stem} />
              </div>

              <ProjectorQuestionBody item={currentItem} showAnswer={showAnswer} showClassStats={showClassStats} />

              {showAnswer && (
                <div className="p-6 rounded-2xl bg-accent-soft border border-accent/25 space-y-3">
                  <div className="flex items-center gap-2 font-display text-lg font-bold text-accent-ink">
                    <Lightbulb className="w-5 h-5 shrink-0" />
                    <span>Lời giải chi tiết</span>
                  </div>
                  <div className="text-lg sm:text-xl text-ink leading-relaxed">
                    <ChemFormula content={currentItem.explanation} />
                  </div>
                  {currentItem.conservationMethod && (
                    <div className="text-base text-ink-secondary pt-2 border-t border-accent/20">
                      <strong className="text-ink font-semibold">Phương pháp: </strong>
                      {currentItem.conservationMethod}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <footer className="bg-surface border-t border-line px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <button type="button" disabled={safeIndex <= 0} onClick={() => stepSlide(-1)} className="btn-secondary text-sm">
          <ChevronLeft className="w-4 h-4" />
          <span>Câu trước (←)</span>
        </button>
        <button type="button" disabled={!currentItem} onClick={() => setShowAnswer((prev) => !prev)} className="btn-primary text-sm">
          {showAnswer ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          <span>{showAnswer ? "Ẩn đáp án & lời giải (Space)" : "Hiện đáp án & lời giải (Space)"}</span>
        </button>
        <button type="button" disabled={safeIndex >= visibleItems.length - 1} onClick={() => stepSlide(1)} className="btn-secondary text-sm">
          <span>Câu tiếp (→)</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </footer>
    </div>
  );
}
