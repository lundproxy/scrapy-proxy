const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const run = promisify(execFile);
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const source = read(path.join(root, "examples/books.py"));

async function open(t) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.setDefaultTimeout(7500);
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.route(/^https?:/, route => {
    errors.push(route.request().url());
    return route.abort();
  });
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  return page;
}

const fileURL = file => pathToFileURL(path.join(root, file)).href;

test("standalone README and lab work offline on desktop and mobile", async t => {
  const page = await open(t);
  for (const [view, file] of [["guide", "preview/index.html"], ["lab", "preview/explorer.html"]]) {
    await page.goto(fileURL(file));
    await page.locator(view === "lab" ? ".path" : "#readme").first().waitFor();
    assert.ok(await page.evaluate(() => Array.from(document.images).every(img => img.naturalWidth > 0)));
    for (const width of [320, 390, 650, 672, 768, 864, 1120]) {
      await page.setViewportSize({width, height: 920});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), view + width);
      if (process.env.LAB_SCREENSHOTS) {
        const name = path.join(process.env.LAB_SCREENSHOTS, view + width + ".png");
        await page.screenshot({path:name, fullPage:view === "lab"});
      }
    }
  }
  await page.getByRole("link", { name: "Read the tutorial →" }).click();
  await page.locator("#get-started").waitFor();
  const broken = await page.locator('#readme a[href^="#"]').evaluateAll(anchors =>
    anchors.filter(a => !document.getElementById(a.hash.slice(1))).map(a => a.hash));
  assert.deepEqual(broken, []);
  await page.locator('#readme a[href="#gateway"]').click();
  await page.locator("#gateway[open]").waitFor();
});

test("each UI download matches a real local Scrapy run", {timeout: 180000}, async t => {
  const page = await open(t);
  await page.goto(fileURL("docs/index.html"));

  async function download(id, filename) {
    const pending = page.waitForEvent("download");
    await page.locator("#" + id).click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), filename);
    return read(await file.path());
  }

  for (const mode of ["first", "explicit", "middleware"]) {
    if (mode === "explicit") {
      await page.locator("#fix").click();
    } else {
      await page.locator('#mode [value="' + mode + '"]').click();
    }
    assert.equal(await page.locator('#mode [aria-pressed="true"]').getAttribute("value"), mode);
    const routes = mode === "first" ? ["Via proxy", "Direct", "Direct"] : Array(3).fill("Via proxy");
    assert.deepEqual(await page.locator(".route").allTextContents(), routes);

    const example = await download("download", "books.py");
    const expected = source.replace('DEFAULT_ROUTING = "explicit"', 'DEFAULT_ROUTING = "' + mode + '"');
    assert.equal(example, expected);
    const execute = async format => {
      const flags = format ? ["--format", format] : [];
      const result = await run("python", ["-c", example, ...flags], {timeout:40000});
      return result.stdout.replaceAll("\r\n", "\n");
    };
    const trace = JSON.parse(await download("export", "trace.json"));
    assert.deepEqual(JSON.parse(await execute("trace")), trace);
    const books = trace.flatMap(row => row.books);
    assert.deepEqual(JSON.parse(await download("json", "books.json")), books);
    assert.deepEqual(JSON.parse(await execute()), books);
    assert.equal(await download("csv", "books.csv"), await execute("csv"));
    assert.deepEqual(await page.locator("#items tr").allTextContents(),
      books.map(item => item.sku + item.title + "$" + item.price_usd));
  }

  await page.click("#run");
  await page.waitForSelector(".path.pending");
  await page.click('#mode [value="first"]');
  assert.equal(await page.locator(".pending").count(), 0);
  assert.match(await page.textContent("#summary"), /1 of 3 proxied/);
  await page.click("#run");
  await page.locator("#run").getByText("Replay crawl").waitFor();
  assert.equal(await page.locator(".pending,.active").count(), 0);
  assert.match(await page.textContent("#summary"), /9 books.*1 of 3 proxied/);

  await page.click("#gateway summary");
  for (const product of ["rotating", "residential"]) {
    await page.selectOption("#product", product);
    for (const region of ["us", "eu", "as"]) {
      await page.selectOption("#region", region);
      const host = region + (product === "rotating" ? ".proxy" : ".residential") + ".lundproxy.com";
      const code = await page.textContent("#connection");
      assert.ok(code.includes(host));
      const {stdout} = await run("python", ["-c", code + "\nprint(gateway)"]);
      assert.equal(stdout.trim(), "http://your-full-proxy-username:your-proxy-password@" + host + ":12345");
    }
  }
});
