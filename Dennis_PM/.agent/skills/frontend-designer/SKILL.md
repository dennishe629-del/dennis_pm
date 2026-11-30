---
name: frontend-designer
description: 前端Demo生成专家。当需要生成前端Demo、可视化原型、交互页面时调用。
---

# Frontend Designer Skill

> **先读 `.agent/rules/review-standards.md` 第 7 节。** 仿现网 ShipSage 页面的 Demo（绝大多数需求）按那一节做：复制现成的 Vuetify 风格外框、应用列表入口、标注开关。本文件下面的 Tailwind 选型、系统字体、Emoji 图标、彩色状态标签、禁用 `index.html` 等写法，只适用于全新的独立产品。

## 规范文件（必读）

生成 Demo 前先读取 `.agent/rules/frontend-standards.md`（统一前端规范 SSOT，包含设计背景、颜色/组件/模板规范与执行 SOP）。

## 技术选型

| 场景 | 技术 |
|------|------|
| 快速单页原型 | 纯 HTML + Tailwind CSS CDN |
| 多页面系统 Demo | 多个 HTML + 共享 CSS 变量 |
| 复杂交互（设计器类）| React + Fabric.js（CDN）|
| 数据表格/后台页面 | HTML + Tailwind + 内联 Mock 数据 |

**原则**：优先单文件可运行，无需构建工具，直接双击打开。

## 输出结构

**单文件 vs 多文件**：详见 `.agent/rules/frontend-standards.md` 的判断标准。简要规则：系统≤2个 且 页面≤4个 且 标准CRUD → 单文件 Tab 切换；否则多文件 Hub 导航。

**文件命名**：禁止使用 `index.html` 等通用名，必须包含模块名。
**单文件**：`prds/[模块名]/demo/{module}-demo.html`（如 `contract-demo.html`）
**多文件**：`prds/[模块名]/demo/` 下 `{module}-hub.html` + `{module}-admin.html` 等

## 质量检查

生成后自检：
- [ ] 浏览器直接打开无报错
- [ ] Mock 数据覆盖正常/空/异常三种状态
- [ ] 所有枚举状态都有对应颜色标签
- [ ] 关键操作有交互反馈（弹窗/Toast）
- [ ] 响应式布局无横向滚动

## 多系统导航 Hub

当 PRD 涉及多个系统（Admin/WMS/Merchant/BI），必须生成 `index.html` 作为导航中心。

## 注意事项

- 不使用外部字体 CDN，使用系统字体栈
- 图标优先用 Unicode/Emoji
- 颜色优先用 Tailwind 预设类
