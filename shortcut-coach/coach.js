const http = require("node:http");
const { randomUUID } = require("node:crypto");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function classify(doc, selection) {
  const { start, end } = selection;
  if (selection.isEmpty) return;
  if (start.line === 0 && start.character === 0 &&
      end.isEqual(doc.lineAt(doc.lineCount - 1).range.end)) return "all";
  const line = doc.lineAt(start.line);
  if (start.character === 0 && (end.isEqual(line.range.end) ||
      end.isEqual(line.rangeIncludingLineBreak.end))) return "line";
  if (start.line === end.line && doc.getWordRangeAtPosition(start)?.isEqual(selection))
    return "word";
}

function tip(kind, mac = process.platform === "darwin") {
  const key = mac ? "Command" : "Control";
  return {
    word: ["単語の中にカーソルを置いて", "D"],
    line: ["現在の行を選ぶには", "L"],
    all: ["全体を選ぶには", "A"],
  }[kind].join("、" + key + " プラス ");
}

function practicePrompt(hint) {
  return "VS Codeで同じマウス選択が3回続きました。案内済みの操作「" + hint +
    "」を練習する具体的なコツを日本語で一文60字以内。別のキーや記号、前置きは不要。ツール使用禁止。";
}

function advise(prompt, signal, callback) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "shortcut-coach-"));
  const bin = process.platform === "darwin" && fs.existsSync("/opt/homebrew/bin/codex")
    ? "/opt/homebrew/bin/codex" : "codex";
  execFile(bin, [
    "exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check",
    "--sandbox", "read-only",
    prompt,
  ], { cwd, signal, timeout: 30000 }, (error, stdout) => {
    fs.rmSync(cwd, { recursive: true, force: true });
    if (!signal.aborted) callback(error ? "" : stdout.trim().slice(0, 100));
  });
}

function channel(page, snapshot) {
  const base = "/" + randomUUID();
  const clients = new Set();
  const server = http.createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (req.url === base + "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(page);
    }
    if (req.url !== base + "/events") return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(": ready\n\n");
    if (snapshot) res.write("data: " + JSON.stringify(snapshot()) + "\n\n");
    clients.add(res);
    res.on("close", () => clients.delete(res));
  });
  return {
    open: () => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () =>
        resolve("http://127.0.0.1:" + server.address().port + base + "/"));
    }),
    send(message) {
      for (const res of clients) res.write("data: " + JSON.stringify(message) + "\n\n");
    },
    dispose() {
      for (const res of clients) res.end();
      server.close();
      server.closeAllConnections();
    },
  };
}
module.exports = { classify, tip, advise, channel, practicePrompt };
