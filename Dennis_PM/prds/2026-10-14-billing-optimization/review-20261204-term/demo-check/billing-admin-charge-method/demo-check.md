# Demo 检查报告

- Demo：`prds/2026-10-14-billing-optimization/demo/quotation`
- 时间：2026-12-04T09:01:40.318Z
- 结论：**通过**（真实浏览器逐个点击；Demo 用的是模拟数据，只能证明交互可演示）
- 页面 1 个，点击 76 次

| 页面 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 | 超时 |
|---|---|---|---|---|---|---|---|
| billing-admin-charge-method.html | 76 | 0 | 0 | 0 | 0 | 0 | 否 |

## 外部资源加载失败（不计入结论，离线时字体等会失败）（1）

- `billing-admin-charge-method.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2

## 长文字清单（需要人判断）

干净视图里超过 24 个字的文字。逐条按审核标准第 7 节的三条文案标准判断：能从界面看出来的不写；只留状态、后果、数值；写对方能验证的事实。

**billing-admin-charge-method.html**

- Rules for all charge methods
- Billing time: a scheduled job runs 3 times a day and scans activity from 2 days ago through tomorrow; each activity is charged once; prices come from the price 
- Customer-specific prices can only override quote items that already exist in the standard quote; they cannot add new ones. An item missing from the standard quo
- Rounding: each charge is rounded to the cent, but any non-zero amount is at least $0.01, which affects small daily fees such as storage.
- Not charged: storage, receiving, returns and handling in customer-operated warehouses (4PL Lite); platform blank products.
- Missing key = not charged: true for every method, with no warning. This is the most common mistake when creating a standard quote.


## 截图

- billing-admin-charge-method.html → `billing-admin-charge-method.png`