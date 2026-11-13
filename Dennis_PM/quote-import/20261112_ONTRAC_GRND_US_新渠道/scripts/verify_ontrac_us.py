# 独立校验：把生成的 SQL / 导入文件反解析，与报价单原文件逐格比对（不复用生成脚本的映射代码）
# 用法：python -I verify_ontrac_us.py <报价xlsx> <输出目录> [service_id]
import sys, os, re, json, collections, datetime
import openpyxl

sys.stdout.reconfigure(encoding='utf-8')
errs = []
SRC, OUT = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(SRC, data_only=True)
us = wb['US-OnTrac']
def rows_of(fname):
    w = openpyxl.load_workbook(os.path.join(OUT, fname)).active
    it = w.iter_rows(values_only=True); hdr = next(it)
    out = []
    for r in it:
        d = dict(zip(hdr, r))
        for k in ('start_date', 'end_date'):
            if k in d:
                if not isinstance(d[k], datetime.datetime):
                    errs.append(f'{fname} {k} 不是日期单元格: {d[k]!r}')
                else:
                    d[k] = d[k].strftime('%Y-%m-%d %H:%M:%S')
        out.append(d)
    return out


SID = int(sys.argv[3]) if len(sys.argv) > 3 else None
sfr = rows_of('02_app_shipsage_shipping_fee_rate.xlsx')
frs = rows_of('03_app_shipsage_fee_rate.xlsx')
svc = [{'service_name': 'OnTrac Ground-Shipping Fee-20261112-US'}]  # service 由开发 SQL 建，不出文件
sql00 = open(os.path.join(OUT, '00_新建service_材积.sql'), encoding='utf-8').read()
sql01 = open(os.path.join(OUT, '01_费用组与渠道配置.sql'), encoding='utf-8').read()
m = re.search(r"SELECT s\.service_id, '([^']*)', '([^']*)', (\d+), '[^']*', '([^']*)', '([^']*)'", sql00)
sq = [{'service_id': SID, 'name': m.group(1), 'index': m.group(2), 'quote': m.group(3), 'start_date': m.group(4)}] if m else []
blk = sql01[sql01.index('-- <<AUTO 新费用编码说明>>'):sql01.index('-- <<END 新费用编码说明>>')]
cd = [dict(zip(['fee_group', 'fee_group_cn', 'fee_code', 'fee_code_carrier', 'fee_type', 'condition_desc_cn', 'condition_desc_en'], re.findall(r"'((?:[^']|'')*)'", ln)[:7]))
      for ln in blk.splitlines() if ln.startswith(('SELECT ', 'UNION ALL SELECT ')) and 'v.*' not in ln]
# 现网说明表快照（生产库导出）：已有编码的条件串必须逐字一致，客户报价页才能显示说明
snap = {}
for ln in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '现网说明表快照_20261113.tsv'), encoding='utf-8'):
    f = ln.rstrip('\n').split('\t'); snap[f[0]] = f[4]

# 1. 运费：SQL 每格 vs 报价单
grid = {(int(r['weight']), int(r['zone'])): float(r['fee']) for r in sfr}
for r in sfr:
    if r['unit'] != 'lb' or r['start_date'] != '2026-11-12 00:00:00' or r['end_date'] != '2099-12-31 23:59:59' or r['service_id'] != SID:
        errs.append(f'运费行字段异常 {r}'); break
if len(grid) != len(sfr):
    errs.append('运费有重复格子')
src = {}
for r in range(9, 159):
    for c in range(4, 11):
        src[(int(us.cell(r, 2).value), int(us.cell(8, c).value))] = round(float(us.cell(r, c).value), 2)
if set(grid) != set(src):
    errs.append(f'运费格子不一致: 多 {sorted(set(grid) - set(src))[:5]} 少 {sorted(set(src) - set(grid))[:5]}')
bad = [(k, grid[k], src[k]) for k in src if k in grid and abs(grid[k] - src[k]) > 1e-9]
errs += [f'运费不一致 {k}: SQL {a} 报价单 {b}' for k, a, b in bad]
print(f'运费: SQL {len(grid)} 格, 报价单 {len(src)} 格, 不一致 {len(bad)}')

# 2. 附加费：按编码语义独立推导应有金额
PEAK = '2027-01-15 23:59:59'
rows = [(r['fee_group'], r['fee_code'], r['fee_code_carrier'], "'" + (r['fee_type'] or '') + "'", str(r['commercial']), str(r['residential']),
         str(r['rate_shopping']), r['fee'], r['start_date'], '@peak_end' if r['end_date'] == PEAK else ('@end_date' if r['end_date'] == '2099-12-31 23:59:59' else r['end_date'])) for r in frs]
for r in frs:
    if r['additional'] != 1 or r['service_id'] != SID or r['start_date'] != '2026-11-12 00:00:00':
        errs.append(f"{r['fee_code']} additional/service_id/start_date 异常")
print('附加费行数', len(rows))
tier_off = {'2': 0, '3T4': 1, '5T6': 2, '7T8': 3}
tier_zone = {'2': (2, 2), '3T4': (3, 4), '5T6': (5, 6), '7T8': (7, 8)}
base = {'AHW': 170, 'AHL': 174, 'AHS': 174, 'AHV8640': 174, 'AHC': 178,
        'LLC72': 182, 'LVS': 182, 'LWS': 182, 'LLR72': 186, 'LVR': 186, 'LWR': 186}
flat = {'RES': 'I165', 'RDC': 'J166', 'RDR': 'J167', 'LDC': 'J168', 'LDR': 'J169', 'OVX': 'I190', 'OML': 'I190',
        'OVR': 'I190', 'SAH': 'I191', 'SLP': 'I192', 'PSR': 'I194', 'ADC': 'I195'}
com_res = {'RES': (0, 1), 'RDC': (1, 0), 'RDR': (0, 1), 'LDC': (1, 0), 'LDR': (0, 1), 'PSR': (0, 1), 'DCS': (0, 1), 'CSG': (1, 0),
           'LLC72': (1, 0), 'LVS': (1, 0), 'LWS': (1, 0), 'LLR72': (0, 1), 'LVR': (0, 1), 'LWR': (0, 1)}
cond = {'AHW': ('min_weight', '800.01'), 'AHL': ('min_length', '48.01'), 'AHS': ('min_width', '30.01'),
        'AHV8640': ('min_volume', '8640.01'), 'AHC': ('is_ahc', 1), 'LLC72': ('min_length', '72.01'), 'LLR72': ('min_length', '72.01'),
        'LVS': ('min_volume', '17280.01'), 'LVR': ('min_volume', '17280.01'), 'LWS': ('min_weight', '1760.01'), 'LWR': ('min_weight', '1760.01'),
        'OVX': ('min_weight', '2400.01'), 'OML': ('min_length', '108.01'), 'OVR': ('min_girth', '165.01')}
codes = collections.Counter()
for g, c, cc, t, cm, rs, rsp, f, sd, ed in rows:
    codes[c] += 1
    f = float(f)
    fam, _, tier = c.partition('-')
    if tier:
        exp = round(float(us[f'J{base[fam] + tier_off[tier]}'].value), 2)
        tj = json.loads(t.strip("'"))
        lo, hi = tier_zone[tier]
        if (tj.get('min_zone'), tj.get('max_zone')) != (lo, hi):
            errs.append(f'{c} 分区条件错 {tj}')
    elif c in ('DCS', 'CSG'):
        exp = float(re.search(r'\$\s*([0-9.]+)', us['I197'].value).group(1))
    else:
        exp = round(float(us[flat[c]].value), 2)
    if abs(f - exp) > 1e-9:
        errs.append(f'{c} 金额 {f} ≠ 报价单 {exp}')
    want = com_res.get(fam, (1, 1))
    if (int(cm), int(rs)) != want:
        errs.append(f'{c} 商业/住宅 {cm}/{rs} ≠ {want}')
    if fam in cond:
        k, v = cond[fam]
        if json.loads(t.strip("'")).get(k) != v:
            errs.append(f'{c} 条件 {k} 应为 {v}: {t}')
    if c in ('SAH', 'SLP', 'PSR') and ed != '@peak_end':
        errs.append(f'{c} 结束日期应为旺季截止')
    if c == 'ADC' and rsp != '0':
        errs.append('ADC 应不参与比价')
    if not c.startswith(('AH', 'LL', 'LV', 'LW')) and cc != c:
        errs.append(f'{c} carrier 码 {cc}')
dups = [c for c, n in codes.items() if n > 1]
if dups:
    errs.append(f'附加费编码重复 {dups}')
fams = collections.Counter(c.partition('-')[0] for c in codes)
print('附加费编码族:', dict(fams))

# 3. 分区（直接导库文件）vs 报价单
ZT = int(sys.argv[4]) if len(sys.argv) > 4 else None
DT = int(sys.argv[5]) if len(sys.argv) > 5 else None
zsrc = {}
for r in wb['Zone Chart'].iter_rows(min_row=3, values_only=True):
    if r[0] is not None:
        zsrc[str(r[0]).strip().zfill(5)] = (int(r[1]), int(r[2]))
zr = rows_of('05_app_shipsage_zone_chart.xlsx')
zout = collections.defaultdict(dict)
for r in zr:
    a, b = r['zip_range_start'], r['zip_range_end']
    if not (isinstance(a, str) and a == b and re.fullmatch(r'\d{5}', a)):
        errs.append(f'分区邮编格式 {a!r} {b!r}')
    if r['zone_chart_type_id'] != ZT or r['start_date'] != '2026-11-12 00:00:00' or r['end_date'] != '2099-12-31 23:59:59':
        errs.append(f'分区行字段异常 {r}'); break
    if a in zout[r['warehouse_id']]:
        errs.append(f'分区重复 {r}')
    zout[r['warehouse_id']][a] = r['zone']
for wh, idx in ((100, 0), (130, 1)):
    want = {z: v[idx] for z, v in zsrc.items()}
    if zout[wh] != want:
        errs.append(f'分区 仓库{wh} 不一致: 多 {len(set(zout[wh]) - set(want))} 少 {len(set(want) - set(zout[wh]))} 值不同 {sum(1 for z in want if z in zout[wh] and zout[wh][z] != want[z])}')
print(f'分区: 报价单 {len(zsrc)} 邮编 × 2 仓 = {2 * len(zsrc)}, 导入文件 {len(zr)} 行, 仓库 {sorted(zout)}')

# 4. 偏远邮编（直接导库文件）vs 报价单
ds = wb['DAS&DAS-E Zip code']
das = {str(r[0]).strip().zfill(5) for r in ds.iter_rows(min_row=3, values_only=True) if r[0] is not None}
edas = {str(r[1]).strip().zfill(5) for r in ds.iter_rows(min_row=3, values_only=True) if len(r) > 1 and r[1] is not None}
dr = rows_of('06_app_shipsage_area_surcharge_zip.xlsx')
got = collections.defaultdict(set)
for r in dr:
    if not (isinstance(r['zip_code'], str) and re.fullmatch(r'\d{5}', r['zip_code'])):
        errs.append(f"偏远邮编格式 {r['zip_code']!r}")
    if r['type_id'] != DT or r['start_date'] != '2026-11-12 00:00:00' or r['end_date'] != '2099-12-31 23:59:59':
        errs.append(f'偏远行字段异常 {r}'); break
    got[(r['fee_code_commercial'], r['fee_code_residential'])].add(r['zip_code'])
print(f"偏远: DAS 报价单 {len(das)} 文件 {len(got[('RDC','RDR')])}; DAS-E 报价单 {len(edas)} 文件 {len(got[('LDC','LDR')])}; 其他组合 {[k for k in got if k not in (('RDC','RDR'),('LDC','LDR'))]}; 总行 {len(dr)}")
if got[('RDC', 'RDR')] != das or got[('LDC', 'LDR')] != edas or len(dr) != len(das) + len(edas):
    errs.append('偏远邮编不一致')

# 5. 其他表
if len(svc) != 1 or svc[0]['service_name'] != 'OnTrac Ground-Shipping Fee-20261112-US':
    errs.append(f'service 行异常 {svc}')
divisor = float(re.search(r'/\s*(\d+)', us['D162'].value).group(1))
if len(sq) != 1 or float(sq[0]['quote']) != divisor or sq[0]['index'] != 'Dimension Weight Divisor' or sq[0]['start_date'] != '2026-11-12 00:00:00':
    errs.append(f'材积除数异常 {sq}')
used_new = {r['fee_code'] for r in frs if r['fee_code'].startswith(('AHV8640', 'LLC72', 'LLR72'))}
desc = {r['fee_code']: r for r in cd}
if used_new != set(desc):
    errs.append(f'新码说明与附加费不对应 {used_new ^ set(desc)}')
for r in frs:
    if r['fee_code'] in desc and (desc[r['fee_code']]['fee_type'] != r['fee_type'] or desc[r['fee_code']]['fee_code_carrier'] != r['fee_code_carrier']):
        errs.append(f"{r['fee_code']} 说明表条件与附加费不一致")
for r in frs:
    c = r['fee_code']
    if c in snap and (r['fee_type'] or '') != snap[c]:
        errs.append(f'{c} 条件串与现网说明表不一致: {r["fee_type"]} vs {snap[c]}')
    if c not in snap and c not in desc:
        errs.append(f'{c} 既不在现网说明表也不在新码说明里')
print(f'条件串逐字核对: 已有码 {sum(1 for r in frs if r["fee_code"] in snap)} 行, 新码 {sum(1 for r in frs if r["fee_code"] in desc)} 行')
print(f'service {len(svc)} 行, 材积 {len(sq)} 行（除数 {sq[0]["quote"]} / 报价单 {divisor:g}）, 新码说明 {len(cd)} 行')

print('\n结果:', '全部一致' if not errs else f'{len(errs)} 处问题')
for e in errs:
    print('  ✗', e)
