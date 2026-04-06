import { Layout } from "@/components/layout/Layout";
import { useTabStore } from "@/stores/tabStore";
import { useAuthStore } from "@/stores/authStore";
import { useEffect } from "react";
import OrderList from "./pages/OrderList";

// 模拟页面组件映射
const pageComponents: Record<string, React.ComponentType> = {
  dashboard: () => (
    <div className="p-8 text-center">
      <h1 className="text-xl font-medium text-zinc-900">欢迎使用 Admin Pro</h1>
      <p className="mt-2 text-sm text-zinc-500">选择左侧菜单开始工作</p>
    </div>
  ),
  orders: OrderList,
  users: () => (
    <div className="p-8">
      <h1 className="text-lg font-medium text-zinc-900">用户管理</h1>
    </div>
  ),
  settings: () => (
    <div className="p-8">
      <h1 className="text-lg font-medium text-zinc-900">系统设置</h1>
    </div>
  ),
};

function App() {
  const { activeTabId } = useTabStore();
  const { setUser } = useAuthStore();

  // 模拟登录
  useEffect(() => {
    setUser({
      id: "1",
      name: "管理员",
      roles: ["admin"],
      permissions: [
        "order:view",
        "order:create",
        "order:edit",
        "order:delete",
        "order:export",
        "user:view",
      ],
    });
  }, [setUser]);

  // 根据当前页签渲染对应组件
  const renderContent = () => {
    // 提取基础页面ID（去掉_edit_, _create_等后缀）
    const baseId = activeTabId.split("_")[0];
    const Component = pageComponents[baseId] || pageComponents.dashboard;
    return <Component />;
  };

  return (
    <Layout>
      {renderContent()}
    </Layout>
  );
}

export default App;
