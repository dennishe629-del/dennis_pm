# 生成 OnTrac US 标准报价的 staging 配置：直接导库用的 Excel（service / 运费 / 附加费 / 材积 / 新费用编码描述）+ 分区、偏远邮编 ADMIN 导入文件
# 用法：python -I gen_ontrac_us.py <报价xlsx> <输出目录> [service_id] [zone_chart_type_id] [偏远type_id]
# 所有金额直接读报价单单元格，不手工录入。
import sys, os, re, json, datetime
import openpyxl
from openpyxl.styles import Alignment

sys.stdout.reconfigure(encoding='utf-8')
SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
wb = openpyxl.load_workbook(SRC, data_only=True)
us = wb['US-OnTrac']

SERVICE_NAME = 'OnTrac Ground-Shipping Fee-20261112-US'
NEW_CODE = '__NEW_CODE__'  # 新渠道代码，开发给出后替换
START = '2026-11-12 00:00:00'
END = '2099-12-31 23:59:59'
PEAK_END = '2027-01-15 23:59:59'


def cell(ref):
    return us[ref].value


def num(ref):
    v = cell(ref)
    assert isinstance(v, (int, float)), f'{ref} 不是数字: {v!r}'
    return round(float(v), 2)


# ---------- 1. 运费 ----------
hdr = [us.cell(8, c).value for c in range(4, 11)]
assert hdr == [2, 3, 4, 5, 6, 7, 8], f'分区表头不对: {hdr}'
assert cell('B8') == 'lb', cell('B8')
rates = []  # (weight_lb, zone, fee)
for r in range(9, 159):
    w = us.cell(r, 2).value
    assert w == r - 8, f'B{r} 重量不连续: {w}'
    for i, z in enumerate(hdr):
        v = us.cell(r, 4 + i).value
        assert isinstance(v, (int, float)), f'行{r} zone{z} 不是数字'
        rates.append((w, z, round(float(v), 2)))
assert len(rates) == 150 * 7

# ---------- 2. 附加费 ----------
# 先核对报价单标签，防止行号错位
def expect(ref, text):
    v = str(cell(ref) or '')
    assert text.lower() in v.lower(), f'{ref} 期望含 "{text}"，实际 "{v[:60]}"'


expect('B162', 'Billable Weight'); expect('D162', '/ 194')
expect('B165', 'Residential Surcharge')
expect('B166', 'Delivery Area Surcharge'); expect('I166', 'Commercial'); expect('I167', 'Residential')
expect('B168', 'Extend Delivery Area'); expect('I168', 'Commercial'); expect('I169', 'Residential')
expect('B170', 'Additional Handling-Weight'); expect('D170', '> 50 pounds')
expect('B174', 'Additional Handling-Dimension'); expect('D174', '48 inches'); expect('D174', 'Width > 30'); expect('D174', '8640')
expect('B178', 'Additional Handling-Packaging')
expect('B182', 'Large Package Surcharge-Commercial'); expect('D182', '72 inches'); expect('D182', '17,280'); expect('D182', '110 pounds')
expect('B186', 'Large Package Surcharge-Residential')
expect('B190', 'Over Maximum Limits'); expect('D190', '150 pounds'); expect('D190', '108 inches'); expect('D190', '165 inches')
expect('B191', 'Demand Surcharge-Additional Handling'); expect('D191', '2026.9.26-2027.1.15')
expect('B192', 'Demand Surcharge-Large Package'); expect('D192', '2026.9.26-2027.1.15')
expect('B194', 'Residential Demand Surcharge'); expect('D194', '2026.10.24-2027.1.15')
expect('B195', 'Address Correction')
expect('B197', 'Signature Service')
for base in (170, 174, 178, 182, 186):
    for k, z in enumerate(['zone 2', 'zone 3-4', 'zone 5-6', 'zone 7-8']):
        expect(f'I{base + k}', z)

sig = re.search(r'\$\s*([0-9.]+)', str(cell('I197')))
assert sig, cell('I197')
SIG = round(float(sig.group(1)), 2)

TIERS = [('2', 2, 2, 'zone2'), ('3T4', 3, 4, 'zone3-zone4'), ('5T6', 5, 6, 'zone5-zone6'), ('7T8', 7, 8, 'zone7-zone8')]

fees = []  # dict rows for app_shipsage_fee_rate


def add(fee_group, code, carrier, fee_type, com, res, fee, src, start=START, end=END, rate_shopping=1):
    fees.append(dict(fee_group=fee_group, fee_code=code, carrier=carrier, fee_type=fee_type, commercial=com,
                     residential=res, fee=fee, src=src, start=start, end=end, rate_shopping=rate_shopping))


def zt(cond, lo, hi):
    d = dict(cond); d['min_zone'] = lo; d['max_zone'] = hi
    return json.dumps(d, separators=(',', ':'))


add('Residential Surcharge', 'RES', 'RES', '', 0, 1, num('I165'), 'I165')
add('Delivery Area Surcharge Commercial', 'RDC', 'RDC', '{"AreaSurchargeZip":"RDC"}', 1, 0, num('J166'), 'J166')
add('Delivery Area Surcharge Residential', 'RDR', 'RDR', '{"AreaSurchargeZip":"RDR"}', 0, 1, num('J167'), 'J167')
add('Delivery Area Surcharge Commercial - Extended', 'LDC', 'LDC', '{"AreaSurchargeZip":"LDC"}', 1, 0, num('J168'), 'J168')
add('Delivery Area Surcharge Residential - Extended', 'LDR', 'LDR', '{"AreaSurchargeZip":"LDR"}', 0, 1, num('J169'), 'J169')
for k, (sfx, lo, hi, _) in enumerate(TIERS):
    add('Additional Handling Charge', f'AHW-{sfx}', 'AHW', zt({'min_weight': '800.01'}, lo, hi), 1, 1, num(f'J{170 + k}'), f'J{170 + k}')
    add('Additional Handling Charge', f'AHL-{sfx}', 'AHL', zt({'min_length': '48.01', 'max_length': '96'}, lo, hi), 1, 1, num(f'J{174 + k}'), f'J{174 + k}')
    add('Additional Handling Charge', f'AHS-{sfx}', 'AHS', zt({'min_width': '30.01'}, lo, hi), 1, 1, num(f'J{174 + k}'), f'J{174 + k}')
    add('Additional Handling Charge', f'AHV8640-{sfx}', 'AHV', zt({'min_volume': '8640.01'}, lo, hi), 1, 1, num(f'J{174 + k}'), f'J{174 + k}')
    # AHC 条件串照抄说明表原样（客户报价页按 fee_code + fee_type 字符串精确匹配说明）
    add('Additional Handling Charge', f'AHC-{sfx}', 'AHC', f'{{"is_ahc": 1, "max_zone": {hi}, "min_zone": {lo}}}', 1, 1, num(f'J{178 + k}'), f'J{178 + k}')
    add('Large Package Surcharge', f'LLC72-{sfx}', 'LLC', zt({'min_length': '72.01'}, lo, hi), 1, 0, num(f'J{182 + k}'), f'J{182 + k}')
    add('Large Package Surcharge', f'LVS-{sfx}', 'LVS', zt({'min_volume': '17280.01'}, lo, hi), 1, 0, num(f'J{182 + k}'), f'J{182 + k}')
    add('Large Package Surcharge', f'LWS-{sfx}', 'LWS', zt({'min_weight': '1760.01'}, lo, hi), 1, 0, num(f'J{182 + k}'), f'J{182 + k}')
    add('Large Package Surcharge', f'LLR72-{sfx}', 'LLR', zt({'min_length': '72.01'}, lo, hi), 0, 1, num(f'J{186 + k}'), f'J{186 + k}')
    add('Large Package Surcharge', f'LVR-{sfx}', 'LVR', zt({'min_volume': '17280.01'}, lo, hi), 0, 1, num(f'J{186 + k}'), f'J{186 + k}')
    add('Large Package Surcharge', f'LWR-{sfx}', 'LWR', zt({'min_weight': '1760.01'}, lo, hi), 0, 1, num(f'J{186 + k}'), f'J{186 + k}')
add('Over Maximum', 'OVX', 'OVX', '{"min_weight":"2400.01"}', 1, 1, num('I190'), 'I190')
add('Over Maximum', 'OML', 'OML', '{"min_length":"108.01"}', 1, 1, num('I190'), 'I190')
add('Over Maximum', 'OVR', 'OVR', '{"min_girth":"165.01"}', 1, 1, num('I190'), 'I190')
add('Demand Surcharge - Additional Handling', 'SAH', 'SAH', '', 1, 1, num('I191'), 'I191', end=PEAK_END)
add('Demand Surcharge - Large Package', 'SLP', 'SLP', '', 1, 1, num('I192'), 'I192', end=PEAK_END)
add('Demand Surcharge - Residential', 'PSR', 'PSR', '', 0, 1, num('I194'), 'I194', end=PEAK_END)
add('Delivery Confirmation Signature', 'DCS', 'DCS', '{"signature_type":"direct"}', 0, 1, SIG, 'I197')
add('Delivery Confirmation Signature Commercial', 'CSG', 'CSG', '{"signature_type":"direct"}', 1, 0, SIG, 'I197')
add('Address Correction', 'ADC', 'ADC', '', 1, 1, num('I195'), 'I195', rate_shopping=0)

# 新费用编码（现网 condition_desc 里没有，阈值与现有码不同）
new_desc = []
for sfx, lo, hi, zl in TIERS:
    new_desc.append(('Additional Handling Charge', '操作附加费', f'AHV8640-{sfx}', 'AHV', zt({'min_volume': '8640.01'}, lo, hi),
                     f'操作附加费：体积 > 8640立方英寸，{zl}', f'Additional Handling Surcharge: Volume> 8640 cubic inches,{zl}'))
    new_desc.append(('Large Package Surcharge', '大包裹附加费', f'LLC72-{sfx}', 'LLC', zt({'min_length': '72.01'}, lo, hi),
                     f'大包裹附加费-商业：最长边>72英寸，{zl}', f'Large Package Surcharge-Commercial：Longest side > 72 inches,{zl}'))
    new_desc.append(('Large Package Surcharge', '大包裹附加费', f'LLR72-{sfx}', 'LLR', zt({'min_length': '72.01'}, lo, hi),
                     f'大包裹附加费-住宅：最长边>72英寸，{zl}', f'Large Package Surcharge-Residential: Longest side > 72 inches,{zl}'))

# ---------- 3. 直接导入数据库用的 Excel（表头 = 数据库字段名）----------
SID = int(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3] else None  # 建好 service 后传入


DATE_COLS = ('start_date', 'end_date')


def write_table(fname, table, cols, data, text_cols=()):
    # 日期列写成真正的日期时间单元格（文本日期导入后会变成 0000-00-00，2026-11-13 实测）
    o = openpyxl.Workbook(); w = o.active; w.title = table[:31]
    w.append(cols)
    di = [i for i, c in enumerate(cols) if c in DATE_COLS]
    for row in data:
        row = list(row)
        for i in di:
            row[i] = datetime.datetime.strptime(row[i], '%Y-%m-%d %H:%M:%S')
        w.append(row)
    for i, c in enumerate(cols, 1):
        if c in DATE_COLS:
            for r in range(2, len(data) + 2):
                w.cell(r, i).number_format = 'yyyy-mm-dd hh:mm:ss'
        elif c in text_cols:
            for r in range(2, len(data) + 2):
                w.cell(r, i).number_format = '@'
    try:
        o.save(os.path.join(OUT, fname))
    except PermissionError:
        print(f'  ! {fname} 被占用（Excel 打开中），未覆盖')


sid = SID if SID else None
for f in os.listdir(OUT):
    if False:
        os.remove(os.path.join(OUT, f))
if False: write_table('01_app_shipsage_service.xlsx', 'app_shipsage_service',
            ['service_name', 'service_code', 'comments', 'created_by', 'updated_by'],
            [[SERVICE_NAME, NEW_CODE, SERVICE_NAME, 0, 0]])
write_table('02_app_shipsage_shipping_fee_rate.xlsx', 'app_shipsage_shipping_fee_rate',
            ['service_id', 'weight', 'unit', 'zone', 'fee', 'start_date', 'end_date'],
            [[sid, w, 'lb', z, f, START, END] for w, z, f in sorted(rates, key=lambda t: (t[1], t[0]))], text_cols=('start_date', 'end_date'))
write_table('03_app_shipsage_fee_rate.xlsx', 'app_shipsage_fee_rate',
            ['service_id', 'fee_group', 'fee_code', 'fee_code_carrier', 'fee_type', 'commercial', 'residential',
             'additional', 'rate_shopping', 'fee', 'start_date', 'end_date'],
            [[sid, x['fee_group'], x['fee_code'], x['carrier'], (x['fee_type'] or None), x['commercial'], x['residential'],
              1, x['rate_shopping'], x['fee'], x['start'], x['end']] for x in fees],
            text_cols=('fee_type', 'start_date', 'end_date'))


# ---------- 少量配置写进 SQL 文件的自动段（材积 → 00，新费用编码说明 → 01）----------
def sq(v):
    return 'NULL' if v is None else "'" + str(v).replace("'", "''") + "'"


def put_auto(fname, tag, body):
    path = os.path.join(OUT, fname)
    txt = open(path, encoding='utf-8', newline='').read()
    b0, b1 = f'-- <<AUTO {tag}>>', f'-- <<END {tag}>>'
    i, j = txt.index(b0), txt.index(b1)
    open(path, 'w', encoding='utf-8', newline='').write(txt[:i + len(b0)] + chr(10) + body + txt[j:])


DIVISOR = int(re.search(r'/\s*(\d+)', us['D162'].value).group(1))
put_auto('00_新建service_材积.sql', '材积', f"""INSERT INTO `app.shipsage.com`.app_shipsage_service_quote (service_id, name, `index`, quote, unit, start_date, end_date, created_by, updated_by)
SELECT s.service_id, 'OnTrac Ground-Dimension Weight Divisor', 'Dimension Weight Divisor', {DIVISOR}, 'Voume Weight(LBS) = length(in)*width(in)*height(in)/Divisor', '{START}', '{END}', 0, 0
  FROM `app.shipsage.com`.app_shipsage_service s
 WHERE s.service_name = '{SERVICE_NAME}' AND s.deleted = 0
   AND NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_service_quote q WHERE q.service_id = s.service_id AND q.deleted = 0);
""")
DCOLS = ['fee_group', 'fee_group_cn', 'fee_code', 'fee_code_carrier', 'fee_type', 'condition_desc_cn', 'condition_desc_en']
rows = (chr(10) + 'UNION ALL ').join('SELECT ' + ', '.join(sq(v) + (f' AS {c}' if n == 0 else '') for c, v in zip(DCOLS, d)) for n, d in enumerate(new_desc))
put_auto('01_费用组与渠道配置.sql', '新费用编码说明', f"""INSERT INTO `app.shipsage.com`.app_shipsage_fee_code_condition_desc (fee_group, fee_group_cn, fee_code, fee_code_carrier, fee_type, condition_desc_cn, condition_desc_en)
SELECT v.* FROM (
{rows}
) v
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc x WHERE x.fee_code = v.fee_code AND x.deleted = 0);
""")

# ---------- 4/5. 分区、偏远邮编：直接导入数据库（表头 = 字段名）----------
# 类型 id 由 04 SQL 建出后传入：argv[4] = zone_chart_type_id，argv[5] = 偏远 type_id
ZONE_TYPE = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4] else None
DAS_TYPE = int(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5] else None
WH = {'SG-MDW1': 100, 'SG-ONT5': 130}   # Production.GT_Warehouse.warehouse_id
zc = wb['Zone Chart']
h = [zc.cell(2, c).value for c in (2, 3)]
assert h[0].startswith('SG-MDW1') and h[1].startswith('SG-ONT5'), h
zsrc = []
for r in zc.iter_rows(min_row=3, values_only=True):
    if r[0] is None:
        continue
    z = str(r[0]).strip().zfill(5)
    assert re.fullmatch(r'\d{5}', z), z
    zsrc.append((z, int(r[1]), int(r[2])))
nz = len(zsrc)
zrows = [[z, z, WH['SG-MDW1'], ZONE_TYPE, m, START, END] for z, m, o in sorted(zsrc)] +         [[z, z, WH['SG-ONT5'], ZONE_TYPE, o, START, END] for z, m, o in sorted(zsrc)]
write_table('05_app_shipsage_zone_chart.xlsx', 'app_shipsage_zone_chart',
            ['zip_range_start', 'zip_range_end', 'warehouse_id', 'zone_chart_type_id', 'zone', 'start_date', 'end_date'],
            zrows, text_cols=('zip_range_start', 'zip_range_end', 'start_date', 'end_date'))

ds = wb['DAS&DAS-E Zip code']
assert 'Delivery Area Surcharge' == ds['A2'].value and 'Extend' in ds['B2'].value
das, edas, seen = [], [], set()
for r in ds.iter_rows(min_row=3, values_only=True):
    if r[0] is not None:
        z = str(r[0]).strip().zfill(5); assert re.fullmatch(r'\d{5}', z) and z not in seen; seen.add(z); das.append(z)
for r in ds.iter_rows(min_row=3, values_only=True):
    if len(r) > 1 and r[1] is not None:
        z = str(r[1]).strip().zfill(5); assert re.fullmatch(r'\d{5}', z) and z not in seen; seen.add(z); edas.append(z)
nd, ne = len(das), len(edas)
write_table('06_app_shipsage_area_surcharge_zip.xlsx', 'app_shipsage_area_surcharge_zip',
            ['type_id', 'zip_code', 'fee_code_commercial', 'fee_code_residential', 'start_date', 'end_date'],
            [[DAS_TYPE, z, 'RDC', 'RDR', START, END] for z in sorted(das)] + [[DAS_TYPE, z, 'LDC', 'LDR', START, END] for z in sorted(edas)],
            text_cols=('zip_code', 'start_date', 'end_date'))

print(f'运费 {len(rates)} 行, 附加费 {len(fees)} 行, 新费用编码 {len(new_desc)}, 签名费 {SIG}')
print(f'分区 {nz} 个邮编, DAS {nd}, DAS-E {ne}')
print('输出:', OUT)
