import { useState, useCallback } from "react";
import { Plus, Download, Search, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DenseTable, type DenseTableColumn } from "@/components/table/DenseTable";
import { useTabStore } from "@/stores/tabStore";
import { formatDate, formatMoney } from "@/lib/utils";
import type { OrderRecord } from "@/types";

// 模拟数据生成
const generateMockData = (count: number): OrderRecord[] => {
  const statuses = ["pending", "paid", "shipped", "completed", "cancelled"] as const;
  const sources = ["web", "app", "offline"] as const;

  return Array.from({ length: count }, (_, i) => ({
    id: `order_${i}`,
    orderNo: `ORD${String(i + 1).padStart(6, "0")}`,
    customerName: `客户${i + 1}`,
    customerPhone: `138${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`,
    amount: Math.floor(Math.random() * 10000) + 100,
    status: statuses[Math.floor(Math.random() * statuses.length)],
    createTime: new Date(Date.now() - Math.random() * 10000000000).toISOString(),
    payTime: Math.random() > 0.3 
      ? new Date(Date.now() - Math.random() * 5000000000).toISOString() 
      : undefined,
    remark: Math.random() > 0.7 ? `备注信息${i + 1}：这是一个较长的备注内容用于测试文本截断效果` : undefined,
    source: sources[Math.floor(Math.random() * sources.length)],
    operator: `操作员${Math.floor(Math.random() * 10) + 1}`,
  }));
};

// 状态映射
const statusMap: Record<string, { text: string; color: string }> = {
  pending: { text: "待支付", color: "text-amber-600 bg-amber-50" },
  paid: { text: "已支付", color: "text-blue-600 bg-blue-50" },
  shipped: { text: "已发货", color: "text-purple-600 bg-purple-50" },
  completed: { text: "已完成", color: "text-green-600 bg-green-50" },
  cancelled: { text: "已取消", color: "text-zinc-500 bg-zinc-100" },
};

// 来源映射
const sourceMap: Record<string, string> = {
  web: "网页端",
  app: "APP",
  offline: "线下",
};

export default function OrderList() {
  const { addTab } = useTabStore();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<OrderRecord[]>(() => generateMockData(100));
  const [searchQuery, setSearchQuery] = useState("");

  // 表格列配置
  const columns: DenseTableColumn<OrderRecord>[] = [
    {
      key: "orderNo",
      title: "订单编号",
      width: 140,
      fixed: "left",
      ellipsis: true,
    },
    {
      key: "customerName",
      title: "客户姓名",
      width: 100,
    },
    {
      key: "customerPhone",
      title: "联系电话",
      width: 120,
    },
    {
      key: "amount",
      title: "订单金额",
      width: 110,
      align: "right",
      render: (record) => (
        <span className="font-medium text-zinc-900">
          {formatMoney(record.amount, 0)}
        </span>
      ),
    },
    {
      key: "status",
      title: "订单状态",
      width: 90,
      render: (record) => {
        const status = statusMap[record.status];
        return (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${status.color}`}
          >
            {status.text}
          </span>
        );
      },
    },
    {
      key: "source",
      title: "订单来源",
      width: 80,
      render: (record) => sourceMap[record.source],
    },
    {
      key: "createTime",
      title: "创建时间",
      width: 140,
      sortable: true,
      render: (record) => formatDate(record.createTime, "YYYY-MM-DD HH:mm"),
    },
    {
      key: "payTime",
      title: "支付时间",
      width: 140,
      render: (record) =>
        record.payTime ? formatDate(record.payTime, "YYYY-MM-DD HH:mm") : "-",
    },
    {
      key: "operator",
      title: "操作员",
      width: 90,
    },
    {
      key: "remark",
      title: "备注",
      width: 150,
      ellipsis: true,
    },
  ];

  // 处理编辑
  const handleEdit = useCallback((record: OrderRecord) => {
    addTab({
      id: `order_edit_${record.id}`,
      title: `编辑订单-${record.orderNo}`,
      path: `/orders/edit/${record.id}`,
    });
  }, [addTab]);

  // 处理删除
  const handleDelete = useCallback((record: OrderRecord) => {
    if (confirm(`确定要删除订单 ${record.orderNo} 吗？`)) {
      setData((prev) => prev.filter((item) => item.id !== record.id));
    }
  }, []);

  // 处理快速新建
  const handleQuickCreate = () => {
    addTab({
      id: "order_create_quick",
      title: "快速新建订单",
      path: "/orders/create/quick",
    });
  };

  // 处理完整新建
  const handleFullCreate = () => {
    addTab({
      id: "order_create",
      title: "新建订单",
      path: "/orders/create",
    });
  };

  // 过滤数据
  const filteredData = data.filter(
    (item) =>
      item.orderNo.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.customerName.includes(searchQuery) ||
      item.customerPhone.includes(searchQuery)
  );

  return (
    <div className="h-full flex flex-col">
      {/* 筛选区 */}
      <div className="p-4 border-b border-zinc-200">
        <div className="flex flex-wrap items-center gap-2">
          {/* 搜索输入 */}
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              placeholder="搜索订单号/客户/电话"
              className="h-8 pl-9 text-sm"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* 状态筛选 */}
          <select className="h-8 px-2 text-sm border border-zinc-200 rounded bg-white">
            <option value="">全部状态</option>
            <option value="pending">待支付</option>
            <option value="paid">已支付</option>
            <option value="shipped">已发货</option>
            <option value="completed">已完成</option>
            <option value="cancelled">已取消</option>
          </select>

          {/* 来源筛选 */}
          <select className="h-8 px-2 text-sm border border-zinc-200 rounded bg-white">
            <option value="">全部来源</option>
            <option value="web">网页端</option>
            <option value="app">APP</option>
            <option value="offline">线下</option>
          </select>

          {/* 日期范围 */}
          <input
            type="date"
            className="h-8 px-2 text-sm border border-zinc-200 rounded"
            placeholder="开始日期"
          />
          <span className="text-zinc-400">-</span>
          <input
            type="date"
            className="h-8 px-2 text-sm border border-zinc-200 rounded"
            placeholder="结束日期"
          />

          {/* 筛选按钮 */}
          <Button variant="outline" size="sm" className="h-8">
            <Filter className="w-3.5 h-3.5 mr-1" />
            筛选
          </Button>
          <Button variant="ghost" size="sm" className="h-8 text-zinc-500">
            重置
          </Button>
        </div>
      </div>

      {/* 操作栏 */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200">
        <div className="flex items-center gap-2">
          <Button size="sm" className="h-8" onClick={handleQuickCreate}>
            <Plus className="w-3.5 h-3.5 mr-1" />
            快速新建
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={handleFullCreate}>
            完整新建
          </Button>
          <Button variant="outline" size="sm" className="h-8">
            <Download className="w-3.5 h-3.5 mr-1" />
            导出
          </Button>
        </div>
        <span className="text-xs text-zinc-500">
          共 <span className="font-medium text-zinc-900">{filteredData.length}</span> 条记录
        </span>
      </div>

      {/* 表格 */}
      <div className="flex-1 p-4">
        <DenseTable
          columns={columns}
          data={filteredData}
          loading={loading}
          rowKey="id"
          height={500}
          virtual={{ enabled: true, rowHeight: 36, overscan: 5 }}
          actions={[
            { key: "view", label: "查看", onClick: handleEdit },
            { key: "edit", label: "编辑", permission: "order:edit", onClick: handleEdit },
            { key: "delete", label: "删除", permission: "order:delete", danger: true, onClick: handleDelete },
          ]}
          onRowClick={handleEdit}
        />
      </div>
    </div>
  );
}
