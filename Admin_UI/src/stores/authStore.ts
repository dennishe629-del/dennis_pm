import { create } from "zustand";
import { devtools } from "zustand/middleware";

// 权限码定义示例
export type PermissionCode =
  | "order:view"
  | "order:create"
  | "order:edit"
  | "order:delete"
  | "order:export"
  | "user:view"
  | "user:manage"
  | "system:*";

interface UserInfo {
  id: string;
  name: string;
  avatar?: string;
  roles: string[];
  permissions: PermissionCode[];
}

interface AuthState {
  isAuthenticated: boolean;
  user: UserInfo | null;
  isLoading: boolean;
}

interface AuthActions {
  setUser: (user: UserInfo) => void;
  clearAuth: () => void;
  // 权限检查
  hasPermission: (permission: PermissionCode | PermissionCode[]) => boolean;
  // 角色检查
  hasRole: (role: string | string[]) => boolean;
}

export const useAuthStore = create<AuthState & AuthActions>()(
  devtools(
    (set, get) => ({
      isAuthenticated: false,
      user: null,
      isLoading: false,

      setUser: (user) => {
        set({ user, isAuthenticated: true });
      },

      clearAuth: () => {
        set({ user: null, isAuthenticated: false });
      },

      hasPermission: (permission) => {
        const { user } = get();
        if (!user) return false;

        // 超级管理员拥有所有权限
        if (user.permissions.includes("system:*")) return true;

        const permissions = Array.isArray(permission)
          ? permission
          : [permission];

        return permissions.some((p) => {
          // 支持通配符匹配，如 "order:*" 匹配 "order:view"
          const wildcard = p.split(":")[0] + ":*";
          return (
            user.permissions.includes(p) || user.permissions.includes(wildcard as PermissionCode)
          );
        });
      },

      hasRole: (role) => {
        const { user } = get();
        if (!user) return false;

        const roles = Array.isArray(role) ? role : [role];
        return roles.some((r) => user.roles.includes(r));
      },
    }),
    { name: "AuthStore" }
  )
);
