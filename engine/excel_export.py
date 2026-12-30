"""Build a standalone chart sheet and graft it into a copy of an OOXML package."""
import io
import math
import numpy as np
from renderer import visible_indices, x_tick_mode, curve_options, pchip_values, sample_grid
from itertools import zip_longest
from openpyxl.chart.text import RichText
from openpyxl.drawing.text import CharacterProperties, Paragraph, ParagraphProperties, Font
from openpyxl.drawing.line import LineProperties
from renderer import theme_colors, font_label
import shutil
from copy import copy
from openpyxl.cell import WriteOnlyCell
from openpyxl.descriptors import MinMax
from sheet_store import records, EditedSheet
from tempfile import TemporaryFile
from stability import guard
import posixpath
import zipfile
from pathlib import Path
from lxml import etree as xml
from openpyxl import Workbook
from openpyxl.utils import get_column_letter
from openpyxl.drawing.image import Image
from openpyxl.chart import LineChart, BarChart, AreaChart, ScatterChart, PieChart, Series, Reference
from openpyxl.chart.data_source import AxDataSource, StrRef, StrData, StrVal, NumData, NumVal
from openpyxl.chart.label import DataLabelList
from openpyxl.chart.axis import ChartLines
from openpyxl.chart.shapes import GraphicalProperties
from openpyxl.chart.series import DataPoint
from openpyxl.chart.marker import Marker
from renderer import color, kind_for, dimensions, PALETTES
from data_io import destination, number, fieldname


class FullReference(Reference):
    # openpyxl 3.1.5 hardcodes 1,000,000, below the actual worksheet boundary.
    min_row = MinMax(min=1, max=1048576, expected_type=int)
    max_row = MinMax(min=1, max=1048576, expected_type=int)


def style_chart(main, charts, data, s, fig):
    bg, fg, grid, _ = theme_colors(s)
    bg, fg, grid = bg[1:], fg[1:], grid[1:]
    face = {
        "맑은 고딕": "Malgun Gothic",
        "나눔스퀘어네오": "NanumSquare Neo Regular",
        "경기천년제목": "GyeonggiTitle Medium",
        "Pretendard": "Pretendard",
        "Paperlogy": "Paperlogy 4 Regular",
    }[font_label(s["font"])]

    def props(scale=1, bold=False):
        return CharacterProperties(
            latin=Font(typeface=face),
            ea=Font(typeface=face),
            solidFill=fg,
            sz=round(s["size"] * scale * 100),
            b=bold,
            lang="ko-KR",
        )

    def text(scale=1):
        return RichText(
            p=[Paragraph(pPr=ParagraphProperties(defRPr=props(scale)), endParaRPr=props(scale))]
        )

    def title(t, scale=1, bold=False):
        if t is not None:
            t.overlay = False
            for p in t.tx.rich.p:
                p.pPr = ParagraphProperties(defRPr=props(scale, bold))
                for run in p.r:
                    run.rPr = props(scale, bold)

    def background():
        return GraphicalProperties(solidFill=bg, ln=LineProperties(noFill=True))

    main.roundedCorners = False
    main.graphical_properties = background()
    main.plot_area.spPr = background()
    title(main.title, 1.48, True)
    if main.legend:
        main.legend.overlay = False
        main.legend.txPr = text(0.94)
    for chart in charts:
        if isinstance(chart, PieChart):
            continue
        right = chart.y_axis.axId == 200
        target = fig.axes[1 if right and len(fig.axes) > 1 else 0]
        for dim, axis in (("x", chart.x_axis), ("y", chart.y_axis)):
            horizontal = dim == "x"
            category = horizontal and not isinstance(chart, ScatterChart)
            axis.axPos = "b" if horizontal else ("r" if right else "l")
            axis.tickLblPos = "high" if right and not horizontal else "low"
            axis.majorTickMark = axis.minorTickMark = "none"
            axis.crosses = "max" if right and not horizontal else "min"
            axis.txPr = text()
            if horizontal:
                texts = target.get_xticklabels()
                angle = texts[0].get_rotation() if texts else 0
                axis.txPr.bodyPr.rot = -60000 * int(angle if angle <= 180 else angle - 360)
                if not category and s["xformat"] == "지수 표기":
                    axis.numFmt = "0.00E+00"
            axis.spPr = GraphicalProperties(ln=LineProperties(solidFill=grid, w=11000))
            title(axis.title)
            if not horizontal and axis.title:
                axis.title.tx.rich.bodyPr.rot = -5400000
            if category:
                stride = max(1, math.ceil(len(data["labels"]) / max(4, dimensions(s)[0] * 1.6)))
                locations = target.get_xticks()
                if len(locations) >= 2 and np.allclose(np.diff(locations), locations[1] - locations[0]):
                    stride = round(locations[1] - locations[0])
                elif s["xstep"] and x_tick_mode(s) == "자동 생성":
                    stride = int(float(s["xstep"]))
                axis.tickLblSkip = axis.tickMarkSkip = max(1, stride)
            if axis.majorGridlines:
                if category and len(data["labels"]) > 100:
                    # Category gridlines can draw once per sample even with skipped labels.
                    axis.majorGridlines = None
                else:
                    dash = {"실선": "solid", "파선": "dash", "점선": "dot", "일점쇄선": "dashDot"}[s["gridstyle"]]
                    axis.majorGridlines = ChartLines(
                        spPr=GraphicalProperties(
                            ln=LineProperties(solidFill=grid, w=10000, prstDash=dash)
                        )
                    )
            if category:
                continue
            ticks = getattr(target, "get_" + dim + "ticks")()
            lo, hi = getattr(target, "get_" + dim + "lim")()
            if s["log" + dim]:
                if horizontal and s["xformat"] == "일반 숫자":
                    axis.numFmt = "0" if lo >= 1 else "0.###############"
                continue
            if horizontal and x_tick_mode(s) != "자동 생성":
                # A native Excel value axis only has one major unit. Never infer an
                # interval from the first two points of an irregular frequency series.
                axis.scaling.min, axis.scaling.max = float(lo), float(hi)
                if len(ticks) < 2 or not np.allclose(np.diff(ticks), ticks[1] - ticks[0], atol=0):
                    continue
                if not np.isclose((ticks[0] - lo) % (ticks[1] - ticks[0]), 0, atol=1e-10):
                    continue
            if len(ticks) >= 2 and hi > lo:
                step = axis.majorUnit or float(f"{ticks[1]-ticks[0]:.12g}")
                if step > 0 and (hi - lo) / step <= 300:
                    axis.majorUnit = step
                    if axis.scaling.min is None:
                        axis.scaling.min = math.floor(lo / step + 1e-8) * step
                    if axis.scaling.max is None:
                        axis.scaling.max = math.ceil(hi / step - 1e-8) * step
                    if 1e-7 <= step < 1e9 and not (horizontal and s["xformat"] == "지수 표기"):
                        places = len(f"{step:.8f}".rstrip("0").split(".")[-1])
                        axis.numFmt = "0" + ("." + "0" * places if places else "")
    return main


def native(sheet, data, s, fig):
    l, t, r, b = s["box"]

    def ref(i):
        if s["rows"]:
            return FullReference(
                sheet, min_row=t + i, max_row=t + i, min_col=l + int(s["header"]), max_col=r
            )
        return FullReference(
            sheet, min_col=l + i, max_col=l + i, min_row=t + int(s["header"]), max_row=b
        )

    groups = {}
    pie = s["kind"] == "원형"
    numeric_line = s["kind"] == "꺾은선" and s["x"] >= 0 and data["x"] is not None
    for i, d in enumerate(data["series"]):
        if i and pie:
            break
        o = d["opt"]
        k = kind_for(s, i, o)
        right = bool(o.get("right") and not pie)
        if k == "산점도" and s["kind"] == "혼합형":
            raise ValueError("Excel 혼합 차트에서 산점도는 지원되지 않습니다. 이미지로 삽입하거나 꺾은선으로 바꿔 주세요.")
        key = (right, k)
        if key not in groups:
            chart = {
                "꺾은선": ScatterChart if numeric_line else LineChart,
                "막대": BarChart,
                "누적 막대": BarChart,
                "영역": AreaChart,
                "원형": PieChart,
                "산점도": ScatterChart,
            }[k]()
            if isinstance(chart, ScatterChart):
                chart.scatterStyle = "lineMarker" if numeric_line else "marker"
            if isinstance(chart, BarChart):
                chart.type = "col"
                if k == "누적 막대":
                    chart.grouping = "stacked"
                    chart.overlap = 100
            if not pie:
                if right:
                    chart.y_axis.axId = 200
                    chart.y_axis.crosses = "max"
                    chart.y_axis.axPos = "r"
                    chart.y_axis.title = s["y2title"] or None
                elif s["show_y"]:
                    chart.y_axis.title = s["ytitle"] or None
                if s["show_x"]:
                    chart.x_axis.title = s["xtitle"] or None
                for dim, axis in [("x", chart.x_axis), ("y", chart.y_axis)]:
                    axis.delete = False
                    axis.majorGridlines = ChartLines() if s["grid" + dim] and not right else None
                    if right and dim == "y":
                        if s["logy"]:
                            axis.scaling.logBase = 10
                        continue
                    if dim == "x" and not isinstance(chart, ScatterChart):
                        continue
                    if s["log" + dim]:
                        axis.scaling.logBase = 10
                    elif s[dim + "step"] and (dim != "x" or x_tick_mode(s) == "자동 생성"):
                        axis.majorUnit = float(s[dim + "step"])
                    if s[dim + "min"]:
                        axis.scaling.min = float(s[dim + "min"])
                    if s[dim + "max"]:
                        axis.scaling.max = float(s[dim + "max"])
            if s["labels"]:
                chart.dLbls = DataLabelList(showVal=not pie, showPercent=pie)
            groups[key] = chart
        chart = groups[key]
        c = color(s, i, o)[1:]
        xref = ref(s["x"]) if s["x"] >= 0 else None

        def cache(nums):
            if len(nums) > 50000:
                return None
            return NumData(
                ptCount=len(nums), pt=[NumVal(idx=j, v=v) for j, v in enumerate(nums) if v is not None]
            )

        if k == "산점도" or numeric_line:
            if xref is None or data["x"] is None:
                raise ValueError("편집 가능한 산점도에는 숫자로 이루어진 X축 열 또는 행을 지정하세요.")
            ser = Series(ref(d["i"]), xref, title=d["name"])
            ser.xVal.numRef.numCache = cache(data["x"])
            ser.yVal.numRef.numCache = cache(d["y"])
        else:
            ser = Series(ref(d["i"]), title=d["name"])
            ser.val.numRef.numCache = cache(d["y"])
            if xref is not None:
                pts = (
                    [StrVal(idx=j, v=v) for j, v in enumerate(data["labels"])]
                    if len(data["labels"]) <= 50000
                    else []
                )
                ser.cat = AxDataSource(
                    strRef=StrRef(
                        f=str(xref), strCache=StrData(ptCount=len(pts), pt=pts) if pts else None
                    )
                )
        if k in ("산점도", "꺾은선"):
            if k == "꺾은선":
                ser.graphicalProperties.line.solidFill = c
            ser.graphicalProperties.line.width = int(12700 * o.get("lw", s["lw"]))
            ser.graphicalProperties.line.prstDash = {
                "실선": "solid",
                "파선": "dash",
                "점선": "dot",
                "일점쇄선": "dashDot",
            }[o.get("dash", "실선")]
            if k == "산점도":
                ser.graphicalProperties.line.noFill = True
            marker = {
                "없음": None,
                "원": "circle",
                "사각형": "square",
                "삼각형": "triangle",
                "마름모": "diamond",
                "십자": "plus",
            }[o.get("marker", s["marker"])]
            ser.marker = Marker(symbol=marker or ("circle" if k == "산점도" else None), size=6)
            ser.marker.graphicalProperties.solidFill = c
            ser.marker.graphicalProperties.line.solidFill = c
            ser.smooth = k == "꺾은선" and bool(o.get("smooth")) and float(o.get("smoothStrength", 100)) > 0
        elif pie:
            pal = PALETTES[s["palette"]]
            ser.dPt = [
                DataPoint(
                    idx=j, spPr=GraphicalProperties(solidFill=c if j == 0 else pal[j % len(pal)][1:])
                )
                for j in range(len(d["y"]))
            ]
        else:
            ser.graphicalProperties.solidFill = c
        chart.series.append(ser)
    charts = [groups[key] for key in sorted(groups, key=lambda k: (k[0], k[1] != "막대"))]
    main = charts[0]
    for other in charts[1:]:
        main += other
    if s["show_title"] and s["title"]:
        main.title = s["title"]
    if not s["legend"]:
        main.legend = None
    else:
        main.legend.position = {"위": "t", "아래": "b", "오른쪽": "r", "자동": "r"}[s["position"]]
    w, h = dimensions(s)
    main.width, main.height = w * 2.54, h * 2.54
    return style_chart(main, charts, data, s, fig)


def parse(buf):
    return xml.fromstring(buf, parser=xml.XMLParser(resolve_entities=False, no_network=True))


def encode(root):
    return xml.tostring(root, encoding="UTF-8", xml_declaration=True, standalone=True)


def graft(src, dst, extra, title, snapshot=None, interpolated=None):
    # Only three package manifests change. Old worksheet bytes are never re-serialized.
    bookname, relname, typename = "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "[Content_Types].xml"
    book, rels, types = [parse(src.read(n)) for n in (bookname, relname, typename)]
    sheets = book.find("{*}sheets")
    ns = xml.QName(sheets).namespace
    rn = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    if ns != "http://schemas.openxmlformats.org/spreadsheetml/2006/main":
        raise ValueError("일반 Excel 통합 문서 형식으로 다시 저장해 주세요.")
    if book.find("{*}workbookProtection") is not None and book.find("{*}workbookProtection").get(
        "lockStructure"
    ) in ("1", "true"):
        raise ValueError("통합 문서 구조가 보호되어 있습니다. Excel에서 보호 해제 후 다시 시도하세요.")
    names = set(src.namelist())

    def fresh(fmt):
        i = 1
        while fmt.format(i) in names:
            i += 1
        path = fmt.format(i)
        names.add(path)
        return path

    def attach_sheet(name):
        path = fresh("xl/worksheets/sheet{}.xml")
        sid = max(int(el.get("sheetId")) for el in sheets) + 1
        rid = "rIdGoodGraph" + str(sid)
        while any(rel.get("Id") == rid for rel in rels):
            rid += "G"
        xml.SubElement(
            sheets, "{" + ns + "}sheet", name=name, sheetId=str(sid), attrib={"{" + rn + "}id": rid}
        )
        xml.SubElement(rels, rels[0].tag, Id=rid, Type=rn + "/worksheet", Target=path[3:])
        return path

    streams = {}

    def stream_sheet(index, sheet_name):
        data_sheet = attach_sheet(sheet_name)
        streams[data_sheet] = f"xl/worksheets/sheet{index}.xml"
        xml.SubElement(
            types,
            "{" + xml.QName(types).namespace + "}Override",
            PartName="/" + data_sheet,
            ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml",
        )
    if snapshot:
        stream_sheet(1, snapshot)
    mapping = {
        "xl/worksheets/sheet2.xml": attach_sheet(title),
        "xl/drawings/drawing1.xml": fresh("xl/drawings/drawing{}.xml"),
        "xl/charts/chart1.xml": fresh("xl/charts/chart{}.xml"),
        "xl/media/image1.png": fresh("xl/media/image{}.png"),
    }
    if interpolated:
        stream_sheet(3, interpolated)
    files = {}
    manifest = parse(extra.read(typename))
    for old, new in mapping.items():
        if old not in extra.namelist():
            continue
        files[new] = extra.read(old)
        ct = next(
            (it.get("ContentType") for it in manifest if it.get("PartName") == "/" + old), "image/png"
        )
        xml.SubElement(
            types, "{" + xml.QName(types).namespace + "}Override", PartName="/" + new, ContentType=ct
        )

        def relpath(x):
            return posixpath.join(posixpath.dirname(x), "_rels", posixpath.basename(x) + ".rels")

        if relpath(old) in extra.namelist():
            links = parse(extra.read(relpath(old)))
            for link in links:
                target = posixpath.normpath(
                    posixpath.join(posixpath.dirname(old), link.get("Target"))
                ).lstrip("/")
                link.set("Target", "/" + mapping[target])
            files[relpath(new)] = encode(links)
    files.update({bookname: encode(book), relname: encode(rels), typename: encode(types)})
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as out:
        for info in src.infolist():
            if info.filename not in files:
                with src.open(info) as inp, out.open(copy(info), "w") as dest:
                    shutil.copyfileobj(inp, dest, 1024 * 1024)
        for data_sheet, original in streams.items():
            with extra.open(original) as inp, out.open(data_sheet, "w", force_zip64=True) as dest:
                shutil.copyfileobj(inp, dest, 1024 * 1024)
        for name, content in files.items():
            out.writestr(name, content)


def compact_chart(graph, data, s, fig):
    """An editable, labelled snapshot below the plot, not an extra source sheet."""
    if s["kind"] != "꺾은선" or data["x"] is None or len(data["labels"]) <= 50000:
        raise ValueError("빠른 차트는 숫자 X축의 5만 건 초과 꺾은선에 사용하세요.")
    x = np.asarray(data["x"], float)
    cols = data["series"]
    blocks = max(100, min(1200, 12000 // len(cols)))
    indices = np.unique(
        np.concatenate([visible_indices(x, np.asarray(d["y"], float), blocks) for d in cols])
    )
    start = math.ceil(dimensions(s)[1] * 96 / 16) + 6
    for _ in range(start - 2):
        graph.append([])
    graph.append(["표시용 데이터 · 저장 시점의 구간별 극값과 경계값입니다. 전체 데이터는 원본 시트에 있습니다."])

    def header(v):
        cell = WriteOnlyCell(graph, value=v)
        cell.data_type = "s"
        return cell

    graph.append([header(s["xtitle"] or "X")] + [header(d["name"]) for d in cols])
    sample = x[indices]
    reduced = [
        dict(
            d,
            i=i + 1,
            y=[float(v) if np.isfinite(v) else None for v in np.asarray(d["y"], float)[indices]],
        )
        for i, d in enumerate(cols)
    ]
    for j, v in enumerate(sample):
        graph.append([float(v)] + [d["y"][j] for d in reduced])
    compact = dict(data, x=sample.tolist(), labels=sample.tolist(), series=reduced)
    settings = dict(s, box=(1, start, len(cols) + 1, start + len(sample)), rows=False, header=True, x=0)
    return native(graph, compact, settings, fig)


def interpolation_sheet(wb, used, matrix, data, s, selected):
    """Store each selected series as one X/Y pair, even for different intervals."""
    if data["x"] is None:
        raise ValueError("보간값 저장에는 숫자 X축이 필요합니다.")
    x = np.asarray(data["x"], float)
    grids = {}
    for item in selected:
        step, _ = curve_options(item["opt"])
        if step not in grids:
            grids[step] = sample_grid(x, step)

    def samples(item):
        step, strength = curve_options(item["opt"])
        y = np.asarray(item["y"], float)
        grid = grids[step]
        for start in range(0, len(grid), 8192):
            block = grid[start:start+8192]
            values = pchip_values(x, y, block, strength)
            for pos, value in zip(block, values):
                yield float(pos), float(value) if math.isfinite(value) else None

    n = 1
    while f"보간값_{n:02}" in used:
        n += 1
    ws = wb.create_sheet(f"보간값_{n:02}")
    ws.freeze_panes = "A2"
    xname = fieldname(matrix, s, s["x"]) if s["x"] >= 0 else "순번"
    header = []
    for item in selected:
        for title in (xname or (s["xtitle"] if s["show_x"] else "X"), item["name"]):
            cell = WriteOnlyCell(ws, value=title)
            cell.data_type = "s"
            header.append(cell)
            ws.column_dimensions[get_column_letter(len(header))].width = max(18, min(42, len(title)+4))
    ws.append(header)
    for row in zip_longest(*(samples(d) for d in selected), fillvalue=(None, None)):
        ws.append([v for pair in row for v in pair])
    return ws.title


def save_excel(path, source, sheet, matrix, data, s, fig, editable):
    suffix = Path(source).suffix.lower() if source else ".xlsx"
    if Path(path).suffix.lower() != suffix:
        raise ValueError("파일 확장자는 " + suffix + " 형식이어야 합니다.")
    with destination(path, source) as tmp:
        edited = bool(source and isinstance(matrix, EditedSheet))
        selected = [
            d for i, d in enumerate(data["series"])
            if kind_for(s, i, d["opt"]) == "꺾은선"
            and d["opt"].get("smooth") and d["opt"].get("smoothExport")
        ]
        wb = Workbook(write_only=not source or edited or bool(selected))
        ws = wb.create_sheet() if wb.write_only else wb.active
        ws.title = sheet
        snapshot = None
        if source:
            with zipfile.ZipFile(source) as src:
                used = [
                    el.get("name").casefold()
                    for el in parse(src.read("xl/workbook.xml")).find("{*}sheets")
                ]
        else:
            used = [sheet.casefold()]
        if edited:
            i = 1
            while f"edited_{i:02}" in used:
                i += 1
            snapshot = ws.title = f"Edited_{i:02}"
        if not source or edited:
            left, top, right, bottom = s["box"]
            numeric_fields = {item["i"] for item in data["series"]}
            if data["x"] is not None and s["x"] >= 0:
                numeric_fields.add(s["x"])
            ws.freeze_panes = "B2"
            previous = 0
            for idx, row in records(matrix):
                j = idx + 1
                for gap in range(previous + 1, j):
                    ws.append([])
                previous = j
                output = [None] * (max(row, default=-1) + 1)
                for pos, v in row.items():
                    col = pos + 1
                    cell = WriteOnlyCell(ws)
                    if top <= j <= bottom and left <= col <= right and isinstance(v, str):
                        field, offset = (j - top, col - left) if s["rows"] else (col - left, j - top)
                        if (
                            field in numeric_fields
                            and offset >= int(s["header"])
                            and number(v) is not None
                        ):
                            if not edited and v.endswith("%"):
                                cell.number_format = "0.00%"
                            v = number(v)
                    # Source workbooks have their own style IDs. Keep this additional sheet value-only.
                    if edited and not isinstance(v, (bool, int, float, str)):
                        v = str(v)
                    cell.value = v
                    if isinstance(cell.value, str):
                        cell.data_type = "s"  # Never interpret pasted text as a formula.
                    output[pos] = cell
                ws.append(output)
        i = 1
        while f"graph_{i:02}" in used:
            i += 1
        graph = wb.create_sheet(f"Graph_{i:02}")
        graph.sheet_view.showGridLines = False
        if editable == "compact":
            graph.add_chart(compact_chart(graph, data, s, fig), "B2")
        elif editable:
            graph.add_chart(native(ws, data, s, fig), "B2")
        else:
            buf = io.BytesIO()
            w, h = dimensions(s)
            guard(int(min(w * h * min(s["dpi"], 300) ** 2, 24000000) * 12 / 1048576))
            fig.savefig(
                buf,
                format="png",
                dpi=min(s["dpi"], 300, math_floor_dpi(w, h)),
                transparent=s["transparent"],
            )
            buf.seek(0)
            pic = Image(buf)
            pic.width, pic.height = w * 96, h * 96
            graph.add_image(pic, "B2")
        interpolated = interpolation_sheet(wb, used, matrix, data, s, selected) if selected else None
        if source:
            with TemporaryFile() as pack:
                wb.save(pack)
                with zipfile.ZipFile(source) as src, zipfile.ZipFile(pack) as extra:
                    graft(src, tmp, extra, graph.title, snapshot, interpolated)
        else:
            wb.save(tmp)


def math_floor_dpi(w, h):
    return max(1, int((24000000 / (w * h)) ** 0.5))
