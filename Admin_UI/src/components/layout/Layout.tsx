import { useState } from "react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { PageTabs } from "./PageTabs";
import { cn } from "@/lib/utils";

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="flex h-full bg-zinc-100 overflow-hidden">
      {/* 左侧侧边栏 */}
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
      />

      {/* 右侧主内容区 */}
      <div className="flex flex-col flex-1 min-w-0">
        {/* 顶部 Header */}
        <Header />

        {/* 多页签导航 */}
        <PageTabs />

        {/* 内容区 */}
        <main className="flex-1 overflow-auto p-4">
          <div
            className={cn(
              "min-h-full bg-white border border-zinc-200",
              "transition-all duration-200"
            )}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
