# Macなし開発・受入台帳 v1

確認日：2026-12-29 JST。基準：[PR #607](https://github.com/puitoybox-cloud/nova-studio/pull/607)、HEAD `376a26419f7c7dfd18deb5ec9a5b2eac4effbfa9`。

30機能の初版受入台帳。verifiedは記載した狭い自動受入だけ。openは未実装と証拠未照合を含む。全体実装量の割合ではない。追加要件発見時はIDを追記し分母変更を履歴化する。旧マスターのA完成等級とは別分類。

A：総数 **135**、証拠付き完了 **112**、残数 **23**、受入確認率 **82.96%**。B：30。C：18。

この数字は初版台帳の受入確認率であり、製品の実装量・30機能の最終完成率ではない。既存コードにあるが全受入を照合していない項目もopenに残す。C依存の実装作業はAから除外せずdependsOnで保持する。B/Cを完了に読み替えない。追加発見時は既存IDを変えず追記し、分母の変更理由を記録する。

完了優先順とPR #679時点の未完了65項目の残条件は[正式受入の見直し（2026-11-26 JST）](PRODUCTION_ACCEPTANCE_TRIAGE_20261126.md)を参照。

更新手順：production入口と保存/失敗/取消/再開を確認→具体的受入testを実行→source hashと実行結果を証拠JSONに記録→要件ごとにverifiedへ変更→本CLIを実行。テスト数をそのまま機能数に換算しない。

| No. | A総数 | 完了 | 残数 | B | C |
|---|---:|---:|---:|---:|---:|
| 1 | 5 | 5 | 0 | 1 | 0 |
| 2 | 3 | 3 | 0 | 1 | 0 |
| 3 | 5 | 5 | 0 | 1 | 1 |
| 4 | 5 | 3 | 2 | 1 | 1 |
| 5 | 4 | 4 | 0 | 1 | 1 |
| 6 | 4 | 4 | 0 | 1 | 0 |
| 7 | 6 | 6 | 0 | 1 | 1 |
| 8 | 5 | 5 | 0 | 1 | 1 |
| 9 | 4 | 4 | 0 | 1 | 1 |
| 10 | 8 | 3 | 5 | 1 | 1 |
| 11 | 3 | 3 | 0 | 1 | 1 |
| 12 | 4 | 4 | 0 | 1 | 0 |
| 13 | 4 | 4 | 0 | 1 | 0 |
| 14 | 5 | 4 | 1 | 1 | 1 |
| 15 | 4 | 4 | 0 | 1 | 0 |
| 16 | 3 | 1 | 2 | 1 | 1 |
| 17 | 4 | 3 | 1 | 1 | 1 |
| 18 | 5 | 5 | 0 | 1 | 0 |
| 19 | 4 | 4 | 0 | 1 | 0 |
| 20 | 3 | 1 | 2 | 1 | 1 |
| 21 | 4 | 4 | 0 | 1 | 1 |
| 22 | 4 | 3 | 1 | 1 | 0 |
| 23 | 8 | 7 | 1 | 1 | 1 |
| 24 | 4 | 4 | 0 | 1 | 0 |
| 25 | 5 | 4 | 1 | 1 | 1 |
| 26 | 5 | 1 | 4 | 1 | 1 |
| 27 | 5 | 3 | 2 | 1 | 1 |
| 28 | 4 | 4 | 0 | 1 | 0 |
| 29 | 4 | 4 | 0 | 1 | 1 |
| 30 | 4 | 3 | 1 | 1 | 0 |

| ID | 分類 | 受入要件 | 状態 | 根拠/依存 |
|---|---|---|---|---|
| MS01-A01 | A | normalizes existing MIDI without dropping metadata or note extensions | verified | [tests/music-studio-editor.test.js](../../tests/music-studio-editor.test.js) — `normalizes existing MIDI without dropping metadata or note extensions` |
| MS01-A02 | A | 全旋律Trackとcore Bassを含む移調 | verified | [tests/music-studio-whole-song-transpose.test.js](../../tests/music-studio-whole-song-transpose.test.js) — `whole-song transpose changes all melodic tracks together and includes core bass and excludes drums`; [tests/music-studio-song-transpose-storage.test.js](../../tests/music-studio-song-transpose-storage.test.js) — `whole-song key chords bass save reopen backup and undo persist as one transaction` |
| MS01-A03 | A | 曲Key変更の同期 | verified | [tests/music-studio-whole-song-transpose.test.js](../../tests/music-studio-whole-song-transpose.test.js) — `whole-song transpose synchronizes project minor key, slash chords and MIDI modulation with exact undo`; [tests/music-studio-song-transpose-storage.test.js](../../tests/music-studio-song-transpose-storage.test.js) — `whole-song key chords bass save reopen backup and undo persist as one transaction` |
| MS01-A04 | A | コード進行移調の同期 | verified | [tests/music-studio-whole-song-transpose.test.js](../../tests/music-studio-whole-song-transpose.test.js) — `whole-song transpose synchronizes project minor key, slash chords and MIDI modulation with exact undo`; [tests/music-studio-song-transpose-storage.test.js](../../tests/music-studio-song-transpose-storage.test.js) — `whole-song save failure and concurrent harmony edits preserve source and pending transaction` |
| MS01-A05 | A | 移調時の範囲保護と一括Undo | verified | [tests/music-studio-whole-song-transpose.test.js](../../tests/music-studio-whole-song-transpose.test.js) — `whole-song transpose rejects fixed notes, core bass overflow, invalid chords and stale metadata without partial mutation`; [tests/music-studio-whole-song-transpose.test.js](../../tests/music-studio-whole-song-transpose.test.js) — `whole-song apply refuses modified candidate metadata and MIDI before creating history`; [tests/music-studio-song-transpose-storage.test.js](../../tests/music-studio-song-transpose-storage.test.js) — `whole-song coordinated measure locks reject transpose before metadata or notes change`; [tests/music-studio-song-transpose-storage.test.js](../../tests/music-studio-song-transpose-storage.test.js) — `whole-song key chords bass save reopen backup and undo persist as one transaction` |
| MS01-B01 | B | Piano Rollと全Trackの物理操作 | open | 未確認 |
| MS02-A01 | A | unsupported Web MIDI environment is reported without throwing | verified | [tests/music-studio-midi-input.test.js](../../tests/music-studio-midi-input.test.js) — `unsupported Web MIDI environment is reported without throwing` |
| MS02-A02 | A | 切断と再接続の自動状態遷移 | verified | [tests/music-studio-logic-pro.test.js](../../tests/music-studio-logic-pro.test.js) — `disconnect cancels pending audio unlock and reconnect permits recording`; [tests/music-studio-logic-pro.test.js](../../tests/music-studio-logic-pro.test.js) — `quota failure after disconnect retains exact Track notes for retry and reopen`; [tests/music-studio-logic-pro.test.js](../../tests/music-studio-logic-pro.test.js) — `superseded MIDI access and saved old state callback cannot replace current input` |
| MS02-A03 | A | テンポ拍子変化録音の再保存往復 | verified | [tests/music-studio-midi-variable-roundtrip.test.js](../../tests/music-studio-midi-variable-roundtrip.test.js) — `variable tempo and meter live MIDI recording survives save reopen JSON Backup and SMF roundtrip` |
| MS02-B01 | B | Keystation権限・再接続・入力遅延 | open | 未確認 |
| MS03-A01 | A | explicit key changes select key and scale family at their exact tick | verified | [tests/music-studio-structure-info.test.js](../../tests/music-studio-structure-info.test.js) — `explicit key changes select key and scale family at their exact tick` |
| MS03-A02 | A | 音声BPM解析 | verified | [scripts/music-wav-tempo-browser.cjs](../../scripts/music-wav-tempo-browser.cjs) — `WAV tempo candidates include known musical pulse without changing project tempo` |
| MS03-A03 | A | 音声KeyとScale解析 | verified | [scripts/music-wav-key-browser.cjs](../../scripts/music-wav-key-browser.cjs) — `WAV key candidates include labeled major and minor and leave project and audio intact` |
| MS03-A04 | A | 音声拍子解析 | verified | [scripts/music-wav-tempo-browser.cjs](../../scripts/music-wav-tempo-browser.cjs) — `A consistent triple or quadruple accent yields a meter candidate without altering MIDI`; [scripts/music-wav-tempo-browser.cjs](../../scripts/music-wav-tempo-browser.cjs) — `Approximate meter transitions and sustained section contrast are visible without changing the stored project`; [scripts/music-wav-tempo-browser.cjs](../../scripts/music-wav-tempo-browser.cjs) — `Approved meter and section corrections survive Undo Redo and reopen` |
| MS03-A05 | A | 音声セクション解析 | verified | [scripts/music-wav-tempo-browser.cjs](../../scripts/music-wav-tempo-browser.cjs) — `Approximate meter transitions and sustained section contrast are visible without changing the stored project`; [scripts/music-wav-tempo-browser.cjs](../../scripts/music-wav-tempo-browser.cjs) — `Approved meter and section corrections survive Undo Redo and reopen` |
| MS03-B01 | B | 解析結果の実曲受入 | open | 未確認 |
| MS03-C01 | C | 音声解析方式と品質閾値 | open | 未確認 |
| MS04-A01 | A | hosted editor never dispatches model requests; local host must be explicit | verified | [tests/music-studio-local-model.test.js](../../tests/music-studio-local-model.test.js) — `hosted editor never dispatches model requests; local host must be explicit` |
| MS04-A02 | A | 文章と歌詞からBPMとKeyを提案 | open | MS04-C01 |
| MS04-A03 | A | 文章と歌詞からコードとメロディを生成 | open | MS04-C01 |
| MS04-A04 | A | 構成と編成を生成 | verified | [scripts/music-full-song-composition-browser.cjs](../../scripts/music-full-song-composition-browser.cjs) — `section and instrumentation generation` |
| MS04-A05 | A | 生成物をPreviewから新曲保存へ統合 | verified | [scripts/music-full-song-composition-browser.cjs](../../scripts/music-full-song-composition-browser.cjs) — `preview, approval, new-project save, restart and archive restore` |
| MS04-B01 | B | 新曲の音楽品質聴取 | open | 未確認 |
| MS04-C01 | C | 文章理解・作曲モデルとライセンス・品質基準 | open | 未確認 |
| MS05-A01 | A | workspace is optional serializable state and does not mutate the project | verified | [tests/music-studio-ai-workflow.test.js](../../tests/music-studio-ai-workflow.test.js) — `workspace is optional serializable state and does not mutate the project` |
| MS05-A02 | A | 複数依頼の計画と機能呼出し | verified | [scripts/music-production-sequence-browser.cjs](../../scripts/music-production-sequence-browser.cjs) — `Six Japanese production sequences preserve project order and scope through approval, restart and Archive recovery` |
| MS05-A03 | A | 会話文脈を維持した次工程案内 | verified | [scripts/music-production-guide-browser.cjs](../../scripts/music-production-guide-browser.cjs) — `Japanese follow-up guidance retains only the approved project, track and measure scope across complete browser restart` |
| MS05-A04 | A | 完成経路までの日本語オーケストレーション | verified | [scripts/music-complete-song-browser.js](../../scripts/music-complete-song-browser.js) — `Japanese assistant guides new vocal and instrumental projects through approved production, Master WAV delivery, browser restart and Archive restore` |
| MS05-B01 | B | 実制作会話フローの利用受入 | open | 未確認 |
| MS05-C01 | C | 会話理解モデルと実行権限契約 | open | 未確認 |
| MS06-A01 | A | Lyrics Family metadata Plan narrows anchors and shares one adoption Undo without changing source lines | verified | [tests/music-studio-ai-family-apply.test.js](../../tests/music-studio-ai-family-apply.test.js) — `Lyrics Family metadata Plan narrows anchors and shares one adoption Undo without changing source lines` |
| MS06-A02 | A | 音声の特定変更Undoと競合拒否 | verified | [scripts/music-song-checkpoints-browser.js](../../scripts/music-song-checkpoints-browser.js) — `report.targetedUndoRestart` |
| MS06-A03 | A | 歌詞の特定変更Undoと競合拒否 | verified | [scripts/music-song-checkpoints-browser.js](../../scripts/music-song-checkpoints-browser.js) — `report.targetedUndo` |
| MS06-A04 | A | 領域横断変更の永続再開 | verified | [scripts/music-song-checkpoints-browser.js](../../scripts/music-song-checkpoints-browser.js) — `report.crossDomainUndo` |
| MS06-B01 | B | Preview・採用・Undoの実操作 | open | 未確認 |
| MS07-A01 | A | full-song preview/listen/partial instrument adoption preserves source and other bars; single undo/redo exact | verified | [tests/music-studio-whole-song.test.js](../../tests/music-studio-whole-song.test.js) — `full-song preview/listen/partial instrument adoption preserves source and other bars; single undo/redo exact` |
| MS07-A02 | A | 続きと2番の実生成 | verified | [scripts/music-melody-sections-browser.cjs](../../scripts/music-melody-sections-browser.cjs) — `'continuation',8,null],['verse2',4,2]` |
| MS07-A03 | A | ラスサビとIntroの実生成 | verified | [scripts/music-melody-sections-browser.cjs](../../scripts/music-melody-sections-browser.cjs) — `'final-chorus',6,3],['intro',1,2]` |
| MS07-A04 | A | InterludeとOutroの実生成 | verified | [scripts/music-melody-sections-browser.cjs](../../scripts/music-melody-sections-browser.cjs) — `'interlude',5,3],['outro',7,6]` |
| MS07-A05 | A | 時間指定生成 | verified | [scripts/music-local-real-browser.js](../../scripts/music-local-real-browser.js) — `seconds replacement crossed the operation boundary` |
| MS07-A06 | A | 部分再生成と固定範囲保護 | verified | [scripts/music-local-real-browser.js](../../scripts/music-local-real-browser.js) — `protected empty range must block inference` |
| MS07-B01 | B | 各Sectionの音楽品質聴取 | open | 未確認 |
| MS07-C01 | C | 生成モデルとSection配置方針 | open | 未確認 |
| MS08-A01 | A | Arrangement exact changing-meter entry is an anchor and leaves source MIDI and workspace unchanged | verified | [tests/music-studio-ai-arrangement-entry.test.js](../../tests/music-studio-ai-arrangement-entry.test.js) — `Arrangement exact changing-meter entry is an anchor and leaves source MIDI and workspace unchanged` |
| MS08-A02 | A | 複数Sectionアレンジの実生成 | verified | [scripts/music-arrangement-wav-browser.cjs](../../scripts/music-arrangement-wav-browser.cjs) — `Real model verse and chorus WAV replacement modifies both selected sections while preserving locked and out-of-range PCM` |
| MS08-A03 | A | 単一Track再生成 | verified | [scripts/music-arrangement-wav-browser.cjs](../../scripts/music-arrangement-wav-browser.cjs) — `Single track real model WAV comparison and approved addition or replacement with persistent Undo/Redo and exact PCM restoration` |
| MS08-A04 | A | 複数Track再生成 | verified | [scripts/music-arrangement-wav-browser.cjs](../../scripts/music-arrangement-wav-browser.cjs) — `Real model WAV orchestration of piano and bass with locked interval and unchanged melody, comparison, Undo/Redo and exact archive recovery` |
| MS08-A05 | A | メロディ固定と範囲固定の保存往復 | verified | [scripts/music-harmony-follow-browser.cjs](../../scripts/music-harmony-follow-browser.cjs) — `melody and range locks both survive arrangement` |
| MS08-B01 | B | 音色と演奏表現の聴取 | open | 未確認 |
| MS08-C01 | C | Destinationと音源生成モデルの契約 | open | 未確認 |
| MS09-A01 | A | MIDI harmonic analysis weights sounding durations, excludes drums, preserves source and exposes silence | verified | [tests/music-studio-ai-composition.test.js](../../tests/music-studio-ai-composition.test.js) — `MIDI harmonic analysis weights sounding durations, excludes drums, preserves source and exposes silence` |
| MS09-A02 | A | 実音声のコード解析 | verified | [scripts/music-wav-harmony-browser.cjs](../../scripts/music-wav-harmony-browser.cjs) — `corrected WAV harmony survives Chromium restart` |
| MS09-A03 | A | コード追従補正 | verified | [scripts/music-harmony-follow-browser.cjs](../../scripts/music-harmony-follow-browser.cjs) — `chord-follow correction survives Chromium restart` |
| MS09-A04 | A | 別Voicing候補生成と採用保存 | verified | [scripts/music-harmony-follow-browser.cjs](../../scripts/music-harmony-follow-browser.cjs) — `voicings must differ` |
| MS09-B01 | B | 解析と別案の音楽的妥当性聴取 | open | 未確認 |
| MS09-C01 | C | 実音声コード解析モデルと品質基準 | open | 未確認 |
| MS10-A01 | A | Explicit reading assigns exact chronological note IDs, melisma and real timing without MIDI mutation | verified | [tests/music-studio-lyrics-note-assignment.test.js](../../tests/music-studio-lyrics-note-assignment.test.js) — `Explicit reading assigns exact chronological note IDs, melisma and real timing without MIDI mutation` |
| MS10-A02 | A | 歌詞本文生成 | open | MS10-C01 |
| MS10-A03 | A | 歌詞本文修正 | open | MS10-C01 |
| MS10-A04 | A | 読みとアクセント整合 | open | MS10-C01 |
| MS10-A05 | A | 文字数と音節割付 | verified | [scripts/music-lyrics-note-assignment-browser.js](../../scripts/music-lyrics-note-assignment-browser.js) — `lyricsSlotsAndSustain:true` |
| MS10-A06 | A | 固定歌詞再生成 | open | MS10-C01 |
| MS10-A07 | A | 固定メロディ再生成 | open | MS10-C01 |
| MS10-A08 | A | 重複歌詞の再結合と競合履歴 | verified | [scripts/music-lyrics-note-assignment-browser.js](../../scripts/music-lyrics-note-assignment-browser.js) — `lyricsConflictHistory:true`; [tests/music-studio-lyrics-note-assignment.test.js](../../tests/music-studio-lyrics-note-assignment.test.js) — `reconciling a middle lyric retains editable fragments and records displaced tokens` |
| MS10-B01 | B | 日本語歌詞と旋律の歌唱受入 | open | 未確認 |
| MS10-C01 | C | 歌詞生成モデル・読みアクセント方式 | open | 未確認 |
| MS11-A01 | A | WAV preflight reports measured duration and silence without writing audio or project | verified | [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `WAV preflight reports measured duration and silence without writing audio or project` |
| MS11-A02 | A | 試聴中の日本語部分修正 | verified | [scripts/music-live-vocal-correction-browser.cjs](../../scripts/music-live-vocal-correction-browser.cjs) — `Playback-selected Japanese score correction with real Sinsy range A/B, cancellation, non-destructive adoption and persistent Undo/Redo` |
| MS11-A03 | A | メロディ歌詞変更後の仮歌再生成と非破壊保存 | verified | [scripts/music-vocal-regeneration-browser.cjs](../../scripts/music-vocal-regeneration-browser.cjs) — `edited Japanese vocal and untouched original survive Chromium restart and Archive restore` |
| MS11-B01 | B | 日本語仮歌の聴感品質 | open | 未確認 |
| MS11-C01 | C | 歌唱モデルの配布ライセンスと品質基準 | open | 未確認 |
| MS12-A01 | A | selected take saves, reopens, edits, exports and full archive remaps identity without changing source bytes | verified | [tests/music-studio-vocal-recording.test.js](../../tests/music-studio-vocal-recording.test.js) — `selected take saves, reopens, edits, exports and full archive remaps identity without changing source bytes` |
| MS12-A02 | A | 長時間録音中断からの全保存経路の復旧検証 | verified | [scripts/music-pcm-journal-crash-browser.js](../../scripts/music-pcm-journal-crash-browser.js) — `PCM長時間録音の中断・停止・保存先切替・再起動復旧・Archive・Comp`; [scripts/music-encoded-journal-crash-browser.js](../../scripts/music-encoded-journal-crash-browser.js) — `圧縮長時間録音の中断・停止・保存先切替・再起動復旧・Archive・Comp` |
| MS12-A03 | A | PunchとCycleの保存再開 | verified | [tests/music-studio-vocal-recording.test.js](../../tests/music-studio-vocal-recording.test.js) — `scheduled punch-in omits preroll samples and captures exact punch-out without UI timer`; [tests/music-studio-vocal-recording.test.js](../../tests/music-studio-vocal-recording.test.js) — `two cycle takes save actual bytes atomically, group/order survive reopen/export/Comp and full restore`; [tests/music-studio-vocal-recording.test.js](../../tests/music-studio-vocal-recording.test.js) — `cycle quota failure halts auto-repeat, retains retry PCM and does not overwrite project`; [tests/music-studio-vocal-recording.test.js](../../tests/music-studio-vocal-recording.test.js) — `restart after the first gapless Take commits recovers only unsaved frames`; [tests/music-studio-vocal-recording.test.js](../../tests/music-studio-vocal-recording.test.js) — `gapless crash recovery recreates exact Take boundaries and cycle metadata` |
| MS12-A04 | A | 歌詞スクロール同期 | verified | [tests/music-studio-vocal-correction-comp.test.js](../../tests/music-studio-vocal-correction-comp.test.js) — `lyric following uses explicit saved track, respects tempo and rest, excludes stale and duplicate assignments`; [scripts/music-indexeddb-browser-persistence.cjs](../../scripts/music-indexeddb-browser-persistence.cjs) — `lyric follow scrolls active saved assignments after rerender and clears stopped playback` |
| MS12-B01 | B | マイク権限・monitor・latency・長時間録音 | open | 未確認 |
| MS13-A01 | A | peak normalization previews measured PCM, adopts only on request and survives history/archive | verified | [tests/music-studio-vocal-correction-comp.test.js](../../tests/music-studio-vocal-correction-comp.test.js) — `peak normalization previews measured PCM, adopts only on request and survives history/archive` |
| MS13-A02 | A | Vibrato補正とUndo | verified | [tests/music-studio-vocal-recording.test.js](../../tests/music-studio-vocal-recording.test.js) — `Vibrato preview applies local pitch attenuation with exact Undo, reopen and full archive recovery` |
| MS13-A03 | A | Crossfade補正とUndo | verified | [tests/music-studio-vocal-correction-comp.test.js](../../tests/music-studio-vocal-correction-comp.test.js) — `Comp blends real opposite-polarity samples, persists recipe Undo/Redo, saves editable WAV and fully restores`; [tests/music-studio-vocal-correction-comp.test.js](../../tests/music-studio-vocal-correction-comp.test.js) — `stereo Comp linear crossfade limits seam steps and retains both channels`; [tests/music-studio-vocal-correction-comp.test.js](../../tests/music-studio-vocal-correction-comp.test.js) — `Comp quota failures and concurrent metadata reject without modifying old audio` |
| MS13-A04 | A | 波形歌詞音符同期の保存再開 | verified | [tests/music-studio-vocal-correction-comp.test.js](../../tests/music-studio-vocal-correction-comp.test.js) — `waveform lyric note synchronization survives failed save fresh reopen and full archive restoration` |
| MS13-B01 | B | 各音声補正の聴感品質 | open | 未確認 |
| MS14-A01 | A | harmony produces actual diatonic pitches only in selected note range | verified | [tests/music-studio-harmony-mastering.test.js](../../tests/music-studio-harmony-mastering.test.js) — `harmony produces actual diatonic pitches only in selected note range` |
| MS14-A02 | A | 歌声Harmonyレンダーと保存 | verified | [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `printed vocal layers have distinct PCM, preserve placement and survive archive restore`; [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `vocal layer publication recognizes a lost commit response and reopens one take per render`; [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `vocal layers can print a short trimmed region of a take longer than the render limit`; [scripts/music-production-management-browser.js](../../scripts/music-production-management-browser.js) — `Chromium: consent scopes, revocation across restore/reload, reservations, settlements, monthly cap and 3 vocal layers across archive restore verified` |
| MS14-A03 | A | Doubleレンダーと保存 | verified | [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `printed vocal layers have distinct PCM, preserve placement and survive archive restore`; [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `vocal layer publication recognizes a lost commit response and reopens one take per render`; [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `vocal layers can print a short trimmed region of a take longer than the render limit`; [scripts/music-production-management-browser.js](../../scripts/music-production-management-browser.js) — `Chromium: consent scopes, revocation across restore/reload, reservations, settlements, monthly cap and 3 vocal layers across archive restore verified` |
| MS14-A04 | A | Chorusレンダーと保存 | verified | [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `printed vocal layers have distinct PCM, preserve placement and survive archive restore`; [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `vocal layer publication recognizes a lost commit response and reopens one take per render`; [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `vocal layers can print a short trimmed region of a take longer than the render limit`; [scripts/music-production-management-browser.js](../../scripts/music-production-management-browser.js) — `Chromium: consent scopes, revocation across restore/reload, reservations, settlements, monthly cap and 3 vocal layers across archive restore verified` |
| MS14-A05 | A | 本人声生成の非破壊統合 | open | MS14-C01 |
| MS14-B01 | B | Harmony・Double・Chorusの聴感品質 | open | 未確認 |
| MS14-C01 | C | 本人声モデルと同意・ライセンス | open | 未確認 |
| MS15-A01 | A | actual PCM pitch analysis detects A4 and rejects silence and nonfinite audio | verified | [tests/music-studio-vocal-correction-comp.test.js](../../tests/music-studio-vocal-correction-comp.test.js) — `actual PCM pitch analysis detects A4 and rejects silence and nonfinite audio` |
| MS15-A02 | A | 仮歌とTakeの音程比較 | verified | [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `reference vocal and Take comparison measures actual pitch and voiced timing differences without changing sources` |
| MS15-A03 | A | 仮歌とTakeのTiming比較 | verified | [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `reference vocal and Take comparison measures actual pitch and voiced timing differences without changing sources` |
| MS15-A04 | A | 比較から録り直しと補正への操作接続 | verified | [tests/music-studio-score-vocal-return.test.js](../../tests/music-studio-score-vocal-return.test.js) — `comparison actions create MIDI correction previews and record a separate Take while preserving both originals` |
| MS15-B01 | B | 診断結果と録り直し判断の実制作受入 | open | 未確認 |
| MS16-A01 | A | audio pipeline bridge recognizes supported local audio and keeps MIDI separate | verified | [tests/music-studio-audio-pipeline.test.js](../../tests/music-studio-audio-pipeline.test.js) — `audio pipeline bridge recognizes supported local audio and keeps MIDI separate` |
| MS16-A02 | A | 6音声Stemの保存再開と移行の統合 | open | MS16-C01 |
| MS16-A03 | A | 実モデル分離の失敗取消と原音保持 | open | MS16-C01 |
| MS16-B01 | B | 実曲分離品質と配布版実行 | open | 未確認 |
| MS16-C01 | C | 分離モデルweightと再配布許諾 | open | 未確認 |
| MS17-A01 | A | repair only the selected track and measures; preserve input and locked notes | verified | [tests/music-studio-scoped-midi-repair.test.js](../../tests/music-studio-scoped-midi-repair.test.js) — `repair only the selected track and measures; preserve input and locked notes` |
| MS17-A02 | A | 単音和音設定の実モデル接続 | open | MS17-C01 |
| MS17-A03 | A | 信頼度と比較修正UIの統合 | verified | [scripts/music-audio-model-browser.cjs](../../scripts/music-audio-model-browser.cjs) — `real helper produced no attributable note scores`; [scripts/music-audio-model-browser.cjs](../../scripts/music-audio-model-browser.cjs) — `manualDeletePreservedRaw:true` |
| MS17-A04 | A | 変換後の自動整理と保存再開 | verified | [scripts/music-audio-model-browser.cjs](../../scripts/music-audio-model-browser.cjs) — `差分を承認して別MIDIトラックに保存`; [scripts/music-audio-model-browser.cjs](../../scripts/music-audio-model-browser.cjs) — `cleanupRestart:true` |
| MS17-B01 | B | Intel実Helperで6音精度と一般作品精度 | open | 未確認 |
| MS17-C01 | C | 変換モデルの対象楽器と精度基準 | open | 未確認 |
| MS18-A01 | A | actual stereo PCM Gain, peak and clipping matches independent expected samples and protects input | verified | [tests/music-studio-pcm-mix.test.js](../../tests/music-studio-pcm-mix.test.js) — `actual stereo PCM Gain, peak and clipping matches independent expected samples and protects input` |
| MS18-A02 | A | 全素材形式の曲全体Mix統合 | verified | [scripts/music-final-export-browser.js](../../scripts/music-final-export-browser.js) — `全素材形式の曲全体Mix統合` |
| MS18-A03 | A | 複数Mix版の保存比較と再開 | verified | [tests/music-studio-long-wav-storage.test.js](../../tests/music-studio-long-wav-storage.test.js) — `two named Mix versions survive reopen and independently rerender exact audio`; [tests/music-studio-long-wav-storage.test.js](../../tests/music-studio-long-wav-storage.test.js) — `named Long Mix version rerenders exact saved settings after other edits and fresh reopen` |
| MS18-B01 | B | 実曲Mixの音質と全曲聴取 | open | 未確認 |
| MS19-A01 | A | 997 Hz reference loudness follows ITU expected -3.01 LKFS at full scale and -23.01 at 0.1 | verified | [tests/music-studio-harmony-mastering.test.js](../../tests/music-studio-harmony-mastering.test.js) — `997 Hz reference loudness follows ITU expected -3.01 LKFS at full scale and -23.01 at 0.1` |
| MS19-A02 | A | LUFS計測の規格参照fixture拡張 | verified | [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent loudness references bind exact generated PCM and source provenance`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: mono-997`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: stereo-997`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: low-50`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: high-10000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: intersample-12000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: high-19000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: absolute-gate`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: relative-gate`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: silence-tail`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: asymmetric-stereo`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: hard-onset-12000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: clipped-997`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: silence` |
| MS19-A03 | A | true peakとclipping検査 | verified | [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `hard onset true peak agrees with the unchanged independent reference tolerance`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge references bind exact PCM and retain the existing 0.2 dB tolerance`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `terminal impulse is never lost when the independent resampler would omit its buffered tail`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: abrupt-50`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: abrupt-997`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: abrupt-10000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: abrupt-12000-zero`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: abrupt-12000-quarter`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: abrupt-19000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: first-impulse`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: last-impulse`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: clipped-12000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent abrupt-edge true peak and clipping: asymmetric-19000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: hard-onset-12000`; [tests/music-studio-meter-independent.test.js](../../tests/music-studio-meter-independent.test.js) — `independent FFmpeg loudness and clipping reference: clipped-997` |
| MS19-A04 | A | 複数Master版の保存再開 | verified | [tests/music-studio-long-wav-storage.test.js](../../tests/music-studio-long-wav-storage.test.js) — `two named Master versions survive reopen and independently rerender exact audio`; [tests/music-studio-long-wav-storage.test.js](../../tests/music-studio-long-wav-storage.test.js) — `named Long Master settings and original bytes survive complete Archive into fresh app then re-edit`; [tests/music-studio-long-wav-storage.test.js](../../tests/music-studio-long-wav-storage.test.js) — `long master compares distinct measured targets; explicit gain-only selection preserves EQ and saves chosen provenance` |
| MS19-B01 | B | 実曲Masterの音質と最終音量 | open | 未確認 |
| MS20-A01 | A | selected MIDI disconnect during count-in cancels scheduled recording without switching into a replacement input | verified | [tests/music-studio-logic-pro.test.js](../../tests/music-studio-logic-pro.test.js) — `selected MIDI disconnect during count-in cancels scheduled recording without switching into a replacement input` |
| MS20-A02 | A | 返送WAVとStemの対応差分管理 | open | MS20-C01 |
| MS20-A03 | A | 受渡し前検査の統合 | open | MS20-C01 |
| MS20-B01 | B | Logic Proの実往復 | open | 未確認 |
| MS20-C01 | C | Logic直接操作とlogicxの公式方式 | open | 未確認 |
| MS21-A01 | A | final routing renders offset stereo mix, aligned instrumental/vocal/individual stems and measured master | verified | [tests/music-studio-final-export.test.js](../../tests/music-studio-final-export.test.js) — `final routing renders offset stereo mix, aligned instrumental/vocal/individual stems and measured master` |
| MS21-A02 | A | MasterとInstrumentalとStemとMIDI一括出力の全経路 | verified | [tests/music-studio-final-export.test.js](../../tests/music-studio-final-export.test.js) — `ZIP local headers, central directory, actual CRC and file data are interoperable`; [tests/music-studio-final-export.test.js](../../tests/music-studio-final-export.test.js) — `Save as retains user activation, verifies actual saved bytes, and records only a filename`; [scripts/music-final-export-browser.js](../../scripts/music-final-export-browser.js) — `final-file-bytes:`; [scripts/music-final-export-browser.js](../../scripts/music-final-export-browser.js) — `downloadVerified:true` |
| MS21-A03 | A | 配信前の欠落と音量検査 | verified | [tests/music-studio-final-package-audit.test.js](../../tests/music-studio-final-package-audit.test.js) — `a complete production ZIP embeds a source-specific, read-only audit and never claims rights clearance`; [tests/music-studio-final-package-audit.test.js](../../tests/music-studio-final-package-audit.test.js) — `audit fails closed on every missing, duplicate, unexpected, truncated or mismatched delivery artifact`; [tests/music-studio-final-package-audit.test.js](../../tests/music-studio-final-package-audit.test.js) — `unreached loudness target is disclosed without treating a peak-limited master as a corrupt file`; [scripts/music-final-export-browser.js](../../scripts/music-final-export-browser.js) — `export-audit-loudness-mismatch` |
| MS21-A04 | A | 配信前の権利申告漏れ検査 | verified | [scripts/music-release-review-browser.cjs](../../scripts/music-release-review-browser.cjs) — `releaseMissingBlocked:true`; [scripts/music-release-review-browser.cjs](../../scripts/music-release-review-browser.cjs) — `internalOnlyBlocked:true`; [scripts/music-release-review-browser.cjs](../../scripts/music-release-review-browser.cjs) — `midiAndDependenciesRequired:true`; [scripts/music-release-review-browser.cjs](../../scripts/music-release-review-browser.cjs) — `replayRequiresReview:true` |
| MS21-B01 | B | 完成パッケージの実再生 | open | 未確認 |
| MS21-C01 | C | 音源と依存物の再配布条件 | open | 未確認 |
| MS22-A01 | A | explicit checkpoint → comparison → partial notes adoption → durable undo/redo; no source mutation | verified | [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `explicit checkpoint → comparison → partial notes adoption → durable undo/redo; no source mutation` |
| MS22-A02 | A | Checkpoint可聴A/Bの統合 | verified | [scripts/music-checkpoint-audition-browser.js](../../scripts/music-checkpoint-audition-browser.js) — `real MIDI and PCM audible A/B preserves stored source and adopts selected candidate`; [scripts/music-checkpoint-audition-browser.js](../../scripts/music-checkpoint-audition-browser.js) — `audible candidate adoption survives reload with exact MIDI Undo and Redo`; [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `checkpoint audible A/B renders distinct selected PCM snapshots without saving and releases playback`; [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `checkpoint audition refuses stale storage, invalid sides, changed selection and missing binary without writes`; [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `checkpoint cancellation during render prevents playback and leaves saved project unchanged`; [scripts/music-checkpoint-audition-browser.js](../../scripts/music-checkpoint-audition-browser.js) — `saved export routing offset compressor and Master targets render read-only` |
| MS22-A03 | A | 依存範囲合成の全条件受入 | verified | [scripts/music-song-checkpoints-browser.js](../../scripts/music-song-checkpoints-browser.js) — `report.meterRangeRestart=`; [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `range adoption rejects linked dependencies, boundary notes, locks, identities and tampered selection without writes`; [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `range uses exact mid-bar meter boundaries and keeps out-of-range notes` |
| MS22-A04 | A | 全保存入口の強制終了再開検証 | open | 未確認 |
| MS22-B01 | B | 完全終了・再起動・再編集 | open | 未確認 |
| MS23-A01 | A | real import route stores >2M samples as Blob and a fresh repository reload verifies every byte | verified | [tests/music-studio-long-wav-storage.test.js](../../tests/music-studio-long-wav-storage.test.js) — `real import route stores >2M samples as Blob and a fresh repository reload verifies every byte` |
| MS23-A02 | A | 旧依存識別不能時の原本保持 | verified | [scripts/music-legacy-migration-browser.cjs](../../scripts/music-legacy-migration-browser.cjs) — `Opaque legacy dependency is blocked until its original bytes are retained, then survives an offline archive migration` |
| MS23-A03 | A | 更新前復元と移行のソフトウェア受入 | verified | [scripts/music-legacy-migration-browser.cjs](../../scripts/music-legacy-migration-browser.cjs) — `Pre-update legacy archive restores settings, MIDI, WAV and history after a real IndexedDB transaction rollback and retry` |
| MS23-A04 | A | 端末内保存とiCloud・外付けSSDバックアップの運用・復元 | open | MS23-C01 |
| MS23-B01 | B | 別Mac移行と電源断復旧 | open | 未確認 |
| MS23-C01 | C | Cloud Sync同期先・暗号化・競合・offline方針 | open | 未確認 |
| MS24-A01 | A | diagnosis exposes unavailable byte verification without claiming repair or writing project state | verified | [tests/music-production-tools.test.js](../../tests/music-production-tools.test.js) — `diagnosis exposes unavailable byte verification without claiming repair or writing project state` |
| MS24-A02 | A | 全体性能原因の診断 | verified | [tests/music-production-tools.test.js](../../tests/music-production-tools.test.js) — `cause-specific diagnosis measures render and layout separately without touching storage or Undo`; [tests/music-production-tools.test.js](../../tests/music-production-tools.test.js) — `performance observations stay bounded and preserve thrown render errors and stale rejection`; [tests/music-production-tools.test.js](../../tests/music-production-tools.test.js) — `production playback timing is distinct from rendering and diagnosis does not create an audio context`; [tests/music-studio-audio.test.js](../../tests/music-studio-audio.test.js) — `audio processing diagnostic measures actual offline rendering and failures with bounded detached snapshots` |
| MS24-A03 | A | 診断結果から安全軽量化 | verified | [tests/music-production-tools.test.js](../../tests/music-production-tools.test.js) — `global performance inventory measures every project and reports unavailable signals without writes` |
| MS24-A04 | A | 修復同意とtransaction再開 | verified | [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `repair transaction no-consent preserves original and retries after fresh runtime reopen`; [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `repair transaction wrong-bytes preserves original and retries after fresh runtime reopen`; [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `repair transaction quota preserves original and retries after fresh runtime reopen`; [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `repair transaction cancel preserves original and retries after fresh runtime reopen`; [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `repair transaction mid-hash-cancel preserves original and retries after fresh runtime reopen`; [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `repair transaction source-race preserves original and retries after fresh runtime reopen`; [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `binary recovery publishes one session-linked receipt atomically and preserves it across reopen and archive`; [scripts/music-indexeddb-browser-persistence.cjs](../../scripts/music-indexeddb-browser-persistence.cjs) — `real Chromium IndexedDB persists production history and backup restore across browser restart` |
| MS24-B01 | B | 実機負荷と軽量化効果 | open | 未確認 |
| MS25-A01 | A | missing local runtime reports failure and retains notes/candidate workspace | verified | [tests/music-studio-local-model.test.js](../../tests/music-studio-local-model.test.js) — `missing local runtime reports failure and retains notes/candidate workspace` |
| MS25-A02 | A | Project単位の外部送信禁止境界 | verified | [scripts/music-provider-consent-browser.cjs](../../scripts/music-provider-consent-browser.cjs) — `project permission defaults to deny and resets across projects and reload` |
| MS25-A03 | A | 送信内容の明示と取消 | verified | [scripts/music-provider-consent-browser.cjs](../../scripts/music-provider-consent-browser.cjs) — `OpenAI and Gemini show scoped payload before consent and cancel in-flight preview` |
| MS25-A04 | A | 全処理の配布依存閉包検証 | open | MS25-C01 |
| MS25-B01 | B | IntelとApple Siliconの署名配布と容量 | open | 未確認 |
| MS25-C01 | C | 対象モデルの容量・配布許諾・署名公証方式 | open | 未確認 |
| MS26-A01 | A | local cost tracking records failed retry, successful preview and cancellation separately without paid charges | verified | [tests/music-studio-ai-workflow.test.js](../../tests/music-studio-ai-workflow.test.js) — `local cost tracking records failed retry, successful preview and cancellation separately without paid charges` |
| MS26-A02 | A | 事前料金表示 | open | MS26-C01 |
| MS26-A03 | A | 月額上限と予約 | open | MS26-C01 |
| MS26-A04 | A | Provider別使用量 | open | MS26-C01 |
| MS26-A05 | A | 失敗とCancelの料金精算 | open | MS26-C01 |
| MS26-B01 | B | 採用Provider明細との精算一致 | open | 未確認 |
| MS26-C01 | C | 有料Provider・価格根拠・課金取消契約 | open | 未確認 |
| MS27-A01 | A | complete portable package to separate durable origin reload preserves logical state/settings/bytes | verified | [tests/music-studio-generation-package.test.js](../../tests/music-studio-generation-package.test.js) — `complete portable package to separate durable origin reload preserves logical state/settings/bytes` |
| MS27-A02 | A | Provider交換と互換拒否 | open | MS27-C01 |
| MS27-A03 | A | 旧モデル保持と切替 | verified | [scripts/music-planner-switch-browser.cjs](../../scripts/music-planner-switch-browser.cjs) — `Restore a previously selected pinned local planner and retain the saved project after browser and host restart.` |
| MS27-A04 | A | 更新前fixture品質互換ゲート | open | MS27-C01 |
| MS27-A05 | A | モデルの速度容量報告 | verified | [tools/music-local-generation/benchmark_planner.py](../../tools/music-local-generation/benchmark_planner.py) — `Measure two pinned GGUF planners through the production inference functions.` |
| MS27-B01 | B | 実モデル速度品質と互換受入 | open | 未確認 |
| MS27-C01 | C | Provider交換と旧モデルの互換方針 | open | 未確認 |
| MS28-A01 | A | mode and favorites save, reopen and full JSON restore without changing songs | verified | [tests/music-studio-workspace.test.js](../../tests/music-studio-workspace.test.js) — `mode and favorites save, reopen and full JSON restore without changing songs` |
| MS28-A02 | A | 全編集状態での作業別UI遷移 | verified | [scripts/music-navigation-veto-browser.js](../../scripts/music-navigation-veto-browser.js) — `1,056 navigation fixtures plus real project form drafts at four viewport widths`; [scripts/music-live-navigation-browser.js](../../scripts/music-live-navigation-browser.js) — `Unsaved PCM candidate survives navigation, applies once and reopens`; [scripts/music-live-navigation-browser.js](../../scripts/music-live-navigation-browser.js) — `Live MIDI recording retains held note, saves once and reopens with one edit`; [scripts/music-live-navigation-browser.js](../../scripts/music-live-navigation-browser.js) — `Archive preview retains restore settings and restores once without replacing projects`; [scripts/music-live-navigation-browser.js](../../scripts/music-live-navigation-browser.js) — `Pending WAV destination retains candidate, writes verified bytes and records delivery once` |
| MS28-A03 | A | 自然言語画面案内の統合 | verified | [tests/music-production-tools.test.js](../../tests/music-production-tools.test.js) — `Japanese production guidance routes composition and final WAV with explicit project and no generation` |
| MS28-A04 | A | キーボード操作とa11y自動検証 | verified | [scripts/music-conditional-keyboard-browser.js](../../scripts/music-conditional-keyboard-browser.js) — `14 routes x 4 viewport widths: populated disclosure keyboard and axe matrix`; [scripts/music-accessibility-matrix-browser.js](../../scripts/music-accessibility-matrix-browser.js) — `14 baseline routes: focus restoration, Tab traversal and collapsed/expanded axe checks`; [tests/music-studio-workspace.test.js](../../tests/music-studio-workspace.test.js) — `Escape closes only the innermost conditional disclosure and returns its own summary focus`; [tests/music-studio-workspace.test.js](../../tests/music-studio-workspace.test.js) — `repaint preserves open and closed disclosures separately across nested and repeated summary labels`; [tests/music-studio-workspace.test.js](../../tests/music-studio-workspace.test.js) — `renamed saved preset keeps its open disclosure through stable preset identity` |
| MS28-B01 | B | 日本語glyph・touch・Pencil・a11y | open | 未確認 |
| MS29-A01 | A | MIDI material range survives backup migration, adjusts tempo/pitch in separate project and preserves source and drums | verified | [tests/music-production-tools.test.js](../../tests/music-production-tools.test.js) — `MIDI material range survives backup migration, adjusts tempo/pitch in separate project and preserves source and drums` |
| MS29-A02 | A | 曲と部分素材の全形式保存 | verified | [scripts/music-material-capture-browser.cjs](../../scripts/music-material-capture-browser.cjs) — `Whole and selected MIDI and WAV materials and supported audio originals survive restart and isolated archive restore` |
| MS29-A03 | A | 素材KeyとBPM追従 | verified | [tests/music-material-key-follow.test.js](../../tests/music-material-key-follow.test.js) — `matching a saved minor-key MIDI material creates a tempo/key-adjusted copy and preserves drum pitches`; [tests/music-material-key-follow.test.js](../../tests/music-material-key-follow.test.js) — `enharmonic respelling writes the new MIDI signature while retaining exact pitches`; [tests/music-material-key-follow.test.js](../../tests/music-material-key-follow.test.js) — `a ranged MIDI material carries active tempo and meter, then preserves later changes`; [scripts/music-production-management-browser.js](../../scripts/music-production-management-browser.js) — `material Key/BPM and modulation survive restart and MIDI export` |
| MS29-A04 | A | 意味を用いた文章検索 | verified | [scripts/music-material-semantic-browser.cjs](../../scripts/music-material-semantic-browser.cjs) — `Japanese material semantic retrieval threshold` |
| MS29-B01 | B | 実素材を用いた作曲受入 | open | 未確認 |
| MS29-C01 | C | 文章意味検索モデルとライセンス | open | 未確認 |
| MS30-A01 | A | finished lifecycle: freeze MIDI/AI/export metadata, search, fork without overwriting, retain sessions through backup | verified | [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `finished lifecycle: freeze MIDI/AI/export metadata, search, fork without overwriting, retain sessions through backup` |
| MS30-A02 | A | 特殊保存入口の制作履歴網羅 | open | 未確認 |
| MS30-A03 | A | 完成版の全変更入口での固定 | verified | [tests/music-song-checkpoints.test.js](../../tests/music-song-checkpoints.test.js) — `finished snapshots cannot be rewritten or removed through repository writes`; [scripts/music-finished-immutability-browser.js](../../scripts/music-finished-immutability-browser.js) — `finished snapshot immutability across every replacement sink, editable fork and failed-write preservation` |
| MS30-A04 | A | Session日次時系列の移行受入 | verified | [tests/music-studio-repair-timeline-acceptance.test.js](../../tests/music-studio-repair-timeline-acceptance.test.js) — `session and daily timeline migration preserves links and immutable events across reopen JSON Backup and archive` |
| MS30-B01 | B | 配布版の完成曲固定と移行受入 | open | 未確認 |
| MS18-A04 | A | 開始と再開の前に保存Stemのhash・長さ・identityを再照合 | verified | [tools/nova-au/tests/test_auto_finish_server.py](../../tools/nova-au/tests/test_auto_finish_server.py) — `test_changed_same_size_stem_refuses_start_and_resume_without_spawn` |
| MS23-A05 | A | 転送中断時に既存Stemとmanifestを保持しpartialを除去 | verified | [tools/nova-au/tests/test_auto_finish_server.py](../../tools/nova-au/tests/test_auto_finish_server.py) — `test_failed_reupload_keeps_previous_valid_bytes_and_manifest` |
| MS23-A06 | A | metadata原子置換失敗で以前のsessionを保持 | verified | [tools/nova-au/tests/test_auto_finish_server.py](../../tools/nova-au/tests/test_auto_finish_server.py) — `test_failed_metadata_replace_preserves_committed_session` |
| MS23-A07 | A | 不正形状のsessionを隔離し他の保存sessionを再発見 | verified | [tools/nova-au/tests/test_auto_finish_server.py](../../tools/nova-au/tests/test_auto_finish_server.py) — `test_discovery_isolates_nonobject_and_wrong_shape_records` |
| MS25-A05 | A | 空Project・版identityを永続作成前に拒否 | verified | [tools/nova-au/tests/test_auto_finish_server.py](../../tools/nova-au/tests/test_auto_finish_server.py) — `test_empty_project_identity_is_rejected_before_writing` |
| MS18-A05 | A | 旧実行の完了通知で新しい実行状態を上書きしない | verified | [tools/nova-au/tests/test_auto_finish_server.py](../../tools/nova-au/tests/test_auto_finish_server.py) — `test_old_waiter_cannot_complete_a_new_execution` |
| MS23-A08 | A | 開始状態の保存失敗時に起動済み子processを終了回収 | verified | [tools/nova-au/tests/test_auto_finish_server.py](../../tools/nova-au/tests/test_auto_finish_server.py) — `test_metadata_failure_after_launch_reaps_process_and_closes_log` |

## 未完了項目の分類（PR #550開始時点98件）

| 分類 | 開始時点 | 現在の未完了 |
|---|---:|---:|
| 実装が必要 | 34 | 6 |
| 実装済み・検証不足 | 27 | 4 |
| 仕様判断待ち | 37 | 13 |

仕様判断待ちはC依存の全受入を指す。共通の非破壊保存・中断処理は改善可能。関連実装の存在を要件全体の受入成功とは扱わない。

| ID | 分類 | 現在の状態 |
|---|---|---|
| MS01-A02 | 実装が必要 | verified |
| MS01-A03 | 実装が必要 | verified |
| MS01-A04 | 実装が必要 | verified |
| MS01-A05 | 実装が必要 | verified |
| MS02-A02 | 実装済み・検証不足 | verified |
| MS02-A03 | 実装済み・検証不足 | verified |
| MS03-A02 | 仕様判断待ち | verified |
| MS03-A03 | 仕様判断待ち | verified |
| MS03-A04 | 実装済み・検証不足 | verified |
| MS03-A05 | 実装済み・検証不足 | verified |
| MS04-A02 | 実装が必要 | open |
| MS04-A03 | 実装が必要 | open |
| MS04-A04 | 実装が必要 | verified |
| MS04-A05 | 実装が必要 | verified |
| MS05-A02 | 仕様判断待ち | verified |
| MS05-A03 | 仕様判断待ち | verified |
| MS05-A04 | 仕様判断待ち | verified |
| MS06-A02 | 実装済み・検証不足 | verified |
| MS06-A03 | 実装済み・検証不足 | verified |
| MS06-A04 | 実装済み・検証不足 | verified |
| MS07-A02 | 実装が必要 | verified |
| MS07-A03 | 実装が必要 | verified |
| MS07-A04 | 実装が必要 | verified |
| MS07-A05 | 実装が必要 | verified |
| MS07-A06 | 実装が必要 | verified |
| MS08-A02 | 実装が必要 | verified |
| MS08-A03 | 実装が必要 | verified |
| MS08-A04 | 実装が必要 | verified |
| MS08-A05 | 実装が必要 | verified |
| MS09-A02 | 実装が必要 | verified |
| MS09-A03 | 実装が必要 | verified |
| MS09-A04 | 実装が必要 | verified |
| MS10-A02 | 仕様判断待ち | open |
| MS10-A03 | 仕様判断待ち | open |
| MS10-A04 | 仕様判断待ち | open |
| MS10-A05 | 仕様判断待ち | verified |
| MS10-A06 | 仕様判断待ち | open |
| MS10-A07 | 仕様判断待ち | open |
| MS10-A08 | 仕様判断待ち | verified |
| MS11-A02 | 実装が必要 | verified |
| MS11-A03 | 実装が必要 | verified |
| MS12-A02 | 実装済み・検証不足 | verified |
| MS12-A03 | 実装済み・検証不足 | verified |
| MS12-A04 | 実装済み・検証不足 | verified |
| MS13-A02 | 実装が必要 | verified |
| MS13-A03 | 実装済み・検証不足 | verified |
| MS13-A04 | 実装済み・検証不足 | verified |
| MS14-A02 | 仕様判断待ち | verified |
| MS14-A03 | 仕様判断待ち | verified |
| MS14-A04 | 仕様判断待ち | verified |
| MS14-A05 | 実装が必要 | open |
| MS15-A02 | 実装が必要 | verified |
| MS15-A03 | 実装が必要 | verified |
| MS15-A04 | 実装が必要 | verified |
| MS16-A02 | 実装が必要 | open |
| MS16-A03 | 実装が必要 | open |
| MS17-A02 | 実装が必要 | open |
| MS17-A03 | 仕様判断待ち | verified |
| MS17-A04 | 仕様判断待ち | verified |
| MS18-A02 | 実装済み・検証不足 | verified |
| MS18-A03 | 実装済み・検証不足 | verified |
| MS19-A02 | 実装済み・検証不足 | verified |
| MS19-A03 | 実装済み・検証不足 | verified |
| MS19-A04 | 実装済み・検証不足 | verified |
| MS20-A02 | 仕様判断待ち | open |
| MS20-A03 | 仕様判断待ち | open |
| MS21-A02 | 仕様判断待ち | verified |
| MS21-A03 | 仕様判断待ち | verified |
| MS21-A04 | 仕様判断待ち | verified |
| MS22-A02 | 実装が必要 | verified |
| MS22-A03 | 実装済み・検証不足 | verified |
| MS22-A04 | 実装済み・検証不足 | open |
| MS23-A02 | 仕様判断待ち | verified |
| MS23-A03 | 仕様判断待ち | verified |
| MS23-A04 | 仕様判断待ち | open |
| MS24-A02 | 実装が必要 | verified |
| MS24-A03 | 実装が必要 | verified |
| MS24-A04 | 実装済み・検証不足 | verified |
| MS25-A02 | 仕様判断待ち | verified |
| MS25-A03 | 仕様判断待ち | verified |
| MS25-A04 | 仕様判断待ち | open |
| MS26-A02 | 仕様判断待ち | open |
| MS26-A03 | 仕様判断待ち | open |
| MS26-A04 | 仕様判断待ち | open |
| MS26-A05 | 仕様判断待ち | open |
| MS27-A02 | 実装済み・検証不足 | open |
| MS27-A03 | 仕様判断待ち | verified |
| MS27-A04 | 実装済み・検証不足 | open |
| MS27-A05 | 仕様判断待ち | verified |
| MS28-A02 | 実装済み・検証不足 | verified |
| MS28-A03 | 実装が必要 | verified |
| MS28-A04 | 実装済み・検証不足 | verified |
| MS29-A02 | 仕様判断待ち | verified |
| MS29-A03 | 仕様判断待ち | verified |
| MS29-A04 | 仕様判断待ち | verified |
| MS30-A02 | 実装済み・検証不足 | open |
| MS30-A03 | 実装済み・検証不足 | verified |
| MS30-A04 | 実装済み・検証不足 | verified |

## 確定した方針

### MS03-C01（2026-12-16 JST）

拍子と曲の区切りは有力な候補を提示し、手動調整と確認後に限り反映する。 運用方針確定。2026年12月16日 ティアのWork回答

- 開始小節と拍子または区切り後の名前を修正できる。
- 確認後の入力変更は再確認を要求する。取消とUndoを提供する。

残件　正解位置付きの実演で候補の精度と曖昧な箇所の扱いを確認する。

### MS04-C01（2026-11-28 JST）

ローカルAIと外部AIを選択できるようにし、商用利用可能なモデルを優先する。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- 文章・歌詞からの提案、生成、試聴、新曲保存を確認する。

残件　文章に対応するローカル・外部モデルの採用、利用条件、品質評価、新曲保存の再起動照合

### MS05-C01（2026-11-18 JST）

AIアシスタントのすべてのデータ・設定変更操作は実行前にユーザーの明示的承認を必要とする。提案・計画・説明は承認不要。 確定。ユーザー確定仕様（2026-11-18）

- 実行前に対象・変更内容・影響を表示する
- 明示的に承認された操作だけ実行し、拒否・取消時は変更しない
- 承認後に対象・内容・影響または操作範囲が変われば再承認する
- 複数操作の各実行内容と承認範囲を明示し、範囲外の操作を実行しない

残件　会話理解モデルの選定・品質検証は別途必要

### MS07-C01（2026-11-28 JST）

任意の小節・時間・セクションを指定して生成し、選択範囲外を変更しない。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- 範囲内の候補比較・試聴・採用・Undo/Redo、既存の固定範囲とコードの保持を確認する。

残件　採用モデル、全セクション種別、秒指定、境界をまたぐ音符、保存・再起動の照合

### MS08-C01（2026-11-28 JST）

MIDI・WAVの双方で編曲し、追加と差し替えを選べるようにする。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- 複数セクション、単一・複数Trackを対象にできる。メロディと固定範囲は保存後も保持する。

残件　WAVを含む適用先と非破壊の追加・差し替え、モデル・音源の利用条件

### MS09-C01（2026-11-28 JST）

メジャー、マイナー、セブンス、テンション、分数コード等に対応し、手動修正を提供する。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- 推定と確定を区別し、固定済みコードを保護する。

残件　実音源でのコード推定、追従補正と別Voicingの試聴・採用・保存の評価

### MS11-C01（2026-11-28 JST）

日本語対応の商用利用可能な声庫と、複数の歌声エンジンに対応する。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- MIDI・日本語歌詞から端末内で合成し、録音と同じテイク編集で扱う
- 声庫ごとに商用利用・再配布・表示義務とIntel Macでの動作を確認する
- 声庫とエンジンを個別に確認する。

残件　採用声庫、表示と配布条件、エンジン切替、試聴中の部分修正と非破壊再生成の評価

### MS14-A05（2026-11-26 JST）

作品・用途・モデル版ごとに本人同意を取得する。 確定。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/681#issuecomment-7193923862)

- 撤回後は新規学習・生成と既存生成物の新規書き出しを停止する。
- 公開済み素材は本人と個別に取り決める。

残件　実モデルの学習・生成、既存生成物の書き出し制御と非破壊統合を実機で検証する。

### MS14-C01（2026-11-28 JST）

本人の明示許諾に基づいて学習・生成し、同意撤回を扱う。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- 学習、生成、公開、再配布の許諾範囲を記録する
- 同意未確認・撤回済みのモデルで新規学習・生成を行わない
- モデル・素材を削除でき、生成履歴を管理する
- 作品・用途・モデル版ごとに実行時の許諾を確認する。
- 撤回後の新規学習・生成と既存生成物の新規書き出しを停止する。公開済み素材は本人と個別に取り決める。

残件　許諾済み実モデルによる学習・生成、撤回をまたぐ処理と書き出し全経路、再起動後の拒否を実機検証

### MS16-C01（2026-11-28 JST）

許諾済み音源分離モデルを初回利用時に任意導入する。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- 進捗・取消・再試行・オフラインと利用不可の状態を表示し、ハッシュ検証後のローカルキャッシュを削除可能にする。
- 許諾確認までは htdemucs_6s の重みを同梱、ミラー配布、製品管理の配布元から自動取得せず、未導入の場合は利用不可と表示する。
- 導入・分離の失敗や取消で原曲と既存レビューを維持する。
- コード・重み・依存の商用利用と再配布条件を個別に確認する。

残件　6 Stem対象重みと取得経路の明示許諾、実分離の失敗・取消・保存・移行

### MS17-A02（2026-11-26 JST）

ピアノ・歌声・ギター・ベースを単音／和音ごとに評価する。 確定。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/681#issuecomment-7193923862)

- 評価用の実演素材で音符一致度と手直し時間を測定する。
- 評価結果を踏まえて合格値を決定する。

残件　代表実演を揃え、手直し時間を含む測定と数値基準の確定が必要。

### MS17-A03（2026-11-26 JST）

低信頼度音符は色とラベルで示し、原音との同期試聴から削除・修正を選択する。 確定。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/681#issuecomment-7193923862)

- 低信頼度を理由に音符を自動削除しない。

残件　別要件MS17-A02で実演素材による対象楽器・方式別の精度と手直し時間を評価する。

### MS17-A04（2026-11-26 JST）

生の採譜結果を保持し、整理の差分を確認・承認後に別MIDIトラックへ保存する。 確定。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/681#issuecomment-7193923862)

- 再開後も原音と生・整理済みの両版を比較できるようにする。

残件　別要件MS17-A02で実演素材による対象楽器・方式別の精度と手直し時間を評価する。

### MS17-C01（2026-11-28 JST）

楽器別の実演採譜精度と人による手直し時間を評価する。 基本方針確定・採用条件確認中。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/688#issuecomment-7232332794)

- 元音声の試聴とMIDIの手動修正を提供する。
- 代表的な正解音符付き素材で精度を測定できる基準を定め、基準を満たすことが確認できるまで各楽器・方式は実験扱いとする。
- ピアノ・歌声・ギター・ベースを単音・和音別に評価する。元音声の試聴と手動修正を提供する。
- 2026年12月16日 ティアのWork回答により、五線譜の表示・印刷だけを対象外とする。音声からMIDIへの変換と通常のMIDI編集は維持する。

残件　正解付き実演でオンセット、音程、音長、和音、修正時間を測定して数値合格基準を決める。

### MS23-A04（2026-11-26 JST）

端末内保存とiCloud・SSDバックアップを継続し、今回は双方向同期を採用しない。 確定。[決定の出典](https://github.com/puitoybox-cloud/nova-studio/pull/681#issuecomment-7193923862)

- 将来の双方向同期の採用前に、競合時の両版保持・暗号化・鍵の復旧を決める。

残件　iCloud・外付けSSD上の実ファイル保存、オフライン運用、復元をMacで検証する。

### MS23-C01（2026-11-20 JST）

端末内保存を基盤とし、iCloudへの日常バックアップと外付けSSDへの定期バックアップ、完全復元を優先する。 確定。ユーザー確定仕様（2026-11-20）

- 手動・自動、世代管理、破損検出、保存先切替、オフライン保存と競合防止を検証する

残件　iCloud・外付けSSDでの保存と復元を実機で確認する。双方向同期は将来の採用判断まで対象外。

### MS26-C01（2026-11-20 JST）

端末内AIを基本とし、必要に応じて有料AIを機能ごとに選択可能にする。 確定。ユーザー確定仕様（2026-11-20）

- 送信項目と予想費用を表示し、有料処理は事前承認する
- APIキーを保護し、利用金額・月額上限・障害時の端末内処理を扱う
- 契約、課金、予算設定、音声送信には明示承認を得る

残件　採用サービス、価格根拠、契約、月額上限と請求照合

### MS27-C01（2026-12-16 JST）

既存曲の互換性と品質を確認した版だけ有効にする。 運用方針確定。2026年12月16日 ティアのWork回答

- 検証に失敗した場合は現行版を維持する。
- 旧版へ戻せること。

残件　実モデルの異なる版で切り替え、拒否、旧版復帰と既存曲の一致を検証する。
