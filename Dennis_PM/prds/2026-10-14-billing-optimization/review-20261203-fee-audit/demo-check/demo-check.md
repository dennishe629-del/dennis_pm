# Demo 检查报告

- Demo：`prds/2026-10-14-billing-optimization/demo/fee-audit`
- 时间：2026-12-03T07:52:01.832Z
- 结论：**通过**（真实浏览器逐个点击；Demo 用的是模拟数据，只能证明交互可演示）
- 页面 4 个，点击 146 次

| 页面 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 | 超时 |
|---|---|---|---|---|---|---|---|
| billing-admin.html | 70 | 0 | 0 | 0 | 0 | 0 | 否 |
| billing-hub.html | 4 | 0 | 0 | 0 | 0 | 0 | 否 |
| billing-oe.html | 54 | 0 | 0 | 0 | 0 | 0 | 否 |
| index.html | 18 | 0 | 0 | 0 | 0 | 0 | 否 |

## 外部资源加载失败（不计入结论，离线时字体等会失败）（10）

- `billing-admin.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-admin.html`：https://cdn.tailwindcss.com/
- `billing-hub.html`：https://fonts.googleapis.com/css?family=Roboto:100,300,400,500,700,900&display=swap
- `billing-hub.html`：https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/css/materialdesignicons.min.css
- `billing-hub.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMa3yUBA.woff2
- `billing-hub.html`：https://cdn.jsdelivr.net/npm/@mdi/font@7.4.47/fonts/materialdesignicons-webfont.woff2?v=7.4.47
- `billing-oe.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-oe.html`：https://cdn.tailwindcss.com/
- `index.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `index.html`：https://cdn.tailwindcss.com/

## 长文字清单（需要人判断）

干净视图里超过 24 个字的文字。逐条按审核标准第 7 节的三条文案标准判断：能从界面看出来的不写；只留状态、后果、数值；写对方能验证的事实。

**billing-admin.html**

- Pallet | LTL | Transfer #: 100234


## 截图

- billing-admin.html → `billing-admin.png`
- billing-hub.html → `billing-hub.png`
- billing-oe.html → `billing-oe.png`
- index.html → `index.png`