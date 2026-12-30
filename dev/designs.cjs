/* Local integration test. All GitHub traffic is intercepted, including writes. */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright");
const url = process.argv[2] || "http://127.0.0.1:8080/";
const files = ["vibration.json", "insertion-loss.json"];
const read = async (name) =>
  JSON.parse(
    await fs.readFile(path.join(__dirname, "..", "presets", name), "utf8"),
  );
const fakeToken = "github_pat_" + "simulation";
async function run() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const errors = [],
      calls = [],
      writes = [];
    let owner = false,
      conflict = false;
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(16000);
    await page.route("https://api.github.com/**", async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      calls.push(u.pathname);
      if (u.pathname === "/user")
        return route.fulfill({
          json: owner
            ? { login: "agoo2", id: 285366147 }
            : { login: "visitor", id: 0 },
        });
      const name = u.pathname.split("/").pop();
      if (
        !files.includes(name) ||
        !u.pathname.startsWith("/repos/agoo2/3g-studio-web/contents/presets/")
      )
        return route.abort();
      if (req.method() === "GET")
        return route.fulfill({
          json: {
            type: "file",
            sha: "original",
            content: Buffer.from(JSON.stringify(await read(name))).toString(
              "base64",
            ),
          },
        });
      if (req.method() !== "PUT") return route.abort();
      writes.push({ name, data: req.postDataJSON() });
      return route.fulfill({
        status: conflict ? 409 : 200,
        json: conflict ? {} : { content: { sha: "updated" } },
      });
    });
    await page.goto(url);
    await page.waitForSelector("#canvas:not([hidden])");
    const action = async (i) =>
      page.locator("#dialogBody .action").nth(i).click();
    const choose = async (i, id = "#designLoad") => {
      await page.click(id);
      await action(1);
      await action(i);
    };
    const download = async () => {
      await page.click("#designSave");
      const pending = page.waitForEvent("download");
      await action(0);
      return JSON.parse(
        await fs.readFile(await (await pending).path(), "utf8"),
      );
    };
    await page.click("#designLoad");
    await action(1);
    await page.click("#designBack");
    await page.click("#close");
    for (const [i, name] of files.entries()) {
      await choose(i);
      const expected = await read(name),
        saved = await download();
      for (const key of Object.keys(expected.settings)) {
        if (key !== "options")
          assert.deepEqual(saved.settings[key], expected.settings[key], key);
      }
      assert.deepEqual(saved.order, ["B", "C", "D"]);
      assert.equal(await page.inputValue("#area"), "A1:D13");
      await page.click("#undo");
    }
    await page.click('[data-tab="3"]');
    await page.click("#dl");
    const chooser = page.waitForEvent("filechooser");
    await action(0);
    await (
      await chooser
    ).setFiles(path.join(__dirname, "..", "presets", files[0]));
    await page.waitForFunction(() =>
      document.querySelector("#designLoad").title.includes("vibration.json"),
    );
    assert.equal(
      (await download()).settings.title,
      (await read(files[0])).settings.title,
    );
    assert.equal(calls.length, 0);
    const send = async () => {
      await page.fill("#ownerToken", fakeToken);
      assert.equal(await page.isDisabled("#publishPreset"), true);
      await page.check("#confirmPublic");
      await page.click("#publishPreset");
    };
    await choose(1, "#ds");
    await send();
    await page.waitForSelector("#publishStatus:has-text('소유자')");
    assert.equal(writes.length, 0);
    assert.equal(await page.inputValue("#ownerToken"), "");
    await page.click("#cancelPublish");
    owner = true;
    conflict = true;
    await choose(0, "#designSave");
    await send();
    await page.waitForSelector("#publishStatus:has-text('다른 변경')");
    assert.equal(writes.length, 1);
    await page.click("#cancelPublish");
    conflict = false;
    await choose(1, "#designSave");
    await send();
    await page.waitForSelector("#dialog h2:has-text('저장 완료')");
    assert.equal(writes.length, 2);
    assert.equal(writes[1].name, files[1]);
    const payload = writes[1].data;
    assert.equal(payload.sha, "original");
    assert.equal(payload.branch, "main");
    const text = Buffer.from(payload.content, "base64").toString("utf8");
    const style = JSON.parse(text);
    assert.equal(style.settings.title, (await read(files[0])).settings.title);
    assert.deepEqual(Object.keys(style), [
      "format",
      "version",
      "order",
      "settings",
    ]);
    assert.equal("box" in style.settings, false);
    assert.equal(text.includes(fakeToken), false);
    assert.equal(
      await page.evaluate(
        (t) => JSON.stringify([localStorage, sessionStorage]).includes(t),
        fakeToken,
      ),
      false,
    );
    await page.click("#okay");
    await choose(1);
    assert.deepEqual(await download(), style);
    assert.deepEqual(errors, []);
    console.log(
      "OK: both preset menus, local round trip, simulated owner, access denial, concurrent update and overwrite.",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
