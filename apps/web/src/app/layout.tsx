import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Deal Room",
  description: "A two-player real-time deal game."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
