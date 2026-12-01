# 导入后核对：数据库里的数据 vs 批次文件夹里的导入 Excel，逐行逐字段比对（只读）
#
# 用法：
#   python -I check_db.py staging <批次文件夹>        比对 staging
#   python -I check_db.py prod    <批次文件夹>        比对生产
#   python -I check_db.py prod --since 2026-11-13     列出生产库各报价表自该日期以来新建的行数（查有没有误导入生产）
#
# 比对一批时会依次做：① 批次里 NN_最终检验.sql（如有）在该环境运行，逐项 OK / NG；② 每个导入 Excel 与库里逐行逐字段比对。
#
# 依赖 d:/code/.dbprobe 下的只读查询脚本：pod_tsv.js（生产）、stg_tsv.js（staging），账号由脚本自己读取。
# 识别规则：批次文件夹里文件名形如 NN_<表名>.xlsx 的都会比对；按表的"批次键"筛库里的行：
#   shipping_fee_rate / fee_rate / service_quote → service_id；zone_chart → zone_chart_type_id；area_surcharge_zip → type_id
import sys, os, re, subprocess, collections, decimal, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quote_lib import read_table

sys.stdout.reconfigure(encoding='utf-8')
RUNNER = {'prod': 'pod_tsv.js', 'staging': 'stg_tsv.js'}
DBPROBE = r'd:/code/.dbprobe'
KEY = {'app_shipsage_shipping_fee_rate': 'service_id', 'app_shipsage_fee_rate': 'service_id',
       'app_shipsage_service_quote': 'service_id', 'app_shipsage_zone_chart': ('zone_chart_type_id', 'warehouse_id'),
       'app_shipsage_area_surcharge_zip': 'type_id',
       'app_shipsage_shipping_fee_rate_company': ('company_id', 'service_id', 'start_date'),
       'app_shipsage_fee_rate_company': ('company_id', 'service_id', 'start_date')}
IDENT = {  # 一"格"的身份列（其余列是值）
    'app_shipsage_shipping_fee_rate': ['service_id', 'unit', 'weight', 'zone', 'start_date'],
    'app_shipsage_shipping_fee_rate_company': ['company_id', 'service_id', 'unit', 'weight', 'zone', 'start_date'],
    'app_shipsage_fee_rate': ['service_id', 'fee_code', 'start_date'],
    'app_shipsage_fee_rate_company': ['company_id', 'service_id', 'fee_code', 'start_date'],
    'app_shipsage_zone_chart': ['warehouse_id', 'zone_chart_type_id', 'zip_range_start', 'start_date'],
    'app_shipsage_area_surcharge_zip': ['type_id', 'zip_code', 'start_date'],
    'app_shipsage_service_quote': ['service_id', 'index', 'start_date'],
}
TABLES_SINCE = ['app_shipsage_service', 'app_shipsage_service_quote', 'app_shipsage_shipping_fee_rate', 'app_shipsage_fee_rate',
                'app_shipsage_service_group', 'app_shipsage_service_group_warehouse', 'app_shipsage_service_config',
                'app_shipsage_service_config_template', 'app_shipsage_shipping_package_config', 'app_shipsage_fee_code_condition_desc',
                'app_shipsage_zone_chart_type', 'app_shipsage_zone_chart', 'app_shipsage_area_surcharge_type',
                'app_shipsage_area_surcharge_type_service_code', 'app_shipsage_area_surcharge_zip',
                'app_shipsage_shipping_fee_rate_company', 'app_shipsage_fee_rate_company', 'app_shipsage_service_config_company']


def run_sql(env, sql):
    with tempfile.NamedTemporaryFile('w', suffix='.sql', delete=False, encoding='utf-8') as f:
        f.write(sql); p = f.name
    try:
        r = subprocess.run(['node', RUNNER[env], '-f', p], cwd=DBPROBE, capture_output=True, text=True, encoding='utf-8')
    finally:
        os.remove(p)
    if r.returncode:
        raise SystemExit(f'查询失败: {r.stderr.strip()}')
    return [l.split('\t') for l in r.stdout.splitlines() if l.strip()]


def norm(v):
    """统一成可比较的字符串：数字按数值比（4.79 == 4.7900），NULL → <NULL>"""
    if v is None or v == '<NULL>':
        return '<NULL>'
    if isinstance(v, (int, float, decimal.Decimal)) and not isinstance(v, bool):
        return format(decimal.Decimal(str(v)).normalize(), 'f')
    return str(v)


def db_norm(v, excel_example):
    if v == '<NULL>':
        return v
    if isinstance(excel_example, (int, float)) and not isinstance(excel_example, bool):
        try:
            return format(decimal.Decimal(v).normalize(), 'f')
        except decimal.InvalidOperation:
            return v
    return v


def run_final_check(env, folder):
    fs = sorted(f for f in os.listdir(folder) if re.match(r'^\d+_最终检验\.sql$', f))
    if not fs:
        print('（这批没有 最终检验.sql，跳过）' + chr(10)); return []
    txt = open(os.path.join(folder, fs[-1]), encoding='utf-8').read()
    sql = chr(10).join(l for l in txt.splitlines() if not l.strip().startswith('--')).strip().rstrip(';')
    rows = run_sql(env, sql)
    ng = [r for r in rows if r[-1] != 'OK']
    print(f'【{fs[-1]}】{len(rows)} 项，OK {len(rows) - len(ng)}，NG {len(ng)}')
    for r in ng:
        print('  ✗', ' | '.join(r))
    print()
    return [f'最终检验 NG: {r[0]}（实际 {r[1]}，期望 {r[2]}）' for r in ng]


def check_batch(env, folder):
    print(f'== 环境 {env}，批次 {os.path.basename(os.path.abspath(folder))}' + chr(10))
    errs, total = run_final_check(env, folder), 0
    print('【导入文件逐行比对】')
    files = sorted(f for f in os.listdir(folder) if re.match(r'^\d+_app_shipsage_\w+\.xlsx$', f))
    if not files:
        raise SystemExit('批次文件夹里没有 NN_app_shipsage_*.xlsx 导入文件')
    for f in files:
        table = re.sub(r'^\d+_|\.xlsx$', '', f)
        key = KEY.get(table)
        if not key:
            print(f'- {f}: 表 {table} 不在自动比对范围，跳过'); continue
        hdr, rows = read_table(os.path.join(folder, f))
        bad_dates = [r for r in rows for k in ('start_date', 'end_date') if k in r and not re.fullmatch(r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d', str(r[k]))]
        if bad_dates:
            errs.append(f'{f}: 有 {len(bad_dates)} 行日期不是日期单元格')
        kcols = key if isinstance(key, tuple) else (key,)
        keys = {c: sorted({r[c] for r in rows}) for c in kcols}
        lit = lambda v: str(int(v)) if isinstance(v, (int, float)) else "'" + str(v).replace("'", "''") + "'"
        where = ' AND '.join(f"`{c}` IN ({', '.join(lit(v) for v in keys[c])})" for c in kcols)
        cols = ', '.join(f"IFNULL(CAST(`{c}` AS CHAR), '<NULL>')" for c in hdr)
        sql = f"SELECT {cols}, deleted FROM `app.shipsage.com`.{table} WHERE {where}"
        got_rows = run_sql(env, sql)
        ex = rows[0]
        want = collections.Counter(tuple(norm(r[c]) for c in hdr) for r in rows)
        got = collections.Counter(tuple(db_norm(v, ex[c]) for c, v in zip(hdr, g[:-1])) for g in got_rows if g[-1] == '0')
        deleted = sum(1 for g in got_rows if g[-1] != '0')
        # 只比"文件里有的格子"：库里同一格（身份列相同）的行才参与比较，其他历史行 / 同报价其他格不算多出来
        ident = [c for c in IDENT.get(table, hdr) if c in hdr]
        idx = [hdr.index(c) for c in ident]
        want_ids = {tuple(k[i] for i in idx) for k in want}
        got = collections.Counter({k: n for k, n in got.items() if tuple(k[i] for i in idx) in want_ids})
        miss, extra = want - got, got - want
        print(f'- {table}（{where.replace("`", "")}）：文件 {sum(want.values())} 行，库里 {sum(got.values())} 行（另有已删除 {deleted}），'
              f'缺 {sum(miss.values())}，多/不同 {sum(extra.values())}')
        for k in list(miss)[:3]:
            errs.append(f'{table} 库里缺: {dict(zip(hdr, k))}')
        for k in list(extra)[:3]:
            errs.append(f'{table} 库里多/不同: {dict(zip(hdr, k))}')
        total += 1
    print('\n结果:', '全部一致' if not errs else f'{len(errs)} 处问题（每张表最多列 3 条）')
    for e in errs:
        print('  ✗', e)


def since(env, date):
    sql = '\nUNION ALL '.join(f"SELECT '{t}', COUNT(*) FROM `app.shipsage.com`.{t} WHERE created_at >= '{date}'" for t in TABLES_SINCE)
    sql += f"\nUNION ALL SELECT 'Production.GT_Shipping_Service_Names（无创建时间，列最新 3 个渠道）', GROUP_CONCAT(service_code) FROM (SELECT service_code FROM Production.GT_Shipping_Service_Names ORDER BY ID DESC LIMIT 3) x"
    for t, n in run_sql(env, 'SELECT * FROM (' + sql + ') s'):
        print(f'{n:>8}  {t}')


if __name__ == '__main__':
    env = sys.argv[1]
    assert env in RUNNER, '第一个参数是 staging 或 prod'
    if sys.argv[2] == '--since':
        since(env, sys.argv[3])
    else:
        check_batch(env, sys.argv[2])
