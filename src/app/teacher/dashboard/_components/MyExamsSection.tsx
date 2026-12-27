"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  CopyPlus,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Globe,
  Lock,
  Pencil,
  RefreshCw,
  Trash2,
  User,
  Users,
} from "lucide-react";
import {
  EditingExamState,
  ExamVisibility,
  TeacherExamSummary,
  getErrorMessage,
} from "../_types";

type ExamBankTab = "MINE" | "DEPARTMENT" | "PUBLIC";

interface MyExamsSectionProps {
  myExams: TeacherExamSummary[];
  loadingMyExams: boolean;
  myExamsError: string | null;
  copiedExamId: string | null;
  onRefresh: () => void;
  onEditExam: (exam: EditingExamState) => void;
  onCopyShareLink: (examId: string) => void;
  onDeleteExam: (examId: string) => void;
}

function getExamVisibility(ex: TeacherExamSummary): ExamVisibility {
  if (ex.visibility) return ex.visibility;
  if (ex.isPublished) return "PUBLIC";
  if (ex.isDepartmentShared) return "DEPARTMENT";
  return "PRIVATE";
}

function getCanEdit(ex: TeacherExamSummary): boolean {
  return ex.canEdit ?? Boolean(ex.isMine);
}

function VisibilityBadge({ visibility }: { visibility: ExamVisibility }) {
  if (visibility === "PUBLIC") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-soft text-success-ink border border-success/30 text-xs font-medium whitespace-nowrap">
        <Globe className="w-3 h-3 shrink-0" />
        <span>Công khai</span>
      </span>
    );
  }
  if (visibility === "DEPARTMENT") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-copper-soft text-copper-ink border border-copper/30 text-xs font-medium whitespace-nowrap">
        <Users className="w-3 h-3 shrink-0" />
        <span>Nội bộ Tổ Hóa</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-subtle text-ink-secondary border border-line text-xs font-medium whitespace-nowrap">
      <Lock className="w-3 h-3 shrink-0" />
      <span>Riêng tư</span>
    </span>
  );
}

export function MyExamsSection({
  myExams,
  loadingMyExams,
  myExamsError,
  copiedExamId,
  onRefresh,
  onEditExam,
  onCopyShareLink,
  onDeleteExam,
}: MyExamsSectionProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<ExamBankTab>("MINE");
  const [cloningExamId, setCloningExamId] = useState<string | null>(null);
  const [cloneError, setCloneError] = useState<string | null>(null);

  const groupedCounts = useMemo(() => {
    let mine = 0;
    let department = 0;
    let pub = 0;
    for (const ex of myExams) {
      const vis = getExamVisibility(ex);
      if (getCanEdit(ex)) mine += 1;
      if (vis === "DEPARTMENT") department += 1;
      if (vis === "PUBLIC") pub += 1;
    }
    return { mine, department, pub };
  }, [myExams]);

  const filteredExams = useMemo(() => {
    return myExams.filter((ex) => {
      const vis = getExamVisibility(ex);
      if (activeTab === "MINE") return getCanEdit(ex);
      if (activeTab === "DEPARTMENT") return vis === "DEPARTMENT";
      return vis === "PUBLIC";
    });
  }, [myExams, activeTab]);

  const handleCloneExam = async (examId: string) => {
    setCloningExamId(examId);
    setCloneError(null);
    try {
      const res = await fetch(`/api/teacher/exams/${examId}/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        editQuestionsUrl?: string;
        exam?: { id: string };
      };
      if (!res.ok || !json.ok) {
        setCloneError(json.error || "Không thể nhân bản đề thi.");
        return;
      }
      onRefresh();
      const targetUrl =
        json.editQuestionsUrl ||
        (json.exam?.id ? `/teacher/questions?examId=${json.exam.id}` : null);
      if (targetUrl) {
        router.push(targetUrl);
      }
    } catch (err: unknown) {
      setCloneError(`Lỗi kết nối khi nhân bản đề thi: ${getErrorMessage(err)}`);
    } finally {
      setCloningExamId(null);
    }
  };

  const tabs: Array<{ id: ExamBankTab; label: string; count: number }> = [
    { id: "MINE", label: "Đề của tôi", count: groupedCounts.mine },
    { id: "DEPARTMENT", label: "Kho Tổ Hóa", count: groupedCounts.department },
    { id: "PUBLIC", label: "Đề công khai", count: groupedCounts.pub },
  ];

  return (
    <section className="surface-card rounded-3xl p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display text-lg font-bold text-ink flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-accent shrink-0" />
            <span>
              Kho đề thi giáo viên và Tổ Hóa{" "}
              <span className="tabular-nums text-ink-secondary font-semibold">
                ({myExams.length} đề)
              </span>
            </span>
          </h3>
          <p className="text-sm text-ink-secondary">
            Quản lý đề cá nhân, chia sẻ đề nội bộ Tổ Hóa (ẩn với học sinh) hoặc nhân bản đề để tùy biến theo lớp.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="btn-secondary !min-h-9 !py-1.5 !px-3.5 !text-xs shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 text-ink-muted ${loadingMyExams ? "animate-spin" : ""}`}
          />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Segmented filter tabs */}
      <div
        role="tablist"
        aria-label="Lọc kho đề thi theo phạm vi hiển thị"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-subtle border border-line text-sm"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                isActive
                  ? "bg-surface text-accent-ink border border-line shadow-sm font-semibold"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-xs px-1.5 py-0.5 rounded-md tabular-nums ${
                  isActive
                    ? "bg-accent-soft text-accent-ink"
                    : "bg-line/60 text-ink-muted"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {(myExamsError || cloneError) && (
        <div className="px-4 py-3 rounded-xl bg-phenol-soft border border-phenol/30 text-sm text-phenol-ink">
          {cloneError || myExamsError}
        </div>
      )}

      {loadingMyExams ? (
        <div className="p-8 text-center text-ink-muted text-sm">
          Đang tải danh sách đề thi...
        </div>
      ) : filteredExams.length === 0 ? (
        <div className="p-8 rounded-2xl bg-subtle/60 border border-line text-center text-ink-secondary text-sm">
          {activeTab === "MINE"
            ? "Bạn chưa có đề thi nào. Hãy tải file lên, tạo đề bằng AI hoặc nhân bản từ Kho Tổ Hóa."
            : activeTab === "DEPARTMENT"
            ? "Chưa có đề thi nào được chia sẻ nội bộ Tổ Hóa. Bạn có thể chuyển chế độ chia sẻ tại trình biên tập câu hỏi."
            : "Chưa có đề thi công khai nào."}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredExams.map((ex) => {
            const visibility = getExamVisibility(ex);
            const canEdit = getCanEdit(ex);
            const isCloning = cloningExamId === ex.id;

            return (
              <div
                key={ex.id}
                className="p-5 rounded-2xl bg-subtle/40 border border-line hover:border-line-strong transition-colors flex flex-col h-full justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                    <span className="font-code font-medium px-2 py-0.5 rounded-md bg-accent-soft text-accent-ink border border-accent/20 whitespace-nowrap">
                      {ex.code}
                    </span>
                    <VisibilityBadge visibility={visibility} />
                  </div>

                  <h4 className="font-semibold text-base text-ink line-clamp-2">
                    {ex.title}
                  </h4>

                  <p className="text-xs text-ink-secondary line-clamp-2">
                    {ex.description}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <span className="tabular-nums">
                      Khối {ex.grade} · {ex.durationMinutes} phút
                    </span>
                    {ex.createdBy?.fullName && (
                      <span className="inline-flex items-center gap-1 truncate max-w-[170px]">
                        <User className="w-3 h-3 shrink-0" />
                        <span className="truncate">{ex.createdBy.fullName}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-line mt-auto">
                  <div className="flex items-center justify-between text-xs text-ink-secondary tabular-nums">
                    <span>
                      Câu hỏi:{" "}
                      <strong className="font-semibold text-ink">
                        {ex.questionCount}
                      </strong>
                    </span>
                    <span>
                      Đã nộp bài:{" "}
                      <strong className="font-semibold text-accent-ink">
                        {ex.submissionCount}
                      </strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit ? (
                      <>
                        <Link
                          href={`/teacher/questions?examId=${ex.id}`}
                          className="py-1.5 px-2.5 rounded-xl bg-accent-soft hover:bg-accent/15 border border-accent/25 text-xs font-semibold text-accent-ink transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
                          title="Mở trình biên tập câu hỏi"
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0" />
                          <span>Soạn câu hỏi</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() =>
                            onEditExam({
                              id: ex.id,
                              title: ex.title,
                              description: ex.description || "",
                            })
                          }
                          className="py-1.5 px-2.5 rounded-xl bg-surface hover:bg-subtle border border-line-strong text-xs font-semibold text-ink-secondary hover:text-ink transition-colors inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                          title="Đổi tên đề thi"
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
                          <span>Đổi tên</span>
                        </button>
                      </>
                    ) : (
                      <Link
                        href={`/teacher/questions?examId=${ex.id}`}
                        className="py-1.5 px-2.5 rounded-xl bg-surface hover:bg-subtle border border-line-strong text-xs font-semibold text-ink-secondary hover:text-ink transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        title="Xem danh sách câu hỏi (chỉ đọc)"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
                        <span>Xem đề</span>
                      </Link>
                    )}

                    <button
                      type="button"
                      disabled={isCloning}
                      onClick={() => void handleCloneExam(ex.id)}
                      className="py-1.5 px-2.5 rounded-xl bg-copper-soft hover:bg-copper/15 border border-copper/30 text-xs font-semibold text-copper-ink transition-colors inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-60"
                      title="Nhân bản đề thi thành bản sao riêng để chỉnh sửa"
                    >
                      {isCloning ? (
                        <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
                      ) : (
                        <CopyPlus className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{isCloning ? "Đang nhân bản..." : "Nhân bản"}</span>
                    </button>

                    {visibility === "PUBLIC" && (
                      <button
                        type="button"
                        onClick={() => onCopyShareLink(ex.id)}
                        className="py-1.5 px-2.5 rounded-xl bg-surface hover:bg-subtle border border-line-strong text-xs font-semibold text-ink-secondary hover:text-ink transition-colors inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        {copiedExamId === ex.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-success shrink-0" />
                            <span className="text-success-ink">Đã sao chép</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                            <span>Sao chép link</span>
                          </>
                        )}
                      </button>
                    )}

                    <a
                      href={`/student/exam/${ex.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="py-1.5 px-2.5 rounded-xl bg-surface hover:bg-accent-soft text-accent-ink border border-line-strong hover:border-accent/30 text-xs font-semibold transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <span>Làm thử</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onDeleteExam(ex.id)}
                        className="p-1.5 rounded-xl bg-phenol-soft hover:bg-phenol/15 text-phenol-ink border border-phenol/25 transition-colors cursor-pointer shrink-0 ml-auto"
                        title="Xóa đề thi"
                        aria-label="Xóa đề thi"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
