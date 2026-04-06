import { useMemo, useState, useCallback, useRef } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
  type ColumnOrderState,
  type VisibilityState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ChevronUp,
  ChevronDown,
  Settings2,
  MoreHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "./TableSkeleton";
import { EmptyState } from "./EmptyState";
import { AuthWrapper, PermLink } from "@/components/auth/AuthWrapper";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// ============================================
// 类型定义
// ============================================

export interface DenseTableColumn<T = unknown> {
  key: string;
  title: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  fixed?: "left" | "right";
  align?: "left" | "center" | "right";
  sortable?: boolean;
  ellipsis?: boolean;
  /** 是否可隐藏 */
  hideable?: boolean;
  /** 默认是否隐藏 */
  defaultHidden?: boolean;
  render?: (record: T, index: number) => React.ReactNode;
}

export interface TableAction<T = unknown> {
  key: string;
  label: string;
  /** 权限码 */
  permission?: string | string[];
  /** 是否为危险操作（红色） */
  danger?: boolean;
  /** 点击回调 */
  onClick: (record: T) => void;
  /** 是否禁用 */
  disabled?: (record: T) => boolean;
}

export interface DenseTableProps<T = unknown> {
  /** 列配置 */
  columns: DenseTableColumn<T>[];
  /** 数据源 */
  data: T[];
  /** 行唯一标识字段 */
  rowKey?: keyof T;
  /** 表格操作 */
  actions?: TableAction<T>[];
  /** 自定义操作列渲染 */
  actionRender?: (record: T, index: number) => React.ReactNode;
  /** 加载状态 */
  loading?: boolean;
  /** 空状态配置 */
  emptyProps?: {
    title?: string;
    description?: string;
  };
  /** 虚拟滚动配置 */
  virtual?: {
    enabled?: boolean;
    rowHeight?: number;
    overscan?: number;
  };
  /** 固定高度（用于虚拟滚动） */
  height?: number;
  /** 点击行 */
  onRowClick?: (record: T) => void;
  /** 行类名 */
  rowClassName?: (record: T, index: number) => string;
  /** 排序变化 */
  onSortChange?: (sorting: SortingState) => void;
  /** 列设置变化 */
  onColumnChange?: (columns: string[]) => void;
  /** 工具栏插槽 */
  toolbar?: React.ReactNode;
  /** 底部插槽（分页等） */
  footer?: React.ReactNode;
  /** 表格类名 */
  className?: string;
}

// ============================================
// 表格组件
// ============================================

export function DenseTable<T extends Record<string, unknown>>({
  columns,
  data,
  rowKey = "id" as keyof T,
  actions,
  actionRender,
  loading = false,
  emptyProps,
  virtual = { enabled: true, rowHeight: 36, overscan: 5 },
  height = 500,
  onRowClick,
  rowClassName,
  onSortChange,
  onColumnChange,
  toolbar,
  footer,
  className,
}: DenseTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(
    columns.map((c) => c.key)
  );

  const tableContainerRef = useRef<HTMLDivElement>(null);

  // 构建 TanStack Table 列定义
  const tableColumns = useMemo<ColumnDef<T>[]>(() => {
    const baseColumns: ColumnDef<T>[] = columns.map((col) => ({
      id: col.key,
      accessorKey: col.key,
      header: col.title,
      size: col.width || 120,
      minSize: col.minWidth || 60,
      maxSize: col.maxWidth || 400,
      enableSorting: col.sortable ?? false,
      enableHiding: col.hideable ?? true,
      meta: {
        align: col.align || "left",
        fixed: col.fixed,
        ellipsis: col.ellipsis ?? true,
      },
      cell: (info) => {
        const value = info.getValue();
        const row = info.row.original;
        const index = info.row.index;

        if (col.render) {
          return col.render(row, index);
        }

        const content = String(value ?? "-");

        if (col.ellipsis) {
          return (
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="block truncate">{content}</span>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs">
                  <p className="text-xs">{content}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          );
        }

        return content;
      },
    }));

    // 添加操作列
    if (actions?.length || actionRender) {
      baseColumns.push({
        id: "actions",
        header: "操作",
        size: actions?.length ? actions.length * 50 + 20 : 100,
        minSize: 80,
        enableSorting: false,
        enableHiding: false,
        meta: {
          align: "center",
          fixed: "right",
        },
        cell: (info) => {
          const record = info.row.original;
          const index = info.row.index;

          if (actionRender) {
            return actionRender(record, index);
          }

          return (
            <div className="flex items-center justify-center gap-0">
              {actions?.map((action, i) => (
                <span key={action.key} className="flex items-center">
                  <AuthWrapper
                    requiredPerm={action.permission as any}
                    fallback="hidden"
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        action.onClick(record);
                      }}
                      disabled={action.disabled?.(record)}
                      className={cn(
                        "text-xs px-1.5 py-0.5 rounded transition-colors",
                        "hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed",
                        action.danger
                          ? "text-red-600 hover:text-red-700 hover:bg-red-50"
                          : "text-zinc-600 hover:text-zinc-900"
                      )}
                    >
                      {action.label}
                    </button>
                  </AuthWrapper>
                  {i < actions.length - 1 && (
                    <span className="text-zinc-300 mx-0.5">|</span>
                  )}
                </span>
              ))}
            </div>
          );
        },
      });
    }

    return baseColumns;
  }, [columns, actions, actionRender]);

  // 表格实例
  const table = useReactTable({
    data,
    columns: tableColumns,
    state: {
      sorting,
      columnVisibility,
      columnOrder,
    },
    onSortingChange: (updater) => {
      const newSorting =
        typeof updater === "function" ? updater(sorting) : updater;
      setSorting(newSorting);
      onSortChange?.(newSorting);
    },
    onColumnVisibilityChange: setColumnVisibility,
    onColumnOrderChange: setColumnOrder,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  // 虚拟滚动
  const { rows } = table.getRowModel();
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => virtual.rowHeight || 36,
    overscan: virtual.overscan || 5,
    enabled: virtual.enabled,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();

  // 计算固定列位置
  const getFixedStyle = useCallback(
    (columnId: string): React.CSSProperties => {
      const col = columns.find((c) => c.key === columnId);
      if (!col?.fixed) return {};

      const visibleCols = table.getVisibleLeafColumns();
      const colIndex = visibleCols.findIndex((c) => c.id === columnId);

      if (col.fixed === "left") {
        const leftPos = visibleCols
          .slice(0, colIndex)
          .reduce((sum, c) => sum + (c.getSize() || 120), 0);
        return {
          position: "sticky",
          left: leftPos,
          zIndex: 20,
        };
      }

      if (col.fixed === "right") {
        const rightPos = visibleCols
          .slice(colIndex + 1)
          .reduce((sum, c) => sum + (c.getSize() || 120), 0);
        return {
          position: "sticky",
          right: rightPos,
          zIndex: 20,
        };
      }

      return {};
    },
    [columns, table]
  );

  // 加载状态
  if (loading) {
    return <TableSkeleton rows={10} columns={columns.length + (actions ? 1 : 0)} />;
  }

  // 空状态
  if (!data.length) {
    return (
      <EmptyState
        title={emptyProps?.title}
        description={emptyProps?.description}
        compact
      />
    );
  }

  return (
    <div className={cn("flex flex-col bg-white border border-zinc-200", className)}>
      {/* 工具栏 */}
      {toolbar && (
        <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-200">
          {toolbar}
          <ColumnSetting table={table} />
        </div>
      )}

      {/* 表格容器 */}
      <div
        ref={tableContainerRef}
        className="relative overflow-auto"
        style={{ height: virtual.enabled ? height : undefined }}
      >
        <table className="w-full border-collapse">
          {/* 表头 */}
          <thead className="sticky top-0 z-30 bg-zinc-50">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-zinc-200">
                {headerGroup.headers.map((header) => {
                  const meta = header.column.columnDef.meta as any;
                  const fixedStyle = getFixedStyle(header.column.id);
                  const isFixed = !!fixedStyle.position;

                  return (
                    <th
                      key={header.id}
                      colSpan={header.colSpan}
                      className={cn(
                        "px-2 py-2 text-left text-xs font-semibold text-zinc-700",
                        "whitespace-nowrap select-none",
                        "border-b border-zinc-200",
                        meta?.align === "center" && "text-center",
                        meta?.align === "right" && "text-right",
                        isFixed && "bg-zinc-50 shadow-[1px_0_0_0_#e4e4e7]"
                      )}
                      style={{
                        width: header.getSize(),
                        minWidth: header.column.columnDef.minSize,
                        maxWidth: header.column.columnDef.maxSize,
                        ...fixedStyle,
                      }}
                    >
                      {header.isPlaceholder ? null : (
                        <div
                          className={cn(
                            "flex items-center gap-1",
                            meta?.align === "center" && "justify-center",
                            meta?.align === "right" && "justify-end",
                            header.column.getCanSort() &&
                              "cursor-pointer hover:text-zinc-900"
                          )}
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                          {header.column.getCanSort() && (
                            <span className="inline-flex flex-col">
                              <ChevronUp
                                className={cn(
                                  "w-3 h-3 -mb-0.5",
                                  header.column.getIsSorted() === "asc"
                                    ? "text-zinc-900"
                                    : "text-zinc-300"
                                )}
                              />
                              <ChevronDown
                                className={cn(
                                  "w-3 h-3 -mt-0.5",
                                  header.column.getIsSorted() === "desc"
                                    ? "text-zinc-900"
                                    : "text-zinc-300"
                                )}
                              />
                            </span>
                          )}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>

          {/* 表体 */}
          <tbody
            style={
              virtual.enabled
                ? {
                    height: `${rowVirtualizer.getTotalSize()}px`,
                    position: "relative",
                  }
                : undefined
            }
          >
            {virtual.enabled
              ? // 虚拟滚动模式
                virtualRows.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  return (
                    <TableRow
                      key={row.id}
                      row={row}
                      virtualRow={virtualRow}
                      getFixedStyle={getFixedStyle}
                      onRowClick={onRowClick}
                      rowClassName={rowClassName}
                    />
                  );
                })
              : // 普通模式
                rows.map((row, index) => (
                  <TableRow
                    key={row.id}
                    row={row}
                    index={index}
                    getFixedStyle={getFixedStyle}
                    onRowClick={onRowClick}
                    rowClassName={rowClassName}
                  />
                ))}
          </tbody>
        </table>
      </div>

      {/* 底部 */}
      {footer && (
        <div className="px-3 py-2 border-t border-zinc-200 bg-zinc-50">
          {footer}
        </div>
      )}
    </div>
  );
}

// ============================================
// 子组件：表格行
// ============================================

interface TableRowProps<T> {
  row: any;
  index?: number;
  virtualRow?: any;
  getFixedStyle: (columnId: string) => React.CSSProperties;
  onRowClick?: (record: T) => void;
  rowClassName?: (record: T, index: number) => string;
}

function TableRow<T>({
  row,
  index,
  virtualRow,
  getFixedStyle,
  onRowClick,
  rowClassName,
}: TableRowProps<T>) {
  const rowIndex = index ?? virtualRow?.index ?? 0;
  const rowData = row.original as T;

  return (
    <tr
      className={cn(
        "transition-colors border-b border-zinc-100 last:border-b-0",
        "hover:bg-zinc-50",
        onRowClick && "cursor-pointer",
        rowClassName?.(rowData, rowIndex)
      )}
      style={
        virtualRow
          ? {
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: `${virtualRow.size}px`,
              transform: `translateY(${virtualRow.start}px)`,
            }
          : undefined
      }
      onClick={() => onRowClick?.(rowData)}
    >
      {row.getVisibleCells().map((cell: any) => {
        const meta = cell.column.columnDef.meta as any;
        const fixedStyle = getFixedStyle(cell.column.id);
        const isFixed = !!fixedStyle.position;

        return (
          <td
            key={cell.id}
            className={cn(
              "px-2 py-1.5 text-xs text-zinc-700",
              "whitespace-nowrap",
              meta?.align === "center" && "text-center",
              meta?.align === "right" && "text-right",
              isFixed && "bg-white hover:bg-zinc-50 shadow-[-1px_0_0_0_#e4e4e7_inset]"
            )}
            style={{
              width: cell.column.getSize(),
              ...fixedStyle,
            }}
          >
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        );
      })}
    </tr>
  );
}

// ============================================
// 子组件：列设置
// ============================================

function ColumnSetting({ table }: { table: any }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
          <Settings2 className="w-3.5 h-3.5 mr-1" />
          列设置
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuLabel className="text-xs">显示列</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {table
          .getAllLeafColumns()
          .filter((column: any) => column.getCanHide())
          .map((column: any) => (
            <DropdownMenuCheckboxItem
              key={column.id}
              checked={column.getIsVisible()}
              onCheckedChange={(value) => column.toggleVisibility(!!value)}
              className="text-xs"
            >
              {column.columnDef.header}
            </DropdownMenuCheckboxItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ============================================
// 便捷用法
// ============================================

/**
 * 简化版表格 - 自动处理常见场景
 */
export function SimpleDenseTable<T extends Record<string, unknown>>({
  columns,
  data,
  loading,
  onEdit,
  onDelete,
  editPerm,
  deletePerm,
}: {
  columns: DenseTableColumn<T>[];
  data: T[];
  loading?: boolean;
  onEdit?: (record: T) => void;
  onDelete?: (record: T) => void;
  editPerm?: string;
  deletePerm?: string;
}) {
  const actions: TableAction<T>[] = [];

  if (onEdit) {
    actions.push({
      key: "edit",
      label: "编辑",
      permission: editPerm,
      onClick: onEdit,
    });
  }

  if (onDelete) {
    actions.push({
      key: "delete",
      label: "删除",
      permission: deletePerm,
      danger: true,
      onClick: onDelete,
    });
  }

  return (
    <DenseTable
      columns={columns}
      data={data}
      loading={loading}
      actions={actions}
    />
  );
}
