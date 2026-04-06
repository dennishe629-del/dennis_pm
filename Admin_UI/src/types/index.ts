// 通用表格数据类型
export interface TableRecord {
  id: string;
  [key: string]: unknown;
}

// 订单数据示例
export interface OrderRecord {
  id: string;
  orderNo: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  status: "pending" | "paid" | "shipped" | "completed" | "cancelled";
  createTime: string;
  payTime?: string;
  remark?: string;
  source: "web" | "app" | "offline";
  operator: string;
}

// 表格列配置
export interface ColumnConfig<T = TableRecord> {
  key: string;
  title: string;
  width?: number;
  fixed?: "left" | "right";
  align?: "left" | "center" | "right";
  sortable?: boolean;
  ellipsis?: boolean;
  render?: (record: T, index: number) => React.ReactNode;
}

// 分页配置
export interface PaginationConfig {
  current: number;
  pageSize: number;
  total: number;
  pageSizeOptions?: number[];
  showSizeChanger?: boolean;
  showTotal?: boolean;
}

// 筛选条件
export interface FilterCondition {
  field: string;
  operator: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "like" | "in";
  value: unknown;
}

// 排序条件
export interface SortCondition {
  field: string;
  order: "asc" | "desc";
}

// API 响应格式
export interface ApiResponse<T> {
  code: number;
  data: T;
  message?: string;
  total?: number;
}
