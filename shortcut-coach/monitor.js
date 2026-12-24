function monitor(v, notify) {
  const { window: w, workspace: ws, debug, tasks, languages } = v;
  const state = {
    log: [], files: [], hints: [], counts: {}, total: 0, prompt: "",
    sources: { マウス: 0, キーボード: 0, コマンド: 0, 不明: 0 },
  };
  const listeners = [];
  const ids = new WeakMap();
  const tops = new WeakMap();
  const positions = new WeakMap();
  let serial = 0, timer;
  function id(doc) {
    if (!ids.has(doc)) ids.set(doc, "F" + ++serial);
    return ids.get(doc);
  }
  function update() {
    timer ??= setTimeout(() => {
      timer = undefined;
      notify(state);
    }, 200);
  }
  function add(list, type, detail, limit = 30) {
    list.unshift({ time: Date.now(), type, detail });
    if (list.length > limit) list.pop();
    update();
  }
  function record(type, detail = "") {
    state.total++;
    state.counts[type] = (state.counts[type] || 0) + 1;
    add(state.log, type, detail, 150);
  }
  function on(owner, name, fn) {
    if (owner[name]) listeners.push(owner[name](fn));
  }
  const K = v.TextEditorSelectionChangeKind;
  on(w, "onDidChangeTextEditorSelection", e => {
    const s = e.selections[0];
    if (!s) return;
    const source = e.kind === K.Mouse ? "マウス" : e.kind === K.Keyboard ? "キーボード" :
      e.kind === K.Command ? "コマンド" : "不明";
    const selected = e.selections.some(x => !x.isEmpty);
    if (selected) state.sources[source]++;
    const type = e.selections.length > 1 ? "複数カーソル" : selected ? "範囲選択" : "カーソル";
    const point = p => "L" + (p.line + 1) + ":" + (p.character + 1);
    const line = (s.active ?? s.end).line;
    const delta = line - (positions.get(e.textEditor) ?? line);
    positions.set(e.textEditor, line);
    const detail = [id(e.textEditor.document), source, point(s.start) +
      (s.isEmpty ? "" : "–" + point(s.end))];
    if (e.selections.length > 1) detail.push("×" + e.selections.length);
    if (delta) detail.push((delta > 0 ? "+" : "") + delta + "行");
    record(type, detail.join(" "));
  });
  on(w, "onDidChangeTextEditorVisibleRanges", e => {
    const top = e.visibleRanges[0]?.start.line;
    if (top === undefined) return;
    const delta = top - (tops.get(e.textEditor) ?? top);
    tops.set(e.textEditor, top);
    record("表示範囲", id(e.textEditor.document) + " L" + (top + 1) +
      (delta ? "  " + (delta > 0 ? "+" : "") + delta + "行" : ""));
  });
  let current;
  function focus(editor) {
    if (!editor) return;
    const next = id(editor.document);
    if (next === current) return;
    const detail = current ? current + " → " + next : next;
    add(state.files, current ? "移動" : "開始", detail);
    if (current) record("文書切替", detail);
    current = next;
  }
  focus(w.activeTextEditor);
  on(w, "onDidChangeActiveTextEditor", focus);
  on(w, "onDidChangeVisibleTextEditors", editors => record("表示エディタ", editors.length + "件"));
  on(w, "onDidChangeWindowState", e => record("ウィンドウ", e.focused ? "復帰" : "離脱"));
  for (const [name, label] of [["onDidChangeTabs", "タブ"], ["onDidChangeTabGroups", "グループ"]])
    on(w.tabGroups, name, e => record(label, "開 " + e.opened.length + " 閉 " + e.closed.length + " 変更 " + e.changed.length));

  on(ws, "onDidChangeTextDocument", e => {
    const changes = e.contentChanges;
    if (!changes.length) return;
    const reason = v.TextDocumentChangeReason;
    const type = e.reason === reason.Undo ? "Undo" : e.reason === reason.Redo ? "Redo" : "編集";
    let plus = 0, minus = 0;
    for (const c of changes) {
      plus += c.text.length;
      minus += c.rangeLength;
    }
    record(type, id(e.document) + " L" + (changes[0].range.start.line + 1) +
      "  +" + plus + " −" + minus + "  " + changes.length + "箇所");
  });
  for (const [action, label] of [["Open", "読込"], ["Close", "解放"], ["Save", "保存"]])
    on(ws, "onDid" + action + "TextDocument", doc => record(label, id(doc)));
  for (const [action, label] of [["Create", "作成"], ["Delete", "削除"], ["Rename", "名前変更"]])
    on(ws, "onDid" + action + "Files", e => record(label, e.files.length + "件"));
  on(languages, "onDidChangeDiagnostics", e => {
    let errors = 0, warnings = 0;
    for (const uri of e.uris) {
      for (const d of languages.getDiagnostics(uri)) {
        if (d.severity === v.DiagnosticSeverity.Error) errors++;
        if (d.severity === v.DiagnosticSeverity.Warning) warnings++;
      }
    }
    record("診断更新", "対象 " + e.uris.length + "件  エラー " + errors + " 警告 " + warnings);
  });
  on(debug, "onDidChangeBreakpoints", e => record("ブレークポイント",
    "追加 " + e.added.length + " 削除 " + e.removed.length + " 変更 " + e.changed.length));
  for (const [owner, name, type] of [
    [debug, "onDidStartDebugSession", "デバッグ開始"],
    [debug, "onDidTerminateDebugSession", "デバッグ終了"],
    [tasks, "onDidStartTask", "タスク開始"],
    [tasks, "onDidEndTask", "タスク終了"],
    [w, "onDidChangeActiveTerminal", "アクティブ端末変更"],
    [w, "onDidOpenTerminal", "端末開始"],
    [w, "onDidCloseTerminal", "端末終了"],
    [w, "onDidStartTerminalShellExecution", "コマンド開始"],
  ]) on(owner, name, () => record(type));
  const exit = type => e => record(type, "終了コード " + (e.exitCode ?? "不明"));
  on(tasks, "onDidEndTaskProcess", exit("プロセス終了"));
  on(w, "onDidEndTerminalShellExecution", exit("コマンド終了"));
  state.subscriptions = listeners.length;
  return {
    state,
    hint(type, text) { add(state.hints, type, text); },
    request(text) { state.prompt = text; update(); },
    dispose() {
      clearTimeout(timer);
      for (const item of listeners) item.dispose();
    },
  };
}
module.exports = { monitor };
