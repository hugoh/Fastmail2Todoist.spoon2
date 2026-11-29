const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createHs, loadSpoon } = require("hs2-mock");

const BUNDLE_ID = "com.fastmail.mac.Fastmail";
const MESSAGE_URL =
  "https://app.fastmail.com/mail/Inbox/AZkD-uu_I7gB.StlHYPecoMJJ?u=abc123";
const LINK_PREFIX = "%2Fmail%2Fsearch%3Aafter%253A1970-01-01%2F";

function setup(
  t,
  {
    url = MESSAGE_URL,
    title = "Hello",
    running = true,
    exposed = true,
    asString = false,
  } = {},
) {
  t.mock.method(console, "warn", () => {});
  const { hs, ctl } = createHs();
  const spoon = loadSpoon(path.join(__dirname, ".."), hs);
  t.after(() => spoon.stop());
  const attributes = { AXURL: asString ? url : ctl.url(url), AXTitle: title };
  const webArea = ctl.element({ role: "AXWebArea", attributes });
  const group = { children: [] };
  const root = ctl.element({
    role: "AXWindow",
    children: [ctl.element({ role: "AXGroup", children: group.children })],
  });
  const expose = () => group.children.push(webArea);
  if (exposed) expose();
  const app = running
    ? ctl.addApp({ bundleID: BUNDLE_ID, focusedWindow: ctl.window(root) })
    : null;
  return { hs, ctl, spoon, app, expose };
}

test("opens Todoist quick add with the subject and a link to the message", (t) => {
  const { ctl, spoon } = setup(t);
  assert.equal(spoon.capture(), spoon);
  assert.deepEqual(ctl.openedURLs, [
    "todoist://openquickadd?content=Hello&description=" +
      "%5BOpen%20in%20Fastmail%5D%28https%3A%2F%2Fapp.fastmail.com" +
      `${LINK_PREFIX}AZkD-uu_I7gB.StlHYPecoMJJ%3Fu%3Dabc123%29`,
  ]);
});

test("also reads a URL that hs.ax returns as a string", (t) => {
  const { ctl, spoon } = setup(t, { asString: true });
  spoon.capture();
  assert.equal(ctl.openedURLs.length, 1);
});

test("encodes characters that would break the query string", (t) => {
  const { ctl, spoon } = setup(t, { title: "Q&A = 100% #1+é (x)!*'" });
  spoon.capture();
  assert.ok(
    ctl.openedURLs[0].includes(
      "content=Q%26A%20%3D%20100%25%20%231%2B%C3%A9%20%28x%29%21%2A%27&description=",
    ),
  );
});

test("replaces a search with the folder-independent one", (t) => {
  const { ctl, spoon } = setup(t, {
    url: "https://app.fastmail.com/mail/search:foo.com/Tabc.Mdef?u=1",
  });
  spoon.capture();
  assert.ok(ctl.openedURLs[0].includes(`${LINK_PREFIX}Tabc.Mdef%3Fu%3D1%29`));
});

for (const url of [
  "https://app.fastmail.com/mail/Inbox/?u=abc123",
  "https://app.fastmail.com/mail/search:foo.com?u=abc123",
  "https://app.fastmail.com/calendar/month",
  "https://example.com/mail/Inbox/Tabc.Mdef",
  "[object NSURL]",
]) {
  test(`alerts when no message is open: ${url}`, (t) => {
    const { ctl, spoon } = setup(t, { url });
    spoon.capture();
    assert.deepEqual(ctl.openedURLs, []);
    assert.deepEqual(ctl.alerts, ["No Fastmail message open"]);
  });
}

test("finds the page without walking a deep unrelated subtree first", (t) => {
  const { ctl, spoon } = setup(t, { running: false });
  let walks = 0;
  const counted = (items) =>
    new Proxy(items, {
      get(target, key, receiver) {
        if (key === Symbol.iterator) walks++;
        return Reflect.get(target, key, receiver);
      },
    });
  let chain = ctl.element({ role: "AXGroup" });
  for (let i = 0; i < 20; i++) {
    chain = ctl.element({ role: "AXGroup", children: counted([chain]) });
  }
  const webArea = ctl.element({
    role: "AXWebArea",
    attributes: { AXURL: ctl.url(MESSAGE_URL), AXTitle: "Hello" },
  });
  const page = ctl.element({ role: "AXGroup", children: [webArea] });
  const root = ctl.element({ role: "AXWindow", children: [chain, page] });
  ctl.addApp({ bundleID: BUNDLE_ID, focusedWindow: ctl.window(root) });
  spoon.capture();
  assert.equal(ctl.openedURLs.length, 1);
  assert.ok(walks <= 3, `walked ${walks} levels of the unrelated subtree`);
});

test("falls back to AXDocument when AXURL cannot be read as a URL", (t) => {
  const { ctl, spoon } = setup(t, { running: false });
  const webArea = ctl.element({
    role: "AXWebArea",
    attributes: {
      AXURL: ctl.url("not a message"),
      AXDocument: MESSAGE_URL,
      AXTitle: "Hello",
    },
  });
  const root = ctl.element({ role: "AXWindow", children: [webArea] });
  ctl.addApp({ bundleID: BUNDLE_ID, focusedWindow: ctl.window(root) });
  spoon.capture();
  assert.equal(ctl.openedURLs.length, 1);
  assert.ok(ctl.openedURLs[0].includes("AZkD-uu_I7gB.StlHYPecoMJJ"));
});

test("alerts when Fastmail is not running", (t) => {
  const { ctl, spoon } = setup(t, { running: false });
  spoon.capture();
  assert.deepEqual(ctl.openedURLs, []);
  assert.deepEqual(ctl.alerts, ["Fastmail is not running"]);
});

test("turns on Electron accessibility and retries when the page is not exposed yet", async (t) => {
  const { ctl, spoon, app, expose } = setup(t, { exposed: false });
  spoon.capture();
  assert.equal(app.axElement().attributeValue("AXManualAccessibility"), true);
  assert.deepEqual(ctl.alerts, []);
  expose();
  await ctl.advance(1);
  assert.equal(ctl.openedURLs.length, 1);
});

test("gives up with an alert when the page never appears", async (t) => {
  const { ctl, spoon } = setup(t, { exposed: false });
  spoon.capture();
  await ctl.advance(10);
  assert.deepEqual(ctl.openedURLs, []);
  assert.deepEqual(ctl.alerts, ["No Fastmail message open"]);
});

test("stop() cancels a pending retry", async (t) => {
  const { ctl, spoon, expose } = setup(t, { exposed: false });
  spoon.capture();
  assert.equal(spoon.stop(), spoon);
  expose();
  await ctl.advance(10);
  assert.deepEqual([ctl.openedURLs, ctl.alerts], [[], []]);
});

test("a second capture replaces the pending retry", async (t) => {
  const { ctl, spoon, expose } = setup(t, { exposed: false });
  spoon.capture();
  spoon.capture();
  expose();
  await ctl.advance(10);
  assert.equal(ctl.openedURLs.length, 1);
});

test("capture can be bound to a hotkey, which stop() leaves alone", (t) => {
  const { ctl, spoon } = setup(t);
  spoon.bindHotkeys({ capture: [["cmd"], "t"] });
  spoon.stop();
  ctl.hotkeys[0].onPressed();
  assert.equal(ctl.openedURLs.length, 1);
});
