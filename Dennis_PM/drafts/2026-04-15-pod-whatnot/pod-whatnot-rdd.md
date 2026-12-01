# 需求定义卡片 (RDD) — POD Whatnot 渠道集成

> **原始需求**: “针对我们 POD 业务，现在想要对接 Whatnot，获取订单，上架商品”
> 
> **关联现状**:
> - 现有 POD 主方案：`prds/2026-03-17-pod-design-studio/6-PRD-20260402-v6-ShipSage-卖家设计器-简化版.md`
> - 已有外部草稿参考：`d:\ShipSage_Work\Work_B\Project\2026Q2\PRD-001-Whatnot渠道集成.md`
> - 本文为全新分析稿，不覆盖原有 PRD

---

## 1. 核心洞察 (Insight)

### 1.1 真实痛点

这次需求表面上是“对接一个新渠道”，本质上其实是要把 ShipSage 现有 POD 闭环，从“生成素材后去渠道手工上架”升级为“POD 商品可直接在渠道售卖，并且订单能自动回流履约”。

当前链路的断点有 3 个：

| 断点 | 现状 | 影响 |
|------|------|------|
| **上架断点** | 设计器当前主要输出效果图/印刷文件，卖家仍需手工去渠道建商品 | 上架慢，SKU/价格/图片易不一致 |
| **订单断点** | Whatnot 成交后若无系统对接，需要人工抄单或补单 | 漏单、错单、履约时效不稳 |
| **履约反馈断点** | 发货后追踪号若不能自动回传 Whatnot，运营需手工补填 | 操作成本高，且平台状态滞后 |

### 1.2 这不是“普通渠道订单接入”

Whatnot 对 POD 的集成，不只是“拉订单”这么简单，还包含一层**POD 对象模型适配**：

| 维度 | 普通一件代发渠道 | POD Whatnot 集成 |
|------|------------------|------------------|
| 上架对象 | 现货 SKU | `POD商品` + 设计方案 + Mockup |
| 库存来源 | 成品库存 | 底衫/空白品库存映射出的可售量 |
| 订单匹配 | 订单 SKU -> Catalog SKU | Whatnot Listing / Variant -> `pod_good_item` -> `pod_goods` -> 设计方案 -> 印刷文件 |
| 发货回传 | 回写 tracking 即可 | 除 tracking 外，还要保证 carrier 兼容 Whatnot 可接受枚举 |

### 1.3 关键判断

> **这次需求应该被定义为“POD 渠道能力扩展”，而不是独立的 Whatnot 订单小功能。**

原因：

1. 上架入口必须基于现有 `POD商品`，不能绕开 POD 主数据体系单独造一套 Whatnot 商品。
2. 订单回流后必须复用现有 `POD商品 -> 设计方案 -> 印刷文件 -> SD -> WMS` 链路，不能另起履约流程。
3. Whatnot 的官方 Seller API 采用 `Product -> ProductVariant -> Listing` 模型，必须与 ShipSage 的 `POD商品 / pod_good_items` 做稳定映射。

### 1.4 MVP 范围边界

结合 Whatnot 当前官方能力和我们现有系统现状，这次需求最合适的 MVP 范围是：

- **做**：POD 商品发布到 Whatnot、订单回流、追踪号回写、ShipSage -> Whatnot 单向库存同步
- **不做**：直播场次管理、拍卖型 Listing、退款/退货闭环、财务对账、Whatnot 营销能力

### 1.5 外部前置约束

Whatnot 官方文档当前明确写明：

- Seller API 仍处于 **Developer Preview**
- **当前不接受新的接入申请**

因此这次需求的业务价值是 **High**，但可落地性受官方准入强约束，属于**高价值、强 gating** 型需求。

---

## 2. 用户故事 (User Stories)

### 主用户故事

> **As a** POD 运营/卖家运营，
> **I want to** 将 ShipSage 中已经配置完成的 `POD商品` 直接发布到 Whatnot，并在商品售出后自动回流订单、自动履约、自动回传物流，
> **So that** 我可以把 Whatnot 变成 ShipSage POD 的正式销售渠道，而不是靠人工搬运信息。

### 拆解用户故事

| # | User Story | 优先级 |
|---|-----------|--------|
| US-1 | 作为运营，我希望在 ShipSage 内配置 Whatnot 账号、Token 和 Webhook 信息，而不是改代码接入 | P0 |
| US-2 | 作为运营，我希望从 `POD商品` 一键发布 Whatnot 商品，而不是重复手工建 Product/Variant/Listing | P0 |
| US-3 | 作为运营，我希望 Whatnot 成交后订单能自动进入 ShipSage，并命中对应 `pod_good_item` | P0 |
| US-4 | 作为运营，我希望发货后追踪号自动回传 Whatnot，避免手工补录 | P0 |
| US-5 | 作为运营，我希望能看到上架失败、订单映射失败、追踪回写失败的异常队列 | P0 |
| US-6 | 作为库存/渠道运营，我希望 Whatnot 在售数量能跟随 ShipSage 可售量更新，避免超卖 | P1 |
| US-7 | 作为产品/技术，我希望这套方案不改坏原有 POD PRD，只新增渠道层方案 | P0 |

---

## 3. 验收标准 & NFR (AC & NFR)

### 3.1 功能验收标准

- [ ] 可在 ShipSage 中配置 Whatnot 账号、Token、Webhook Secret，并完成连通性校验
- [ ] `POD商品` 可生成 Whatnot `Product / ProductVariant / Listing` 映射关系
- [ ] MVP 阶段仅支持 **Buy It Now** 型商品发布，不支持拍卖型 Listing
- [ ] Whatnot 成交后，订单可在 60 秒内进入 ShipSage 渠道订单暂存层
- [ ] 订单能基于 Whatnot `listing/variant` 直接命中 `pod_good_item`
- [ ] 命中成功后，可复用现有 POD 订单匹配链路生成 ERP 订单并进入 SD
- [ ] 发货后可通过 Whatnot 官方 `addTrackingCode` 能力回写追踪号
- [ ] 仅允许 Whatnot 支持的 carrier 参与回写，异常订单进入人工处理
- [ ] ShipSage 可向 Whatnot 单向同步库存数量，单次同步数量不超过官方限制
- [ ] 所有发布、事件、订单、回写都有日志和重试记录

### 3.2 非功能需求 (NFR)

| 维度 | 要求 |
|------|------|
| **性能** | Webhook 接收端点必须快速 ACK，业务处理异步化 |
| **可靠性** | 同一 Whatnot 事件重复推送不得生成重复订单 |
| **一致性** | ShipSage 建单与 Whatnot 事件日志需可追溯，失败需可重试 |
| **安全性** | Token/Secret 加密存储；Webhook 必须强制验签 |
| **可观测性** | 提供发布日志、订单日志、回写日志、异常原因 |
| **兼容性** | 设计必须兼容 ShipSage 现有 SD 流程与 POD 主数据，不另起履约旁路 |

---

## 4. 建议方案 (Proposal)

### 4.1 MVP 方案

**核心思路**：新增一层 **POD Whatnot 渠道适配层**，把 Whatnot 当成 `POD商品` 的一个新销售渠道，而不是改造 POD 主流程。

| 模块 | MVP 方案 | 复用/新建 |
|------|---------|----------|
| 渠道账号接入 | 配置 Whatnot Token、Webhook Secret、Scope、账号状态 | 🆕 新建 |
| 发布入口 | 从 `POD商品` 发起发布，不从设计方案直接发起 | 🔄 复用 `POD商品` |
| 上架对象映射 | `POD商品` -> Whatnot Product；`pod_good_item` -> ProductVariant + Listing | 🆕 新建 |
| 商品素材 | 复用现有 Mockup / 标题 / 描述 / 价格策略 | 🔄 复用 POD 素材层 |
| 订单回流 | Whatnot Webhook 触发 + Order Query 补全订单详情 | 🆕 新建 |
| 履约链路 | 进入 GT_Transaction 后继续走 ShipSage 现有 SD / WMS | 🔄 复用 |
| Tracking 回写 | 复用 Whatnot `addTrackingCode` | 🆕 新建 |
| 库存同步 | ShipSage -> Whatnot 单向同步 publishable qty | 🆕 新建 |

### 4.2 MVP 不做

- Whatnot 直播场次管理
- 拍卖型 Listing 自动发布
- 退款 / 退货 / 取消闭环
- 财务结算与 Whatnot 打款对账
- 多渠道统一抽象平台一次性重构
- 通用商品上架中心大改版

### 4.3 推荐分期

| Phase | 内容 | 说明 |
|-------|------|------|
| **Phase 0** | 资格确认 | 确认是否已具备 Whatnot Seller API 访问资格；若无资格，本项目只能先做方案与数据层预埋 |
| **Phase 1** | 账号接入 + 上架 + 订单回流 + Tracking 回写 | 核心闭环 |
| **Phase 2** | 库存自动同步 + 批量发布 + 异常运营台 | 提升运营效率 |
| **Phase 3** | 退款/退货/取消事件、拍卖型 Listing、更多渠道复用 | 扩展能力 |

---

## 5. 专家建议

### 5.1 用 `POD商品` 做发布源，不要直接用设计方案

设计方案本身不具备完整售卖属性，真正对外销售的是 `POD商品` 及其变体项 `pod_good_items`。  
如果从设计方案直接建 Whatnot 商品，会把渠道映射和履约映射拆开，后续订单无法稳定回流。

### 5.2 MVP 只做 Buy It Now，不做拍卖

Whatnot 虽然以直播带货著称，但官方 Inventory / Listing 模型同时支持多种 Listing 类型。对 POD 来说，MVP 最稳妥的是 **Buy It Now**：

- 更接近标准商品售卖
- 价格和库存模型更稳定
- 更适合 ShipSage 现有 `POD商品` 管理方式

### 5.3 订单接入不能只信 Webhook，应该“Webhook 触发 + Query 补全”

官方 Webhook 页面重点说明了 `product/sold` 事件和验签/重试机制，但最终履约所需的地址、Tracking、Order Item 等结构，官方 schema 是以 `Order / OrderItem` 为中心暴露的。  
因此推荐设计为：

`Webhook 只负责触发 -> 异步 Query Order 详情 -> ShipSage 建单`

这样对 payload 结构变化更稳。

### 5.4 Whatnot 渠道必须限制承运商

Whatnot 官方 `addTrackingCode` 当前只接受 `USPS / UPS / FEDEX` 三种 courier。  
这意味着 Whatnot 渠道订单不能像普通订单一样任意走 ShipSage 全部尾程渠道，否则 tracking 无法合法回写平台。

> 结论：Whatnot 订单应在 SD/RateVariation 阶段增加 carrier 白名单约束。

### 5.5 把库存同步当成必要配套，而不是“后续再说”

Whatnot Listing 创建和更新都依赖库存数量；官方还限制单 Listing 数量 `< 1000`。  
对 POD 场景来说，可售数量应来自底衫/空白品库存推导出的 **publishable qty**，并预留安全库存 buffer，否则发布后极易超卖。

---

## 6. 待确认 / 开放问题

| # | 问题 | 影响范围 | 建议 |
|---|------|---------|------|
| Q1 | 我们当前是否已有 Whatnot Seller API 准入资格？ | 是否能真正启动开发 | 必须最先确认 |
| Q2 | 当前业务目标是 Whatnot Shop 的 BIN 商品，还是直播拍卖也要覆盖？ | 发布模型、价格模型、运营台 | MVP 建议只做 BIN |
| Q3 | Whatnot 订单是否允许 ShipSage 当前所有尾程渠道，还是必须限制为 UPS/USPS/FedEx？ | SD 路由、Tracking 回写 | 建议渠道级 carrier 白名单 |
| Q4 | Whatnot 分类、属性、Shipping Profile 由谁维护？ | 发布成功率、运营流程 | 建议先由运营配置发布模板 |
| Q5 | Whatnot 订单地址字段读取是否已获 `read:customers` 权限？ | 是否能自动建单 | 若无则无法闭环履约 |
| Q6 | Whatnot webhook payload 是否直接携带 order id？ | 订单拉取策略 | 若不稳定，则必须做 watermark 拉单兜底 |
| Q7 | 是否接受先做“方案和数据层预埋”，待 Whatnot 准入开放后再上线？ | 排期策略 | 可作为保底路径 |

---

**下一步**: 进入 Phase 2，输出 Whatnot 渠道适配层的实体模型、流程图、风险探测和与现有 POD/SD 的衔接方案。

