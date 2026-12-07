# Demo 检查（测试角色，2026-12-02，第 1 批修改后复验）

## 1. demo-check（逐页单独跑，不并发）

命令（在 `d:/code/Dennis_PM` 下，每页一次、串行，每页限时 10 分钟）：

```
for p in index billing-admin-charge-method billing-admin-group billing-admin-notice billing-admin-quote billing-oms billing-admin-standard; do
  timeout 600 node tools/demo-check/demo-check.js prds/2026-10-14-billing-optimization/demo/quotation --only $p --out prds/2026-10-14-billing-optimization/review-20261202/demo-check/p-$p
done
node tools/demo-check/demo-check.js prds/2026-10-14-billing-optimization/demo/quotation --only billing-hub --out prds/2026-10-14-billing-optimization/review-20261202/demo-check/p-hub
```

`run1/`：上一会话第一次整目录跑，只截了两张图就中断（会话中断，不是工具结论），不作为结果。

### 第一轮（默认 --max 250）

| 页面 | 用时 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 | 点完了吗 | 报告 |
|---|---|---|---|---|---|---|---|---|---|
| index.html | 16 s | 18 | 0 | 0 | 0 | 0 | 0 | 是 | `p-index/` |
| billing-hub.html | 约 20 s | 7 | 0 | 0 | 0 | 0 | 0 | 是 | `p-hub/` |
| billing-admin-charge-method.html | 57 s | 76 | 0 | 0 | 0 | 0 | 0 | 是 | `p-billing-admin-charge-method/` |
| billing-admin-group.html | 220 s | 250 | 0 | 0 | 0 | 0 | 0 | **否**（到上限） | `p-billing-admin-group/` |
| billing-admin-notice.html | 263 s | 250 | 0 | **1** | **11** | 0 | 0 | **否**（到上限） | `p-billing-admin-notice/` |
| billing-admin-quote.html | 59 s | 74 | 0 | 0 | 0 | 0 | 0 | 是 | `p-billing-admin-quote/` |
| billing-oms.html | 63 s | 71 | 0 | 0 | **2** | 0 | 0 | 是 | `p-billing-oms/` |
| billing-admin-standard.html | 100 s | 130 | 0 | 0 | 0 | 0 | 0 | 是 | `p-billing-admin-standard/` |

### 第一轮的异常怎么判断（详见 `../issues-tester.md` T-17）

- **notice 页"缺失 1、没反应 11"**：在产品改动前的基线里就出现过（`demo-check-product.md` 最后一节），这次单独跑稳定复现，不是偶发。逐个用 Playwright 复现后判定都是**工具误报**：缺失 = "下载预览"下载已存在的样例文件时浏览器报的 `net::ERR_ABORTED`；10 处"中文没反应" = 编辑语言段按钮已是选中状态；"Publish 没反应" = 第二次点击的提示文字和第一次相同。
- **oms 页"没反应 2"**：报价更新记录在没有筛选条件时点查询 / 重置，结果本来就不变；改了条件后查询、重置都正常。**工具误报**。
- **产品报告的"并发跑时偶发缺失 / 点不到 / 卡住不结束"**：这次 7 个页面逐个串行跑，没有出现偶发缺失、点不到或卡住（最长的 notice 页 263 s、group 页 220 s，都在 10 分钟内正常结束）。上一会话第一次整目录跑在 group 页截图后停住（`run1/`），是会话中断造成的，没有结论。产品记录的偶发项（hub 缺 `billing-shell.js`、group 缺 `billing-admin-data.js` 和侧栏点不到、standard 超过 35 分钟不结束）都发生在多个检查同时跑的时候，单独跑时没有复现，判断为**并发跑工具时的资源争用，不是 Demo 问题**。没有专门做并发压测来证实这一点，所以这条结论是"已审查，未运行验证"。

## 2. Playwright 按验收场景走（用模拟数据验证）

脚本在 `d:/code/tmp/tester-20261202/`：`pw-lib.cjs`（公共函数）、`pw-wizard.cjs`（A、B）、`pw-adj.cjs`（C、D）、`pw-p0305.cjs`（P-03、P-05、C8b）、`pw-notice.cjs` / `pw-notice2.cjs`（误报判断）、`pw-group-en.cjs`（E、F1）。运行：`node d:/code/tmp/tester-20261202/pw-wizard.cjs` 等。

- 导入一律"页面下载模板 → SheetJS 改单元格另存 → 页面文件选择框上传"，不用 Demo 标注里的演示文件。
- 每步的预期 / 实际 / 截图在 `pw/*.json`、`pw/*.png`；汇总表在 `../issues-tester.md` 第五节。

### 第二轮（调大上限，重跑第一轮没点完的 group、notice）

- group 页 `--max 1500`（`p-billing-admin-group-max1500/`）：16:19:54 开始，截图后一直没有结束，超过 10 分钟，16:31 手动结束进程（Git Bash 的 `timeout 600` 没能结束 Windows 下的 node 进程）。**这一轮不干净**：16:20–16:22 我同时在跑 notice 页的 Playwright 脚本，有并发。结果作废，下面另外单独重跑。
- notice 页 `--max 1500`（`p-billing-admin-notice-max1500/`，单独跑）：254 s，点完（260 次，报告没有"未点完"），报错 0、缺失 1、没反应 11、点不到 0、标注外露 0。缺失和没反应的明细与第一轮完全相同，都是 T-17 判定的误报。
- group 页 `--max 1500` 单独重跑（`p-billing-admin-group-solo/`，16:36:08 开始，期间没有其他浏览器任务）：602 s 时按 10 分钟上限结束，没有报告（T-18）。按第一轮速度（250 次 / 220 s）推算，完整的 664 次约需 585 s 以上，判断是慢，不是卡死。

## 3. 结论（五项）

| 页面 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 | 点完 | 判定 |
|---|---|---|---|---|---|---|---|
| index | 0 | 0 | 0 | 0 | 0 | 是 | 通过 |
| billing-hub | 0 | 0 | 0 | 0 | 0 | 是 | 通过 |
| billing-admin-charge-method | 0 | 0 | 0 | 0 | 0 | 是 | 通过（长文字见 T-16） |
| billing-admin-quote | 0 | 0 | 0 | 0 | 0 | 是 | 通过 |
| billing-admin-standard | 0 | 0 | 0 | 0 | 0 | 是 | 通过 |
| billing-admin-notice | 0 | 1 | 11 | 0 | 0 | 是 | 工具报"未通过"，测试判定 12 项都是误报（T-17） |
| billing-oms | 0 | 0 | 2 | 0 | 0 | 是 | 工具报"未通过"，测试判定 2 项是误报（T-17） |
| billing-admin-group | 0 | 0 | 0 | 0 | 0 | **否**（250 次） | 已点部分通过；完整检查被 10 分钟上限阻塞（T-18） |

按 `5-review-team.md` 5.1：工具层面并不是五项全为 0。notice、oms 的非 0 项由测试判定为误报，需要负责人确认是否接受；group 页没点完，不能算通过。
