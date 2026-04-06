import { FileSearch, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  /** 标题 */
  title?: string;
  /** 描述 */
  description?: string;
  /** 图标 */
  icon?: React.ReactNode;
  /** 是否显示创建按钮 */
  showCreate?: boolean;
  /** 创建按钮文字 */
  createText?: string;
  /** 创建按钮点击事件 */
  onCreate?: () => void;
  /** 自定义操作区 */
  actions?: React.ReactNode;
  /** 紧凑模式 */
  compact?: boolean;
  /** 自定义类名 */
  className?: string;
}

/**
 * 空状态占位组件 - 企业级数据为空提示
 * 
 * @example
 * // 基础用法
 * <EmptyState />
 * 
 * @example
 * // 带创建按钮
 * <EmptyState 
 *   title="暂无订单"
 *   description="点击按钮创建您的第一个订单"
 *   showCreate
 *   onCreate={handleCreate}
 * />
 * 
 * @example
 * // 紧凑模式（用于小容器）
 * <EmptyState compact />
 * 
 * @example
 * // 自定义操作
 * <EmptyState 
 *   actions={
 *     <>
 *       <Button variant="outline" size="sm">导入</Button>
 *       <Button size="sm">创建</Button>
 *     </>
 *   }
 * />
 */
export function EmptyState({
  title = "暂无数据",
  description = "当前列表为空，请添加数据或调整筛选条件",
  icon,
  showCreate = false,
  createText = "立即创建",
  onCreate,
  actions,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center bg-white",
        compact ? "py-8 px-4" : "py-16 px-4",
        className
      )}
    >
      {/* 图标 */}
      <div
        className={cn(
          "flex items-center justify-center bg-zinc-50 text-zinc-400",
          compact ? "w-12 h-12 rounded-lg mb-3" : "w-16 h-16 rounded-xl mb-4"
        )}
      >
        {icon || (
          <FileSearch
            className={cn(compact ? "w-6 h-6" : "w-8 h-8")}
            strokeWidth={1.5}
          />
        )}
      </div>

      {/* 标题 */}
      <h3
        className={cn(
          "font-medium text-zinc-900",
          compact ? "text-sm mb-1" : "text-base mb-2"
        )}
      >
        {title}
      </h3>

      {/* 描述 */}
      <p
        className={cn(
          "text-zinc-500 text-center",
          compact ? "text-xs mb-3 max-w-[200px]" : "text-sm mb-4 max-w-[300px]"
        )}
      >
        {description}
      </p>

      {/* 操作区 */}
      {(showCreate || actions) && (
        <div className="flex items-center gap-2">
          {actions}
          {showCreate && (
            <button
              onClick={onCreate}
              className={cn(
                "inline-flex items-center justify-center rounded",
                "bg-zinc-900 text-white hover:bg-zinc-800 transition-colors",
                compact ? "h-7 px-3 text-xs" : "h-8 px-4 text-sm"
              )}
            >
              <Plus className={cn("mr-1", compact ? "w-3.5 h-3.5" : "w-4 h-4")} />
              {createText}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 搜索空状态 - 用于筛选结果为空
 */
export function SearchEmptyState({
  onClear,
  className,
}: {
  onClear?: () => void;
  className?: string;
}) {
  return (
    <EmptyState
      title="未找到匹配数据"
      description="请尝试调整筛选条件或搜索关键词"
      icon={<FileSearch className="w-6 h-6" strokeWidth={1.5} />}
      compact
      className={className}
      actions={
        onClear ? (
          <button
            onClick={onClear}
            className="h-7 px-3 text-xs bg-white border border-zinc-200 rounded hover:bg-zinc-50 transition-colors"
          >
            清除筛选
          </button>
        ) : undefined
      }
    />
  );
}
