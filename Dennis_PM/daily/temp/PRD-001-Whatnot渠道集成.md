# PRD-001 Whatnot 渠道集成

**文档版本：** v1.0  
**创建日期：** 2026-04-15  
**状态：** 草稿  
**所属系统：** ShipSage ERP  

---

## 目录

1. [背景与目标](#1-背景与目标)
2. [术语定义](#2-术语定义)
3. [角色与用户](#3-角色与用户)
4. [用户故事](#4-用户故事)
5. [功能范围](#5-功能范围)
6. [业务流程](#6-业务流程)
7. [功能需求详细说明](#7-功能需求详细说明)
8. [数据结构与字段映射](#8-数据结构与字段映射)
9. [API 对接规格](#9-api-对接规格)
10. [异常处理规范](#10-异常处理规范)
11. [非功能需求](#11-非功能需求)
12. [验收标准](#12-验收标准)
13. [上线计划](#13-上线计划)
14. [开放问题](#14-开放问题)

---

## 1. 背景与目标

### 1.1 业务背景

Whatnot（whatnot.com）是美国主流直播带货平台，用户可在直播间实时购买商品。部分 B2C 客户希望通过 Whatnot 销售我方 POD（按需打印）产品。

当前痛点：
- Whatnot 订单需要运营人员**手动**登录平台查看、复制信息、录入 ERP，效率低且易出错
- 无法实时感知新订单，存在漏单风险
- 物流单号需要手动回填 Whatnot，操作繁琐

### 1.2 目标

| 目标 | 衡量指标 |
|------|---------|
| 订单自动流转，无需手动录单 | Whatnot 订单录单人工操作时间降至 0 |
| 订单实时到达 ERP | 从 Whatnot 成交到 ERP 建单 ≤ 30 秒 |
| 物流信息自动回写 | 发货后 Whatnot 追踪号更新成功率 ≥ 99% |

### 1.3 非目标（本期不做）

- 在 ERP 内管理 Whatnot 直播场次
- Whatnot 产品库存双向同步
- 通过 ERP 在 Whatnot 创建/编辑商品 listing（后期规划）
- 财务对账与 Whatnot 结算数据集成

---

## 2. 术语定义

| 术语 | 说明 |
|------|------|
| POD | Print on Demand，按需打印，客户下单后才生产 |
| Webhook | Whatnot 主动推送事件到 ERP 的回调机制 |
| SKU 映射 | Whatnot 商品 ID 与 ERP 内部 SKU 的对应关系 |
| 幂等 | 同一事件推送多次，ERP 只处理一次，不产生重复数据 |
| HMAC SHA256 | Whatnot 用于 Webhook 签名验证的加密算法 |
| 生产工单 | ERP 内驱动生产的最小任务单元 |

---

## 3. 角色与用户

| 角色 | 描述 | 本功能中的操作 |
|------|------|--------------|
| 运营人员 | 负责渠道管理、订单审核 | 配置 Whatnot 渠道、处理异常订单、手动触发重试 |
| 生产人员 | 负责打印生产 | 查看自动生成的生产工单（无需感知来源渠道） |
| 系统管理员 | 负责 ERP 配置 | 录入 Whatnot API 凭证、维护 SKU 映射表 |

---

## 4. 用户故事

**US-001（核心）**  
作为运营人员，我希望 Whatnot 买家一旦成交，订单能自动进入 ERP 并生成生产工单，这样我不需要每天手动去 Whatnot 后台复制订单。

**US-002**  
作为运营人员，我希望当 Whatnot 订单的 SKU 在 ERP 中找不到对应关系时，系统能立即提醒我，而不是静默丢单。

**US-003**  
作为运营人员，我希望发货后能一键将物流单号同步回 Whatnot，不需要再登录 Whatnot 手动填写。

**US-004**  
作为系统管理员，我希望能在 ERP 后台配置 Whatnot API 凭证和 Webhook 密钥，不需要改代码。

**US-005**  
作为运营人员，我希望能看到每一条 Whatnot Webhook 的接收记录和处理结果，方便排查问题。

---

## 5. 功能范围

### 5.1 本期包含（v1.0）

| 模块 | 功能 |
|------|------|
| 渠道配置 | Whatnot API Key 管理、Webhook 密钥管理 |
| SKU 映射 | 维护 Whatnot product_id 与 ERP SKU 的对应表 |
| Webhook 接收 | 接收 Product Sold 事件，验签，幂等处理 |
| 订单创建 | 自动在 ERP 创建渠道订单，关联客户地址 |
| 生产工单 | 订单创建后自动生成生产工单 |
| 物流回写 | 发货录单号后自动调用 Whatnot API 更新追踪信息 |
| 异常处理 | SKU 未映射、地址缺失等场景的报警与人工介入 |
| 日志记录 | Webhook 接收日志、API 调用日志 |

### 5.2 本期不包含（后期规划）

| 功能 | 预计版本 |
|------|---------|
| GraphQL 上架产品到 Whatnot | v2.0 |
| 库存数量双向同步 | v2.0 |
| 批量处理历史订单（补录） | v1.1 |
| Whatnot 退款/退货事件处理 | v1.1 |

---

## 6. 业务流程

### 6.1 主流程：订单自动接收

```
[Whatnot 平台]                    [ShipSage ERP]

买家在直播间下单
      │
Whatnot 推送 Webhook
(POST /api/webhooks/whatnot)
      │
      ▼
                          接收请求
                               │
                          验证签名 (HMAC SHA256)
                               │
                    ┌──── 签名验证失败 ────→ 返回 401，记录日志
                    │
                    ▼
                          检查 order_id 是否已存在
                               │
                    ┌──── 已存在（重复推送）──→ 返回 200（幂等）
                    │
                    ▼
                          查找 SKU 映射
                               │
                    ┌──── 映射不存在 ──────→ 创建订单(待人工处理)
                    │                           + 触发运营人员通知
                    ▼
                          创建 ERP 渠道订单
                               │
                          自动生成生产工单
                               │
                          返回 HTTP 200
```

### 6.2 物流回写流程

```
[ShipSage ERP]                    [Whatnot API]

生产完成，运营录入物流单号
      │
系统检测到该订单来源 = Whatnot
      │
      ▼
调用 Whatnot GraphQL
更新 tracking_number
      │
      ├── 成功 → 订单状态更新为"已发货并回写"
      │
      └── 失败 → 加入重试队列（最多 3 次，间隔 5/15/30 分钟）
                      │
                   3 次失败后 → 触发运营人员通知，人工处理
```

---

## 7. 功能需求详细说明

### 7.1 渠道配置管理

**F1.1 API 凭证配置**
- 系统管理员可在「设置 → 渠道管理 → Whatnot」页面配置以下参数：
  - Webhook 签名密钥（Webhook Secret）
  - API Access Token
  - 环境切换（Staging / Production）
- 凭证保存后做加密存储，展示时脱敏（仅显示末 4 位）
- 提供「连接测试」按钮，验证凭证是否有效

**F1.2 SKU 映射管理**
- 提供映射管理界面，支持：
  - 手动新增：输入 Whatnot product_id → 选择 ERP SKU
  - 批量导入：Excel 模板导入
  - 列表查看 & 搜索
  - 删除/编辑映射
- 同一 Whatnot product_id 只能映射一个 ERP SKU
- 映射删除前检查是否有待处理订单关联，有则提示不可删除

### 7.2 Webhook 接收处理

**F2.1 接收端点**
- 路由：`POST /api/webhooks/whatnot`
- 必须在 **5 秒内**返回 HTTP 200，否则 Whatnot 视为失败并重试
- 接收后立即返回 200，异步处理业务逻辑

**F2.2 签名验证**
- 从请求 Header 中读取 `X-Whatnot-Signature`
- 使用 HMAC SHA256 对请求 Body 做签名，与 Header 比对
- 验证失败：返回 HTTP 401，记录日志，不做任何业务处理

**F2.3 幂等处理**
- 以 `order_id`（Whatnot 侧）作为幂等键
- 处理前查询 `channel_orders` 表中是否已有该 `channel_order_id`
- 已存在：直接返回 HTTP 200，不创建重复订单

**F2.4 事件过滤**
- 本期只处理 `event_type = "product_sold"` 的事件
- 其他事件类型：返回 HTTP 200，记录日志，不做业务处理

**F2.5 Webhook 日志**
- 每条 Webhook 请求必须记录：
  - 接收时间、event_type、order_id
  - 原始 Payload（脱敏后存储，去除买家敏感信息）
  - 处理结果（成功/失败/忽略）
  - 失败原因

### 7.3 订单自动创建

**F3.1 订单创建逻辑**

接收到有效的 `product_sold` 事件后：

1. 查找 SKU 映射 → 未找到则创建订单并标记 `status = pending_review`，跳过生产工单创建
2. 解析买家收货地址
3. 在 ERP 创建渠道订单（`source = "whatnot"`）
4. 订单状态初始为 `confirmed`
5. 自动触发生产工单创建

**F3.2 订单状态流转**

```
confirmed（已确认）
    │
    ├─ SKU 映射缺失 → pending_review（待人工审核）
    │
    ▼
in_production（生产中）
    │
    ▼
shipped（已发货）
    │
    ▼
tracking_synced（物流已回写 Whatnot）
```

### 7.4 物流信息回写

**F4.1 触发时机**
- 运营人员在 ERP 录入物流单号，保存时自动触发
- 判断订单 `source = "whatnot"` 才执行回写

**F4.2 回写内容**
- 物流公司名称
- 物流追踪单号
- 发货时间

**F4.3 重试机制**
- 失败后按 5 分钟、15 分钟、30 分钟间隔重试，最多 3 次
- 3 次全部失败后：订单标记 `tracking_sync_failed`，通知运营人员

### 7.5 通知机制

| 触发场景 | 通知对象 | 通知内容 |
|---------|---------|---------|
| SKU 映射缺失 | 运营人员 | 订单号 + Whatnot product_id + 提示补充映射 |
| 物流回写连续失败 3 次 | 运营人员 | 订单号 + 失败原因 + 手动回写入口 |
| Webhook 签名验证连续失败 | 管理员 | 告警：可能密钥配置错误或安全风险 |

通知方式：系统内消息 + 邮件（可配置）

---

## 8. 数据结构与字段映射

### 8.1 新增数据表

**whatnot_sku_mappings（SKU 映射表）**

| 字段 | 类型 | 说明 |
|------|------|------|
| id | bigint PK | |
| whatnot_product_id | varchar(100) | Whatnot 商品 ID |
| whatnot_variant_id | varchar(100) | Whatnot 变体 ID（颜色/尺码） |
| erp_sku_id | bigint FK | ERP SKU |
| created_at | datetime | |
| updated_at | datetime | |

**whatnot_webhook_logs（Webhook 日志表）**

| 字段 | 类型 | 说明 |
|------|------|------|
| id | bigint PK | |
| event_type | varchar(50) | product_sold 等 |
| channel_order_id | varchar(100) | Whatnot order_id |
| raw_payload | text | 原始报文（脱敏） |
| process_status | enum | success/failed/ignored/duplicate |
| error_message | text | 失败原因 |
| received_at | datetime | |
| processed_at | datetime | |

### 8.2 现有表扩展

**orders 表新增字段**

| 字段 | 类型 | 说明 |
|------|------|------|
| source | varchar(50) | 订单来源：whatnot / b2b / manual 等 |
| channel_order_id | varchar(100) | 渠道侧订单号，唯一索引 |
| tracking_sync_status | enum | pending / synced / failed |
| tracking_sync_attempts | int | 回写尝试次数 |
| tracking_synced_at | datetime | 成功回写时间 |

### 8.3 Whatnot Webhook Payload 字段映射

| Whatnot 字段 | ERP 字段 | 是否必须 | 备注 |
|-------------|---------|---------|------|
| `order.id` | `channel_order_id` | 是 | 幂等键 |
| `order.product_id` | 查 SKU 映射表 | 是 | |
| `order.variant_id` | 查 SKU 映射表 | 否 | 有变体时使用 |
| `order.quantity` | `order_lines.qty` | 是 | |
| `order.buyer.name` | `shipping_name` | 是 | |
| `order.buyer.address.line1` | `shipping_address_line1` | 是 | |
| `order.buyer.address.city` | `shipping_city` | 是 | |
| `order.buyer.address.state` | `shipping_state` | 是 | |
| `order.buyer.address.zip` | `shipping_zip` | 是 | |
| `order.buyer.address.country` | `shipping_country` | 是 | |
| `order.created_at` | `channel_created_at` | 是 | |
| `order.amount` | `channel_sale_price` | 否 | 记录用，不影响结算 |

---

## 9. API 对接规格

### 9.1 Whatnot API 基本信息

| 项目 | 值 |
|------|---|
| 协议 | GraphQL over HTTPS |
| 生产端点 | `https://api.whatnot.com/seller-api/graphql` |
| 测试端点 | `https://api-staging.whatnot.com/seller-api/graphql` |
| 文档地址 | `https://developers.whatnot.com/docs` |
| 申请渠道 | `developers@whatnot.com` |
| 当前状态 | Developer Preview，需申请资格 |

### 9.2 Webhook 签名验证代码示例

```python
import hmac
import hashlib

def verify_whatnot_signature(payload_body: bytes, signature_header: str, secret: str) -> bool:
    expected = hmac.new(
        secret.encode('utf-8'),
        payload_body,
        hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature_header)
```

### 9.3 物流回写 GraphQL 示例

```graphql
mutation UpdateTracking($orderId: ID!, $trackingNumber: String!, $carrier: String!) {
  updateOrderTracking(
    input: {
      orderId: $orderId
      trackingNumber: $trackingNumber
      carrier: $carrier
    }
  ) {
    success
    errors {
      message
    }
  }
}
```

### 9.4 前置条件

在开发前必须完成：
1. 向 `developers@whatnot.com` 发邮件申请 Developer Preview 资格
2. 获取 Staging 环境的 API Token 和 Webhook Secret
3. 在 Whatnot 开发者后台配置 Webhook 回调 URL（指向你的测试环境）
4. 联系 `developers@whatnot.com` 订阅 `product_sold` 事件

---

## 10. 异常处理规范

| 异常场景 | 处理策略 | 用户可见行为 |
|---------|---------|------------|
| Webhook 签名验证失败 | 返回 401，记录日志 | 无（后台告警） |
| 重复推送同一订单 | 幂等处理，返回 200 | 无 |
| SKU 映射不存在 | 建单 + 标记 pending_review | 运营收到通知 |
| 收货地址字段缺失 | 建单 + 标记 pending_review | 运营收到通知 |
| ERP 内部错误 | 返回 500，Whatnot 自动重试 | 无（日志记录） |
| 物流回写 API 超时 | 加入重试队列 | 重试 3 次后通知运营 |
| Whatnot API 返回业务错误 | 记录错误详情 | 通知运营人工处理 |

---

## 11. 非功能需求

| 类别 | 需求 |
|------|------|
| 响应时间 | Webhook 端点必须在 5 秒内返回（Whatnot 要求），业务逻辑异步处理 |
| 幂等性 | 同一 order_id 重复推送不产生重复数据 |
| 可靠性 | 物流回写失败有自动重试机制 |
| 安全性 | API 凭证加密存储；Webhook 验签强制开启，不可绕过 |
| 可观测性 | 所有 Webhook 请求、API 调用均有日志，运营可在界面查看 |
| 扩展性 | 渠道集成模块设计为可插拔，未来可复用于 Shopify、eBay 等渠道 |

---

## 12. 验收标准

### AC-001：Webhook 正常接收

**Given** Whatnot 推送一条有效的 `product_sold` Webhook  
**When** ShipSage 收到请求  
**Then**
- 返回 HTTP 200
- ERP 中创建一条新订单，`source = "whatnot"`
- 自动生成对应生产工单
- Webhook 日志中有一条成功记录
- 全程耗时 ≤ 30 秒

### AC-002：幂等处理

**Given** 同一 `order_id` 的 Webhook 被推送两次  
**When** ShipSage 收到第二次请求  
**Then**
- 返回 HTTP 200
- ERP 中订单数量不变（仍只有一条）
- 日志中第二条标记为 `duplicate`

### AC-003：签名验证

**Given** Webhook 请求的签名不正确  
**When** ShipSage 收到请求  
**Then** 返回 HTTP 401，不创建任何数据

### AC-004：SKU 映射缺失

**Given** Whatnot 订单中的 `product_id` 在映射表中不存在  
**When** ShipSage 处理该订单  
**Then**
- 订单被创建，状态为 `pending_review`
- 不创建生产工单
- 运营人员收到通知（包含 Whatnot product_id）

### AC-005：物流回写成功

**Given** 一条来源为 Whatnot 的订单  
**When** 运营人员录入物流单号并保存  
**Then**
- 系统自动调用 Whatnot API 更新追踪信息
- 订单状态变为 `tracking_synced`
- 操作完成时间 ≤ 10 秒

### AC-006：物流回写失败重试

**Given** Whatnot API 连续返回错误  
**When** 系统重试 3 次仍失败  
**Then**
- 订单标记为 `tracking_sync_failed`
- 运营人员收到通知，附手动处理入口

---

## 13. 上线计划

| 阶段 | 内容 | 前置条件 |
|------|------|---------|
| 前置准备 | 向 Whatnot 申请 Developer Preview；获取 Staging 凭证 | 无 |
| Sprint 1 | 渠道配置界面；SKU 映射管理；Webhook 接收 & 验签 | 获得 Staging 凭证 |
| Sprint 2 | 订单自动创建；生产工单联动；Webhook 日志界面 | Sprint 1 完成 |
| Sprint 3 | 物流回写；重试机制；通知机制 | Sprint 2 完成 |
| 测试 | Staging 环境联调；异常场景全覆盖测试 | Sprint 3 完成 |
| 上线 | 切换 Production 凭证；灰度一个 Whatnot 账号 | 测试通过 |

---

## 14. 开放问题

| # | 问题 | 负责人 | 状态 |
|---|------|-------|------|
| Q1 | Whatnot Developer Preview 申请周期多长？ | 运营 | 待确认 |
| Q2 | Whatnot Staging 环境是否支持模拟订单推送？ | 技术 | 待确认 |
| Q3 | 物流回写的 carrier 字段 Whatnot 支持哪些枚举值？ | 技术 | 待查文档 |
| Q4 | 一个 Whatnot 账号对应 ERP 中的哪个主体（客户档案）？ | 业务 | 待确认 |

---

## 15. 下一步行动建议

### 15.1 立刻可以做（本周内）

| 优先级 | 行动 | 负责人 | 说明 |
|--------|------|-------|------|
| 🔴 高 | 向 `developers@whatnot.com` 发申请邮件 | 运营 | 申请 Developer Preview 资格，审批周期不可控，越早越好 |
| 🔴 高 | 确认开放问题 Q1-Q4 | 业务 + 技术 | 见第 14 节，这些问题会影响开发排期 |
| 🟡 中 | 向 Whatnot 咨询物流回写的 carrier 枚举值 | 技术 | 避免上线后发现枚举值不兼容 |

申请邮件参考模板：

```
Subject: Developer Preview Application - POD Seller Integration

Hi Whatnot Developer Team,

We are a Print-on-Demand (POD) seller and would like to integrate 
our ERP system (ShipSage) with Whatnot via the Seller API.

Our integration goals:
1. Automatically receive order notifications via Webhook (product_sold events)
2. Auto-create production orders in our ERP upon sale
3. Push tracking numbers back to Whatnot after shipment

We would like to apply for access to the Developer Preview program.
Please let us know the next steps.

Thank you.
```

### 15.2 评审阶段（获得 Staging 凭证后）

1. **技术评审本 PRD** — 后端确认 Webhook 端点实现方案、幂等机制、重试队列选型
2. **SKU 映射数据准备** — 整理现有 ERP 中的 SKU 列表，与 Whatnot 商品 ID 做初步对照
3. **Staging 环境搭建** — 配置测试用 Webhook 回调地址（可用 ngrok 或测试服务器）

### 15.3 开发启动前检查清单

- [ ] Whatnot Developer Preview 资格已获批
- [ ] Staging API Token 和 Webhook Secret 已拿到
- [ ] Whatnot Staging 环境支持模拟订单推送（已确认）
- [ ] ERP 数据库已新增本 PRD 第 8 节所列字段和表
- [ ] SKU 映射表已录入至少一条测试数据
- [ ] Webhook 回调地址已在 Whatnot 开发者后台配置

### 15.4 上线前检查清单

- [ ] Staging 环境所有验收标准（AC-001 ~ AC-006）全部通过
- [ ] 异常场景（签名失败、SKU 缺失、API 超时）已全部测试覆盖
- [ ] Production API Token 已切换
- [ ] 运营人员已完成操作培训（SKU 映射配置、异常订单处理）
- [ ] 监控告警已配置（Webhook 连续失败告警）

---

*文档状态：草稿，待业务 & 技术评审后更新*
