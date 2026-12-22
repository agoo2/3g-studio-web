"""Sparse, temporary worksheet storage. Only the visible pages stay in memory."""
import csv
from threading import RLock
import re
import numpy as np
from openpyxl.worksheet._read_only import ReadOnlyWorksheet
from openpyxl.utils import column_index_from_string
import io
import pickle
import zlib
from array import array
from bisect import bisect_right
from collections import OrderedDict
from tempfile import TemporaryFile
from pathlib import Path

from lxml import etree
from openpyxl.reader.excel import ExcelReader, SHARED_STRINGS
from openpyxl.worksheet._reader import WorkSheetParser

ROWS, COLS = 1048576, 16384


class Stopped(Exception):
    pass


class StringIndex:
    """Store strings on disk with 64-bit offsets, including rich text values."""

    def __init__(self):
        self.file = TemporaryFile()
        self.offsets = array("Q", [0])
        self.recent = {}

    def read(self, src, report):
        for _, node in etree.iterparse(
            src, events=("end",), tag="{*}si", resolve_entities=False, no_network=True
        ):
            value = "".join(
                t.text or "" for t in node.iter("{*}t") if not t.getparent().tag.endswith("}rPh")
            )
            self.file.write(value.replace("x005F_", "").encode("utf-8"))
            self.offsets.append(self.file.tell())
            node.clear()
            while node.getprevious() is not None:
                del node.getparent()[0]
            if len(self.offsets) % 8192 == 0:
                report(f"공유 문자열 {len(self.offsets)-1:,}개 읽는 중")

    def __getitem__(self, i):
        if i not in self.recent:
            start = self.offsets[i]
            self.file.seek(start)
            if len(self.recent) >= 4096:
                self.recent.clear()
            self.recent[i] = self.file.read(self.offsets[i + 1] - start).decode("utf-8")
        return self.recent[i]


class StreamWorksheet(ReadOnlyWorksheet):
    def _get_size(self):
        # Some exporters omit <dimension>. A normal size probe then scans
        # every row of every worksheet before the selected one is read.
        pass


class Reader(ExcelReader):
    def read_worksheets(self):
        for item, rel in self.parser.find_sheets():
            if rel.target in self.valid_files and rel.Type.endswith("/worksheet"):
                ws = StreamWorksheet(self.wb, item.name, rel.target, self.shared_strings)
                ws.sheet_state = item.state
                self.wb._sheets.append(ws)

    def read_strings(self):
        part = self.package.find(SHARED_STRINGS)
        if part is not None:
            self.shared_strings = StringIndex()
            with self.archive.open(part.PartName.lstrip("/")) as src:
                self.shared_strings.read(src, self.report)


class Sheet:
    """Each disk page contains nonempty rows, using sparse columns when necessary."""

    def __init__(self):
        self.file = TemporaryFile()
        self.lock = RLock()
        self.starts = []
        self.blocks = []
        self.recent = OrderedDict()
        self.height = self.width = 1
        self.numeric = set()
        self.occupied = set()
        self.identical = {}
        self.column_cache = OrderedDict()

    def __len__(self):
        return self.height

    def close(self):
        self.file.close()
        self.recent.clear()
        self.column_cache.clear()

    def _flush(self, rows):
        start = self.file.tell()
        # This is an in-process temporary file. Only our own primitive records are decoded.
        self.file.write(zlib.compress(pickle.dumps(rows, protocol=5), 1))
        self.starts.append(next(iter(rows)))
        self.blocks.append((start, self.file.tell() - start, max(rows)))
        rows.clear()

    def build(self, records):
        pages = {}
        size = 0
        for y, cells in records:
            if not cells:
                continue
            end = max(cells) + 1
            if end > COLS or y >= ROWS:
                raise ValueError("Excel의 최대 범위는 XFD1048576입니다.")
            self.width = max(self.width, end)
            self.height = max(self.height, y + 1)
            self.occupied.update(cells)
            if y == 0:
                first_seen = {}
                for col, v in cells.items():
                    if isinstance(v, str) and v.strip():
                        k = v.strip().casefold()
                        self.identical[col] = first_seen.setdefault(k, col)
                self.identical = {k: a for k, a in self.identical.items() if k != a}
            elif self.identical:
                for k, a in tuple(self.identical.items()):
                    if cells.get(k) != cells.get(a):
                        del self.identical[k]
            if len(self.numeric) < 64:
                self.numeric.update(k for k, v in cells.items() if isinstance(v, (int, float)))
            if end <= len(cells) * 2:
                pages[y] = tuple(cells.get(k) for k in range(end))
            else:
                pages[y] = cells
            size += len(cells)
            if size >= 65536 or len(pages) >= 4096:
                self._flush(pages)
                size = 0
        if pages:
            self._flush(pages)
        if self.width * self.height <= 100000:
            result = [self[i] for i in range(self.height)]
            self.close()
            return result
        return self

    def page(self, i):
        with self.lock:
            return self._page(i)

    def _page(self, i):
        if i not in self.recent:
            pos, n, _ = self.blocks[i]
            self.file.seek(pos)
            self.recent[i] = pickle.loads(zlib.decompress(self.file.read(n)))
            if len(self.recent) > 4:
                self.recent.popitem(last=False)
        self.recent.move_to_end(i)
        return self.recent[i]

    def raw(self, y):
        i = bisect_right(self.starts, y) - 1
        if i < 0 or self.blocks[i][2] < y:
            return ()
        return self.page(i).get(y, ())

    def cell(self, y, x):
        v = self.raw(y)
        return v.get(x) if isinstance(v, dict) else (v[x] if x < len(v) else None)

    def __getitem__(self, y):
        if isinstance(y, slice):
            return (self[i] for i in range(*y.indices(self.height)))
        if not 0 <= y < self.height:
            raise IndexError
        v = self.raw(y)
        if isinstance(v, dict):
            row = [None] * self.width
            for i, a in v.items():
                row[i] = a
            return row
        return list(v) + [None] * (self.width - len(v))

    def records(self):
        for i in range(len(self.starts)):
            for y, v in self.page(i).items():
                yield y, v if isinstance(v, dict) else {k: a for k, a in enumerate(v) if a is not None}

    def column(self, x, start, end):
        if x not in self.occupied:
            return [None] * (end - start)
        if start > 0 and x in self.column_cache:
            self.column_cache.move_to_end(x)
            return self.column_cache[x][start:end]
        if start > 0 and end - start >= 50000:
            values = np.full(self.height, np.nan)
            for i in range(len(self.starts)):
                for y, v in self.page(i).items():
                    if y == 0:
                        continue
                    a = v.get(x) if isinstance(v, dict) else v[x] if x < len(v) else None
                    if a is not None:
                        if not isinstance(a, (int, float)):
                            return self._raw_column(x, start, end)
                        values[y] = a
            if start > 0:
                self.column_cache[x] = values
                if len(self.column_cache) > 8:
                    self.column_cache.popitem(last=False)
                return values[start:end]
        return self._raw_column(x, start, end)

    def _raw_column(self, x, start, end):
        result = [None] * (end - start)
        for i in range(max(0, bisect_right(self.starts, start) - 1), len(self.starts)):
            if self.starts[i] >= end:
                break
            for y, v in self.page(i).items():
                if start <= y < end:
                    result[y - start] = (
                        v.get(x) if isinstance(v, dict) else (v[x] if x < len(v) else None)
                    )
        return result


def records(matrix):
    if isinstance(matrix, Sheet):
        yield from matrix.records()
    else:
        for y, row in enumerate(matrix):
            yield y, {x: v for x, v in enumerate(row) if v is not None}


def cell(matrix, y, x):
    if isinstance(matrix, Sheet):
        return matrix.cell(y, x)
    return matrix[y][x] if y < len(matrix) and x < len(matrix[y]) else None


class EditedSheet(Sheet):
    """Sparse snapshots over the original data, also safe for active preview readers."""

    def __init__(self, previous, changes):
        if isinstance(previous, EditedSheet):
            self.base = previous.base
            self.edits = previous.edits.copy()
        else:
            self.base = previous
            self.edits = {}
        self.height = len(previous)
        self.width = len(previous[0])
        for y, patch in changes.items():
            if y < 0 or y >= ROWS or min(patch) < 0 or max(patch) >= COLS:
                raise ValueError("Excel의 최대 범위는 XFD1048576입니다.")
            self.edits[y] = {**self.edits.get(y, {}), **patch}
            self.width = max(self.width, max(patch) + 1)
            self.height = max(self.height, y + 1)
        self.occupied = (
            set(previous.occupied)
            if isinstance(previous, Sheet)
            else {x for row in previous for x, v in enumerate(row) if v not in (None, "")}
        )
        self.numeric = set(getattr(previous, "numeric", ()))
        self.identical = {}
        for patch in changes.values():
            self.occupied.update(x for x, v in patch.items() if v is not None)
        if self.width * self.height <= 100000:
            self.occupied = {x for _, row in self.records() for x in row}

    def close(self):
        if isinstance(self.base, Sheet):
            self.base.close()

    def cell(self, y, x):
        row = self.edits.get(y)
        if row and x in row:
            return row[x]
        if y < len(self.base) and x < self.base_width:
            return cell(self.base, y, x)
        return None

    @property
    def base_width(self):
        return self.base.width if isinstance(self.base, Sheet) else len(self.base[0])

    def __getitem__(self, y):
        if isinstance(y, slice):
            return (self[i] for i in range(*y.indices(self.height)))
        if not 0 <= y < self.height:
            raise IndexError
        row = list(self.base[y]) if y < len(self.base) else []
        row.extend([None] * (self.width - len(row)))
        for x, v in self.edits.get(y, {}).items():
            row[x] = v
        return row

    def column(self, x, start, end):
        if x >= self.base_width or start >= len(self.base):
            values = []
        elif isinstance(self.base, Sheet):
            values = self.base.column(x, start, min(len(self.base), end))
        else:
            values = [row[x] for row in self.base[start:end]]
        patches = [
            (y - start, row[x]) for y, row in self.edits.items() if start <= y < end and x in row
        ]
        n = end - start
        if isinstance(values, np.ndarray):
            if not patches and len(values) == n:
                return values
            result = np.full(n, np.nan)
            result[: len(values)] = values
            try:
                for j, v in patches:
                    result[j] = v
                return result
            except (ValueError, TypeError):
                values = values.tolist()
        result = list(values) + [None] * (n - len(values))
        for j, v in patches:
            result[j] = v
        return result

    def records(self):
        pending = iter(sorted(self.edits))
        edited = next(pending, None)
        for y, row in records(self.base):
            while edited is not None and edited < y:
                yield edited, {x: v for x, v in self.edits[edited].items() if v is not None}
                edited = next(pending, None)
            if edited == y:
                row = {**row, **self.edits[y]}
                row = {x: v for x, v in row.items() if v is not None}
                edited = next(pending, None)
            yield y, row
        while edited is not None:
            yield edited, {x: v for x, v in self.edits[edited].items() if v is not None}
            edited = next(pending, None)


def paste_table(text, base=None, top=0, left=0):
    if not text.strip():
        raise ValueError("엑셀에서 데이터 범위를 먼저 복사해 주세요.")

    def merged():
        existing = iter(records(base)) if base is not None else iter(())
        old = next(existing, None)
        for y, row in enumerate(csv.reader(io.StringIO(text, newline=""), delimiter="\t"), top):
            if y >= ROWS or left + len(row) > COLS:
                raise ValueError("붙여넣을 영역이 Excel 최대 범위(XFD1048576)를 벗어납니다.")
            while old and old[0] < y:
                yield old
                old = next(existing, None)
            values = {}
            if old and old[0] == y:
                values = dict(old[1])
                old = next(existing, None)
            for x, val in enumerate(row, left):
                if val.strip():
                    values[x] = val
                else:
                    values.pop(x, None)
            yield y, values
        if old:
            yield old
        yield from existing

    return Sheet().build(merged())


class NumericSheet(Sheet):
    """Contiguous numeric records. Keep values in a single read-only NumPy buffer."""

    def __init__(self, first, table, positions=None):
        self.height = len(table) + 1
        self.positions = dict(
            zip(range(table.shape[1]) if positions is None else positions, range(table.shape[1]))
        )
        self.width = max(len(first), max(self.positions) + 1)
        self.first = first + [None] * (self.width - len(first))
        self.table = table
        self.table.setflags(write=False)
        self.numeric = set(self.positions)
        self.occupied = self.numeric.union(i for i, v in enumerate(first) if v is not None)

    def close(self):
        pass

    def __getitem__(self, y):
        if isinstance(y, slice):
            return (self[i] for i in range(*y.indices(self.height)))
        if not 0 <= y < self.height:
            raise IndexError
        if not y:
            return self.first
        row = [None] * self.width
        for x, j in self.positions.items():
            row[x] = float(self.table[y - 1, j])
        return row

    def cell(self, y, x):
        if y == 0:
            return self.first[x] if x < self.width else None
        if y < self.height and x in self.positions:
            return float(self.table[y - 1, self.positions[x]])
        return None

    def column(self, x, start, end):
        if x not in self.positions:
            if start > 0:
                return np.full(end - start, np.nan)
            return [self.first[x]] + [None] * (end - 1)
        if start > 0:
            return self.table[start - 1 : end - 1, self.positions[x]]
        return [self.first[x]] + self.table[: end - 1, self.positions[x]].tolist()

    def records(self):
        for y in range(self.height):
            yield y, {i: v for i, v in enumerate(self[y]) if v is not None}


def fast_numeric(ws, report):
    """Recognize contiguous A..N numeric rows. Any irregularity uses the general reader."""
    info = ws.parent._archive.getinfo(ws._worksheet_path)
    if info.file_size < 4_000_000 or 0 in ws.parent._date_formats:
        return
    with ws._get_source() as src:
        start = src.read(65536)
        if b"<sheetData>" not in start or b"</row>" not in start:
            return
        prefix, body = start.split(b"<sheetData>", 1)
        header, body = body.split(b"</row>", 1)
        if not header.startswith(b'<row r="1"') or b"<f" in header:
            return
        # Parse the header with the standard decoder so dates, shared strings
        # and inline text all retain their original types.
        first_xml = prefix + b"<sheetData>" + header + b"</row></sheetData></worksheet>"
        parser = WorkSheetParser(
            io.BytesIO(first_xml),
            ws._shared_strings,
            data_only=True,
            epoch=ws.parent.epoch,
            date_formats=ws.parent._date_formats,
        )
        one = next(parser.parse(), None)
        if one is None or one[0] != 1 or not one[1]:
            return
        first = [None] * max(c["column"] for c in one[1])
        for c in one[1]:
            first[c["column"] - 1] = c["value"]
        sample = body.partition(b"</row>")[0]
        addresses = re.findall(rb'<c r="([A-Z]{1,3})2"', sample)
        positions = [column_index_from_string(a.decode()) - 1 for a in addresses]
        if positions != sorted(set(positions)) or any(x >= COLS for x in positions):
            return
        columns = len(positions)
        if not 1 <= columns <= 32:
            return
        number = rb"(-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?)"
        row = rb'<row r="([0-9]+)"(?: spans="[0-9]+:[0-9]+")?(?: x14ac:dyDescent="[0-9.]+")?>'
        for address in addresses:
            attrs = re.search(rb'<c r="' + address + rb'2"((?: s="[0-9]+")?(?: t="n")?)><v>', sample)
            if not attrs:
                return
            style = re.search(rb's="([0-9]+)"', attrs[1])
            if style and int(style[1]) in ws.parent._date_formats:
                return
            row += (
                rb'<c r="' + address + rb'\1"' + re.escape(attrs[1]) + rb"><v>" + number + rb"</v></c>"
            )
        row += b"</row>"
        pattern = re.compile(row)
        # Only self-closing, value-free cells are safe to skip. Validate every
        # subsequent byte until </sheetData>, falling back on the first mismatch.
        blank_row = re.compile(
            rb'<row r="[0-9]+"(?: spans="[0-9]+:[0-9]+")?(?: x14ac:dyDescent="[0-9.]+")?>'
            rb'(?:<c r="[A-Z]{1,3}[0-9]+"(?: s="[0-9]+")?/>)*</row>'
        )
        trailing = False

        pages = []
        offset = 2
        while True:
            block = body + src.read(2**20)
            end = block.rfind(b"</row>")
            if end < 0:
                if not block.startswith(b"</sheetData>"):
                    return
                break
            block, body = block[: end + 6], block[end + 6 :]
            # Captured values alternate with gaps. A nonempty gap signals
            # an unexpected cell/row and forces a full, lossless fallback.
            if trailing or b"/>" in block:
                cut = 0 if trailing else block.rfind(b"<row ", 0, block.index(b"/>"))
                if cut < 0:
                    return
                cursor = cut
                for match in blank_row.finditer(block, cut):
                    if match.start() != cursor:
                        return
                    cursor = match.end()
                if cursor != len(block):
                    return
                trailing = True
                block = block[:cut]
                if not block:
                    continue
            tokens = pattern.split(block)
            stride = columns + 2
            if len(tokens) < stride or any(tokens[::stride]):
                return
            vals = np.column_stack(
                [np.asarray(tokens[i::stride], dtype=float) for i in range(1, stride)]
            )
            if (
                not np.array_equal(vals[:, 0], np.arange(offset, offset + len(vals)))
                or not np.isfinite(vals).all()
            ):
                return
            offset += len(vals)
            if offset > ROWS + 1 or (offset - 2) * columns > 12_000_000:
                return
            pages.append(vals[:, 1:].copy())
            report(f"{ws.title}  ·  {offset-1:,}행 읽는 중")
            if body.startswith(b"</sheetData>"):
                break
            if len(body) > 65536:
                return
        if pages:
            return NumericSheet(first, np.concatenate(pages), positions)


def read_excel(path, sheet=None, report=lambda text: None):
    if Path(path).suffix.lower() not in (".xlsx", ".xlsm"):
        raise ValueError("Excel 통합 문서(.xlsx, .xlsm)를 선택해 주세요.")
    reader = Reader(path, read_only=True, data_only=True, keep_links=False)
    reader.report = report
    try:
        reader.read()
        wb = reader.wb
        names = [a.title for a in wb.worksheets if a.sheet_state == "visible"]
        if not names:
            raise ValueError("표시된 워크시트가 없습니다.")
        ws = wb[sheet or names[0]]
        try:
            dense = fast_numeric(ws, report)
        except (ValueError, IndexError, OverflowError, SyntaxError):
            dense = None
        if dense is not None:
            return names, dense
        with ws._get_source() as src:
            parser = WorkSheetParser(
                src,
                ws._shared_strings,
                data_only=True,
                epoch=wb.epoch,
                date_formats=wb._date_formats,
                timedelta_formats=wb._timedelta_formats,
            )

            def rows():
                for n, (idx, row) in enumerate(parser.parse()):
                    if n % 2048 == 0:
                        report(f"{ws.title}  ·  {idx:,}행 읽는 중")
                    yield idx - 1, {
                        c["column"] - 1: c["value"]
                        for c in row
                        if c["value"] is not None and c["value"] != ""
                    }

            result = Sheet().build(rows())
            return names, result
    finally:
        reader.archive.close()
        if isinstance(reader.shared_strings, StringIndex):
            reader.shared_strings.file.close()
