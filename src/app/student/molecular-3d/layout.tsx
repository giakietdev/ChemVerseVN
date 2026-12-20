import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Mô Hình Phân Tử 3D Tương Tác (VSEPR & Hữu Cơ)",
  description:
    "Khám phá cấu trúc không gian 3D tương tác của các phân tử vô cơ và hữu cơ theo thuyết VSEPR, góc liên kết và lai hóa chuẩn GDPT 2018.",
  alternates: {
    canonical: "/student/molecular-3d",
  },
  openGraph: {
    title: "Mô Hình Phân Tử 3D — ChemVerse VN",
    description:
      "Quan sát và xoay 360° các mô hình phân tử hóa học 3D trực quan ngay trên trình duyệt.",
    url: "/student/molecular-3d",
    type: "website",
  },
};

export default function Molecular3DLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
