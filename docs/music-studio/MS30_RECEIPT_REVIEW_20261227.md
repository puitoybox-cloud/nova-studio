# MS30-A02 完成版コピーの保存記録保持（2026-12-27 JST）

起点: Draft PR #759 / `b0860be65f151f4b0332974cfe9f49169b7e6e02`。正式受入 110/135（81.48%）、MS30-A02 は open のまま。既存の受入条件・分母・台帳は変更しない。

## 発見した不具合と修正

完成版からの編集用コピーは、現在の制作台帳（Checkpoint、Session、日次など）を引き継ぐが、`specialSaveReceipts` は完成版作成時のスナップショットから引き継いでいた。スナップショット確定後に作られる完成版自身のreceiptと、以後の制作記録が欠落する。新規回帰試験で修正前に再現した（期待4件、実際1件）。

コピーには現行の台帳に対応するsource receiptをID・日時・由来を保持して複製し、新規のfork receiptを追加する。既存の512件上限・スナップショット内容・ソース曲・保存形式は維持する。元曲の音源や編集中のスナップショットを書き換えない。ローダーと独立画面のキャッシュキーを整合させた。

## この環境で確認した範囲

Node.js v24.24.0で次の試験が成功（計178件、0失敗）。

```sh
node --test tests/music-production-history-*.test.js tests/music-song-checkpoints.test.js tests/music-special-save-receipts.test.js tests/music-settings-recovery.test.js tests/music-studio-home.test.js tests/music-studio-ipad-touch.test.js tests/music-studio-external-song-import.test.js
# 132 pass
node --test tests/music-studio-disposable-durable-recovery.test.js
# 46 pass
```

- 新規試験では完成版・日次・Session終了のreceipt全ID、元曲不変、再読込、JSONバックアップ復元を照合。
- 既存のChromium強制終了試験を拡張し、WAVバイトのSHA-256、確定前/後の中断、同じコピーへの再試行、確認後の意図的な別コピー、完全Archive復元の音声・receipt・Session・日次・復元元IDを検査する。
- **追加Chromium試験は未実行判定**: ローカルのChromium起動スクリプトは存在したが本体 `/usr/lib/chromium/chromium` とPlaywrightブラウザーが存在しなかった。CIの実Chromiumで再検証が必要。CIの新しい実行、Intel Mac/iPad、Logic Pro、iCloud、SSDの実機検証は未実施。

MS30-A02を閉じるには上記のCI合格だけでなく、全特殊保存経路の正常、中断、不確定commit、再試行、音源と制作履歴の照合を改めて監査する。正式合格数は増やさない。
