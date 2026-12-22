import numpy as np
import json
import math
import os
import tempfile
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

from sheet_store import Sheet, cell, paste_table as clipboard, read_excel
from openpyxl.utils import get_column_letter as letter, range_boundaries
from renderer import dimensions, X_DEFAULTS
from stability import guard


def defaults():
    return dict(
        kind="꺾은선",
        theme="모던",
        palette="오션",
        font="맑은 고딕",
        size=12,
        title="그래프 제목",
        show_title=True,
        show_x=False,
        show_y=False,
        xtitle="X축 제목",
        ytitle="Y축 제목",
        y2title="보조 Y축 제목",
        legend=True,
        position="위",
        labels=False,
        gridx=False,
        gridy=True,
        gridstyle="실선",
        rotate=0,
        **X_DEFAULTS,
        logx=False,
        logy=False,
        xmin="",
        xmax="",
        xstep="",
        ymin="",
        ymax="",
        ystep="",
        lw=2.6,
        marker="원",
        trend="없음",
        degree=2,
        equation=True,
        error="없음",
        errval=1.0,
        bg="#FFFFFF",
        fg="#172842",
        gridcolor="#DBE3EF",
        width=25.4,
        height=13.97,
        unit="cm",
        dpi=300,
        transparent=False,
        rows=False,
        header=True,
        x=0,
        exclude=[],
        options={},
    )


DEMO = [["월", "서울", "부산", "대전"]] + [
    [f"{i+1}월", *r]
    for i, r in enumerate(
        zip(
            [42, 52, 49, 67, 63, 78, 84, 75, 82, 96, 90, 108],
            [28, 36, 44, 39, 51, 55, 64, 59, 68, 72, 79, 86],
            [18, 25, 21, 32, 29, 42, 39, 47, 53, 48, 56, 63],
        )
    )
]


def display(v):
    if isinstance(v, datetime) and v.time() == datetime.min.time():
        return v.date().isoformat()
    return "" if v is None else str(v)


def number(value):
    if isinstance(value, (int, float)):
        n = float(value)
    else:
        t = display(value).replace(",", "").strip().replace("−", "-")
        try:
            n = float(t.rstrip("%")) / (100 if t.endswith("%") else 1)
        except ValueError:
            return None
    return n if math.isfinite(n) else None


def from_bounds(box):
    l, t, r, b = box
    return f"{letter(l)}{t}:{letter(r)}{b}"


def bounds(matrix, area):
    try:
        l, t, r, b = range_boundaries(area.replace(" ", "").upper())
        if any(x == 0 for x in (l, t, r, b)):
            raise ValueError
        l, t, r, b = l or 1, t or 1, r or len(matrix[0]), b or len(matrix)
        if not (1 <= l <= r <= len(matrix[0]) and 1 <= t <= b <= len(matrix)):
            raise ValueError
        return l, t, r, b
    except (ValueError, TypeError):
        raise ValueError("시트 안의 셀 범위를 입력하세요. 예) A1:D20, A:D, 1:20") from None


def fields(s):
    l, t, r, b = s["box"]
    return [str(i) for i in range(t, b + 1)] if s["rows"] else [letter(i) for i in range(l, r + 1)]


def fieldname(matrix, s, i):
    l, t, _, _ = s["box"]
    return (
        display(cell(matrix, t - 1 + (i if s["rows"] else 0), l - 1 + (0 if s["rows"] else i)))
        if s["header"]
        else ""
    )


def prepare(matrix, s):
    l, t, r, b = s["box"]
    idx = fields(s)

    def values(i):
        if s["rows"]:
            return matrix[t + i - 1][l - 1 + int(s["header"]) : r]
        if isinstance(matrix, Sheet):
            return matrix.column(l - 1 + i, t - 1 + int(s["header"]), b)
        return [row[l - 1 + i] for row in matrix[t - 1 + int(s["header"]) : b]]

    xcol = s["x"]
    if not -1 <= xcol < len(idx):
        raise ValueError("X축에 사용할 행이나 열을 선택하세요.")
    n = (r - l + 1 if s["rows"] else b - t + 1) - int(s["header"])
    if n < 1:
        raise ValueError("데이터 범위를 늘리거나 첫 줄 이름 옵션을 해제해 주세요.")
    excluded = set(s["exclude"])
    if len(idx) - len(excluded) - int(xcol >= 0) > 60 and isinstance(matrix, Sheet):
        raise ValueError("Y계열 버튼에서 그릴 계열을 60개 이하로 선택하세요.")
    raw_x = values(xcol) if xcol >= 0 else np.arange(1, n + 1) if n > 50000 else range(1, n + 1)
    if isinstance(raw_x, np.ndarray) and n > 50000 and np.isfinite(raw_x).all():
        labels = x = raw_x
    else:
        labels = [display(a) for a in raw_x]
        x = [number(a) for a in labels]
        if None in x:
            x = None
        elif n > 50000:
            x = np.asarray(x, dtype=float)
    series, missing, skipped = [], 0, []
    for i, key in enumerate(idx):
        if i == xcol or i in excluded:
            continue
        raw = values(i)
        if n > 50000 and isinstance(raw, np.ndarray):
            y = raw
            blanks = int(np.isnan(y).sum())
        elif n > 50000:
            y = np.fromiter((number(v) if v is not None else None for v in raw), dtype=float, count=n)
            blanks = int(np.isnan(y).sum())
        else:
            y = [number(v) for v in raw]
            blanks = y.count(None)
        if blanks == n:
            skipped.append(key)
            continue
        missing += blanks
        opts = s["options"].get(key, {})
        series.append(
            dict(
                name=opts.get("name") or fieldname(matrix, s, i) or f"계열 {key}",
                i=i,
                key=key,
                opt=opts,
                y=y,
            )
        )
    if not series:
        raise ValueError("숫자 계열이 없습니다. 범위와 X축, 첫 줄 이름 설정을 확인하세요. 수식은 Excel에서 계산 후 저장해 주세요.")
    if len(series) > 60:
        raise ValueError("표시할 계열을 60개 이하로 선택하세요.")
    return dict(labels=labels, x=x, series=series, missing=missing, skipped=skipped)


@contextmanager
def destination(path, source=None):
    path = Path(path)
    if source and (
        path.resolve() == Path(source).resolve()
        or (path.exists() and Path(source).exists() and path.samefile(source))
    ):
        raise ValueError("원본 파일은 덮어쓸 수 없습니다. 다른 이름이나 경로를 선택하세요.")
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=path.suffix, delete=False) as f:
        tmp = Path(f.name)
    try:
        yield tmp
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def save_image(path, fig, s, source=None):
    fmt = Path(path).suffix.lower().lstrip(".")
    if fmt not in ["png", "svg", "pdf", "jpg", "jpeg"]:
        raise ValueError("PNG, JPG, SVG, PDF 형식으로 저장하세요.")
    if fmt not in ["svg", "pdf"]:
        w, h = dimensions(s)
        if w * h * s["dpi"] ** 2 > 100000000 or max(w, h) * s["dpi"] > 32000:
            raise ValueError("이미지가 너무 큽니다. 크기 또는 DPI를 줄여 주세요. (최대 1억 픽셀)")
        guard(int(w * h * s["dpi"] ** 2 * 12 / 1048576))
    with destination(path, source) as tmp:
        old = fig.get_size_inches()
        try:
            if fmt not in ("svg", "pdf"):
                # Agg truncates fractional pixels. Round cm to the closest physical pixel.
                dpi = s["dpi"]
                fig.set_size_inches(*((round(v * dpi) + 1e-6) / dpi for v in (w, h)))
            fig.savefig(
                tmp,
                format=fmt,
                dpi=s["dpi"],
                transparent=s["transparent"] and fmt not in ["jpg", "jpeg"],
            )
        finally:
            fig.set_size_inches(old)


def save_code(path, data, s, source=None):
    code = Path(__file__).with_name("renderer.py").read_text(encoding="utf-8")
    payload = json.dumps(
        [data, s],
        ensure_ascii=False,
        allow_nan=False,
        default=lambda a: np.where(np.isfinite(a), a.astype(object), None).tolist(),
    )
    code += "\n# pip install numpy matplotlib\nimport json\nfrom pathlib import Path\n"
    code += f"data, settings = json.loads({payload!r})\n"
    code += """fig = render(data, settings)
fig.savefig(Path(__file__).with_suffix('.png'), dpi=settings['dpi'], transparent=settings['transparent'])
"""
    with destination(path, source) as tmp:
        tmp.write_text(code, encoding="utf-8")
