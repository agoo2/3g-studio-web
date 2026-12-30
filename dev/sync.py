"""Refresh the web engine from a local 3G Studio source directory (no user files)."""
import sys
from pathlib import Path
import json, shutil, ast

web = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else web.parent / "source"
sys.path.insert(0, str(src))
from renderer import (
    KINDS,
    FONTS,
    MARK,
    DASH,
    THEMES,
    PALETTES,
    X_DENSITIES,
    X_TICK_MODES,
    X_GRIDS,
    X_FORMATS,
    render,
    register_fonts,
)
from data_io import DEMO, defaults, prepare
from ui_style import paths
from design_library import VERSION, LIBRARY, DESIGN_MENU

register_fonts()
base = defaults()
base.update(box=[1, 1, 4, len(DEMO)], show_y=True)
info = dict(
    version=VERSION,
    presets=LIBRARY,
    designMenu=DESIGN_MENU,
    demo=DEMO,
    defaults=defaults(),
    icons=paths,
    kinds=KINDS,
    fonts=list(FONTS),
    markers=list(MARK),
    dashes=list(DASH),
    themes=THEMES,
    palettes=PALETTES,
    density=X_DENSITIES,
    ticks=X_TICK_MODES,
    grids=X_GRIDS,
    formats=X_FORMATS,
)
(web / "catalog.js").write_text(
    "export default " + json.dumps(info, ensure_ascii=False, indent=2) + ";\n", encoding="utf8"
)
(web / "logo.svg").write_text(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke-linecap="round">'
    + paths["logo"]
    + "</svg>",
    encoding="utf8",
)
render(prepare(DEMO, base), base).savefig(web / "example.png", dpi=160)
for module in ["renderer", "data_io", "sheet_store", "excel_export"]:
    shutil.copyfile(src / (module + ".py"), web / "engine" / (module + ".py"))
code = (src / "preview_engine.py").read_text(encoding="utf8")
session = next(
    i for i in ast.parse(code).body if isinstance(i, ast.ClassDef) and i.name == "RenderSession"
)
(web / "engine/session.py").write_text(
    "import gc\n\n" + ast.get_source_segment(code, session) + "\n", encoding="utf8"
)
# Excel may retain half a million styled but empty rows after the last value.
# Preserve the upstream parser for anything except a fully validated blank suffix.
target = web / "engine/sheet_store.py"
text = target.read_text(encoding="utf8")
marker = "            tokens = pattern.split(block)"
if text.count(marker) != 1 or text.count("        pattern = re.compile(row)") != 1:
    raise SystemExit("Review the updated Excel reader before applying the web optimization.")
text = text.replace(
    "        pattern = re.compile(row)",
    r"""        pattern = re.compile(row)
        # Only self-closing, value-free cells are safe to skip. Validate every
        # subsequent byte until </sheetData>, falling back on the first mismatch.
        blank_row = re.compile(
            rb'<row r="[0-9]+"(?: spans="[0-9]+:[0-9]+")?(?: x14ac:dyDescent="[0-9.]+")?>'
            rb'(?:<c r="[A-Z]{1,3}[0-9]+"(?: s="[0-9]+")?/>)*</row>'
        )
        trailing = False""",
)
text = text.replace(
    marker,
    """            if trailing or b"/>" in block:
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
"""
    + marker,
)
target.write_text(text, encoding="utf8")
