"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, BookOpen, Check, CheckCircle2, Filter, Loader2, RotateCcw, Sparkles, XCircle, Zap,
} from "lucide-react";
import { ChemFormula } from "@/components/chem/ChemFormula";
import { resolveThemeAccent } from "@/lib/theme-accents";
import type {
  MistakeReviewResult, SafeStudentMistakeItem, SafeStudentMistakesResult,
} from "@/lib/student-mistakes";

interface MistakeNotebookTabProps {
  selectedTopicId: string;
  onTopicChange: (topicId: string) => void;
  onStartBlitz: () => void;
}

type StatusFilter = "ACTIVE" | "MASTERED" | "ALL";

function MistakeAnswerControls({
  item,
  draft,
  onSelect,
}: {
  item: SafeStudentMistakeItem;
  draft: string | boolean | undefined;
  onSelect: (val: string | boolean) => void;
}) {
  if (item.partNumber === 1 && item.options) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {(["A", "B", "C", "D"] as const)
          .filter((k) => item.options?.[k] !== undefined)
          .map((optKey) => {
            const selected = draft === optKey;
            return (
              <button
                key={optKey}
                type="button"
                onClick={() => onSelect(optKey)}
                className={`p-3 rounded-xl border text-left text-sm flex items-start gap-2.5 cursor-pointer transition-colors ${
                  selected
                    ? "bg-accent-soft border-accent text-ink font-medium"
                    : "bg-subtle/50 border-line hover:border-line-strong text-ink-secondary hover:text-ink"
                }`}
              >
                <span className={`w-6 h-6 rounded-lg text-xs font-semibold flex items-center justify-center shrink-0 ${selected ? "bg-accent text-white" : "bg-surface border border-line-strong text-ink"}`}>
                  {optKey}
                </span>
                <span className="min-w-0 break-words"><ChemFormula content={item.options?.[optKey] || ""} /></span>
              </button>
            );
          })}
      </div>
    );
  }
  if (item.partNumber === 2) {
    return (
      <div className="flex flex-wrap items-center gap-2.5">
        {[{ val: true, label: "Đúng" }, { val: false, label: "Sai" }].map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => onSelect(opt.val)}
            className={`h-10 px-5 rounded-xl border text-sm font-semibold cursor-pointer transition-colors ${
              draft === opt.val
                ? opt.val ? "bg-success text-white border-success" : "bg-phenol text-white border-phenol"
                : "bg-subtle border-line-strong text-ink hover:bg-surface"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <input
        type="text"
        value={typeof draft === "string" ? draft : ""}
        onChange={(e) => onSelect(e.target.value)}
        placeholder="Nhập đáp số (VD: 12.5 hoặc 12,5)..."
        className="h-10 px-3.5 rounded-xl bg-surface border border-line-strong text-sm text-ink placeholder:text-ink-muted tabular-nums focus:border-accent focus:outline-none w-64"
      />
      {item.shortAnswerUnit && <span className="text-sm text-ink-muted">{item.shortAnswerUnit}</span>}
    </div>
  );
}

function MistakeReviewFeedback({ feedback }: { feedback: MistakeReviewResult }) {
  const msg = feedback.mastered
    ? "Chính xác — đã đạt 2 lần đúng liên tiếp và chuyển sang Đã thông thạo."
    : feedback.isCorrect
      ? `Chính xác — tiến độ ${feedback.consecutiveRight}/2 lần đúng liên tiếp.`
      : `Chưa chính xác — đáp án đúng là ${feedback.correctAnswer || "xem giải thích"}.`;
  return (
    <div className={`p-4 rounded-xl border text-sm space-y-1.5 ${feedback.isCorrect ? "bg-success-soft border-success/30 text-ink" : "bg-phenol-soft border-phenol/30 text-ink"}`}>
      <div className={`font-semibold inline-flex items-center gap-1.5 ${feedback.isCorrect ? "text-success-ink" : "text-phenol-ink"}`}>
        {feedback.isCorrect ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
        <span>{msg}</span>
      </div>
      {feedback.trapExplanation && <div className="text-xs text-ink-secondary"><strong>Điểm dễ nhầm:</strong> <ChemFormula content={feedback.trapExplanation} /></div>}
      {feedback.explanation && <div className="text-xs text-ink-secondary leading-relaxed"><strong>Giải thích:</strong> <ChemFormula content={feedback.explanation} /></div>}
    </div>
  );
}

function MistakeCard({
  item, draft, feedback, isBusy, onDraftChange, onReview,
}: {
  item: SafeStudentMistakeItem;
  draft: string | boolean | undefined;
  feedback?: MistakeReviewResult;
  isBusy: boolean;
  onDraftChange: (val: string | boolean) => void;
  onReview: (markMastered: boolean) => void;
}) {
  const accent = resolveThemeAccent(item.topicColorAccent);
  const partLabel =
    item.partNumber === 1 ? "Phần I • Trắc nghiệm" : item.partNumber === 2 ? `Phần II • Mệnh đề ${item.subKey})` : "Phần III • Trả lời ngắn";

  return (
    <article className="surface-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {item.topicTitle && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold" style={{ backgroundColor: accent.soft, color: accent.ink }}>
              <span className="font-display">{item.topicElementSymbol || "Ch"}</span>
              <span>{item.topicTitle}</span>
            </span>
          )}
          <span className="px-2.5 py-1 rounded-lg bg-subtle text-ink-secondary text-xs font-medium">{partLabel}</span>
          <span className="px-2.5 py-1 rounded-lg bg-phenol-soft text-phenol-ink text-xs font-semibold tabular-nums">Sai {item.wrongCount} lần</span>
        </div>
        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums ${item.status === "MASTERED" ? "bg-success-soft text-success-ink" : "bg-accent-soft text-accent-ink"}`}>
          {item.status === "MASTERED" ? (<><CheckCircle2 className="w-3.5 h-3.5 shrink-0" /><span>Đã thông thạo</span></>) : (<span>Tiến độ: {Math.min(2, item.consecutiveRight)}/2 đúng liên tiếp</span>)}
        </span>
      </div>

      <div className="space-y-2.5">
        <div className="text-base text-ink leading-relaxed overflow-x-auto"><ChemFormula content={item.stem} /></div>
        {item.statement && (
          <div className="p-3.5 rounded-xl bg-subtle border border-line text-sm text-ink leading-relaxed">
            <span className="font-semibold text-accent-ink mr-1.5">Mệnh đề {item.statement.key}):</span>
            <ChemFormula content={item.statement.text} />
          </div>
        )}
      </div>

      <MistakeAnswerControls item={item} draft={draft} onSelect={onDraftChange} />

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={isBusy || draft === undefined || draft === ""} onClick={() => onReview(false)} className="btn-primary text-sm min-h-10 py-2 px-4 disabled:opacity-50">
            {isBusy ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <RotateCcw className="w-4 h-4 shrink-0" />}
            <span>Kiểm tra lại</span>
          </button>
          {item.status !== "MASTERED" && (
            <button type="button" disabled={isBusy} onClick={() => onReview(true)} className="btn-secondary text-sm min-h-10 py-2 px-3.5">
              <Check className="w-4 h-4 text-success shrink-0" />
              <span>Đánh dấu đã vững</span>
            </button>
          )}
        </div>
        {item.examTitle && <span className="text-xs text-ink-muted truncate max-w-xs">Nguồn: {item.examTitle}</span>}
      </div>

      {feedback && <MistakeReviewFeedback feedback={feedback} />}
    </article>
  );
}

export function MistakeNotebookTab({ selectedTopicId, onTopicChange, onStartBlitz }: MistakeNotebookTabProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ACTIVE");
  const [partFilter, setPartFilter] = useState<string>("ALL");
  const [data, setData] = useState<SafeStudentMistakesResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string | boolean>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedbackById, setFeedbackById] = useState<Record<string, MistakeReviewResult>>({});

  const loadMistakes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ status: statusFilter });
      if (selectedTopicId) qs.set("topicId", selectedTopicId);
      if (partFilter !== "ALL") qs.set("partNumber", partFilter);
      const res = await fetch(`/api/student/mistakes?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json()) as { ok?: boolean; error?: string } & Partial<SafeStudentMistakesResult>;
      if (!res.ok || !json.ok) {
        setError(json.error || "Không thể tải danh sách lỗi sai.");
        return;
      }
      setData({
        mistakes: json.mistakes ?? [],
        summary: json.summary ?? { totalCount: 0, activeCount: 0, masteredCount: 0 },
        topics: json.topics ?? [],
      });
    } catch {
      setError("Lỗi kết nối khi tải kho lỗi sai.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selectedTopicId, partFilter]);

  useEffect(() => { void loadMistakes(); }, [loadMistakes]);

  const handleReviewSubmit = async (item: SafeStudentMistakeItem, markMastered = false) => {
    const answer = draftAnswers[item.id];
    if (!markMastered && (answer === undefined || answer === "")) return;
    setSubmittingId(item.id);
    try {
      const res = await fetch("/api/student/mistakes/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mistakeId: item.id, answer: markMastered ? undefined : answer, markMastered }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string } & Partial<MistakeReviewResult>;
      if (!res.ok || !json.ok) { setError(json.error || "Không thể kiểm tra đáp án lúc này."); return; }
      const review = json as MistakeReviewResult;
      setFeedbackById((prev) => ({ ...prev, [item.id]: review }));
      setData((prev) => {
        if (!prev) return prev;
        const deltaMastered = (item.status !== "MASTERED" && review.status === "MASTERED" ? 1 : 0)
          - (item.status === "MASTERED" && review.status === "ACTIVE" ? 1 : 0);
        return {
          ...prev,
          mistakes: prev.mistakes.map((m) =>
            m.id === item.id ? { ...m, consecutiveRight: review.consecutiveRight, wrongCount: review.wrongCount, status: review.status } : m
          ),
          summary: {
            ...prev.summary,
            activeCount: Math.max(0, prev.summary.activeCount - deltaMastered),
            masteredCount: Math.max(0, prev.summary.masteredCount + deltaMastered),
          },
        };
      });
    } finally { setSubmittingId(null); }
  };

  const summary = data?.summary ?? { totalCount: 0, activeCount: 0, masteredCount: 0 };

  return (
    <section className="space-y-5">
      <div className="surface-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-phenol-soft text-phenol-ink font-semibold tabular-nums">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />Cần gỡ: {summary.activeCount}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-success-soft text-success-ink font-semibold tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />Đã thông thạo: {summary.masteredCount}
            </span>
          </div>
          <button type="button" onClick={onStartBlitz} className="btn-secondary text-sm">
            <Zap className="w-4 h-4 text-sodium shrink-0" /><span>Luyện phản xạ Blitz 60s</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-line">
          <div role="tablist" aria-label="Lọc trạng thái lỗi sai" className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line">
            {([{ value: "ACTIVE", label: "Cần gỡ" }, { value: "MASTERED", label: "Đã thông thạo" }, { value: "ALL", label: "Tất cả" }] as const).map((opt) => (
              <button key={opt.value} type="button" role="tab" aria-selected={statusFilter === opt.value} onClick={() => setStatusFilter(opt.value)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${statusFilter === opt.value ? "bg-surface text-accent-ink border border-line" : "text-ink-secondary hover:text-ink"}`}>
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 min-w-[200px] flex-1 sm:flex-initial">
            <Filter className="w-4 h-4 text-ink-muted shrink-0" />
            <select aria-label="Lọc theo chuyên đề" value={selectedTopicId} onChange={(e) => onTopicChange(e.target.value)} className="h-9 px-3 rounded-xl bg-surface border border-line-strong text-sm text-ink focus:border-accent focus:outline-none w-full sm:w-64">
              <option value="">Tất cả chuyên đề</option>
              {(data?.topics ?? []).map((t) => <option key={t.id} value={t.id}>Lớp {t.grade} — {t.title} ({t.activeCount})</option>)}
            </select>
          </div>
          <select aria-label="Lọc theo phần đề thi" value={partFilter} onChange={(e) => setPartFilter(e.target.value)} className="h-9 px-3 rounded-xl bg-surface border border-line-strong text-sm text-ink focus:border-accent focus:outline-none">
            <option value="ALL">Cả 3 phần</option>
            <option value="1">Phần I (Trắc nghiệm)</option>
            <option value="2">Phần II (Đúng/Sai)</option>
            <option value="3">Phần III (Trả lời ngắn)</option>
          </select>
        </div>
      </div>

      {error && <div className="p-4 rounded-2xl bg-phenol-soft border border-phenol/25 text-sm text-phenol-ink">{error}</div>}

      {loading ? (
        <div className="surface-card p-12 text-center text-sm text-ink-secondary">
          <Loader2 className="w-6 h-6 text-accent animate-spin mx-auto mb-2.5" />Đang tải sổ tay lỗi sai...
        </div>
      ) : (data?.mistakes.length ?? 0) === 0 ? (
        <div className="surface-card p-10 text-center space-y-3">
          <Sparkles className="w-8 h-8 text-copper mx-auto" />
          <h2 className="font-display text-lg font-bold text-ink">
            {statusFilter === "ACTIVE" ? "Hiện không còn lỗi sai nào cần gỡ ở bộ lọc này" : "Chưa có mục lỗi sai nào khớp bộ lọc"}
          </h2>
          <p className="text-sm text-ink-secondary max-w-md mx-auto">
            Làm đề thi thử THPT 2025 để hệ thống tự động lưu các câu sai, hoặc thử chế độ Blitz 60s với bộ mệnh đề Đúng/Sai công khai.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button type="button" onClick={onStartBlitz} className="btn-primary text-sm"><Zap className="w-4 h-4 shrink-0" /><span>Chơi Blitz 60s ngay</span></button>
            <Link href="/student/exams" className="btn-secondary text-sm"><BookOpen className="w-4 h-4 shrink-0" /><span>Mở phòng thi 2025</span></Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {data?.mistakes.map((item) => (
            <MistakeCard
              key={item.id}
              item={item}
              draft={draftAnswers[item.id]}
              feedback={feedbackById[item.id]}
              isBusy={submittingId === item.id}
              onDraftChange={(val) => setDraftAnswers((prev) => ({ ...prev, [item.id]: val }))}
              onReview={(mark) => void handleReviewSubmit(item, mark)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
