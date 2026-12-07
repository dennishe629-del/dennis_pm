# Demo 检查记录（产品角色，Demo 同步到 PRD V2.3，2026-12-02）

作者：dennis.he（产品角色）。这是交稿前按审核标准第 7 节跑的检查记录，**不是验证结论**，验证由测试角色给。

## 改过的页面和文件

| 文件 | 改动 |
|---|---|
| `demo/quotation/billing-admin-standard.html` | 新建向导 ① 复制自按报价模式过滤；③ 运费一个文件含多个费用组；调价卡片多费用组；已排期提示条、撤回确认框、变更记录多费用组写法；复制为新调价；标注同步 V2.3 |
| `demo/quotation/billing-ship-tpl.js`（新增） | 运费价格模板：按所选费用组和类型生成 Excel、读文件内容逐格校验、错误文件、演示文件 |
| `demo/quotation/billing-xlsx.js`（新增） | 不依赖第三方库的 xlsx 读写 |
| `demo/quotation/billing-admin-group.html` | 客户下单代码只读 + 问号说明，去掉新增按钮和确认框，变更记录不含客户下单代码，标注同步 |
| `demo/quotation/billing-hub.html` | 导航说明和演示顺序同步 V2.3 |
| `demo/quotation/billing-std-data.js` | 只改了文件头注释（"不含 4PL Lite"改为"不含 1000 号起的 4PL 计费版本"）；4 号仍只登记 CN（中途按负责人更正撤回了补 US 的改动） |

## 命令

在 `d:/code/Dennis_PM` 下：

```
node tools/demo-check/demo-check.js prds/2026-10-14-billing-optimization/demo/quotation --out d:/code/tmp/dc-std3 --only billing-admin-standard
node tools/demo-check/demo-check.js prds/2026-10-14-billing-optimization/demo/quotation --out d:/code/tmp/dc-grp3 --only billing-admin-group --max 1000
node tools/demo-check/demo-check.js prds/2026-10-14-billing-optimization/demo/quotation --out d:/code/tmp/dc-hub2 --only billing-hub
```

## 结果（最后一次）

| 页面 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 | 点完了吗 |
|---|---|---|---|---|---|---|---|
| billing-admin-standard.html | 130 | 0 | 0 | 0 | 0 | 0 | 是（未到上限） |
| billing-admin-group.html | 664 | 0 | 0 | 0 | 0 | 0 | 是（--max 1000，未到上限） |
| billing-hub.html | 7 | 0 | 0 | 0 | 0 | 0 | 是 |

报告：`d:/code/tmp/dc-std3/demo-check.md`、`d:/code/tmp/dc-grp3/demo-check.md`、`d:/code/tmp/dc-hub2/demo-check.md`（含截图）。

干净视图的长文字：标准报价页"Only versions customers are using"（现网开关文字），费用组页顶部"2 warehouses have no available service group …"（PRD 规定的告警条）。没有说明性文字。

## 过程中出现过、重跑后没有复现的情况（如实记录，是否算工具问题由测试判断）

- 费用组页第一次跑（`--max 400`，和另外两个检查同时跑）：缺失 1（`billing-admin-data.js`，"页面加载或点击时请求"）、点不到 1（侧栏「Charge Methods」点击超时）。随后单独重跑 `--max 400` 和 `--max 1000` 两次均为 0。
- hub 页第一次跑：缺失 1（`billing-shell.js`，"页面加载或点击时请求"，该文件存在）。随后重跑两次均为 0。
- 标准报价页第一次跑（与费用组页同时跑）超过 35 分钟没有结束，被我结束进程；随后单独跑两次各约 2 分钟，结果都是上表。
- 对照：改动前（12-02 上午）的基线检查里，标准报价页也出现过一次同类"缺失 billing-admin-standard.html（页面加载或点击时请求）"，报价说明页有 1 缺失、11 没反应（报价说明页本批没有改）。

## demo-check 点不到的部分，另用脚本走过的流程（自检，不算验证）

demo-check 不会选文件上传，下列流程我用 Playwright 脚本实际下载、上传文件走了一遍，页面没有脚本错误（脚本在 `d:/code/tmp/billing-v23/t-peak.cjs`、`t-more.cjs`、`t-wz.cjs`、`t-copy.cjs`）：

- PRD"调价 · 多个费用组"示例：62 → Amazon Shipping Ground（3356）调价 → 添加 Next Day Air（3334）、2nd Day Air（3335）→ 只勾附加费、生效 2027-11-21 → 下载模板（`Shipping Fee-S1-2025010601-CN-VIP-运费价格.xlsx`）→ 导入演示"已改价"文件 → 校验"通过（3 个费用组）"，差异预览三组各"附加费新增 4 项（2027-11-21 – 2027-12-26）"，合计（按客户去重）使用所选服务的客户 1,334 个、受影响 474 个 → 确认 → 提示条"· 同一调价含 Amazon Shipping Ground、Next Day Air、2nd Day Air"、变更记录一条"Amazon Shipping Ground、Next Day Air、2nd Day Air（服务 3356、3334、3335）附加费 · 2027-11-21 生效"、撤回确认框列出 3 个费用组。
- 3349 已有已排期调价：页签上"调价"置灰并悬停说明；"添加费用组"里 FedEx Ground 灰显；只勾材积系数时 GlobalPost 灰显。
- 警告文件：3 条警告，全部勾选前"确认调价"不可用；错误文件：6 个错误按"工作表 + 行号"列出，"下载错误文件"得到标红文件。
- 别的标准报价的文件导入：整个文件不导入（"模板属于标准报价 62，不是当前标准报价下载的"）；导入后移出费用组、文件里没有的费用组："文件中没有，保持原价"；全都没有变化："本次调价没有任何价格变化"，不能确认。
- 复制为新调价：所选费用组已有别的已排期调价时照常复制，状态"校验未通过"并列出该费用组。
- 材积系数两个费用组（USPS 改、UniUni 不改）：UniUni 要勾"没有任何变化，确认时不包含该费用组"后才能确认。
- 仓内费（61）调价：没有"费用组"一行，标题"调价 · 61 · Receiving Fee-CN-20240805"。
- 新建向导：不选报价模式复制自灰显"请先选择报价模式"；US 只列 87–90，CN 只列 62–67；包材费 CN 只列 4，US 只列 34–36、81–83；到过第 ② 步后改报价模式弹确认框，取消不变、确认清空复制自；"复制为新版本"预填 CN；草稿 91 第 ③ 步下载全部新服务、行内下载单个费用组、导入后"更新了 …；… 未包含，保持原价"，导入调价卡片下载的文件整个不导入；第 ④ 步提示"1 个新建服务与复制来源价格完全相同：GOFO Parcel"，启用后生成 Fee Version 93、服务 3441 起。
