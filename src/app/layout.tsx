import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "모두타 관리자 웹",
  description: "공공자전거 모두타 운영센터",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="antialiased">{children}</body>
    </html>
  );
}
