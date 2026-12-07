# Demo 检查报告

- Demo：`prds/2026-10-14-billing-optimization/demo/quotation`
- 时间：2026-12-02T08:09:24.866Z
- 结论：**未通过**（真实浏览器逐个点击；Demo 用的是模拟数据，只能证明交互可演示）
- 页面 1 个，点击 71 次

| 页面 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 |
|---|---|---|---|---|---|---|
| billing-oms.html | 71 | 0 | 0 | 2 | 0 | 0 |

## 点了没反应（2）

- `billing-oms.html`：「Quote UpdatesNew」 → 「Search」
- `billing-oms.html`：「Quote UpdatesNew」 → 「Reset」

## 外部资源加载失败（不计入结论，离线时字体等会失败）（2）

- `billing-oms.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-oms.html`：https://cdn.tailwindcss.com/

## 长文字清单（需要人判断）

干净视图里超过 24 个字的文字。逐条按审核标准第 7 节的三条文案标准判断：能从界面看出来的不写；只留状态、后果、数值；写对方能验证的事实。

**billing-oms.html**

- Your quote has updates: from 2027-01-05, Shipping · Base Rates, Shipping · Surcharges (upcoming), 2 updates in total
- Carriers: FedEx, OnTrac (the system picks the carrier for each shipment by cost)
- Available warehouses: SG-ABE1, SG-ATL1, SG-IAH2, SG-MDW1, SG-ONT5 +2
- Fuel surcharge is charged separately at the carrier's weekly rate: 18.25% (since 2026-11-09)
- Billable weight = greater of actual and dimensional weight; dimensional weight (lb) = L × W × H (in) ÷ 250
- 150 weight breaks · scroll to see all


## 截图

- billing-oms.html → `billing-oms.png`