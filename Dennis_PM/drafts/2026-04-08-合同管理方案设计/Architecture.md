# 核心方案设计草稿 — 客户合同管理

> 基于 Phase 1 RDD（drafts/2026-04-08-合同管理需求分析/RDD.md）设计

---

## 1. 实体模型设计

### 1.1 Contract (合同) — 聚合根

> 存储客户合同主数据，包含合同信息、状态、附件，一个客户同一时间最多一份生效合同。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | 关联客户表，所有查询必须带此条件 |
| `contract_no` | 合同编号 | String(50) | Yes | **UNIQUE**(company_id, contract_no) | 销售手动输入，同一客户下不可重复 |
| `contract_type` | 合同类型 | TinyInt | Yes | INDEX | 1:新签(New), 2:续签(Renewal) |
| `status` | 状态 | TinyInt | Yes | INDEX | 10:草稿(Draft), 20:审批中(Pending), 30:已生效(Active), 40:已拒绝(Rejected), 50:已过期(Expired) |
| `effective_date` | 生效日期 | Date | Yes | INDEX | 格式 YYYY-MM-DD |
| `expiry_date` | 失效日期 | Date | Yes | INDEX | 格式 YYYY-MM-DD，必须晚于 effective_date |
| `original_expiry_date` | 原始失效日期 | Date | No | - | 续签导致失效日期被缩短时，记录原始值，便于审计追溯 |
| `previous_contract_id` | 前一份合同ID | BigInt | No | INDEX | 续签合同关联原合同，新签时为空 |
| `sales_user_id` | 负责销售ID | Int | Yes | INDEX | 录入合同的销售，关联用户表 |
| `remark` | 备注 | Text | No | - | 最多500字 |
| `approval_request_id` | 审批申请ID | BigInt | No | INDEX | 关联审批流系统的 approval_request.id |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | 销售用户ID |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | - |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default: 0 |
| `version` | 乐观锁 | Int | Yes | - | 续签联动时并发控制 |

**唯一约束**：
- `UNIQUE(company_id, contract_no)` — 同一客户下合同编号不可重复
- `UNIQUE(company_id) WHERE status = 30` — 同一客户只能有一份生效合同（部分唯一索引）

### 1.2 ContractAttachment (合同附件) — 附属实体

> 合同可上传多个附件文件，独立存储。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `contract_id` | 合同ID | BigInt | Yes | **INDEX** | 关联 contract.id |
| `file_name` | 文件名 | String(255) | Yes | - | 原始上传文件名 |
| `file_path` | S3路径 | String(500) | Yes | - | S3 Key，不存签名URL |
| `file_size` | 文件大小 | Int | Yes | - | 单位 bytes，上限 20MB |
| `file_type` | 文件类型 | String(20) | Yes | - | pdf/docx/doc/jpg/png 等 |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | - |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default: 0 |

### 1.3 ER 关系图

```mermaid
erDiagram
    Customer ||--o{ Contract : "拥有"
    Contract ||--o{ ContractAttachment : "包含附件"
    Contract ||--o| Contract : "续签关联(previous_contract_id)"
    Contract ||--o| ApprovalRequest : "关联审批"

    Contract {
        BigInt id PK
        Int company_id FK
        String contract_no UK
        TinyInt contract_type
        TinyInt status
        Date effective_date
        Date expiry_date
        Date original_expiry_date
        BigInt previous_contract_id FK
        Int sales_user_id FK
        BigInt approval_request_id FK
        Int version
    }

    ContractAttachment {
        BigInt id PK
        BigInt contract_id FK
        String file_name
        String file_path
        String file_type
    }
```

### 1.4 关键设计说明

1. **附件独立表**：支持一份合同多个附件，且附件格式多样（PDF/Word/图片），独立表方便扩展
2. **original_expiry_date**：续签时旧合同的失效日期被修改，保留原始值用于审计追溯
3. **previous_contract_id 自关联**：形成合同链条，可追溯完整续签历史
4. **部分唯一索引**：`(company_id) WHERE status=30` 保证同一客户只有一份生效合同，数据库层面兜底
5. **所属数据库**：APP DB（与客户、审批同库）

---

## 2. 状态机

```
合法状态流转：
  10:草稿 → 20:审批中（提交审批）
  20:审批中 → 30:已生效（审批通过）
  20:审批中 → 40:已拒绝（审批拒绝）
  40:已拒绝 → 10:草稿（退回修改）
  30:已生效 → 50:已过期（到期自动/续签联动）

非法跳跃（严禁）：
  草稿 → 已生效（必须经审批）
  已拒绝 → 已生效（必须先回草稿再走审批）
  已过期 → 已生效（不可逆）
  审批中 → 草稿（审批中不可回退，只能拒绝后回退）
```

---

## 3. 核心流程

### 3.1 新建 & 提交审批

```mermaid
flowchart TD
    A[销售进入合同管理] --> B[查看合同列表]
    B --> C{操作}

    C -->|新建| D[选择客户 填写合同信息]
    D --> E{保存方式}
    E -->|保存草稿| F[status=10草稿 附件可不上传]
    E -->|提交审批| G{校验}

    G --> G1{合同类型?}
    G1 -->|新签| G2{该客户有生效合同?}
    G2 -->|是| G2a[阻止: 请改用续签]
    G2 -->|否| G4

    G1 -->|续签| G3{该客户有生效合同?}
    G3 -->|否| G3a[警告: 无生效合同 确认是否为新签?]
    G3 -->|是| G3b{续签生效日期 > 旧合同生效日期?}
    G3b -->|否| G3c[阻止: 生效日期必须晚于原合同]
    G3b -->|是| G4

    G4{附件已上传?}
    G4 -->|否| G4a[阻止: 附件为必填]
    G4 -->|是| G5[提交审批流 status=20审批中]

    G5 --> H{审批结果}
    H -->|拒绝| I[status=40已拒绝 → 可改为10草稿重新编辑提交]
    H -->|通过 新签| J[status=30已生效]
    H -->|通过 续签| K[同一事务]
    K --> K1[新合同 status=30已生效]
    K --> K2[旧合同 expiry_date=新合同effective_date-1秒]
    K2 --> K3{旧合同expiry_date < 当前时间?}
    K3 -->|是| K4[旧合同 status=50已过期]
    K3 -->|否| K5[旧合同保持status=30 到期自动过期]

    C -->|编辑| L{status=草稿?}
    L -->|是| M[编辑合同信息]
    L -->|否| L1[不可编辑]

    C -->|删除| N{status=草稿?}
    N -->|是| O[软删除]
    N -->|否| N1[不可删除]
```

### 3.2 到期提醒 & 自动过期

```mermaid
flowchart TD
    T1[定时任务: 每日凌晨] --> T2[扫描status=30的合同]
    T2 --> T3{距失效日期天数}
    T3 -->|30天| T4[发邮件给负责销售: 30天到期提醒]
    T3 -->|7天| T5[发邮件给负责销售: 7天到期提醒]
    T3 -->|0天 当天| T6[发邮件给负责销售: 今天到期提醒]
    T2 --> T7{失效日期 < 今天?}
    T7 -->|是| T8[status 30→50已过期]
```

---

## 4. 深度风险探测报告

| 风险维度 | 场景描述 | 风险等级 | 建议解决方案 |
|:---------|:---------|:---------|:-----------|
| **并发冲突** | 两个销售同时为同一客户提交续签合同，都通过校验 | **P0** | DB唯一约束 `(company_id) WHERE status=30` 保证最终只有一份生效；审批通过时再次校验，失败则拒绝并通知 |
| **并发冲突** | 审批人通过续签时，旧合同正在被另一个续签审批修改 | **P0** | 旧合同更新时检查 `version` 乐观锁，冲突返回409，审批保持审批中状态，告警运营 |
| **数据一致性** | 续签审批通过后，新合同写入成功但旧合同失效时间更新失败 | **P0** | 同一事务内执行，失败整体回滚；合同保持审批中，告警运营手动处理 |
| **重复提交** | 销售快速双击「提交审批」按钮 | **P1** | 前端提交后禁用按钮 + 后端幂等校验（同一 contract_id 不可重复创建审批申请） |
| **权限越权** | 销售A通过修改URL参数查看/编辑销售B的客户合同 | **P0** | 后端所有接口校验 current_user.id == contract.sales_user_id（Admin角色豁免） |
| **权限越权** | OMS客户A通过遍历ID查看客户B的合同 | **P0** | 后端强制 `WHERE company_id = current_user.company_id` |
| **状态机非法跳跃** | 已拒绝的合同直接调接口改为已生效 | **P1** | 状态机严格校验前置状态 |
| **时间边界** | 续签合同生效日期=旧合同失效日期当天，-1秒后时间重叠 | **P1** | 校验续签 effective_date 必须 > 旧合同 effective_date |
| **附件安全** | S3签名URL泄露后被未授权用户下载 | **P2** | URL有效期1h；每次下载重新生成；日志记录下载行为 |
| **邮件轰炸** | 到期提醒每天重复发送相同内容 | **P2** | 记录提醒发送日志，同一合同+同一提醒节点只发一次 |
| **初始化风险** | 300条历史数据导入后部分客户有两份生效合同 | **P2** | 导入脚本 dry run 先检查冲突；同一客户只保留最新的为生效 |

---

**状态**: 待确认
**下一步**: 用户确认方案后，进入 Phase 3 规格生成（PRD）
