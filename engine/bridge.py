"""The UI sends settings and rectangular page requests, never executable code."""
from pathlib import Path
import csv, gc, io, json, traceback
from collections import OrderedDict
import numpy as np
from js import postMessage, Object
from pyodide.ffi import to_js
from data_io import (
    defaults,
    DEMO,
    prepare,
    fieldname,
    fields,
    display,
    number,
    save_image,
    save_code,
    read_excel,
    clipboard,
    letter,
)
from renderer import render, register_fonts, font_stack, dimensions
from sheet_store import EditedSheet, NumericSheet, Sheet, cell
from session import RenderSession
from excel_export import save_excel

register_fonts()
session = RenderSession()
book = None
sheet = "Data"
sheets = [sheet]
table = DEMO
versions = OrderedDict([(0, table)])
revision = 0
counter = 0
cache = None
signature = None


def progress(text):
    postMessage(to_js({"message": text}, dict_converter=Object.fromEntries))


def reset_render():
    global cache, signature
    cache = signature = session.data = None
    session.release()


def meta():
    return dict(
        height=len(table),
        width=len(table[0]),
        sheet=sheet,
        sheets=sheets,
        revision=revision,
        empty=not bool(active_columns()),
    )


def active_columns():
    if isinstance(table, Sheet):
        return sorted(table.occupied)
    return sorted({i for row in table for i, v in enumerate(row) if v not in (None, "")})


def equal_axis_value(a, b):
    # An unselected duplicate time column can stay as text in the Excel copy.
    if a == b:
        return True
    value = number(a)
    return value is not None and value == number(b)


def cols(s):
    l, t, r, b = s["box"]
    if s["rows"] and b - t >= 16384:
        raise ValueError("행 기준으로 사용할 범위를 16,384행 이내로 지정하세요.")
    if s["rows"]:
        items = [(j, display(cell(table, j - 1, l - 1))) for j in range(t, b + 1)]
    else:
        items = [(i + 1, display(cell(table, t - 1, i))) for i in active_columns()]
    first, last = (t, b) if s["rows"] else (l, r)
    active = [i - first for i, _ in items if first <= i <= last]
    header = any(v and number(v) is None for i, v in items if first + int(first != last) <= i <= last)
    x = active[0] if len(active) > 1 else -1
    dup = []
    if x >= 0 and not s["rows"] and s["header"]:
        col = l - 1 + x
        name = display(cell(table, t - 1, col)).strip().casefold()
        if name:
            for i in active[1:]:
                j = l - 1 + i
                if display(cell(table, t - 1, j)).strip().casefold() != name:
                    continue
                if isinstance(table, NumericSheet):
                    same = np.array_equal(table.column(col, t, b), table.column(j, t, b))
                elif isinstance(table, Sheet) and t == 1 and table.identical.get(j) == col:
                    same = True
                elif isinstance(table, Sheet) and b - t > 50000:
                    same = False
                else:
                    same = all(
                        equal_axis_value(cell(table, y, col), cell(table, y, j))
                        for y in range(t, b)
                    )
                if same:
                    dup.append(i)
    ys = [i for i in active if i != x and i not in dup]
    if not s["rows"] and isinstance(table, NumericSheet) and t == 1 and s["header"]:
        ys = [i for i in ys if i + l - 1 in table.numeric]
    if len(ys) > 60 or len(ys) > 3 and (r - l + 1) * (b - t + 1) > 3000000:
        ys = ys[:3]
    return dict(items=items, x=x, ys=ys, header=header)


def load(req):
    global table, book, sheet, sheets, versions, revision
    action = req["action"]
    newpath = None
    names = ["Data"]
    if action in ("file", "sheet"):
        newpath = req.get("path", book)
        names, m = read_excel(newpath, req.get("sheet"), progress)
    elif action == "paste":
        m = clipboard(req["text"], top=req.get("y", 0), left=req.get("x", 0))
    elif action == "new":
        m = [[None]]
    elif action == "demo":
        m = DEMO
    else:
        raise ValueError("지원되지 않는 입력입니다.")
    if book and newpath != book:
        Path(book).unlink(missing_ok=True)
    reset_render()
    if isinstance(table, Sheet):
        table.close()
    table = m
    book = newpath
    sheet = req.get("sheet") or names[0]
    sheets = names
    revision = 0
    versions = OrderedDict([(0, m)])
    s = defaults()
    s.update(box=[1, 1, len(m[0]), len(m)])
    s["header"] = len(m) > 1 and any(
        display(v) and number(v) is None for v in m[0][int(len(m[0]) > 1) :]
    )
    return {**meta(), **cols(s), "header": s["header"]}


def edit(req):
    global table, revision, counter
    y, x = req["y"], req["x"]
    if req.get("clear"):
        h, w = req["clear"]
        if h * w > 100000:
            raise ValueError("선택 영역을 10만 셀 이하로 줄여 주세요.")
        delta = {r: {c: None for c in range(x, x + w)} for r in range(y, y + h)}
    elif req.get("paste"):
        delta = {}
        n = 0
        for j, row in enumerate(csv.reader(io.StringIO(req["text"], newline=""), delimiter="\t"), y):
            n += len(row)
            if n > 100000:
                raise ValueError("큰 표는 새 표로 붙여넣기를 이용하세요.")
            if row:
                delta[j] = {k: v if v.strip() else None for k, v in enumerate(row, x)}
    else:
        text = req["text"]
        delta = {y: {x: text if text.strip() else None}}
    if delta:
        updated = EditedSheet(table, delta)
        reset_render()
        table = updated
        counter += 1
        revision = counter
        versions[revision] = table
        while len(versions) > 101:
            versions.popitem(last=False)
    return meta()


def prepared(s):
    global cache, signature
    sig = (s["box"], s["rows"], s["header"], s["x"], s["exclude"])
    if signature != sig:
        l, t, r, b = s["box"]
        if not (1 <= l <= r <= len(table[0]) and 1 <= t <= b <= len(table)):
            raise ValueError("표 안의 셀 범위를 선택하세요.")
        if s["rows"] and b - t >= 16384:
            raise ValueError("행 기준 범위를 줄여 주세요.")
        count = len(fields(s)) - len(s["exclude"]) - int(s["x"] >= 0)
        if count > 60:
            raise ValueError("Y계열은 60개 이하로 선택하세요.")
        if (r - l + 1 if s["rows"] else b - t + 1) * count > 48000000:
            raise ValueError("메모리 보호를 위해 계열 수나 범위를 줄여 주세요.")
        value = prepare(table, s)
        cache, signature = value, sig
    for item in cache["series"]:
        opt = s["options"].get(item["key"], {})
        item.update(
            opt=opt, name=opt.get("name") or fieldname(table, s, item["i"]) or "계열 " + item["key"]
        )
    return cache


def preview(req):
    s = req["s"]
    d = prepared(s)
    result = session.draw(
        s,
        req["pixels"],
        d if session.data is not d else None,
        [(item["name"], item["opt"]) for item in d["series"]],
    )
    w, h, rgba, reused = result
    path = Path("/tmp/frame.rgba")
    path.write_bytes(rgba)
    return dict(
        output=str(path),
        w=w,
        h=h,
        points=len(d["labels"]),
        series=len(d["series"]),
        skipped=d["skipped"],
        missing=d["missing"],
        numeric=d["x"] is not None,
        reused=reused,
        font=font_stack(s["font"])[0],
    )


def export(req):
    s = req["s"]
    fmt = req["format"]
    if fmt not in ["png", "jpg", "pdf", "svg", "py", "excel", "compact", "chart"]:
        raise ValueError("파일 형식을 확인하세요.")
    excel = fmt in ("excel", "compact", "chart")
    ext = (Path(book).suffix if book else ".xlsx") if excel else "." + fmt
    out = Path("/tmp/out" + ext)
    w, h = dimensions(s)
    if min(w, h) < 0.8 or max(w, h) > 100:
        raise ValueError("크기는 각 변 0.8~100인치 범위에서 지정하세요.")
    d = prepared(s)
    if fmt == "py":
        save_code(out, d, s)
    else:
        fig = render(d, s, 100)
        try:
            if excel:
                save_excel(
                    out,
                    book,
                    sheet,
                    table,
                    d,
                    s,
                    fig,
                    {"excel": False, "compact": "compact", "chart": True}[fmt],
                )
            else:
                save_image(out, fig, s)
        finally:
            fig.clear()
            del fig
            gc.collect()
    return dict(output=str(out))


def run(op, r):
    global table, revision
    if op == "fonts":
        from matplotlib import font_manager

        names = set()
        for idx in range(r["count"]):
            path = f"/tmp/local{idx}.ttf"
            try:
                font_manager.fontManager.addfont(path)
                names.add(font_manager.fontManager.ttflist[-1].name)
            except (RuntimeError, OSError):
                continue
        register_fonts.cache_clear()
        reset_render()
        return {"names": sorted(names)}
    if op == "load":
        return load(r)
    if op == "edit":
        return edit(r)
    if op == "goto":
        revision = r["revision"]
        table = versions[revision]
        reset_render()
        return meta()
    if op == "cols":
        return cols(r["s"])
    if op == "page":
        x, y = r["x"], r["y"]
        return dict(
            cells=[
                [display(cell(table, j, i)) for i in range(x, min(x + r["w"], len(table[0])))]
                for j in range(y, min(y + r["h"], len(table)))
            ]
        )
    if op == "copy":
        x, y, w, h = r["x"], r["y"], r["w"], r["h"]
        if w * h > 100000:
            raise ValueError("복사 범위는 10만 셀까지 가능합니다.")
        out = io.StringIO()
        writer = csv.writer(out, delimiter="\t")
        for j in range(y, y + h):
            writer.writerow([display(cell(table, j, i)) for i in range(x, x + w)])
        return {"text": out.getvalue()}
    if op == "preview":
        return preview(r)
    if op == "export":
        return export(r)
    raise ValueError("잘못된 요청입니다.")


def dispatch(op, text):
    try:
        result = run(op, json.loads(text))
        return json.dumps(result, ensure_ascii=False, allow_nan=False)
    except Exception as exc:
        if op == "preview":
            session.release()
        message = (
            str(exc)
            if isinstance(exc, ValueError)
            else "작업을 완료할 수 없습니다. 파일 형식과 범위를 확인하세요. (" + type(exc).__name__ + ")"
        )
        if not isinstance(exc, ValueError):
            traceback.print_exc()
        return json.dumps({"error": message}, ensure_ascii=False)
