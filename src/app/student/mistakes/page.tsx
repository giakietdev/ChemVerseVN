"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, BookMarked, FileCheck2, Zap } from "lucide-react";
import { MistakeNotebookTab } from "./_components/MistakeNotebookTab";
import { MistakeBlitzTab } from "./_components/MistakeBlitzTab";

type MistakePageTab = "notebook" | "blitz";

function StudentMistakesContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const initialTab: MistakePageTab =
    searchParams.get("tab") === "blitz" ? "blitz" : "notebook";
  const initialTopicId = searchParams.get("topicId") || "";

  const [activeTab, setActiveTab] = useState<MistakePageTab>(initialTab);
  const [selectedTopicId, setSelectedTopicId] = useState<string>(initialTopicId);

  useEffect(() => {
    const paramTab = searchParams.get("tab") === "blitz" ? "blitz" : "notebook";
    setActiveTab(paramTab);
    const paramTopic = searchParams.get("topicId") || "";
    setSelectedTopicId(paramTopic);
  }, [searchParams]);

  const handleSwitchTab = (nextTab: MistakePageTab) => {
    setActiveTab(nextTab);
    const nextParams = new URLSearchParams();
    if (nextTab === "blitz") nextParams.set("tab", "blitz");
    if (selectedTopicId) nextParams.set("topicId", selectedTopicId);
    const qs = nextParams.toString();
    router.replace(qs ? `/student/mistakes?${qs}` : "/student/mistakes", { scroll: false });
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/student/dashboard"
          className="h-10 px-3.5 rounded-xl bg-surface hover:bg-subtle border border-line-strong inline-flex items-center gap-2 text-sm font-medium text-ink-secondary hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-ink-muted shrink-0" />
          <span>Quay lại tổng quan</span>
        </Link>

        <Link
          href="/student/exams"
          className="h-10 px-3.5 rounded-xl bg-surface hover:bg-accent-soft border border-line-strong hover:border-accent/40 inline-flex items-center gap-2 text-sm font-medium text-ink hover:text-accent-ink transition-colors"
        >
          <FileCheck2 className="w-4 h-4 text-accent shrink-0" />
          <span>Làm thêm đề thi 2025</span>
        </Link>
      </div>

      <section className="surface-card rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink tracking-tight">
              Kho lỗi sai và luyện phản xạ 60s
            </h1>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Tự động gom câu hỏi làm sai sau mỗi đề thi được mở đáp án. Trả lời đúng 2 lần liên
              tiếp để chuyển sang trạng thái đã thông thạo.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Chế độ ôn tập kho lỗi sai"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-subtle border border-line shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "notebook"}
              onClick={() => handleSwitchTab("notebook")}
              className={`h-9 px-3.5 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                activeTab === "notebook"
                  ? "bg-surface text-accent-ink shadow-sm border border-line"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <BookMarked className="w-4 h-4 shrink-0" />
              <span>Sổ tay lỗi sai</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "blitz"}
              onClick={() => handleSwitchTab("blitz")}
              className={`h-9 px-3.5 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                activeTab === "blitz"
                  ? "bg-surface text-sodium-ink shadow-sm border border-line"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span>Blitz 60s Đúng/Sai</span>
            </button>
          </div>
        </div>
      </section>

      {activeTab === "notebook" ? (
        <MistakeNotebookTab
          selectedTopicId={selectedTopicId}
          onTopicChange={setSelectedTopicId}
          onStartBlitz={() => handleSwitchTab("blitz")}
        />
      ) : (
        <MistakeBlitzTab topicId={selectedTopicId || null} />
      )}
    </main>
  );
}

export default function StudentMistakesPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto px-6 py-16 text-center text-sm text-ink-secondary">
          Đang tải kho lỗi sai...
        </div>
      }
    >
      <StudentMistakesContent />
    </Suspense>
  );
}
