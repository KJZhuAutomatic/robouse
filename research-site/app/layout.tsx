import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RoboUse · 研究工作台",
  description: "追踪 RoboUse 实验运行、部署环境和研究进度。",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head>
        <link rel="stylesheet" href="/style.css" />
        <link rel="stylesheet" href="/workspace.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
