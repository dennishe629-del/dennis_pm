import { create } from "zustand";
import { persist } from "zustand/middleware";
import { devtools } from "zustand/middleware";

export interface TabItem {
  id: string;
  title: string;
  path: string;
  closable?: boolean;
  icon?: string;
  // 页签状态缓存（如筛选条件、滚动位置）
  state?: Record<string, unknown>;
}

interface TabState {
  // 页签列表
  tabs: TabItem[];
  // 当前激活页签
  activeTabId: string;
  // 固定页签（不可关闭）
  pinnedTabs: string[];
}

interface TabActions {
  // 添加页签
  addTab: (tab: Omit<TabItem, "closable">) => void;
  // 关闭页签
  closeTab: (tabId: string) => void;
  // 关闭其他页签
  closeOthers: (tabId: string) => void;
  // 关闭右侧页签
  closeRight: (tabId: string) => void;
  // 激活页签
  activateTab: (tabId: string) => void;
  // 更新页签状态
  updateTabState: (tabId: string, state: Record<string, unknown>) => void;
  // 刷新页签（重新加载组件）
  refreshTab: (tabId: string) => void;
  // 拖拽排序
  reorderTabs: (dragIndex: number, hoverIndex: number) => void;
}

const defaultTabs: TabItem[] = [
  { id: "dashboard", title: "概览", path: "/dashboard", closable: false },
];

export const useTabStore = create<TabState & TabActions>()(
  devtools(
    persist(
      (set, get) => ({
        // State
        tabs: [...defaultTabs],
        activeTabId: "dashboard",
        pinnedTabs: ["dashboard"],

        // Actions
        addTab: (tab) => {
          const { tabs, activeTabId } = get();
          const existingTab = tabs.find((t) => t.id === tab.id);

          if (existingTab) {
            // 页签已存在，直接激活
            if (activeTabId !== tab.id) {
              set({ activeTabId: tab.id });
            }
            return;
          }

          // 新增页签
          const newTab: TabItem = {
            ...tab,
            closable: !get().pinnedTabs.includes(tab.id),
          };

          set({
            tabs: [...tabs, newTab],
            activeTabId: tab.id,
          });
        },

        closeTab: (tabId) => {
          const { tabs, activeTabId, pinnedTabs } = get();

          // 固定页签不可关闭
          if (pinnedTabs.includes(tabId)) return;

          const newTabs = tabs.filter((t) => t.id !== tabId);

          // 如果关闭的是当前激活页签，需要切换
          let newActiveId = activeTabId;
          if (activeTabId === tabId) {
            const closedIndex = tabs.findIndex((t) => t.id === tabId);
            // 优先激活左侧页签
            const targetTab = tabs[closedIndex - 1] || newTabs[0];
            newActiveId = targetTab?.id || "";
          }

          set({
            tabs: newTabs,
            activeTabId: newActiveId,
          });
        },

        closeOthers: (tabId) => {
          const { tabs, pinnedTabs } = get();
          const keepTabs = tabs.filter(
            (t) => t.id === tabId || pinnedTabs.includes(t.id)
          );
          set({
            tabs: keepTabs,
            activeTabId: tabId,
          });
        },

        closeRight: (tabId) => {
          const { tabs, activeTabId, pinnedTabs } = get();
          const tabIndex = tabs.findIndex((t) => t.id === tabId);
          const leftTabs = tabs.slice(0, tabIndex + 1);

          // 如果当前激活页签在右侧被关闭的范围内，切换到当前页签
          const newActiveId = tabs.some(
            (t, i) => i > tabIndex && t.id === activeTabId
          )
            ? tabId
            : activeTabId;

          set({
            tabs: leftTabs,
            activeTabId: newActiveId,
          });
        },

        activateTab: (tabId) => {
          set({ activeTabId: tabId });
        },

        updateTabState: (tabId, state) => {
          const { tabs } = get();
          set({
            tabs: tabs.map((t) =>
              t.id === tabId ? { ...t, state: { ...t.state, ...state } } : t
            ),
          });
        },

        refreshTab: (tabId) => {
          // 通过 key 变化触发重新挂载
          const { tabs } = get();
          set({
            tabs: tabs.map((t) =>
              t.id === tabId
                ? { ...t, state: { ...t.state, _refreshKey: Date.now() } }
                : t
            ),
          });
        },

        reorderTabs: (dragIndex, hoverIndex) => {
          const { tabs } = get();
          const draggedTab = tabs[dragIndex];
          const newTabs = [...tabs];
          newTabs.splice(dragIndex, 1);
          newTabs.splice(hoverIndex, 0, draggedTab);
          set({ tabs: newTabs });
        },
      }),
      {
        name: "tab-store",
        // 持久化时排除某些字段
        partialize: (state) => ({
          tabs: state.tabs,
          activeTabId: state.activeTabId,
        }),
      }
    ),
    { name: "TabStore" }
  )
);

// 便捷 Hook：获取当前页签信息
export const useCurrentTab = () => {
  const { tabs, activeTabId } = useTabStore();
  return tabs.find((t) => t.id === activeTabId) || null;
};

// 便捷 Hook：判断页签是否激活
export const useIsTabActive = (tabId: string) => {
  const { activeTabId } = useTabStore();
  return activeTabId === tabId;
};
