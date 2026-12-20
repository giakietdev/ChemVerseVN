import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Đăng ký tài khoản",
  description:
    "Tạo tài khoản học sinh hoặc giáo viên miễn phí trên ChemVerse VN để luyện đề Hóa học THPT 2025 và làm thí nghiệm ảo.",
  alternates: {
    canonical: "/auth/register",
  },
  openGraph: {
    title: "Đăng ký tài khoản — ChemVerse VN",
    description:
      "Tham gia ChemVerse VN miễn phí cho học sinh lớp 10, 11, 12 và giáo viên Hóa học THPT.",
    url: "/auth/register",
    type: "website",
  },
};

export default function RegisterLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
