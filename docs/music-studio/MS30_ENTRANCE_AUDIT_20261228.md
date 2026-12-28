# MS30-A02 保存入口の確認表（2026-12-28 JST）

対象: 独立 PR #760。照合起点のコミット: `92a669423c39ffa2f746926dc543d1c7e7a853ca`。
正式台帳は 110/135 (81.48%)。**この文書は合格判定ではない。**

## 既存の証拠（上記コミット）

- Workflow [52192343128](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52192343128): Node 3146/3146、正式台帳 110/135。
- Workflow [52192343138](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52192343138): Chromium 保存・強制終了 96/96、別途 persistence 6、MIDI import 1、export 1。
- Workflow [52192343168](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52192343168): checkpoint Node 38/38 および Chromium。
- 起点の CI 全16件成功。以下に新しい変更を含む CI の成功を先取りして記録しない。

## 旧43関数の再照合

旧入口名は `verification/SAVE_ENTRANCE_CONTEXT_20261105.md` の棚卸しに基づく。入口名と公開操作は1対1ではなく、共通保存関数へ移った経路もある。テスト本数は入口の完全網羅数ではない。

| 旧入口（グループ） | 起点で確認できた具体的証拠（部分証拠を含む） | 残る確認 |
|---|---|---|
| versionCommit, loadSettings, persistSettings | checkpoint adopt/undo/redo、設定単独 mode/favorite/visibility/settings/reset、voice/billing管理の両SIGKILL境界 | 各公開操作の入口とSession/Day側の対応、lost reply、異なる次回操作の識別 |
| importScoreVocal, saveLyricsAssignment | score、take replacement、corrected score、Node歌詞割当 | 歌詞単独保存の両境界と独立した再送の証拠 |
| pcmCommit, pcmImportLongFile | pcm-import、recipe、version、Gain/Eq/Spatial/Compressor undo/redo、long version/undo/redo、long audio | 各通常編集とその専用入口の照合 |
| retainReferenceFile, recoverMissingBinary | reference-add/replace、real IndexedDB audio import/reference の通知消失、selected stems | 欠損復旧の独立した入口・原本照合 |
| restoreLongWavArchive, restoreBackup, performAutoBackupCheck | individual archive restore、journal/backup delete、Node自動 full archive/JSON restore | 自動backup生成とJSON/Finder選択・設定復元を含む全経路の確認 |
| vocalRecoverJournal, vocalRecoverEncodedJournal, vocalJournalAction, vocalImportRescue, vocalPCMRecorder, vocalStart, vocalSave | journal and backup deletions、Node rescue import/rollback/破損保持 | 各recover/import/rescueの操作ごとの永続状態、未完了原音、Session/Day/編集ID、追認 |
| vocalEdit, vocalWorkspaceWrite, vocalReplacementApply, vocalCompEdit, vocalCompSave, vocalPublishForMix | take rename/select/undo/redo、profile save/remove、comp add/move/remove/fade/undo/redo、replacement、vocal layers、vocalMix/correction | 編集内容を直接保存する各経路、Comp出力やMix採用、録音保存の証拠対応 |
| saveWorkspace, createMidiTestProject, performMidiExport, saveMidiImport, importExternalSongFile, instrumentProjectCommit, saveMidiEditorSnapshot | MIDI import atomic、Editor.mid、instrument preset、add/replace/register/apply/batch/undo audio or Logic、Node MIDI履歴 | 新規/外部曲/編集画面/楽器登録等の入口の個別対応。音声採譜の後段を今回追加 |
| createAIProject, submitCreate, duplicateProject, importText, saveCurrentProject | real IndexedDB duplication、lost save、finished copy、Node JSON collision import | AI新規、テキスト、通常新規・編集の各入口と再送識別を最終照合 |
| midiRenderForMix, finalSave, finalRecordDelivery, materialCapture, materialImport, materialCreate | render、Mix/Master/各stem/Song.mid/Package.zip/Manifest.json、download request、material capture/import | material create、アレンジWAV、音声素材、完成確定や保存操作ごとの入口照合 |

## 新規に見つかった入口: approveTranscriptionCleanup

通常の実モデル試験 `scripts/music-audio-model-browser.cjs` は整理承認、元音声ハッシュ、生採譜保持を確認する。一方、起点の96件のSIGKILL結果に、この公開保存入口の専用試験が存在しなかった。

- 既存の実装で保存確定後・通知前に画面を失い、再起動して同じ整理指示を送ると、別MIDIトラックと別編集IDが生成された。原本WAVの初回保存と既存参照の両条件で再現した。
- 修正: 保存トランザクションと同時に private pending receipt を保存。原音SHA-256・原本トラック・グリッド・整理後トラック・参照メタデータ・保存済みWAVを照合する。再送は既存トラックを返し、確認済み後の意図的な別操作は別トラックになる。
- `tests/music-transcription-save-recovery.test.js`: 実装修正前は両再現が失敗、修正後 2/2 成功（メモリベースの障害注入。実IndexedDBの試験とは区別）。
- `scripts/music-special-history.cjs`: 原音初回保存と既存原音を再利用する整理操作それぞれで、commit前・後のSIGKILL、再送、履歴ID/Session/Day、Archiveの原WAVのSHA-256とMIDI、次の意図的保存とlost replyを確認するケースを追加。実ChromiumはCIで確認する必要がある。

この表で「確認済み」とするのは記載した証拠のみ。MS30-A02は全公開入口の対応表と未照合入口の証拠がそろうまで未合格を維持し、変更後の全CI成功を確認する。Mac実機必須の正式項目は別管理。
