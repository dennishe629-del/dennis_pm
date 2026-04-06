import { Skeleton } from "@/components/ui/skeleton";

interface TableSkeletonProps {
  /** 行数 */
  rows?: number;
  /** 列数 */
  columns?: number;
  /** 是否显示操作列 */
  showActions?: boolean;
}

/**
 * 表格骨架屏 - 企业级数据加载占位
 * 
 * @example
 * <TableSkeleton rows={10} columns={6} showActions />
 */
export function TableSkeleton({
  rows = 10,
  columns = 6,
  showActions = true,
}: TableSkeletonProps) {
  return (
    <div className="border border-zinc-200">
      {/* 表头骨架 */}
      <div className="flex bg-zinc-50 border-b border-zinc-200">
        {Array.from({ length: columns }).map((_, i) => (
          <div
            key={`header-${i}`}
            className="flex-1 px-2 py-2"
            style={{
              flex: i === 0 ? 1.5 : i === columns - 1 && showActions ? 1.2 : 1,
            }}
          >
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>

      {/* 行骨架 */}
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div
          key={`row-${rowIndex}`}
          className="flex border-b border-zinc-200 last:border-b-0"
        >
          {Array.from({ length: columns }).map((_, colIndex) => (
            <div
              key={`cell-${rowIndex}-${colIndex}`}
              className="flex-1 px-2 py-3"
              style={{
                flex:
                  colIndex === 0
                    ? 1.5
                    : colIndex === columns - 1 && showActions
                    ? 1.2
                    : 1,
              }}
            >
              <Skeleton
                className="h-3"
                style={{
                  width: colIndex === 0 ? "80%" : colIndex === 1 ? "60%" : "40%",
                }}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * 紧凑表格骨架屏 - 用于小区域
 */
export function CompactTableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-2">
          <Skeleton className="h-8 flex-1" />
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-24" />
        </div>
      ))}
    </div>
  );
}
