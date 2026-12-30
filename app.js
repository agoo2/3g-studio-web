import catalog from "./catalog.js";
import { currentPreset, replacePreset } from "./github-design.js";
document.title = "3G Studio Web " + catalog.version + " · Good Graph Generate";
document.querySelector(".brand small").textContent = "Web " + catalog.version;
import { createGrid, address, bounds, letter, column } from "./grid.js";
const $ = (id) => document.getElementById(id),
  clone = structuredClone;
// All workbook data stays in the worker. The UI receives visible pages and pixels.
const html = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (id, size = 18) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="' +
  size +
  '" height="' +
  size +
  '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  catalog.icons[id] +
  "</svg>";
const tag = (arr, value) =>
  arr
    .map(
      (i) =>
        "<option " +
        (i === value ? "selected" : "") +
        ">" +
        html(i) +
        "</option>",
    )
    .join("");
const modes = ["고성능", "균형", "안정"],
  tabNames = ["데이터", "요소", "계열", "디자인", "분석"];
let tab = 0,
  focus = "",
  query = "",
  sequence = 0,
  requestId = 0,
  worker,
  ready = false,
  failed = false,
  locked = false,
  rendering = false,
  queued = false,
  timer,
  backupTimer;
let saveAs = false;
try {
  saveAs =
    !!window.showSaveFilePicker && localStorage.getItem("3g.saveAs") === "yes";
} catch {}
let saved = 0,
  info = null,
  mode = "균형",
  timeline = [],
  future = [],
  lastChange = "",
  lastTime = 0,
  logbook = [],
  file = null;
const pending = new Map();
const demo = catalog.demo;
let s = { ...clone(catalog.defaults), show_y: true, box: [1, 1, 4, 13] };
let meta = {
  height: 13,
  width: 4,
  sheet: "Data",
  sheets: ["Data"],
  revision: 0,
  items: demo[0].map((v, i) => [i + 1, v]),
  name: "예제 데이터",
  empty: false,
  example: true,
};
let names = new Map(),
  keys = [],
  chosen = [],
  available = [],
  disabled = new Set();
function log(msg) {
  logbook.push(new Date().toLocaleTimeString() + " " + msg);
  if (logbook.length > 150) logbook.shift();
}
function note(text, busy = false) {
  $("notice").textContent = text;
  $("notice").title = text;
  $("busy").hidden = !busy;
}
function plotMessage(text) {
  $("welcome").hidden = $("canvas").hidden = true;
  $("empty").hidden = false;
  $("empty").textContent = text;
}
function error(e) {
  const text = e.message || String(e);
  note(text);
  log("오류 " + (e.name || "입력"));
  if (!$("dialog").open) message("작업을 확인해 주세요", text);
}
function modal(title, body) {
  const d = $("dialog");
  d.querySelector("h2").textContent = title;
  $("dialogBody").innerHTML = body;
  if (!d.open) d.showModal();
}
function close() {
  if ($("ownerToken")) $("ownerToken").value = "";
  $("dialog").close();
}
$("dialog").addEventListener("cancel", () => {
  if ($("ownerToken")) $("ownerToken").value = "";
});
function message(title, text) {
  modal(
    title,
    "<p>" +
      html(text) +
      '</p><div class="buttons flex"><button id="okay" class="primary">확인</button></div>',
  );
  $("okay").onclick = close;
}
function menu(title, actions) {
  modal(
    title,
    actions
      .map(
        ([name, detail, fn, selected]) =>
          '<button class="action ' +
          (selected ? "chosen" : "") +
          '">' +
          html(name) +
          (detail ? "<span>" + html(detail) + "</span>" : "") +
          "</button>",
      )
      .join(""),
  );
  [...$("dialogBody").children].forEach(
    (el, i) =>
      (el.onclick = () => {
        close();
        Promise.resolve().then(actions[i][2]).catch(error);
      }),
  );
  if (
    window.showSaveFilePicker &&
    ["더 보기", "Excel 사본 저장", "이미지 저장", "디자인 저장"].includes(title)
  ) {
    $("dialogBody").insertAdjacentHTML(
      "beforeend",
      '<label class="check"><input type="checkbox" id="saveAs" ' +
        (saveAs ? "checked" : "") +
        ">저장할 때마다 위치 선택</label>",
    );
    $("saveAs").onchange = (e) => {
      saveAs = e.target.checked;
      try {
        localStorage.setItem("3g.saveAs", saveAs ? "yes" : "no");
      } catch {}
    };
  }
}
$("close").onclick = close;
function rpc(op, params = {}) {
  if (failed) return Promise.reject(Error("엔진을 다시 시작해 주세요."));
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, op, ...params });
  });
}
function fail(reason) {
  failed = true;
  ready = false;
  log("엔진 중단");
  $("auto").checked = false;
  $("retry").hidden = false;
  for (const call of pending.values())
    call.reject(
      Error("그래프 엔진 연결이 중단됐습니다. 다시 시작을 선택하세요."),
    );
  pending.clear();
  note(
    "엔진을 열 수 없습니다. 새로고침하거나 다시 시작을 누르세요. " +
      String(reason).slice(0, 140),
  );
}
function boot() {
  worker = new Worker(new URL("./worker.js", import.meta.url), {
    type: "module",
  });
  worker.onmessage = ({ data: r }) => {
    if (r.message) {
      note(r.message, true);
      return;
    }
    if (r.fatal) {
      fail(r.fatal);
      return;
    }
    if (r.ready) {
      ready = true;
      log("엔진 준비 완료");
      $("retry").hidden = true;
      if (!locked && !rendering) schedule(0, true);
      return;
    }
    const entry = pending.get(r.id);
    if (!entry) return;
    pending.delete(r.id);
    if (r.error) entry.reject(Error(r.error));
    else entry.resolve(r.bytes ? { ...r.result, bytes: r.bytes } : r.result);
  };
  worker.onerror = (e) => fail(e.message);
}
$("retry").onclick = () => {
  if (confirm("현재 표를 비우고 엔진을 다시 시작할까요?")) {
    saved = meta.revision;
    location.reload();
  }
};
function schedule(delay = 120, force = false) {
  ++sequence;
  clearTimeout(timer);
  queued = false;
  if (meta.empty) {
    $("count").textContent = "";
    plotMessage("아래 표에 입력하거나 Excel에서 복사한 데이터를 붙여넣으세요.");
    note("두 번 클릭 또는 F2로 셀 수정  ·  Ctrl+V로 붙여넣기");
    return;
  }
  if (failed) return;
  if (!force && !$("auto").checked) {
    note("수동 미리보기  ·  변경 사항을 보려면 새로고침(F5)을 누르세요.");
    return;
  }
  if (!ready && !force) return;
  timer = setTimeout(draw, delay);
}
async function draw() {
  if (rendering || locked) {
    queued = true;
    return;
  }
  const current = sequence;
  rendering = true;
  const start = performance.now();
  note("그래프를 그리고 있습니다.", true);
  try {
    const max = [2000, 1520, 1040][modes.indexOf(mode)];
    const pixels = Math.round(
      Math.max(
        880,
        Math.min(max, $("plot").clientWidth * window.devicePixelRatio),
      ),
    );
    const r = await rpc("preview", { s, pixels });
    if (current !== sequence) return;
    info = { numeric: r.numeric, points: r.points };
    const canvas = $("canvas");
    canvas.width = r.w;
    canvas.height = r.h;
    canvas
      .getContext("2d")
      .putImageData(
        new ImageData(new Uint8ClampedArray(r.bytes.buffer), r.w, r.h),
        0,
        0,
      );
    canvas.hidden = false;
    $("empty").hidden = $("welcome").hidden = true;
    $("count").textContent =
      (s.kind === "원형" ? 1 : r.series) +
      "개 계열　·　" +
      r.points.toLocaleString() +
      "개 항목";
    const notes = [];
    if (r.missing)
      notes.push(
        "빈칸 또는 숫자가 아닌 값 " + r.missing.toLocaleString() + "개 제외",
      );
    if (r.skipped.length)
      notes.push("숫자가 없는 계열 제외 " + r.skipped.slice(0, 6).join(", "));
    if (r.points > 50000)
      notes.push("구간별 극값으로 그리기 · 분석은 전체 데이터 사용");
    if (s.kind === "원형") notes.push("원형은 첫 숫자 계열만 표시합니다.");
    if (
      (s.font === "맑은 고딕" && r.font !== "Malgun Gothic") ||
      (s.font === "경기천년제목" && r.font !== "GyeonggiTitle")
    )
      notes.push("대체 글꼴 사용 · 디자인 탭에서 내 PC 글꼴 연결");
    note(
      notes.join("　·　") ||
        "두 번 클릭 또는 F2로 값 수정　·　드래그로 범위 지정　·　Ctrl+A로 전체 범위",
    );
    log(
      (r.reused ? "선 갱신 " : "그래프 생성 ") +
        r.points +
        "개 " +
        Math.round(performance.now() - start) +
        "ms",
    );
  } catch (e) {
    if (current === sequence) {
      plotMessage(e.message);
      $("count").textContent = "";
      note("데이터 범위와 설정을 확인하세요.");
      info = null;
    }
  } finally {
    rendering = false;
    if (queued && !locked) {
      queued = false;
      draw();
    }
  }
}
const redraw = () => schedule(0, true);
function snapshot() {
  return { s: clone(s), revision: meta.revision, focus };
}
function remember(k = "") {
  if (!k || lastChange !== k || Date.now() - lastTime > 700 || future.length)
    timeline.push(snapshot());
  if (timeline.length > 100) timeline.shift();
  lastChange = k;
  lastTime = Date.now();
  future = [];
  historyButtons();
}
function historyButtons() {
  $("undo").disabled = !timeline.length;
  $("redo").disabled = !future.length;
}
function updateTitle() {
  $("file").textContent = meta.name + (meta.revision !== saved ? " *" : "");
  $("file").title = meta.name;
}
async function runBusy(text, fn) {
  if (locked) {
    note("현재 작업을 마친 뒤 다시 시도하세요.", true);
    return;
  }
  locked = true;
  clearTimeout(timer);
  sequence++;
  queued = false;
  note(text, true);
  for (const el of [
    $("settings"),
    document.querySelector("header"),
    document.querySelector(".dataTop"),
    $("size"),
  ])
    el.inert = true;
  try {
    return await fn();
  } catch (e) {
    if (e.name === "AbortError") note("저장을 취소했습니다.");
    else error(e);
  } finally {
    locked = false;
    for (const el of [
      $("settings"),
      document.querySelector("header"),
      document.querySelector(".dataTop"),
      $("size"),
    ])
      el.inert = false;
    if (queued) {
      queued = false;
      draw();
    }
  }
}
async function restore(from, to) {
  if (!from.length || locked) return;
  const snap = from.at(-1),
    back = snapshot();
  await runBusy("작업을 복원하고 있습니다.", async () => {
    if (snap.revision !== meta.revision) {
      Object.assign(meta, await rpc("goto", { revision: snap.revision }));
      grid.reset(null, false);
    }
    to.push(back);
    from.pop();
    lastChange = "";
    s = snap.s;
    focus = snap.focus;
    await columns(false);
    grid.clear();
    sync();
    saveRecent();
  });
}
function rebuild() {
  const [l, t, r, b] = s.box,
    base = s.rows ? t : l,
    last = s.rows ? b : r;
  keys = Array.from({ length: last - base + 1 }, (_, i) =>
    s.rows ? String(i + base) : letter(i + base),
  );
  names = new Map(
    meta.items.map(([i, n]) => [
      s.rows ? String(i) : letter(i),
      s.header ? n : "",
    ]),
  );
  available = [...names.keys()];
  disabled = new Set(s.exclude);
  chosen = keys.filter((k, i) => i !== s.x && !disabled.has(i));
  if (!names.has(focus) || focus === keys[s.x])
    focus = chosen[0] || available.find((k) => k !== keys[s.x]) || "";
}
async function columns(auto = true, detect = false) {
  let result = await rpc("cols", { s });
  if (detect && s.header !== result.header) {
    s.header = result.header;
    result = await rpc("cols", { s });
  }
  meta.items = result.items;
  if (auto) {
    s.x = result.x;
    rebuild();
    const ys = new Set(result.ys);
    s.exclude = keys.flatMap((_, i) => (ys.has(i) || i === s.x ? [] : [i]));
  }
}
const titleFor = (k) => k + "　" + (names.get(k) || "이름 없음");
function axisOptions(list) {
  return (
    '<option value="">순번</option>' +
    list
      .map(
        (k) =>
          '<option value="' +
          k +
          '" ' +
          (k === keys[s.x] ? "selected" : "") +
          ">" +
          html(titleFor(k)) +
          "</option>",
      )
      .join("")
  );
}
function sync(drawAfter = true) {
  rebuild();
  historyButtons();
  updateTitle();
  $("kinds")
    .querySelectorAll("button")
    .forEach((el) => {
      el.classList.toggle("active", el.textContent === s.kind);
      el.setAttribute("aria-pressed", el.textContent === s.kind);
    });
  $("theme").value = s.theme;
  $("area").value = address(s.box);
  $("orient").selectedIndex = +s.rows;
  $("header").checked = s.header;
  $("axis").innerHTML = axisOptions(keys);
  $("pickY").textContent = "Y계열 " + chosen.length;
  $("sheets").innerHTML = tag(meta.sheets, meta.sheet);
  $("size").textContent =
    s.width + " × " + s.height + " " + s.unit + "　·　" + s.dpi + " DPI";
  for (const id of ["excel", "image"]) $(id).disabled = meta.empty;
  panel();
  grid.paint();
  if (drawAfter) schedule();
}
async function setRange(box, rows = s.rows, detect = false) {
  if (rows && box[3] - box[1] >= 16384) {
    message(
      "범위 확인",
      "행 기준은 먼저 16,384개 이내로 행 범위를 지정하세요.",
    );
    return;
  }
  if (rows === s.rows && address(box) === address(s.box)) return;
  await runBusy("데이터 범위 적용 중", async () => {
    const same =
      rows === s.rows &&
      (rows ? [1, 3] : [0, 2]).every((i) => box[i] === s.box[i]);
    remember("selection");
    s.box = box;
    s.rows = rows;
    if (detect) s.options = {};
    await columns(!same, detect);
    sync();
  });
}
function selectSeries(checked, axis = keys[s.x] || "", key = "") {
  if (locked) return;
  if (checked.size > 60) {
    message("계열 선택", "한 그래프에 최대 60개까지 선택하세요.");
    panel();
    return;
  }
  remember();
  if (!s.rows) {
    const pos = [...checked, axis].filter(Boolean).map(column);
    s.box[0] = Math.min(s.box[0], ...pos);
    s.box[2] = Math.max(s.box[2], ...pos);
  }
  rebuild();
  s.x = axis ? keys.indexOf(axis) : -1;
  s.exclude = keys.flatMap((v, i) => (v === axis || checked.has(v) ? [] : [i]));
  focus = key || focus;
  grid.clear();
  sync();
}
function changeAxis(key) {
  const ys = new Set(chosen);
  ys.delete(key);
  if (!ys.size && chosen[0] === key && keys[s.x] && keys.length === 2)
    ys.add(keys[s.x]);
  selectSeries(ys, key);
}
function confirmDiscard() {
  return (
    saved === meta.revision || confirm("저장하지 않은 셀 변경 사항을 버릴까요?")
  );
}
async function load(action, params = {}) {
  if (locked) return;
  if (action === "new") {
    if (
      !meta.empty &&
      !confirm(
        "현재 데이터와 실행 취소 기록을 비울까요? 그래프 디자인과 크기는 유지됩니다.",
      )
    )
      return;
  } else if (!confirmDiscard()) {
    $("sheets").value = meta.sheet;
    return;
  }
  const carry = action === "new" || (action === "paste" && meta.empty);
  await runBusy("표를 준비하고 있습니다.", async () => {
    const r = await rpc("load", { action, ...params });
    clearTimeout(backupTimer);
    if (action !== "sheet") file = params.file || null;
    const style = carry ? designSettings() : {};
    meta = {
      ...r,
      name:
        file?.name ||
        { demo: "예제 데이터", new: "새 데이터", paste: "붙여넣은 데이터" }[
          action
        ],
      example: action === "demo",
    };
    s = {
      ...clone(catalog.defaults),
      ...(r.height > 50000 ? { marker: "없음", lw: 0.8 } : {}),
      ...style,
      header: action === "new" || r.header,
      x: r.x,
      box: [1, 1, r.width, r.height],
    };
    if (action === "demo") s.show_y = true;
    focus = "";
    query = "";
    tab = 0;
    rebuild();
    const selected = new Set(r.ys);
    s.exclude = keys.flatMap((_, i) =>
      i === s.x || selected.has(i) || r.empty ? [] : [i],
    );
    saved = 0;
    timeline = [];
    future = [];
    lastChange = "";
    info = null;
    fold(false);
    grid.reset();
    $("count").textContent = "";
    plotMessage(r.empty ? "" : "그래프를 준비하고 있습니다.");
    if (!$("auto").checked) plotMessage("새로고침(F5)으로 그래프를 그리세요.");
    sync();
    log("표 열기 " + r.height + "행 " + r.width + "열");
  });
}
async function openFile(f) {
  if (!f) return;
  if (!/\.(xlsx|xlsm)$/i.test(f.name)) {
    message("파일 형식", "Excel 통합 문서(.xlsx, .xlsm)만 열 수 있습니다.");
    return;
  }
  await load("file", { file: f });
}
async function edit(p) {
  if (locked || (meta.empty && (p.clear || !p.text))) return;
  const prev = meta,
    full = address(s.box) === address([1, 1, prev.width, prev.height]);
  await runBusy("셀 반영 중", async () => {
    const r = await rpc("edit", p);
    remember();
    meta = { ...meta, ...r, example: false };
    const previousKeys = new Set(available),
      oldY = new Set(chosen);
    if (full && (!s.rows || r.height <= 16384))
      s.box = [1, 1, r.width, r.height];
    if (prev.empty)
      s.header = !Number.isFinite(
        Number(
          p.text
            ?.trim()
            .split(/[\t\n]/, 1)[0]
            .replaceAll(",", ""),
        ),
      );
    await columns(
      prev.empty ||
        (keys.length === 1 && Math.max(s.rows ? r.height : r.width, 1) > 1),
    );
    if (keys.length > 1 && !prev.empty) {
      rebuild();
      for (const k of available)
        if (!previousKeys.has(k) && oldY.size < 60) oldY.add(k);
      s.exclude = keys.flatMap((k, i) => (i === s.x || oldY.has(k) ? [] : [i]));
    }
    grid.reset(null, false);
    sync();
  });
}
async function pasteText(text, fresh = false) {
  if (!text.trim()) {
    message("붙여넣기", "Excel에서 데이터를 복사한 뒤 붙여넣으세요.");
    return;
  }
  const selection = grid.selection();
  if (
    fresh ||
    !selection ||
    meta.empty ||
    (meta.example && selection.x < 4 && selection.y < 13)
  ) {
    await load("paste", {
      text,
      ...(meta.empty && !fresh && selection
        ? { x: selection.x, y: selection.y }
        : {}),
    });
  } else await edit({ x: selection.x, y: selection.y, text, paste: true });
}
async function paste(fresh = false) {
  try {
    const text = await navigator.clipboard.readText();
    if (text.trim()) return pasteText(text, fresh);
  } catch {}
  modal(
    "표 붙여넣기",
    '<p>Excel에서 복사한 범위를 아래에 붙여넣으세요.</p><textarea rows="7" id="clip" autofocus></textarea><button class="primary" id="applyPaste">붙여넣기</button>',
  );
  $("applyPaste").onclick = () => {
    const text = $("clip").value;
    close();
    pasteText(text, fresh);
  };
}
async function copy(sel) {
  try {
    const { text } = await rpc("copy", sel);
    await navigator.clipboard.writeText(text);
    note("선택한 셀을 복사했습니다.");
  } catch (e) {
    error(e);
  }
}
const grid = createGrid({
  doc: () => ({ ...meta, s }),
  blocked: () => locked,
  rpc,
  edit,
  copy,
  range: setRange,
  error,
  all: () => {
    grid.clear();
    setRange([1, 1, meta.width, meta.height]);
  },
});

function change(k, value, series = false) {
  if (locked) return;
  const o = series ? s.options[focus] || {} : s;
  if (o[k] === value) return;
  remember((series ? focus + "-" : "") + k);
  if (series) (s.options[focus] ??= {})[k] = value;
  else s[k] = value;
  if (k === "theme") {
    s.palette = catalog.themes[value][3];
    s.gridy = !["미니멀", "사이언티픽"].includes(value);
    s.gridx = false;
  }
  if (k === "kind" && value === "혼합형") tab = 2;
  if (["title", "xtitle", "ytitle"].includes(k) && value) {
    const show = { title: "show_title", xtitle: "show_x", ytitle: "show_y" }[k];
    s[show] = true;
    const check = $("panel").querySelector('[data-k="' + show + '"]');
    if (check) check.checked = true;
  }
  if (
    [
      "kind",
      "smooth",
      "theme",
      "palette",
      "trend",
      "legend",
      "error",
      "logx",
      "logy",
      "xticks",
      "xlogticks",
      "xdensity",
      "gridx",
      "xautoangle",
    ].includes(k)
  ) {
    if (k === "kind" || k === "theme") sync(false);
    else panel();
  }
  saveRecent();
  schedule(k === "lw" || k === "name" || typeof value === "string" ? 250 : 125);
}
function tabs() {
  $("tabs").innerHTML = tabNames
    .map(
      (name, i) =>
        '<button class="' +
        (i === tab ? "active" : "") +
        '" data-tab="' +
        i +
        '" aria-pressed="' +
        (i === tab) +
        '">' +
        name +
        "</button>",
    )
    .join("");
}
function go(i) {
  tab = i;
  $("panel").scrollTop = 0;
  if (matchMedia("(max-width:870px)").matches)
    $("settings").classList.add("shown");
  panel();
}
function choiceList() {
  const root = $("choices");
  if (!root) return;
  const axis = keys[s.x],
    selected = new Set(chosen);
  const list = available.filter(
    (k) =>
      k !== axis && titleFor(k).toLowerCase().includes(query.toLowerCase()),
  );
  const paint = () => {
    const start = Math.floor(root.scrollTop / 32);
    const frag = document.createElement("div");
    frag.style.height = list.length * 32 + "px";
    frag.style.position = "relative";
    if (!list.length)
      frag.innerHTML =
        '<div class="hint" style="padding:12px">표에 데이터를 입력하거나 선택 범위를 확인하세요.</div>';
    for (
      let i = start;
      i < Math.min(list.length, start + Math.ceil(root.clientHeight / 32) + 2);
      i++
    ) {
      const k = list[i],
        row = document.createElement("div");
      row.className = "choice" + (k === focus ? " active" : "");
      row.style.top = i * 32 + "px";
      row.title = titleFor(k);
      row.innerHTML =
        '<input type="checkbox" aria-label="' +
        html(titleFor(k)) +
        '" ' +
        (selected.has(k) ? "checked" : "") +
        "><span>" +
        html(titleFor(k)) +
        "</span>";
      row.querySelector("input").onchange = (e) => {
        e.target.checked ? selected.add(k) : selected.delete(k);
        selectSeries(selected, axis, k);
      };
      row.onclick = (e) => {
        if (e.target.tagName === "INPUT") return;
        focus = k;
        panel();
      };
      frag.append(row);
    }
    root.replaceChildren(frag);
  };
  root.onscroll = paint;
  paint();
  $("allY").onclick = () => selectSeries(new Set([...chosen, ...list]));
}
function colors(k, c) {
  return (
    '<label class="colPick" style="background:' +
    c +
    ";color:" +
    (parseInt(c.slice(1, 3), 16) * 0.3 +
      parseInt(c.slice(3, 5), 16) * 0.59 +
      parseInt(c.slice(5), 16) * 0.11 >
    153
      ? "#14213a"
      : "white") +
    '"><span>' +
    c.toUpperCase() +
    '</span><input type="color" data-k="' +
    k +
    '" value="' +
    c +
    '" aria-label="색상 선택"></label>'
  );
}
function panel() {
  tabs();
  const host = $("panel"),
    top = host.scrollTop,
    scroll = $("choices")?.scrollTop || 0;
  const isSer = tab === 2;
  if (isSer && !chosen.includes(focus)) focus = chosen[0] || "";
  const opt = s.options[focus] || {};
  const isLine =
    (s.kind === "혼합형"
      ? opt.kind || (chosen[0] === focus ? "막대" : "꺾은선")
      : s.kind) === "꺾은선";
  const val = (k, fallback = s[k]) => (isSer ? (opt[k] ?? fallback) : s[k]);
  const section = (t) => "<h3>" + t + "</h3>";
  const pair = (t, widget) =>
    '<div class="pair"><span>' + t + "</span>" + widget + "</div>";
  const row = (...a) => '<div class="flex">' + a.join("") + "</div>";
  const fields = (...a) => '<div class="fields">' + a.join("") + "</div>";
  const gap = '<span class="grow"></span>',
    rule = "<hr>";
  const hint = (t) => '<p class="hint">' + t + "</p>";
  const attr = (k, disabled) =>
    ' data-k="' + k + '" ' + (disabled ? "disabled" : "");
  const check = (k, t, disabled = false) =>
    '<label class="check"><input type="checkbox" ' +
    attr(k, disabled) +
    (val(k) ? " checked" : "") +
    ">" +
    t +
    "</label>";
  const input = (k, placeholder = "자동", disabled = false, fallback = s[k]) =>
    '<input type="text" ' +
    attr(k, disabled) +
    ' value="' +
    html(val(k, fallback)) +
    '" placeholder="' +
    html(placeholder) +
    '" aria-label="' +
    html(placeholder) +
    '">';
  const num = (k, min, max, step = 1, disabled = false) => {
    const box =
      '<input type="number" ' +
      attr(k, disabled) +
      ' step="' +
      step +
      '" min="' +
      min +
      '" max="' +
      max +
      '" value="' +
      html(val(k)) +
      '">';
    return k === "lw"
      ? '<div class="stroke">' +
          box +
          '<div><button data-step="1" aria-label="선 두께 늘리기">▲</button><button data-step="-1" aria-label="선 두께 줄이기">▼</button></div></div>'
      : box;
  };
  const pick = (k, arr, disabled = false, fallback = s[k]) =>
    "<select " +
    attr(k, disabled) +
    ">" +
    tag(arr, val(k, fallback)) +
    "</select>";
  const axis = (d) =>
    rule +
    row(
      section(d.toUpperCase() + "축 범위"),
      gap,
      check("log" + d, "로그 스케일"),
    ) +
    fields(
      input(d + "min", "최솟값"),
      input(d + "max", "최댓값"),
      input(
        d + "step",
        "간격",
        s["log" + d] || (d === "x" && s.xticks !== "자동 생성"),
      ),
    );
  const palette = catalog.palettes[s.palette];
  const xkey = s.logx ? "xlogticks" : "xticks";
  const original = names.get(focus) || "계열 " + focus;
  const title = titleFor(focus);
  let parts = [];
  if (tab === 0)
    parts = [
      section("X축"),
      '<select id="xPick" aria-label="데이터 X축">' +
        axisOptions(available) +
        "</select>",
      rule,
      row(
        section("Y계열"),
        '<span class="tag">' + chosen.length + "개 선택</span>",
      ),
      available.length > 10
        ? '<input id="filter" value="' +
          html(query) +
          '" placeholder="열 문자 또는 이름 검색">'
        : "",
      '<div class="choices" id="choices"></div>',
      fields(
        '<button id="allY">전체 선택</button>',
        '<button id="noY">전체 해제</button>',
      ),
      rule,
      row(
        section("표시 이름"),
        gap,
        '<button id="restoreName" class="flat" ' +
          (!focus ? "disabled" : "") +
          ">원래 이름</button>",
      ),
      '<div id="original" class="muted" title="' +
        html(title) +
        '">' +
        html(focus ? title : "계열을 선택하세요.") +
        "</div>",
      '<input aria-label="표시 이름" id="name" value="' +
        html(focus ? opt.name || original : "") +
        '" placeholder="' +
        html(original) +
        '" ' +
        (!focus ? "disabled" : "") +
        ">",
      hint(
        "목록에서 이름을 클릭해 범례를 수정하세요. 원본 셀은 그대로 유지됩니다.",
      ),
      '<button id="seriesTab">계열 색상 및 스타일</button>',
    ];
  if (tab === 1)
    parts = [
      section("제목 및 범례"),
      check("show_title", "그래프 제목"),
      input("title", "그래프 제목"),
      fields(check("show_x", "X축 제목"), input("xtitle", "X축 제목")),
      fields(check("show_y", "Y축 제목"), input("ytitle", "Y축 제목")),
      pair("보조 Y축", input("y2title", "보조축 이름")),
      row(
        check("legend", "범례"),
        gap,
        pick("position", ["위", "아래", "오른쪽", "자동"], !s.legend),
      ),
      rule,
      section("그래프 표시"),
      check("labels", "데이터 레이블"),
      row(check("gridy", "가로 격자선"), gap, check("gridx", "세로 격자선")),
      pair("격자선 모양", pick("gridstyle", catalog.dashes)),
      axis("x"),
      pair("눈금 기준", pick(xkey, catalog.ticks)),
      s[xkey] === "직접 지정"
        ? pair("눈금 값", input("xcustom", "50, 63, 80, 100"))
        : "",
      pair("숫자 표기", pick("xformat", catalog.formats)),
      pair("표시 간격", pick("xdensity", catalog.density)),
      s.xdensity === "N개마다" ? pair("N 간격", num("xevery", 1, 1048576)) : "",
      pair(
        "글자 회전",
        fields(
          check("xautoangle", "자동"),
          num("rotate", -90, 90, 45, s.xautoangle),
        ),
      ),
      pair("세로 격자선", pick("xgrid", catalog.grids, !s.gridx)),
      hint(
        s[xkey] === "원본 데이터"
          ? "선택한 X값에 눈금을 맞춥니다. 모두 보려면 표시 간격을 전체 표시로 바꾸세요."
          : s[xkey] === "직접 지정"
            ? "쉼표 또는 공백으로 구분하세요. 범주형 축의 첫 항목은 1입니다."
            : "눈금은 축 범위에 맞춰 만듭니다. 간격은 선형 축에서 입력할 수 있습니다.",
      ),
      axis("y"),
      hint("범위를 비우면 자동으로 설정됩니다."),
    ];
  const err = ["없음", "표준편차", "표준오차", "직접 입력"];
  if (isSer)
    parts = chosen.length
      ? [
          section("편집할 계열"),
          '<select id="series">' +
            axisOptions(chosen).replace(
              /^<option value="">순번<\/option>/,
              "",
            ) +
            "</select>",
          section("표시 이름"),
          input("name", original, false, original),
          pair(
            "색상",
            colors(
              "color",
              opt.color || palette[chosen.indexOf(focus) % palette.length],
            ),
          ),
          pair(
            "혼합형 종류",
            pick(
              "kind",
              ["막대", "꺾은선", "영역", "산점도"],
              s.kind !== "혼합형",
              chosen[0] === focus ? "막대" : "꺾은선",
            ),
          ),
          check("right", "보조 Y축 사용"),
          rule,
          section("선과 마커"),
          check("smooth", "부드러운 곡선", !isLine),
          ...(isLine && opt.smooth
            ? [
                pair(
                  "곡선 강도",
                  '<div class="curveLevel"><input type="range" aria-label="곡선 강도" id="curveSlider" min="0" max="100" value="' +
                    html(opt.smoothStrength ?? 100) +
                    '"><input type="number" aria-label="곡선 강도 퍼센트" data-k="smoothStrength" min="0" max="100" value="' +
                    html(opt.smoothStrength ?? 100) +
                    '"><span>%</span></div>',
                ),
                pair(
                  "보간 간격",
                  input("smoothStep", "자동  ·  예) 0.1", false, ""),
                ),
                check("smoothExport", "Excel에 보간값 저장"),
                hint(
                  "0%는 직선, 100%는 PCHIP입니다. 간격은 원래 X축 단위이며 비우면 자동입니다.",
                ),
              ]
            : []),
          pair("선 모양", pick("dash", catalog.dashes, false, "실선")),
          pair("선 두께", num("lw", 0.2, 15, 0.2)),
          pair("마커", pick("marker", catalog.markers)),
          rule,
          section("계열별 오차 막대"),
          pick("error", err),
          pair(
            "직접 입력 ±",
            num("errval", 0, 1e12, 0.2, val("error") !== "직접 입력"),
          ),
          rule,
          '<button id="resetOne">이 계열 설정 초기화</button>',
          hint("계열별 설정이 공통 디자인과 분석 설정보다 우선합니다."),
        ]
      : [hint("데이터 탭에서 Y계열을 선택하세요.")];
  if (tab === 3)
    parts = [
      section("스타일"),
      pair("팔레트", pick("palette", Object.keys(catalog.palettes))),
      '<div id="swatches">' +
        palette.map((c) => '<i style="background:' + c + '"></i>').join("") +
        "</div>",
      ...(s.theme === "사용자 지정"
        ? [
            pair("배경", colors("bg", s.bg)),
            pair("글자", colors("fg", s.fg)),
            pair("격자선", colors("gridcolor", s.gridcolor)),
          ]
        : [
            hint(
              "리본에서 디자인을 선택하세요. 사용자 지정에서는 배경과 글자, 격자선 색을 바꿀 수 있습니다.",
            ),
          ]),
      rule,
      section("글꼴 및 선"),
      pick("font", catalog.fonts),
      '<button id="localFonts" title="맑은 고딕과 경기천년제목을 이 탭에서 사용">내 PC 글꼴 연결</button>',
      pair("글자 크기", num("size", 5, 48)),
      pair("선 두께", num("lw", 0.2, 15, 0.2)),
      pair("마커", pick("marker", catalog.markers)),
      rule,
      section("내보내기"),
      check("transparent", "투명 배경 (JPG 제외)"),
      '<button id="sizing">크기 및 해상도 설정</button>',
      rule,
      section("디자인 템플릿"),
      fields(
        '<button id="ds">저장</button>',
        '<button id="dl">불러오기</button>',
      ),
    ];
  if (tab === 4)
    parts = [
      section("추세선"),
      pick("trend", ["없음", "선형", "다항식", "지수"]),
      pair("다항식 차수", num("degree", 2, 6, 1, s.trend !== "다항식")),
      check("equation", "수식과 R² 표시"),
      hint(
        "범주 축은 1부터 시작하는 항목 순서를 사용합니다. 지수식은 로그 변환 후 계산합니다.",
      ),
      rule,
      section("오차 막대"),
      pick("error", err),
      pair("± 오차", num("errval", 0, 1e12, 0.2, s.error !== "직접 입력")),
      hint(
        "표본 표준편차 또는 표준오차를 계열별로 계산하여 각 점에 같은 크기로 표시합니다.",
      ),
      rule,
      hint(
        "원형 그래프에는 분석 옵션이 적용되지 않습니다. 분석 결과는 이미지 삽입으로 저장해 주세요.",
      ),
    ];
  host.innerHTML = parts.join("");
  if (tab === 0) {
    $("xPick").onchange = (e) => changeAxis(e.target.value);
    $("noY").onclick = () => selectSeries(new Set());
    $("name").oninput = (e) => change("name", e.target.value, true);
    $("name").onblur = (e) => {
      if (!e.target.value) e.target.value = original;
    };
    $("restoreName").onclick = () => {
      change("name", "", true);
      panel();
    };
    $("seriesTab").onclick = () => go(2);
    if ($("filter"))
      $("filter").oninput = (e) => {
        query = e.target.value;
        $("choices").scrollTop = 0;
        choiceList();
      };
    choiceList();
    $("choices").scrollTop = scroll;
    choiceList();
  }
  if ($("series")) {
    if ($("curveSlider")) {
      $("curveSlider").oninput = (e) => {
        host.querySelector('[data-k="smoothStrength"]').value = e.target.value;
        change("smoothStrength", Number(e.target.value), true);
      };
    }
    $("series").value = focus;
    $("series").onchange = (e) => {
      focus = e.target.value;
      panel();
    };
    $("resetOne").onclick = () => {
      remember();
      delete s.options[focus];
      panel();
      schedule();
      saveRecent();
    };
  }
  if (tab === 3) {
    $("localFonts").onclick = connectFonts;
    $("ds").onclick = designSave;
    $("dl").onclick = chooseDesign;
    $("sizing").onclick = showSize;
  }
  host.querySelectorAll("[data-k]").forEach((el) => {
    const k = el.dataset.k;
    if (!el.hasAttribute("aria-label"))
      el.setAttribute(
        "aria-label",
        el.closest(".pair")?.firstChild.textContent ||
          el.parentElement.closest("label")?.textContent ||
          k,
      );
    const update = () => {
      if (el.type === "number") {
        if (!el.value || !Number.isFinite(el.valueAsNumber)) return;
        const v = Math.min(+el.max, Math.max(+el.min, el.valueAsNumber));
        if (k === "smoothStrength") $("curveSlider").value = Math.round(v);
        change(
          k,
          ["rotate", "xevery", "degree", "size", "smoothStrength"].includes(k)
            ? Math.round(v)
            : v,
          isSer,
        );
      } else if (el.type === "color") {
        const c = el.value;
        el.parentElement.style.backgroundColor = c;
        el.previousElementSibling.textContent = c.toUpperCase();
        change(k, c, isSer);
      } else change(k, el.type === "checkbox" ? el.checked : el.value, isSer);
    };
    if (["checkbox", "select-one"].includes(el.type)) el.onchange = update;
    else el.oninput = update;
    if (el.type === "number")
      el.onblur = () => {
        el.value = isSer
          ? (s.options[focus]?.[k] ?? (k === "smoothStrength" ? 100 : s[k]))
          : s[k];
      };
  });
  host.querySelectorAll("[data-step]").forEach(
    (btn) =>
      (btn.onclick = () => {
        const n = host.querySelector('[data-k="lw"]');
        n.value = Math.max(
          0.2,
          Math.min(15, Number(n.value) + Number(btn.dataset.step) * 0.2),
        ).toFixed(2);
        n.oninput();
      }),
  );
  host.scrollTop = top;
}

const scope = ["box", "header", "rows", "x", "exclude"],
  dpis = [72, 96, 150, 300, 600, 1200],
  units = ["cm", "inch", "px"];
const designSettings = () =>
  Object.fromEntries(Object.entries(s).filter(([k]) => !scope.includes(k)));
function serialize() {
  return JSON.stringify(
    {
      format: "3G Studio design",
      version: 3,
      order: chosen,
      settings: designSettings(),
    },
    null,
    2,
  ).replace(/^(\s*"(?:width|height|errval|lw)": )(\d+)(?=,?$)/gm, "$1$2.0");
}
const recentKey = "3g.web.v16.design";
function saveRecent() {
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    try {
      localStorage.setItem(recentKey, serialize());
    } catch {}
  }, 500);
}
const factor = (unit, dpi) =>
  unit === "cm" ? 2.54 : unit === "inch" ? 1 : dpi;
function dimensions({ unit, width, height, dpi }) {
  const f = factor(unit, dpi),
    w = width / f,
    h = height / f;
  if (!(
    w > 0 &&
    h > 0 &&
    w / h >= 0.15 &&
    w / h <= 8 &&
    Math.max(w, h) <= 100 &&
    Math.min(w, h) >= 0.8
  ))
    throw Error("가로와 세로의 비율이나 크기를 조정하세요.");
  return [Math.round(w * dpi), Math.round(h * dpi)];
}
function parseDesign(text) {
  if (!text) throw Error("자동 저장된 디자인이 없습니다.");
  const raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  const issue = () => {
    throw Error("3G Studio에서 저장한 디자인 JSON을 확인하세요.");
  };
  if (
    !raw ||
    typeof raw !== "object" ||
    (raw.settings &&
      (![2, 3].includes(raw.version) ||
        raw.format !== "3G Studio design" ||
        !Array.isArray(raw.order)))
  )
    issue();
  const src = raw.settings ?? raw,
    obj = {};
  const choices = {
    kind: catalog.kinds,
    palette: Object.keys(catalog.palettes),
    theme: Object.keys(catalog.themes),
    marker: catalog.markers,
    gridstyle: catalog.dashes,
    unit: units,
    dpi: dpis,
    xticks: catalog.ticks,
    xlogticks: catalog.ticks,
    xgrid: catalog.grids,
    xdensity: catalog.density,
    xformat: catalog.formats,
    position: ["위", "아래", "오른쪽", "자동"],
    trend: ["없음", "선형", "지수", "다항식"],
    error: ["없음", "표준편차", "표준오차", "직접 입력"],
  };
  const color = (v) => typeof v === "string" && /^#[\da-f]{6}$/i.test(v);
  for (const [k, base] of Object.entries(catalog.defaults)) {
    if (scope.includes(k)) continue;
    const v =
      !(k in src) && raw.version !== 3 && k.startsWith("x")
        ? k === "xautoangle"
          ? src.rotate === 0
          : base
        : src[k];
    if (
      v == null ||
      typeof v !== typeof base ||
      (typeof v === "number" && !Number.isFinite(v)) ||
      (choices[k] && !choices[k].includes(v))
    )
      issue();
    if (["bg", "gridcolor", "fg"].includes(k) && !color(v)) issue();
    obj[k] = v;
  }
  for (const [k, min, max] of [
    ["lw", 0.1, 30],
    ["size", 4, 100],
    ["degree", 1, 10],
    ["xevery", 1, 1048576],
    ["rotate", -90, 90],
  ]) {
    if (
      obj[k] < min ||
      obj[k] > max ||
      (k !== "lw" && !Number.isInteger(obj[k]))
    )
      issue();
  }
  const opts = {};
  for (const [key, opt] of Object.entries(obj.options)) {
    if (
      !/^([A-Z]{1,3}|\d+)$/.test(key) ||
      !opt ||
      typeof opt !== "object" ||
      Array.isArray(opt)
    )
      issue();
    if (
      ("color" in opt && !color(opt.color)) ||
      ("dash" in opt && !catalog.dashes.includes(opt.dash)) ||
      ("marker" in opt && !catalog.markers.includes(opt.marker)) ||
      ("smoothStrength" in opt &&
        (!Number.isInteger(opt.smoothStrength) ||
          opt.smoothStrength < 0 ||
          opt.smoothStrength > 100)) ||
      ("smoothStep" in opt &&
        String(opt.smoothStep).trim() &&
        !(
          Number.isFinite(Number(opt.smoothStep)) && Number(opt.smoothStep) > 0
        )) ||
      ("smoothExport" in opt && typeof opt.smoothExport !== "boolean") ||
      ("lw" in opt && !(Number.isFinite(opt.lw) && opt.lw > 0 && opt.lw <= 30))
    )
      issue();
    opts[key] = Object.fromEntries(
      Object.entries(opt).filter(
        ([k, v]) =>
          [
            "name",
            "color",
            "dash",
            "marker",
            "lw",
            "kind",
            "right",
            "smooth",
            "smoothStrength",
            "smoothStep",
            "smoothExport",
            "errval",
            "error",
          ].includes(k) && ["string", "number", "boolean"].includes(typeof v),
      ),
    );
  }
  obj.options =
    raw.settings && JSON.stringify(raw.order) !== JSON.stringify(chosen)
      ? Object.fromEntries(
          chosen.flatMap((k, i) =>
            Object.hasOwn(opts, raw.order[i]) ? [[k, opts[raw.order[i]]]] : [],
          ),
        )
      : opts;
  if (!catalog.fonts.includes(obj.font)) obj.font = "맑은 고딕";
  dimensions(obj);
  return obj;
}
function designLoad(text) {
  const obj = parseDesign(text);
  remember();
  Object.assign(s, obj);
  sync();
  saveRecent();
}
const baseName = () => (file ? file.name.replace(/\.\w+$/, "") : "3G Studio");
function download(name, data, type = "application/octet-stream") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function saveTarget(name) {
  if (!saveAs) return null;
  const target = await window.showSaveFilePicker({ suggestedName: name });
  if (file && file.name.toLowerCase() === target.name.toLowerCase())
    throw Error("원본과 다른 이름으로 저장하세요.");
  if (!target.name.toLowerCase().endsWith(name.slice(name.lastIndexOf("."))))
    throw Error("선택한 파일 형식에 맞게 확장자를 지정하세요.");
  return target;
}
async function write(target, name, data, type) {
  if (!target) return download(name, data, type);
  const stream = await target.createWritable();
  try {
    await stream.write(data);
    await stream.close();
  } catch (err) {
    await stream.abort().catch(() => {});
    throw err;
  }
}
// Keep the two public style files separate from the generated engine catalog.
// No workbook information is needed to fetch, display, or choose a preset.
const library = new Map();
async function fetchPreset(entry) {
  try {
    const result = await fetch("./presets/" + entry.file, {
      cache: "no-store",
      credentials: "omit",
    });
    if (!result.ok) throw Error();
    const text = await result.text();
    const raw = JSON.parse(text);
    if (raw.format !== "3G Studio design" || !raw.settings) throw Error();
    library.set(entry.file, text);
  } catch {
    // A temporary Pages error must not disable local design files.
    return false;
  }
  return true;
}
let libraryReady = Promise.all(catalog.presets.map(fetchPreset));
function withBack(fn) {
  const b = document.createElement("button");
  b.className = "flat";
  b.id = "designBack";
  b.textContent = "이전";
  b.onclick = fn;
  $("dialogBody").append(b);
}
function chooseDesign() {
  menu("디자인 불러오기", [
    [...catalog.designMenu[0], () => $("design").click()],
    [...catalog.designMenu[1], () => pickPreset(false)],
  ]);
}
function designSave() {
  menu("디자인 저장", [
    ["내 PC에 저장", "현재 디자인을 JSON 파일로 저장합니다.", saveLocalDesign],
    [
      "GitHub에 덮어쓰기",
      "등록된 형식을 변경합니다. 저장소 소유자 전용",
      () => pickPreset(true),
    ],
  ]);
}
async function pickPreset(writing) {
  await libraryReady;
  menu(
    writing ? "덮어쓸 형식 선택" : "형식 불러오기",
    catalog.presets.map((entry) => {
      const text = library.get(entry.file);
      const style = text && JSON.parse(text).settings;
      const detail = style
        ? [
            style.kind,
            style.logx ? "로그 X축" : "선형 X축",
            style.width + " × " + style.height + " " + style.unit,
          ].join("  ·  ")
        : "형식 다시 불러오기";
      return [
        entry.name,
        detail,
        async () => {
          if (writing) return confirmPreset(entry);
          if (!text && !(await fetchPreset(entry)))
            throw Error("형식을 불러오지 못했습니다. 연결 상태를 확인하세요.");
          designLoad(library.get(entry.file));
          $("designLoad").title = "최근 적용한 디자인 · " + entry.name;
        },
      ];
    }),
  );
  withBack(writing ? designSave : chooseDesign);
}
async function confirmPreset(entry) {
  const text = serialize();
  parseDesign(text);
  const style = JSON.parse(text).settings;
  const describe = (v) =>
    v.title +
    "  ·  " +
    v.kind +
    "  ·  " +
    v.width +
    " × " +
    v.height +
    " " +
    v.unit;
  modal(
    "GitHub에 덮어쓰기",
    '<p id="checkingPreset">기존 형식을 확인하고 있습니다.</p>',
  );
  const marker = $("checkingPreset");
  let latest;
  try {
    latest = await currentPreset(entry.file);
  } catch (err) {
    if (marker.isConnected && $("dialog").open) {
      marker.textContent = err.message || "GitHub 연결을 확인하세요.";
      withBack(() => pickPreset(true));
    }
    return;
  }
  if (!marker.isConnected || !$("dialog").open) return;
  const old = JSON.parse(latest.text).settings;
  modal(
    "GitHub에 덮어쓰기",
    '<div class="revision"><strong>' +
      html(entry.name) +
      "</strong><span>기존　" +
      html(describe(old)) +
      "</span><span>변경　" +
      html(describe(style)) +
      "</span></div>" +
      "<p>그래프 제목, 축 이름, 계열 표시 이름 등 디자인 설정이 공개 저장소와 변경 기록에 남습니다. 표의 셀 값과 Excel 파일은 전송하지 않습니다.</p>" +
      "<details><summary>공개할 JSON 확인</summary><pre>" +
      html(text) +
      "</pre></details>" +
      '<label for="ownerToken"><strong>agoo2 전용 GitHub 토큰</strong></label>' +
      '<input id="ownerToken" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…">' +
      '<p class="hint"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Fine-grained token 발급</a> 시 3g-studio-web 저장소만 선택하고 Contents에 Read and write를 허용하세요. 토큰은 이번 요청에만 사용합니다.</p>' +
      '<label class="check"><input type="checkbox" id="confirmPublic">선택한 형식을 공개 설정으로 덮어씁니다.</label>' +
      '<p id="publishStatus" role="status"></p>' +
      '<div class="buttons flex"><button id="cancelPublish">취소</button><button id="publishPreset" class="primary" disabled>덮어쓰기</button></div>',
  );
  const token = $("ownerToken"),
    send = $("publishPreset"),
    check = $("confirmPublic"),
    cancel = $("cancelPublish"),
    status = $("publishStatus");
  const validate = () => {
    send.disabled = !check.checked || !token.value.trim();
  };
  token.oninput = check.onchange = validate;
  const dialog = $("dialog");
  cancel.onclick = close;
  token.focus();
  send.onclick = async () => {
    if (send.disabled || !dialog.open) return;
    const key = token.value.trim();
    token.value = "";
    send.disabled =
      check.disabled =
      token.disabled =
      cancel.disabled =
      $("close").disabled =
        true;
    dialog.oncancel = (e) => e.preventDefault();
    status.textContent = "소유자 확인 및 저장 중…";
    try {
      await replacePreset(entry.file, latest.sha, text, key);
      library.set(entry.file, text);
      message(
        "GitHub 저장 완료",
        entry.name +
          " 형식을 변경했습니다. 현재 탭에는 즉시 적용됩니다. 다른 사용자에게는 GitHub Pages 배포 후 표시됩니다.",
      );
    } catch (err) {
      status.textContent =
        err.message + " 저장 여부가 불분명하면 GitHub 기록을 확인하세요.";
    } finally {
      dialog.oncancel = null;
      check.disabled =
        token.disabled =
        cancel.disabled =
        $("close").disabled =
          false;
      check.checked = false;
      validate();
    }
  };
}
async function saveLocalDesign() {
  const name = baseName() + "_Style.json";
  try {
    await write(await saveTarget(name), name, serialize(), "application/json");
  } catch (e) {
    if (e.name !== "AbortError") error(e);
  }
}
async function output(format) {
  const excel = ["excel", "compact", "chart"].includes(format);
  const ext = excel
    ? file?.name.toLowerCase().endsWith(".xlsm")
      ? "xlsm"
      : "xlsx"
    : format;
  const filename = baseName() + "_Graph." + ext;
  await runBusy("파일을 만들고 있습니다.", async () => {
    dimensions(s);
    const target = await saveTarget(filename);
    const data = await rpc("export", { s, format });
    await write(target, filename, data.bytes);
    if (excel) {
      saved = meta.revision;
      updateTitle();
    }
    log(ext + " 내보내기");
    note(
      target
        ? target.name + " 저장 완료"
        : "브라우저 다운로드에서 " + filename + " 파일을 확인하세요.",
    );
  });
}
async function connectFonts() {
  if (!window.queryLocalFonts)
    return message(
      "내 PC 글꼴",
      "이 브라우저는 PC 글꼴 연결을 지원하지 않습니다. Chrome 또는 Edge에서 열거나 나눔스퀘어네오, Pretendard, Paperlogy 중 선택하세요.",
    );
  try {
    const list = (await window.queryLocalFonts()).filter(
      (f) =>
        /^(Malgun Gothic|맑은 고딕|GyeonggiTitle|경기천년제목)$/i.test(
          f.family,
        ) && !/light|얇/i.test(f.style),
    );
    if (!list.length) throw Error();
    await runBusy("이 탭에 글꼴을 연결하는 중입니다.", async () => {
      const fonts = await Promise.all(
        list
          .slice(0, 6)
          .map(
            async (f) => new Uint8Array(await (await f.blob()).arrayBuffer()),
          ),
      );
      const r = await rpc("fonts", { fonts });
      message(
        "내 PC 글꼴",
        r.names.length
          ? r.names.join(", ") + " 글꼴을 이 탭에서 사용할 수 있습니다."
          : "지원되는 글꼴이 없습니다.",
      );
      schedule();
    });
  } catch {
    message(
      "내 PC 글꼴",
      "맑은 고딕 또는 경기천년제목 설치 여부와 브라우저 글꼴 권한을 확인하세요. 연결하지 않아도 대체 글꼴을 사용할 수 있습니다.",
    );
  }
}
function showSize() {
  const field = (name, id, control) =>
    '<label class="pair" for="' + id + '">' + name + control + "</label>";
  const number = (k, t) =>
    field(
      t,
      k,
      '<input id="' +
        k +
        '" type="number" min="0.01" step="any" value="' +
        s[k] +
        '">',
    );
  modal(
    "크기 및 해상도",
    field(
      "단위",
      "unit",
      '<select id="unit">' + tag(units, s.unit) + "</select>",
    ) +
      number("width", "가로") +
      number("height", "세로") +
      field(
        "해상도 (DPI)",
        "dpi",
        '<select id="dpi">' + tag(dpis, s.dpi) + "</select>",
      ) +
      '<p id="extent" class="muted"></p><div class="buttons flex"><button id="cancel">취소</button><button class="primary" id="ok">확인</button></div>',
  );
  let old = s.unit;
  const read = () => ({
    unit: $("unit").value,
    width: +$("width").value,
    height: +$("height").value,
    dpi: +$("dpi").value,
  });
  const show = () => {
    const v = read();
    if (old !== v.unit) {
      for (const k of ["width", "height"])
        $(k).value = +(
          (v[k] / factor(old, v.dpi)) *
          factor(v.unit, v.dpi)
        ).toFixed(v.unit === "px" ? 0 : 4);
      old = v.unit;
    }
    try {
      $("extent").textContent = dimensions(read()).join(" × ") + " px";
      $("ok").disabled = false;
    } catch (e) {
      $("extent").textContent = e.message;
      $("ok").disabled = true;
    }
  };
  for (const k of ["unit", "width", "height", "dpi"]) $(k).oninput = show;
  $("ok").onclick = () => {
    remember();
    Object.assign(s, read());
    close();
    sync();
    saveRecent();
  };
  $("cancel").onclick = close;
  show();
  $("width").select();
}
function fold(v) {
  $("work").classList.toggle("fold", v);
  $("expand").innerHTML = icon(v ? "shrink" : "expand");
  $("expand").setAttribute("aria-expanded", String(!v));
}
function setMode(m, click) {
  mode = m;
  $("modeLabel").textContent = m;
  if (click || m === "안정") $("auto").checked = m !== "안정";
  if (click) {
    try {
      localStorage.setItem("3g.mode", m);
    } catch {}
    schedule(0, true);
  }
}
$("mode").onclick = () =>
  menu(
    "내 PC에서 처리",
    modes
      .map((m, i) => [
        m,
        [
          "미리보기 최대 2,000 px · 자동 갱신",
          "미리보기 최대 1,520 px · 자동 갱신",
          "미리보기 최대 1,040 px · 수동 갱신 (F5)",
        ][i],
        () => setMode(m, true),
        m === mode,
      ])
      .concat([
        [
          "데이터 처리 안내",
          "모든 모드에서 이 브라우저로 계산합니다.",
          () =>
            message(
              "내 PC에서 처리",
              "Excel 파일과 그래프는 이 브라우저에서 처리합니다. 마지막 디자인은 이 브라우저에 저장합니다. GitHub에 덮어쓰기를 확인한 경우에만 디자인 설정을 공개합니다. 표는 탭을 닫으면 사라집니다.",
            ),
        ],
      ]),
  );
$("image").onclick = () =>
  menu(
    "이미지 저장",
    [
      ["PNG", "보고서와 문서용"],
      ["JPG", "사진 형식 · 흰색 또는 테마 배경"],
      ["SVG", "확대 가능한 벡터 그래픽"],
      ["PDF", "인쇄용 문서"],
    ].map(([fmt, desc]) => [fmt, desc, () => output(fmt.toLowerCase())]),
  );
$("excel").onclick = () =>
  menu("Excel 사본 저장", [
    [
      "이미지 삽입",
      "미리보기 디자인 유지 · 그래프를 새 시트에 삽입",
      () => output("excel"),
    ],
    [
      "편집 가능한 차트",
      "Excel 차트 · 일부 디자인과 눈금이 달라질 수 있습니다.",
      () => output("chart"),
    ],
    ...(info?.numeric && info.points > 50000 && s.kind === "꺾은선"
      ? [
          [
            "편집 가능한 차트 (경량)",
            "숫자 X축이 있는 꺾은선의 구간별 극값을 사용합니다.",
            () => output("compact"),
          ],
        ]
      : []),
  ]);
$("more").onclick = () =>
  menu("더 보기", [
    ["새 표로 붙여넣기", "", () => paste(true)],
    ["예제 데이터 열기", "", () => load("demo")],
    ["최근 디자인 복원", "", () => designLoad(localStorage.getItem(recentKey))],
    ["Python 코드 내보내기", "", () => output("py")],
    [
      "진단 기록",
      "이 탭에서 실행한 작업과 처리 시간",
      () =>
        message(
          "진단 기록",
          logbook.slice(-30).join("\n") || "기록이 없습니다.",
        ),
    ],
    [
      "사용 방법",
      "",
      () =>
        message(
          "3G Studio Web · v" + catalog.version,
          "Ctrl+O  Excel 열기\nCtrl+V  복사한 셀 붙여넣기\nF2 또는 두 번 클릭  셀 편집\n드래그  범위 선택\nCtrl+Z / Ctrl+Y  실행 취소 / 다시 실행\nCtrl+S  Excel 사본 저장\nCtrl+Shift+S  이미지 저장\nF5  그래프 갱신\nF11  데이터 표 접기 / 펼치기\n\n저장 위치를 직접 선택하려면 브라우저 다운로드 설정에서 저장 전 위치 확인을 켜세요.",
        ),
    ],
  ]);

document
  .querySelectorAll("[data-icon]")
  .forEach((el) =>
    el.insertAdjacentHTML(
      "afterbegin",
      icon(
        el.dataset.icon,
        el.closest(".ribbon") && el.tagName === "BUTTON" && el.id !== "reset"
          ? 25
          : 17,
      ),
    ),
  );
for (const kind of catalog.kinds) {
  const b = document.createElement("button");
  b.innerHTML = icon(kind, 25) + kind;
  b.onclick = () => change("kind", kind);
  $("kinds").append(b);
}
$("theme").innerHTML = tag(Object.keys(catalog.themes), s.theme);
$("theme").onchange = (e) => change("theme", e.target.value);
$("reset").onclick = () => {
  remember();
  const prev = s;
  s = clone(catalog.defaults);
  for (const k of scope) s[k] = prev[k];
  sync();
  saveRecent();
};
$("undo").onclick = () => restore(timeline, future);
$("redo").onclick = () => restore(future, timeline);
$("designSave").onclick = designSave;
$("designLoad").onclick = chooseDesign;
$("design").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f)
    try {
      designLoad(await f.text());
      $("designLoad").title = "적용한 디자인 · " + f.name;
    } catch (err) {
      error(err);
    }
};
$("new").onclick = () => load("new");
$("open").onclick = () => $("workbook").click();
$("workbook").onchange = (e) => {
  openFile(e.target.files[0]);
  e.target.value = "";
};
$("paste").onclick = () => paste();
$("tabs").onclick = (e) => {
  if (e.target.dataset.tab) go(+e.target.dataset.tab);
};
$("auto").onchange = () => schedule();
$("refresh").onclick = redraw;
$("size").onclick = showSize;
$("expand").onclick = () => fold(!$("work").classList.contains("fold"));
$("pickY").onclick = () => go(0);
$("mobile").onclick = () => $("settings").classList.toggle("shown");
$("work").addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#mobile")) $("settings").classList.remove("shown");
});
$("sheets").onchange = (e) => load("sheet", { sheet: e.target.value });
$("axis").onchange = (e) => changeAxis(e.target.value);
$("header").onchange = (e) => {
  change("header", e.target.checked);
  sync(false);
};
$("orient").onchange = (e) => {
  const rows = !!e.target.selectedIndex;
  e.target.selectedIndex = +s.rows;
  setRange(s.box, rows, true);
};
$("area").onchange = (e) => {
  try {
    setRange(bounds(e.target.value, meta.width, meta.height));
  } catch (err) {
    error(err);
    e.target.value = address(s.box);
  }
};
$("area").onkeydown = (e) => {
  if (e.key === "Enter") e.target.blur();
  if (e.key === "Escape") {
    e.target.value = address(s.box);
    e.target.blur();
  }
};
const split = $("split");
function resizeGrid(h) {
  $("work").style.setProperty(
    "--gridh",
    Math.max(68, Math.min(h, $("work").clientHeight - 224)) + "px",
  );
}
split.onpointerdown = (e) => split.setPointerCapture(e.pointerId);
split.onpointermove = (e) => {
  if (split.hasPointerCapture(e.pointerId))
    resizeGrid($("work").getBoundingClientRect().bottom - e.clientY - 54);
};
split.onkeydown = (e) => {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    resizeGrid($("table").offsetHeight + (e.key === "ArrowUp" ? 25 : -25));
  }
};
document.addEventListener("paste", (e) => {
  if ($("dialog").open || locked || e.target.matches("input,textarea")) return;
  const text = e.clipboardData.getData("text/plain");
  if (text) {
    e.preventDefault();
    pasteText(text);
  }
});
document.addEventListener("dragover", (e) => {
  if (e.dataTransfer.types.includes("Files")) {
    e.preventDefault();
    $("drop").hidden = false;
  }
});
document.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) $("drop").hidden = true;
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  $("drop").hidden = true;
  if (!$("dialog").open) openFile(e.dataTransfer.files[0]);
});
document.addEventListener("keydown", (e) => {
  if ($("dialog").open) {
    if (e.key === "Enter" && $("ok")) {
      e.preventDefault();
      $("ok").click();
    }
    return;
  }
  if (e.key === "Escape") $("settings").classList.remove("shown");
  let button = { F5: "refresh", F11: "expand" }[e.key];
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const k = e.key.toLowerCase();
    if (["z", "y"].includes(k) && e.target.matches("input,textarea")) return;
    button = {
      o: "open",
      n: "new",
      z: e.shiftKey ? "redo" : "undo",
      y: "redo",
      s: e.shiftKey ? "image" : "excel",
    }[k];
  }
  if (button) {
    e.preventDefault();
    if (!locked) $(button).click();
  }
});
window.addEventListener("beforeunload", (e) => {
  if (saved !== meta.revision) {
    e.preventDefault();
    e.returnValue = true;
  }
});
try {
  const m = localStorage.getItem("3g.mode");
  if (modes.includes(m)) setMode(m, false);
} catch {}
boot();
grid.reset(demo);
sync(false);
