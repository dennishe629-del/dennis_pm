# Demo 检查报告

- Demo：`prds/2026-10-14-billing-optimization/demo/quotation`
- 时间：2026-12-02T07:55:09.815Z
- 结论：**未通过**（真实浏览器逐个点击；Demo 用的是模拟数据，只能证明交互可演示）
- 页面 8 个，点击 876 次
- **未点完**：billing-admin-group.html、billing-admin-notice.html 超过每页 250 次上限，剩余部分没有检查。用 `--max` 调大后重跑。

| 页面 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 |
|---|---|---|---|---|---|---|
| billing-admin-charge-method.html | 76 | 2 | 7 | 0 | 1 | 0 |
| billing-admin-group.html | 250 | 0 | 0 | 0 | 0 | 0 |
| billing-admin-notice.html | 250 | 0 | 1 | 11 | 0 | 0 |
| billing-admin-quote.html | 74 | 0 | 0 | 0 | 0 | 0 |
| billing-admin-standard.html | 130 | 0 | 0 | 0 | 0 | 0 |
| billing-hub.html | 7 | 0 | 0 | 0 | 0 | 0 |
| billing-oms.html | 71 | 0 | 0 | 2 | 0 | 0 |
| index.html | 18 | 0 | 0 | 0 | 0 | 0 |

## 报错（2）

- `billing-admin-charge-method.html`：点击 「3 · 39 customers」 → 脚本错误：SD is not defined
- `billing-admin-charge-method.html`：点击 「3 · 39 customers」 → 脚本错误：PAGE is not defined

## 缺失（8）

- `billing-admin-charge-method.html`：`billing-admin-charge-method.html`（页面加载或点击时请求）
- `billing-admin-charge-method.html`：`billing-std-data.js`（页面加载或点击时请求）
- `billing-admin-charge-method.html`：`billing-std-prices.js`（页面加载或点击时请求）
- `billing-admin-charge-method.html`：`billing-charge-methods.js`（页面加载或点击时请求）
- `billing-admin-charge-method.html`：`billing-templates.js`（页面加载或点击时请求）
- `billing-admin-charge-method.html`：`billing-xlsx.js`（页面加载或点击时请求）
- `billing-admin-charge-method.html`：`billing-ship-tpl.js`（页面加载或点击时请求）
- `billing-admin-notice.html`：`rate-card/ShipSage_Rate_Card_Beta_Trading_2026-11-09_zh.xlsx`（页面加载或点击时请求）

## 点了没反应（13）

- `billing-admin-notice.html`：「View」 → 「中文」
- `billing-admin-notice.html`：「MODIFY」 → 「中文」
- `billing-admin-notice.html`：「View」 → 「中文」
- `billing-admin-notice.html`：「View」 → 「中文」
- `billing-admin-notice.html`：「MODIFY」 → 「中文」
- `billing-admin-notice.html`：「View」 → 「中文」
- `billing-admin-notice.html`：「View」 → 「中文」
- `billing-admin-notice.html`：「Edit」 → 「中文」
- `billing-admin-notice.html`：「PUBLISH」 → 「Publish」
- `billing-admin-notice.html`：「View」 → 「中文」
- `billing-admin-notice.html`：「MODIFY」 → 「中文」
- `billing-oms.html`：「Quote UpdatesNew」 → 「Search」
- `billing-oms.html`：「Quote UpdatesNew」 → 「Reset」

## 点不到（1）

- `billing-admin-charge-method.html`：「Storage Fee-Inventory Age」：点击超时（不可见或被挡住）

## 外部资源加载失败（不计入结论，离线时字体等会失败）（19）

- `billing-admin-charge-method.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-admin-charge-method.html`：https://fonts.googleapis.com/css?family=Roboto:100,300,400,500,700,900&display=swap
- `billing-admin-charge-method.html`：https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/css/materialdesignicons.min.css
- `billing-admin-group.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-admin-group.html`：https://cdn.tailwindcss.com/
- `billing-admin-notice.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-admin-notice.html`：https://cdn.tailwindcss.com/
- `billing-admin-quote.html`：https://cdn.tailwindcss.com/
- `billing-admin-standard.html`：https://cdn.tailwindcss.com/
- `billing-hub.html`：https://fonts.googleapis.com/css?family=Roboto:100,300,400,500,700,900&display=swap
- `billing-hub.html`：https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/css/materialdesignicons.min.css
- `billing-hub.html`：https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/fonts/materialdesignicons-webfont.woff2?v=7.4.47
- `billing-hub.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMa3yUBA.woff2
- `billing-hub.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMaxKUBGEe.woff2
- `billing-oms.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-oms.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMaxKUBGEe.woff2
- `billing-oms.html`：https://cdn.tailwindcss.com/
- `index.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `index.html`：https://cdn.tailwindcss.com/

## 长文字清单（需要人判断）

干净视图里超过 24 个字的文字。逐条按审核标准第 7 节的三条文案标准判断：能从界面看出来的不写；只留状态、后果、数值；写对方能验证的事实。

**billing-admin-charge-method.html**

- Rules for all charge methods
- Billing time: a scheduled job runs 3 times a day and scans activity from 2 days ago through tomorrow; each activity is charged once; prices come from the price 
- Customer-specific prices can only override quote items that already exist in the service; they cannot add new ones. An item missing from the standard quote is n
- Rounding: each charge is rounded to the cent, but any non-zero amount is at least $0.01, which affects small daily fees such as storage.
- Not charged: storage, receiving, returns and handling in customer-operated warehouses (4PL Lite); platform blank products.
- Missing key = not charged: true for every method, with no warning. This is the most common mistake when creating a standard quote.

**billing-admin-group.html**

- 2 warehouses have no available service group, so no service can be selected for them: SG-LAX1, USA-PET-LIBRO

**billing-admin-standard.html**

- Only versions customers are using

**billing-hub.html**

- 对应《报价 PRD》（第二批）。我的报价按「按日期查看 + 报价更新记录」口径演示（2026-11-18 取消客户报价版本），客户 Beta Trading（公司 3045）按直客演示，今天 = 2026-11-11；我的报价里的分区表、偏远邮编清单使用生产只读库导出的真实数据（费用组与渠道、7 个仓的完整分区表、偏远
- 计费 › 报价配置。以费用版本为主体（真实数据：90 个版本、各版本的费用组 → 服务 → 渠道、价格分段历史、在用客户数）：新建标准报价（复制自只列登记到所选报价模式的版本，按费用组新建服务或沿用原服务；运费价格一个文件可含全部新服务，没导入的带入复制来源价格；改材积系数；草稿没有 ID，启用时才生成 Fee Ver
- 计费 › 报价配置。12 种计费方式（中文名称 / 英文名称 / 状态，可停用 / 启用，8 号已停用）逐个说明：什么时候计费、按什么计、读哪些报价项（键 / 含义 / 单位 / 必配）、怎么算、例子、注意，顶部共通规则；在用的标准报价（真实统计）。详情是独立页面（如 #11，含启用 / 停用的变更记录）；新建向导和标
- 32 个费用组与组 → 仓映射（真实数据）。本页只维护组 → 仓映射（按生效期维护：重叠校验、结束、显示历史）；名称、客户下单代码（真实 19 个）只读，由研发随新渠道上线流程配置，需要新增代码向研发申请。没有映射的仓库顶部告警（现网 SG-LAX1、USA-PET-LIBRO）；各费用组的变更记录（只含映射）。
- 按日期查看报价（默认今天，可选历史或未来任一天）：一级页签按费用类型铺开；运费页签选渠道产品（芯片）后有子页签 基础运费 | 附加费 | 分区表 | 偏远邮编清单（分区、偏远并入，取消独立页面；多张表时按承运商分行）；未来日期页头注明尚未生效；报价更新记录（生效时间、更新内容、更新说明，即将生效标注，👁 详情弹窗（费
- 计费 › 报价配置。保存大版本、在费用页签上传小版本时弹出「保存报价」：客户可见的更新说明 + "客户将看到的更新"预览，无差异时不记录；新页签「报价修改记录」（更新来源、更新内容、更新说明、生效时间、更新时间、更新人）。
- 计费 › 报价配置。按报价模式（CN / US）维护客户须知、库内费用说明、增值服务、渠道产品说明、赔偿标准、违禁品（CN 内容取自销售报价模板）；中英文必填；草稿 → 已排期 → 已生效，已排期可撤回；新建带入最新内容；已生效「修改」保存即生效（原记录变已失效）、已排期「修改」生效时间不变；编辑页标出每块在报价单的位
- ADMIN 标准报价：打开 62 号 Shipping Fee-S1-2025010601-CN-VIP → 服务 3349 查看价格（真实网格与价格分段、高峰附加费周期）→ 已排期的 2027-01-05 调价（客户报价更新记录中 2027-01-05 那条的来源）；多个费用组一起调价：Amazon Shipping
- OMS 我的报价（报价更新记录含价格、报价说明以及不提醒的分区 / 偏远变化）：日期选 2027-01-05 看 FedEx Ground 运费（页头注明尚未生效）；点提示条「查看更新」→ 报价更新记录弹出 2027-01-05 详情（提示条和"新"标记消失），⤓ 导出筛选结果；「导出报价」→ 右上角下载。
- OMS 我的报价 · 分区 / 偏远（真实数据）：FedEx Ground → 分区表（承运商列 FedEx / OnTrac）→ 邮编 10001；USPS → 分区表 → 仓库全部、邮编 99501（DHL 阿拉斯加）；Amazon Shipping Ground → 分区表（一张表，无承运商列）；FedEx Gr
- ADMIN 设置客户报价：入库费配置 → 右上角上传 → 保存报价（填更新说明）→ 报价修改记录页签多出一行（定制价）；什么都不改点保存 → "本次保存不改变客户报价"。
- ADMIN 报价说明：新建 → CN → 带入 2027-01-05 已排期内容；CN 已生效 →「修改」→ 保存即生效（将影响 186 家客户的报价，填写了更新说明会提醒；提示 2027-01-05 生效的新版本不包含本次修改，可跳转）；CN 已排期 →「修改」生效时间不变；US 草稿点「发布」→ English 未
- ADMIN 费用组：编辑 FedEx Ground → 给 SG-LAX1 添加仓库映射 → 保存后顶部告警只剩 USA-PET-LIBRO；客户下单代码只读（旁边问号说明由研发配置）；行内 🕘 看该费用组的变更记录（只含映射）。
- 各页面数据独立，页面之间不联动；"我的报价"导出的报价单是真实生成的 Excel 样例（rate-card 目录，固定为报价日期 2026-11-09，语言跟随界面）。

**billing-oms.html**

- Your quote has updates: from 2027-01-05, Shipping · Base Rates, Shipping · Surcharges (upcoming), 2 updates in total
- Carriers: FedEx, OnTrac (the system picks the carrier for each shipment by cost)
- Available warehouses: SG-ABE1, SG-ATL1, SG-IAH2, SG-MDW1, SG-ONT5 +2
- Fuel surcharge is charged separately at the carrier's weekly rate: 18.25% (since 2026-11-09)
- Billable weight = greater of actual and dimensional weight; dimensional weight (lb) = L × W × H (in) ÷ 250
- 150 weight breaks · scroll to see all


## 截图

- billing-admin-charge-method.html → `billing-admin-charge-method.png`
- billing-admin-group.html → `billing-admin-group.png`
- billing-admin-notice.html → `billing-admin-notice.png`
- billing-admin-quote.html → `billing-admin-quote.png`
- billing-admin-standard.html → `billing-admin-standard.png`
- billing-hub.html → `billing-hub.png`
- billing-oms.html → `billing-oms.png`
- index.html → `index.png`