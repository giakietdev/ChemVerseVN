import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Bảng Tuần Hoàn 118 Nguyên Tố Hóa Học (IUPAC)",
  description:
    "Tra cứu trực quan 118 nguyên tố hóa học theo chuẩn IUPAC GDPT 2018: cấu hình electron, độ âm điện, khối lượng nguyên tử và nhóm nguyên tố.",
  alternates: {
    canonical: "/tools/periodic-table",
  },
  openGraph: {
    title: "Bảng Tuần Hoàn 118 Nguyên Tố — ChemVerse VN",
    description:
      "Bảng tuần hoàn hóa học tương tác chuẩn IUPAC cho học sinh THPT lớp 10, 11, 12.",
    url: "/tools/periodic-table",
    type: "website",
  },
};

export default function PeriodicTableLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
