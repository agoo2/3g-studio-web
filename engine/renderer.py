"""Portable Matplotlib renderer, also used in the exported script."""
import math
import os
from pathlib import Path
from functools import lru_cache
import numpy as np
from matplotlib.figure import Figure
from matplotlib import font_manager, rc_context
from matplotlib.ticker import MultipleLocator, FuncFormatter, MaxNLocator

FONTS = {
    "맑은 고딕": ("Malgun Gothic", "Malgun Gothic"),
    "나눔스퀘어네오": ("NanumSquare Neo Regular", "NanumSquare Neo Bold"),
    "경기천년제목": ("GyeonggiTitle", "GyeonggiTitle"),
    "Pretendard": ("Pretendard", "Pretendard"),
    "Paperlogy": ("Paperlogy", "Paperlogy"),
}


def font_label(name):
    for label, pair in FONTS.items():
        if name == label or name in pair:
            return label
    return "맑은 고딕"


@lru_cache(maxsize=1)
def register_fonts():
    # Register only within this process. Do not install fonts system-wide.
    folder = Path(__file__).resolve().with_name("fonts")
    if __name__ == "renderer":
        for name in (
            "NanumSquareNeo",
            "NanumSquareNeoB",
            "Paperlogy-4Regular",
            "Paperlogy-7Bold",
            "Pretendard-Regular",
            "Pretendard-Bold",
        ):
            path = folder / (name + ".ttf")
            if path.is_file():
                font_manager.fontManager.addfont(str(path))
    for filename in ("경기천년제목_Medium.ttf", "경기천년제목_Bold.ttf"):
        path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / filename
        if path.is_file():
            font_manager.fontManager.addfont(str(path))
    return {f.name for f in font_manager.fontManager.ttflist}


def font_stack(name, bold=False):
    available = register_fonts()
    family = FONTS[font_label(name)][int(bold)]
    return list(
        dict.fromkeys(
            f
            for f in [
                family,
                "Malgun Gothic",
                FONTS["나눔스퀘어네오"][int(bold)],
                "AppleGothic",
                "DejaVu Sans",
            ]
            if f in available
        )
    ) or ["sans-serif"]


PALETTES = {
    "오션": ["#2964E8", "#0DA390", "#F29646", "#8959D9", "#E35074", "#2AABC8"],
    "아이리스": ["#714BD8", "#4094F5", "#F17197", "#22BFA4", "#FFB555", "#645A9B"],
    "포레스트": ["#146C62", "#83B342", "#EEAC42", "#3766A5", "#BC5553", "#589EAC"],
    "선셋": ["#EC6344", "#F6AB41", "#9F5095", "#3F7292", "#48AB83", "#4650BA"],
    "모노": ["#182339", "#586478", "#8994A6", "#B5BBC4", "#424952", "#717781"],
    "저널": ["#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00", "#56B4E9"],
}
THEMES = {
    # background, foreground, grid, palette, frame
    "모던": ("#FFFFFF", "#23324C", "#DEE5F0", "오션", False),
    "사이언티픽": ("#FFFFFF", "#121212", "#CECECE", "저널", True),
    "미니멀": ("#FFFFFF", "#374151", "#ECEEF2", "모노", False),
    "비즈니스": ("#F8FAFE", "#17345D", "#D0DBEA", "포레스트", False),
    "다크": ("#16223A", "#F1F5FF", "#3B4965", "아이리스", False),
    "사용자 지정": ("#FFFFFF", "#172842", "#DBE3EF", "오션", False),
}
KINDS = ["꺾은선", "막대", "산점도", "혼합형", "누적 막대", "영역", "원형"]
DASH = {"실선": "-", "파선": "--", "점선": ":", "일점쇄선": "-."}
MARK = {"없음": "", "원": "o", "사각형": "s", "삼각형": "^", "마름모": "D", "십자": "+"}


def color(s, i, opts):
    pal = PALETTES[s["palette"]]
    return opts.get("color") or pal[i % len(pal)]


def kind_for(s, i, opts):
    if s["kind"] == "혼합형":
        return opts.get("kind") or ("꺾은선" if i else "막대")
    return s["kind"]


def dimensions(s):
    k = {"cm": 2.54, "inch": 1, "px": s["dpi"]}[s["unit"]]
    w, h = s["width"] / k, s["height"] / k
    if min(w, h) <= 0 or not 0.15 <= w / h <= 8:
        raise ValueError("가로와 세로의 비율을 조정해 주세요.")
    return w, h


def fit_line(x, y, mode, degree):
    ok = np.isfinite(x) & np.isfinite(y)
    x, y = x[ok], y[ok]
    if mode == "지수" and np.any(y <= 0):
        raise ValueError("지수 추세선에는 양수 Y값만 사용할 수 있습니다.")
    n = degree if mode == "다항식" else 1
    if len(np.unique(x)) <= n:
        raise ValueError(f"추세선에 서로 다른 X값이 {n+1}개 이상 필요합니다.")
    c = np.polyfit(x, np.log(y) if mode == "지수" else y, n)

    def predict(t):
        z = np.polyval(c, t)
        return np.exp(z) if mode == "지수" else z

    xx = np.linspace(x.min(), x.max(), 200)
    ss = np.sum((y - y.mean()) ** 2)
    r = f"{1-np.sum((y-predict(x))**2)/ss:.4f}" if ss else "N/A"
    if mode == "지수":
        eq = f"{math.exp(c[1]):.4g} exp({c[0]:.4g}x)"
    else:
        eq = " ".join(
            f"{a:+.4g}" + ("" if p == 0 else "x" if p == 1 else f"x^{p}")
            for p, a in zip(range(n, -1, -1), c)
        ).lstrip("+")
    return xx, predict(xx), f"y = {eq}   R² = {r}"


def render(data, s, dpi=100):
    font = font_stack(s["font"])
    with rc_context(
        {
            "font.family": font,
            "font.weight": 500 if font[0] == "GyeonggiTitle" else 400,
            "font.size": s["size"],
            "axes.unicode_minus": False,
            "text.parse_math": False,
        }
    ):
        return _draw(data, s, dpi)


def curve_options(opt):
    """Use an empty interval for automatic sampling. Strength is a percentage."""
    raw = str(opt.get("smoothStep", "")).strip()
    try:
        step = float(raw) if raw else None
        strength = float(opt.get("smoothStrength", 100))
    except (TypeError, ValueError, OverflowError):
        raise ValueError("보간 간격은 양수, 곡선 강도는 0~100으로 입력하세요.") from None
    if step is not None and (not math.isfinite(step) or step <= 0):
        raise ValueError("보간 간격은 0보다 큰 숫자로 입력하거나 비워 두세요.")
    if not 0 <= strength <= 100 or not strength.is_integer():
        raise ValueError("곡선 강도는 0~100으로 입력하세요.")
    return step, strength


def check_curve_x(x):
    if not np.isfinite(x).all() or not (
        np.all(x[1:] > x[:-1]) or np.all(x[1:] < x[:-1])
    ):
        raise ValueError("PCHIP 보간에는 중복 없이 오름차순 또는 내림차순인 X값이 필요합니다.")


def sample_grid(x, step, preview=False):
    """Uniform grid in original X units. Always include the last measurement."""
    check_curve_x(x)
    if len(x) < 2:
        return x.copy()
    span = float(abs(x[-1] - x[0]))
    limit = 1048575  # leave one row for the Excel header
    if step is None:
        # Keep every original knot for automatic sampling, even on a nonuniform X axis.
        n = min(10, (limit - 1) // (len(x) - 1))
        if n == 0:
            raise ValueError("보간 시트에 헤더가 들어갈 수 있도록 범위를 줄여 주세요.")
        return np.append(np.linspace(x[:-1], x[1:], n, endpoint=False, axis=1), x[-1])
    ratio = span / step
    if not math.isfinite(ratio) or ratio > limit - 1 + 1e-8:
        raise ValueError("보간값이 Excel의 행 한도를 넘습니다. 간격을 늘리거나 범위를 줄이세요.")
    nearest = round(ratio)
    count = max(1, nearest if abs(ratio-nearest) < 1e-8 else math.ceil(ratio))
    stride = max(1, math.ceil(count / 100000)) if preview else 1
    points = x[0] + math.copysign(step, x[-1]-x[0]) * np.arange(0, count, stride)
    points = np.append(points, x[-1])
    # Align round-off at nominal knots (e.g. 3 * 0.1 versus 0.3).
    asc = x if x[0] < x[-1] else x[::-1]
    j = np.clip(np.searchsorted(asc, points), 1, len(x)-1)
    near = np.where(abs(points-asc[j]) < abs(points-asc[j-1]), asc[j], asc[j-1])
    tolerance = np.minimum(step*1e-7, 8*np.spacing(np.maximum(abs(points), span)))
    points = np.where(abs(points-near) <= tolerance, near, points)
    if not np.all(np.diff(points) * np.sign(x[-1]-x[0]) > 0):
        raise ValueError("X값에 비해 보간 간격이 너무 작습니다. 간격을 늘려 주세요.")
    return points


def pchip_values(x, y, points, strength=100):
    """PCHIP on ordered source samples, blended with linear interpolation.

    Only inspect neighbours of requested intervals. Missing Y values split the
    data into independent runs. Derivatives at run boundaries use one-sided
    three-point slopes, capped to keep each interval within its endpoint values.
    """
    if len(x) == 1:
        return np.where(points == x[0], y[0], np.nan)
    if x[0] > x[-1]:
        x, y = x[::-1], y[::-1]
    i = np.clip(np.searchsorted(x, points, side="right") - 1, 0, len(x)-2)
    h = x[i+1] - x[i]
    lo, hi = y[i], y[i+1]
    t = (points-x[i]) / h
    delta = hi-lo
    secant = delta/h
    linear = lo + t*delta

    def neighbor(j):
        k = np.clip(j, 0, len(x)-2)
        width = x[k+1]-x[k]
        return width, np.where(j == k, (y[k+1]-y[k])/width, np.nan)

    def tangent(adjacent, opposite):
        a, da = adjacent
        b, db = opposite
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            middle = 3*(a+h) / ((2*h+a)/da + (h+2*a)/secant)
            middle = np.where(da*secant > 0, middle, 0)
            outer = ((2*h+b)*secant - h*db)/(h+b)
            outer = np.sign(secant)*np.clip(np.sign(secant)*outer, 0, 3*np.abs(secant))
            return np.where(np.isfinite(da), middle, np.where(np.isfinite(db), outer, secant))

    values = linear
    if strength:
        before, after = neighbor(i-1), neighbor(i+1)
        m0, m1 = tangent(before, after), tangent(after, before)
        correction = t*(1-t)*((1-t)*(h*m0-delta) + t*(delta-h*m1))
        values = linear + (strength/100)*correction
    # Recover exact knots even beside a gap and never extrapolate.
    values = np.where(points == x[i], lo, np.where(points == x[i+1], hi, values))
    return np.where((points < x[0]) | (points > x[-1]), np.nan, values)


def smooth_line(x, y, visible, opt, categorical=False):
    """Merge original marker coordinates into the display grid only."""
    step, strength = curve_options(opt)
    knots = x[visible]
    if len(knots) < 2:
        return knots, y[visible], 1
    n = max(2, min(32, 100000 // len(knots)))
    base = np.append(np.linspace(knots[:-1], knots[1:], n, endpoint=False, axis=1), knots[-1])
    if step is None:
        check_curve_x(x)
        points = base
        markers = np.arange(len(knots))*n
    else:
        # A coarse export grid must not flatten the preview between measurements.
        points = np.union1d(sample_grid(x, step, preview=True), base)
        markers = np.searchsorted(points, knots)
        if x[-1] < x[0]:
            points = points[::-1]
            markers = len(points)-1-markers
    values = pchip_values(x, y, points, strength)
    if categorical:
        # A mixed bar/line chart uses equally spaced category centres.
        xp = np.arange(1, len(x)+1, dtype=float)
        points = (np.interp(points, x, xp) if x[0] < x[-1]
                  else np.interp(points, x[::-1], xp[::-1]))
    if len(x) > 50000:
        markers = markers[::max(1, len(knots)//90)]
    return points, values, markers


def visible_indices(x, y, blocks=3200):
    """Keep endpoints, XY extremes and gaps per block in original order."""
    if len(y) <= 50000:
        return slice(None)
    width = math.ceil(len(y) / blocks)
    length = (-len(y)) % width
    offsets = np.arange(0, len(y), width)
    ids = [offsets, offsets + width - 1]
    for v in (x, y):
        a = np.pad(v, (0, length), constant_values=np.nan).reshape(-1, width)
        ids.extend(
            [
                offsets + np.where(np.isnan(a), np.inf, a).argmin(axis=1),
                offsets + np.where(np.isnan(a), -np.inf, a).argmax(axis=1),
            ]
        )
    holes = np.isnan(a)
    ids.append((offsets + holes.argmax(axis=1))[holes.any(axis=1)])
    return np.unique(np.minimum(np.concatenate(ids), len(y) - 1))


def theme_colors(s):
    bg, fg, grid, _, box = THEMES[s["theme"]]
    if s["theme"] == "사용자 지정":
        bg, fg, grid = s["bg"], s["fg"], s["gridcolor"]
    return bg, fg, grid, box


# Keep this logic together with render(): Python exports embed this file verbatim.
X_TICK_MODES = ("자동 생성", "원본 데이터", "직접 지정")
X_DENSITIES = ("자동", "전체 표시", "N개마다")
X_FORMATS = ("일반 숫자", "지수 표기")
X_GRIDS = ("표시 눈금", "전체 데이터")
X_DEFAULTS = dict(
    xticks=X_TICK_MODES[0],
    xlogticks=X_TICK_MODES[1],
    xcustom="",
    xformat=X_FORMATS[0],
    xdensity=X_DENSITIES[0],
    xevery=2,
    xautoangle=True,
    xgrid=X_GRIDS[0],
)


def x_tick_mode(s):
    key = "xlogticks" if s["logx"] else "xticks"
    return s.get(key, X_DEFAULTS[key])


def _manual_ticks(text, log):
    try:
        values = np.array([float(t) for t in text.replace(",", " ").replace(";", " ").split()])
    except ValueError:
        raise ValueError("X축 눈금은 숫자를 쉼표나 공백으로 구분해 입력하세요. 예) 50, 63, 80") from None
    if not len(values) or not np.isfinite(values).all():
        raise ValueError("직접 지정할 X축 눈금을 입력하세요. 예) 50, 63, 80")
    if log and np.any(values <= 0):
        raise ValueError("로그 X축의 눈금은 0보다 커야 합니다.")
    return np.unique(values)


def _number_label(value, scientific):
    if value == 0:
        return "0"
    if scientific:
        return np.format_float_scientific(value, trim="-", exp_digits=1)
    return np.format_float_positional(value, trim="-")


def _generated_ticks(ax, lo, hi, log, step, x):
    if log:
        start, end = math.floor(math.log10(lo)), math.ceil(math.log10(hi))
        factors = (1, 2, 5) if end - start <= 5 else (1,)
        with np.errstate(over="ignore", under="ignore"):
            base = np.power(10.0, np.arange(start, end + 1, max(1, (end - start) // 12)))
            ticks = (base[:, None] * factors).ravel()
        ticks = ticks[(lo <= ticks) & (ticks <= hi)]
        if len(ticks) >= 2:
            return ticks
        # A narrow log range may contain no powers of ten.
        locator = MaxNLocator(nbins=5)
    elif step is not None:
        locator = MultipleLocator(step)
    else:
        locator = MaxNLocator(nbins="auto", integer=bool(np.all(x == np.trunc(x))))
    locator.set_axis(ax.xaxis)
    ticks = locator.tick_values(lo, hi)
    return ticks[(ticks >= lo) & (ticks <= hi)]


def _source_in_view(x, lo, hi):
    # No sorting or per-row label creation for an already ordered time series.
    values = x if np.all(x[1:] > x[:-1]) else np.unique(x)
    return values[values.searchsorted(lo) : values.searchsorted(hi, "right")]


def _thin_x_labels(labels, position, s):
    """Measure in points, independent of the preview raster DPI."""
    from matplotlib.backends.backend_agg import RendererAgg

    size = s["size"]
    font = font_manager.FontProperties(size=size)
    measure = RendererAgg(1, 1, 144)
    widths, heights, _ = (
        np.asarray([measure.get_text_width_height_descent(t, font, False) for t in labels]).T / 2
    )
    heights = np.maximum(heights, 0.78 * size)
    gap = max(1.5, size * 0.15)
    angles = (0, 45, 90) if s["xautoangle"] else (s["rotate"],)
    best = None
    for angle in angles:
        theta = math.radians(angle)
        span = widths * abs(math.cos(theta)) + heights * abs(math.sin(theta))
        left, right = position - span / 2, position + span / 2
        if np.all(left[1:] >= right[:-1] + gap):
            return slice(None), angle
        if s["xdensity"] != "자동":
            continue
        # Keep the two outer values, then fill the space between them.
        keep = [0]
        for i in range(1, len(labels) - 1):
            if left[i] >= right[keep[-1]] + gap and right[i] + gap <= left[-1]:
                keep.append(i)
        if left[-1] >= right[0] + gap:
            keep.append(len(labels) - 1)
        if best is None or len(keep) > len(best[0]):
            best = (keep, angle)
    if best is not None:
        return best
    return slice(None), angles[-1]


def _x_axis(ax, x, labels, categorical, s, step, grid):
    from matplotlib.ticker import FixedLocator, FixedFormatter, NullLocator, NullFormatter
    from matplotlib.collections import LineCollection

    lo, hi = ax.get_xlim()
    log = s["logx"]
    mode = x_tick_mode(s)
    original = (
        _source_in_view(x, lo, hi)
        if (categorical or mode == "원본 데이터" or (s["gridx"] and s["xgrid"] == "전체 데이터"))
        else None
    )
    if mode == "직접 지정":
        ticks = _manual_ticks(s["xcustom"], log)
        if categorical and np.any(ticks != np.trunc(ticks)):
            raise ValueError("범주형 X축은 첫 항목을 1로 하여 정수 순번을 지정하세요.")
        if categorical:
            ticks = ticks[(ticks >= 1) & (ticks <= len(labels))]
        ticks = ticks[(ticks >= lo) & (ticks <= hi)]
        if not len(ticks):
            raise ValueError("지정한 X축 눈금이 표시 범위 밖에 있습니다. 최솟값과 최댓값을 확인하세요.")
    elif categorical:
        if step is not None and not step.is_integer():
            raise ValueError("범주 축의 간격에는 정수를 입력하세요.")
        ticks = original
        if step is not None:
            ticks = ticks[(ticks - 1) % int(step) == 0]
    elif mode == "원본 데이터":
        ticks = original
    else:
        ticks = _generated_ticks(ax, lo, hi, log, step, x)

    if s["xdensity"] == "N개마다":
        ticks = ticks[:: s["xevery"]]
    if s["xdensity"] != "자동" and len(ticks) > 300:
        raise ValueError(f"X축 눈금이 {len(ticks):,}개입니다. 자동 표시를 선택하거나 N을 늘려 300개 이하로 조정하세요.")
    project = np.log10 if log else np.asarray
    bounds = project([lo, hi])
    if len(ticks) > 300:
        # Pick actual data coordinates close to evenly spaced screen positions.
        targets = np.linspace(*bounds, 300)
        if log:
            targets = np.power(10.0, targets)
        ids = np.clip(ticks.searchsorted(targets), 0, len(ticks) - 1)
        ids[0], ids[-1] = 0, len(ticks) - 1
        ticks = ticks[np.unique(ids)]
    if categorical:
        text = [str(labels[int(i) - 1]) for i in ticks]
    else:
        values = ticks
        if mode == "자동 생성":
            rounded = [float(f"{v:.12g}") for v in ticks]
            if len(set(rounded)) == len(ticks):
                values = rounded
        text = [_number_label(v, s["xformat"] == "지수 표기") for v in values]
    angle = 0 if s["xautoangle"] else s["rotate"]
    if len(ticks) > 1:
        width = ax.figure.get_figwidth() * 72
        margin = 40 + s["size"] * (3 + 2 * s["show_y"] + 4 * (len(ax.figure.axes) > 1))
        if s["legend"] and s["position"] == "오른쪽":
            margin += (
                max((len(line.get_label()) for line in ax.lines), default=8) * s["size"] * 0.7 + 52
            )
        usable = max(width * 0.28, width - margin)
        position = (project(ticks) - bounds[0]) / (bounds[1] - bounds[0]) * usable
        keep, angle = _thin_x_labels(text, position, s)
        ticks = ticks[keep]
        text = np.asarray(text, dtype=object)[keep].tolist()

    # Fixed coordinates preserve the continuous/log transform and manual limits.
    ax.xaxis.set_major_locator(FixedLocator(ticks))
    ax.xaxis.set_major_formatter(FixedFormatter(text))
    ax.xaxis.set_minor_locator(NullLocator())
    ax.xaxis.set_minor_formatter(NullFormatter())
    ax.tick_params(axis="x", labelrotation=angle)
    if s["gridx"]:
        style = dict(color=grid, linewidth=0.85, linestyle=DASH[s["gridstyle"]])
        if s["xgrid"] == "표시 눈금":
            ax.xaxis.grid(True, **style)
        else:
            if len(original) > 10000:
                raise ValueError("세로 격자선이 1만 개를 초과합니다. ‘표시 눈금’을 선택하거나 X축 범위를 줄이세요.")
            # Independent from label thinning. Do not allocate a Text/Tick per gridline.
            segments = np.empty((len(original), 2, 2))
            segments[:, :, 0] = original[:, None]
            segments[:, :, 1] = (0, 1)
            ax.add_collection(
                LineCollection(segments, transform=ax.get_xaxis_transform(), zorder=0.5, **style),
                autolim=False,
            )


def _draw(data, s, dpi):
    bg, fg, grid, box = theme_colors(s)
    w, h = dimensions(s)
    fig = Figure(figsize=(w, h), dpi=dpi, facecolor=bg, layout="constrained")
    fig.get_layout_engine().set(w_pad=0.22, h_pad=0.18)
    ax = fig.subplots()
    ax.set_facecolor(bg)
    size = s["size"]
    if s["show_title"]:
        fig.suptitle(
            s["title"],
            color=fg,
            fontsize=size * 1.48,
            weight="bold",
            fontfamily=font_stack(s["font"], True),
        )
    series = data["series"]
    labels = data["labels"]
    if s["kind"] == "원형":
        y = np.array(series[0]["y"], float)
        valid = np.isfinite(y) & (y != 0)
        if not valid.any() or (y[valid] < 0).any():
            raise ValueError("원형 그래프에는 음수 없이 하나 이상의 양수가 필요합니다.")
        names = np.asarray(labels)[valid]
        if len(names) > 100:
            raise ValueError("원형 그래프는 100개 이하의 항목을 선택해 주세요.")
        colors = PALETTES[s["palette"]].copy()
        colors[0] = color(s, 0, series[0]["opt"])
        parts = ax.pie(
            y[valid],
            labels=None if s["legend"] else names,
            autopct="%1.1f%%" if s["labels"] else None,
            startangle=90,
            counterclock=False,
            colors=colors,
            wedgeprops={"edgecolor": bg, "linewidth": 1.6},
            textprops={"color": fg},
        )
        if s["legend"]:
            legend(ax, parts[0], names, s, fg, bg)
        return fig
    kinds = [kind_for(s, i, d["opt"]) for i, d in enumerate(series)]
    has_bar = any("막대" in k for k in kinds)
    if len(labels) * sum("막대" in k for k in kinds) > 10000:
        raise ValueError("막대가 10,000개를 초과합니다. 범위를 줄이거나 꺾은선 그래프를 선택하세요.")
    if s["logx"] and (has_bar or data["x"] is None):
        raise ValueError("X축 로그에는 양수인 숫자 X값과 꺾은선·산점도·영역 그래프가 필요합니다.")
    categorical = data["x"] is None or has_bar
    x = np.arange(1, len(labels) + 1, dtype=float) if categorical else np.asarray(data["x"], float)
    if s["logx"] and (not np.isfinite(x).all() or np.min(x) <= 0):
        raise ValueError("X축 로그를 사용하려면 모든 X값이 양수여야 합니다.")
    right = ax.twinx() if any(d["opt"].get("right") for d in series) else None
    width = 0.72 / max(1, kinds.count("막대"))
    stacks = {}
    handles, names = [], []
    for i, (d, k) in enumerate(zip(series, kinds)):
        o = d["opt"]
        a = right if o.get("right") else ax
        y = np.asarray(d["y"], float)
        if s["logy"] and np.any(y <= 0):
            raise ValueError(f"{d['name']} 계열에 0 또는 음수가 있어 Y축 로그를 적용할 수 없습니다.")
        c = color(s, i, o)
        lw = o.get("lw", s["lw"])
        marker = MARK[o.get("marker", s["marker"])]
        ls = DASH[o.get("dash", "실선")]
        top, xx = y, x
        visible = visible_indices(x, y, s.get("_preview_blocks", 3200))
        vx, vy = x[visible], y[visible]
        if "막대" in k:
            base = np.zeros_like(y)
            if k == "막대":
                xx = x + width * (kinds[:i].count(k) - (kinds.count(k) - 1) / 2)
            else:
                pos, neg = stacks.setdefault(a, (np.zeros_like(y), np.zeros_like(y)))
                base = np.where(y >= 0, pos, neg)
                pos += np.nan_to_num(y.clip(min=0))
                neg += np.nan_to_num(y.clip(max=0))
                top = base + y
            item = a.bar(xx, y, width=width, bottom=base, color=c, zorder=2)
        elif k == "산점도":
            item = a.scatter(
                vx,
                vy,
                color=c,
                marker=marker or "o",
                s=lw * (2 if len(x) > 50000 else 20),
                alpha=0.9,
                zorder=4,
            )
        else:
            markers = max(1, len(vy) // 90) if len(x) > 50000 else 1
            if k == "꺾은선" and o.get("smooth"):
                if data["x"] is None and (o.get("smoothStep") or o.get("smoothExport")):
                    raise ValueError("보간 간격 지정과 보간값 저장에는 숫자 X축이 필요합니다.")
                numeric = np.asarray(data["x"], float) if data["x"] is not None else x
                vx, vy, markers = smooth_line(numeric, y, visible, o, has_bar)
            if k == "영역":
                a.fill_between(vx, vy, alpha=0.21, color=c, zorder=2)
            (item,) = a.plot(
                vx,
                vy,
                color=c,
                alpha=0.76 if len(series) > 1 and len(x) > 50000 else 1,
                linewidth=lw,
                linestyle=ls,
                marker=marker,
                markevery=markers,
                markersize=lw + 4,
                markeredgecolor=bg,
                markeredgewidth=1.2,
                zorder=4,
            )
        handles.append(item)
        names.append(d["name"])
        err = o.get("error", s["error"])
        if err != "없음":
            n = np.isfinite(y).sum()
            if n < 2 and err != "직접 입력":
                raise ValueError("표준편차와 표준오차 계산에는 값이 2개 이상 필요합니다.")
            dy = (
                o.get("errval", s["errval"])
                if err == "직접 입력"
                else np.nanstd(y, ddof=1) / (np.sqrt(n) if err == "표준오차" else 1)
            )
            a.errorbar(
                xx[visible],
                top[visible],
                yerr=dy,
                fmt="none",
                ecolor=c,
                elinewidth=1.1,
                capsize=4,
                zorder=3,
            )
        if s["labels"]:
            if len(x) * len(series) > 2000:
                raise ValueError("레이블은 최대 2,000개까지 표시할 수 있습니다.")
            for u, v, t in zip(xx, y, top):
                if np.isfinite(v):
                    a.annotate(
                        f"{v:,.6g}",
                        (u, t),
                        textcoords="offset points",
                        xytext=(0, 7 if v >= 0 else -14),
                        ha="center",
                        color=fg,
                        fontsize=size * 0.88,
                    )
        if s["trend"] != "없음":
            t, z, eq = fit_line(x, y, s["trend"], s["degree"])
            (line,) = a.plot(t, z, "--", color=c, lw=1.45)
            handles.append(line)
            names.append((d["name"] + " · " + eq) if s["equation"] else d["name"] + " 추세선")
    for a in [ax] + ([right] if right is not None else []):
        a.tick_params(colors=fg, which="both", length=4 if box else 0, pad=8)
        for key, sp in a.spines.items():
            sp.set_visible(
                box or key == "bottom" or (right is not None and key == "right") or key == "left"
            )
            sp.set_color(fg if box else grid)
        a.set_axisbelow(True)
        a.margins(x=0.045, y=0.16 if s["labels"] else 0.10)
        if s["logy"]:
            a.set_yscale("log")
        else:
            a.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:,.7g}"))
        if a is right:
            if s["y2title"]:
                a.set_ylabel(s["y2title"], color=fg, labelpad=10)
    if s["logx"]:
        ax.set_xscale("log")
    for dim in ["x", "y"]:
        if s["show_" + dim]:
            getattr(ax, "set_" + dim + "label")(s[dim + "title"], color=fg, labelpad=10)
        if dim == "y" and s["gridy"]:
            getattr(ax, dim + "axis").grid(
                True, color=grid, linewidth=0.85, linestyle=DASH[s["gridstyle"]]
            )
        allow_step = not s["log" + dim] and (dim == "y" or x_tick_mode(s) == "자동 생성")
        try:
            lo, hi = [float(s[dim + key]) if s[dim + key].strip() else None for key in ("min", "max")]
            step = float(s[dim + "step"]) if allow_step and s[dim + "step"].strip() else None
        except ValueError:
            raise ValueError(f"{dim.upper()}축 범위와 간격에는 숫자를 입력하세요.") from None
        v = (lo, hi, step)
        if any(a is not None and not np.isfinite(a) for a in v):
            raise ValueError("축 범위에는 유한한 수를 입력하세요.")
        if s["log" + dim] and any(a is not None and a <= 0 for a in [lo, hi]):
            raise ValueError("로그 축의 범위는 양수여야 합니다.")
        limits = getattr(ax, "get_" + dim + "lim")()
        low = limits[0] if lo is None else lo
        high = limits[1] if hi is None else hi
        if low >= high:
            raise ValueError(f"{dim.upper()}축 최댓값을 최솟값보다 크게 지정하세요.")
        if lo is not None or hi is not None:
            getattr(ax, "set_" + dim + "lim")(low, high)
        if step is not None and not s["log" + dim]:
            if step <= 0 or (high - low) / step > 300:
                raise ValueError("눈금 간격은 양수이며 눈금 수가 300개 이하여야 합니다.")
            if dim == "y":
                ax.yaxis.set_major_locator(MultipleLocator(step))
        if dim == "x":
            _x_axis(ax, x, labels, categorical, s, step, grid)
    if s["legend"]:
        legend(ax, handles, names, s, fg, bg)
    elif s["trend"] != "없음" and s["equation"]:
        legend(ax, handles[1::2], names[1::2], s, fg, bg)
    return fig


def legend(ax, handles, names, s, fg, bg):
    loc, anchor = {
        "위": ("lower center", (0.5, 1.01)),
        "아래": ("upper center", (0.5, -0.19 if s["show_x"] else -0.11)),
        "오른쪽": ("center left", (1.14 if any(a is not ax for a in ax.figure.axes) else 1.01, 0.5)),
        "자동": ("best", None),
    }[s["position"]]
    cols = 1 if s["position"] in ["자동", "오른쪽"] or s["trend"] != "없음" else min(4, len(names))
    ax.legend(
        handles,
        names,
        loc=loc,
        bbox_to_anchor=anchor,
        ncol=cols,
        frameon=anchor is None,
        facecolor=bg,
        edgecolor=bg,
        labelcolor=fg,
        fontsize=s["size"] * 0.94,
    )
