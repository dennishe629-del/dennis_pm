# -*- coding: utf-8 -*-
"""生成标准报价 demo 的导入模板（13 类 14 份 + 1 份标红错误文件），并把清单 / 校验结果写进 ../billing-templates.js 的数据块。

口径：d:/code/tmp/qt/spec_1116c.md S2 / S3，review-pending-20261116.md §Q2 / §Q3。
数据：全部来自 demo 的生产只读导出（billing-std-prices.js 的 PX、billing-std-data.js 的 SD、
billing-charge-methods.js 的 CM），用 node 把这些 JS 数据导出成 JSON 后读取。
2026-11-17 PM 决定去掉 ADMIN 分区 / 偏远维护：分区表 / 偏远清单导入模板（TPL-ZONE / TPL-DAS）不再生成（口径 d:/code/tmp/qt/spec_dropT2.md）。

用法：python build_templates.py      （需要 node 和 openpyxl）
"""
import json
import os
import re
import subprocess
from datetime import datetime
from decimal import Decimal

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.dirname(HERE)                      # demo/quotation
JS_OUT = os.path.join(DEMO, 'billing-templates.js')
TODAY = '2026-11-16'                               # 演示"今天"，取当前价格段用
BUILT = datetime.now().strftime('%Y-%m-%d %H:%M')
PCT = 30                                           # ±30% 警告比例（系统参数）

# ---------------------------------------------------------------- 读 JS 数据
NODE = r"""
const fs=require('fs'),vm=require('vm'),D=process.argv[1];
const ctx={console};ctx.window=ctx;vm.createContext(ctx);
for(const f of ['billing-std-prices.js','billing-std-data.js','billing-charge-methods.js']){
  vm.runInContext(fs.readFileSync(D+'/'+f,'utf8').replace(/^(const|let) (\w+)\s*=/mg,'var $2 ='),ctx,{filename:f});
}
const svcs=['3349','3338'];
const out={fv:ctx.SD.fv,cfg62:ctx.SD.cfg['62'],base:{},sur:{'3349':ctx.PX.sur['3349']},wh:ctx.PX.wh,
  cm:Object.fromEntries(Object.entries(ctx.CM).map(([k,v])=>[k,{code:v.code,zh:v.zh,st:v.st}]))};
for(const s of svcs) out.base[s]=ctx.PX.base[s];
process.stdout.write(JSON.stringify(out));
"""
SRC = json.loads(subprocess.run(['node', '-e', NODE, DEMO], capture_output=True, check=True).stdout.decode('utf8'))
FV = {f['id']: f for f in SRC['fv']}
CMS = {int(k): v for k, v in SRC['cm'].items()}


# ---------------------------------------------------------------- 校验规则（review-pending §Q3 原文）
R = lambda lv, zh, en: {'lv': lv, 'zh': zh, 'en': en}
RULES = {
    'all': [
        R('E', '必须用本页下载的模板：模板类型、服务要和当前操作一致，表头和工作表名不能改',
          'Use the template downloaded from this page: the template type and service must match the current operation; do not change headers or sheet names'),
    ],
    'price': [
        R('E', '价格是数字、≥ 0、最多 2 位小数，必填格子不能为空',
          'Prices must be numbers, ≥ 0, with at most 2 decimal places; required cells cannot be empty'),
        R('W', '新价比当前价变化超过 ±%d%%（比例为系统参数，可配置）' % PCT,
          'New price differs from the current price by more than ±%d%% (a configurable system parameter)' % PCT),
        R('W', '新价为 0（当前价不为 0）', 'New price is 0 (current price is not 0)'),
    ],
    'base': [
        R('E', '分区列和该服务当前的分区一致，不能增删分区列', 'Zone columns must match the service\'s current zones; zone columns cannot be added or removed'),
        R('E', '重量行单位只能是 oz 或 lb；同一单位内重量不重复、从小到大', 'Weight unit must be oz or lb; within a unit, weights must be unique and ascending'),
        R('W', '和当前相比新增或删除的重量档，在差异预览里单独列出；删除需要确认', 'Weight tiers added or removed compared with the current rates are listed separately in the diff preview; removals need confirmation'),
        R('W', '同一分区里，重量更大的价格反而更低', 'Within a zone, a heavier weight has a lower price'),
    ],
    'sur': [
        R('E', '附加费编码必须存在；名称以编码为准', 'The surcharge code must exist; the name follows the code'),
        R('E', '计费条件列不能改', 'The condition column cannot be changed'),
        R('E', '同一编码 + 条件 + 商业 / 住宅的日期段不重叠；开始日期不早于生效时间，结束日期不早于开始日期',
          'Date ranges of the same code + condition + commercial / residential must not overlap; start date cannot be earlier than the effective time, end date cannot be earlier than the start date'),
    ],
    'wh': [
        R('E', '报价项（键）必须是这个服务已有的；导入只改价格，新增和删除报价项只能在页面上做',
          'Quote items (keys) must already exist in this service; import only changes prices — add or remove quote items on the page'),
        R('N', '按 PM 决定，不按计费方式清单检查缺项、多余项、0 价', 'Per PM decision, missing / extra items and 0 prices are not checked against the charge method item list'),
    ],
    'dv': [
        R('E', '系数 > 0；分档时阈值和两档系数必填；门槛填写时 > 0', 'Divisor > 0; when tiered, the threshold and both divisors are required; the minimum volume, if filled, must be > 0'),
    ],
    'note': [
        R('N', '校验未通过时列出"行号 / 列 / 问题 / 填的值"，可以下载标红的错误文件', 'When validation fails, the row / column / problem / value are listed and a file with errors marked in red can be downloaded'),
    ],
}


def rules_for(kind):
    rs = list(RULES['all'])
    if kind in ('base', 'sur', 'wh'):
        rs += RULES['price']
    rs += RULES.get(kind, [])
    return rs + RULES['note']


# ---------------------------------------------------------------- 样式
F_LOCK = PatternFill('solid', fgColor='D9D9D9')      # 不可改：灰底
F_HEAD = PatternFill('solid', fgColor='BFBFBF')
F_EDIT_HEAD = PatternFill('solid', fgColor='DDEBF7')
F_ERR = PatternFill('solid', fgColor='FFC7CE')
F_WARN = PatternFill('solid', fgColor='FFEB9C')
F_TITLE = PatternFill('solid', fgColor='2878FF')
FONT_ERR = Font(color='9C0006')
B = Side(style='thin', color='A6A6A6')
BORDER = Border(left=B, right=B, top=B, bottom=B)
WRAP = Alignment(wrap_text=True, vertical='top')
SHEET_INFO, SHEET_DATA = '填写说明 Instructions', '数据 Data'


def dec_places(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return 0
    e = Decimal(repr(v)).normalize().as_tuple().exponent
    return -e if e < 0 else 0


def cur_seg(segs):
    return next(s for s in segs if s['st'][:10] <= TODAY <= s['en'])


def r2(v):
    return float(Decimal(str(v)).quantize(Decimal('0.01')))


def pct(new, old):
    return (new - old) / old * 100 if old else None


# ---------------------------------------------------------------- 写工作簿
def info_sheet(wb, meta, rows_extra=None, error_list=None):
    ws = wb.active
    ws.title = SHEET_INFO
    ws.column_dimensions['A'].width = 22
    ws.column_dimensions['B'].width = 70
    ws.column_dimensions['C'].width = 80
    r = 1
    ws.cell(r, 1, meta['title_zh'] + ' / ' + meta['title_en']).font = Font(bold=True, size=14, color='FFFFFF')
    for c in range(1, 4):
        ws.cell(r, c).fill = F_TITLE
    r += 2
    ws.cell(r, 1, '项目 Item').font = Font(bold=True)
    ws.cell(r, 2, '中文').font = Font(bold=True)
    ws.cell(r, 3, 'English').font = Font(bold=True)
    for c in range(1, 4):
        ws.cell(r, c).fill = F_HEAD
    r += 1
    for k, zh, en in meta['kv']:
        ws.cell(r, 1, k).font = Font(bold=True)
        ws.cell(r, 2, zh).alignment = WRAP
        ws.cell(r, 3, en).alignment = WRAP
        r += 1
    r += 1
    for title_zh, title_en, lv in (('校验规则 · 错误（阻止导入）', 'Validation · Errors (block the import)', 'E'),
                                   ('校验规则 · 警告（逐条确认后继续）', 'Validation · Warnings (confirm each to continue)', 'W'),
                                   ('说明', 'Notes', 'N')):
        items = [x for x in rules_for(meta['kind']) if x['lv'] == lv]
        if not items:
            continue
        ws.cell(r, 1, title_zh + ' / ' + title_en).font = Font(bold=True, color='9C0006' if lv == 'E' else ('9C5700' if lv == 'W' else '000000'))
        r += 1
        for i, x in enumerate(items, 1):
            ws.cell(r, 1, '%s%d' % (lv, i))
            ws.cell(r, 2, x['zh']).alignment = WRAP
            ws.cell(r, 3, x['en']).alignment = WRAP
            r += 1
        r += 1
    for zh, en in (rows_extra or []):
        ws.cell(r, 2, zh).alignment = WRAP
        ws.cell(r, 3, en).alignment = WRAP
        r += 1
    if error_list:
        r += 1
        ws.cell(r, 1, '错误清单 / Error list').font = Font(bold=True, color='9C0006')
        r += 1
        for c, h in enumerate(('行号 · 列 Row · Column', '问题 / 填的值', 'Problem / Value'), 1):
            ws.cell(r, c, h).font = Font(bold=True)
            ws.cell(r, c).fill = F_HEAD
        r += 1
        for e in error_list:
            v = '' if e['value'] is None else e['value']
            ws.cell(r, 1, '%s · %s' % (e['row'], e['col']))
            ws.cell(r, 2, '%s；填的值：%s' % (e['zh'], v)).alignment = WRAP
            ws.cell(r, 3, '%s; value: %s' % (e['en'], v)).alignment = WRAP
            for c in range(1, 4):
                ws.cell(r, c).fill = F_ERR
            r += 1
    for row in ws.iter_rows(min_row=1, max_row=r):
        for c in row:
            if c.alignment is None or not c.alignment.wrap_text:
                c.alignment = Alignment(vertical='top', wrap_text=True)
    return ws


def data_sheet(wb, headers, rows, locked_cols, widths, num_cols=(), header_row=1, pre_rows=None):
    ws = wb.create_sheet(SHEET_DATA)
    if pre_rows:
        for i, (text, span, height) in enumerate(pre_rows, 1):
            ws.cell(i, 1, text).alignment = Alignment(wrap_text=True, vertical='top')
            ws.merge_cells(start_row=i, start_column=1, end_row=i, end_column=span)
            ws.row_dimensions[i].height = height
    for c, h in enumerate(headers, 1):
        cell = ws.cell(header_row, c, h)
        cell.font = Font(bold=True)
        cell.fill = F_HEAD if c in locked_cols else F_EDIT_HEAD
        cell.border = BORDER
        cell.alignment = Alignment(wrap_text=True, vertical='center', horizontal='center')
    ws.row_dimensions[header_row].height = 30
    for i, row in enumerate(rows, header_row + 1):
        for c, v in enumerate(row, 1):
            cell = ws.cell(i, c, v)
            cell.border = BORDER
            if c in locked_cols:
                cell.fill = F_LOCK
            if c in num_cols and isinstance(v, (int, float)) and not isinstance(v, bool):
                cell.number_format = '0.00' if dec_places(v) <= 2 else '0.000'
            elif isinstance(v, str):
                cell.number_format = '@'
    for c, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(c)].width = w
    ws.freeze_panes = ws.cell(header_row + 1, 1)
    return ws


def save(wb, name):
    wb.save(os.path.join(HERE, name))


FILES, RESULTS = {}, {}


def base_kv(svc, fv, extra):
    f = FV[fv]
    return [
        ('模板标识 Template ID', extra['tid'] + '（文件名里的标识，不要改）', extra['tid'] + ' (identifier in the file name — do not change)'),
        ('模板类型 Type', extra['type_zh'], extra['type_en']),
        ('Service ID', str(svc) if svc else '—', str(svc) if svc else '—'),
        ('服务名 Service Name', extra.get('svc_name', '—'), extra.get('svc_name', '—')),
        ('Fee Version ID', str(fv) if fv else '—', str(fv) if fv else '—'),
        ('版本名称 Version', f['n'] if fv else '—', f['n'] if fv else '—'),
    ] + extra.get('more', []) + [
        ('下载时间 Downloaded', BUILT, BUILT),
        ('数据来源 Source', '生产只读导出（价格 2026-11-13，演示数据）', 'Read-only production export (prices as of 2026-11-13, demo data)'),
    ]


# （旧的单类型基础运费 / 附加费模板已删除：运费模板由 billing-ship-tpl.js 在页面里按所选费用组现场生成）


# ---------------------------------------------------------------- 仓内费：每种计费方式一份
WH_PLAN = [(4, 2), (68, 3), (8, 4), (70, 5), (44, 6), (61, 12), (72, 7), (37, 11), (20, 9), (30, 10)]   # (费用版本, 计费方式)
REPLACED = []


def wh_version(fv, cm):
    """spec 给的版本若不在 PX.wh 里，换同计费方式、PX 里有数据、客户最多的版本"""
    f = FV.get(fv)
    if f and f['m'] == cm and str(f['s']) in SRC['wh']:
        return fv, None
    cands = sorted([x for x in SRC['fv'] if x['m'] == cm and str(x['s']) in SRC['wh']], key=lambda x: -x['cust'])
    new = cands[0]['id']
    return new, '规定版本 %s 在 PX 中没有数据，换成同计费方式的 %s' % (fv, new)


def safe(s):
    return re.sub(r'[\\/:*?"<>|]+', '-', s)


def build_wh(fv0, cm):
    fv, why = wh_version(fv0, cm)
    if why:
        REPLACED.append(why)
    f = FV[fv]
    svc = f['s']
    rows_src = [r for r in SRC['wh'][str(svc)] if r[4][:10] <= TODAY <= r[5]]
    headers = ['报价项 Item', '键 Key', '单位 Unit', '当前单价 Current Price', '当前生效起 Current Since', '新单价 New Price']
    rows = [[n, str(k), u, p, st[:10], p] for n, k, p, u, st, en in rows_src]
    key = 'wh-%d' % fv0
    c = CMS[cm]
    tid = 'TPL-WH-%d' % fv0
    meta_extra = {'tid': tid, 'svc_name': f['n'], 'type_zh': '仓内费', 'type_en': 'Warehouse fees',
                  'more': [('计费方式 Charge Method', '%d · %s（%s）' % (cm, c['zh'], c['code']), '%d · %s' % (cm, c['code'])),
                           ('报价项 Items', '当前生效 %d 项' % len(rows), '%d items currently in effect' % len(rows))]}
    notes = [
        ('填写方法：只改"新单价"（美元，最多 2 位小数）。报价项、键、单位不能改（灰底）；不能在这里新增或删除报价项，要增删请在页面上操作。',
         'How to fill: change only "New Price" (USD, at most 2 decimals). Item, key and unit cannot be changed (grey); quote items cannot be added or removed here — do that on the page.'),
    ]
    if why:
        notes.append(('版本替换：' + why, 'Version replaced: spec version %s has no price data in PX; using %s with the same charge method.' % (fv0, fv)))
    meta = {'kind': 'wh', 'title_zh': '仓内费导入模板', 'title_en': 'Warehouse Fee Import Template', 'kv': base_kv(svc, fv, meta_extra)}
    wb = Workbook()
    info_sheet(wb, meta, notes)
    data_sheet(wb, headers, rows, {1, 2, 3, 4, 5}, [52, 34, 22, 14, 14, 13], num_cols={4, 6})
    fn = '%s_%s_仓内费.xlsx' % (tid, safe(c['code']))
    save(wb, fn)
    FILES[key] = {'file': 'templates/' + fn, 'kind': 'wh', 'zh': '仓内费 · ' + c['zh'], 'en': 'Warehouse fees · ' + c['code'],
                  'svc': svc, 'fv': fv, 'cm': cm, 'svcName': f['n'], 'fvName': f['n'], 'tid': tid, 'replaced': why}
    RESULTS[key] = {'ok': True, 'errors': [], 'warnings': [], 'stats': {'rows': len(rows), 'changed': 0, 'added': 0, 'removed': 0}}


# ---------------------------------------------------------------- main
def main():
    for f in os.listdir(HERE):
        if f.startswith('TPL-') and f.endswith('.xlsx'):
            os.remove(os.path.join(HERE, f))
    for fv, cm in WH_PLAN:
        build_wh(fv, cm)

    data = {'built': BUILT, 'pct': PCT, 'files': FILES, 'results': RESULTS, 'rules': RULES}
    blob = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    js = open(JS_OUT, encoding='utf8').read()
    js2, n = re.subn(r'/\*<TPL-DATA>\*/.*?/\*</TPL-DATA>\*/', lambda m: '/*<TPL-DATA>*/' + blob + '/*</TPL-DATA>*/', js, flags=re.S)
    assert n == 1, 'billing-templates.js 里找不到 TPL-DATA 数据块'
    open(JS_OUT, 'w', encoding='utf8', newline='\n').write(js2)
    for k, v in FILES.items():
        r = RESULTS[k]
        print('%-22s %-60s ok=%s err=%d warn=%d rows=%d changed=%d' % (k, v['file'], r['ok'], len(r['errors']), len(r['warnings']), r['stats']['rows'], r['stats']['changed']))
    print('replaced:', REPLACED or 'none')


if __name__ == '__main__':
    main()
