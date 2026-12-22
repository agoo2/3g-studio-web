export function letter(i) {
  let v = "";
  while (i) {
    i--;
    v = String.fromCharCode(65 + (i % 26)) + v;
    i = Math.floor(i / 26);
  }
  return v;
}
export function column(t) {
  return Array.from(t.toUpperCase()).reduce(
    (n, c) => n * 26 + c.charCodeAt(0) - 64,
    0,
  );
}
export const address = ([l, t, r, b]) => letter(l) + t + ":" + letter(r) + b;
export function bounds(text, width, height) {
  const match = /^([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/.exec(
    text.replace(/[\s$]/g, "").toUpperCase(),
  );
  if (!match || !text.trim() || !match.slice(1).some(Boolean))
    throw Error("표 안의 범위를 입력하세요. 예) A1:D20, A:D, 1:20");
  const [, a, b, c = a, d = b] = match;
  const box = [
    a ? column(a) : 1,
    b ? Number(b) : 1,
    c ? column(c) : width,
    d ? Number(d) : height,
  ];
  if (
    box[0] < 1 ||
    box[1] < 1 ||
    box[2] < box[0] ||
    box[3] < box[1] ||
    box[2] > width ||
    box[3] > height
  )
    throw Error("표 안의 셀 범위를 입력하세요.");
  return box;
}
const el = (id) => document.getElementById(id);
const W = 132,
  H = 29,
  R = 52;
export function createGrid(api) {
  const table = el("table"),
    sc = el("scroll"),
    spacer = el("spacer"),
    layer = el("cells"),
    editor = el("editor");
  let data = [],
    cacheX = 0,
    cacheY = 0,
    selection = null,
    drag = null,
    editing = null,
    version = 0,
    pending = false,
    raf = 0,
    scale = 1,
    rows = 100;
  const mark = (a, b) => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x) + 1,
    h: Math.abs(a.y - b.y) + 1,
  });
  const value = (x, y) => data[y - cacheY]?.[x - cacheX] ?? "";
  function geometry() {
    rows = Math.min(1048576, Math.max(100, api.doc().height + 25));
    const height = H * (rows + 1);
    scale = Math.max(
      1,
      (height - sc.clientHeight) / (15500000 - sc.clientHeight),
    );
    spacer.style.height = Math.min(15500000, height) + "px";
    spacer.style.width = 16384 * W + R + "px";
    table.setAttribute("aria-rowcount", rows);
    table.setAttribute("aria-colcount", 16384);
  }
  function position() {
    return { x: sc.scrollLeft, y: Math.round(sc.scrollTop * scale) };
  }
  function draw() {
    const state = api.doc(),
      { box, rows: horizontal, x: axis, header, exclude } = state.s;
    const [l, t, r, b] = box,
      off = new Set(exclude);
    const { x, y } = position(),
      x0 = Math.floor(x / W),
      y0 = Math.floor(y / H);
    const right = Math.min(16384, x0 + Math.ceil(sc.clientWidth / W) + 1),
      bottom = Math.min(rows, y0 + Math.ceil(sc.clientHeight / H) + 1);
    const left = (i) => Math.round(R + i * W - x),
      top = (j) => H + j * H - y;
    const frag = document.createDocumentFragment();
    function cell(x, y, css, value, role = "gridcell") {
      const d = document.createElement("div");
      d.className = "cell " + css;
      d.style.transform = "translate(" + x + "px," + y + "px)";
      d.setAttribute("role", role);
      d.textContent = value;
      frag.append(d);
    }
    for (let j = y0; j < bottom; j++) {
      for (let i = x0; i < right; i++) {
        let css = "",
          v = value(i, j);
        if (i >= l - 1 && i < r && j >= t - 1 && j < b) {
          const n = horizontal ? j + 1 - t : i + 1 - l,
            first = horizontal ? i + 1 === l : j + 1 === t;
          css = off.has(n)
            ? "off"
            : header && first
              ? "h"
              : n === axis
                ? "x"
                : "in";
        }
        if (
          v !== "" &&
          Number.isFinite(
            Number(String(v).replaceAll(",", "").replace(/%$/, "")),
          )
        )
          css += " num";
        if (
          selection &&
          i >= selection.x &&
          j >= selection.y &&
          i < selection.x + selection.w &&
          j < selection.y + selection.h
        )
          css += selection.w === 1 && selection.h === 1 ? " here" : " sel";
        cell(left(i), top(j), css, v);
      }
      cell(0, top(j), "rh", j + 1, "rowheader");
    }
    for (let i = x0; i < right; i++)
      cell(left(i), 0, "ch", letter(i + 1), "columnheader");
    cell(0, 0, "corner", "", "columnheader");
    layer.replaceChildren(frag);
    const wi = Math.min(right, state.width),
      he = Math.min(bottom, state.height);
    if (wi <= x0 || he <= y0 || pending || state.empty) return;
    if (
      cacheX <= x0 &&
      cacheY <= y0 &&
      cacheX + (data[0]?.length ?? 0) >= wi &&
      cacheY + data.length >= he
    )
      return;
    pending = true;
    const tag = version,
      px = Math.max(x0 - 3, 0),
      py = Math.max(y0 - 15, 0);
    api
      .rpc("page", { x: px, y: py, w: right - px + 5, h: bottom - py + 25 })
      .then((reply) => {
        if (tag === version) {
          cacheX = px;
          cacheY = py;
          data = reply.cells;
        }
        pending = false;
        paint();
      })
      .catch((e) => {
        pending = false;
        api.error(e);
      });
  }
  function paint() {
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        draw();
      });
  }
  function reset(seed, home = true) {
    version++;
    data = seed ?? [];
    cacheX = 0;
    cacheY = 0;
    geometry();
    if (home) {
      selection = null;
      sc.scrollTo(0, 0);
    }
    paint();
  }
  function hit(e) {
    const rect = sc.getBoundingClientRect(),
      a = e.clientX - rect.left,
      b = e.clientY - rect.top;
    if (
      !drag &&
      (a >= sc.clientWidth || b >= sc.clientHeight || a < 0 || b < 0)
    )
      return;
    const { x, y } = position();
    return {
      x: Math.max(0, Math.min(16383, Math.floor((a + x - R) / W))),
      y: Math.max(0, Math.min(rows - 1, Math.floor((b + y - H) / H))),
      row: a < R,
      col: b < H,
    };
  }
  function move(x, y, edge = false) {
    x = Math.max(0, Math.min(x, 16383));
    y = Math.max(0, Math.min(y, rows - 1));
    selection = { x, y, w: 1, h: 1 };
    const p = position();
    if (edge || x * W < p.x) sc.scrollLeft = x * W;
    else if (x * W + R + W > p.x + sc.clientWidth)
      sc.scrollLeft = x * W + R + W - sc.clientWidth;
    if (edge || y * H < p.y) sc.scrollTop = (y * H) / scale;
    else if (y * H + 2 * H > p.y + sc.clientHeight)
      sc.scrollTop = (y * H + 2 * H - sc.clientHeight) / scale;
    paint();
  }
  function startEdit(text) {
    if (editing || api.blocked()) return;
    const { x, y } = selection ?? { x: 0, y: 0 };
    move(x, y);
    const p = position();
    editing = { x, y };
    editor.style.left = R + x * W - p.x + "px";
    editor.style.top = H + y * H - p.y + "px";
    editor.value = text ?? value(x, y);
    editor.hidden = false;
    editor.focus({ preventScroll: true });
    if (text == null) editor.select();
  }
  function endEdit(cancel = false) {
    if (!editing) return;
    const { x, y } = editing;
    editing = null;
    editor.hidden = true;
    if (!cancel && editor.value !== String(value(x, y)))
      return api.edit({ x, y, text: editor.value });
  }
  editor.addEventListener("blur", () => endEdit());
  editor.onkeydown = async (e) => {
    if (e.isComposing) return;
    if (!["Enter", "Tab", "Escape"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const { x, y } = editing,
      sign = e.shiftKey ? -1 : 1;
    await endEdit(e.key === "Escape");
    table.focus({ preventScroll: true });
    move(e.key === "Tab" ? x + sign : x, e.key === "Enter" ? y + sign : y);
  };
  sc.addEventListener("scroll", () => {
    endEdit();
    paint();
  });
  sc.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const pt = hit(e);
    if (!pt) return;
    table.focus({ preventScroll: true });
    if (pt.row && pt.col) {
      selection = null;
      api.all();
      paint();
      return;
    }
    drag = pt;
    sc.setPointerCapture(e.pointerId);
    select(pt);
  };
  function select(pt) {
    const { width, height } = api.doc();
    selection = mark(drag, pt);
    if (drag.row) {
      selection.x = 0;
      selection.w = width;
    }
    if (drag.col) {
      selection.y = 0;
      selection.h = height;
    }
    paint();
  }
  sc.onpointermove = (e) => {
    const pt = hit(e);
    if (!pt) return;
    if (drag) {
      select(pt);
      return;
    }
    sc.title = pt.row || pt.col ? "" : String(value(pt.x, pt.y)).slice(0, 1000);
  };
  sc.onpointercancel = () => (drag = null);
  sc.onpointerup = (e) => {
    if (!drag) return;
    drag = null;
    let { x, y, w, h } = selection;
    const { width, height } = api.doc();
    if (x < width && y < height && w * h >= 2)
      api.range([
        x + 1,
        y + 1,
        Math.min(x + w, width),
        Math.min(y + h, height),
      ]);
  };
  sc.ondblclick = (e) => {
    const pt = hit(e);
    if (pt && !pt.col && !pt.row) startEdit();
  };
  table.onkeydown = (e) => {
    if (editing || api.blocked()) return;
    const { x, y, w, h } = selection ?? { x: 0, y: 0, w: 1, h: 1 };
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === "a") {
        e.preventDefault();
        selection = null;
        paint();
        api.all();
      }
      if (e.key.toLowerCase() === "c" && selection) {
        e.preventDefault();
        api.copy(selection);
      }
      return;
    }
    const dirs = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      Tab: [e.shiftKey ? -1 : 1, 0],
      Enter: [0, 1],
      PageUp: [0, -10],
      PageDown: [0, 10],
    };
    if (dirs[e.key]) {
      e.preventDefault();
      move(x + dirs[e.key][0], y + dirs[e.key][1]);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (selection) api.edit({ x, y, clear: [h, w] });
    } else if (e.key === "F2") {
      e.preventDefault();
      startEdit();
    } else if (!e.altKey && e.key.length === 1) {
      e.preventDefault();
      startEdit(e.key);
    } else if (e.key === "Process") startEdit("");
  };
  new ResizeObserver(() => {
    geometry();
    paint();
  }).observe(sc);
  return {
    paint,
    reset,
    move,
    selection: () => selection,
    clear() {
      selection = null;
      paint();
    },
  };
}
