import { ReactNode } from "react";
import { useAuthStore, type PermissionCode } from "@/stores/authStore";
import { cn } from "@/lib/utils";

interface AuthWrapperProps {
  /** 所需权限码 */
  requiredPerm?: PermissionCode | PermissionCode[];
  /** 所需角色 */
  requiredRole?: string | string[];
  /** 权限检查模式：'any' 任一满足即可，'all' 全部满足 */
  mode?: "any" | "all";
  /** 无权限时的回显方式 */
  fallback?: "hidden" | "disabled" | "custom" | ReactNode;
  /** 自定义无权限内容 */
  customFallback?: ReactNode;
  /** 子元素 */
  children: ReactNode;
  /** 透传的 className */
  className?: string;
  /** 用于 disabled 状态的样式 */
  disabledClassName?: string;
}

/**
 * 权限包裹组件 - 企业级按钮级权限控制
 * 
 * @example
 * // 基础用法 - 有权限显示，无权限隐藏
 * <AuthWrapper requiredPerm="order:delete">
 *   <Button>删除</Button>
 * </AuthWrapper>
 * 
 * @example
 * // 多权限 - 任一满足
 * <AuthWrapper requiredPerm={["order:edit", "order:admin"]} mode="any">
 *   <Button>编辑</Button>
 * </AuthWrapper>
 * 
 * @example
 * // 禁用模式 - 无权限时按钮禁用
 * <AuthWrapper requiredPerm="order:delete" fallback="disabled">
 *   <Button>删除</Button>
 * </AuthWrapper>
 * 
 * @example
 * // 自定义回显
 * <AuthWrapper 
 *   requiredPerm="order:export" 
 *   fallback="custom" 
 *   customFallback={<span className="text-zinc-400 text-xs">无权限</span>}
 * >
 *   <Button>导出</Button>
 * </AuthWrapper>
 * 
 * @example
 * // 组合权限检查
 * <AuthWrapper requiredPerm="order:delete" requiredRole="admin">
 *   <Button>管理员删除</Button>
 * </AuthWrapper>
 */
export function AuthWrapper({
  requiredPerm,
  requiredRole,
  mode = "any",
  fallback = "hidden",
  customFallback,
  children,
  className,
  disabledClassName,
}: AuthWrapperProps) {
  const { hasPermission, hasRole } = useAuthStore();

  // 检查权限
  const checkPermission = (): boolean => {
    if (!requiredPerm) return true;
    return hasPermission(requiredPerm);
  };

  // 检查角色
  const checkRole = (): boolean => {
    if (!requiredRole) return true;
    return hasRole(requiredRole);
  };

  // 综合权限判断
  const hasAccess = () => {
    const permCheck = checkPermission();
    const roleCheck = checkRole();

    if (mode === "all") {
      return permCheck && roleCheck;
    }
    // any 模式下，如果有设置权限则检查权限，有设置角色则检查角色
    if (requiredPerm && requiredRole) {
      return permCheck || roleCheck;
    }
    return permCheck && roleCheck;
  };

  const accessible = hasAccess();

  // 无权限时的处理
  if (!accessible) {
    switch (fallback) {
      case "hidden":
        return null;
      case "disabled":
        return (
          <div className={cn("inline-block", className)}>
            {(() => {
              // 克隆子元素并添加 disabled 属性
              const child = children as React.ReactElement<{
                disabled?: boolean;
                className?: string;
              }>;
              if (!child || typeof child !== "object") return child;
              
              return (
                <child.type
                  {...child.props}
                  disabled
                  className={cn(
                    child.props.className,
                    "opacity-50 cursor-not-allowed",
                    disabledClassName
                  )}
                />
              );
            })()}
          </div>
        );
      case "custom":
        return <>{customFallback}</>;
      default:
        // 如果 fallback 是 ReactNode，直接渲染
        if (typeof fallback !== "string") {
          return <>{fallback}</>;
        }
        return null;
    }
  }

  return <div className={cn("inline-block", className)}>{children}</div>;
}

// ============================================
// 便捷语法糖组件
// ============================================

interface PermButtonProps extends Omit<AuthWrapperProps, "fallback"> {
  /** 按钮变体 */
  variant?: "primary" | "default" | "ghost" | "danger";
  /** 按钮尺寸 */
  size?: "sm" | "md";
  /** 点击事件 */
  onClick?: () => void;
  /** 按钮内容 */
  label: string;
  /** 是否加载中 */
  loading?: boolean;
  /** 自定义图标 */
  icon?: ReactNode;
}

/**
 * 权限按钮 - 专为表格操作列设计的紧凑按钮
 * 
 * @example
 * // 表格操作列用法
 * <PermButton 
 *   label="编辑" 
 *   requiredPerm="order:edit" 
 *   variant="ghost" 
 *   size="sm"
 *   onClick={() => handleEdit(record)}
 * />
 * <span className="text-zinc-300 mx-1">|</span>
 * <PermButton 
 *   label="删除" 
 *   requiredPerm="order:delete" 
 *   variant="ghost" 
 *   size="sm"
 *   fallback="disabled"
 *   onClick={() => handleDelete(record)}
 * />
 */
export function PermButton({
  label,
  variant = "default",
  size = "sm",
  onClick,
  loading,
  icon,
  requiredPerm,
  requiredRole,
  mode = "any",
}: PermButtonProps) {
  const baseClasses = cn(
    "inline-flex items-center justify-center rounded transition-colors",
    "text-xs leading-tight",
    size === "sm" && "h-6 px-2",
    size === "md" && "h-8 px-3",
    variant === "primary" && "bg-zinc-900 text-white hover:bg-zinc-800",
    variant === "default" && "bg-white border border-zinc-200 hover:bg-zinc-50",
    variant === "ghost" && "hover:bg-zinc-100 text-zinc-600 hover:text-zinc-900",
    variant === "danger" && "text-red-600 hover:bg-red-50 hover:text-red-700",
    loading && "opacity-50 cursor-wait"
  );

  const button = (
    <button
      className={baseClasses}
      onClick={onClick}
      disabled={loading}
    >
      {loading ? (
        <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin mr-1" />
      ) : icon ? (
        <span className="mr-1">{icon}</span>
      ) : null}
      {label}
    </button>
  );

  return (
    <AuthWrapper
      requiredPerm={requiredPerm}
      requiredRole={requiredRole}
      mode={mode}
      fallback="hidden"
    >
      {button}
    </AuthWrapper>
  );
}

/**
 * 权限文字链接 - 超紧凑模式
 * 
 * @example
 * // 表格操作列极简用法
 * <PermLink label="编辑" requiredPerm="order:edit" onClick={handleEdit} />
 * <span className="text-zinc-300">|</span>
 * <PermLink label="删除" requiredPerm="order:delete" danger onClick={handleDelete} />
 */
interface PermLinkProps {
  label: string;
  requiredPerm?: PermissionCode | PermissionCode[];
  requiredRole?: string | string[];
  onClick?: () => void;
  danger?: boolean;
  className?: string;
}

export function PermLink({
  label,
  requiredPerm,
  requiredRole,
  onClick,
  danger = false,
  className,
}: PermLinkProps) {
  return (
    <AuthWrapper
      requiredPerm={requiredPerm}
      requiredRole={requiredRole}
      fallback="hidden"
    >
      <button
        onClick={onClick}
        className={cn(
          "text-xs px-1 py-0.5 rounded transition-colors",
          danger
            ? "text-red-600 hover:bg-red-50"
            : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100",
          className
        )}
      >
        {label}
      </button>
    </AuthWrapper>
  );
}
