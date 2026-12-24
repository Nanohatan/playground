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

const { monitor } = require("./monitor");
const monitorDoc = { fileName: "SECRET" };
const editor = { document: monitorDoc };
const other = { document: {} };
const tabs = { opened: [{}], closed: [], changed: [{}, {}] };
const uris = [{}, {}];
const events = [
  ["window", "onDidChangeTextEditorSelection", {
    textEditor: editor, kind: 2,
    selections: [{ start: pos(1, 2), end: pos(1, 5), isEmpty: false }],
  }, "範囲選択", "F1 マウス L2:3–L2:6"],
  ["window", "onDidChangeTextEditorVisibleRanges", {
    textEditor: editor, visibleRanges: [{ start: pos(12, 0) }],
  }, "表示範囲", "F1 L13"],
  ["window", "onDidChangeActiveTextEditor", other, "文書切替", "F1 → F2"],
  ["window", "onDidChangeVisibleTextEditors", [editor, other], "表示エディタ", "2件"],
  ["window", "onDidChangeWindowState", { focused: false }, "ウィンドウ", "離脱"],
  ["window.tabGroups", "onDidChangeTabs", tabs, "タブ", "開 1 閉 0 変更 2"],
  ["window.tabGroups", "onDidChangeTabGroups", tabs, "グループ", "開 1 閉 0 変更 2"],
  ["workspace", "onDidChangeTextDocument", {
    document: monitorDoc, contentChanges: [
      { text: "abc", rangeLength: 1, range: { start: pos(3, 1) } },
      { text: "🌙", rangeLength: 2, range: { start: pos(1, 0) } },
    ],
  }, "編集", "F1 L4  +5 −3  2箇所"],
  ["workspace", "onDidOpenTextDocument", other.document, "読込", "F2"],
  ["workspace", "onDidCloseTextDocument", monitorDoc, "解放", "F1"],
  ["workspace", "onDidSaveTextDocument", monitorDoc, "保存", "F1"],
  ["workspace", "onDidCreateFiles", { files: uris }, "作成", "2件"],
  ["workspace", "onDidDeleteFiles", { files: uris }, "削除", "2件"],
  ["workspace", "onDidRenameFiles", { files: [{ oldUri: uris[0], newUri: uris[1] }] }, "名前変更", "1件"],
  ["languages", "onDidChangeDiagnostics", { uris }, "診断更新", "対象 2件  エラー 1 警告 2"],
  ["debug", "onDidChangeBreakpoints", { added: [], removed: [{}], changed: [{}, {}] },
    "ブレークポイント", "追加 0 削除 1 変更 2"],
  ["debug", "onDidStartDebugSession", {}, "デバッグ開始"],
  ["debug", "onDidTerminateDebugSession", {}, "デバッグ終了"],
  ["tasks", "onDidStartTask", {}, "タスク開始"],
  ["tasks", "onDidEndTask", {}, "タスク終了"],
  ["tasks", "onDidEndTaskProcess", { exitCode: 0 }, "プロセス終了", "終了コード 0"],
  ["window", "onDidChangeActiveTerminal", undefined, "アクティブ端末変更"],
  ["window", "onDidOpenTerminal", {}, "端末開始"],
  ["window", "onDidCloseTerminal", {}, "端末終了"],
  ["window", "onDidStartTerminalShellExecution", { execution: { commandLine: "SECRET" } }, "コマンド開始"],
  ["window", "onDidEndTerminalShellExecution", { exitCode: undefined }, "コマンド終了", "終了コード 不明"],
];

function setupMonitor(notify = () => {}) {
  const callbacks = new Map();
  const api = {
    window: { activeTextEditor: editor, tabGroups: {} },
    workspace: {}, debug: {}, tasks: {},
    languages: {
      getDiagnostics(uri) {
        if (uri === uris[0]) return [{ severity: 0 }, { severity: 1 }];
        assert.equal(uri, uris[1]);
        return [{ severity: 1 }, { severity: 2 }];
      },
    },
    DiagnosticSeverity: { Error: 0, Warning: 1 },
    TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: 3 },
    TextDocumentChangeReason: { Undo: 1, Redo: 2 },
  };
  for (const [scope, name] of events) {
    const owner = scope.split(".").reduce((obj, key) => obj[key], api);
    owner[name] = fn => {
      assert.ok(!callbacks.has(name), "二重購読 " + name);
      callbacks.set(name, fn);
      return { dispose: () => callbacks.delete(name) };
    };
  }
  return { callbacks, m: monitor(api, notify) };
}

for (const [scope, name, payload, type, detail = ""] of events) {
  test(scope + "." + name, t => {
    const { callbacks, m } = setupMonitor();
    t.after(() => m.dispose());
    assert.ok(callbacks.has(name), "未購読 " + name);
    callbacks.get(name)(payload);
    assert.equal(m.state.total, 1);
    assert.deepEqual(m.state.counts, { [type]: 1 });
    assert.equal(m.state.log.length, 1);
    const row = m.state.log[0];
    assert.deepEqual({ type: row.type, detail: row.detail }, { type, detail });
  });
}

test("monitor records metadata, limits history and disposes subscriptions", async () => {
  let sent;
  const { callbacks, m } = setupMonitor(state => sent = JSON.stringify(state));
  assert.equal(callbacks.size, 26);
  for (const kind of [1,2,3,undefined]) {
    callbacks.get("onDidChangeTextEditorSelection")({
      textEditor: editor, kind,
      selections: [{ start: pos(0,0), end: pos(0,3), isEmpty: false }],
    });
  }
  assert.deepEqual(Object.values(m.state.sources), [1,1,1,1]);
  callbacks.get("onDidChangeActiveTextEditor")({ document: {} });
  assert.equal(m.state.files[0].detail, "F1 → F2");
  for (let i = 0; i < 160; i++) callbacks.get("onDidChangeTextDocument")({
    document: monitorDoc, reason: 1, contentChanges: [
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
