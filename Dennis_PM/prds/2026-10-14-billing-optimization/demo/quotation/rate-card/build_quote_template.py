# -*- coding: utf-8 -*-
"""
按销售报价模板《2025仓盛海外仓服务报价表-S1》结构，生成客户报价导出文件样例（中文 / 英文各一份）。

样例：客户 Beta Trading，报价日期 2026-11-09（导出日期 2026-11-11）。2026-11-18 PM 决定取消"客户报价版本"：报价单按"客户 + 所选日期"实时合成，
文件名、表头都用日期，不再有"某某版"。
做法：以模板本身为底（版式、合并单元格、字体 / 填充 / 边框、列宽、超链接全部沿用），在其上做本需求的改动：
  1. 目录：补「报价更新及客户须知」一行，右上角显示客户、报价日期、导出日期；修正模板失效的链接。
  2. 报价更新及客户须知（模板原名「版本更新内容及客户须知」，取消客户报价版本后改名）：模板的版本表改为 报价日期 / 导出日期 / 客户；
     新增"近期报价更新"（报价日期前 90 天；列同 OMS 报价更新记录：生效时间、更新内容、更新说明，更新说明原样英文）；客户须知照模板。
     报价单第 2 页只有"近期报价更新"一种（2026-11-18 取消时间段导出报价单；时间段改为在 OMS 报价更新记录页签导出记录）。导出语言跟随界面语言。
  3. 每个渠道产品页（费用组，客户界面叫"渠道产品"）：在"其他附加费项目"上方增加一行：承运商多于一个时"承运商：…（每票由系统按成本选择）"，
     并指向 Zone Chart / DAS 页中这些承运商的列；冻结窗格统一为表头。
     样例调价：SG Ground 运费 ×1.059（Zone 8 / 70 lb 一格 ×1.082）；库内费用 单箱卸货超重费 $1/箱 → $1.5/箱。
  4. Zone Chart、DAS&DAS-E Zip code：列头用承运商（2026-11-19 PM 决定：不起分区表 / 偏远清单名称；一张表由多个承运商共用时写在一起，如 USPS、UPS），
     表头上方加两行说明：第 1 行"分区、偏远邮编按 {所选日期} 的数据"（样例 = 2026-11-09），第 2 行分列说明。分区、偏远的变化不进"近期报价更新"。
     Zone Chart：沿用模板数据，列头改为承运商（UPS、Amazon Shipping / USPS、UPS / FedEx / DHL / OnTrac）。
     DAS&DAS-E Zip code：按系统真实偏远清单重建（UPS、Amazon Shipping、FedEx、OnTrac 各一组列，每组 偏远 / 超偏远 / 最偏远），
     数据为 das_lists.json（生产只读 2026-11-17 导出，脚本 d:/code/tmp/qt/terms_demo/das_lists.cjs）。
  5. 不含试算器。英文版：全部文字与表名翻译，数字不变。

用法：python -I build_quote_template.py [模板.xlsx] [输出目录] [--log=日志.txt]
      缺省模板为 ../../../2025仓盛海外仓服务报价表-S1 2024.12.30.xlsx，缺省输出到脚本所在目录。
依赖：openpyxl（含 Pillow 时保留目录页 Logo）。
"""
import copy
import datetime
import json
import math
import os
import re
import sys
from decimal import Decimal, ROUND_HALF_UP

from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.hyperlink import Hyperlink

# 模板原文 → 英文（键为模板单元格原文，逐字匹配；None 表示由主流程整体重写）
TR = {
    '页面':
        'Sheet',
    '仓库代码':
        'Warehouse Code',
    '方位':
        'Region',
    '中文名称':
        'Warehouse Name',
    '库内费用':
        'Warehouse Fees',
    '使用服务前请务必阅读':
        'Please read before using our services',
    '美西北加':
        'US West - Northern California',
    '旧金山1号仓':
        'San Francisco Warehouse 1',
    '增值服务':
        'Value-Added Services',
    '美西南加':
        'US West - Southern California',
    '洛杉矶1号仓':
        'Los Angeles Warehouse 1',
    '适用计费重范围  1盎司~70磅\n适用仓库 SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Billable weight range: 1 oz - 70 lb\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '洛杉矶2号仓':
        'Los Angeles Warehouse 2',
    '适用计费重范围  1磅~150磅(此报价适用于一件代发类型)\n适用仓库 SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Billable weight range: 1 lb - 150 lb (this rate applies to dropship orders)\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '洛杉矶3号仓':
        'Los Angeles Warehouse 3',
    '适用计费重范围  1磅~50磅(此报价适用于一件代发类型)\n适用仓库 SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Billable weight range: 1 lb - 50 lb (this rate applies to dropship orders)\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '美东宾州':
        'US East - Pennsylvania',
    '阿伦敦1号仓':
        'Allentown Warehouse 1',
    '转运 退件FedEx':
        'Transfer & Return FedEx',
    '适用计费重范围  1磅~150磅(此报价适用于Transfer or Return类型)\n适用仓库 SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Billable weight range: 1 lb - 150 lb (this rate applies to Transfer or Return orders)\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '美中伊州':
        'US Central - Illinois',
    '芝加哥1号仓':
        'Chicago Warehouse 1',
    '转运UPS Ground':
        'Transfer UPS Ground',
    '适用计费重范围  1磅~150磅(此报价适用于Transfer类型)\n适用仓库 SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Billable weight range: 1 lb - 150 lb (this rate applies to Transfer orders)\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '美中德州':
        'US Central - Texas',
    '休斯顿1号仓':
        'Houston Warehouse 1',
    '分区表':
        'Zone chart',
    '休斯顿2号仓':
        'Houston Warehouse 2',
    '偏远地址zip code':
        'DAS ZIP codes',
    '美南萨瓦纳':
        'US South - Savannah',
    '萨瓦纳1号仓':
        'Savannah Warehouse 1',
    '仓盛库内赔偿标准':
        'Warehouse Claims Policy',
    '承运人赔偿标准':
        'Carrier Claims Policy',
    '违禁品':
        'Prohibited Items',
    '点击返回目录':
        'Back to Contents',
    '版本':
        'Version',
    '发布日期':
        'Release Date',
    '生效日期':
        'Effective Date',
    '客户须知：':
        'Customer Notice:',
    '所有费用客户须预先充值，系统根据实际发生费用进行扣费。':
        'All fees must be prepaid by the customer; the system deducts charges based on the fees actually incurred.',
    'Shipsage及其关联公司只允许作为收货Notify party，不允许任何客户把美仓作为consignee或进口商。':
        'ShipSage and its affiliates may act only as the Notify Party for receiving; no customer may designate the US warehouse as the consignee or importer.',
    '为确保货物能按时正常出运，所有交付给美仓的商品都要正确的包装和贴标，请在出运前下载并张贴标签和箱唛。':
        'To ensure goods ship on time, all goods delivered to the US warehouse must be properly packed and labeled. Please download and affix the labels and carton marks before shipping.',
    '带电货物需提前向Shipsage申请，自仓库发出只能发陆运渠道，且入仓前必须提供对应货物的SDS报告，并承担产品责任的风险和相应的附加费。':
        'Goods containing batteries require prior application to ShipSage and can only ship from the warehouse via ground services. The SDS report for the goods must be provided before inbound, and the customer bears the product liability risk and the applicable surcharges.',
    '为了提高入库上架效率，请客户不要安排混装。':
        'To improve receiving and putaway efficiency, please do not send mixed cartons.',
    '如果因为客户自身产品不合规定，导致任何额外费用，须由客户自身承担费用，美仓保留追责权利。':
        "Any additional costs arising from the customer's products failing to meet requirements shall be borne by the customer; the US warehouse reserves the right to pursue liability.",
    '亚马逊仓库要求：每箱货物必须粘贴两张以上的亚马逊入仓识别标签；单件货物重量限制50lbs以内；如单件超过50lbs，请按照亚马逊仓库规定粘贴Team Lift标签，如果超过100lbs，必须黏贴Mech Lift标签，具体请参照入库标准文件。':
        'Amazon warehouse requirements: each carton must bear at least two Amazon inbound identification labels; single-item weight is limited to 50 lbs; if a single item exceeds 50 lbs, affix a Team Lift label per Amazon warehouse rules, and if it exceeds 100 lbs, a Mech Lift label is required. Please refer to the inbound standards document for details.',
    '不接受仿牌、粉末、药品、易燃易爆、古董、货币及无授权品牌产品等中国大陆及香港禁止出口及航空公司、船公司禁运物品和美国本地禁售物品；如有隐瞒，我司有权作扣货处理或通过法律途径解决，禁运标准见《违禁品》。':
        'We do not accept counterfeit goods, powders, medicines, flammable or explosive items, antiques, currency, unauthorized branded products, or other items prohibited from export by Mainland China and Hong Kong, prohibited by airlines and shipping lines, or prohibited for sale in the US. In case of concealment, we reserve the right to detain the goods or seek legal remedies. See “Prohibited Items” for the restriction standards.',
    '尾程快递运输高价值货物请客户自行购买保险。':
        'Customers are advised to purchase their own insurance for high-value goods shipped by last-mile express.',
    '如亚马逊仓库因货物包装或标签原因，产生拒收或退件问题，或因申报品名、品牌、数量与实际不符，我司配合协商处理但不承担任何赔偿责任。':
        'If an Amazon warehouse refuses or returns goods due to packaging or labeling issues, or because the declared product name, brand or quantity does not match the actual goods, we will assist in negotiations but assume no liability for compensation.',
    '美国海关认定货物是品牌货物，或者如蓝牙BQB、HDMI、FDA、FCC、Lacey Act、DOT、CPSIA、DOE、CEC（不限于以上列举）等等认证的问题，或者货物属于当地反倾销货物或不符合美国进口要求的货物，发件人应于发货前提供相应授权书或认证报告，如未提供导致货物扣关甚至退运而产生的，所有责任和相关费用将由发件人承担。':
        'If US Customs determines that the goods are branded goods, or there are certification issues such as Bluetooth BQB, HDMI, FDA, FCC, Lacey Act, DOT, CPSIA, DOE, CEC (not limited to the above), or the goods are subject to local anti-dumping measures or do not meet US import requirements, the shipper shall provide the relevant authorization letters or certification reports before shipment. If they are not provided and the goods are detained or even returned as a result, all liabilities and related costs shall be borne by the shipper.',
    '美国海关已经对所有电商产品的进口商进行调查，追溯5年以内从事电商进口的记录核实所有进口申报有无虚假，低报价格以及不法的偷税漏税问题。\xa0凡是进口的关税税率必须以最终报关时海关判定的税率以及真实的在美销售的价格申报，否则进口商及相关公司将被十倍以上的罚款，严重的将会承担法律责任。':
        'US Customs has been investigating importers of all e-commerce products, reviewing e-commerce import records for the past 5 years to verify whether any import declarations were false, undervalued, or involved illegal tax evasion. All imports must be declared at the duty rate finally determined by Customs at clearance and at the true US selling price; otherwise, the importer and related companies may be fined ten times or more, and serious cases will bear legal liability.',
    '存放在美仓仓库内货物必须是安全稳定的，禁止一切易燃易爆物品，和侵权违规产品；另美仓仓库是常温仓，如客户货物是需要有温度要求的，则不适合存放在美仓库内。':
        'Goods stored in the US warehouse must be safe and stable; all flammable and explosive items and infringing or non-compliant products are prohibited. The US warehouse is an ambient-temperature facility and is not suitable for goods with temperature requirements.',
    '此报价中运费的报价是基于UPS，FedEx以及USPS 等实时的公布价，如渠道供应商变更公布价，则根据合同中约定的折扣来收取费用，如高峰附加费变动，本报价亦会更新调整。':
        'Shipping rates in this quote are based on the real-time published rates of UPS, FedEx, USPS, etc. If a carrier changes its published rates, charges will be based on the discount agreed in the contract; if peak surcharges change, this quote will be updated accordingly.',
    '费用补收：因卖家的产品属性或包装问题产生库内费用以及尾程渠道服务商的额外费用，仓盛将向卖家补收对应订单相应费用。\n包含但不限于：运输费、渠道附加费、运费复核费、退件费用、操作费等。\n费用补收规则：尾程渠道费用将根据尾程渠道报价或者服务商账单补收。库内费用（例：操作费）将随尾程渠道相应订单数据补收。':
        "Fee recovery: if warehouse fees or additional last-mile carrier charges arise from the seller's product attributes or packaging, ShipSage will recover the corresponding fees for the affected orders from the seller.\nIncluding but not limited to: shipping charges, carrier surcharges, shipping charge correction audit fees, return fees, handling fees, etc.\nRecovery rules: last-mile carrier charges will be recovered based on the last-mile rates or the carrier's bill. Warehouse fees (e.g., handling fees) will be recovered together with the corresponding last-mile order data.",
    '海外仓截单时间：服务时间为仓库当地工作日。当地仓库时间上午12:00。当地仓库当日优先处理截单时间前同步到海外仓的订单，超过截单时间提交的订单，当地仓库或将于次日进行处理。':
        'Order cut-off time: service hours are local warehouse business days. The cut-off is 12:00 noon local warehouse time. Orders synced to the warehouse before the cut-off are prioritized for same-day processing; orders submitted after the cut-off may be processed the next day.',
    '入库和出库参考时效：\n入库时效：服务时间为仓库当地工作日。从签收次工作日起算，海运铁运整柜3个工作日内，散货及空运快递2-3个工作日内，完成收货上架（退件除外）。\n出库时效：服务时间为仓库当地工作日。每日截单时间为当地中午12点，截单时间内内审核的标准订单和仓配分离订单当日打包出库。(自提订单及额外操作增值服务订单除外）。\n如遇旺季（10-12月）入库时效和出库时效将会延迟。':
        'Reference inbound and outbound lead times:\nInbound: service hours are local warehouse business days. Counted from the business day after delivery sign-off, receiving and putaway are completed within 3 business days for full ocean/rail containers and within 2-3 business days for loose cargo, air and express shipments (returns excluded).\nOutbound: service hours are local warehouse business days. The daily cut-off is 12:00 noon local time; standard orders and fulfillment-only orders approved before the cut-off are packed and shipped the same day (excluding pickup orders and orders with additional value-added operations).\nDuring peak season (October-December), inbound and outbound lead times will be extended.',
    '仓配分离订单（未使用仓盛运输服务的订单）服务说明：\n1）本服务只提供贴物流面单，如需贴其他标签、面单请单独咨询业务代表。\n2）购买面单以及下单时，请务必选择与仓配分离订单现有特定物流产品一致的物流渠道，如因选择渠道不一致导致的交运错误以及其他问题，后果需自行承担。\n3）本服务内所有订单尾程物流均不提供代客索赔服务。\n4）Wayfair订单支持LTL发货，但需卖家自己预约取件，具体业务请单独咨询业务代表。\n5）仓配分离订单仅限使用平台面单，须保证面单发货地址与实际发货仓库一致。':
        'Fulfillment-only orders (orders not using ShipSage shipping services) service notes:\n1) This service only includes applying the shipping label; for other labels, please consult your account representative.\n2) When purchasing labels and placing orders, be sure to select the carrier service that matches the designated logistics product for fulfillment-only orders; you bear the consequences of any tendering errors or other issues caused by a mismatched service.\n3) No claims service is provided for last-mile shipments under this service.\n4) Wayfair orders support LTL shipping, but the seller must schedule the pickup; please consult your account representative for details.\n5) Fulfillment-only orders may only use platform labels, and the ship-from address on the label must match the actual shipping warehouse.',
    '服务类型':
        'Service Type',
    '服务项':
        'Service Item',
    '服务项细项':
        'Item Detail',
    '费用':
        'Fee',
    '规则说明：':
        'Rules:',
    '常规入库':
        'Standard Receiving',
    '卸货费\n(按照来货类型计费)':
        'Unloading Fee\n(by inbound type)',
    '整柜入库':
        'Full Container',
    '20尺柜卸货费':
        "20' Container Unloading",
    '该费用适用于 按照来货类型计费\n>计费样例:\n40尺整柜入库，一柜800箱，其中200箱重量为55磅，共15种SKU；\n整柜卸货费为400 USD，单箱卸货超重费为200 USD，SKU种类附加费为5种*$5/SKU种类=$25；\n则入库费为 400+200*1+5*5=625（USD）\n>计费样例:\n托盘入库，CBM为10CBM，共计20个SKU，卸货费为10*7.5=75 USD，SKU种类附加费为10种*$5/SKU种类=$50；\n则入库费为75+50=125（USD）\n\n该费用适用于ASN只存在<=5 LB  SKU的入库情况，按件计费\n(当ASN为散货来货 且ASN中都是≤ 5lb的SKU时，可选择按件计费，也可选择按来货类型箱/托计费。此逻辑按客户维度配置。)\n>计费样例:\n产品1000件，15种SKU类型。\n卸货费为1000*0.1=100USD，SKU种类附加费为5种*$5/SKU种类=$25；\n则入库费为100+25=125（USD）\n>计费样例:\n2个托盘入库，产品100件。\n卸货费为100*0.1=10 USD，\n则入库费为10（USD）':
        None,
    '40尺柜卸货费':
        "40' Container Unloading",
    '45尺柜卸货费':
        "45' Container Unloading",
    '53尺柜卸货费':
        "53' Container Unloading",
    '散托入库':
        'Loose Pallets',
    '散托卸货费':
        'Pallet Unloading',
    '散箱入库':
        'Loose Cartons',
    '散箱卸货费':
        'Carton Unloading',
    '$2/箱':
        '$2/carton',
    '卸货费（按件计费，可选）\n(ASN中只存在<=5 LB的SKU 且来货类型为散货)':
        'Unloading Fee (per unit, optional)\n(ASN contains only SKUs <= 5 LB and the inbound type is loose cargo)',
    '入库附加费':
        'Receiving Surcharges',
    '单箱卸货超重费（箱超重附加费）':
        'Overweight Carton Unloading Fee (Overweight Carton Surcharge)',
    '适用于所有来货类型':
        'Applies to all inbound types',
    '单箱超过50磅，加收$1/箱':
        '$1/carton for each carton over 50 lb',
    'SKU 种类附加费 (大于10种)':
        'SKU Variety Surcharge (more than 10 SKUs)',
    '每票ASN中，SKU大于10种，超出的种类数量，加收$5/SKU种类':
        'For each ASN with more than 10 SKUs, $5 per additional SKU',
    '上架和增值服务费':
        'Putaway & Value-Added Service Fees',
    '入库处理费':
        'Receiving Handling Fee',
    '免收取单件的入库处理费/上架费':
        'Per-unit receiving handling / putaway fee waived',
    '入库上架异常增值服务费':
        'Receiving & Putaway Exception Service Fees',
    '见增值服务':
        'See Value-Added Services',
    '退仓处理费':
        'Return Handling Fee',
    '海外仓退仓入库服务':
        'Returns Receiving Service',
    '自Shipsage发出退回仓库/买家退件':
        'Returned to warehouse after shipping from ShipSage / buyer returns',
    '$2/箱+$0.5/件':
        '$2/carton + $0.5/unit',
    '包括但不限于涉及到顾客退货，地址错误退回，拒收等原因导致不能妥投的包裹，费用已包含接收费用，辨别包裹label信息，检查外包装（贴标费另算）':
        'Including but not limited to parcels that cannot be delivered due to customer returns, return to sender for address errors, refusals, etc. The fee covers receiving, identifying the parcel label information and inspecting the outer packaging (labeling charged separately).',
    '其他三方仓库退仓':
        'Returns from other third-party warehouses',
    '$2/箱+$1/件':
        '$2/carton + $1/unit',
    'FBA 退仓':
        'FBA removals',
    '$3/箱+$0.75/件':
        '$3/carton + $0.75/unit',
    '单箱卸货超重费':
        'Overweight Carton Unloading Fee',
    '单箱超过50磅的加收超重费':
        'Overweight fee for each carton over 50 lb',
    'SKU 种类附加费 （大于10种）':
        'SKU Variety Surcharge (more than 10 SKUs)',
    '超出的种类数量，加收$5/SKU种类':
        '$5 per additional SKU',
    'SKU种类超过10种的，超出的每种SKU加收附加费':
        'For more than 10 SKUs, a surcharge applies to each additional SKU',
    '计费重量段':
        'Billable Weight Tier',
    '订单处理费':
        'Order Handling Fee',
    '1. 计费重处于不同分段收费标准不同， 订单计费重计算方法：如实重大于体积重，计费重则为实重；如体积重大于实重，计费重则为体积重，体积重(磅)＝长×宽×高(英寸)/260 ；（一件代发或自提订单类型按照shipment收费）\n2. 订单处理费统一在出库时收取；\n3. 超SKU分拣费：针对一票多件的一件代发类型shipment，按照总重对应的计费重量段收取订单处理费，SKU种类超过2种的，超出的SKU种类加收$0.2/SKU种类；\n4. Dropship附加费：适用于Wayfair，Homedepot，Aamazon DF，Chewy等订单，即未使用shipsage渠道发货的仓配分离订单（已含shipping label贴标费，其他标签费用另计），在订单处理费基础上加收Dropship附加费；计费重为体积重和实重取大值。\n5. 转仓附加费：适用于FBA，Walmart等转运订单，即未使用shipsage渠道发货的转运订单，在订单处理费的基础上加收$1/unit操作费（不含贴标费）。':
        '1. Fees vary by billable weight tier. Order billable weight: if the actual weight exceeds the dimensional weight, the billable weight is the actual weight; if the dimensional weight exceeds the actual weight, the billable weight is the dimensional weight. Dimensional weight (lb) = L × W × H (in) / 260. (Dropship and pickup orders are charged per shipment.)\n2. Order handling fees are charged at outbound.\n3. Extra SKU picking fee: for multi-unit dropship shipments, the order handling fee is charged by the billable weight tier of the total weight; for more than 2 SKUs, an additional $0.2 per extra SKU applies.\n4. Dropship surcharge: applies to Wayfair, Home Depot, Amazon DF, Chewy and similar orders, i.e., fulfillment-only orders not shipped via ShipSage services (shipping label application included; other labels charged separately). A dropship surcharge is added to the order handling fee; the billable weight is the greater of dimensional and actual weight.\n5. Transfer surcharge: applies to FBA, Walmart and similar transfer orders not shipped via ShipSage services; an additional $1/unit handling fee is added to the order handling fee (labeling not included).',
    'Dropship附加费':
        'Dropship Surcharge',
    '托盘费':
        'Pallet Fees',
    '如有则收取':
        'Charged if applicable',
    '打托服务':
        'Palletizing',
    '$19.5/托':
        '$19.5/pallet',
    '托盘出库':
        'Pallet Outbound',
    '$6.5/托':
        '$6.5/pallet',
    'SFP服务费':
        'SFP Service Fee',
    'SFP订单加收费用':
        'Additional fee for SFP orders',
    '入仓天数':
        'Days in Storage',
    '对应时间段单位价格':
        'Unit Price for the Period',
    '美南美中仓储费\n(SG-IAH1,SG-IAH2,SG-MDW1,SG-SAV1)':
        'US South & Central Storage Fees\n(SG-IAH1,SG-IAH2,SG-MDW1,SG-SAV1)',
    '1. 单位：立方米/每天, 按天收取每立方米的仓租,以单位库存的尺寸计算体积； \n2. 每日最小收费金额$0.01。':
        '1. Unit: per cubic meter per day; storage is charged daily per cubic meter, with volume calculated from the dimensions of each unit in stock;\n2. Minimum daily charge: $0.01.',
    '美西仓储费\n(SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3)':
        'US West Storage Fees\n(SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3)',
    '美东仓储费\n(SG-ABE1)':
        'US East Storage Fees\n(SG-ABE1)',
    '单位价格':
        'Unit Price',
    '通用增值服务':
        'General Value-Added Services',
    '贴标服务':
        'Labeling',
    '$0.5/标签':
        '$0.5/label',
    '打印标签、并新增贴标或覆盖原有标签（撕掉原有标签，或非常规打印覆盖原有标签的操作单询价格，产品下架的订单处理费另计）':
        'Print labels and apply new labels or cover existing ones (removing existing labels, or non-standard printing to cover existing labels, is quoted on request; the order handling fee for picking the products is charged separately)',
    '工时费':
        'Labor',
    '$40/人/小时':
        '$40/person/hour',
    '周一到周五加班按照1.5倍收费，周末和节假日加班按照2.0倍收费。\n需要加急操作的按加班工时费收费。':
        'Overtime Monday to Friday is charged at 1.5x; weekends and holidays at 2.0x.\nRush operations are charged at overtime labor rates.',
    '库内销毁费':
        'In-Warehouse Disposal',
    '实重$0.5/kg（大于20CBM单询）':
        '$0.5/kg actual weight (over 20 CBM quoted on request)',
    '产品下架的订单处理费另计；\n带电，金属制品及其他特殊属性产品价格单询。':
        'The order handling fee for picking the products is charged separately;\nproducts containing batteries, metal products and other special products are quoted on request.',
    '拍照':
        'Photos',
    '$0.5/张':
        '$0.5/photo',
    '普通手机拍照，如有特殊画质要求，另行报价':
        'Standard mobile phone photos; special image quality requirements are quoted separately',
    '复尺':
        'Re-measurement',
    '仓库随机抽取一件库存，下架复核尺寸(测量标准为：商品的长/宽/高最高点)和重量，并拍照，含费用修正。':
        'The warehouse randomly picks one unit from inventory to re-check its dimensions (measured at the highest points of length/width/height) and weight, takes photos, and corrects the fees.',
    'SKU 重量尺寸录入有误':
        'Incorrect SKU Weight/Dimensions',
    'SKU 重量尺寸录入有误，需修正系统计费的。':
        'SKU weight/dimensions were entered incorrectly and system billing needs to be corrected.',
    '换箱':
        'Repacking',
    '单询，按实际情况':
        'Quoted on request, based on the actual situation',
    '提供库内标准包装物料，如卖家需特定纸箱或自行提供纸箱，请联系客服人员沟通。':
        'Standard in-warehouse packing materials are provided; if the seller requires specific cartons or supplies their own, please contact customer service.',
    '打包费':
        'Packing Fee',
    '$0.5/快递袋， $1/箱':
        '$0.5/poly mailer, $1/carton',
    '一件代发订单用客户自备包材':
        'For dropship orders using customer-supplied packing materials',
    '库存盘点':
        'Inventory Count',
    '$0.2/件':
        '$0.2/unit',
    '根据卖家提供需清点库存数量商品(不接受指定批次)，仓库下架清点，并反馈清点数据。如清点结果与系统数据不一致，以最新清点结果为准更新系统数据。(下架订单处理费另算）':
        'The warehouse picks and counts the items specified by the seller (specific batches not accepted) and reports the results. If the count differs from the system data, the system data will be updated based on the latest count. (Order handling fee for picking charged separately)',
    '尾程订单拦截或改派/订单异常处理费':
        'Last-Mile Order Intercept or Redirect / Order Exception Handling',
    '$2/单':
        '$2/order',
    '该服务仅限具有订单拦截或改派服务的尾程派送服务商，具体请咨询客服人员。包裹申请拦截或改派即收取人工处理费，渠道拦截费用另算。':
        'This service is limited to last-mile carriers that offer intercept or redirect services; please consult customer service for details. A manual handling fee is charged once an intercept or redirect is requested; carrier intercept charges are billed separately.',
    '库内订单拦截':
        'In-Warehouse Order Intercept',
    '两倍原订单操作费，最低收费$5/单':
        'Twice the original order handling fee, minimum $5/order',
    '仓库库内拦截已下架但未交运的订单，并重新上架( 无法保证百分百拦截成功，如拦截失败不加收费用)。':
        'The warehouse intercepts orders that have been picked but not yet tendered and puts the items back on the shelf (100% interception is not guaranteed; no fee is charged if interception fails).',
    '退件面单打单服务费':
        'Return Label Printing Fee',
    '$1/包裹':
        '$1/package',
    '手动打单，提供退到仓盛仓库的退件面单':
        'Manual label creation; provides a return label to a ShipSage warehouse',
    '滞仓费':
        'Holding Fee',
    '$10/CBM/天':
        '$10/CBM/day',
    '已经下架的产品，因客户原因一直无法完结的情况下，超过仓库反馈7个工作日，每天收取滞仓费，最低收费$5。':
        "For picked products that cannot be completed due to customer reasons, a daily holding fee is charged once 7 business days have passed since the warehouse's notification; minimum charge $5.",
    '拆托费':
        'Depalletizing Fee',
    '$15/托':
        '$15/pallet',
    '已经打托货物，需要拆托，并且安排上架':
        'Breaking down palletized goods and arranging putaway',
    '序列号扫描费（Serial Number Scanning）':
        'Serial Number Scanning Fee',
    '$0.5/件':
        '$0.5/unit',
    '订单出库之前要求扫描SN码的额外扫描服务':
        'Additional scanning service for SN codes required before order outbound',
    '入库异常增值服务':
        'Receiving Exception Services',
    '预约':
        'Appointment',
    '未及时预约送仓':
        'No timely delivery appointment',
    '$300/海柜':
        '$300/container',
    '整柜未及时预约送仓，如果成功安排卸柜则收取费用，但无法保证入库时效，如拒收则不收取费用。':
        'For full containers delivered without a timely appointment, the fee is charged if unloading is successfully arranged, but the receiving lead time is not guaranteed; no fee if the delivery is refused.',
    '$24/托盘':
        '$24/pallet',
    '散托卡派（LTL）未及时预约送仓，如果成功安排卸货则收取费用，但无法保证入库时效，如拒收则不收取费用。':
        'For LTL pallet deliveries without a timely appointment, the fee is charged if unloading is successfully arranged, but the receiving lead time is not guaranteed; no fee if the delivery is refused.',
    '未提前通知仓库取消预约，更改派送时间':
        'Appointment cancelled or delivery time changed without prior notice to the warehouse',
    '$200/ASN 或$24/托盘':
        '$200/ASN or $24/pallet',
    '卖家取消原约定送仓时间，或单方更改派送时间，并未提前通知仓库此情况。':
        'The seller cancels the agreed delivery time or unilaterally changes the delivery time without notifying the warehouse in advance.',
    '送货迟到':
        'Late delivery',
    '不另收费，不保证入库时效':
        'No additional fee; receiving lead time not guaranteed',
    '以仓库签收单时间为准，柜子在预约时间2小时后到达仓库，按海柜送仓迟到处理。仓库根据实际情况是否安排卸柜，如果仓库可以安排卸柜，但不保证入库时效，如果无法安排卸柜则拒收。':
        'Based on the time on the warehouse receiving slip, a container arriving more than 2 hours after the appointment time is treated as a late container delivery. The warehouse decides whether to unload based on actual conditions; if unloading can be arranged, the receiving lead time is not guaranteed; if not, the delivery will be refused.',
    'ASN预报不准、信息不足':
        'Inaccurate or insufficient ASN information',
    '未及时确认未申报的无主货物':
        'Undeclared, unclaimed goods not confirmed in time',
    '$20/次':
        '$20/occurrence',
    '仓库实际收到的货物无法入库，卖家没有在系统上提前创建SKU信息。仓库暂存并反馈，卖家在仓库反馈的7个工作日内补录SKU信息。超过30个工作日视为无主货物做销毁处理。':
        'Goods received by the warehouse cannot be received into inventory because the seller did not create the SKU information in the system in advance. The warehouse holds the goods and notifies the seller, who must add the SKU information within 7 business days of notification. Goods held for more than 30 business days are deemed unclaimed and will be disposed of.',
    'ASN信息错误':
        'Incorrect ASN information',
    '未提供正确来货信息, 预报来货类型与实际到货不一致，预报来货packing list信息有误等ASN信息错误。如预报来说是散箱，实际送货是托盘，则将收取相应费用。':
        'Incorrect ASN information, such as failing to provide correct inbound information, a declared inbound type that does not match the actual arrival, or an incorrect packing list. For example, if loose cartons were declared but pallets were delivered, the corresponding fee will be charged.',
    'ASN预报数量差异':
        'ASN quantity discrepancy',
    '仓库实际收货数量与ASN预报货量不一致，超出/少于预报货量按每箱收取费用。':
        'If the quantity actually received differs from the ASN, a fee is charged per carton over or under the declared quantity.',
    '入库上架异常增值服务':
        'Receiving & Putaway Exception Services',
    '入库上架整理':
        'Receiving & Putaway Sorting',
    '混箱分拣费':
        'Mixed Carton Sorting',
    '已做物理隔离：$5/SKU\n未做物理隔离：$40/人/小时或$1/件':
        'Physically separated: $5/SKU\nNot physically separated: $40/person/hour or $1/unit',
    '入仓一箱多个SKU混装的且未做物理隔离，按工时或$1/件收取理货费用。\n已做物理隔离的，按照$5/SKU加收。':
        'For cartons containing multiple SKUs without physical separation, a sorting fee is charged by labor hours or $1/unit.\nIf physically separated, $5/SKU applies.',
    '混托分拣费':
        'Mixed Pallet Sorting',
    '按实际处理工时收费':
        'Charged by actual labor hours',
    '若单托盘上包含过多SKU，增加了仓库的分拣复杂度和处理时长，仓库将根据实际处理工时，收取额外的分拣费用。':
        'If a single pallet contains too many SKUs, increasing sorting complexity and handling time, the warehouse will charge an additional sorting fee based on actual labor hours.',
    '可辨认的 SKU 标签模糊':
        'Blurry but identifiable SKU labels',
    '仓库入库过程中发现用于识别SKU标签条码，因磨损，打印问题，标签类型等原因无法扫描（贴标费另计）。':
        'SKU label barcodes found during receiving cannot be scanned due to wear, printing issues, label type, etc. (labeling charged separately).',
    '来货无产品标签或贴错标':
        'Missing or incorrect product labels',
    '没有产品标签或条码扫描结果与实际SKU码不符，需仓库清点识别，按仓库实际处理工时收费，$40/人/小时，最低收费$2/件（贴标费另计）。':
        'Missing product labels, or barcode scans that do not match the actual SKU, require warehouse counting and identification, charged by actual labor hours at $40/person/hour, minimum $2/unit (labeling charged separately).',
    '来货无箱唛':
        'Missing carton marks',
    '未按仓盛来货规范贴箱唛，按实际处理工时收费，$40/人/小时，最低收费$20/ASN。':
        'Carton marks not applied per ShipSage inbound standards; charged by actual labor hours at $40/person/hour, minimum $20/ASN.',
    '产品预包装封口不牢固':
        'Insecure product packaging seal',
    '$1/件':
        '$1/unit',
    '产品预包装的封口松动、容易松开或产品预包装未封口时，仓库用透明胶带加固封口。':
        'When product packaging seals are loose, easily opened or unsealed, the warehouse reinforces them with clear tape.',
    '袋装单件预包装不规范':
        'Non-compliant poly-bag single-unit packaging',
    '仓库入库过程中，发现物流袋装单件包装异常（无包装/透明包装），将加套物流袋，如原物流袋包装损坏，将原物流袋取下，重新加套物流袋（含包装袋材料)。':
        'If poly-bagged single units are found during receiving with abnormal packaging (no packaging/transparent packaging), they will be placed in a new poly mailer; if the original mailer is damaged, it will be removed and replaced (bag material included).',
    '箱装单件预包装不规范':
        'Non-compliant carton single-unit packaging',
    '仓库入库过程中，发现纸箱装单件包装异常，需用仓库包材换箱重新包装(箱子包材费另算)。如需检查拍照，贴标等额外操作的费用另算。':
        'If carton-packed single units are found during receiving with abnormal packaging, they will be repacked with warehouse packing materials (carton material charged separately). Additional operations such as inspection photos or labeling are charged separately.',
    '※※※ 其他异常造成仓库工作量增加，及需要仓库提供特殊操作的，具体收费将根据实际情况确定。':
        '※※※ For other exceptions that increase warehouse workload or require special warehouse operations, fees will be determined based on the actual circumstances.',
    'SG Parcel\n适用仓库： SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'SG Parcel\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '重量-英制':
        'Weight (imperial)',
    '重量-公斤 (仅作参考)':
        'Weight - kg (reference only)',
    '参考时效：2~5个工作日':
        'Reference transit time: 2-5 business days',
    '其他附加费项目':
        'Other Surcharges',
    '收费标准':
        'Rate',
    '（一）尺寸重量限制':
        '(1) Size and Weight Limits',
    '1. 最大实重为70磅':
        '1. Maximum actual weight: 70 lb',
    '超过限制不可发（如超限制发货，将按照物流商实时费用调整账单）':
        "Not accepted if the limits are exceeded (if shipped over the limits, the bill will be adjusted per the carrier's actual charges)",
    '2. 最长边+（宽+高）*2 ≤ 108英寸':
        '2. Longest side + (W + H)*2 ≤ 108 in',
    '3. 最小尺寸限制：6*4*0.5英寸':
        '3. Minimum size: 6*4*0.5 in',
    '自带物流包装，须有6*4英寸的可供粘贴面单的区域，否则将另行用快递袋/纸箱包装，会产生包装费用，由此可能导致增加的运费，由客户承担。':
        'Items in their own shipping packaging must have a 6*4 in area for the label; otherwise they will be repacked in a poly mailer/carton, incurring packing fees, and any resulting increase in shipping charges will be borne by the customer.',
    '（二）计费重':
        '(2) Billable Weight',
    '体积<=1728立方英寸，计费重为实重；\n体积>1728立方英寸，计费重根据实重和体积重取大值，\n体积重(lb)=长*宽*高(in)/166（公制单位参考：体积重(kg)=长*宽*高(cm)/6000）':
        'Volume <= 1728 cu in: billable weight is the actual weight;\nVolume > 1728 cu in: billable weight is the greater of actual and dimensional weight,\nDimensional weight (lb) = L*W*H (in)/166 (metric reference: dimensional weight (kg) = L*W*H (cm)/6000)',
    '体积<=1728立方英寸，计费重为实重；\n体积>1728立方英寸，计费重根据实重和体积重取大值，\n体积重(lb)=长*宽*高(in)/139（公制单位参考：体积重(kg)=长*宽*高(cm)/5000）':
        'Volume <= 1728 cu in: billable weight is the actual weight;\nVolume > 1728 cu in: billable weight is the greater of actual and dimensional weight,\nDimensional weight (lb) = L*W*H (in)/139 (metric reference: dimensional weight (kg) = L*W*H (cm)/5000)',
    '（三）Nonstandard Fees':
        '(3) Nonstandard Fees',
    '1. 最长边>22英寸，且≤30英寸':
        '1. Longest side > 22 in and ≤ 30 in',
    '2. 最长边>30英寸':
        '2. Longest side > 30 in',
    '3. 体积>3456立方英寸（2立方英尺）':
        '3. Volume > 3456 cu in (2 cu ft)',
    '（四）离岛附加费(发往AK,HI,PR,VI等离岛地区额外加收）':
        '(4) Non-contiguous surcharge (additional charge for AK, HI, PR, VI and other non-contiguous areas)',
    '（五）Dimension-Noncompliance Fee 尺寸不合规费':
        '(5) Dimension-Noncompliance Fee',
    '实际尺寸和预报不符，收取尺寸不合规费$1.5/包裹\n(特别是复核后最长边超过22英寸或体积超过1728立方英寸，但预报未超尺寸的情况会收取)':
        'If the actual dimensions differ from those declared, a dimension-noncompliance fee of $1.5/package applies\n(in particular when, after audit, the longest side exceeds 22 in or the volume exceeds 1728 cu in but the declared dimensions did not)',
    '（六）高峰附加费':
        '(6) Peak Surcharge',
    '计费重（lbs)':
        'Billable weight (lbs)',
    '（七）服务商在运输过程中产生的其他费用':
        '(7) Other charges incurred by the carrier during transit',
    '实报实销':
        'Billed at actual cost',
    '（八）不支持拦截改派':
        '(8) Intercept/redirect not supported',
    '（九）由于客户低报尺寸重量，而产生服务商反弹账单的，将按照服务商账单调整费用。':
        "(9) If the carrier issues adjustment bills because the customer under-declared dimensions or weight, charges will be adjusted per the carrier's bill.",
    'SG Parcel 是组合的物流产品，整合了USPS Ground AdvantageI等渠道的不同优势区间价格（渠道持续优化中）。实际发货渠道以系统为准，不可指定发货渠道，因指定渠道产生额外成本将进行补收。如有特殊需求请联系销售经理沟通。':
        'SG Parcel is a combined logistics product that integrates the best-priced ranges of services such as USPS Ground Advantage (services are continuously optimized). The actual shipping service is determined by the system and cannot be specified; additional costs caused by specifying a service will be recovered. For special requirements, please contact your sales manager.',
    'SG GROUND\n适用仓库： SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'SG GROUND\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '计费重-磅':
        'Billable Weight (lb)',
    '计费量-公斤 (仅作参考)':
        'Billable Weight - kg (reference only)',
    '（一）.燃油附加费（燃油费基数包括除运费复核费以外的全部费用项）':
        '(1) Fuel Surcharge (the fuel surcharge base includes all charges except the shipping charge correction audit fee)',
    '执行Ground费率，官网查询：\nhttps://www.ups.com/us/en/support/shipping-support/shipping-costs-rates/fuel-surcharges.page':
        'Ground rates apply; see the official website:\nhttps://www.ups.com/us/en/support/shipping-support/shipping-costs-rates/fuel-surcharges.page',
    '（二）.Additional Handling charge（操作附加费） 以下报价需另外加收高峰附加费':
        '(2) Additional Handling Charge (peak surcharge applies in addition to the rates below)',
    '高峰附加费':
        'Peak Surcharge',
    '1. 实重>50磅':
        '2025.1.6-2025.1.19, $4.65/package',
    '2025.1.6-2025.1.19，$4.65/包裹':
        '1. Actual weight > 50 lb',
    '2. 最长边>48英寸，且≤96英寸':
        '2. Longest side > 48 in and ≤ 96 in',
    '符合该项最小计费重最为40lb（即计费重不足40LB按照40LB计费）':
        'Minimum billable weight of 40 lb applies (billable weight below 40 lb is charged as 40 lb)',
    '3. 次长边>30英寸':
        '3. Second-longest side > 30 in',
    '4. 长+（宽+高）*2 >105英寸':
        '4. L + (W + H)*2 > 105 in',
    '5. 包裹未进行任何包装或者包装材质为缠绕膜、金属、木材、布料、皮革、充气袋等不规则包装，如梯形、圆锥体、圆柱体(桶装、罐装、管状)、外包装变形破损或其他任何不规则包装的包裹，含用缠绕膜打包的包裹':
        '5. Packages without any packaging, or packaged in stretch wrap, metal, wood, fabric, leather, air bags or other irregular packaging, such as trapezoidal, conical or cylindrical shapes (buckets, cans, tubes), deformed or damaged outer packaging, or any other irregular packaging, including packages wrapped in stretch film',
    '（三）.Large package surcharge（大包裹附加费）\n满足下列任一条件：\n1. 最长边>96英寸，且实重在150磅以下；\n2. 长+（宽+高）*2 >130英寸，且实重在150磅以下。\n符合Large package surcharge的最小计费重为90磅（即计费重不足90LB按照90LB计费）\n同一包裹已收取Large package surcharge的不收取Additional handling charge':
        '(3) Large Package Surcharge\nMeets any of the following:\n1. Longest side > 96 in, with actual weight under 150 lb;\n2. L + (W + H)*2 > 130 in, with actual weight under 150 lb.\nMinimum billable weight for the Large Package Surcharge is 90 lb (billable weight below 90 lb is charged as 90 lb)\nPackages charged the Large Package Surcharge are not charged the Additional Handling Charge',
    '商业地址 $34.25/包裹；\n居民地址 $39.75/包裹':
        'Commercial $34.25/package;\nResidential $39.75/package',
    '商业地址 37.50/包裹；\n居民地址 $42.95/包裹':
        'Commercial $37.50/package;\nResidential $42.95/package',
    '商业地址 $39.75/包裹；\n居民地址 $47.65/包裹':
        'Commercial $39.75/package;\nResidential $47.65/package',
    '商业地址 $42.95/包裹；\n居民地址 $50.0/包裹':
        'Commercial $42.95/package;\nResidential $50.0/package',
    '2025.1.6-2025.1.19，$45/包裹':
        '2025.1.6-2025.1.19, $45/package',
    '（四）.Address correction 地址修正\n(地址错误或不完整时UPS会尽力修正地址并妥投，如果无法获取正确地址UPS存在联系发件人和收件人确认地址的可能，并收取地址修正费；通过UPS地址校验的地址也存在实际派送发现地址错误并由UPS修正的可能）':
        '(4) Address Correction\n(When an address is incorrect or incomplete, UPS will try to correct it and deliver; if the correct address cannot be obtained, UPS may contact the shipper and recipient to confirm the address and charge an address correction fee. Addresses that pass UPS address validation may still be found incorrect during delivery and corrected by UPS.)',
    '$24/package, 最高$168/shipment':
        '$24/package, up to $168/shipment',
    '（五）.计费重=体积重量与实际重量相比，取大值':
        '(5) Billable weight = the greater of dimensional weight and actual weight',
    '体积重(lb)=长*宽*高(inch)/250\n（公制单位参考：体积重(kg)=长*宽*高(cm)/9000）':
        'Dimensional weight (lb) = L*W*H (inch)/250\n(metric reference: dimensional weight (kg) = L*W*H (cm)/9000)',
    '（六）.签名签收':
        '(6) Signature Required',
    '一般签名：$7.15/包裹；成人签名：$8.65/包裹':
        'Signature: $7.15/package; Adult signature: $8.65/package',
    '（七）.Delivery Area Surchage 偏远地区附加费':
        '(7) Delivery Area Surcharge',
    '派送商业地址':
        'Commercial delivery',
    '派送居民地址':
        'Residential delivery',
    '（八）.Extend Delivery Area Surchage 超偏远地区附加费':
        '(8) Extended Delivery Area Surcharge',
    '（九）.Remote Area Surcharge 超级偏远地区附加费':
        '(9) Remote Area Surcharge',
    '（十）.Residential Delivery Charge 住宅地址附加费':
        '(10) Residential Delivery Charge',
    '$2.98/包裹,高峰附加费随服务商更新，\n2025.1.6-2025.1.19，$0.92/包裹':
        '$2.98/package; peak surcharge is updated per carrier,\n2025.1.6-2025.1.19, $0.92/package',
    '（十一）.Unauthorized： 同一包裹符合以下任一条款，此类包裹将被判定为Unauthorized，包裹可能被拒收':
        '(11) Unauthorized: a package meeting any of the following is deemed Unauthorized and may be refused',
    '不可发\n（如果实际尺寸重量与预报不符，实际尺寸满足unauthorized将被收取$1,325；高峰附加费随服务商更新，\n2025.1.6-2025.1.19，$450/包裹\n若同时符合oversize和unauthorized限制，两种附加费都将收取，并叠加计算高峰附加费）':
        'Not accepted\n(If actual size/weight differs from the declaration and the actual size meets the Unauthorized criteria, $1,325 will be charged; peak surcharge is updated per carrier,\n2025.1.6-2025.1.19, $450/package\nIf both the oversize and unauthorized criteria are met, both surcharges apply, plus the applicable peak surcharges)',
    '1. 实重>150磅':
        '1. Actual weight > 150 lb',
    '2. 最长边>108英寸':
        '2. Longest side > 108 in',
    '3. 长+（宽+高）*2 >165英寸':
        '3. L + (W + H)*2 > 165 in',
    '（十二）.最小尺寸限制：6*4*0.5英寸':
        '(12) Minimum size: 6*4*0.5 in',
    '自带物流包装，须有6*4英寸的可供粘贴面单的区域，否则将另行用快递袋/纸箱包装，会产生包装费，也可能产生不规则附加费和被加收运费':
        'Items in their own shipping packaging must have a 6*4 in area for the label; otherwise they will be repacked in a poly mailer/carton, incurring packing fees, and may incur irregular-package surcharges and additional shipping charges',
    '（十三）.运费复核费 Shippingcharge correction audit fee':
        '(13) Shipping Charge Correction Audit Fee',
    '尺寸重量预报不准确，将被收取$1.65/包裹或一票总运费的8%，两者取大值':
        "If the declared dimensions/weight are inaccurate, $1.65/package or 8% of the shipment's total shipping charge will be charged, whichever is greater",
    '（十四）.原件退回':
        '(14) Return to Sender',
    '原件退回运费等于发件运费':
        'The return-to-sender charge equals the original shipping charge',
    '（十五）.服务商运输途中拦截或改派':
        '(15) Carrier intercept or redirect in transit',
    '$24/包裹':
        '$24/package',
    '（十六）.实重大于150磅不可发；若体积重150磅且实重小于150磅，则对应运费= Per lb价格 * 计费重，价格需单询。':
        '(16) Actual weight over 150 lb is not accepted; if the dimensional weight is 150 lb and the actual weight is under 150 lb, shipping charge = per-lb price * billable weight; price quoted on request.',
    '（十七）.派送地址不接受P.O.box, 及AK,HI,PR,VI等离岛地区。':
        '(17) P.O. Box addresses and non-contiguous areas such as AK, HI, PR, VI are not accepted.',
    '（十八）.服务商在运输过程中产生的其他费用，实报实销。':
        '(18) Other charges incurred by the carrier during transit are billed at actual cost.',
    '（十九）.由于客户低报尺寸重量，而产生服务商反弹账单的，将按照服务商账单调整费用。':
        "(19) If the carrier issues adjustment bills because the customer under-declared dimensions or weight, charges will be adjusted per the carrier's bill.",
    'SG Ground 是组合的物流产品，整合了UPS Ground 和 FedEx Ground/Home Delivery等渠道的不同优势区间价格（渠道持续优化中）。实际发货渠道以系统为准，不可指定发货渠道，因指定渠道产生额外成本将进行补收。如有特殊需求请联系销售经理沟通（适用于一件代发报价）':
        'SG Ground is a combined logistics product that integrates the best-priced ranges of services such as UPS Ground and FedEx Ground/Home Delivery (services are continuously optimized). The actual shipping service is determined by the system and cannot be specified; additional costs caused by specifying a service will be recovered. For special requirements, please contact your sales manager (applies to dropship rates).',
    'Amazon Shipping\n适用仓库： SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Amazon Shipping\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '（一）.燃油附加费':
        '(1) Fuel Surcharge',
    '按照UPS Ground\n燃油费率https://www.ups.com/us/en/support/shipping-support/shipping-costs-rates/fuel-surcharges.page':
        'Per UPS Ground\nfuel surcharge rate https://www.ups.com/us/en/support/shipping-support/shipping-costs-rates/fuel-surcharges.page',
    '2024.11.24-2024.12.31，$9.95/包裹':
        '2024.11.24-2024.12.31, $9.95/package',
    '5. 不规则形状/包裹：\n（1）未完全装入外部运输容器中；\n（2）装入的外部运输容器不是由瓦楞纸板（纸板）材料制成的，包括但不限于金属、木材、帆布、皮革、硬塑料、软塑料（例如塑料袋）或发泡聚苯乙烯（例如聚苯乙烯泡沫塑料）；\n（3）装入用收缩包装或拉伸包装覆盖的外部运输容器中；\n（4）为圆形或圆柱形，包括（但不限于）邮寄管、罐、桶、桶、轮胎、鼓或桶；\n（5）用金属、塑料或布带捆扎，或带有轮子、脚轮、把手或皮带（例如自行车）（包括外部表面区域松散包裹或内容物突出表面区域的包裹）；\n（6）可能与其他包裹或亚马逊的分拣系统缠绕或造成损坏；\n（7）任何其他需要特殊处理的包裹，由亚马逊自行决定。':
        "5. Irregular shapes/packages:\n(1) Not fully enclosed in an outer shipping container;\n(2) Enclosed in an outer shipping container not made of corrugated cardboard, including but not limited to metal, wood, canvas, leather, hard plastic, soft plastic (e.g., plastic bags) or expanded polystyrene (e.g., Styrofoam);\n(3) Enclosed in an outer shipping container covered with shrink wrap or stretch wrap;\n(4) Round or cylindrical, including (but not limited to) mailing tubes, cans, buckets, barrels, tires, drums or pails;\n(5) Bound with metal, plastic or cloth banding, or with wheels, casters, handles or straps (e.g., bicycles) (including packages with loosely wrapped exteriors or contents protruding from the surface);\n(6) May become entangled with or cause damage to other packages or Amazon's sortation systems;\n(7) Any other package requiring special handling, as determined by Amazon at its sole discretion.",
    '2024.11.24-2024.12.31，$99/包裹':
        '2024.11.24-2024.12.31, $99/package',
    '（四）.Delivery Area Surchage 偏远地区附加费':
        '(4) Delivery Area Surcharge',
    '（五）.Extend Delivery Area Surchage 超偏远地区附加费':
        '(5) Extended Delivery Area Surcharge',
    '（六）.Remote Area Surcharge 最偏远地区附加费':
        '(6) Remote Area Surcharge',
    '（七）.高峰附加费':
        '(7) Peak Surcharge',
    '（八）.运费复核费 Shippingcharge correction audit fee':
        '(8) Shipping Charge Correction Audit Fee',
    '尺寸重量预报不准确，将被收取$1.65/包裹或运费调整金额的6%，两者取大值':
        'If the declared dimensions/weight are inaccurate, $1.65/package or 6% of the shipping adjustment amount will be charged, whichever is greater',
    '（九）.计费重=体积重量与实际重量相比，取大值':
        '(9) Billable weight = the greater of dimensional weight and actual weight',
    '体积重(lb)=长*宽*高(inch)/225\n（公制单位参考：体积重(kg)=长*宽*高(cm)/8000）':
        'Dimensional weight (lb) = L*W*H (inch)/225\n(metric reference: dimensional weight (kg) = L*W*H (cm)/8000)',
    '（十）.重量限制：计费重<50磅':
        '(10) Weight limit: billable weight < 50 lb',
    '（十一）.尺寸限制：最长边<59英寸，长+2*宽+2*高<130 立方英寸':
        '(11) Size limits: longest side < 59 in; L + 2*W + 2*H < 130 in',
    '（十二）.含锂离子的带电产品，电功率<100WH':
        '(12) Products containing lithium-ion batteries: power < 100 Wh',
    '（十三）.此物流产品不支持派往PO BOX地址，无签名服务，无改派拦截服务':
        '(13) This service does not support P.O. Box delivery, signature service, or redirect/intercept',
    '转运 退件FedEx\n适用仓库： SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Transfer & Return FedEx\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '此份报价仅限于Transfer转运或者Return退件业务使用':
        'This rate applies only to Transfer or Return shipments',
    '转运UPS Ground\n适用仓库： SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1':
        'Transfer UPS Ground\nApplicable warehouses: SG-SMF1,SG-ONT1,SG-ONT2,SG-ONT3,SG-ABE1,SG-MDW1,SG-IAH1,SG-IAH2,SG-SAV1',
    '2025.1.6-2025.1.18，$7.75/包裹':
        '2025.1.6-2025.1.18, $7.75/package',
    '商业地址 $205/包裹；\n居民地址 $240/包裹':
        'Commercial $205/package;\nResidential $240/package',
    '商业地址 $225/包裹；\n居民地址 $260/包裹':
        'Commercial $225/package;\nResidential $260/package',
    '商业地址 $250/包裹；\n居民地址 $297.5/包裹':
        'Commercial $250/package;\nResidential $297.5/package',
    '2025.1.6-2025.1.18，$84.75/包裹':
        '2025.1.6-2025.1.18, $84.75/package',
    '一般签名：$7.2/包裹；成人签名：$8.7/包裹':
        'Signature: $7.2/package; Adult signature: $8.7/package',
    '（九）.Remote Area Surcharge 最偏远地区附加费':
        '(9) Remote Area Surcharge',
    '$6.1/包裹，高峰附加费随服务商更新，\n2025.1.6-2025.1.18，$0.25/包裹':
        '$6.1/package; peak surcharge is updated per carrier,\n2025.1.6-2025.1.18, $0.25/package',
    '不可发\n（如果实际尺寸重量与预报不符，实际尺寸满足unauthorized将被收取$1,325；高峰附加费随服务商更新，\n2025.1.6-2025.1.18，$445/包裹\n若同时符合oversize和unauthorized限制，两种附加费都将收取，并叠加计算高峰附加费）':
        'Not accepted\n(If actual size/weight differs from the declaration and the actual size meets the Unauthorized criteria, $1,325 will be charged; peak surcharge is updated per carrier,\n2025.1.6-2025.1.18, $445/package\nIf both the oversize and unauthorized criteria are met, both surcharges apply, plus the applicable peak surcharges)',
    '此份报价仅限于Transfer转运业务使用':
        'This rate applies only to Transfer shipments',
    'ZIP Code\n前三位':
        'ZIP Code\nFirst 3 Digits',
    'OnTrac分区表':
        'OnTrac Zone Chart',
    'ZONE CHART根据服务商的调整而调整':
        'The zone chart is updated according to carrier changes',
    'OnTrac偏远':
        'OnTrac DAS',
    '偏远地区（Delivery area）':
        'Delivery Area',
    '超偏远地区 （Delivery area - extended）':
        'Delivery Area - Extended',
    '最偏远地区（Remote delivery area）':
        'Remote Delivery Area',
    '夏威夷 （Remote delivery area）':
        'Hawaii (Remote Delivery Area)',
    '阿拉斯加（Remote delivery area）':
        'Alaska (Remote Delivery Area)',
    '此清单会根据服务商的调整而调整':
        'This list is updated according to carrier changes',
    '阶段':
        'Stage',
    '类别':
        'Category',
    '描述':
        'Description',
    '受理期限':
        'Claim Window',
    '赔付渠道':
        'Compensation Method',
    '处理标准':
        'Handling Standard',
    '客户须提供':
        'Customer Must Provide',
    '入库上架':
        'Receiving & Putaway',
    '入库少数量':
        'Short receipt',
    '实际入库数量小于预报数量':
        'Actual received quantity is less than declared',
    '货物到仓一周内':
        'Within one week of arrival at the warehouse',
    '以仓库实际收货为准，可协助联系头程承运人，无联系头程承运人义务。':
        "Based on the warehouse's actual receipt; we can help contact the first-mile carrier but are not obligated to do so.",
    '入库多数量':
        'Over receipt',
    '实际入库数量大于预报数量':
        'Actual received quantity is greater than declared',
    '入库包装或产品破损':
        'Damaged packaging or product at receiving',
    '入库时包装破损':
        'Packaging damaged at receiving',
    '仓库提供破损位置图片。':
        'The warehouse provides photos of the damaged areas.',
    '提供替换包装或其他解决方案':
        'Provide replacement packaging or another solution',
    '库内存储':
        'Storage',
    '库内丢失':
        'Lost in warehouse',
    '实际库存数小于系统库存数，且超过合同约定的免责数量。':
        'Actual inventory is less than system inventory and exceeds the exemption quantity agreed in the contract.',
    '出现次日开始，无限期':
        'From the day after occurrence, no time limit',
    '在系统中调整费用':
        'Fee adjustment in the system',
    '需赔付产品的货值，以下任选一个：\n采购货值*数量;\n销售价格的30%;\n单品最高赔付上限100美金。':
        'Compensation at the product value, any one of the following:\npurchase value * quantity;\n30% of the selling price;\nmaximum $100 per unit.',
    '1. 《索赔申请表》\n仓库，SKU，数量\n2. 货值证明：\n（1）采购价值，盖章采购合同 或 报关单。\n（2）申报价值，Form 7501\n（3）销售价，平台销售发票或订单截图':
        '1. Claim Application Form\nWarehouse, SKU, quantity\n2. Proof of value:\n(1) Purchase value: stamped purchase contract or customs declaration.\n(2) Declared value: Form 7501\n(3) Selling price: platform sales invoice or order screenshot',
    '库内损毁灭失':
        'Damaged or destroyed in warehouse',
    '在库产品出现损毁且超过合同约定的免责数量。':
        'Products in storage are damaged beyond the exemption quantity agreed in the contract.',
    '库内操作':
        'Warehouse Operations',
    '错发':
        'Wrong item shipped',
    '仓库错发产品，产品已出库。':
        'The warehouse shipped the wrong product, and it has left the warehouse.',
    '出现次日开始，60天内':
        'Within 60 days from the day after occurrence',
    '1. 需赔付产品的货值，以下任选一个：\n采购货值*数量;\n销售价格的30%;\n单品最高赔付上限100美金。\n2. 返还错发订单应收的操作费，物流费用。':
        '1. Compensation at the product value, any one of the following:\npurchase value * quantity;\n30% of the selling price;\nmaximum $100 per unit.\n2. Refund of the handling and shipping fees charged for the mis-shipped order.',
    '1. 订单信息和证明文件\n订单编号和补发订单编号，仓库，SKU，数量\n错发证明照片，照片需要能看到SKU条码和数量\n买家或者平台收到包裹的面单图片，需要能识别跟踪号。\n2. 货值证明：\n（1）采购价值，盖章采购合同 或 报关单。\n（2）申报价值，Form 7501\n（3）销售价，平台销售发票或订单截图':
        '1. Order information and supporting documents\nOrder number and reshipment order number, warehouse, SKU, quantity\nWrong-shipment photos showing the SKU barcode and quantity\nPhoto of the shipping label on the package received by the buyer or platform, with a legible tracking number.\n2. Proof of value:\n(1) Purchase value: stamped purchase contract or customs declaration.\n(2) Declared value: Form 7501\n(3) Selling price: platform sales invoice or order screenshot',
    '漏发':
        'Missing item',
    '仓库漏发订单中的产品':
        'The warehouse omitted products from the order',
    '1. 补发，免费补发，原订单费用为应收费用\n2. 不补发，返还订单的操作费和物流费用':
        "1. Reshipment: free reshipment; the original order fees remain payable\n2. No reshipment: refund of the order's handling and shipping fees",
    '1. 订单信息和证明文件\n订单编号，应发产品数量，\n漏发证明照片，照片需要能看到SKU条码和数量\n买家或者平台收到包裹的面单图片，需要能识别跟踪号。\n2. 货值证明：\n（1）采购价值，盖章采购合同 或 报关单。\n（2）申报价值，Form 7501\n（3）销售价，平台销售发票或订单截图':
        '1. Order information and supporting documents\nOrder number, quantity that should have shipped,\nMissing-item photos showing the SKU barcode and quantity\nPhoto of the shipping label on the package received by the buyer or platform, with a legible tracking number.\n2. Proof of value:\n(1) Purchase value: stamped purchase contract or customs declaration.\n(2) Declared value: Form 7501\n(3) Selling price: platform sales invoice or order screenshot',
    '多发':
        'Extra item shipped',
    '仓库多发产品，产品已出库。':
        'The warehouse shipped extra products, and they have left the warehouse.',
    '1. 需赔付产品的货值，以下任选一个：\n采购货值*数量;\n销售价格的30%;\n单品最高赔付上限100美金。':
        '1. Compensation at the product value, any one of the following:\npurchase value * quantity;\n30% of the selling price;\nmaximum $100 per unit.',
    '1. 订单信息和证明文件\n订单编号，应发产品数量，\n多发证明照片，照片需要能看到SKU条码和数量\n买家或者平台收到包裹的面单图片，需要能识别跟踪号。\n2. 货值证明：\n（1）采购价值，盖章采购合同 或 报关单。\n（2）申报价值，Form 7501\n（3）销售价，平台销售发票或订单截图':
        '1. Order information and supporting documents\nOrder number, quantity that should have shipped,\nExtra-item photos showing the SKU barcode and quantity\nPhoto of the shipping label on the package received by the buyer or platform, with a legible tracking number.\n2. Proof of value:\n(1) Purchase value: stamped purchase contract or customs declaration.\n(2) Declared value: Form 7501\n(3) Selling price: platform sales invoice or order screenshot',
    '换标错误':
        'Relabeling Error',
    '换标':
        'Relabeling',
    '应客户指令换标，结果和指令不符。':
        "Relabeling per the customer's instruction did not match the instruction.",
    '1. 需赔付产品的货值，以下任选一个：\n采购货值*数量;\n销售价格的30%;\n单品最高赔付上限100美金。\n2. 返还错发订单应收的操作费，物流费用。\n3. 免费更换相同数量的错误标签。':
        '1. Compensation at the product value, any one of the following:\npurchase value * quantity;\n30% of the selling price;\nmaximum $100 per unit.\n2. Refund of the handling and shipping fees charged for the mis-shipped order.\n3. Free replacement of the same quantity of incorrect labels.',
    '1. 订单编号；\n2. 需更换的label':
        '1. Order number;\n2. Labels to be replaced',
    '第三方可重新贴标':
        'Relabelable by third party',
    '1、转第三方仓更换错误标签；\n2、第三方仓支持重新换标。':
        '1. Transferred to a third-party warehouse to replace the incorrect labels;\n2. The third-party warehouse supports relabeling.',
    '出现次日开始，60天内。':
        'Within 60 days from the day after occurrence.',
    '按照仓盛贴标标准赔付贴标费用':
        'Labeling fees compensated per ShipSage labeling rates',
    '1. 第三方仓库的到货证明；包含清单\n2. 订单编号，订单明细。\n3. 第三方收到的贴错标的产品图片。':
        '1. Proof of arrival at the third-party warehouse, including the list\n2. Order number and order details.\n3. Photos of the mislabeled products received by the third party.',
    '商品退回':
        'Goods returned',
    '1、转第三方仓更换错误标签；\n2、货物退回并重新上架。':
        '1. Transferred to a third-party warehouse to replace the incorrect labels;\n2. Goods returned and put away again.',
    '返还本订单的操作费和物流费用。':
        'Refund of the handling and shipping fees for this order.',
    '尾程渠道':
        'Last-Mile Service',
    '理赔类型':
        'Claim Type',
    '理赔申请条件':
        'Claim Conditions',
    '理赔资料':
        'Required Documents',
    '赔付金额上限':
        'Maximum Compensation',
    '备注':
        'Notes',
    '未妥投丢件':
        'Lost in transit',
    '包裹在运输途中超过10个工作日无物流更新':
        'No tracking update for more than 10 business days in transit',
    '货值证明':
        'Proof of value',
    '发货后60天内':
        'Within 60 days after shipment',
    '经物流商调查确认丢件及仓盛收到物流商赔付支票后，在账单中调整费用':
        "After the carrier's investigation confirms the loss and ShipSage receives the carrier's compensation check, the fee will be adjusted on the bill",
    '妥投未收到':
        'Delivered but not received',
    '物流显示已送达，但收件人未收到包裹':
        'Tracking shows delivered, but the recipient did not receive the package',
    '物流商或联系收件人调查确认，经确认丢件及仓盛收到物流商赔付支票后，在账单中调整费用。此类型理赔成功率较低。':
        "Confirmed through the carrier's investigation or by contacting the recipient; after the loss is confirmed and ShipSage receives the carrier's compensation check, the fee will be adjusted on the bill. Claims of this type have a low success rate.",
    '破损':
        'Damaged',
    '收件人签收后反馈货物破损\n或物流商反馈包裹在运输途中受损':
        'Recipient reports damage after signing for delivery\nor the carrier reports damage in transit',
    '货值证明+外箱图片+产品图片':
        'Proof of value + outer carton photos + product photos',
    '经物流商调查确认及仓盛收到物流商赔付支票后，在账单中调整费用':
        "After the carrier's investigation confirms and ShipSage receives the carrier's compensation check, the fee will be adjusted on the bill",
    '经USPS调查确认丢件及仓盛收到物流商赔付支票后，在账单中调整费用':
        'After the USPS investigation confirms the loss and ShipSage receives the compensation check, the fee will be adjusted on the bill',
    '收件人签收后反馈货物破损':
        'Recipient reports damage after signing for delivery',
    '须收件人保留任何损坏的物品，包括外包装盒；并将此证明提供给当地邮局检查定损':
        'The recipient must keep all damaged items, including the outer box, and present them to the local post office for inspection',
    '经USPS调查确认及仓盛收到物流商赔付支票后，在账单中调整费用':
        'After the USPS investigation confirms and ShipSage receives the compensation check, the fee will be adjusted on the bill',
    '包裹发出的15天后仍无物流更新':
        'No tracking update 15 days after shipment',
    '不支持理赔':
        'Claims not supported',
    '注：无物流商揽收信息的包裹（物流信息只显示“Label Created”），物流商可能会以未收到包裹未由拒绝赔付。':
        'Note: for packages without a carrier pickup scan (tracking shows only “Label Created”), the carrier may deny compensation on the grounds that the package was not received.',
    '以上赔偿标准为承运人赔付的标准，会根据承运人标准的变化而更新':
        "The above are the carriers' compensation standards and will be updated as carrier standards change",
    '空运禁运品：':
        'Prohibited for Air Transport:',
    '1、威胁航空飞行安全的物品，指在航空运输中，可能明显地危害人身健康、安全或对财产造成损害的物品或物质。':
        '1. Items that threaten aviation safety, i.e., items or substances that may clearly endanger human health or safety or cause property damage during air transport.',
    '     A、爆炸品：如烟花爆竹、起爆引信等；':
        '     A. Explosives: e.g., fireworks, firecrackers, detonators;',
    '     B、气体：如压缩气体、干冰、灭火器、蓄气筒(无排放装置，不能再充气的)、救生器(可自动膨胀的)等；':
        '     B. Gases: e.g., compressed gas, dry ice, fire extinguishers, gas cylinders (non-refillable, without release devices), self-inflating life-saving devices;',
    '     C、易燃液体：如油漆、汽油、酒精类、机油、樟脑油、发动机起动液、松节油、天拿水、胶水、香水等；':
        '     C. Flammable liquids: e.g., paint, gasoline, alcohol, motor oil, camphor oil, engine starting fluid, turpentine, paint thinner, glue, perfume;',
    '     D、易燃固体：自燃物质，遇水释放易燃气体的物质，如活性碳、钛粉、椰肉干、蓖麻制品、橡胶碎屑、安全火柴(盒擦的或片擦的)、干燥的白磷、干燥的黄磷、镁粉等；':
        '     D. Flammable solids: spontaneously combustible substances and substances that emit flammable gases in contact with water, e.g., activated carbon, titanium powder, copra, castor products, rubber scraps, safety matches (box-strike or book-strike), dry white phosphorus, dry yellow phosphorus, magnesium powder;',
    '     E、氧化剂和有机过氧化物：如高锰酸钾；':
        '     E. Oxidizers and organic peroxides: e.g., potassium permanganate;',
    '     F、毒性和传染性物品：如农药、锂电池、催泪弹等；':
        '     F. Toxic and infectious substances: e.g., pesticides, lithium batteries, tear gas;',
    '     G、放射性物质；':
        '     G. Radioactive materials;',
    '     H、腐蚀品：如蓄电池、碱性的电池液。':
        '     H. Corrosives: e.g., storage batteries, alkaline battery fluid.',
    '     I、未加消磁防护包装的磁铁、磁钢等含强磁的制品。':
        '     I. Magnets, magnetic steel and other strongly magnetic products without degaussing protective packaging.',
    '2、任何药品。':
        '2. Any medicines.',
    '3、各类烈性毒药、麻醉药物和精神物品，如：砒霜、鸦片、吗啡、可卡因、海洛英、大麻等。':
        '3. All kinds of highly toxic poisons, narcotics and psychotropic substances, e.g., arsenic, opium, morphine, cocaine, heroin, cannabis.',
    '4、国家法令禁止流通或寄运的物品，如：文物、武器、弹药、仿真武器等。':
        '4. Items prohibited from circulation or shipment by national law, e.g., cultural relics, weapons, ammunition, replica weapons.',
    '5、动物、植物以及它们的尸骨及标本。':
        '5. Animals and plants, and their remains and specimens.',
    '6、其它航空禁运品，如：粉末状物品\xa0(不论何种颜色)\xa0、液体（不论使用何种包装）、外包装有危险标志的货品、没有国家音像出版社证明的报刊书籍、图片、宣传品、音像制品，激光视盘（VCD、DVD、LD）,计算机磁盘及光盘、刀具、榴莲、带气火机、涉及“武器”和“枪支”概念的任何货品（含玩具）等.':
        '6. Other items prohibited for air transport, e.g., powders (of any color), liquids (in any packaging), goods with hazard markings on the outer packaging, newspapers, books, pictures, promotional materials and audio/video products without certification from a national audio-video publisher, laser discs (VCD, DVD, LD), computer disks and optical discs, knives, durian, gas lighters, and any goods (including toys) related to “weapons” or “firearms”.',
    '7、难以估算价值的有价证券及易丢失的贵重物品，如：提货单、核销单、护照、配额证、许可证、执照、私人证件、汇票、发票、本国或外国货币（现金）、金银饰物、人造首饰、手机。':
        '7. Securities whose value is difficult to assess and easily lost valuables, e.g., bills of lading, verification forms, passports, quota certificates, permits, licenses, personal documents, money orders, invoices, domestic or foreign currency (cash), gold and silver jewelry, costume jewelry, mobile phones.',
    '快递禁运品：':
        'Prohibited for Express Shipment:',
    '1、难以估算价值的有价证券及易丢失的贵重物品，如：提货单、核销单、护照、配额证、许可证、执照、私人证件、汇票、发票、本国或外国货币（现金）、金银饰物、人造首饰、手机。':
        '1. Securities whose value is difficult to assess and easily lost valuables, e.g., bills of lading, verification forms, passports, quota certificates, permits, licenses, personal documents, money orders, invoices, domestic or foreign currency (cash), gold and silver jewelry, costume jewelry, mobile phones.',
    '2、易燃易爆、腐蚀性、毒性、强酸碱性和放射性的各种危险品，如：火柴、雷管、火药、爆竹、汽油、柴油、煤油、酒精（液体和固体）、硫酸、盐酸、硝酸、有机溶剂、农药及其它列入化学工业出版社出版的“化学危险品实用手册”中的化工产品。':
        '2. All kinds of flammable, explosive, corrosive, toxic, strongly acidic/alkaline and radioactive dangerous goods, e.g., matches, detonators, gunpowder, firecrackers, gasoline, diesel, kerosene, alcohol (liquid and solid), sulfuric acid, hydrochloric acid, nitric acid, organic solvents, pesticides and other chemical products listed in the “Practical Handbook of Hazardous Chemicals” published by Chemical Industry Press.',
    '5、含有反动、淫秽或有伤风化内容的报刊书籍、图片、宣传品、音像制品，激光视盘（VCD、DVD、LD）、计算机磁盘及光盘等。':
        '5. Newspapers, books, pictures, promotional materials, audio/video products, laser discs (VCD, DVD, LD), computer disks and optical discs with reactionary, obscene or indecent content.',
    '6、妨碍公共卫生的，如尸骨（包括已焚的尸骨）、未经硝制的兽皮、未经药制的兽骨等。':
        '6. Items harmful to public health, e.g., human remains (including cremated remains), untanned animal hides and untreated animal bones.',
    '7、动物、植物以及它们的标本。':
        '7. Animals and plants, and their specimens.',
    '8、难以辨认成分的白色粉末。':
        '8. White powders of unidentifiable composition.',
    '9、私人信函等。':
        '9. Personal letters, etc.',
    '海运禁运品':
        'Prohibited for Ocean Shipment',
    '1.\xa0易损坏箱体或腐蚀箱体无适当包装的货物':
        '1. Goods that may damage or corrode containers and are not properly packed',
    '2.\xa0鲜活易腐货物（但在特定季节和区域内承运人和托运人另有协议的除外）':
        '2. Live and perishable goods (unless otherwise agreed between the carrier and shipper for specific seasons and regions)',
    '3.\xa0国家禁止运输的货物，包括：易燃、易爆、有强烈腐蚀性的物品':
        '3. Goods prohibited from transport by the state, including flammable, explosive and highly corrosive items',
    '禁运品具体类别及品名：':
        'Prohibited Item Categories and Names:',
    '禁运类别':
        'Category',
    '禁运类货物品名':
        'Prohibited Items',
    '类别一：易燃易爆类':
        'Category 1: Flammable and Explosive',
    '红磷、萘、赛璐珞、易燃固体、化工原料、蓄电池、打火机、氧化济、磷、石棉（空运）、安全火柴、硝纤象牙、磷、硫黄、活性炭、硫化钠、金属催化剂、钙、碳化物、镁、钡、碱土金属合金、碘、乒乓球、化学氧气发生器、過氧化水素水、盐素酸盐类、硫酸氨肥料、甲醇 、酮、醅氧化物（树脂或封印催化剂）、气囊、气压泵、煤气瓶、蜡烛、潜水泵、压缩汽体、导火索、炸药、烟花、鞭炮、放烟筒、导火线、爆发钉、炸药（含黑火药）、雷管、烟花、摔炮、拉炮 、发令纸、气雾剂、瓦斯气瓶、引火性烟雾气消化器、压缩酸素冷冻用瓦斯类、深冷液化瓦斯(RCL)等':
        'Red phosphorus, naphthalene, celluloid, flammable solids, chemical raw materials, storage batteries, lighters, oxidizers, phosphorus, asbestos (air), safety matches, nitrocellulose ivory, phosphorus, sulfur, activated carbon, sodium sulfide, metal catalysts, calcium, carbides, magnesium, barium, alkaline earth metal alloys, iodine, ping-pong balls, chemical oxygen generators, hydrogen peroxide solution, chlorates, ammonium sulfate fertilizer, methanol, ketones, peroxides (resin or sealing catalysts), airbags, air pumps, gas cylinders, candles, submersible pumps, compressed gas, fuses, explosives, fireworks, firecrackers, smoke canisters, fuse cords, explosive nails, explosives (including black powder), detonators, fireworks, snap pops, party poppers, starter caps, aerosols, gas canisters, pyrophoric smoke extinguishers, compressed oxygen refrigeration gases, cryogenic liquefied gases (RCL), etc.',
    '类别二：液体类':
        'Category 2: Liquids',
    '胶水（腐蚀或易燃）、酒精（乙醇）、鸡眼水、乳胶漆、锈水、油墨、染料、天那水、涂料、油漆、嗜喱水、汽油、摩丝、喷油、喷雪、强酸、强碱、农药、印刷墨、灯油、粘合剂、双氧水等、液体氨以及一切不明液体等。':
        'Glue (corrosive or flammable), alcohol (ethanol), corn remover, latex paint, rust remover, ink, dyes, paint thinner, coatings, paint, hair gel, gasoline, mousse, spray paint, snow spray, strong acids, strong alkalis, pesticides, printing ink, lamp oil, adhesives, hydrogen peroxide, liquid ammonia and all unidentified liquids.',
    '类别三：违禁类':
        'Category 3: Prohibited Goods',
    '烟草类、音带/光盘（无证）、疫苗，光碟、钢刀、干冰、赌具、现金（卡），有价证券等、玩具（仿军火类）、毒品、砒霜、水银等。蛇、鳄鱼及其它活体动物。':
        'Tobacco, audio tapes/discs (unlicensed), vaccines, optical discs, steel knives, dry ice, gambling equipment, cash (cards), securities, toys (replica weapons), drugs, arsenic, mercury, etc. Snakes, crocodiles and other live animals.',
    '类别四：不明物品类':
        'Category 4: Unidentified Items',
    '不明粉剂（白色粉末）等。':
        'Unidentified powders (white powder), etc.',
    '类别五：放射线物质':
        'Category 5: Radioactive Materials',
    '指有放射性的物品，如钚、镭、铀等。':
        'Radioactive items, such as plutonium, radium, uranium, etc.',
    '类别六：腐蚀品':
        'Category 6: Corrosives',
    '指能灼伤人体组织并对金属等物品造成损坏的固体或液体。主要有酸性腐蚀品：如盐酸、硝酸、硫酸、高氯酸、溴素等，碱性腐蚀品：如氢氧化钠、硫氢化钙，其他腐蚀品：如二氯乙醛、苯酚钠等':
        'Solids or liquids that can burn human tissue and damage metals and other items. Mainly: acidic corrosives such as hydrochloric acid, nitric acid, sulfuric acid, perchloric acid and bromine; alkaline corrosives such as sodium hydroxide and calcium hydrosulfide; other corrosives such as dichloroacetaldehyde and sodium phenoxide.',
}


# ---------------------------------------------------------------------------
# 样例参数（系统生成时按"客户 + 所选日期"实时合成）
# ---------------------------------------------------------------------------
CUSTOMER = "Beta Trading"
QUOTE_DATE = datetime.datetime(2026, 11, 9)   # 报价日期 = 页面所选日期
EXPORTED = datetime.datetime(2026, 11, 11)    # 导出日期
# 近期报价更新（报价日期前 90 天，列同报价更新记录）：(生效时间, 更新内容键, 链接页, 更新说明)；更新说明原样英文，不翻译
RECENT_UPDATES = [
    ("2026-11-09 22:05", "recv", "库内费用", "Carton overweight receiving surcharge adjusted"),
    ("2026-11-09 00:00", "freight", "SG Ground", "SG Ground rate adjustment"),
]
SG_GROUND_FACTOR = Decimal("1.059")          # SG Ground 运费整体调价系数
SG_GROUND_PEAK = (8, 70, Decimal("1.082"))    # (Zone, 磅, 系数)：样例中的最大调幅格
RECV_OVERWEIGHT_OLD, RECV_OVERWEIGHT_NEW = "1", "1.5"

# 渠道产品（费用组）→ 可能配送的承运商
CHANNEL_CARRIERS = {
    "SG Parcel": ["USPS", "DHL", "OnTrac"],
    "SG Ground": ["UPS", "FedEx"],
    "Amazon Shipping": ["Amazon Shipping"],
    "转运 退件FedEx": ["FedEx"],
    "转运UPS Ground": ["UPS"],
}
# Zone Chart 页第 1 行列头：模板原文（中 / 英）→ 承运商（2026-11-19 PM 决定：不起表名，列头用渠道自带的承运商；一张分区表由多个承运商共用时写在一起，如 USPS、UPS）
ZONE_HEAD = {"UPS/Amazon Ground": ["UPS", "Amazon Shipping"], "USPS": ["USPS", "UPS"], "FedEx": ["FedEx"], "DHL": ["DHL"],
             "OnTrac分区表": ["OnTrac"], "OnTrac Zone Chart": ["OnTrac"]}
# DAS 页：系统偏远清单（列头 = 承运商, 清单 ID），每张清单按等级分列；等级 = 商业地址编码前两位（RD 偏远 / LD 超偏远 / CA 最偏远），表头文字取模板原文
DAS_JSON = os.path.join(os.path.dirname(os.path.abspath(__file__)), "das_lists.json")
DAS_LISTS = [("UPS", "4"), ("Amazon Shipping", "1"), ("FedEx", "2"), ("OnTrac", "3")]
DAS_LEVELS = [("RD", "A2", "A3"), ("LD", "B2", "B3"), ("CA", "C2", "H3")]
# 渠道产品页"其他附加费项目"所在行、表格最右列（模板固定结构）
CHANNEL_LAYOUT = {
    "SG Parcel": (90, "K"),
    "SG Ground": (155, "I"),
    "Amazon Shipping": (170, "J"),
    "转运 退件FedEx": (155, "I"),
    "转运UPS Ground": (155, "I"),
}

SHEET_EN = {
    "目录": "Contents",
    "版本更新内容及客户须知": "Quote Updates & Customer Notice",
    "库内费用": "Warehouse Fees",
    "增值服务": "Value-Added Services",
    "SG Parcel": "SG Parcel",
    "SG Ground": "SG Ground",
    "Amazon Shipping": "Amazon Shipping",
    "转运 退件FedEx": "Transfer & Return FedEx",
    "转运UPS Ground": "Transfer UPS Ground",
    "Zone Chart": "Zone Chart",
    "DAS&DAS-E Zip code": "DAS Zip Codes",
    "仓盛库内赔偿标准": "Warehouse Claims Policy",
    "承运人赔偿标准": "Carrier Claims Policy",
    "违禁品": "Prohibited Items",
}
TOC_ORDER = list(SHEET_EN)  # 目录 + 13 页，顺序即导出顺序（键 = 模板表名）
# 中文版改名的表（取消客户报价版本后，模板「版本更新内容及客户须知」改为「报价更新及客户须知」）
SHEET_ZH = {"版本更新内容及客户须知": "报价更新及客户须知"}

G4_ZH_OLD = ("单箱卸货超重费为200 USD", "400+200*1+5*5=625")
G4_ZH_NEW = ("单箱卸货超重费为300 USD", "400+200*1.5+5*5=725")
G4_EN = (
    "This fee applies to billing by inbound type\n>Example:\n"
    "40' full container, 800 cartons per container, of which 200 cartons weigh 55 lb each, 15 SKUs in total;\n"
    "full container unloading fee is 400 USD, overweight carton unloading fee is 300 USD, SKU variety surcharge is 5 SKUs * $5/SKU = $25;\n"
    "receiving fee = 400+200*1.5+5*5=725 (USD)\n>Example:\n"
    "Pallet inbound, 10 CBM, 20 SKUs in total; unloading fee is 10*7.5=75 USD, SKU variety surcharge is 10 SKUs * $5/SKU = $50;\n"
    "receiving fee = 75+50=125 (USD)\n\n"
    "This fee applies to inbound shipments whose ASN contains only SKUs <= 5 LB, billed per unit\n"
    "(When the ASN is loose cargo and all SKUs in the ASN are ≤ 5 lb, either per-unit billing or billing by inbound type (carton/pallet) may be chosen. This is configured per customer.)\n"
    ">Example:\n1000 units, 15 SKU types.\n"
    "unloading fee is 1000*0.1=100 USD, SKU variety surcharge is 5 SKUs * $5/SKU = $25;\n"
    "receiving fee = 100+25=125 (USD)\n>Example:\n2 pallets inbound, 100 units.\n"
    "unloading fee is 100*0.1=10 USD,\nreceiving fee = 10 (USD)"
)

L = {
    "zh": {
        "sep": "、",
        "lbl_customer": "客户", "lbl_qdate": "报价日期", "lbl_exported": "导出日期",
        "toc_version": "报价日期、近期报价更新；使用服务前请务必阅读",
        "toc_zone": "分区表（按分区表分列）",
        "toc_das": "偏远地址zip code（按偏远清单分列）",
        "upd_title": "近期报价更新",
        "upd_cap": "报价日期前 90 天内的报价更新，按生效时间倒序；全部记录见 OMS「我的报价」›「报价更新记录」",
        "upd_head": ["生效时间", "更新内容", "更新说明"],
        "upd_freight": "运费（SG Ground）：共调整 {n:,} 格，平均 +{avg:.1f}%，最大 +{mx:.1f}%（Zone {z}，{w} lb）",
        "upd_recv": "入库费：单箱卸货超重费（箱超重附加费）{o} → {n}（调价 {pct:+.1f}%）",
        "recv_price": "${p}/箱",
        "f11": "单箱超过50磅，加收${p}/箱",
        "carrier_note": "承运商：{c}（每票由系统按成本选择，不可指定）。分区、偏远邮编分别见「Zone Chart」「DAS&DAS-E Zip code」中这些承运商的列。",
        "carrier_note1": "分区、偏远邮编分别见「Zone Chart」「DAS&DAS-E Zip code」中 {c} 列。",
        "split_note_zone": "按承运商分列（列头为承运商，一张分区表由多个承运商共用时写在一起，如 USPS、UPS）；每个渠道产品的承运商见各渠道产品页",
        "split_note_das": "按承运商分列（列头为承运商）；每个渠道产品的承运商见各渠道产品页",
        "data_date": "分区、偏远邮编按 {d} 的数据",
    },
    "en": {
        "sep": ", ",
        "lbl_customer": "Customer", "lbl_qdate": "Quote Date", "lbl_exported": "Exported On",
        "toc_version": "Quote date and recent quote updates; please read before using our services",
        "toc_zone": "Zone charts (one column group per zone chart)",
        "toc_das": "DAS ZIP codes (one column group per DAS list)",
        "upd_title": "Recent Quote Updates",
        "upd_cap": "Quote updates in the 90 days up to the quote date, newest first. See OMS “My Quote” › “Quote Updates” for all records.",
        "upd_head": ["Effective", "Changes", "Update Note"],
        "upd_freight": "Shipping Rates (SG Ground): {n:,} rates adjusted; average +{avg:.1f}%, max +{mx:.1f}% (Zone {z}, {w} lb)",
        "upd_recv": "Receiving Fees: Overweight Carton Unloading Fee (Overweight Carton Surcharge) {o} → {n} (price change {pct:+.1f}%)",
        "recv_price": "${p}/carton",
        "f11": "${p}/carton for each carton over 50 lb",
        "carrier_note": ("Carriers: {c} (the system picks the carrier for each shipment by cost; it cannot be specified). "
                         "For zones and DAS ZIP codes, see these carriers' columns in “Zone Chart” and “DAS Zip Codes”."),
        "carrier_note1": "For zones and DAS ZIP codes, see the {c} column in “Zone Chart” and “DAS Zip Codes”.",
        "split_note_zone": "Listed by carrier (a zone chart shared by several carriers lists them together, e.g. USPS, UPS); see each service group sheet for its carriers",
        "split_note_das": "Listed by carrier; see each service group sheet for its carriers",
        "data_date": "Zones and DAS ZIP codes as of {d}",
    },
}

CJK = re.compile(r"[　-鿿＀-￯]")
NUMFMT_EN = [('"盎""司"', '"oz"'), ('"磅"', '"lb"'), ('"/件"', '"/unit"'), ('" /包裹"', '" /package"'), ('"/包裹"', '"/package"')]
RED = "FFC00000"


# ---------------------------------------------------------------------------
# 通用工具
# ---------------------------------------------------------------------------
def copy_style(src, dst):
    dst._style = copy.copy(src._style)


def insert_rows_keep(ws, idx, n):
    """插入行，同时平移合并单元格和行高（openpyxl 的 insert_rows 不处理这两项）。"""
    heights = {r: d.height for r, d in ws.row_dimensions.items() if r >= idx and d.height is not None}
    ws.insert_rows(idx, n)
    # merged_cells.ranges 是按边界取 hash 的 set：必须全部移出后再平移、再放回，否则平移后与未平移的区域重叠会被去重丢失
    rset = ws.merged_cells.ranges
    moving = [m for m in rset if m.min_row >= idx]
    for m in rset:
        if m.min_row < idx <= m.max_row:
            raise ValueError(f"merged range {m} spans insert point {idx} in {ws.title}")
    for m in moving:
        rset.discard(m)
    for m in moving:
        m.shift(row_shift=n)
        rset.add(m)
    for r in heights:
        ws.row_dimensions[r].height = None
    for r, h in heights.items():
        ws.row_dimensions[r + n].height = h


def merge_styled(ws, rng, style_src):
    """合并并给区域内每个单元格套同一样式（保证合并区域四周边框完整）。"""
    for row in ws[rng]:
        for c in row:
            copy_style(style_src, c)
    a, b = rng.split(":")
    if a != b:
        ws.merge_cells(rng)


def set_link(cell, sheet):
    cell.hyperlink = Hyperlink(ref=cell.coordinate, location=f"'{sheet}'!A1", display=str(cell.value))


def col_widths(ws):
    w = {}
    for cd in ws.column_dimensions.values():
        if cd.width and cd.customWidth:
            for i in range(cd.min or 0, (cd.max or 0) + 1):
                w[i] = cd.width
    return w


# ---------------------------------------------------------------------------
# 各页改动
# ---------------------------------------------------------------------------
USPS_DIVISOR = (166, 139)   # 模板原文写死 166；现网服务 3338 自 2026-07-12 起为 139（R98：按当前材积系数输出）


def apply_current_divisor(wb):
    """模板里写死的材积系数按当前值改写（在翻译之前执行，英文版走 TR 映射）。"""
    old, new = USPS_DIVISOR
    n = 0
    for ws in wb.worksheets:
        if ws.title in ("Zone Chart", "DAS&DAS-E Zip code"):
            continue
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str) and f"/{old}（公制" in c.value:
                    c.value = c.value.replace(f"/{old}（公制", f"/{new}（公制").replace("(cm)/6000）", "(cm)/5000）")
                    n += 1
    return n


def translate_workbook(wb):
    """英文版：模板原文逐格替换为英文；返回未翻译的中文单元格。"""
    missing = []
    for ws in wb.worksheets:
        big = ws.title in ("Zone Chart", "DAS&DAS-E Zip code")
        for row in ws.iter_rows(max_row=4 if big else ws.max_row):  # 分区表 / 偏远邮编只有表头含文字
            for c in row:
                v = c.value
                if isinstance(v, str) and CJK.search(v):
                    if v in TR:
                        if TR[v] is not None:
                            c.value = TR[v]
                    else:
                        missing.append(f"{ws.title}!{c.coordinate}: {v[:60]}")
                if not big and c.number_format and CJK.search(c.number_format):
                    nf = c.number_format
                    for a, b in NUMFMT_EN:
                        nf = nf.replace(a, b)
                    c.number_format = nf
    return missing


def apply_sg_ground_change(wb):
    """SG Ground 运费 ×1.059（样例最大调幅格 ×1.082），返回更新明细统计。"""
    ws = wb["SG Ground"]
    zones = {}
    for col in range(3, 10):
        zones[col] = int(re.sub(r"\D", "", str(ws.cell(2, col).value)))
    pcts, peak = [], None
    for r in range(3, 153):
        w = ws.cell(r, 1).value
        for col in range(3, 10):
            c = ws.cell(r, col)
            if not isinstance(c.value, (int, float)):
                continue
            old = Decimal(str(c.value))
            f = SG_GROUND_PEAK[2] if (zones[col], w) == SG_GROUND_PEAK[:2] else SG_GROUND_FACTOR
            new = (old * f).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            c.value = float(new)
            pct = float(new / old - 1) * 100
            pcts.append(pct)
            if peak is None or pct > peak[0]:
                peak = (pct, zones[col], w)
    return {"n": len(pcts), "avg": sum(pcts) / len(pcts), "mx": peak[0], "z": peak[1], "w": peak[2]}


def update_warehouse_fees(wb, lang):
    ws = wb["库内费用"]
    ws["F11"].value = L[lang]["f11"].format(p=RECV_OVERWEIGHT_NEW)
    if lang == "zh":
        g = ws["G4"].value
        for a, b in zip(G4_ZH_OLD, G4_ZH_NEW):
            assert a in g, a
            g = g.replace(a, b)
        ws["G4"].value = g
    else:
        ws["G4"].value = G4_EN


def rebuild_toc(wb, lang, names):
    t = L[lang]
    ws = wb["目录"]
    old_remarks = [ws.cell(r, 3).value for r in range(10, 22)]   # 模板 12 行说明（库内费用…违禁品）
    remarks = [t["toc_version"]] + old_remarks
    remarks[TOC_ORDER.index("Zone Chart") - 1] = t["toc_zone"]
    remarks[TOC_ORDER.index("DAS&DAS-E Zip code") - 1] = t["toc_das"]
    b_src, c_src = copy.copy(ws["B11"]._style), copy.copy(ws["C11"]._style)
    for i, key in enumerate(TOC_ORDER[1:]):
        r = 10 + i
        b, c = ws.cell(r, 2), ws.cell(r, 3)
        b._style, c._style = copy.copy(b_src), copy.copy(c_src)
        b.value, c.value = names[key], remarks[i]
        b.hyperlink = None
        set_link(b, key)  # 先用中文表名，改名时统一重映射
        ws.row_dimensions[r].height = 30
    # 右上角：客户、报价日期、导出日期
    ws.column_dimensions["E"].width = 16
    info = [(t["lbl_customer"], CUSTOMER), (t["lbl_qdate"], QUOTE_DATE), (t["lbl_exported"], EXPORTED)]
    for i, (k, v) in enumerate(info):
        r = 3 + i
        copy_style(ws["E9"], ws.cell(r, 5))
        ws.cell(r, 5).value = k
        merge_styled(ws, f"F{r}:G{r}", ws["G10"])
        ws.cell(r, 6).value = v
        if isinstance(v, datetime.datetime):
            ws.cell(r, 6).number_format = "yyyy-mm-dd"
        ws.cell(r, 6).alignment = Alignment(horizontal="left", vertical="center")
        ws.row_dimensions[r].height = 18


def rebuild_version_sheet(wb, lang, stats):
    t = L[lang]
    ws = wb["版本更新内容及客户须知"]
    set_link(ws["B1"], "目录")  # 模板此处指向不存在的 'Table of contents'
    # 模板的版本表（版本 / 发布日期 / 生效日期）改为：报价日期 / 导出日期 / 客户（B3:B4、C3:C4、D3:D4 为模板原有合并）
    for col, (h, v) in zip("BCD", ((t["lbl_qdate"], QUOTE_DATE), (t["lbl_exported"], EXPORTED), (t["lbl_customer"], CUSTOMER))):
        ws[f"{col}2"].value = h
        ws[f"{col}3"].value = v
        ws[f"{col}3"].number_format = "yyyy-mm-dd" if isinstance(v, datetime.datetime) else "General"

    # 近期报价更新：列同报价更新记录（生效时间、更新内容、更新说明）；只有价格类（运费、附加费、仓内费、报价说明），分区表、偏远清单的变化不产生记录
    recv_pct = (float(RECV_OVERWEIGHT_NEW) / float(RECV_OVERWEIGHT_OLD) - 1) * 100
    content = {
        "freight": t["upd_freight"].format(**stats),
        "recv": t["upd_recv"].format(o=t["recv_price"].format(p=RECV_OVERWEIGHT_OLD), n=t["recv_price"].format(p=RECV_OVERWEIGHT_NEW), pct=recv_pct),
    }
    rows = [(eff, content[key], link_sheet, note) for eff, key, link_sheet, note in RECENT_UPDATES]
    # 在"客户须知"前插入"近期报价更新"区块（标题 + 说明 + 表头 + 明细 + 2 行空白）
    n = 3 + len(rows) + 2
    insert_rows_keep(ws, 6, n)
    title_src, num_src, head_src = ws[f"B{6 + n}"], ws[f"B{7 + n}"], ws["B2"]
    text_src = {col: ws.cell(7 + n, col) for col in range(3, 20)}   # 须知正文 C:S 的样式
    copy_style(title_src, ws["B6"])
    ws["B6"].value = t["upd_title"]
    ws.row_dimensions[6].height = 16.5

    for col in range(2, 20):
        copy_style(text_src[3], ws.cell(7, col))
    ws["B7"].value = t["upd_cap"]
    ws["B7"].font = Font(name="微软雅黑", size=9, color="FF7F7F7F")
    ws.merge_cells("B7:S7")
    ws.row_dimensions[7].height = 18

    spans = [("B", "C"), ("D", "L"), ("M", "S")]
    for (a, b), h in zip(spans, t["upd_head"]):
        merge_styled(ws, f"{a}8:{b}8", head_src)
        ws[f"{a}8"].value = h
        ws[f"{a}8"].alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[8].height = 16.5

    for i, (eff, text, link_sheet, note) in enumerate(rows):
        r = 9 + i
        for (a, b), v in zip(spans, (eff, text, note)):
            merge_styled(ws, f"{a}{r}:{b}{r}", text_src[3])
            cell = ws[f"{a}{r}"]
            cell.value = v
            cell.alignment = Alignment(horizontal="center" if a == "B" else "left", vertical="center", wrap_text=True)
        set_link(ws[f"D{r}"], link_sheet)
        ws[f"D{r}"].font = Font(name="微软雅黑", size=9, color="FF0563C1", underline="single")
        ws.row_dimensions[r].height = 30
    for r in (9 + len(rows), 10 + len(rows)):
        ws.row_dimensions[r].height = 14.25


def add_channel_notes(wb, lang):
    t = L[lang]
    for name, (row, last) in CHANNEL_LAYOUT.items():
        ws = wb[name]
        assert TR_KEY_OTHER in str(ws.cell(row, 1).value) or lang == "en", (name, ws.cell(row, 1).value)
        insert_rows_keep(ws, row, 1)
        c = ws.cell(row, 1)
        cs = CHANNEL_CARRIERS[name]   # 承运商多于一个时写"承运商：…"，一个时只指向该承运商的列
        c.value = (t["carrier_note"] if len(cs) > 1 else t["carrier_note1"]).format(c=t["sep"].join(cs))
        c.font = Font(name="微软雅黑", size=9, bold=True, color=RED)
        c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        c.fill = PatternFill("solid", fgColor="FFFFF2CC")
        ws.merge_cells(f"A{row}:{last}{row}")
        ws.row_dimensions[row].height = 30
        ws.freeze_panes = "A3"   # 模板个别页冻结在第 155 行，统一为冻结表头


def rebuild_das_sheet(wb):
    """DAS 页按系统真实偏远清单重建：每张清单一组列（偏远 / 超偏远 / 最偏远，清单里没有的等级不出列），最后一列"点击返回目录"。
    样式取模板原单元格；在翻译前调用，表头文字用模板原文，英文版照常走 TR。"""
    ws = wb["DAS&DAS-E Zip code"]
    with open(DAS_JSON, encoding="utf-8") as f:
        data = json.load(f)["lists"]
    keep = {k: (copy.copy(ws[k]._style), ws[k].value) for k in ("A1", "A2", "B2", "C2", "A3", "B3", "H3", "A4", "K1", "K3")}
    back = copy.copy(ws["K1"].hyperlink)
    heights = {r: ws.row_dimensions[r].height for r in (1, 2, 3)}
    for m in list(ws.merged_cells.ranges):
        ws.merged_cells.remove(m)
    ws._cells.clear()
    ws._hyperlinks = []
    for k in list(ws.column_dimensions):
        del ws.column_dimensions[k]

    def put(r, c, key, value=None):
        cell = ws.cell(r, c)
        cell._style = copy.copy(keep[key][0])
        cell.value = keep[key][1] if value is None else value
        return cell

    col = 1
    for name, lid in DAS_LISTS:
        levels = [lv for lv in DAS_LEVELS if data[lid].get(lv[0])]
        put(1, col, "A1", name)
        for j in range(1, len(levels)):
            put(1, col + j, "A1", "")
        if len(levels) > 1:
            ws.merge_cells(start_row=1, start_column=col, end_row=1, end_column=col + len(levels) - 1)
        for j, (code, h2, h3) in enumerate(levels):
            c = col + j
            put(2, c, h2)
            put(3, c, h3)
            for i, z in enumerate(data[lid][code]):
                put(4 + i, c, "A4", z)
            ws.column_dimensions[get_column_letter(c)].width = 30.75
        col += len(levels)
    put(1, col, "K1")
    put(2, col, "K1", "")
    ws.merge_cells(start_row=1, start_column=col, end_row=2, end_column=col)
    back.ref = ws.cell(1, col).coordinate
    ws.cell(1, col).hyperlink = back
    put(3, col, "K3")
    ws.column_dimensions[get_column_letter(col)].width = 12.67
    for r, h in heights.items():
        ws.row_dimensions[r].height = h


def add_split_notes(wb, lang):
    t = L[lang]
    das_last = get_column_letter(wb["DAS&DAS-E Zip code"].max_column - 1)
    for name, last, freeze, key in (("Zone Chart", "AO", "B5", "split_note_zone"),
                                    ("DAS&DAS-E Zip code", das_last, "A6", "split_note_das")):
        ws = wb[name]
        if name == "Zone Chart":             # 列头改为承运商
            for c in ws[1]:
                if isinstance(c.value, str) and c.value.strip() in ZONE_HEAD:
                    c.value = t["sep"].join(ZONE_HEAD[c.value.strip()])
        insert_rows_keep(ws, 1, 2)
        # 第 1 行：数据日期（所选日期当天生效的分区表 / 偏远清单）；第 2 行：分列说明
        for r, text in ((1, t["data_date"].format(d=QUOTE_DATE.strftime("%Y-%m-%d"))), (2, t[key])):
            c = ws.cell(r, 1)
            c.value = text
            c.font = Font(name="微软雅黑", size=10, bold=True, color=RED)
            c.alignment = Alignment(horizontal="left", vertical="center")
            ws.merge_cells(f"A{r}:{last}{r}")
            ws.row_dimensions[r].height = 20
        ws.freeze_panes = freeze


def remap_links(wb, names):
    """统一内部超链接：指向最终表名，并按单元格实际位置重设 ref。"""
    lower = {k.lower(): v for k, v in names.items()}
    bad = []
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for c in row:
                h = c.hyperlink
                if not h:
                    continue
                h.ref = c.coordinate
                if h.location:
                    m = re.match(r"^'?(.*?)'?!(.+)$", h.location)
                    target = lower.get(m.group(1).lower()) if m else None
                    if target is None:
                        bad.append(f"{ws.title}!{c.coordinate} -> {h.location}")
                    else:
                        h.location = f"'{target}'!{m.group(2)}"
    return bad


def fit_rows_en(wb):
    """英文比中文长：按列宽粗估所需行数，必要时加高行（只加不减）。"""
    for ws in wb.worksheets:
        if ws.title in ("Zone Chart", "DAS&DAS-E Zip code"):
            continue
        widths = col_widths(ws)
        merged = {(m.min_row, m.min_col): m for m in ws.merged_cells.ranges}
        inside = {(r, cc) for m in ws.merged_cells.ranges for r in range(m.min_row, m.max_row + 1)
                  for cc in range(m.min_col, m.max_col + 1)} - set(merged)
        need = {}
        for row in ws.iter_rows():
            for c in row:
                if not isinstance(c.value, str) or (c.row, c.column) in inside:
                    continue
                m = merged.get((c.row, c.column))
                if m is None and not c.alignment.wrap_text:
                    continue
                cols = range(m.min_col, m.max_col + 1) if m else [c.column]
                width = sum(widths.get(i, 9.0) for i in cols)
                size = c.font.sz or 11
                cpl = max(4, width * 1.15 * 10 / size)
                lines = sum(max(1, math.ceil(len(seg) / cpl)) for seg in c.value.split("\n"))
                if lines <= 1:
                    continue
                if not c.alignment.wrap_text:
                    al = copy.copy(c.alignment)
                    al.wrap_text = True
                    c.alignment = al
                h = lines * (size * 1.45 + 1) + 2
                rows = range(m.min_row, m.max_row + 1) if m else [c.row]
                have = sum((ws.row_dimensions[r].height or 15) for r in rows)
                if h > have:
                    extra = (h - have) / len(rows)
                    for r in rows:
                        need[r] = max(need.get(r, 0), (ws.row_dimensions[r].height or 15) + extra)
        for r, h in need.items():
            ws.row_dimensions[r].height = round(min(h, 409), 1)


TR_KEY_OTHER = "其他附加费项目"


def build(tpl, lang, outdir, log):
    wb = load_workbook(tpl)
    apply_current_divisor(wb)
    rebuild_das_sheet(wb)
    missing = translate_workbook(wb) if lang == "en" else []
    names = {k: (SHEET_EN[k] if lang == "en" else SHEET_ZH.get(k, k)) for k in TOC_ORDER}
    stats = apply_sg_ground_change(wb)
    update_warehouse_fees(wb, lang)
    rebuild_toc(wb, lang, names)
    rebuild_version_sheet(wb, lang, stats)
    add_channel_notes(wb, lang)
    add_split_notes(wb, lang)
    if lang == "en":
        fit_rows_en(wb)
    for k in TOC_ORDER:
        wb[k].title = names[k]
    bad = remap_links(wb, {**{k: names[k] for k in TOC_ORDER}, **{names[k]: names[k] for k in TOC_ORDER}})
    wb.active = 0
    fname = f"ShipSage_Rate_Card_{CUSTOMER.replace(' ', '_')}_{QUOTE_DATE:%Y-%m-%d}_{lang}.xlsx"   # 文件名用所选日期
    path = os.path.join(outdir, fname)
    try:
        wb.save(path)
    except PermissionError:
        path = path[:-5] + "_v2.xlsx"
        wb.save(path)
    log.append(f"[{lang}] saved {path}")
    log.append(f"[{lang}] SG Ground stats {stats}")
    log.append(f"[{lang}] untranslated cells: {len(missing)}")
    log.extend(f"    {m}" for m in missing)
    log.append(f"[{lang}] unresolved links: {bad}")
    return path


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    args = [a for a in sys.argv[1:] if not a.startswith("--log=")]
    logf = next((a[6:] for a in sys.argv[1:] if a.startswith("--log=")), None)
    tpl = args[0] if args else os.path.join(here, "..", "..", "..", "2025仓盛海外仓服务报价表-S1 2024.12.30.xlsx")
    outdir = args[1] if len(args) > 1 else here
    log = []
    for lang in ("zh", "en"):
        build(tpl, lang, outdir, log)
    text = "\n".join(log)
    if logf:
        with open(logf, "w", encoding="utf-8") as f:
            f.write(text + "\n")
    print(text.encode("ascii", "replace").decode("ascii"))


if __name__ == "__main__":
    main()
