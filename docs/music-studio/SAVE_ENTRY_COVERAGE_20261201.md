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

## 2026-12-02 JSTの追試

起点は [Draft PR #725](https://github.com/puitoybox-cloud/nova-studio/pull/725) の
`d732480ac55ec7dcd23a89a53116eba9e8067d1a`。
下表の確認済み欄は、各経路のうち実際に確認できた操作を示す。

| 保存経路 | production実装・確認済み | 正式受入に残る条件 |
|---|---|---|
| JSON | 手動復元は [IndexedDB試験](../../scripts/music-indexeddb-browser-persistence.cjs) で再起動、同一ファイルの再選択、履歴照合を確認。自動復元は保存先変更時のロールバック、commit通知喪失時の復元receipt、再起動後のコピー追加辞退を [強制終了試験](../../scripts/music-delete-crash-browser.cjs) で確認 | 手動・自動を独立に、出力先への書き込み中と直後、復元中と直後の実プロセス終了で照合。JSONで管理する参照ファイルは再選択後のハッシュを照合 |
| Full WAV Archive（手動） | ダウンロード中断と再試行、IndexedDB復元中のSIGKILLとロールバック、commit通知前のSIGKILL、再選択の重複拒否、MIDI・曲設定・音声バイト・制作履歴を [強制終了試験](../../scripts/music-delete-crash-browser.cjs) で照合 | 保存ダイアログ経由およびIntelアプリでのiCloud／外付けSSD実ファイルの中断境界 |
| Full WAV Archive（自動） | バックアップ書き込み中のSIGKILLでロールバック。再作成と再起動で保存済みArchiveのバイト一致、自動復元のcommit前・直後のSIGKILL、再起動後のMIDI・曲設定・音源ハッシュ・履歴、再選択時の重複拒否を [強制終了試験](../../scripts/music-delete-crash-browser.cjs) で確認 | 自動復元に圧縮録音と複数MIDI履歴を含めた複合ケースの照合 |
| Logic返送 | 長時間WAV返送のプロジェクトと元音声の原子的保存、再オープン・Archive復元、容量制限・取消・競合は [回帰試験](../../tests/music-studio-final-export.test.js) で確認 | 返送形式ごとに、実Chromiumでの書き込み中と直後のSIGKILL、再選択、制作履歴と音声ハッシュの照合 |
| WAV素材 | [素材試験](../../scripts/music-material-capture-browser.cjs) で全体／範囲、元音声のバイト一致、完全再起動、別プロファイルのArchive復元、無効入力とトランザクション失敗時の無変更を確認 | 全体／範囲の両操作を個別にSIGKILLし、再試行の重複と制作履歴IDを照合 |
| PCM録音 | [PCM録音試験](../../scripts/music-pcm-journal-crash-browser.js) と [強制終了試験](../../scripts/music-delete-crash-browser.cjs) にJournal、退避取込、分割テイク復旧の証拠 | 各保存先切替・復元テイク差し替え操作のcommit前後・再試行の履歴照合 |
| 圧縮録音 | [圧縮録音試験](../../scripts/music-encoded-journal-crash-browser.js) にJournal追記・録音停止・テイク差し替えの証拠 | 退避取り込み、保存先切替、後続の音声関連履歴を入口ごとに照合 |
| 音声編集 | [保存receipt試験](../../scripts/music-save-receipt-browser.cjs) に素材とPCM編集の部分証拠。Archive復元試験で元音声バイトと履歴を照合 | Comp・Layer・補正・Mix・Masterなど各操作で、SIGKILL、再試行、音声ハッシュと編集履歴ID照合 |
| Checkpoint | [保存receipt試験](../../scripts/music-save-receipt-browser.cjs) の採用・Undo・Redo、[Checkpoint試験](../../scripts/music-song-checkpoints-browser.js) の再起動・Archive復元 | 作成・完成版保存・採用・Undo・Redoそれぞれのcommit前後のSIGKILLと再実行 |
| Session | [強制終了試験](../../scripts/music-delete-crash-browser.cjs) で復元後のSession・日次・編集履歴の関連を確認 | Session開始・終了・日次の各操作を単独で切断し、再試行後の履歴IDと対象プロジェクトの一致を照合 |

MS22-A04・MS30-A02の状態はopen。上記以外の通常保存、書き出し、管理情報の残件は前節を参照。

## Draft PR #727の追試（2026-12-02 JST）

| 入口 | 実Chromiumで確認した境界 | 残件 |
|---|---|---|
| 手動JSON・保存先指定 | 保存ダイアログの戻り値をChromiumの実OPFSファイルハンドルに置き換えて、書き込み途中のSIGKILL、再起動後の未確定ファイル、再試行して閉じたファイルのバイト照合、再起動後の上書き拒否を確認 | macOS保存ダイアログ、iCloud・SSD、JSON外部参照の再選択 |
| Logic返送WAV／Stem | 単一WAVと単一トラック対応Stemの双方で、IndexedDBの途中終了によるファイル・プロジェクトのロールバック、commit直後のSIGKILL、同じファイルの再選択での既存プロジェクト・音源ID再利用、元WAVとのSHA-256一致 | 複数Stem同時返送、Logic Pro 12.3との往復と受け渡し前検査 |
| Checkpoint／Session | Session開始・終了、日次保存、作業Checkpoint、完成Checkpointのcommit前後のSIGKILL。再起動後に各receiptのID、対象履歴ID、プロジェクトのリビジョンを照合。Session開始・終了の再試行で新規履歴が増えないことを確認 | 日次・Checkpointの同一内容再入力の識別、採用・Undo／Redoの独立したSIGKILL |
| WAV素材、テイク差し替え、Comp、音声補正、Mix、Mastering | 既存証拠は上表を参照 | 個別の中断・再試行・履歴ID・音源ハッシュの照合 |

[実Chromium試験](../../scripts/music-delete-crash-browser.cjs)。MS22-A04とMS30-A02は引き続きopen。

WAV素材の全体・範囲をそれぞれ追加検証した。IndexedDB書き込み中のSIGKILLで元曲、素材レコードと音声がすべてロールバックする。commit直後のSIGKILL後は、同じ元音声・素材名・説明・範囲を再指定した場合に、保存済みの素材と履歴IDを再利用する。元の全体WAVと保存素材のSHA-256、範囲素材と元の選択範囲のPCMサンプルを照合した。

## PR #727の後続検証（2026-12-02 JST）

- Logicの2本同時Stem返送は、IndexedDB書き込み中のSIGKILLで全ストアが元に戻ることを確認した。commit直後のSIGKILL後は、選択順を逆にし、追加書き込みに必要な空き容量がない条件でも、既存の返送を再利用する。返送元の曲・リビジョン、2つのトラックと音源ID、共通のバッチID、各入力WAVのSHA-256、再選択前後のIndexedDB全ストアを照合した。
- Checkpoint採用・Undo・Redoはそれぞれ独立に書き込み中とcommit直後にSIGKILLした。再起動後にロールバック／保存済み曲の内容、履歴カーソル、receipt ID、紐づく操作IDを照合した。この検証は制作メモを対象とし、音源を含む採用や複数操作が並ぶ場合の再試行は残る。

検証は [実Chromium試験](../../scripts/music-delete-crash-browser.cjs) に含む。MS22-A04とMS30-A02は引き続きopen。

Comp WAVは復旧済みの2テイクをクロスフェードした出力で検証した。書き込み途中のSIGKILLでは、音源と編集履歴を含む全ストアが保存前の状態に戻った。commit直後に終了した場合は、同じCompを直後に再試行すると保存済み音源と編集履歴IDを保持した。再選択した音源のSHA-256は保存前にレンダーしたCompと一致した。

## 2026-12-04 JSTの追試

起点は [Draft PR #731](https://github.com/puitoybox-cloud/nova-studio/pull/731) の
`19f046b4208f49840388125251346b9fed407b65`。

[Chromium強制終了試験](../../scripts/music-delete-crash-browser.cjs)で、ボーカルの区間音量補正、
長時間WAVのMix・Mastering、短尺PCM Masteringをそれぞれ確認した。
IndexedDBの書き込み中にSIGKILLした場合は、再起動後に全ストアが保存前の状態へ戻る。
commit直後に完了通知を受け取れない場合は、再起動後に同じ処理を適用しても、
新しい編集履歴・音声・Master設定を追加しない。処理前の音源ハッシュ、処理済み音声、
編集IDとSession IDを照合した。長時間WAVのMix・Masteringはcommit前のプレビューと
再起動後の設定による再レンダーのSHA-256も一致した。

ボーカル補正の他の入口、各Undo/Redoおよび複数操作をまたいだ再試行、
Intel Macのファイル保存とiCloud・外付けSSDなどは残存条件として扱う。
MS22-A04とMS30-A02の状態はopen。

## Draft PR #733の追試（2026-12-04 JST）

[実Chromiumの強制終了試験](../../scripts/music-delete-crash-browser.cjs)で、以下の保存を入口別に照合した。

| 入口 | 再起動後に照合した結果 |
|---|---|
| Harmony・Double・Chorus | IndexedDB書き込み途中のSIGKILLでは全ストアが保存前の状態に戻る。commit直後に終了した場合、直後の同一操作は保存済みのテイクを返す。原音・声部WAVのSHA-256、編集ID、Session ID、リビジョンと全ストアを比較した。Full WAV Archiveの復元後も3声部のWAVハッシュと履歴IDが一致した。 |
| 作業Checkpoint・完成Checkpoint・日次記録 | 書き込み途中のSIGKILLでは保存前の曲を保持した。commit直後のSIGKILLから再起動し、同じ内容を直後に再試行しても、既存の記録IDとreceipt IDを保持し、リビジョンや履歴が増えなかった。 |

再試行で再利用するのは、最後の保存と一致する場合。別の変更をまたいだ再試行、保存先切替、ネイティブ保存先、残る音声編集・書き出し・管理データの入口は引き続き要検証。MS22-A04とMS30-A02はopen。

## Draft PR #735の追試（2026-12-05 JST）

[自動Mixの実Chromium試験](../../scripts/music-auto-mix-browser.cjs)で、Sinsyの歌声、
コードに沿うハモリ、MIDI伴奏4本を使ったMixとMasterの書き出しを確認した。
IndexedDBのプロジェクト書き込み中にトランザクションを中断すると、保存前のプロジェクトと履歴に戻る。
確定後の完了通知を保留してChromiumを閉じ、同じプロファイルで再起動した。
自動Mixを再作成して保存すると、保存済みの作成履歴IDを再利用し、プロジェクト全体が一致した。
再起動後とFull WAV Archive復元後に、Mix・Masterの再出力のSHA-256を照合した。

同一の6音源で、固定レベルのMasterは −15.28 LUFS、自動Mix後のMasterは −14.79 LUFS。
コードに合わせたハモリを使うMasterは −14.54 LUFS、−1.00 dBTP、クリップ0サンプルだった。
既存の[強制終了試験](../../scripts/music-delete-crash-browser.cjs)も再実行し、2テストが成功した。
自動Mixの追試で注入した境界は書き込み中のトランザクション中断と確定後の通知喪失。

MS22-A04・MS30-A02はopen。保存先切替、別の変更をまたぐ再試行、残る音声編集・
書き出し・管理情報の入口、Intel Macのファイル保存先に関する検証が残る。

## Draft PR #736の追試（2026-12-05 JST）

[強制終了試験](../../scripts/music-delete-crash-browser.cjs)に、ボーカル区間の
半音変更と音長補正を同時に保存する入口を追加した。実Chromiumで書き込み中と
確定直後をそれぞれSIGKILLし、前者では全ストアが保存前へ戻ることを確認した。
後者は再起動後に同じ編集を適用し、確定済みの編集ID、Session ID、リビジョン、
元WAVのSHA-256と全ストアを照合した。

MS22-A04とMS30-A02には保存先切替、別操作を挟んだ再試行、残る書き出し・管理情報の入口と
Intel Mac上の実ファイル保存の照合が残る。

## Draft PR #737の追試（2026-12-05 JST）

- [実Chromiumの強制終了試験](../../scripts/music-delete-crash-browser.cjs)に、同じSessionの日次記録と作業Checkpointを交互に保存し、再実行するケースを追加した。同じ内容とSessionでは初回の履歴IDとプロジェクトの全内容を維持した。別Sessionでの同名Checkpointは新規記録した。
- [実SinsyとChromiumの自動Mix試験](../../scripts/music-auto-mix-browser.cjs)で、commit通知が失われた後にブラウザーを再起動し、日次記録を保存してから自動Mixを再実行した。Mix準備履歴と4本のMIDIステムは初回のIDを使った。
- Chromiumでは、保存ダイアログの戻り値に別々のOPFSファイルハンドルを渡して、同名Masterを二箇所に書き出した。各ファイルを読み戻し、同じSHA-256と二つの異なる書き出し履歴IDを確認した。二回目の出力後も最初のファイルを読み出せた。Full WAV Archive復元後の再出力と書き出し履歴も一致した。
- [実モデルのChromium試験](../../scripts/music-local-real-browser.js)で、1440・1180・820・390 CSS pxからローカルSkyTNT作曲、Sinsy歌唱、候補の組み直し、伴奏トラック、WAV出力、Archive音声のバイト一致を確認した。
- WorkではブラウザーからOSの保存先を選ぶネイティブダイアログ、外付けSSD、iCloud同期、Logic Proとの実ファイル往復、macOSのCommand+Q／ログアウトは確認できない。[Intel Macのチェックリスト](../../verification/music-intel-test-install-20261029.md)に操作と合格条件を記載した。

MS22-A04とMS30-A02はopen。残る書き出し・テイク差し替え・管理データの一部は、入口単位の書き込み中断と履歴照合が必要。

## 歌声の小節置換を再試行した結果（2026-12-05 JST）

元テイクと小節指定の候補から置換版を作る操作で、実ChromiumをIndexedDBの確定前と確定後にそれぞれ強制終了した。確定前は音声を含む全ストアが元に戻った。確定後は再起動して同じ元テイク・候補・設定を指定すると、初回のWAVと編集履歴IDを再利用した。保存したWAVのSHA-256、Session ID、プロジェクトと全ストアを照合した。[強制終了試験](../../scripts/music-delete-crash-browser.cjs)

確定後に完了通知だけを失うケースでは、新しい曲版を作らず確定済みの保存を認識した。画面からの採用、Undo／Redo、再読み込み、Archive復元の音声を幅1440・1180・820・390 pxで照合した。この再試行試験は小節置換を対象とし、音符の修正を同時に採用する経路の再試行は別途確認する。[Vocal画面の回帰試験](../../scripts/music-vocal-replacement-browser.js)

MS22-A04とMS30-A02はopen。音符を同時に修正した置換の再試行、全書き出し・管理データ入口の復旧、物理保存先の照合が残る。

## 音符修正を含む歌声テイク置換の追試（2026-12-07 JST）

実Sinsyで再生成した小節を、歌詞・読み・音程・音長の修正と一緒に保存した。UndoとRedoで
MIDIと歌詞を照合した後、Chromiumを終了して同じプロファイルで起動した。
同じ元テイク・候補・設定で再試行すると保存済みテイクIDを返し、履歴を含む
IndexedDB上のプロジェクトは再試行前と一致した。元音源・置換音源のSHA-256を
照合し、Full WAV Archive復元後も置換音源のSHA-256が一致した。
[実Sinsy・Chromium試験](../../scripts/music-live-vocal-correction-browser.cjs)

MS22-A04とMS30-A02はopen。音符修正を含む置換の書き込み途中と確定直後の強制終了、
書き出し・管理データの残る入口、Intel Macの物理保存先での照合を継続する。

## 自動バックアップの照合（2026-12-10 JST）

[欠落・短縮の修正](https://github.com/puitoybox-cloud/nova-studio/commit/4a30fbacf35d9b26728c1c17ab39f1bbc73045e5)を継承したうえで、手動の自動バックアップ確認は期限前でも最新Archiveのハッシュを比較する。ファイルが同じ長さで破損した場合、保護された新しい世代を保存・照合した後に保持方針を適用する。通常の定期確認は期限前の同じ長さのArchiveを毎回読み直さない。MS22-A04とMS30-A02はいずれもopen。

## 2026年12月15日 JST　再試行と利用許可の再検証

対象は [#744の実装](https://github.com/puitoybox-cloud/nova-studio/commit/61cf2a375ba1de0b5b03725c37ac00559944027b)。
追加試験は [music-delete-crash-browser.cjs](../../scripts/music-delete-crash-browser.cjs) に収録。Chromium 149の独立プロファイルで、プロセスグループをSIGKILLして同一保存領域を再度開いた。
外部の有料サービスは使っていない。

| 入口 | 確認した範囲 | 判定の境界 |
|---|---|---|
| 修正付きテイクの採用 | 歌詞「海」、読み「う」、音高65、音長360 tick。保存前後の中断、改名、再試行、元音源と候補・採用音源のSHA-256、Archive後の履歴を照合。音高を67に変更した再試行は拒否 | 強制終了用の音声は固定データ。実Sinsyの部分修正は別の試験 |
| 設定だけの復元 | 復元前後の中断、通知喪失、設定JSON再読込、再起動。過去のバックアップが同意撤回と利用実績を取り消さないことを確認 | 個別の操作は下記で別に検証 |
| 本人声の同意撤回 | voice-revoke を直接実行。確定前は全ストア不変、確定直後の再試行で撤回IDが一件。古い設定を読み込んでも生成不可 | 本人声の実学習は対象外 |
| 利用予約の確定と取消 | billing-run と billing-release を別々に中断。再実行して古い設定を読み込んでも同じ予約IDが一件。模擬利用額は確定4、取消0 | テスト用の既存予約。新規見積や実請求を含まない |
| 保存先指定による各WAV出力 | finalDownload から同じ書込・読戻し・履歴保存を通る。Master、Mix、Instrumental、Instrument-1、Vocal-Stem、Vocal-2の各バイト列を個別に試験 | ファイル選択の戻り値にはChromiumのOPFSハンドルを使用 |

WAV試験は全種類で同じ保存名を使った。書込半ばの中断では元ファイル、close後で履歴確定前の中断では出力SHA-256と元プロジェクト、履歴確定直後の中断では改名後の再試行で元の履歴IDが残ることを照合した。完了確認を削除できない場合でも、異なるフォルダーと新しいSessionの保存は独立して残る。通常の再保存も含めた4件の出力IDと編集ID、Session・日次を含む制作履歴、元PCMを完全Archiveからの復元後に照合する。

再現コマンド（実行可能なChromiumを CHROME_EXECUTABLE に設定）

```sh
node --test --test-name-pattern='corrected score and|settings-only recovery|\.wav survives|preserves a single decision' scripts/music-delete-crash-browser.cjs
```

### MS30-A02 の残件

既存の手動JSON、MIDI・WAV素材、Logic返送、録音、Comp、補正、Checkpoint、Session、Undo/Redoの検証範囲は前節までの各入口の記録を参照。今回のWAVの結果を他の形式へ転用しない。Package.zip と Manifest.json は出力元の版番号を含み、再作成時に内容が変わり得る。単独MIDIのブラウザーダウンロードでは保存先や書込完了を観測できない。これらの再試行と、設定のモデル登録・素材変更・利用予約作成の個別中断から履歴照合までの証拠が未完。MS30-A02 は open を維持する。

Intel Macではテスト用の曲で次の順に確認する。

1. MIDI入力を開き、文章モデルの自動検出と4トラックの名前を確認。文章モデルを使わず84音の1〜7番に「夢を追いかけ」「ゆ め を お い か け」を指定し、7音の表示、プレビュー、取消、再採用を確認。
2. Vocalで録音メーターとEdit takeを確認。別名保存後に終了し、再起動後の音程・歌詞・履歴を照合。
3. 本体、iCloud、外付けSSDの別の保存先から復元し、MIDIとWAVの内容、履歴の重複・欠落を確認。Logic Pro往復は単一WAVと複数Stemを分け、開始位置、長さ、割り当てを照合。

## 2026年12月15日 JST　ZIPとManifestの確定後の再試行

起点は [#744](https://github.com/puitoybox-cloud/nova-studio/pull/744) の 2425e86455858d61e74833ac294cd89ac8090e5e。実Chromium 149で、保存直後にプロセスを強制終了し、再起動してプロジェクトの表示名を変更した場合、Package.zip と Manifest.json は両方とも再試行で履歴が1件から2件になった。出力自体がプロジェクトの版番号を進めるため、同じ曲を再出力してもファイルの照合値が変わる。

今回の修正では、未確認の書き出しに限り、出力元の版番号を使って前回のファイルをメモリー上で再構築する。現行のプレビューは変更しない。保存先、出力形式、編集ID、Session、前回の照合値とファイルの全バイトが一致したときだけ完了を確認する。実際の曲名など、Logic向けの情報に含まれる変更は新規出力として扱う。保存先の内容だけが外部で変わっていた場合は書き込み前に中止する。

[実ブラウザー試験](../../scripts/music-delete-crash-browser.cjs) の再現コマンド

```sh
node --test --test-name-pattern='previous revision only' scripts/music-delete-crash-browser.cjs
```

- 半分書き込んだ時点での強制終了では元ファイルと全ストアが不変。ファイルを閉じて履歴保存に入る直前では出力SHA-256が一致し、全ストアは不変。
- 履歴確定直後の強制終了では再起動後に表示名を変え、再プレビューのSHA-256が元と異なることを確認。再試行時は書き込み0回、既存履歴1件、保存済みSHA-256不変。
- 通常の再保存、ゲイン変更、外部で変更したファイルの上書き防止、完全Archive復元後の元PCM・制作履歴・書き出し履歴を照合。

保存先が識別できる場合の試験。既存の版番号情報を持たない旧版の保留記録や、ブラウザーに依頼するだけのダウンロード、物理ディスクの永続性には適用しない。MS30-A02 は全経路の証拠が揃うまで open。

Song.mid についても最終出力画面の保存先指定で3か所の中断、完了確認の削除失敗、別フォルダー、別Session、復元後のMIDI・PCM・履歴一致を確認。独立したMIDIダウンロード操作は別経路。

## 2026年12月15日 JST　管理情報・音色・ダウンロードの再試行

起点は [Draft #745](https://github.com/puitoybox-cloud/nova-studio/pull/745) の 161cbbcf10e4c0ee6d6b684369fe164b8d4cef54。
[Chromium 149 試験](../../scripts/music-delete-crash-browser.cjs) で追加した30件の内訳を示す。
実機の個人データは使わず、操作ごとに独立したプロファイルとテスト用の曲を用意した。

| 対象 | 件数 | 操作と照合内容 |
|---|---:|---|
| 本人声・テスト利用の管理 | 10 | モデル登録・編集・削除、同意の記録、素材登録・解除・解析、単価と上限の設定、見積の予約・取消。確定した設定と再試行後の設定を日時とIDも含めて比較した。古い設定の取込後に完全Archiveを復元し、制作履歴と合成テスト音のSHA-256を照合した。 |
| 音色とサンプル | 4 | プリセット保存・複製・改名と素材名の変更。編集ID、Session、日次記録、リビジョン、MIDI、登録した音色と元PCMを復元後まで照合した。 |
| ブラウザーへのダウンロード依頼 | 10 | MIDI編集画面の全トラック出力、最終出力のPackage.zip、Manifest.json、Song.mid、Master、Mix、Instrumental、Instrument-1、Vocal-Stem、Vocal-2。実際のダウンロードを受け取り、各再試行でSHA-256と履歴IDが一致した。確認後のもう一度の操作には別IDを発行した。 |
| 曲と独立した設定 | 5 | 作業モード、お気に入り、表示項目、一般設定、初期化。設定以外の全ストアと同意撤回の記録を照合した。お気に入りは再起動時に選択済みなら再度反転しない。 |
| 音色の登録上限 | 1 | 31件から32件へ複製し、完了確認の削除失敗を注入した。再起動後に元の複製だけを確認でき、別の複製と確認後の33件目は拒否された。 |

最初の29件はIndexedDBの書き込み中と確定直後の2か所でChromiumをSIGKILLした。書き込み中の停止では全ストアが元の状態と一致した。残る1件は確定済みの音色を上限到達後も確認できることを別途検証した。

修正前は本人声モデルの登録、模擬予約、見積取消が二重になり、同意と解析の日時も更新された。音色の4操作では曲の版番号が再度増えた。MIDI編集画面、Package.zip、Master.wavでダウンロード履歴が1件から2件に増える問題も再現した。

保存した設定や曲と同じトランザクションで、完了確認に必要なIDを端末内に記録する。未確認の記録は曲のバックアップに含めない。ダウンロード依頼では、ユーザーがファイルを受け取れるよう再度ブラウザーに渡す。アプリが識別できる履歴とダウンロード先のファイルは別々に扱う。ファイルの有無や同名ファイルの重複はアプリから確認できない。実課金、本人声の学習、実機の物理ディスクは試験対象外。

再現コマンド（CHROME_EXECUTABLE にChromiumのパスを設定）

```sh
node --test --test-name-pattern='management recovery across|download request retains|instrument preset recovery|independent settings save|full preset library recovers' scripts/music-delete-crash-browser.cjs
node --test --test-name-pattern='pending model|pending reservation|delayed management' tests/music-studio-score-vocal-return.test.js
```

MS30-A02は継続。編曲WAVの追加・差替について、[既存の編曲試験](../../scripts/music-arrangement-wav-browser.cjs) のUndo・Redo・復元に加え、保存途中と確定直後の強制終了後に同じ候補を再採用し、音源IDと編集IDが重複しないことを照合する必要がある。Logic用音源の登録・割付も[通常のブラウザー試験](../../scripts/music-logic-instruments-browser.js)と中断試験を区別する。この2経路を今回確認した音色プリセットの結果で代用しない。MS22-A04の物理保存先は引き続き実機確認が必要。

## 2026年12月16日 JST　音声の保存とLogic用音源の編集

[Draft PR #747 の中断試験](https://github.com/puitoybox-cloud/nova-studio/actions/runs/49660970417/job/152959152450) で、コミット a3dd751 の強制終了試験54件が成功した。次の7件は今回の追加分。

- 編曲WAVの追加、選択範囲の差し替え、MIDIからのMix用WAV生成。再試行時の音源ID、履歴ID、MIDIと復元した音声のSHA-256を照合した。差し替え対象より前の音声は元データと一致した。
- Logic用音源の登録、個別割付、一括割付、取り消し。保存済みのベロシティ64が再試行で51に変わる不具合を修正した。確認後に改めて同じ変更を行うと51になる。

書き込み中と確定直後にそれぞれChromiumを強制終了した。前者で保存前の全ストア、後者で再試行後の曲、編集中のセッション、日次記録、編集履歴を照合した。復元先では曲と音声に新しいIDを発行する。未確認の操作は端末の設定ストアだけで管理する。

さらに長時間WAVの取り込み、譜面に合わせた歌声WAVの取り込み、編集済み歌声のMix用保存にも同じ中断試験を追加した。欠損音声の再登録は確定通知の消失後に保存内容を照合する。歌声の音量指定が異なる場合は別操作として扱い、保存済みの音声が破損していれば再利用しない。[54b150dの中断試験](https://github.com/puitoybox-cloud/nova-studio/actions/runs/49662541031/job/152964773214) は追加分を含む57件が成功した。[Nodeの全体回帰](https://github.com/puitoybox-cloud/nova-studio/actions/runs/49662540951/job/152964770635) は3,113件成功。以下の追加試験はPRの最新コミットの検査を参照。

選択した楽器をまとめて保存する場合は、確定した最後の音源と同じトランザクションで、保存済み楽器の順序、音源ID、編集ID、照合値を記録する。再開時にMIDI、使用するサンプル、選択順、各WAVの情報と実データを検証し、残る楽器から続ける。2楽器の1つ目の確定後、2つ目の書き込み中、2つ目の確定直後を順に中断するテストを追加した。通常の再保存は別の音源になる。

編曲WAVのUndo・Redoは操作対象のIDを指定する。再起動後、前のIDに対する同じ操作は拒否し、他の音源に操作を移さない。音符修正を伴う歌声候補は、元テイクと修正内容を照合し、元の譜面と歌詞を保持する。ここで使う音声は固定の試験データで、発音や歌唱品質の評価は含まない。

```sh
node --test --test-name-pattern='audio or Logic save recovers|selected stems resume' scripts/music-delete-crash-browser.cjs
node --test --test-name-pattern='recovering a missing WAV|pending vocal import' tests/music-studio-score-vocal-return.test.js
```

MS30-A02は継続。今回の試験は操作ごとに行い、全保存経路で制作履歴と保存内容が一致するかの判定は別途行う。Logic Pro本体、Intel Macでの保存や外付けドライブは未検証。
