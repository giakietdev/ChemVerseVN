import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Đăng nhập",
  description:
    "Đăng nhập vào nền tảng học tập, phòng thí nghiệm ảo và luyện thi Hóa học THPT 2025 ChemVerse VN.",
  alternates: {
    canonical: "/auth/login",
  },
  openGraph: {
    title: "Đăng nhập — ChemVerse VN",
    description:
      "Truy cập lộ trình học Hóa THPT 2025, phòng thi thử và lớp học trực tuyến trên ChemVerse VN.",
    url: "/auth/login",
    type: "website",
  },
};

export default function LoginLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
