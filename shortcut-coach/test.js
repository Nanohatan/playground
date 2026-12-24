const test = require("node:test");
const assert = require("node:assert/strict");
const { classify, tip, channel } = require("./coach");

const pos = (line, character) => ({
  line, character, isEqual: p => p.line === line && p.character === character,
});
const doc = {
  lineCount: 2,
  lineAt: i => ({
    range: { end: pos(i, 11) },
    rangeIncludingLineBreak: { end: pos(i + 1, 0) },
  }),
  getWordRangeAtPosition: () => ({
    isEqual: s => s.start.isEqual(pos(0, 0)) && s.end.isEqual(pos(0, 5)),
  }),
};
for (const [line, col, expected] of [
  [0, 5, "word"], [0, 11, "line"], [1, 0, "line"], [1, 11, "all"],
  [0, 3, undefined], [0, 0, undefined],
]) {
  test("selection to " + line + "," + col, () => {
    assert.equal(classify(doc, {
      start: pos(0, 0), end: pos(line, col), isEmpty: !line && !col,
    }), expected);
  });
}
test("platform shortcuts", () => {
  assert.match(tip("word", true), /Command プラス D/);
  assert.match(tip("line", false), /Control プラス L/);
});
test("browser receives hint", async t => {
  const server = channel("page");
  t.after(() => server.dispose());
  const url = await server.open();
  assert.equal(await (await fetch(url)).text(), "page");
  assert.equal((await fetch(new URL("/events", url))).status, 404);
  const response = await fetch(url + "events", { signal: AbortSignal.timeout(3000) });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  await reader.read();
  server.send("単語");
  assert.equal((await reader.read()).value, 'data: "単語"\n\n');
  await reader.cancel();
});

test("voice page reads streamed hint without network", t => {
  const http = require("node:http");
  const { EventEmitter } = require("node:events");
  const page = require("node:fs").readFileSync("voice.html", "utf8");
  const create = http.createServer;
  let server;
  t.mock.method(http, "createServer", handler => {
    server = create(handler);
    server.listen = (port, host, ready) => ready();
    server.address = () => ({ port: 1234 });
    return server;
  });
  const audio = channel(page);
  t.after(() => audio.dispose());
  return audio.open().then(url => {
    const elements = {};
    const spoken = [];
    let feed;
    const context = {
      document: { querySelector: id => elements[id] ??= { style: {} } },
      EventSource: class { constructor() { feed = this; } },
      SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
      speechSynthesis: { cancel() {}, speak: v => spoken.push(v.text) },
    };
    context.window = context;
    require("node:vm").runInNewContext(page.split("<script>")[1].split("</script>")[0], context);
    const res = Object.assign(new EventEmitter(), {
      setHeader() {}, writeHead() {}, end() {},
      write(data) {
        if (data.startsWith("data: ")) feed.onmessage({ data: data.slice(6) });
      },
    });
    server.emit("request", { url: new URL(url).pathname + "events" }, res);
    audio.send("無音");
    assert.equal(spoken.length, 0);
    elements["#toggle"].onclick();
    const data = {
      subscriptions: 26, total: 1, counts: { 編集: 1 }, sources: { マウス: 1 },
      log: [{ time: 0, type: "編集", detail: "F1" }], hints: [], files: [],
    };
    audio.send(data);
    assert.match(elements["#log"].textContent, /編集　F1/);
    assert.match(elements["#sources"].textContent, /100%/);
    elements["#pause"].onclick();
    audio.send({ ...data, total: 2 });
    assert.match(elements["#summary"].textContent, /累計 1/);
    elements["#pause"].onclick();
    assert.match(elements["#summary"].textContent, /累計 2/);
    audio.send(tip("line", true));
    assert.deepEqual(spoken, ["音声案内を開始します", tip("line", true)]);
  });
});

test("monitor records metadata, limits history and disposes subscriptions", async () => {
  const { monitor } = require("./monitor");
  const callbacks = new Map();
  const doc = { fileName: "SECRET" };
  const api = new Proxy({ activeTextEditor: { document: doc } }, {
    get(target, name) {
      if (name === "tabGroups") return api;
      if (!name.startsWith("onDid")) return target[name];
      return fn => {
        callbacks.set(name, fn);
        return { dispose: () => callbacks.delete(name) };
      };
    },
  });
  let sent;
  const m = monitor({
    window: api, workspace: api, languages: api, debug: api, tasks: api,
    TextEditorSelectionChangeKind: { Mouse: 1, Keyboard: 2, Command: 3 },
    TextDocumentChangeReason: { Undo: 1, Redo: 2 },
  }, state => sent = JSON.stringify(state));
  assert.equal(callbacks.size, 26);
  for (const kind of [1,2,3,undefined]) {
    callbacks.get("onDidChangeTextEditorSelection")({
      textEditor: api.activeTextEditor, kind,
      selections: [{ start: pos(0,0), end: pos(0,3), isEmpty: false }],
    });
  }
  assert.deepEqual(Object.values(m.state.sources), [1,1,1,1]);
  callbacks.get("onDidChangeActiveTextEditor")({ document: {} });
  assert.equal(m.state.files[0].detail, "F1 → F2");
  for (let i = 0; i < 160; i++) callbacks.get("onDidChangeTextDocument")({
    document: doc, reason: 1, contentChanges: [
      { text: "SECRET", rangeLength: 2, range: { start: pos(4,1) } },
    ],
  });
  assert.equal(m.state.counts.Undo, 160);
  assert.equal(m.state.log.length, 150);
  assert.match(m.state.log[0].detail, /F1 L5  \+6 −2/);
  callbacks.get("onDidEndTerminalShellExecution")({ commandLine: "SECRET", exitCode: 1 });
  await new Promise(resolve => setTimeout(resolve, 240));
  assert.doesNotMatch(sent, /SECRET/);
  assert.match(sent, /終了コード 1/);
  m.dispose();
  assert.equal(callbacks.size, 0);
});
