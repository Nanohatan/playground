const { monitor } = require("./monitor");
const vscode = require("vscode");
const fs = require("node:fs");
const path = require("node:path");
const { classify, tip, advise, channel, practicePrompt } = require("./coach");

function activate(context) {
  const { window, commands, TextEditorSelectionChangeKind: Kind } = vscode;
  let session;
  function stop() {
    session?.dispose();
    session = undefined;
  }

  async function start() {
    stop();
    const audio = channel(fs.readFileSync(path.join(__dirname, "voice.html")), () => tracker.state);
    const tracker = monitor(vscode, state => audio.send(state));
    const status = window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    status.command = "coach.stop";
    status.tooltip = "クリックで停止。標準のキー割り当てを案内します";
    let timer, pending, previous, count = 0, last = 0;
    function show(message, source = "標準キー") {
      tracker.hint(source, message);
      status.text = "$(unmute) " + message;
      audio.send(message);
    }
    const listener = window.onDidChangeTextEditorSelection((event) => {
      clearTimeout(timer);
      if (event.kind !== Kind.Mouse || event.selections.length !== 1 ||
          event.textEditor !== window.activeTextEditor) return;
      const editor = event.textEditor;
      const selection = event.selections[0];
      timer = setTimeout(() => {
        if (window.activeTextEditor !== editor || !editor.selection.isEqual(selection)) return;
        const kind = classify(editor.document, selection);
        if (!kind) return;
        const now = Date.now();
        const repeat = previous === kind;
        count = repeat ? count + 1 : 1;
        previous = kind;
        const hint = tip(kind);
        if (!repeat || now - last > 10000 || count === 3) {
          pending?.abort();
          show(hint);
          last = now;
        }
        if (count === 3) {
          pending = new AbortController();
          const prompt = practicePrompt(hint);
          tracker.request(prompt);
          advise(prompt, pending.signal, (message) => {
            if (message) show(message, "Codex");
            else {
              tracker.hint("Codex", "応答を取得できませんでした");
              status.text = "$(warning) Codex 利用不可 | " + hint;
            }
          });
        }
      }, 350);
    });
    session = { dispose() {
      clearTimeout(timer);
      pending?.abort();
      listener.dispose();
      tracker.dispose();
      status.dispose();
      audio.dispose();
    }};
    status.text = "$(unmute) Shortcut Coach";
    status.show();
    const current = session;
    try {
      const url = await audio.open();
      if (session === current && !await vscode.env.openExternal(vscode.Uri.parse(url)))
        throw new Error("ブラウザを開けませんでした");
    } catch (error) {
      if (session === current) {
        stop();
        window.showErrorMessage(error.message);
      }
    }
  }
  context.subscriptions.push(commands.registerCommand("coach.start", start),
    commands.registerCommand("coach.stop", stop), { dispose: stop });
}
module.exports = { activate };
