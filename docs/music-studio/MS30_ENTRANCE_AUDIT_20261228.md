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

## 追加監査（2026-12-28 JST、起点 d3fec2984d343d65f424787d32e48dd672dc0aec）

起点の正式台帳CI [52309682053](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52309682053) は Node 3,148/3,148 成功、失敗0。採譜整理の追加2試験を含む。起点の実Chromium SIGKILL CI [52309682021](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52309682021) は23:08 JST時点で成功。強制終了試験98/98（transcription-first/existingを含む）、persistence 6/6・MIDI atomic 1/1・export 1/1・追加history契約21/21。

| 入口 | 修正前の再現 | 対応 |
|---|---|---|
| saveLyricsAssignment | 確定後の画面失効、再起動、同じ歌詞・音符に再送すると別編集を生成 | 入力の音符ID/音高/時間/読み・保存状態・履歴をpending receiptで照合。異なる次の編集は独立 |
| stepArrangementWav Undo | 確定後再起動すると同じ対象WAVの再試行を拒否 | 明示対象WAV、方向、実バイト、履歴カーソルに相当する状態を照合 |
| stepArrangementWav Redo | 同様に保存された対象の再試行が拒否される | Undoと同じ仕組み。別対象の操作は別編集 |
| materialCaptureAudio | 確定後の画面失効から再起動し、別の歌詞編集を挟んで再送すると同じWAVを重複生成 | 元音声・指定範囲・名前・説明と実WAVをpending receiptに結合。別の名前等の新素材は別ID、同じ入力の連続保存は既存の重複防止仕様を維持。制作履歴にeditId追加 |
| materialCreate | commit後の再起動で同じMIDI素材の新曲が二重作成された | sourceの完全な状態・素材ID・BPM・移調条件・コピーの保存状態をprivate markerで照合。元曲は変更せず、コピーの制作履歴にsource Session/DayのIDを付記 |

`tests/music-special-entrance-recovery.test.js`: 修正前に上記5件の再現試験が失敗、修正後5/5。さらに改変された歌詞の結果署名、改変WAV、同一revisionの改変コピーを拒否する3試験を追加し、計8/8成功（障害注入付きメモリリポジトリ。実Chromiumとは区別）。`scripts/music-special-history.cjs` に5件の実Chromium試験を追加し、確定前/後SIGKILL、再試行、保存内容、Session/Day、履歴およびArchive復元を検査する。編曲Undo/Redoの試験は同一の明示対象IDを再送するAPI経路であり、再起動後の画面上の案内までを認定するものではない。起点のCIは新コミット成功の証拠ではない。

未合格のMS30-A02について、ここに含めていない録音・設定・AI新規等の入口、実ブラウザ結果の一対一照合が残る。台帳と受入条件を変更しない。物理機材・契約を必要とする別の受入項目は未検証。

既存のLong WAV Storageスイートで連続した同一素材保存の重複防止に2件の回帰を検出。既存契約を維持する修正を行い、対象2件の再実行は2/2成功。新しい素材試験は別歌詞編集を挟んだ再試行で起点実装の失敗を再現し、修正後は8/8成功。

## 新規曲・通常複製の保存通知消失（2026-12-28 JST、起点 eda9ffcd271da8d5f18e716ada7fa3333a4b3361）

起点の正式台帳CI [52311765696](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52311765696) は Node 3,156/3,156 合格、失敗0。起点のChromium [52311765677](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52311765677) は本記録時点で実行中。

- AI新規曲、MIDIテスト曲、外部MIDI取り込み、通常新規作成フォーム、通常複製の5入口で、確定後の画面失効、再起動、同じ操作の再試行が二重プロジェクトを生むことを障害注入で再現。
- 修正: 入力、保存済みの新規曲ID、作成履歴、結果ハッシュを同一トランザクションの非公開receiptに結び付ける。外部MIDIは入力実バイトのSHA-256を含む。通常複製は元曲の完全な状態と結合する。確定前失敗は新規曲を残さない。未追認の再試行は同じ保存済み曲を開き、追認後の新規操作では別IDとなる。元曲と既存履歴を変更しない。同一revisionの内容改変を拒否し、履歴receiptを保持して進んだrevisionの編集を上書きしない。
- `tests/music-project-creation-recovery.test.js`: 起点実装の再現5/5失敗、修正後7/7成功（改変結果拒否と後続編集保護の2件を含む）。新規試験・過去の実装入口・複製/取込/音楽編集・キャッシュ整合の関連試験172/172成功。メモリベース障害注入は実IndexedDB/実Chromiumの証明ではない。
- `scripts/music-special-history.cjs`: 5入口に実Chromiumのトランザクション途中と確定直後SIGKILL、同一再試行、別の意図的作成、lost reply、元曲保持、MIDI/Session/Day/履歴/WAVのArchive復元試験を追加。CI成功は別途確認する。

MS30-A02の全保存入口照合・実ブラウザの結果・CI成功がそろうまで台帳110/135（81.48%）を維持する。物理機材項目は認定しない。

## 2026-12-29 JST CI結果・失敗診断

HEAD `7ea1c208b94c1bd381b776234d434be0e265cd44` の16ワークフロー中15成功、実Chromium永続化1失敗。[ソフトウェア台帳 CI 52313581961](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52313581961) は3,163/3,163成功、失敗0。[実Chromium CI 52313582505](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52313582505/job/161790016585) は11分04秒で終了し、永続化・MIDI atomicの各ステップ成功、強制終了復旧のステップ失敗。詳細ログの接続エラーにより個別の失敗ケースは未特定。正式率110/135を維持する。

診断を改善し、最近追加した10試験を先行実行、全試験を後続で実行する（先行試験が成功した場合）。Nodeの失敗exit statusを変えず、巨大なArchive比較の最初の相違点と例外位置を短いログにする。実装も既存の試験条件も変更しない。診断reporterは5万要素の配列の意図的な比較失敗で該当箇所・失敗終了コード1を維持することを確認した。

### JSON読み込みの追加監査（2026-12-29 JST）

診断HEAD `36ceab68a57a306f79bbd531b1b5e2107a317b61` の [52416041146](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52416041146/job/162139747085) で、最近の10個の実Chromium選択試験ステップは成功。全強制終了復旧ステップは記録時点で実行中。旧失敗の個別ケースは未特定で、全CI成功を意味しない。

`importText` （JSONファイルの guarded ingress が呼ぶ入口）について、保存確定後に画面を失い、同じファイルを再送すると、元IDとの衝突を再判定して別の複製を作ってしまうことを再現した。新規の回帰試験1件は修正前に失敗（曲数3、期待値2）。修正は入力内容・保存先ID・確定内容のハッシュを非公開receiptとして同じ書込トランザクションに保存する。旧JSONの制作履歴・Session・Day・候補版を変更せず、再送時には既存の正確な保存先を開く。正常応答後の意図的な次回取り込みは独立コピーとなる。保存先が後から編集されている場合は上書き・二重取り込みをせず、曲一覧で保存済み曲を確認するよう案内する。元からある履歴の完全保持を優先するため、変更されたコピーを元の取り込み結果として自動認定しない。

- 衝突あり/なしのJSON、書込後の応答消失、後続編集保護、画面公開時中断を含む新規作成回復専用12件を成功確認。実機ではなく障害注入試験。
- 実Chromiumの両SIGKILL境界・Archive・lost replyを、JSON衝突あり/なしの2入口に追加。CIでの実行結果は未確認。
- 正式台帳・受入基準は変更しない。

## 2026-12-29 JST 11時台：安全性優先の失敗照合・修正

起点 `89094e43248dfdcca972cc1057fe5924db1713bc` の [台帳CI 52416779337](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52416779337) は3,168/3,168成功。[実Chromium 52416779544](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52416779544/job/162142273133) の重点12/12成功、全強制終了107/110成功・3失敗。詳細ログで失敗を取得した。

- WAV素材の再試行：実バイト・履歴・IDの検査は成功していたが、旧試験の全settings一致は新しい受領確認で削除される非公開receiptと矛盾。対象receiptのID・action・assetIdを先に照合し、対象以外の全settingsが不変であること、確認後もMIDI・WAV・履歴・全IDが不変であること、さらに同一素材再送で重複しないことを追加検査する。
- WAV Undo/Redo：旧試験は保存確定直後に結果が失われた同一操作を拒否すべきと仮定していた。現行の仕様は認証済みWAV・同一操作・正確な未追認receiptの一致で一度だけ成功を追認し、二度目の古い操作は拒否する。両方の状態で音源・カーソル・履歴・ID・他settingsの全比較を維持する。安全条件を削除しない。
- [AI操作CI 52416779352](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52416779352/job/162142272099) は録音素材登録待ちでtimeout。元のCI時に管理処理が競合したかは確定していないが、同意の永続化後・管理receipt追認前に画面状態が公開される競合を決定的に再現した。追認が終わるまで次の画面状態を公開しないように修正。追認失敗なら永続状態を公開し未追認receiptを保持する。モデル・対象作品・用途・撤回の許可判定は変更しない。
- 録音素材登録にも非公開管理receiptを追加、登録済み同一参照の未追認再送だけ回復可能。通常の重複登録拒否、未同意の録音解析拒否を維持する。録音そのもの・外部AI送信は実施しない。
- `tests/music-voice-management-publication.test.js`：同意の先行公開は修正前1件失敗、修正後の専用3/3成功。設定・履歴・MIDI等の手元で取得できた関連259/259成功。実Chromiumの追認保留試験と復旧3件・録音素材試験の再検証はCIで確認する。現時点では全ブラウザ合格を主張しない。

公開リポジトリであることを確認済み。今回の変更は合成テスト用の参照・コード・テスト・監査記録のみ。作品データ・録音・API鍵を追加しない。正式台帳は110/135（81.48%）のまま、実機を含む未受入は変更しない。

### 同意確認中の別画面からの撤回（追加安全性試験）

前の修正HEAD `fae402647bd88c6d1bd205f2838b945afb71ccd2` に対し、同意確定後の応答を待つ間に別の保存主体が同意撤回を書き込む競合を障害注入で再現した。永続設定では許諾false、旧実装のUIではtrueとなることを観測（実音声解析や送信の実行はなし）。同意・素材・解析の確認後に永続設定を再取得し、撤回された最新の許諾を表示する。確認用読み出し失敗時は新たな許可を画面に公開しない。本人同意・用途・作品別の実行時チェックは変更しない。専用試験5/5、取得済み関連261/261成功。実Chromiumに別のストレージ接続からの撤回競合を追加し、許諾・全管理情報・他モデル不変と外部通信なしを確認する試験を組み込んだ。CI実行結果は未確認。

診断HEAD `fae402647bd88c6d1bd205f2838b945afb71ccd2` の [重点実Chromium](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52434244695) は16ケースの重点ステップ成功、全強制終了復旧は実行中。[AI操作CI](https://github.com/puitoybox-cloud/nova-studio/actions/runs/52434244781) の実Chromeはモデル登録後の openAnalysis にてtimeout。今回追加したfixtureが登録クリック直後に保存先を切り替えていたため、登録処理の保存先変更guardと競合し得る構造だった。fixtureの設置を登録前に移し、モデル登録の状態確認を追加した。安全guardは変更しない。最新HEADでの成功は未確認。
