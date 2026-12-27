/**
 * CHEMVERSE VN — SSOT CSV ESCAPING & OWASP FORMULA INJECTION GUARD
 * Dùng chung cho tất cả các luồng xuất CSV (Bảng điểm lớp, Phân tích bài giao,
 * Danh sách mật khẩu tạm sau nhập CSV, File mẫu).
 */

export const CSV_UTF8_BOM = "\uFEFF";

/**
 * Chuẩn hóa một ô CSV với cơ chế chống CSV Formula Injection (OWASP):
 * - Chặn cả chuỗi bắt đầu trực tiếp bằng =, +, -, @, \t, \r
 * - Chặn cả chuỗi có khoảng trắng dẫn đầu (space, tab, NBSP, newline) trước =, +, -, @
 *   (ví dụ: " =SUM(A1:A2)", "\t+1", "\u00A0-2+2", "  @SUM")
 */
export function escapeCsvCell(val: string | number | null | undefined): string {
  let str = val === null || val === undefined ? "" : String(val);
  const trimmedLeading = str.replace(/^[\s\u00A0]+/, "");
  if (
    /^[=+\-@\t\r]/.test(str) ||
    (trimmedLeading.length > 0 && /^[=+\-@]/.test(trimmedLeading))
  ) {
    str = `'${str}`;
  }
  if (
    str.includes(",") ||
    str.includes(";") ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
