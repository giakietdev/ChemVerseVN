"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight, Award, CheckCircle2, Clock, Flame, Loader2, Play, RotateCcw, XCircle, Zap,
} from "lucide-react";
import { ChemFormula } from "@/components/chem/ChemFormula";
import type { BlitzDeckItem, BlitzDeckResult, CompleteBlitzResult } from "@/lib/student-mistakes";

interface MistakeBlitzTabProps {
  topicId: string | null;
}

type BlitzPhase = "idle" | "playing" | "finished";

interface LocalAnswerRecord {
  questionId: string;
  subKey: "a" | "b" | "c" | "d";
  answer: boolean;
  isCorrect: boolean;
  trapExplanation: string;
  statementText: string;
}

const BLITZ_DURATION_SECONDS = 60;

function BlitzIdleView({ deck, onStart }: { deck: BlitzDeckResult; onStart: () => void }) {
  return (
    <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <h2 className="font-display text-xl font-bold text-ink flex items-center gap-2">
            <Zap className="w-5 h-5 text-sodium shrink-0" />
            <span>Thử thách phản xạ 60 giây Đúng/Sai</span>
          </h2>
          <p className="text-sm text-ink-secondary leading-relaxed">
            Phán đoán nhanh tối đa 12 mệnh đề Đúng/Sai THPT 2025. Bấm phím{" "}
            <kbd className="px-1.5 py-0.5 rounded bg-subtle border border-line-strong text-xs font-code">D</kbd> (Đúng) hoặc{" "}
            <kbd className="px-1.5 py-0.5 rounded bg-subtle border border-line-strong text-xs font-code">S</kbd> (Sai). Máy chủ tự đối chiếu và cộng tối đa 40 XP mỗi phiên (trần 120 XP/ngày).
          </p>
        </div>
        <button type="button" onClick={onStart} className="btn-primary text-sm shrink-0">
          <Play className="w-4 h-4 shrink-0" /><span>Bắt đầu 60 giây</span>
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
        <div className="p-4 rounded-2xl bg-subtle border border-line">
          <div className="text-xs text-ink-muted">Tổng mệnh đề</div>
          <div className="font-display text-xl font-bold text-ink tabular-nums mt-0.5">{deck.items.length} câu</div>
        </div>
        <div className="p-4 rounded-2xl bg-phenol-soft border border-phenol/20">
          <div className="text-xs text-phenol-ink">Từ lỗi sai đang cần gỡ</div>
          <div className="font-display text-xl font-bold text-phenol-ink tabular-nums mt-0.5">{deck.fromMistakeCount} câu</div>
        </div>
        <div className="p-4 rounded-2xl bg-accent-soft border border-accent/20">
          <div className="text-xs text-accent-ink">Bổ sung từ đề công khai</div>
          <div className="font-display text-xl font-bold text-accent-ink tabular-nums mt-0.5">{deck.fromTopUpCount} câu</div>
        </div>
      </div>
    </section>
  );
}

function BlitzFinishedView({
  localRecords, combo, submitting, serverSummary, error, onReplay,
}: {
  localRecords: LocalAnswerRecord[];
  combo: number;
  submitting: boolean;
  serverSummary: CompleteBlitzResult | null;
  error: string | null;
  onReplay: () => void;
}) {
  const correctDisplay = serverSummary?.correctCount ?? localRecords.filter((r) => r.isCorrect).length;
  const totalDisplay = serverSummary?.totalVerified ?? localRecords.length;
  return (
    <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-line">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-ink flex items-center gap-2">
            <Award className="w-5 h-5 text-sodium shrink-0" /><span>Tổng kết phiên Blitz 60s</span>
          </h2>
          <p className="text-sm text-ink-secondary">
            {submitting ? "Đang đối chiếu kết quả và tính XP trên máy chủ..." : "Toàn bộ đáp án đã được xác thực phía máy chủ."}
          </p>
        </div>
        <button type="button" onClick={onReplay} className="btn-primary text-sm">
          <RotateCcw className="w-4 h-4 shrink-0" /><span>Chơi lượt mới</span>
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-subtle border border-line">
          <div className="text-xs text-ink-muted">Số câu đúng</div>
          <div className="font-display text-2xl font-bold text-ink tabular-nums mt-0.5">{correctDisplay}/{totalDisplay}</div>
        </div>
        <div className="p-4 rounded-2xl bg-sodium-soft border border-sodium/25">
          <div className="text-xs text-sodium-ink">Chuỗi combo cao nhất</div>
          <div className="font-display text-2xl font-bold text-sodium-ink tabular-nums mt-0.5">{serverSummary?.maxCombo ?? combo}</div>
        </div>
        <div className="p-4 rounded-2xl bg-success-soft border border-success/25">
          <div className="text-xs text-success-ink">Lỗi vừa thông thạo</div>
          <div className="font-display text-2xl font-bold text-success-ink tabular-nums mt-0.5">{serverSummary?.masteredCount ?? 0}</div>
        </div>
        <div className="p-4 rounded-2xl bg-accent-soft border border-accent/25">
          <div className="text-xs text-accent-ink">XP máy chủ cộng</div>
          <div className="font-display text-2xl font-bold text-accent-ink tabular-nums mt-0.5">{submitting ? "..." : `+${serverSummary?.xpAwarded ?? 0} XP`}</div>
          {serverSummary?.cappedOut && <div className="text-xs text-ink-muted mt-1">Đã chạm trần 120 XP/ngày</div>}
        </div>
      </div>
      {error && <div className="p-3.5 rounded-xl bg-phenol-soft border border-phenol/25 text-sm text-phenol-ink">{error}</div>}
      {localRecords.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-ink">Chi tiết các mệnh đề vừa trả lời</h3>
          <div className="divide-y divide-line border border-line rounded-2xl overflow-hidden">
            {localRecords.map((rec, idx) => (
              <div key={`${rec.questionId}-${rec.subKey}-${idx}`} className="p-3.5 bg-surface space-y-1">
                <div className="flex items-start justify-between gap-2 text-sm">
                  <span className="text-ink"><strong className="tabular-nums mr-1.5">#{idx + 1}</strong><ChemFormula content={rec.statementText} /></span>
                  <span className={`shrink-0 text-xs font-semibold px-2 py-0.5 rounded-md ${rec.isCorrect ? "bg-success-soft text-success-ink" : "bg-phenol-soft text-phenol-ink"}`}>
                    {rec.isCorrect ? "Đúng" : "Sai"}
                  </span>
                </div>
                <p className="text-xs text-ink-secondary"><ChemFormula content={rec.trapExplanation} /></p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function MistakeBlitzTab({ topicId }: MistakeBlitzTabProps) {
  const [deck, setDeck] = useState<BlitzDeckResult | null>(null);
  const [loadingDeck, setLoadingDeck] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<BlitzPhase>("idle");
  const [timeLeft, setTimeLeft] = useState(BLITZ_DURATION_SECONDS);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [combo, setCombo] = useState(0);
  const [localRecords, setLocalRecords] = useState<LocalAnswerRecord[]>([]);
  const [lastFeedback, setLastFeedback] = useState<{ isCorrect: boolean; trapExplanation: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [serverSummary, setServerSummary] = useState<CompleteBlitzResult | null>(null);

  const submittedSessionRef = useRef<string | null>(null);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordsRef = useRef<LocalAnswerRecord[]>([]);
  recordsRef.current = localRecords;

  const loadDeck = useCallback(async () => {
    setLoadingDeck(true);
    setError(null);
    setPhase("idle");
    setTimeLeft(BLITZ_DURATION_SECONDS);
    setCurrentIndex(0);
    setCombo(0);
    setLocalRecords([]);
    setLastFeedback(null);
    setServerSummary(null);
    submittedSessionRef.current = null;
    try {
      const qs = new URLSearchParams({ limit: "12" });
      if (topicId) qs.set("topicId", topicId);
      const res = await fetch(`/api/student/mistakes/blitz?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json()) as { ok?: boolean; error?: string } & Partial<BlitzDeckResult>;
      if (!res.ok || !json.ok) { setError(json.error || "Không thể tải bộ thẻ Blitz 60s."); return; }
      setDeck({
        sessionId: json.sessionId || `blitz-${Date.now()}`,
        items: json.items ?? [],
        fromMistakeCount: json.fromMistakeCount ?? 0,
        fromTopUpCount: json.fromTopUpCount ?? 0,
      });
    } catch {
      setError("Lỗi kết nối khi tải bộ thẻ Blitz 60s.");
    } finally { setLoadingDeck(false); }
  }, [topicId]);

  useEffect(() => {
    void loadDeck();
    return () => { if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current); };
  }, [loadDeck]);

  const finishAndSubmit = useCallback(async (recordsToSend: LocalAnswerRecord[]) => {
    if (advanceTimerRef.current) { clearTimeout(advanceTimerRef.current); advanceTimerRef.current = null; }
    setPhase("finished");
    if (!deck || submittedSessionRef.current === deck.sessionId) return;
    submittedSessionRef.current = deck.sessionId;
    setSubmitting(true);
    try {
      const res = await fetch("/api/student/mistakes/blitz/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: deck.sessionId,
          results: recordsToSend.map((r) => ({ questionId: r.questionId, subKey: r.subKey, answer: r.answer })),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string } & Partial<CompleteBlitzResult>;
      if (res.ok && json.ok) setServerSummary(json as CompleteBlitzResult);
      else setError(json.error || "Không thể đồng bộ XP với máy chủ.");
    } catch { setError("Lỗi kết nối khi gửi kết quả Blitz 60s."); }
    finally { setSubmitting(false); }
  }, [deck]);

  useEffect(() => {
    if (phase !== "playing") return;
    if (timeLeft <= 0) { void finishAndSubmit(recordsRef.current); return; }
    const timer = window.setInterval(() => setTimeLeft((prev) => (prev <= 1 ? 0 : prev - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [phase, timeLeft, finishAndSubmit]);

  const currentItem: BlitzDeckItem | null = deck && currentIndex < deck.items.length ? deck.items[currentIndex] : null;

  const advanceToNext = useCallback(() => {
    if (advanceTimerRef.current) { clearTimeout(advanceTimerRef.current); advanceTimerRef.current = null; }
    setLastFeedback(null);
    if (!deck) return;
    if (currentIndex + 1 >= deck.items.length) void finishAndSubmit(recordsRef.current);
    else setCurrentIndex((prev) => prev + 1);
  }, [currentIndex, deck, finishAndSubmit]);

  const handleAnswer = useCallback((choice: boolean) => {
    if (phase !== "playing" || !currentItem || lastFeedback) return;
    const isCorrect = choice === currentItem.isTrue;
    const updated = [...recordsRef.current, {
      questionId: currentItem.questionId, subKey: currentItem.subKey, answer: choice,
      isCorrect, trapExplanation: currentItem.trapExplanation, statementText: currentItem.statementText,
    }];
    recordsRef.current = updated;
    setLocalRecords(updated);
    setCombo((prev) => (isCorrect ? prev + 1 : 0));
    setLastFeedback({ isCorrect, trapExplanation: currentItem.trapExplanation });
    advanceTimerRef.current = setTimeout(() => {
      setLastFeedback(null);
      if (deck && currentIndex + 1 >= deck.items.length) void finishAndSubmit(updated);
      else setCurrentIndex((prev) => prev + 1);
    }, 1150);
  }, [phase, currentItem, lastFeedback, deck, currentIndex, finishAndSubmit]);

  useEffect(() => {
    if (phase !== "playing") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (lastFeedback && (e.key === " " || e.key === "Enter")) { e.preventDefault(); advanceToNext(); return; }
      if (lastFeedback) return;
      const key = e.key.toLowerCase();
      if (key === "d") { e.preventDefault(); handleAnswer(true); }
      else if (key === "s") { e.preventDefault(); handleAnswer(false); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, lastFeedback, handleAnswer, advanceToNext]);

  if (loadingDeck) {
    return (
      <div className="surface-card p-12 text-center text-sm text-ink-secondary">
        <Loader2 className="w-6 h-6 text-accent animate-spin mx-auto mb-2.5" />Đang chuẩn bị bộ thẻ Đúng/Sai 60s...
      </div>
    );
  }
  if (!deck || deck.items.length === 0) {
    return (
      <div className="surface-card p-10 text-center space-y-3 text-sm text-ink-secondary">
        <p>{error || "Chưa có mệnh đề Đúng/Sai nào sẵn sàng cho chuyên đề này."}</p>
        <button type="button" onClick={() => void loadDeck()} className="btn-secondary">
          <RotateCcw className="w-4 h-4 shrink-0" /><span>Tải lại bộ thẻ</span>
        </button>
      </div>
    );
  }
  if (phase === "idle") return <BlitzIdleView deck={deck} onStart={() => setPhase("playing")} />;
  if (phase === "finished") {
    return (
      <BlitzFinishedView
        localRecords={localRecords} combo={combo} submitting={submitting}
        serverSummary={serverSummary} error={error} onReplay={() => void loadDeck()}
      />
    );
  }

  return (
    <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-line">
        <div className="flex items-center gap-2.5">
          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-display font-bold text-base tabular-nums border ${timeLeft <= 10 ? "bg-phenol-soft text-phenol-ink border-phenol/30" : "bg-subtle text-ink border-line"}`}>
            <Clock className="w-4 h-4 shrink-0" /><span>{timeLeft}s</span>
          </span>
          <span className="text-sm font-semibold text-ink-secondary tabular-nums">
            Câu {Math.min(currentIndex + 1, deck.items.length)}/{deck.items.length}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-sodium-soft text-sodium-ink text-xs font-semibold tabular-nums">
            <Flame className="w-3.5 h-3.5 shrink-0" />Combo x{combo}
          </span>
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-success-soft text-success-ink text-xs font-semibold tabular-nums">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />Đúng {localRecords.filter((r) => r.isCorrect).length}
          </span>
        </div>
      </div>

      {currentItem && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {currentItem.topicTitle && <span className="px-2.5 py-1 rounded-lg bg-accent-soft text-accent-ink font-semibold">{currentItem.topicTitle}</span>}
            <span className="px-2.5 py-1 rounded-lg bg-subtle text-ink-secondary font-medium">
              {currentItem.source === "MISTAKE" ? "Từ kho lỗi sai của bạn" : "Ôn luyện mở rộng"}
            </span>
          </div>
          <div className="p-4 rounded-2xl bg-subtle border border-line text-sm text-ink-secondary leading-relaxed overflow-x-auto">
            <ChemFormula content={currentItem.stem} />
          </div>
          <div className="p-5 rounded-2xl bg-canvas border border-line-strong text-base font-medium text-ink leading-relaxed overflow-x-auto">
            <span className="font-semibold text-accent-ink mr-2">Mệnh đề {currentItem.subKey}):</span>
            <ChemFormula content={currentItem.statementText} />
          </div>
          {lastFeedback ? (
            <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${lastFeedback.isCorrect ? "bg-success-soft border-success/30 text-ink" : "bg-phenol-soft border-phenol/30 text-ink"}`}>
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                {lastFeedback.isCorrect ? <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" /> : <XCircle className="w-5 h-5 text-phenol shrink-0 mt-0.5" />}
                <div className="text-sm leading-relaxed min-w-0">
                  <strong className={lastFeedback.isCorrect ? "text-success-ink" : "text-phenol-ink"}>{lastFeedback.isCorrect ? "Chính xác." : "Bẫy lý thuyết:"}</strong>{" "}
                  <ChemFormula content={lastFeedback.trapExplanation} />
                </div>
              </div>
              <button type="button" onClick={advanceToNext} className="btn-secondary text-xs shrink-0">
                <span>Tiếp theo</span><ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button type="button" onClick={() => handleAnswer(true)} className="h-14 rounded-2xl bg-success text-white font-display font-bold text-base shadow-[0_3px_0_0_#15803D] active:translate-y-0.5 active:shadow-none transition-[transform,background-color] cursor-pointer flex items-center justify-center gap-2">
                <CheckCircle2 className="w-5 h-5 shrink-0" /><span>Đúng (D)</span>
              </button>
              <button type="button" onClick={() => handleAnswer(false)} className="h-14 rounded-2xl bg-phenol text-white font-display font-bold text-base shadow-[0_3px_0_0_#BE123C] active:translate-y-0.5 active:shadow-none transition-[transform,background-color] cursor-pointer flex items-center justify-center gap-2">
                <XCircle className="w-5 h-5 shrink-0" /><span>Sai (S)</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
