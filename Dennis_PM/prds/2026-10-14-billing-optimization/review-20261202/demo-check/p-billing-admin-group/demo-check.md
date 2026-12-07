# Demo 检查报告

- Demo：`prds/2026-10-14-billing-optimization/demo/quotation`
- 时间：2026-12-02T08:00:23.314Z
- 结论：**通过**（真实浏览器逐个点击；Demo 用的是模拟数据，只能证明交互可演示）
- 页面 1 个，点击 250 次
- **未点完**：billing-admin-group.html 超过每页 250 次上限，剩余部分没有检查。用 `--max` 调大后重跑。

| 页面 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 |
|---|---|---|---|---|---|---|
| billing-admin-group.html | 250 | 0 | 0 | 0 | 0 | 0 |

## 外部资源加载失败（不计入结论，离线时字体等会失败）（2）

- `billing-admin-group.html`：https://fonts.gstatic.com/s/roboto/v51/KFO7CnqEu92Fr1ME7kSn66aGLdTylUAMawCUBGEe.woff2
- `billing-admin-group.html`：https://cdn.tailwindcss.com/

## 长文字清单（需要人判断）

干净视图里超过 24 个字的文字。逐条按审核标准第 7 节的三条文案标准判断：能从界面看出来的不写；只留状态、后果、数值；写对方能验证的事实。

**billing-admin-group.html**

- 2 warehouses have no available service group, so no service can be selected for them: SG-LAX1, USA-PET-LIBRO


## 截图

- billing-admin-group.html → `billing-admin-group.png`