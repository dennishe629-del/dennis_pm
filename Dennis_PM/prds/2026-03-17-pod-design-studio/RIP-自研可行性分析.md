# ShipSage 自研 RIP 软件可行性分析

> 创建日期：2026-04-01
> 负责人：Dennis
> 状态：调研阶段

---

## 一、为什么要自研 RIP

| 现状痛点 | 自研收益 |
|---------|---------|
| Maintop 功能基础，文档中文为主，国际支持差 | 完全可控，与 ShipSage OMS/WMS 深度集成 |
| Cadlink $695-$4,995 买断，每台打印机单独授权 | 零边际成本，多仓多机统一管理 |
| 现有 RIP 均为桌面软件，无 API/云端能力 | REST API 驱动，订单自动流转到打印 |
| 拼版需人工操作 Maintop，无法自动化 | 自动拼版 + 自动下发，减少人工环节 |
| 无法与 ShipSage 订单/膜任务/质检系统打通 | 端到端数据闭环：订单→拼版→打印→质检→计费 |

---

## 二、RIP 软件的核心能力栈

### 2.1 完整处理链路

```
[输入文件 PNG/PDF/PSD/SVG]
        ↓
[1. 文件解析 / 光栅化] ← Ghostscript (PDF/PS) 或自研 PNG 直读
        ↓
[2. 色彩管理 RGB→CMYK] ← Little CMS + ICC Profile
        ↓
[3. 白墨通道生成]      ← Alpha 提取 + 收缩(Choke) + 密度控制
        ↓
[4. 油墨限量控制]      ← 总墨量 ≤280-300%，各通道独立曲线
        ↓
[5. 半色调/网点化]     ← Floyd-Steinberg 误差扩散 / 随机网点
        ↓
[6. 拼版/排版]         ← 2D 异形排样（减少膜材浪费）
        ↓
[7. 打印队列管理]      ← 作业排队、优先级、重打
        ↓
[8. 打印机驱动抽象层]   ← 适配不同控制板协议
        ↓
[控制板 (Hosonsoft/Senyang)] ← TCP/IP 千兆以太网
        ↓
[喷头 (Epson i3200/XP600)]
```

### 2.2 六大核心能力详解

#### 能力一：色彩管理（Color Management）

**为什么重要**：RGB 屏幕色彩与 CMYK+W 印刷色彩存在根本差异，色彩转换不准确会导致印刷品偏色。

| 技术要素 | 说明 |
|---------|------|
| ICC Profile 支持 | 每台打印机+墨水+膜材组合需要独立的 ICC 色彩描述文件 |
| 色彩空间转换 | RGB → CMYK 是设备相关的（device-dependent），不存在通用公式 |
| ICC Profile 制作 | 需要分光光度计（X-Rite i1Pro3 ~$1,500）打印色块→测量→生成 Profile |
| 渲染意图 | Perceptual（感知型，适合照片）/ Relative Colorimetric（相对色度，适合 Logo）|
| 推荐方案 | **Little CMS**（MIT 开源，C 语言，支持 ICC v4.4，最多 15 墨水通道）|

**Little CMS 是行业标准**：被 GIMP、Scribus、Firefox、Chromium 等采用，完全满足 DTF 需求。

#### 能力二：白墨通道生成（White Ink Generation）

**DTF 最核心的技术挑战**。白墨作为底层打在转印膜上，CMYK 打在白墨上面。

```
算法流程：
1. 提取 Alpha 通道 → 生成二值掩码（阈值可配置）
2. 形态学腐蚀（Choke 收缩）：向内收缩 3-4 像素（~0.2-0.5mm）
   → 防止白墨从彩色边缘露出
3. 半透明区域处理：渐变/阴影/烟雾效果需生成匹配的半色调白墨图案
4. 密度控制：白墨默认 80% 密度（可调），太薄不透→太厚会开裂
5. 深色介质模式：K 通道部分替换为 W 减法
6. 输出：CMYK + W 五个独立通道光栅数据
```

| Choke 设置 | 效果 |
|-----------|------|
| 0 像素 | 白墨与彩色边缘齐平，可能白边外露 |
| 2-3 像素 | 推荐默认值，平衡覆盖和边缘整洁 |
| 5+ 像素 | 深色衣物上彩色边缘可能透出底色 |

#### 能力三：半色调/网点化（Halftoning）

将连续色调图像转换为打印头能喷射的离散墨点图案。

| 算法 | 速度 | 质量 | 适用场景 |
|------|------|------|---------|
| Floyd-Steinberg 误差扩散 | 中（~90 时钟周期/像素）| 高，边缘清晰 | 通用首选 |
| 随机网点（FM Screening）| 较慢 | 最高，渐变平滑 | 照片级质量 |
| 有序抖动（Ordered Dither）| 最快（可并行）| 一般 | 高速批量生产 |

**建议**：MVP 使用 Floyd-Steinberg，后续补充随机网点选项。

#### 能力四：自动拼版（Nesting / Gang Sheet）

将多个订单的图案排布在同一张膜上打印，减少膜材浪费。

| 开源方案 | 语言 | 算法 | 特点 |
|---------|------|------|------|
| **SVGnest** | JavaScript | 遗传算法 + 轨道逼近 | 支持异形件嵌套，MIT 开源 |
| **Deepnest** | C++/JS | 共线合并 | 支持公共边优化 |
| **libnest2d** | C++ | No-Fit Polygon | PrusaSlicer 使用，LGPL |

**ShipSage 集成方案**：
- 输入：pick_run 中各 shipment 的独立 PNG（300dpi RGB 透明背景）
- 排版：按膜材幅宽（通常 60cm）自动排列，标注裁切线和条码
- 输出：合并后的拼版文件 + 各图案位置坐标映射
- 目标：膜材利用率从 35-50%（手动）提升到 70-85%（自动）

#### 能力五：打印机驱动抽象层（Printer Abstraction）

**关键认知：DTF 打印机 ≠ 办公打印机**

DTF 打印机架构是三层的：

```
RIP 软件 → 控制板（Hosonsoft/Senyang）→ 喷头（Epson i3200）
```

RIP 不直接驱动喷头。控制板负责：
- 喷头波形时序和电压控制
- 字车移动同步
- 墨水通道到物理喷嘴行的映射
- Pass 管理（单 Pass / 多 Pass）

**抽象层设计**：

```json
// 打印机配置 Profile（每型号一个）
{
  "printer_id": "DTF-A3-001",
  "name": "ShipSage DTF A3 Pro",
  "board": "hosonsoft_v3",
  "printhead": "epson_i3200_a1",
  "connection": { "type": "tcp", "ip": "192.168.1.100", "port": 9100 },
  "ink_channels": ["C", "M", "Y", "K", "W"],
  "max_resolution_dpi": 1440,
  "print_width_mm": 330,
  "pass_modes": ["4pass", "6pass", "8pass"],
  "ink_limits": { "total": 280, "C": 100, "M": 100, "Y": 100, "K": 100, "W": 100 },
  "heat_press": { "temp_c": 170, "time_s": 15, "pressure": "medium" }
}
```

#### 能力六：作业管理与 API

| 能力 | 描述 |
|------|------|
| 打印队列 | 作业排队、优先级、暂停/恢复/取消 |
| 实时状态 | 打印进度、墨量估算、完成通知 |
| REST API | `POST /api/rip/jobs` 提交打印作业，`GET /api/rip/jobs/{id}/status` 查询状态 |
| WebSocket | 实时推送打印进度到 WMS 界面 |
| 批量处理 | 一次提交多个 shipment，自动拼版后打印 |

---

## 三、适配多品牌打印机的策略

### 3.1 DTF 打印机市场格局

| 层级 | 品牌/组件 | 市场占比 | 备注 |
|------|---------|---------|------|
| 喷头 | **Epson i3200-A1** | ~80% DTF 市场 | 3200 喷嘴，600dpi，授权工业喷头 |
| 喷头 | Epson XP600 | ~15% | 入门级，低端 DTF 打印机 |
| 控制板 | **Hosonsoft** | ~60% | 市场主导，支持 TCP/IP 千兆通信 |
| 控制板 | Senyang | ~25% | 低价替代方案 |
| 整机 | Prestige DTF（Ricoma）| 北美领先 | Hosonsoft 板 + i3200 头 |
| 整机 | Epson F2100/F2270 | 品牌市场 | Epson 官方 DTG/DTF 方案 |
| 整机 | 各中国 OEM | 全球主导 | 绝大多数使用 Hosonsoft + i3200 组合 |

### 3.2 适配策略：控制板 > 打印机品牌

**核心洞察**：不需要为每个打印机品牌开发驱动，只需要适配控制板类型。

```
适配 Hosonsoft 协议 → 覆盖 ~60-70% DTF 打印机
+ 适配 Senyang 协议 → 覆盖 ~85-90% DTF 打印机
+ 适配 Epson 官方协议 → 覆盖 Epson 品牌机
= 覆盖绝大多数市场
```

### 3.3 Epson 喷头 SDK 获取路径

**重要**：Epson **不公开提供** i3200/XP600 喷头底层 SDK。

| 路径 | 可行性 | 说明 |
|------|--------|------|
| 成为 Epson OEM 合作伙伴 | 中等 | 需通过 inkjet-solution.epson.com 申请，要求批量承诺 |
| 通过控制板厂商间接获取 | **推荐** | Hosonsoft 已有 Epson 合作关系，RIP 只需与控制板通信 |
| 逆向工程 | 不推荐 | 法律风险，不稳定 |

**结论**：RIP 软件与控制板通信（TCP/IP），不直接驱动喷头。这大幅降低了适配难度。

### 3.4 打印机 Profile 管理机制

```
ShipSage RIP
  ├── profiles/
  │   ├── hosonsoft_i3200_a3.json       # Hosonsoft 板 + i3200 A3 幅面
  │   ├── hosonsoft_i3200_60cm.json     # Hosonsoft 板 + i3200 60cm 幅面
  │   ├── hosonsoft_xp600_a3.json       # Hosonsoft 板 + XP600 A3 幅面
  │   ├── senyang_i3200_60cm.json       # Senyang 板 + i3200 60cm 幅面
  │   └── epson_f2270.json              # Epson 官方 DTF 一体机
  ├── icc_profiles/
  │   ├── dtf_ink_v1_pet_film.icc       # ShipSage 标配墨水 + PET 膜
  │   └── dtf_ink_v1_cold_peel.icc      # ShipSage 标配墨水 + 冷撕膜
  └── linearization/
      └── hosonsoft_i3200_a3_linear.csv  # 线性化校正曲线
```

**新增打印机支持流程**：
1. 确定控制板类型（Hosonsoft/Senyang/其他）
2. 配置打印机 Profile JSON（幅宽、分辨率、墨水通道、Pass 模式）
3. 打印 ICC 色块 → 分光光度计测量 → 生成 ICC Profile
4. 打印线性化测试条 → 校正墨量曲线
5. 打样验证 → 入库

---

## 四、需要的团队能力

| 角色 | 人数 | 核心技能 | 职责 |
|------|------|---------|------|
| **图像处理工程师** | 1-2 | C/C++、色彩科学、Little CMS、信号处理 | 色彩管理引擎、白墨生成、半色调算法 |
| **系统工程师** | 1 | C/C++、网络编程、TCP/IP | 打印机驱动抽象层、控制板通信协议 |
| **算法工程师** | 1 | 计算几何、优化算法 | 拼版排样算法（2D bin packing） |
| **全栈工程师** | 1-2 | Node.js/Electron、React、WebSocket | 桌面 UI + Web 管理界面 + REST API |
| **印刷技术专家** | 1（可兼职/顾问）| DTF 工艺、ICC 校色、印刷质量评估 | 工艺参数调校、打样验证、Profile 制作 |

**最小团队规模：3-4 人**（图像处理 1 + 系统 1 + 全栈 1 + 印刷顾问）

---

## 五、技术选型推荐

| 模块 | 推荐方案 | 备选 | 许可证 |
|------|---------|------|--------|
| PDF/PS 解析 | Ghostscript | 自研 PNG 直读（MVP 可只支持 PNG）| AGPL |
| 色彩管理 | **Little CMS** | — | MIT |
| 图像处理 | **Sharp.js (libvips)** | ImageMagick | Apache 2.0 / LGPL |
| 白墨生成 | **自研**（基于 Alpha + 形态学操作）| — | — |
| 半色调 | **自研** Floyd-Steinberg | 后续补充 FM Screening | — |
| 拼版 | **SVGnest**（JS）或 libnest2d（C++）| Deepnest | MIT / LGPL |
| 桌面应用 | **Electron** 或 Tauri | — | MIT |
| API 层 | **Node.js + Express** | — | — |
| 实时通信 | **WebSocket** | — | — |
| 控制板通信 | **自研 TCP/IP 客户端** | — | — |

---

## 六、竞品对标与差异化定位

| 能力维度 | Maintop | AcroRIP | Cadlink | Wasatch | **ShipSage RIP** |
|---------|---------|---------|---------|---------|-------------------|
| 价格 | $100-300 | $50-250 | $695-4,995 | $49/月 | 内部使用零成本 |
| 部署方式 | 桌面 | 桌面 | 桌面 | 桌面 | **桌面 + 云端 API** |
| API 集成 | 无 | 无 | 无 | 无 | **REST API + WebSocket** |
| OMS/WMS 集成 | 无 | 无 | 无 | 无 | **原生集成** |
| 自动拼版 | 手动 | 手动 | 半自动 | 半自动 | **全自动（订单驱动）** |
| 多打印机管理 | 单机 | 单机 | 多机（加钱）| 最多 4 台 | **多仓多机统一管理** |
| 白墨优化 | 基础 | 基础 | 中等 | 中等 | **AI 辅助（后续）** |
| 打印机覆盖 | 中国 DTF | Epson | Epson | 广泛 | **Hosonsoft + Senyang 为主** |

**ShipSage RIP 核心差异化**：
1. **订单驱动全自动**：订单→拼版→打印→裁切→膜预拣，零人工决策
2. **API-First**：所有操作可通过 REST API 调用，与 OMS/WMS 无缝集成
3. **多仓多机**：一个管理后台监控所有仓库的所有打印机
4. **数据闭环**：打印成本、膜材利用率、打印机效率实时统计

---

## 七、分阶段实施路线

### Phase 0：验证可行性（2-4 周）

| 任务 | 产出 |
|------|------|
| Little CMS 集成 PoC：RGB PNG → CMYK 分离 | 验证色彩转换精度 |
| 白墨生成 PoC：Alpha → Choke → W 通道 | 验证白墨算法可行性 |
| Hosonsoft 通信 PoC：TCP/IP 发送光栅数据 | 验证能否驱动打印机出图 |
| 打样对比：PoC 输出 vs Maintop 输出 | 评估质量差距 |

**Phase 0 成功标准**：PoC 能通过 Hosonsoft 控制板驱动 DTF 打印机打印出一张质量可接受的彩色设计。

### Phase 1：MVP（8-12 周）

| 模块 | 功能 |
|------|------|
| 文件输入 | PNG 300dpi RGB 透明背景（ShipSage 标准输出格式）|
| 色彩管理 | Little CMS RGB→CMYK，支持加载自定义 ICC Profile |
| 白墨 | Alpha 通道自动生成，Choke 可配置，密度可调 |
| 半色调 | Floyd-Steinberg 误差扩散 |
| 拼版 | 基础矩形排列（行列网格），支持裁切线和条码标注 |
| 打印机 | 支持 Hosonsoft 板 + Epson i3200（ShipSage 标配机型）|
| UI | Electron 桌面应用，作业队列管理 |
| API | `POST /jobs` 提交、`GET /jobs/:id/status` 查询 |

### Phase 2：生产级（12-20 周）

| 模块 | 功能 |
|------|------|
| 拼版升级 | SVGnest 异形排样，膜材利用率 ≥70% |
| 多打印机 | 支持 Senyang 板，支持多台打印机并行 |
| ICC 工具 | 内置色块生成 + 分光光度计对接 + 自动生成 ICC Profile |
| 线性化 | 自动线性化校正流程 |
| 质量监控 | 打印计数、喷嘴检测提醒、墨量统计 |
| WMS 集成 | Pick Run → 自动拼版 → 自动打印 → 状态回写 WMS |

### Phase 3：智能化（20+ 周）

| 模块 | 功能 |
|------|------|
| AI 白墨优化 | 根据设计内容自动调整 Choke 和密度 |
| FM Screening | 随机网点，照片级质量 |
| 预测性维护 | 喷头寿命预测、堵头预警 |
| 云端管理 | 多仓打印机统一监控 Dashboard |
| 第三方开放 | RIP SaaS 服务对外输出（潜在商业化方向） |

---

## 八、关键风险与应对

| 风险 | 等级 | 影响 | 应对 |
|------|------|------|------|
| Hosonsoft 通信协议未公开文档 | **高** | 无法驱动打印机 | 联系 Hosonsoft 获取开发者文档；或通过 DTF 设备厂商合作获取 |
| 色彩精度不及 Maintop/Cadlink | **高** | 客户投诉色差 | Phase 0 先做打样对比；聘请印刷顾问调校 ICC Profile |
| 半色调质量不足（条纹/网纹）| **中** | 印刷品视觉质量差 | Floyd-Steinberg 是成熟算法，关键在于参数调优和实机测试 |
| 白墨 Choke 算法处理不好半透明边缘 | **中** | 白边外露或边缘不清晰 | 需大量实际设计稿测试，建立测试用例库 |
| 多打印机适配工作量超预期 | **中** | 延期 | Phase 1 只支持 1 款标配机型，验证后再扩展 |
| Epson 喷头 SDK 获取受阻 | **低** | RIP 与控制板通信即可，不需要直接操控喷头 | 通过控制板间接驱动 |

---

## 九、预算估算

| 项目 | 费用 | 备注 |
|------|------|------|
| 开发团队（4 人 × 6 个月）| 按内部人力成本 | Phase 0 + Phase 1 |
| 分光光度计 X-Rite i1Pro3 | ~$1,500 | ICC Profile 制作必需 |
| DTF 打印机（开发测试用）| $3,000-$5,000 | Hosonsoft 板 + i3200，如已有可复用 |
| DTF 耗材（墨水+膜材）| ~$500 | 测试打样消耗 |
| 印刷技术顾问 | $2,000-$5,000 | 兼职/短期，协助 ICC 校色和工艺调校 |
| **合计** | **~$7,000-$12,000** + 人力 | 不含开发人员工资 |

---

## 十、结论与建议

**自研 RIP 是可行的，但建议渐进式推进**：

1. **Phase 0 先做 PoC**（2-4 周）：验证 Little CMS + 白墨生成 + Hosonsoft 通信这三个核心技术点
2. **MVP 只支持 PNG 输入 + 1 款打印机**：不要一开始就追求多格式多打印机
3. **与 Hosonsoft 建立合作关系是第一优先级**：没有控制板通信协议，一切无从谈起
4. **保留 Maintop 作为 Fallback**：RIP 自研期间，生产继续使用 Maintop，自研 RIP 并行测试
5. **长期商业化潜力**：一旦成熟，ShipSage RIP 可以作为 SaaS 对外输出，成为独立产品线
