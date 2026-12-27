"use client";

import React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  CopyPlus,
  ExternalLink,
  Eye,
  FlaskConical,
  Globe,
  Lock,
  RefreshCw,
  Save,
  Users,
} from "lucide-react";
import type {
  ExamDetail,
  ExamSummary,
  ExamVisibility,
  StatusMessage,
  TextbookSeries,
} from "./types";

interface ExamMetadataSectionProps {
  examsList: ExamSummary[];
  selectedExamId: string;
  onSelectExamChange: (newId: string) => void;
  statusMsg: StatusMessage | null;
  exam: ExamDetail | null;
  metaTitle: string;
  onMetaTitleChange: (value: string) => void;
  metaGrade: number;
  onMetaGradeChange: (value: number) => void;
  metaSeries: TextbookSeries;
  onMetaSeriesChange: (value: TextbookSeries) => void;
  metaDuration: number;
  onMetaDurationChange: (value: number) => void;
  savingMeta: boolean;
  savingVisibility: boolean;
  cloningExam: boolean;
  onSaveExamMeta: (e: React.FormEvent) => void;
  onChangeVisibility: (visibility: ExamVisibility) => void;
  onCloneExam: () => void;
}

const VISIBILITY_OPTIONS: Array<{
  value: ExamVisibility;
  label: string;
  description: string;
  icon: "PRIVATE" | "DEPARTMENT" | "PUBLIC";
}> = [
  {
    value: "PRIVATE",
    label: "Riêng tư",
    description: "Chỉ mình bạn thấy và chỉnh sửa.",
    icon: "PRIVATE",
  },
  {
    value: "DEPARTMENT",
    label: "Chia sẻ nội bộ Tổ Hóa — ẩn với học sinh",
    description: "Giáo viên cùng trường được xem, giao lớp và nhân bản.",
    icon: "DEPARTMENT",
  },
  {
    value: "PUBLIC",
    label: "Công khai cho học sinh luyện thi",
    description: "Hiển thị trong kho luyện thi công khai của học sinh.",
    icon: "PUBLIC",
  },
];

function getExamVisibility(exam: ExamDetail): ExamVisibility {
  if (exam.visibility) return exam.visibility;
  if (exam.isPublished) return "PUBLIC";
  if (exam.isDepartmentShared) return "DEPARTMENT";
  return "PRIVATE";
}

function VisibilityIcon({ icon }: { icon: "PRIVATE" | "DEPARTMENT" | "PUBLIC" }) {
  if (icon === "PUBLIC") return <Globe className="w-4 h-4 shrink-0" />;
  if (icon === "DEPARTMENT") return <Users className="w-4 h-4 shrink-0" />;
  return <Lock className="w-4 h-4 shrink-0" />;
}

export function ExamMetadataSection({
  examsList,
  selectedExamId,
  onSelectExamChange,
  statusMsg,
  exam,
  metaTitle,
  onMetaTitleChange,
  metaGrade,
  onMetaGradeChange,
  metaSeries,
  onMetaSeriesChange,
  metaDuration,
  onMetaDurationChange,
  savingMeta,
  savingVisibility,
  cloningExam,
  onSaveExamMeta,
  onChangeVisibility,
  onCloneExam,
}: ExamMetadataSectionProps) {
  const canEdit = exam ? exam.canEdit !== false : false;
  const currentVisibility = exam ? getExamVisibility(exam) : "PRIVATE";

  return (
    <section className="surface-card p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-accent-soft text-accent-ink">
            <FlaskConical className="w-3.5 h-3.5 shrink-0" />
            <span>Ngân hàng và biên tập câu hỏi KaTeX</span>
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-ink">
            Trình soạn thảo từng câu hỏi chuẩn THPT 2025
          </h1>
        </div>

        <div className="w-full sm:w-80 space-y-1.5">
          <label className="text-sm font-medium text-ink block">
            Chọn đề thi cần xem hoặc biên tập
          </label>
          <select
            value={selectedExamId}
            onChange={(e) => onSelectExamChange(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-surface border border-line-strong text-sm text-ink focus:border-accent focus:outline-none transition-colors"
          >
            <option value="">-- Chọn đề thi --</option>
            {examsList.map((ex) => {
              const tag =
                ex.canEdit === false ? "Chỉ đọc" : ex.visibility === "DEPARTMENT" ? "Tổ Hóa" : null;
              return (
                <option key={ex.id} value={ex.id}>
                  [{ex.code}] {ex.title} ({ex.questionCount} câu{tag ? ` · ${tag}` : ""})
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3.5 rounded-2xl border text-sm font-medium flex items-center gap-2 ${
            statusMsg.type === "success"
              ? "bg-success-soft border-success/30 text-success-ink"
              : "bg-phenol-soft border-phenol/30 text-phenol-ink"
          }`}
        >
          {statusMsg.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {exam && !canEdit && (
        <div className="p-4 rounded-2xl bg-copper-soft border border-copper/30 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 text-sm text-copper-ink max-w-2xl">
            <Eye className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold">
                Chế độ chỉ đọc — đề chia sẻ từ{" "}
                {exam.createdBy?.fullName || "giáo viên khác"}
              </div>
              <p className="text-xs text-ink-secondary">
                Bạn không thể sửa trực tiếp đề gốc của đồng nghiệp. Hãy nhân bản để tạo một bản sao riêng và tự do chỉnh sửa câu hỏi.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={cloningExam}
            onClick={onCloneExam}
            className="btn-primary !min-h-10 !py-2 text-sm shrink-0"
          >
            {cloningExam ? (
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <CopyPlus className="w-4 h-4 shrink-0" />
            )}
            <span>{cloningExam ? "Đang nhân bản..." : "Nhân bản để chỉnh sửa"}</span>
          </button>
        </div>
      )}

      {exam && (
        <form
          onSubmit={onSaveExamMeta}
          className="pt-5 border-t border-line space-y-5 text-sm"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4 space-y-1.5">
              <label className="text-sm font-medium text-ink block">
                Tiêu đề đề thi (
                <span className="font-code text-accent-ink">{exam.code}</span>)
              </label>
              <input
                type="text"
                value={metaTitle}
                disabled={!canEdit}
                onChange={(e) => onMetaTitleChange(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-surface border border-line-strong text-sm text-ink focus:border-accent focus:outline-none transition-colors disabled:bg-subtle disabled:text-ink-secondary"
              />
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-sm font-medium text-ink block">Khối lớp</label>
              <select
                value={metaGrade}
                disabled={!canEdit}
                onChange={(e) => onMetaGradeChange(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-surface border border-line-strong text-sm text-ink focus:border-accent focus:outline-none transition-colors disabled:bg-subtle disabled:text-ink-secondary"
              >
                <option value={12}>Lớp 12</option>
                <option value={11}>Lớp 11</option>
                <option value={10}>Lớp 10</option>
              </select>
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-sm font-medium text-ink block">Bộ sách</label>
              <select
                value={metaSeries}
                disabled={!canEdit}
                onChange={(e) => onMetaSeriesChange(e.target.value as TextbookSeries)}
                className="w-full h-10 px-3 rounded-xl bg-surface border border-line-strong text-sm text-ink focus:border-accent focus:outline-none transition-colors disabled:bg-subtle disabled:text-ink-secondary"
              >
                <option value="KNTT">KNTT</option>
                <option value="CTST">CTST</option>
                <option value="CD">CD</option>
              </select>
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-sm font-medium text-ink block">
                Thời lượng (phút)
              </label>
              <input
                type="number"
                min={1}
                max={300}
                value={metaDuration}
                disabled={!canEdit}
                onChange={(e) => onMetaDurationChange(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-surface border border-line-strong text-sm text-ink tabular-nums focus:border-accent focus:outline-none transition-colors disabled:bg-subtle disabled:text-ink-secondary"
              />
            </div>
            <div className="md:col-span-2 flex items-center gap-2">
              {canEdit ? (
                <button
                  type="submit"
                  disabled={savingMeta}
                  className="btn-secondary w-full !min-h-10 !py-2 !px-3 text-sm"
                >
                  <Save className="w-4 h-4 text-accent shrink-0" />
                  <span>{savingMeta ? "Đang lưu..." : "Lưu đề"}</span>
                </button>
              ) : (
                <Link
                  href={`/student/exam/${exam.id}`}
                  target="_blank"
                  className="btn-secondary w-full !min-h-10 !py-2 !px-3 text-sm"
                >
                  <span>Xem thử</span>
                  <ExternalLink className="w-4 h-4 text-accent shrink-0" />
                </Link>
              )}
            </div>
          </div>

          {/* 3-mode visibility control */}
          <div className="space-y-3 pt-2 border-t border-line">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-ink">
                  Phạm vi chia sẻ đề thi
                </div>
                <div className="text-xs text-ink-secondary tabular-nums">
                  Tổng số câu hiện tại:{" "}
                  <strong className="text-ink font-semibold">
                    {exam.questions.length}
                  </strong>{" "}
                  câu
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    disabled={cloningExam}
                    onClick={onCloneExam}
                    className="btn-secondary !min-h-9 !py-1.5 !px-3 text-xs"
                  >
                    {cloningExam ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <CopyPlus className="w-3.5 h-3.5 text-copper shrink-0" />
                    )}
                    <span>{cloningExam ? "Đang nhân bản..." : "Nhân bản đề"}</span>
                  </button>
                )}

                {exam.isPublished && canEdit && (
                  <Link
                    href={`/student/exam/${exam.id}`}
                    target="_blank"
                    className="btn-secondary !min-h-9 !py-1.5 !px-3 text-xs"
                  >
                    <span>Xem thử phòng thi</span>
                    <ExternalLink className="w-3.5 h-3.5 text-accent shrink-0" />
                  </Link>
                )}
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label="Chọn phạm vi chia sẻ đề thi"
              className="grid grid-cols-1 md:grid-cols-3 gap-2.5"
            >
              {VISIBILITY_OPTIONS.map((opt) => {
                const isSelected = currentVisibility === opt.value;
                const blockedEmpty =
                  opt.value !== "PRIVATE" && exam.questions.length === 0;
                const isDisabled = !canEdit || savingVisibility || blockedEmpty;

                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={isDisabled}
                    onClick={() => onChangeVisibility(opt.value)}
                    className={`p-3.5 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                      isSelected
                        ? opt.value === "PUBLIC"
                          ? "bg-success-soft border-success/40 text-success-ink"
                          : opt.value === "DEPARTMENT"
                          ? "bg-copper-soft border-copper/40 text-copper-ink"
                          : "bg-accent-soft border-accent/40 text-accent-ink"
                        : "bg-subtle/50 border-line text-ink hover:border-line-strong"
                    } ${
                      isDisabled
                        ? "opacity-65 cursor-not-allowed"
                        : "cursor-pointer"
                    }`}
                  >
                    <span className="mt-0.5">
                      <VisibilityIcon icon={opt.icon} />
                    </span>
                    <span className="space-y-0.5 min-w-0">
                      <span className="block text-sm font-semibold leading-snug">
                        {opt.label}
                      </span>
                      <span className="block text-xs text-ink-secondary leading-relaxed">
                        {opt.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
