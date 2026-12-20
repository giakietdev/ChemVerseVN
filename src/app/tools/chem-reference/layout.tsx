import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Bảng Tính Tan, Dãy Điện Hóa & Pin Galvani",
  description:
    "Tra cứu bảng tính tan 154 cặp ion, màu sắc kết tủa thực tế, dãy điện hóa kim loại và tính sức điện động chuẩn E° pin Galvani theo GDPT 2018.",
  alternates: {
    canonical: "/tools/chem-reference",
  },
  openGraph: {
    title: "Bảng Tính Tan & Dãy Điện Hóa — ChemVerse VN",
    description:
      "Công cụ tra cứu tính tan, màu kết tủa và tính sức điện động pin Galvani chuẩn GDPT 2018.",
    url: "/tools/chem-reference",
    type: "website",
  },
};

export default function ChemReferenceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
