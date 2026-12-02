"use client";

import { useEffect } from "react";

export default function ResearchWorkspace() {
  useEffect(() => {
    let active = true;
    const load = (url: string) =>
      new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = url;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("未能加载工作台"));
        document.head.appendChild(script);
      });
    (async () => {
      await load("/shell.js");
      if (active) await load("/workspace.js");
    })().catch(() => {
      if (active)
        document.querySelector("#app")!.textContent =
          "工作台加载失败，请刷新页面重试。";
    });
    return () => {
      active = false;
    };
  }, []);
  return (
    <>
      <div id="app">
        <div className="boot">正在读取研究工作台…</div>
      </div>
      <div id="dialogs" />
      <div id="announcements" aria-live="polite" />
    </>
  );
}
