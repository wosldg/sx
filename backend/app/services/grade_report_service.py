"""学生成绩分析 Excel 报表生成器（教师端「学情分析」模块）。

生成 5 个联动工作表：成绩录入 / 排名表 / 统计分析 / 学生画像 / 班级对比。
配色沿用前端「学情分析」页面教育风（#25584B 主色、#5A9E8E 强调、#E8F5F1 浅底、#C0563E 警示）。
所有总分、名次、进退步、统计指标、优劣势科目与综合评价均由 Excel 公式联动，
教师只需覆盖「成绩录入」D:S 列即可刷新整份报表。
"""

from __future__ import annotations

import io
import math
from typing import Iterable, Sequence

from openpyxl import Workbook
from openpyxl.chart import BarChart, RadarChart, Reference
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import column_index_from_string, get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

SUBJECTS = ("语文", "数学", "英语", "物理", "化学", "生物", "历史", "地理")
SUB_MEAN = (77, 74, 78, 71, 73, 75, 79, 76)
MID_COLS = ("D", "F", "H", "J", "L", "N", "P", "R")
FIN_COLS = ("E", "G", "I", "K", "M", "O", "Q", "S")
DEV_COLS = tuple(get_column_letter(c) for c in range(25, 33))  # Y:AF
S1, S2, S3 = "成绩录入", "排名表", "统计分析"

SURNAMES = (
    "王", "李", "张", "刘", "陈", "杨", "赵", "黄", "周", "吴", "徐", "孙", "胡", "朱", "高",
    "林", "何", "郭", "马", "罗", "梁", "宋", "郑", "谢", "韩", "唐", "冯", "于", "董", "萧",
)
GIVEN = (
    "子涵", "宇轩", "欣怡", "浩然", "思远", "雨桐", "梓萱", "俊杰", "嘉怡", "明哲", "若曦", "逸凡",
    "语嫣", "泽宇", "静怡", "天佑", "诗涵", "博文", "可欣", "睿哲", "嘉豪", "婉清", "昱辰", "书瑶",
    "景行", "知夏", "承宇", "若彤", "锦程", "安然", "星河", "沐阳", "亦辰", "语桐", "清越", "致远",
    "念安", "晨曦", "思齐", "悦宁", "明轩", "佳宁", "文博", "芮涵", "修远", "子墨", "舒雅", "云帆",
    "怀瑾", "映雪", "景澄", "若琳", "知行", "乐瑶", "峻熙", "语晴", "承泽", "安琪", "锦书", "曜辰",
)

# ---------- 样式常量 ----------
THIN = Side(style="thin", color="C9DCD4")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def _font(size: int = 10, bold: bool = False, color: str = "23473D") -> Font:
    return Font(name="微软雅黑", size=size, bold=bold, color=color)


def _fill(color: str) -> PatternFill:
    return PatternFill("solid", fgColor=color)


CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)

STYLES = {
    "th": (_font(11, True, "FFFFFF"), _fill("25584B"), CENTER, "General"),
    "th2": (_font(10, True, "FFFFFF"), _fill("5A9E8E"), CENTER, "General"),
    "td": (_font(), _fill("FFFFFF"), CENTER, "General"),
    "tdAlt": (_font(), _fill("F3F9F6"), CENTER, "General"),
    "tdPct": (_font(), _fill("FFFFFF"), CENTER, "0.0%"),
    "tdAltPct": (_font(), _fill("F3F9F6"), CENTER, "0.0%"),
    "tdDec": (_font(), _fill("FFFFFF"), CENTER, "0.0"),
    "tdAltDec": (_font(), _fill("F3F9F6"), CENTER, "0.0"),
    "tdLong": (_font(), _fill("FFFFFF"), LEFT, "General"),
    "tdAltLong": (_font(), _fill("F3F9F6"), LEFT, "General"),
    "sum": (_font(10, True, "25584B"), _fill("E8F5F1"), CENTER, "General"),
    "sumPct": (_font(10, True, "25584B"), _fill("E8F5F1"), CENTER, "0.0%"),
    "sumDec": (_font(10, True, "25584B"), _fill("E8F5F1"), CENTER, "0.0"),
    "note": (_font(10, True, "25584B"), _fill("E8F5F1"), LEFT, "General"),
}
DXF = {
    "GOOD": (_font(10, True, "1B6B46"), _fill("DFF3E4")),
    "BAD": (_font(10, True, "C0563E"), _fill("FDE8E0")),
    "WARN": (_font(10, True, "9C6500"), _fill("FFF3CD")),
    "TOP": (_font(10, True, "25584B"), _fill("E8F5F1")),
}


def _style(cell, name: str) -> None:
    font, fill, align, num_fmt = STYLES[name]
    cell.font = font
    cell.fill = fill
    cell.alignment = align
    cell.border = BORDER
    if num_fmt != "General":
        cell.number_format = num_fmt


def _range_style(ws, cell_range: str, name: str) -> None:
    for row in ws[cell_range]:
        for cell in row:
            _style(cell, name)


def _cf(ws, cell_range: str, op: str, value: str, style: str) -> None:
    """添加单元格值条件格式（等价 Excel 的条件格式规则）。"""
    operators = {
        ">=": "greaterThanOrEqual",
        "<=": "lessThanOrEqual",
        ">": "greaterThan",
        "<": "lessThan",
        "==": "equal",
        "!=": "notEqual",
    }
    formula = [value if op in ("==", "!=") and value.startswith('"') else value]
    if op == "!=":
        formula = [value]
    font, fill = DXF[style]
    rule = CellIsRule(operator=operators[op], formula=formula, font=font, fill=fill)
    ws.conditional_formatting.add(cell_range, rule)


def _score_cf(ws, rng: str) -> None:
    _cf(ws, rng, ">=", "90", "GOOD")
    _cf(ws, rng, "<", "60", "BAD")


def _change_cf(ws, rng: str) -> None:
    _cf(ws, rng, ">", "0", "GOOD")
    _cf(ws, rng, "<", "0", "BAD")


def _zebra(ws, last_row: int, end_col: str, start_row: int = 2) -> None:
    for r in range(start_row, last_row + 1):
        _range_style(ws, f"A{r}:{end_col}{r}", "tdAlt" if r % 2 == 0 else "td")


# ---------- 可复现模拟成绩 ----------
class _Rng:
    """与参考报表一致的 mulberry32 伪随机序列，保证同 seed 可复现。"""

    def __init__(self, seed: int) -> None:
        self.state = seed & 0xFFFFFFFF

    def random(self) -> float:
        self.state = (self.state + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.state
        t = ((t ^ (t >> 15)) * (1 | t)) & 0xFFFFFFFF
        t = (t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF) ^ t) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    def gauss(self) -> float:
        u = max(1e-9, self.random())
        v = self.random()
        return math.sqrt(-2 * math.log(u)) * math.cos(2 * math.pi * v)


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _sim_students(count: int, seed: int, member_names: Sequence[str] | None = None) -> list[dict]:
    rng = _Rng(seed)
    names = [n.strip() for n in (member_names or []) if n and n.strip()]
    students = []
    for i in range(count):
        ability = rng.gauss()
        drift = rng.gauss() * 0.7 + (0.6 if i % 6 == 0 else 0.0)
        apt = [rng.gauss() * 0.55 for _ in range(8)]
        mid, fin = [], []
        for s in range(8):
            m = SUB_MEAN[s] + ability * 9.5 + apt[s] * 5.5 + rng.gauss() * 5.5
            f = SUB_MEAN[s] + ability * 9.0 + apt[s] * 5.0 + drift * 6.5 + rng.gauss() * 6.0 + (-1.0 if s == 1 else 0.3)
            mid.append(int(round(_clamp(m, 32, 100))))
            fin.append(int(round(_clamp(f, 32, 100))))
        fallback_name = SURNAMES[i % len(SURNAMES)] + GIVEN[(i * 7 + i // 30) % len(GIVEN)]
        students.append({
            "id": f"202601{i + 1:02d}",
            "name": names[i] if i < len(names) else fallback_name,
            "gender": "男" if rng.random() > 0.48 else "女",
            "mid": mid,
            "fin": fin,
            "mid_total": sum(mid),
            "fin_total": sum(fin),
            "sr": i + 2,
        })
    return students


def _sim_peers(count: int, rng: _Rng) -> list[dict]:
    """同年级 2/3/4 班模拟对照班统计（均分、及格率、优秀率自洽）。"""
    offsets = (-2.2, -0.6, -3.5)
    diffs = (
        (1.5, -1.8, 0.8, -2.0, -1.0, 0.5, 1.2, -0.6),
        (-0.8, 1.2, -1.5, 0.6, 1.4, -1.2, -0.5, 1.0),
        (0.4, -2.5, -0.9, -2.2, -1.5, -0.8, 0.9, -1.3),
    )
    peers = []
    for offset, diff in zip(offsets, diffs):
        means, pass_rates, exc_rates = [], [], []
        for s in range(8):
            vals = [int(round(_clamp(SUB_MEAN[s] + offset + diff[s] + rng.gauss() * 11, 32, 100)))
                    for _ in range(count)]
            means.append(round(sum(vals) / max(1, count), 1))
            pass_rates.append(sum(1 for x in vals if x >= 60) / max(1, count))
            exc_rates.append(sum(1 for x in vals if x >= 90) / max(1, count))
        peers.append({"means": means, "pass": pass_rates, "exc": exc_rates})
    return peers


def _chart_base(title: str, width: float = 16.0, height: float = 8.5):
    chart = BarChart()
    chart.title = title
    chart.width = width
    chart.height = height
    chart.style = 10
    return chart


def _set_col_widths(ws, widths: dict[str, float]) -> None:
    for key, width in widths.items():
        if ":" in key:
            start, end = key.split(":")
            for idx in range(column_index_from_string(start),
                             column_index_from_string(end) + 1):
                ws.column_dimensions[get_column_letter(idx)].width = width
        else:
            ws.column_dimensions[key].width = width


def build_grade_report(
    *,
    class_name: str = "高一(1)班",
    student_count: int = 60,
    seed: int = 20261229,
    member_names: Iterable[str] | None = None,
) -> bytes:
    """生成完整学生成绩分析工作簿，返回 .xlsx 字节流。"""
    n = max(10, min(100, student_count))
    last = n + 1
    note_row = last + 2
    rng = _Rng(seed)
    students = _sim_students(n, seed, list(member_names) if member_names else None)
    ranked = sorted(students, key=lambda st: (-st["fin_total"], st["id"]))
    peers = _sim_peers(n, rng)

    wb = Workbook()
    wb.calculation.fullCalcOnLoad = True

    note_sim = (
        f"※ 本表 {n} 名学生及成绩均为模拟示例数据，可直接覆盖录入真实成绩；"
        "口径：单科满分 100 分、总分满分 800 分、及格线 60 分、优秀线 90 分。"
    )

    # =====================================================================
    # Sheet 1 成绩录入
    # =====================================================================
    ws1 = wb.active
    ws1.title = S1
    headers = ["学号", "姓名", "性别", *[f"{s}{k}" for s in SUBJECTS for k in ("期中", "期末")],
               "期中总分", "期末总分", "总分变化"]
    ws1.append(headers)
    _range_style(ws1, "A1:V1", "th")
    for i, st in enumerate(students):
        r = i + 2
        vals = [st["id"], st["name"], st["gender"]]
        for s in range(8):
            vals.extend((st["mid"][s], st["fin"][s]))
        vals.extend((
            f"=SUM(D{r},F{r},H{r},J{r},L{r},N{r},P{r},R{r})",
            f"=SUM(E{r},G{r},I{r},K{r},M{r},O{r},Q{r},S{r})",
            f"=U{r}-T{r}",
        ))
        ws1.append(vals)
    _zebra(ws1, last, "V")
    ws1.cell(note_row, 1, note_sim)
    ws1.merge_cells(start_row=note_row, start_column=1, end_row=note_row, end_column=6)
    _range_style(ws1, f"A{note_row}:F{note_row}", "note")
    ws1.row_dimensions[1].height = 34
    ws1.row_dimensions[note_row].height = 38
    for r in range(2, last + 1):
        ws1.row_dimensions[r].height = 22
    _set_col_widths(ws1, {"A": 12, "B": 10, "C": 6, "D:S": 10, "T:V": 11})
    ws1.freeze_panes = "B2"
    ws1.auto_filter.ref = f"A1:V{last}"
    dv_gender = DataValidation(type="list", formula1='"男,女"', allow_blank=False)
    dv_score = DataValidation(type="whole", operator="between", formula1="0", formula2="100", allow_blank=False)
    ws1.add_data_validation(dv_gender)
    ws1.add_data_validation(dv_score)
    dv_gender.add(f"C2:C{last}")
    dv_score.add(f"D2:S{last}")
    _score_cf(ws1, f"D2:S{last}")
    _change_cf(ws1, f"V2:V{last}")

    # =====================================================================
    # Sheet 2 排名表（Y:AF 为该生各科偏离班级均分，供学生画像判读）
    # =====================================================================
    ws2 = wb.create_sheet(S2)
    s2_headers = ["期末排名", "学号", "姓名", "期末总分", "期中总分", "期中排名", "排名变化", "进退步状态",
                  *[f"{s}{k}" for s in SUBJECTS for k in ("期末", "排名")],
                  None, *SUBJECTS]
    ws2.append(s2_headers)
    _range_style(ws2, "A1:X1", "th")
    _range_style(ws2, "Y1:AF1", "th2")
    s2_score_cols = ("I", "K", "M", "O", "Q", "S", "U", "W")
    for i, st in enumerate(ranked):
        r = i + 2
        sr = st["sr"]
        row = [
            f"=RANK(D{r},$D$2:$D${last})",
            st["id"],
            st["name"],
            f"='{S1}'!U{sr}",
            f"='{S1}'!T{sr}",
            f"=RANK(E{r},$E$2:$E${last})",
            f"=F{r}-A{r}",
            f'=IF(G{r}>0,"进步",IF(G{r}<0,"退步","持平"))',
        ]
        for s, col in enumerate(s2_score_cols):
            row.append(f"='{S1}'!{FIN_COLS[s]}{sr}")
            row.append(f"=RANK({col}{r},${col}$2:${col}${last})")
        row.append(None)
        for s, fc in enumerate(FIN_COLS):
            row.append(f"='{S1}'!{fc}{sr}-ROUND(AVERAGE('{S1}'!{fc}$2:{fc}${last}),1)")
            cell = ws2.cell(r, 25 + s)
            _style(cell, "tdAltDec" if r % 2 == 0 else "tdDec")
        ws2.append(row)
    _zebra(ws2, last, "X")
    # 恢复 Y:AF 数值格式（_zebra 仅覆盖 A:X）
    for r in range(2, last + 1):
        for c in range(25, 33):
            ws2.cell(r, c).number_format = "0.0"
    ws2.cell(note_row, 1,
             "※ 排名变化 = 期中名次 − 期末名次（正数=进步，负数=退步）；本表按期末总分降序排列，"
             "全部数据由「成绩录入」公式联动。Y:AF 为各科期末偏离班级均分，供「学生画像」判读优劣势。")
    ws2.merge_cells(start_row=note_row, start_column=1, end_row=note_row, end_column=14)
    _range_style(ws2, f"A{note_row}:N{note_row}", "note")
    ws2.row_dimensions[1].height = 34
    ws2.row_dimensions[note_row].height = 38
    for r in range(2, last + 1):
        ws2.row_dimensions[r].height = 22
    _set_col_widths(ws2, {"A": 9, "B": 12, "C": 10, "D:H": 10, "H": 11, "I:X": 10, "Y:AF": 12})
    ws2.freeze_panes = "B2"
    ws2.auto_filter.ref = f"A1:X{last}"
    _cf(ws2, f"A2:A{last}", "<=", "10", "TOP")
    _cf(ws2, f"D2:D{last}", ">=", "680", "GOOD")
    _change_cf(ws2, f"G2:G{last}")
    _cf(ws2, f"H2:H{last}", "==", '"进步"', "GOOD")
    _cf(ws2, f"H2:H{last}", "==", '"退步"', "BAD")
    for col in s2_score_cols:
        _score_cf(ws2, f"{col}2:{col}{last}")
    _change_cf(ws2, f"Y2:AF{last}")

    # =====================================================================
    # Sheet 3 统计分析
    # =====================================================================
    ws3 = wb.create_sheet(S3)
    s3_headers = ["科目", "期中均分", "期末均分", "均分变化", "期中中位数", "期末中位数", "期中标准差", "期末标准差",
                  "期中最高分", "期末最高分", "期中最低分", "期末最低分", "期中及格率", "期末及格率",
                  "期中优秀率", "期末优秀率", "期末不及格人数", None, "科目（图表数据）", "期末及格率", "期末优秀率"]
    ws3.append(s3_headers)
    _range_style(ws3, "A1:Q1", "th")
    _range_style(ws3, "S1:U1", "th2")
    for s, sub in enumerate(SUBJECTS):
        r = s + 2
        mr, fr = f"'{S1}'!{MID_COLS[s]}$2:{MID_COLS[s]}${last}", f"'{S1}'!{FIN_COLS[s]}$2:{FIN_COLS[s]}${last}"
        style_base = "tdAlt" if r % 2 == 0 else "td"
        row = [
            sub,
            f"=ROUND(AVERAGE({mr}),1)",
            f"=ROUND(AVERAGE({fr}),1)",
            f"=ROUND(C{r}-B{r},1)",
            f"=MEDIAN({mr})",
            f"=MEDIAN({fr})",
            f"=ROUND(STDEV({mr}),1)",
            f"=ROUND(STDEV({fr}),1)",
            f"=MAX({mr})",
            f"=MAX({fr})",
            f"=MIN({mr})",
            f"=MIN({fr})",
            f'=IF(COUNT({mr})=0,"",COUNTIF({mr},">=60")/COUNT({mr}))',
            f'=IF(COUNT({fr})=0,"",COUNTIF({fr},">=60")/COUNT({fr}))',
            f'=IF(COUNT({mr})=0,"",COUNTIF({mr},">=90")/COUNT({mr}))',
            f'=IF(COUNT({fr})=0,"",COUNTIF({fr},">=90")/COUNT({fr}))',
            f'=COUNTIF({fr},"<60")',
            None,
            f"=A{r}",
            f"=N{r}",
            f"=P{r}",
        ]
        ws3.append(row)
        _style(ws3.cell(r, 1), style_base)
        for c in (2, 3, 4, 5, 6, 7, 8):
            _style(ws3.cell(r, c), "tdAltDec" if r % 2 == 0 else "tdDec")
        for c in range(9, 13):
            _style(ws3.cell(r, c), style_base)
        for c in range(13, 17):
            _style(ws3.cell(r, c), "tdAltPct" if r % 2 == 0 else "tdPct")
        _style(ws3.cell(r, 17), style_base)
        _style(ws3.cell(r, 19), style_base)
        _style(ws3.cell(r, 20), "tdAltPct" if r % 2 == 0 else "tdPct")
        _style(ws3.cell(r, 21), "tdAltPct" if r % 2 == 0 else "tdPct")

    total_row = 10
    ws3.append([
        "全科平均/合计",
        "=ROUND(AVERAGE(B2:B9),1)", "=ROUND(AVERAGE(C2:C9),1)", "=ROUND(C10-B10,1)",
        None, None, None, None,
        "=MAX(I2:I9)", "=MAX(J2:J9)", "=MIN(K2:K9)", "=MIN(L2:L9)",
        '=IF(COUNT(M2:M9)=0,"",AVERAGE(M2:M9))', '=IF(COUNT(N2:N9)=0,"",AVERAGE(N2:N9))',
        '=IF(COUNT(O2:O9)=0,"",AVERAGE(O2:O9))', '=IF(COUNT(P2:P9)=0,"",AVERAGE(P2:P9))',
        "=SUM(Q2:Q9)", None, None, None, None,
    ])
    _range_style(ws3, f"A{total_row}:Q{total_row}", "sum")
    for c in (2, 3, 4, 13, 14, 15, 16):
        ws3.cell(total_row, c).number_format = "0.0" if c <= 4 else "0.0%"
    ws3.cell(11, 1,
             "※ 统计口径：及格 ≥60 分，优秀 ≥90 分；标准差为样本标准差；"
             "全部指标均由「成绩录入」公式联动计算（模拟示例数据）。")
    ws3.merge_cells("A11:Q11")
    _range_style(ws3, "A11:Q11", "note")
    ws3.row_dimensions[1].height = 34
    for r in range(2, 11):
        ws3.row_dimensions[r].height = 24
    ws3.row_dimensions[11].height = 32
    _set_col_widths(ws3, {"A": 15, "B:D": 11, "E:H": 12, "I:P": 11, "Q": 14, "R": 3, "S": 15, "T:U": 12})
    ws3.freeze_panes = "B2"
    ws3.auto_filter.ref = "A1:Q10"
    _change_cf(ws3, "D2:D10")
    _cf(ws3, "N2:N10", "<", "0.7", "BAD")
    _cf(ws3, "N2:N10", ">=", "0.9", "GOOD")
    _cf(ws3, "P2:P10", ">=", "0.3", "GOOD")
    _cf(ws3, "Q2:Q10", ">=", "10", "BAD")
    _cf(ws3, "H2:H9", ">", "15", "WARN")

    chart = _chart_base("各科期中 / 期末均分对比")
    chart.add_data(Reference(ws3, min_col=2, max_col=3, min_row=1, max_row=9), titles_from_data=True)
    chart.set_categories(Reference(ws3, min_col=1, min_row=2, max_row=9))
    ws3.add_chart(chart, "A13")

    chart = _chart_base("各科期末及格率与优秀率", 14.0, 8.5)
    chart.add_data(Reference(ws3, min_col=20, max_col=21, min_row=1, max_row=9), titles_from_data=True)
    chart.set_categories(Reference(ws3, min_col=19, min_row=2, max_row=9))
    ws3.add_chart(chart, "J13")

    # =====================================================================
    # Sheet 4 学生画像
    # =====================================================================
    ws4 = wb.create_sheet("学生画像")
    s4_headers = ["学号", "姓名", "期末总分", "期末排名", "排名变化",
                  *[f"{s}期末" for s in SUBJECTS],
                  "优势科目1", "优势科目2", "薄弱科目1", "薄弱科目2", "综合等级", "综合评价",
                  *([None] * 10), "科目", "班级均分", "榜首成绩", "末位成绩"]
    ws4.append(s4_headers)
    _range_style(ws4, "A1:S1", "th")
    _range_style(ws4, "AD1:AG1", "th2")
    for i, st in enumerate(ranked):
        r = i + 2
        sr = st["sr"]
        row = [
            st["id"], st["name"],
            f"='{S1}'!U{sr}",
            f"='{S2}'!A{r}",
            f"='{S2}'!G{r}",
            *[f"='{S1}'!{fc}{sr}" for fc in FIN_COLS],
            f"=INDEX('{S2}'!$Y$1:$AF$1,1,MATCH(LARGE('{S2}'!Y{r}:AF{r},1),'{S2}'!Y{r}:AF{r},0))",
            f"=INDEX('{S2}'!$Y$1:$AF$1,1,MATCH(LARGE('{S2}'!Y{r}:AF{r},2),'{S2}'!Y{r}:AF{r},0))",
            f"=INDEX('{S2}'!$Y$1:$AF$1,1,MATCH(SMALL('{S2}'!Y{r}:AF{r},1),'{S2}'!Y{r}:AF{r},0))",
            f"=INDEX('{S2}'!$Y$1:$AF$1,1,MATCH(SMALL('{S2}'!Y{r}:AF{r},2),'{S2}'!Y{r}:AF{r},0))",
            f'=IF(C{r}>=680,"A",IF(C{r}>=620,"B",IF(C{r}>=540,"C","D")))',
            f'=R{r}&"等｜"&IF(D{r}<=10,"尖子生",IF(D{r}<=30,"中上水平",IF(D{r}<=50,"中等水平","需重点帮扶")))'
            f'&"；"&IF(E{r}>0,"进步"&E{r}&"名",IF(E{r}<0,"退步"&ABS(E{r})&"名","名次稳定"))'
            f'&"；优势："&N{r}&"、"&O{r}&"，薄弱："&P{r}&"、"&Q{r}',
        ]
        ws4.append(row)
        _style(ws4.cell(r, 19), "tdAltLong" if r % 2 == 0 else "tdLong")
    _zebra(ws4, last, "S")
    for r in range(2, last + 1):
        _style(ws4.cell(r, 19), "tdAltLong" if r % 2 == 0 else "tdLong")
    ws4.cell(note_row, 1,
             "※ 雷达图数据：每位学生的 8 科期末成绩见 F:M 列，各科偏离班级均分见「排名表」Y:AF 列；"
             "右侧雷达图对比班级均分、榜首与末位学生（模拟示例数据）。")
    ws4.merge_cells(start_row=note_row, start_column=1, end_row=note_row, end_column=19)
    _range_style(ws4, f"A{note_row}:S{note_row}", "note")
    for s in range(8):
        r = s + 2
        score_col = get_column_letter(6 + s)
        ws4.cell(r, 30, f"='{S3}'!A{r}")
        ws4.cell(r, 31, f"='{S3}'!C{r}")
        ws4.cell(r, 32, f"={score_col}2")
        ws4.cell(r, 33, f"={score_col}{last}")
        base = "tdAlt" if r % 2 == 0 else "td"
        _style(ws4.cell(r, 30), base)
        _style(ws4.cell(r, 31), "tdAltDec" if r % 2 == 0 else "tdDec")
        _style(ws4.cell(r, 32), base)
        _style(ws4.cell(r, 33), base)
    ws4.row_dimensions[1].height = 34
    ws4.row_dimensions[note_row].height = 34
    for r in range(2, last + 1):
        ws4.row_dimensions[r].height = 22
    _set_col_widths(ws4, {"A": 12, "B": 10, "C": 10, "D:E": 9, "F:M": 9, "N:Q": 12,
                          "R": 9, "S": 60, "T:AC": 3, "AD": 10, "AE:AG": 12})
    ws4.freeze_panes = "B2"
    ws4.auto_filter.ref = f"A1:S{last}"
    _change_cf(ws4, f"E2:E{last}")
    _score_cf(ws4, f"F2:M{last}")
    _cf(ws4, f"R2:R{last}", "==", '"A"', "GOOD")
    _cf(ws4, f"R2:R{last}", "==", '"D"', "BAD")

    radar = RadarChart()
    radar.type = "marker"
    radar.title = "八科成绩雷达图：班级均分 / 榜首 / 末位"
    radar.width = 12.0
    radar.height = 9.5
    radar.add_data(Reference(ws4, min_col=31, max_col=33, min_row=1, max_row=9), titles_from_data=True)
    radar.set_categories(Reference(ws4, min_col=30, min_row=2, max_row=9))
    ws4.add_chart(radar, "AD12")

    # =====================================================================
    # Sheet 5 班级对比
    # =====================================================================
    ws5 = wb.create_sheet("班级对比")
    s5_headers = ["科目", "本班均分", "2班均分", "3班均分", "4班均分", "年级均分", "本班-年级差",
                  "本班及格率", "2班及格率", "3班及格率", "4班及格率",
                  "本班优秀率", "2班优秀率", "3班优秀率", "4班优秀率", None,
                  "科目（分布）", "优秀(≥90)", "良好(80-89)", "及格(60-79)", "不及格(<60)", "合计", "优秀率"]
    ws5.append(s5_headers)
    _range_style(ws5, "A1:O1", "th")
    _range_style(ws5, "Q1:W1", "th")
    for s in range(8):
        r = s + 2
        fr = f"'{S1}'!{FIN_COLS[s]}$2:{FIN_COLS[s]}${last}"
        style_base = "tdAlt" if r % 2 == 0 else "td"
        row = [
            SUBJECTS[s],
            f"='{S3}'!C{r}",
            *[p["means"][s] for p in peers],
            f"=ROUND(AVERAGE(B{r}:E{r}),1)",
            f"=ROUND(B{r}-F{r},1)",
            f"='{S3}'!N{r}",
            *[p["pass"][s] for p in peers],
            f"='{S3}'!P{r}",
            *[p["exc"][s] for p in peers],
            None,
            f"=A{r}",
            f'=COUNTIF({fr},">=90")',
            f'=COUNTIFS({fr},">=80",{fr},"<90")',
            f'=COUNTIFS({fr},">=60",{fr},"<80")',
            f'=COUNTIF({fr},"<60")',
            f"=SUM(R{r}:U{r})",
            f'=IF(OR(V{r}="",V{r}=0),"",R{r}/V{r})',
        ]
        ws5.append(row)
        for c in range(2, 8):
            _style(ws5.cell(r, c), "tdAltDec" if r % 2 == 0 else "tdDec")
        for c in range(8, 16):
            _style(ws5.cell(r, c), "tdAltPct" if r % 2 == 0 else "tdPct")
        _style(ws5.cell(r, 1), style_base)
        for c in range(17, 23):
            _style(ws5.cell(r, c), style_base)
        _style(ws5.cell(r, 23), "tdAltPct" if r % 2 == 0 else "tdPct")

    ws5.append([
        "全科平均", *[f'=IF(COUNT({get_column_letter(c)}2:{get_column_letter(c)}9)=0,"",AVERAGE({get_column_letter(c)}2:{get_column_letter(c)}9))'
                      for c in range(2, 7)],
        "=ROUND(B10-F10,1)",
        *[f'=IF(COUNT({get_column_letter(c)}2:{get_column_letter(c)}9)=0,"",AVERAGE({get_column_letter(c)}2:{get_column_letter(c)}9))'
          for c in range(8, 16)],
        None, "合计",
        "=SUM(R2:R9)", "=SUM(S2:S9)", "=SUM(T2:T9)", "=SUM(U2:U9)", "=SUM(V2:V9)",
        '=IF(OR(V10="",V10=0),"",R10/V10)',
    ])
    _range_style(ws5, "A10:O10", "sum")
    _range_style(ws5, "Q10:W10", "sum")
    for c in list(range(2, 8)):
        ws5.cell(10, c).number_format = "0.0"
    for c in list(range(8, 16)) + [23]:
        ws5.cell(10, c).number_format = "0.0%"
    ws5.cell(11, 1,
             f"※ 本班（{class_name}）均分、及格率、优秀率与成绩分布由「成绩录入」「统计分析」公式联动；"
             "2班/3班/4班为同年级模拟对照班数据，仅供演示对比。")
    ws5.merge_cells("A11:W11")
    _range_style(ws5, "A11:W11", "note")
    ws5.row_dimensions[1].height = 34
    for r in range(2, 11):
        ws5.row_dimensions[r].height = 24
    ws5.row_dimensions[11].height = 32
    _set_col_widths(ws5, {"A": 12, "B:G": 12, "H:O": 12, "P": 3, "Q": 15, "R:V": 13, "W": 10})
    ws5.freeze_panes = "B2"
    ws5.auto_filter.ref = "A1:O10"
    _change_cf(ws5, "G2:G10")
    _cf(ws5, "H2:H10", "<", "0.7", "BAD")
    _cf(ws5, "H2:H10", ">=", "0.9", "GOOD")
    _cf(ws5, "L2:L10", ">=", "0.3", "GOOD")
    _cf(ws5, "U2:U10", ">=", "10", "BAD")

    chart = _chart_base("各班级各科平均分对比")
    chart.add_data(Reference(ws5, min_col=2, max_col=5, min_row=1, max_row=9), titles_from_data=True)
    chart.set_categories(Reference(ws5, min_col=1, min_row=2, max_row=9))
    ws5.add_chart(chart, "A13")

    chart = _chart_base("本班期末成绩分段分布（人数）", 14.0, 8.5)
    chart.grouping = "stacked"
    chart.overlap = 100
    chart.add_data(Reference(ws5, min_col=18, max_col=21, min_row=1, max_row=9), titles_from_data=True)
    chart.set_categories(Reference(ws5, min_col=17, min_row=2, max_row=9))
    ws5.add_chart(chart, "J13")

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
