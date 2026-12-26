# Linux の仮想化と環境構築の自動化

リポジトリ直下から macOS で `open infrastructure-lab/index.html` を実行すると、ブラウザに全10章の目次が表示されます。ほかのOSでは [index.html](index.html) をブラウザで開いてください。本文はオフラインでも読めます。

実験はインターネットに接続した Mac と Homebrew、Lima 上の Ubuntu 24.04 を想定しています。Linux がなければ第2章の 2-1 で VM を作ってから第1章に戻ります。

- 第1〜2章でプロセスと仮想マシンを観察します。
- 第3〜4章で初期設定と Ansible による修復を試します。
- 第5〜7章で名前空間、C++ による実装、コンテナの実行方式を比べます。
- 第8〜9章で OpenTofu と Nix を使います。
- 第10章で新しい VM に環境を再構築します。

第6章のコードを保存したら、lab-c の `~/minibox` で `sh check.sh` を実行します。子の PID とホスト名、外側のホスト名、終了値が期待どおりなら `PASS` が表示されます。第10章では Mac の `~/infra-course` で教材に沿って `./lab create`、続いて `./lab verify` を実行し、どちらも最後に `REBUILD_OK` が出ることを確認します。

## 教材の編集と配布

- [index.html](index.html) に全章の目次があります。
- [chapters](chapters/) に各章の本文があります。章の追加や並べ替えの際は、目次と前後の章へのリンクも更新してください。
- [style.css](assets/style.css) で共通の見た目を、[copy.js](assets/copy.js) でコードのコピー操作を管理します。

ローカルで読む場合は、`infrastructure-lab` フォルダごと移動してください。Web サーバーやビルドは不要です。
