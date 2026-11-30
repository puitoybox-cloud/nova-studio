# 保存入口と制作履歴の受入状況

2026-12-01 JST。対象はMS22-A04とMS30-A02。既存の証拠が示す範囲を記載する。
書き込み中の強制終了、commit直後の強制終了、通知喪失後の同一操作の再試行、復元後の履歴照合をそれぞれ確認する。

| 保存入口 | 確認できた経路 | 残る条件 |
|---|---|---|
| 通常プロジェクト新規作成、手動編集、タイマー保存、定期保存、MIDI編集、歌詞割付 | [保存receipt実Chromium試験](../../scripts/music-save-receipt-browser.cjs)の書き込み中断、再起動、保存成功時の編集履歴。歌詞割付はcommit直後の強制終了も確認 | 各入口の通知喪失・commit直後・保存先変更の横断照合 |
| Checkpoint作成、完成版保存、採用、Undo/Redo、Session開始・終了、日次保存 | [Checkpointと完全復元](../../scripts/music-song-checkpoints-browser.js)、[既存保存文脈の検証](../../verification/music-checkpoint-save-context-20261107.json) | 各操作のcommit前後の強制終了および日次・Session・履歴の一対一確認 |
| 通常複製、完成版からの複製、AI新規曲 | [複製のcommit境界](../../verification/music-duplicate-publication-context-20261107.json)と[保存receipt試験](../../scripts/music-save-receipt-browser.cjs) | 各メニュー入口の操作中断、保存先変更と再試行の照合 |
| MIDI新規・差替・複製、Logic返送音声・Stem、参照ファイル、素材MIDI保存・取込・別曲化、WAV素材全体・部分保存 | [素材保存とArchive復元](../../scripts/music-material-capture-browser.cjs)、[保存receipt試験](../../scripts/music-save-receipt-browser.cjs) | 各形式の複合書き込み途中・直後の強制終了、素材・音声と履歴の一対一照合 |
| 録音停止（PCM・圧縮）、Journal追記・確定・削除、退避録音取り込み、復元テイクの保存・差替 | [PCM Journal](../../scripts/music-pcm-journal-crash-browser.js)、[圧縮Journal](../../scripts/music-encoded-journal-crash-browser.js)、[削除](../../scripts/music-delete-crash-browser.cjs)、[保存receipt試験](../../scripts/music-save-receipt-browser.cjs) | Journal保存先切替、退避録音と復元テイクの入口別commit境界・通知喪失 |
| PCM取り込み・編集、WAVインポート、Sinsy生成・取り込み、Vocal Comp・Layer・歌唱修正、Mix・Master・ステレオ処理 | [保存receipt試験](../../scripts/music-save-receipt-browser.cjs)の録音・PCM編集の部分証拠 | 全入口の音源バイトと編集履歴、失敗時の関連資産のロールバック |
| Export・Auto-Finish・Logic受け渡し・音源分離成果の生成と保存 | [最終出力のcommit境界](../../verification/music-macless-export-acceptance-20261126.json)、[Demucs receipt記録](DEMUCS_RECEIPT_CLOSURE_V1.md) | 各出力形式で書き込み完了前、直後、受け渡し版の再試行と履歴の一対一検証 |
| 完全Archive・JSON出力／復元、自動バックアップ、削除、設定・管理情報復元 | [素材復元](../../scripts/music-material-capture-browser.cjs)、[削除中の強制終了](../../scripts/music-delete-crash-browser.cjs) | ファイルの書き込み完了境界、復元commit直後の終了、同じファイルを再選択した場合の識別、NativeとiCloud／SSD経路 |
| 独立保存の設定、楽器プリセット・サンプル管理、モデル・同意・使用量の管理 | 専用ワークスペース／管理画面の保存機構あり。全入口に対応する強制終了証拠は確認できない | データ種別の永続化、通知喪失と再試行、履歴が適用されるイベントとの対応を確定 |

固定歌詞の旋律採用では、実ChromiumでIndexedDBのcommit直後に完了通知を失う条件を注入した。
採用の保存結果、Checkpoint操作、採用receiptが一対一で一致し、同じ候補の再適用を拒否した。
再起動とArchive復元で保持されたMIDI・割付およびSinsy音声のハッシュは
[実モデル比較試験](../../verification/music-fixed-lyric-melody-20261201.json)に記録した。

MS22-A04とMS30-A02はいずれもopen。既存の保存receipt試験で確認した入口の結果は、
未試験の入口の証拠として代用しない。
