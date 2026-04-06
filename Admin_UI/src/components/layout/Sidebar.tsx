import { useState } from "react";
import { ChevronLeft, ChevronRight, Home, FileText, Users, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTabStore } from "@/stores/tabStore";

interface MenuItem {
  id: string;
  title: string;
  icon: React.ReactNode;
  path: string;
  children?: MenuItem[];
}

const menuItems: MenuItem[] = [
  { id: "dashboard", title: "概览", icon: <Home className="w-4 h-4" />, path: "/dashboard" },
  {
    id: "orders",
    title: "订单管理",
    icon: <FileText className="w-4 h-4" />,
    path: "/orders",
  },
  { id: "users", title: "用户管理", icon: <Users className="w-4 h-4" />, path: "/users" },
  { id: "settings", title: "系统设置", icon: <Settings className="w-4 h-4" />, path: "/settings" },
];

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const { addTab, activateTab, tabs } = useTabStore();
  const [activeMenu, setActiveMenu] = useState("dashboard");

  const handleMenuClick = (item: MenuItem) => {
    setActiveMenu(item.id);
    
    // 检查页签是否已存在
    const existingTab = tabs.find((t) => t.id === item.id);
    if (existingTab) {
      activateTab(item.id);
    } else {
      addTab({
        id: item.id,
        title: item.title,
        path: item.path,
      });
    }
  };

  return (
    <aside
      className={cn(
        "flex flex-col h-full bg-zinc-900 text-zinc-300 transition-all duration-200",
        collapsed ? "w-14" : "w-52"
      )}
    >
      {/* Logo区域 */}
      <div className="flex items-center h-12 px-3 border-b border-zinc-800">
        <div className="flex items-center justify-center w-8 h-8 bg-zinc-800 rounded text-white font-bold text-xs">
          A
        </div>
        {!collapsed && (
          <span className="ml-2 text-sm font-medium text-white truncate">
            Admin Pro
          </span>
        )}
      </div>

      {/* 菜单区域 */}
      <nav className="flex-1 overflow-y-auto py-2">
        {menuItems.map((item) => (
          <button
            key={item.id}
            onClick={() => handleMenuClick(item)}
            className={cn(
              "w-full flex items-center h-9 px-3 text-xs transition-colors",
              "hover:text-white hover:bg-zinc-800",
              activeMenu === item.id && "text-white bg-zinc-800"
            )}
            title={collapsed ? item.title : undefined}
          >
            <span className="flex-shrink-0">{item.icon}</span>
            {!collapsed && <span className="ml-3 truncate">{item.title}</span>}
          </button>
        ))}
      </nav>

      {/* 折叠按钮 */}
      <div className="h-10 border-t border-zinc-800 flex items-center justify-center">
        <button
          onClick={onToggle}
          className="flex items-center justify-center w-6 h-6 rounded hover:bg-zinc-800 transition-colors"
          title={collapsed ? "展开" : "折叠"}
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>
    </aside>
  );
}
