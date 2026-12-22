import { loadPyodide } from "./vendor/pyodide.mjs";
const status = (message) => self.postMessage({ message });
const asset = async (path) => {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw Error(path + " 파일을 불러오지 못했습니다.");
  return new Uint8Array(await response.arrayBuffer());
};
const api = new URL("./vendor/", import.meta.url).href;
let py,
  dispatch,
  seq = 0;
async function init() {
  status("그래프 엔진을 준비하고 있습니다.");
  const modules = [
    "renderer",
    "data_io",
    "sheet_store",
    "excel_export",
    "stability",
    "session",
    "bridge",
  ].map((n) => n + ".py");
  const fonts = [
    "NanumSquareNeo",
    "NanumSquareNeoB",
    "Paperlogy-4Regular",
    "Paperlogy-7Bold",
    "Pretendard-Regular",
    "Pretendard-Bold",
  ].map((n) => "fonts/" + n + ".ttf");
  const files = [...modules, ...fonts].map(async (path) => [
    path,
    await asset("engine/" + path),
  ]);
  const excel = asset("vendor/excel.zip");
  py = await loadPyodide({
    indexURL: api,
    env: {
      MPLBACKEND: "Agg",
      MPLCONFIGDIR: "/tmp/plot",
      HOME: "/home/pyodide",
    },
  });
  status("이 PC에서 그래프와 Excel 모듈을 불러오는 중입니다.");
  await py.loadPackage(["matplotlib", "lxml"], { messageCallback: () => {} });
  py.FS.mkdirTree("/app/fonts");
  for (const [name, bytes] of await Promise.all(files))
    py.FS.writeFile("/app/" + name, bytes);
  py.unpackArchive(await excel, "zip", { extractDir: "/app" });
  py.runPython(
    "import sys;sys.path.insert(0,'/app');from bridge import dispatch",
  );
  dispatch = py.globals.get("dispatch");
  self.postMessage({ ready: true });
}
let queue = init().catch((e) => {
  console.error(e);
  self.postMessage({ fatal: String(e.message || e) });
});
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    const { id, op, file, ...req } = data;
    let stage = null;
    try {
      if (file) {
        stage =
          "/tmp/in" +
          ++seq +
          (file.name.toLowerCase().endsWith(".xlsm") ? ".xlsm" : ".xlsx");
        py.FS.writeFile(stage, new Uint8Array(await file.arrayBuffer()), {
          canOwn: true,
        });
        req.path = stage;
      }
      if (op === "fonts") {
        req.count = req.fonts.length;
        req.fonts.forEach((data, index) =>
          py.FS.writeFile("/tmp/local" + index + ".ttf", data),
        );
        delete req.fonts;
      }
      const result = JSON.parse(dispatch(op, JSON.stringify(req)));
      if (result.error) {
        throw new Error(result.error);
      }
      if (result.output) {
        const bytes = py.FS.readFile(result.output);
        py.FS.unlink(result.output);
        delete result.output;
        self.postMessage({ id, result, bytes }, [bytes.buffer]);
      } else self.postMessage({ id, result });
    } catch (e) {
      if (stage && py?.FS.analyzePath(stage).exists) py.FS.unlink(stage);
      self.postMessage({ id, error: String(e.message || e) });
    }
  });
};
