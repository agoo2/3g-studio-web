/* Run with Node, playwright, and Chrome installed. Uses only generated sample rows. */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { chromium } = require("playwright");
const url = process.argv[2] || "http://127.0.0.1:8080/";
async function check() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const requests = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) requests.push([r.method(), r.url()]);
    });
    page.setDefaultTimeout(90000);
    const response = await page.goto(url);
    assert.equal(response.status(), 200);
    const waitPlot = async (n) =>
      page.waitForFunction((n) => {
        const get = (id) => document.getElementById(id);
        return (
          !get("canvas").hidden &&
          get("busy").hidden &&
          get("count").textContent.startsWith(n + "개 계열")
        );
      }, n);
    await waitPlot(3);
    assert.equal(await page.locator("#kinds button").count(), 7);
    const initial = requests.length;
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData(
        "text/plain",
        "X\tA\t\t\tX\tB\n50\t1\t\t\t50\t2\n63\t3\t\t\t63\t1\n80\t2\t\t\t80\t4",
      );
      document.body.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true }),
      );
    });
    await waitPlot(2);
    assert.equal(await page.inputValue("#area"), "A1:F4");
    await page.click('[data-tab="1"]');
    await page.check('[data-k="logx"]');
    assert.equal(await page.inputValue('[data-k="xlogticks"]'), "원본 데이터");
    await page.click('[data-tab="2"]');
    await page.click('[data-step="1"]');
    assert.equal(Number(await page.inputValue('[data-k="lw"]')), 2.8);
    const download = async (button) => {
      await page.click("#" + button);
      const pending = page.waitForEvent("download");
      await page.locator("#dialog .action").first().click();
      return fs.readFile(await (await pending).path());
    };
    const png = await download("image");
    assert.deepEqual([...png.subarray(1, 4)], [80, 78, 71]);
    const xlsx = await download("excel");
    assert.equal(xlsx.toString("ascii", 0, 2), "PK");
    await page.locator("#workbook").setInputFiles({
      name: "sample.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: xlsx,
    });
    await page.waitForFunction(
      () =>
        document.getElementById("file").textContent === "sample.xlsx" &&
        document.querySelector("#sheets").options.length === 2,
    );
    await waitPlot(2);
    assert.equal(await page.locator("#choices input:checked").count(), 2);
    assert.equal(
      await page.locator("#choices input[aria-label^=E]").isChecked(),
      false,
    );
    await page.click("#designLoad");
    assert.equal(await page.locator("#dialog .action").count(), 2);
    await page.locator("#dialog .action").nth(1).click();
    await page.waitForSelector("#designBack");
    const presets = await page.locator("#dialog .action").allTextContents();
    assert.ok(
      presets[0].includes("진동저감량") && presets[1].includes("삽입손실"),
    );
    assert.ok(presets.every((text) => !text.includes("다시 불러오기")));
    await page.locator("#dialog .action").first().click();
    await page.waitForFunction(() =>
      document.getElementById("designLoad").title.includes("진동저감량"),
    );
    assert.equal(await page.inputValue("#area"), "A1:F4");
    await page.click("#designSave");
    assert.match(
      await page.locator("#dialogBody").innerText(),
      /GitHub에 덮어쓰기/,
    );
    await page.click("#close");
    assert.deepEqual(requests.slice(initial), []);
    assert.deepEqual(errors, []);
    console.log(
      "OK",
      url,
      "Pasted cells, original log ticks, stroke, PNG, Excel round trip, shared formats and no data requests.",
    );
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
