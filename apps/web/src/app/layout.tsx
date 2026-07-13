import type { Metadata } from "next";
import { MusicPlayer } from "@/components/MusicPlayer";
import "./globals.css";

export const metadata: Metadata = {
  title: "DealGoLegend",
  description: "DealGoLegend 赌狗传奇，双人实时交易箱游戏。"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        {children}
        <MusicPlayer />
      </body>
    </html>
  );
}
