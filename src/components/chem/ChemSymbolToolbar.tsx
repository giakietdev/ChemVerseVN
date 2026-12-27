"use client";

import React from "react";
import { FlaskConical } from "lucide-react";

export type ChemSymbolToolbarMode = "latex" | "unicode";

export interface ChemSymbolButton {
  id: string;
  label: string;
  title: string;
  snippet: string;
  /** Số ký tự lùi lại từ cuối snippet để đặt con trỏ (VD: `\ce{}` -> lùi 1 vào giữa `{|}`). */
  caretBack?: number;
  /** Dành riêng cho `\ce{}`: tự bọc `$...$` nếu con trỏ đang nằm ngoài khối toán học `$`. */
  wrapLatexMathIfOutside?: boolean;
}

export const LATEX_CHEM_SYMBOLS: ChemSymbolButton[] = [
  {
    id: "ce",
    label: "\\ce{}",
    title: "Chèn công thức hóa học mhchem \\ce{...}",
    snippet: "\\ce{}",
    caretBack: 1,
    wrapLatexMathIfOutside: true,
  },
  { id: "arrow", label: "->", title: "Mũi tên phản ứng một chiều", snippet: " -> " },
  { id: "eq", label: "<=>", title: "Phản ứng thuận nghịch", snippet: " <=> " },
  {
    id: "heat",
    label: "->[t^\\circ]",
    title: "Phản ứng có đun nóng t°",
    snippet: " ->[t^\\circ] ",
  },
  { id: "gas", label: "^", title: "Khí bay hơi (↑)", snippet: " ^ " },
  { id: "precip", label: "v", title: "Kết tủa (↓)", snippet: " v " },
  { id: "ion2p", label: "^{2+}", title: "Ion mang điện tích 2+", snippet: "^{2+}" },
  { id: "ion3p", label: "^{3+}", title: "Ion mang điện tích 3+", snippet: "^{3+}" },
  { id: "ion1m", label: "^{-}", title: "Ion mang điện tích 1-", snippet: "^{-}" },
  { id: "sub2", label: "_{2}", title: "Chỉ số dưới 2", snippet: "_{2}" },
];

export const UNICODE_CHEM_SYMBOLS: ChemSymbolButton[] = [
  { id: "u-arrow", label: "→", title: "Mũi tên phản ứng", snippet: " → " },
  { id: "u-eq", label: "⇌", title: "Phản ứng thuận nghịch", snippet: " ⇌ " },
  { id: "u-gas", label: "↑", title: "Khí bay hơi", snippet: "↑" },
  { id: "u-precip", label: "↓", title: "Kết tủa", snippet: "↓" },
  { id: "u-degc", label: "°C", title: "Độ C", snippet: "°C" },
  { id: "u-sub2", label: "₂", title: "Chỉ số dưới 2", snippet: "₂" },
  { id: "u-sub3", label: "₃", title: "Chỉ số dưới 3", snippet: "₃" },
  { id: "u-sup4", label: "⁴", title: "Chỉ số trên 4", snippet: "⁴" },
  { id: "u-ion2p", label: "²⁺", title: "Điện tích 2+", snippet: "²⁺" },
  { id: "u-ion3p", label: "³⁺", title: "Điện tích 3+", snippet: "³⁺" },
  { id: "u-ion1m", label: "⁻", title: "Điện tích âm", snippet: "⁻" },
];

/**
 * Chèn ký hiệu hóa học ngay tại vị trí con trỏ (`selectionStart`/`selectionEnd`)
 * và khôi phục vị trí con trỏ sau lần render kế tiếp bằng `requestAnimationFrame`.
 */
export function insertChemSymbolAtCaret(params: {
  element: HTMLInputElement | HTMLTextAreaElement | null;
  currentValue: string;
  item: ChemSymbolButton;
  onChange: (nextValue: string) => void;
}): void {
  const { element, currentValue, item, onChange } = params;
  const start = element?.selectionStart ?? currentValue.length;
  const end = element?.selectionEnd ?? currentValue.length;
  const before = currentValue.slice(0, start);
  const selected = currentValue.slice(start, end);
  const after = currentValue.slice(end);

  let insertText = item.snippet;
  let caretBack = item.caretBack ?? 0;

  if (item.wrapLatexMathIfOutside) {
    const dollarCount = (before.match(/\$/g) || []).length;
    const isInsideMath = dollarCount % 2 === 1;
    if (selected) {
      insertText = isInsideMath ? `\\ce{${selected}}` : `$\\ce{${selected}}$`;
      caretBack = 0;
    } else if (!isInsideMath) {
      insertText = "$\\ce{}$";
      caretBack = 2; // đặt con trỏ vào giữa {|} trong $\ce{|}$
    }
  }

  const nextValue = `${before}${insertText}${after}`;
  const nextCaret = start + insertText.length - caretBack;
  onChange(nextValue);

  if (element) {
    window.requestAnimationFrame(() => {
      element.focus();
      try {
        element.setSelectionRange(nextCaret, nextCaret);
      } catch {
        // Bỏ qua với loại input không hỗ trợ setSelectionRange
      }
    });
  }
}

interface ChemSymbolToolbarProps {
  mode: ChemSymbolToolbarMode;
  onInsert: (item: ChemSymbolButton) => void;
  label?: string;
  activeFieldLabel?: string;
  className?: string;
}

export function ChemSymbolToolbar({
  mode,
  onInsert,
  label,
  activeFieldLabel,
  className = "",
}: ChemSymbolToolbarProps) {
  const symbols = mode === "latex" ? LATEX_CHEM_SYMBOLS : UNICODE_CHEM_SYMBOLS;

  return (
    <div
      role="toolbar"
      aria-label={label || "Thanh chèn nhanh ký hiệu hóa học"}
      className={`flex flex-wrap items-center gap-1.5 ${className}`.trim()}
    >
      <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted mr-1">
        <FlaskConical className="w-3.5 h-3.5 text-copper shrink-0" aria-hidden="true" />
        <span>{label || "Ký hiệu nhanh"}</span>
        {activeFieldLabel && (
          <span className="text-accent-ink font-semibold">({activeFieldLabel})</span>
        )}
      </span>
      {symbols.map((item) => (
        <button
          key={item.id}
          type="button"
          title={item.title}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(item)}
          className={`px-2 py-1 rounded-lg bg-subtle hover:bg-accent-soft border border-line hover:border-accent/40 text-xs text-ink hover:text-accent-ink cursor-pointer transition-colors ${
            mode === "latex" ? "font-code" : "font-medium"
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
