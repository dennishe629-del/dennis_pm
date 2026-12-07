# 任务卡：Demo 去掉"服务"概念

## 目标

按 `00-统一口径.md` 改标准报价 Demo：默认视图（不开"标注"时）用户看得到的文字里不再出现"服务""Service""Service ID""服务名""新建服务 / 沿用原服务"（详情页价格页签末尾的灰色 Service ID 小字除外）；仓内费新建向导改为 3 步。中英文两套文字都改。

## 要读的文件

1. `d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/review-20261204-term/00-统一口径.md`（口径，以它为准）
2. `d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/quotation/billing-admin-standard.html`（主要改动，约 190 KB。文中约 92 处"服务 / Service ID / 沿用"）
3. `d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/quotation/billing-ship-tpl.js`（运费导入模板和校验：第 44、80、240 行附近的说明和报错是用户看得到的）
4. `d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/quotation/billing-templates.js`（仓内费模板说明和校验规则：第 38 行的规则文字）
5. `d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/quotation/billing-charge-methods.js`（计费方式说明：第 12、225 行）
6. `d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/quotation/billing-hub.html`（Demo 总览页：第 20、58 行的说明）

不要读 `billing-std-prices.js`、`billing-std-data.js`、`billing-zone-*.js`（数据文件，几百 KB 到 2 MB，不需要改）。

## 具体要做的事（billing-admin-standard.html）

1. **向导步骤数**（`wzRender`、`wzNext`、上一步按钮、`wzSave`、`wz2` 约 1291–1450 行、1606 行起）：
   - 运费（代码里 `+W.dim===3`）步骤条为 基本信息 / 费用组 / 价格 / 确认（英文 Basic Info / Service Groups / Prices / Confirm）。
   - 仓内费步骤条为 基本信息 / 价格 / 确认，跳过原第 2 步：第 1 步"下一步"直接到价格，价格步骤"上一步"回第 1 步；步骤条按 3 步显示、高亮正确；`wzSave` 里校验失败跳回时不能跳到仓内费不存在的第 2 步；编辑仓内费草稿重新打开时正常。可以保留内部 `W.step` 的 1–4 编号，只在显示和跳转上做映射。
   - 第 1 步改费用类型时步骤条跟着变。
2. **费用组步骤 `wz2`（运费）**：列改为 费用组 | 渠道 | 价格（下拉：独立定价 / 与原报价共用，英文 Separate prices / Shared with source）| 移除；去掉 Service ID、服务名两列。选"与原报价共用"的行在下拉后加灰色小字"与 {复制来源} 等 N 个版本共用"（N = 当前用到这一套价格的版本数，用 Demo 里已有的共用统计，`sharedNote` 一带可参考），悬停列出版本。表格上方说明换成口径第 2 节的文字。
3. **价格步骤 `wz3`**：顶部按钮"⤓ 下载全部""⤒ 导入（可含多个费用组）"；加一行"以下 {n} 个独立定价的费用组需要录入价格；与原报价共用的 {m} 个费用组不需要录入。"；行里去掉服务名。
4. **确认步骤 `wz4`、启用**：摘要、警告、启用确认框（`enableCfmText`）、成功提示（`enabledMsg`）、启用失败提示、重名报错（约 778、1357 行）按口径第 5 节和第 1 节改。确认框不再提 Service ID。
5. **更换报价模式确认框**（约 1404 行）：改为"更换报价模式会清空复制自，以及已选的费用组和已录入的价格。确认更换？"（英文同义）。
6. **详情页价格页签**（约 600–620 行 `sharedNote`、`svcLine`）：主文字改为"价格：独立定价 / 与另外 N 个版本共用 / 与原报价共用（草稿）"，末尾加灰色小字"Service ID 3349 · {服务名}"（草稿写"Service ID 启用后生成"）。仓内费在价格区顶部同样一行灰字。
7. **调价卡片**（约 1076–1160 行，`ajGn`、chips、添加费用组菜单、共用提示、客户数说明、材积系数块标题）：去掉"· 服务 {id}"，只写费用组名；共用提示、客户数说明按口径第 1、7 节改；"该服务的价格从 {b} 起生效"（约 1210 行）按口径改。
8. **变更记录和调价详情**（约 686–770 行 `adjGroupsTxt`、`panel(...)`）：按口径第 7 节改；仓内费去掉"服务"一栏。
9. **撤回确认框**（约 1273 行）：只列费用组名。
10. **"标注"里的说明**（class `anno`，默认隐藏）：描述界面的句子按新说法改，保持一致；纯技术说明（数据来源等）可以保留"服务"。
11. 代码注释、变量名不用改。

## 其他文件

- `billing-ship-tpl.js`：模板说明页、报错里的"该服务当前的分区""新建向导中该项不带入新服务""服务 {id} / Service ID 启用时生成"改为费用组 / 标准报价的说法；模板里不再出现 Service ID（第 80 行一带若是模板里显示的标识，改成费用组名）。
- `billing-templates.js`：第 38 行规则文字里"服务"改为"标准报价"（仓内费一个标准报价一套价格），如"报价项（键）必须是这个标准报价已有的"。
- `billing-charge-methods.js`：第 12 行"按费用组服务的运费表查价"→"按费用组的运费表查价"；第 225 行"客户专属价只能覆盖服务里已有的报价项"→"客户专属价只能覆盖标准报价里已有的报价项"。
- `billing-hub.html`：第 20、58 行说明里的"按费用组新建服务或沿用原服务""新服务""服务 3349"等按新说法改（如"复制 62，USPS 与原报价共用，其余独立定价"，"FedEx Ground（Service ID 3349）"）。

## 不要做的事

- 不改业务逻辑：默认独立定价、共用时调价联动、启用时生成 ID、草稿规则都不变。
- 不改"增值服务"、侧栏菜单"服务（Service）"等无关文字。
- 不改数据文件和不在可改范围的文件。
- 不新增依赖、不改样式文件。

## 验收标准（Claude 会检查）

- Claude 会用真实浏览器跑 `Dennis_PM/tools/demo-check/demo-check.js`：报错、缺失、没反应、点不到、标注外露都为 0。
- 默认视图下，运费新建向导四步、仓内费三步都能从头走到"创建并启用"，上一步 / 下一步、保存草稿、编辑草稿都正常。
- 默认视图可见文字里搜不到"服务 {数字}""新建服务""沿用原服务""新服务""Service ID 启用时生成"；Service ID 只出现在详情页价格页签末尾的灰字。
- 英文界面同样没有"service 3349""New service / Keep original"这类文字。
- 完成后在回复里列出改了哪些函数 / 区块，以及有没有你没把握的地方。
