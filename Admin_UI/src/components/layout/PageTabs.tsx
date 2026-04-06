import { X, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTabStore } from "@/stores/tabStore";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

export function PageTabs() {
  const {
    tabs,
    activeTabId,
    pinnedTabs,
    activateTab,
    closeTab,
    closeOthers,
    closeRight,
    refreshTab,
  } = useTabStore();

  const handleTabClick = (tabId: string) => {
    activateTab(tabId);
  };

  const handleTabClose = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    closeTab(tabId);
  };

  const handleRefresh = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    refreshTab(tabId);
  };

  return (
    <div className="flex items-center h-8 bg-white border-b border-zinc-200 overflow-hidden">
      <div className="flex items-center h-full overflow-x-auto scrollbar-hide">
        {tabs.map((tab) => {
          const isActive = activeTabId === tab.id;
          const isPinned = pinnedTabs.includes(tab.id);

          return (
            <ContextMenu key={tab.id}>
              <ContextMenuTrigger>
                <div
                  onClick={() => handleTabClick(tab.id)}
                  className={cn(
                    "group relative flex items-center h-full px-3 min-w-[100px] max-w-[160px] cursor-pointer select-none transition-colors",
                    "border-r border-zinc-200",
                    isActive
                      ? "bg-zinc-100 text-zinc-900"
                      : "bg-white text-zinc-600 hover:bg-zinc-50"
                  )}
                >
                  {/* 页签标题 */}
                  <span className="flex-1 text-xs truncate leading-tight">
                    {tab.title}
                  </span>

                  {/* 刷新按钮（仅激活时显示） */}
                  {isActive && (
                    <button
                      onClick={(e) => handleRefresh(e, tab.id)}
                      className="ml-1 p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-zinc-200 transition-all"
                      title="刷新"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  )}

                  {/* 关闭按钮（非固定页签） */}
                  {!isPinned && (
                    <button
                      onClick={(e) => handleTabClose(e, tab.id)}
                      className={cn(
                        "ml-1 p-0.5 rounded transition-all",
                        isActive
                          ? "opacity-100 hover:bg-zinc-200"
                          : "opacity-0 group-hover:opacity-100 hover:bg-zinc-200"
                      )}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}

                  {/* 底部激活指示条 */}
                  {isActive && (
                    <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-zinc-900" />
                  )}
                </div>
              </ContextMenuTrigger>

              {/* 右键菜单 */}
              <ContextMenuContent className="w-36">
                <ContextMenuItem
                  className="text-xs cursor-pointer"
                  onClick={() => refreshTab(tab.id)}
                >
                  <RefreshCw className="w-3 h-3 mr-2" />
                  刷新当前
                </ContextMenuItem>
                {!isPinned && (
                  <ContextMenuItem
                    className="text-xs cursor-pointer"
                    onClick={() => closeTab(tab.id)}
                  >
                    <X className="w-3 h-3 mr-2" />
                    关闭当前
                  </ContextMenuItem>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem
                  className="text-xs cursor-pointer"
                  onClick={() => closeOthers(tab.id)}
                >
                  关闭其他
                </ContextMenuItem>
                <ContextMenuItem
                  className="text-xs cursor-pointer"
                  onClick={() => closeRight(tab.id)}
                >
                  关闭右侧
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          );
        })}
      </div>
    </div>
  );
}
