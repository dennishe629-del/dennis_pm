# 报价导入公用函数（各批次的生成脚本 import 这个文件）
# 用法：在批次脚本里
#   sys.path.insert(0, r'd:/code/Dennis_PM/quote-import/_tools'); from quote_lib import *
import os, re, datetime
import openpyxl

DATE_COLS = ('start_date', 'end_date')
END_FOREVER = '2099-12-31 23:59:59'


def zip5(v):
    """邮编统一成 5 位文本（Excel 里 01001 常被存成数字 1001）"""
    s = str(v).strip()
    if s.endswith('.0'):
        s = s[:-2]
    s = s.zfill(5)
    assert re.fullmatch(r'\d{5}', s), f'邮编格式不对: {v!r}'
    return s


def write_table(path, table, cols, rows, text_cols=()):
    """写"直接导入数据库"用的 Excel：第 1 行 = 字段名，sheet 名 = 表名。
    日期列写成真正的日期时间单元格（文本日期导入后会变成 0000-00-00，2026-11-13 实测）；
    text_cols 里的列（邮编、JSON 条件等）存成文本。被 Excel 占用时跳过并提示。"""
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = table[:31]
    ws.append(list(cols))
    di = [i for i, c in enumerate(cols) if c in DATE_COLS]
    for row in rows:
        row = list(row)
        for i in di:
            if isinstance(row[i], str):
                row[i] = datetime.datetime.strptime(row[i], '%Y-%m-%d %H:%M:%S')
        ws.append(row)
    for j, c in enumerate(cols, 1):
        fmt = 'yyyy-mm-dd hh:mm:ss' if c in DATE_COLS else ('@' if c in text_cols else None)
        if fmt:
            for r in range(2, len(rows) + 2):
                ws.cell(r, j).number_format = fmt
    try:
        wb.save(path)
        return True
    except PermissionError:
        print(f'  ! {os.path.basename(path)} 被占用（Excel 打开中），未覆盖')
        return False


def read_table(path):
    """读导入 Excel → (表头, [dict])；日期单元格转成 'YYYY-MM-DD HH:MM:SS'，非日期单元格原样返回（便于校验时发现）"""
    ws = openpyxl.load_workbook(path, read_only=True).active
    it = ws.iter_rows(values_only=True)
    hdr = list(next(it))
    out = []
    for r in it:
        if all(v is None for v in r):
            continue
        d = dict(zip(hdr, r))
        for k in DATE_COLS:
            if isinstance(d.get(k), datetime.datetime):
                d[k] = d[k].strftime('%Y-%m-%d %H:%M:%S')
        out.append(d)
    return hdr, out


def sq(v):
    """SQL 字面量"""
    return 'NULL' if v is None else "'" + str(v).replace("'", "''") + "'"


def put_auto(sql_path, tag, body):
    """把 SQL 文件里 -- <<AUTO tag>> 与 -- <<END tag>> 之间替换成 body（生成脚本写 SQL 用）"""
    txt = open(sql_path, encoding='utf-8', newline='').read()
    b0, b1 = f'-- <<AUTO {tag}>>', f'-- <<END {tag}>>'
    i, j = txt.index(b0), txt.index(b1)
    open(sql_path, 'w', encoding='utf-8', newline='').write(txt[:i + len(b0)] + '\n' + body + txt[j:])


def zone_rows(zip_zone_by_wh, zone_type_id, start, end=END_FOREVER):
    """zip_zone_by_wh = {warehouse_id: {zip: zone}} → app_shipsage_zone_chart 行（单邮编，仓库→邮编排序）"""
    cols = ['zip_range_start', 'zip_range_end', 'warehouse_id', 'zone_chart_type_id', 'zone', 'start_date', 'end_date']
    rows = [[z, z, wh, zone_type_id, int(zone), start, end]
            for wh in sorted(zip_zone_by_wh) for z, zone in sorted(zip_zone_by_wh[wh].items())]
    return cols, rows


def das_rows(groups, type_id, start, end=END_FOREVER):
    """groups = [(商业码, 住宅码, [zip...]), ...] → app_shipsage_area_surcharge_zip 行"""
    cols = ['type_id', 'zip_code', 'fee_code_commercial', 'fee_code_residential', 'start_date', 'end_date']
    seen, rows = set(), []
    for c, r, zips in groups:
        for z in sorted(zips):
            assert z not in seen, f'邮编重复出现在多个偏远档: {z}'
            seen.add(z); rows.append([type_id, z, c, r, start, end])
    return cols, rows
