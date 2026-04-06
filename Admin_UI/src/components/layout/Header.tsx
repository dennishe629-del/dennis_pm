import { Bell, User, LogOut } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/stores/authStore";

export function Header() {
  const { user, clearAuth } = useAuthStore();

  return (
    <header className="flex items-center justify-between h-12 px-4 bg-white border-b border-zinc-200">
      {/* 左侧 - 面包屑或标题 */}
      <div className="flex items-center text-sm text-zinc-600">
        <span className="font-medium text-zinc-900">控制台</span>
        <span className="mx-2 text-zinc-300">/</span>
        <span>订单管理</span>
      </div>

      {/* 右侧 - 用户中心 */}
      <div className="flex items-center gap-2">
        {/* 通知图标 */}
        <button className="relative flex items-center justify-center w-8 h-8 rounded hover:bg-zinc-100 transition-colors">
          <Bell className="w-4 h-4 text-zinc-600" />
          <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-red-500 rounded-full" />
        </button>

        {/* 用户下拉菜单 */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2 h-8 px-2 rounded hover:bg-zinc-100 transition-colors">
              <div className="flex items-center justify-center w-6 h-6 bg-zinc-200 rounded-full">
                <User className="w-3.5 h-3.5 text-zinc-600" />
              </div>
              <span className="text-sm text-zinc-700 max-w-[100px] truncate">
                {user?.name || "管理员"}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem className="text-xs cursor-pointer">
              <User className="w-3.5 h-3.5 mr-2" />
              个人中心
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-xs cursor-pointer text-red-600 focus:text-red-600"
              onClick={clearAuth}
            >
              <LogOut className="w-3.5 h-3.5 mr-2" />
              退出登录
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
