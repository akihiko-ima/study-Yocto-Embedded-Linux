# Web Serial Terminal

ブラウザ上で動く UART シリアルターミナルです（Tera Term / minicom 相当）。
Web Serial API を使うため、Chrome / Edge などの Chromium 系ブラウザで、HTTPS または `localhost` から開いてください。

## 使い方

1. 左サイドバーの「ポートを追加…」でデバイスを許可（一度許可したポートは次回以降一覧に表示されます）
2. ボーレート・データビット・パリティ・ストップビット・フロー制御を選択
3. 「接続」を押すと右側のターミナルで送受信できます

- Enter キーで送る改行コード（CR / LF / CRLF）とローカルエコーを切り替え可能
- 接続中は DTR / RTS を手動で操作可能（ESP32 などのリセットに利用）
- `Ctrl+Shift+C` / `Ctrl+Shift+V` でコピー / 貼り付け（`Ctrl+C` はデバイスへ ^C を送信）
- ツールバーから受信ログを保存 / 画面クリア
- 設定は localStorage に保存されます

## ファイル転送 (ZMODEM)

デバイス側に `rz` / `sz`（Yocto では `lrzsz` パッケージ）が必要です。

- **PC → デバイス**: シェルのプロンプトが出ている状態で、ツールバーの「ファイルを送信」を押すか、ターミナルにファイルをドロップします。
  `rz` が自動で実行され、カレントディレクトリに保存されます（同名のファイルがある場合は上書きせずスキップします）
- **デバイス → PC**: ターミナルで `sz ファイル名` を実行すると、自動でダウンロードされます

注意点:

- 転送中はキー入力をデバイスに送りません。中止するときは「キャンセル」を押してください
- 115200 bps では最大約 11 KB/秒です（1 MB で約 1 分半）。大きなファイルは Wi-Fi 経由の `scp` を使ってください
- 使用している zmodem.js は再送に対応していないため、データ化けを検出すると転送を失敗として中止します。もう一度転送してください
- カーネルログが同じ UART に出力されると受信データが壊れます。失敗する場合は、事前にデバイスで `dmesg -n 1` を実行してください

## 開発

```sh
npm install
npm run dev     # 開発サーバー (http://localhost:5173)
npm run build   # dist/index.html に単一 HTML として出力
```

`vite-plugin-singlefile` により JS/CSS がすべて `dist/index.html` に埋め込まれるので、
そのファイルだけを配布・設置すれば動作します。

## 技術スタック

React 19 / Vite / Tailwind CSS v4 / shadcn/ui / @xterm/xterm + @xterm/addon-fit / zmodem.js / vite-plugin-singlefile
