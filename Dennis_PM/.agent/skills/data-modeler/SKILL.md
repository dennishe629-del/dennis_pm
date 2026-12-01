---
name: data-modeler
description: 设计数据模型的方法：实体、字段、关系、索引。由架构角色写架构文档时调用（2-design-solution.md 步骤 1）。产出只进架构文档，不进 PRD。
---

# 数据建模

## 先看这三条

1. **产出只进架构文档。** 数据库表、字段类型、索引、主外键、管理字段都不写进 PRD。PRD 里的"字段说明"指页面上的字段（中文名、来源、必填、显示规则）。
2. **先核实现有的，再设计新的。** 动手前到 `app.gaatu.com` 的代码和 migration 里查清涉及的现有表：真实字段名、类型、主键方式、按什么维度区分（公司、仓库、渠道、生效期）。能扩展现有表就不新建。
3. **现有系统的约定优先于下面的通用规范。** 下面的管理字段、类型、命名是通用建议。现有表用的是另一套（例如时间字段叫 `create_time`、软删除叫 `deleted`、主键是自增）时，新设计沿用现有的，并在架构文档里写明依据。不要为了符合通用规范去改现有表的约定。

## 🎯 When to use this skill

- **复杂业务建模**：当遇到主子单据、多对多关联、树形结构等复杂场景时。
- **字段清单评审**：审查产品经理初步整理的字段是否有设计缺陷。
- **系统对接设计**：定义API接口数据结构（DTO）或数据库Schema（DO）时。

## 🧠 Core Thinking Framework (核心思维模型)

在设计任何模型前，必须先进行**DDD（领域驱动设计）**思考：

1. **聚合根 (Aggregate Root)**：谁是主实体？谁是附属实体？（如：订单是聚合根，订单明细是附属）
2. **生命周期**：数据的创建、更新、归档、删除（硬删/软删）策略是什么？
3. **一致性边界**：哪些数据必须强一致？哪些可以最终一致？

## 🛠️ Execution SOP (执行标准操作程序)

请严格按照以下步骤进行数据建模：

### Step 1: 标准字段注入 (Standard Fields)

所有业务实体表（Entity）**必须**包含以下管理字段（除非是纯关联表）：

| 字段名       | 类型          | 必填 | 说明                                  |
| :----------- | :------------ | :--- | :------------------------------------ |
| `id`         | BigInt/String | Yes  | 主键（雪花算法ID或UUID，拒绝自增Int） |
| `company_id` | Int           | Yes  | 货主（公司）ID。ShipSage 的租户字段就是 company_id，所有查询必须带此条件 |
| `created_at` | DateTime      | Yes  | 创建时间                              |
| `created_by` | String        | Yes  | 创建人（ID或Ref）                     |
| `updated_at` | DateTime      | Yes  | 最后更新时间                          |
| `updated_by` | String        | Yes  | 最后更新人                            |
| `is_deleted` | Boolean       | Yes  | 软删除标识 (Default: 0)               |
| `version`    | Int           | Yes  | 乐观锁版本号 (用于并发控制)           |

### Step 2: 业务字段类型指引 (Type Strictness)

拒绝模糊类型，使用精确的数据库类型定义：

- **金额/价格**：必须用 `Decimal(20, 6)` 或 `BigInt` (分)，**绝对禁止**使用 `Double/Float`（精度丢失）。
- **状态/类型**：必须定义为 `Enum` 或 `TinyInt`，并**强制列出所有枚举值含义**。
- **富文本/配置**：使用 `Text` 或 `JSON/JSONB`（针对可变属性），但主要查询字段禁止放在JSON中。
- **布尔值**：使用 `Boolean` 或 `TinyInt(1)`，字段名建议用 `is_` 或 `has_` 开头（如 `is_enabled`）。

### Step 3: 关系与索引设计 (Relations & Indexes)

- **外键命名**：关联字段统一使用 `实体名_id` (e.g., `user_id`, `order_id`)。
- **索引建议**：
  - 查询高频字段必须备注 `[INDEX]`。
  - 唯一性业务约束必须备注 `[UNIQUE]` (如：手机号、身份证、订单号)。
  - 租户字段 `company_id` 通常需要联合索引。

## 🚫 Critical Anti-Patterns (严禁出现的反模式)

- ❌ **明细拍平**：把商品列表直接做成 `item1`, `item2` ... 字段放在订单表里。（应拆分子表）
- ❌ **枚举魔法值**：只写 `status` 类型是 int，不说明 1, 2, 3 代表什么。
- ❌ **物理删除**：核心业务数据允许直接 DELETE。（必须用软删除）
- ❌ **缺乏并发控制**：涉及库存、余额扣减的表没有 `version` 字段。

## 📝 Output Template (输出模板)

请严格如下格式输出：

### [Entity Name] 实体模型设计

> **设计说明**: 一句话描述该实体的职责（例如：存储用户发起的采购申请单据头信息）。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type)   | 必填 | 约束/索引  | 枚举/备注                              |
| :---------- | :---------- | :------------ | :--- | :--------- | :------------------------------------- |
| `id`        | 主键        | BigInt        | Yes  | **PK**     | 雪花ID                                 |
| `apply_no`  | 申请单号    | String(32)    | Yes  | **Unique** | 规则: PO+yyyyMMdd+6位SEQ               |
| `status`    | 状态        | TinyInt       | Yes  | Index      | 10:草稿, 20:待审, 30:已驳回, 40:已生效 |
| `amount`    | 总金额      | Decimal(18,2) | Yes  | -          | 单位: 元                               |
| `config`    | 扩展配置    | JSON          | No   | -          | 存储自定义表单字段                     |
| ...         | (管理字段)  | ...           | ...  | ...        | 包含 cre/upd/del/ver                   |

**关联关系 (Relations)**:

- `One-to-Many` with `purchase_order_items` (通过 `id` -> `order_id`)
- `Many-to-One` with `supplier` (通过 `supplier_id`)
