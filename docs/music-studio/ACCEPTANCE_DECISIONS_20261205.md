# Music Studioの受入に必要な判断

確認日 2026年12月5日（日本時間）。[残り25項目](FORMAL_ACCEPTANCE_REMAINING_20261204.md)と[正式要件台帳](MACLESS_REQUIREMENTS_V1.md)に基づく。各行の完了には、方針の確定後に示した開発と検証が必要。

## ティアの判断が必要な5項目

| 要件ID | 判断が必要な理由 | 選択肢と長所・短所 | 推奨と判断後の開発・受入への影響 |
|---|---|---|---|
| MS03-A04 音声の拍子 | 3拍子と6拍子のように同じ音から複数の数え方ができる。誤った拍子を採用すると小節位置がずれる。 | 有力案だけを表示して確認する方式は誤確定を抑えられ、曖昧な素材では一手間増える。候補を広く出す方式は拾える曲が増え、手で比較する回数も増える。 | 有力案を確認して適用。実演素材で精度と保留率を測定し、曲中で拍子が変わる場合も手で直して再開できることを検証すると1項目の受入につながる。 |
| MS03-A05 音声の曲構成 | Bメロとサビの境目は制作上の意図でも変わり、自動確定すると編集範囲がずれる。 | 境界の候補を出して確認する方式は意図した範囲を守りやすく、確認操作が必要。候補を多く表示する方式は見落としを減らせる一方、ノイズや短い間奏も候補に混ざりやすい。 | 境界候補から選び、手で動かせる方式。注釈付き実曲で誤検出・修正・再開を照合すると1項目の受入につながる。 |
| MS17-A02 実演の採譜 | 音程だけ合っても、鳴り始めや長さがずれると編集時間が増える。何を合格とするか決める必要がある。 | 音符一致率に加えて手直し時間を測ると制作での使いやすさを判断でき、録音と正解の譜面が必要。音符一致率だけなら早く測れるが、実際の負担が残る。 | ピアノ・歌声・ギター・ベースで、単音と和音を分けて音符一致率、タイミングずれ、手直し時間を測る。基準を決め、別の実演素材で満たせば1項目の受入につながる。 |
| MS27-A02 モデル交換 | 更新後のモデルが以前と同じ入力や保存済みプロジェクトに対応するかで、交換時に許す範囲が変わる。 | 対応を確認した版だけに切り替える方式は既存曲を守りやすく、導入が遅くなる。広く入れ替えを許す方式は試しやすいが、曲の再開や再生成が止まる可能性がある。 | 対応を確認した版だけ有効にし、旧版を選べるようにする。実モデルで交換、互換拒否、旧版復帰と既存曲の保持を確認すると1項目の受入につながる。 |
| MS27-A04 モデル更新時の品質 | 新モデルが動いても、日本語や音楽の品質が落ちる場合がある。使用開始の条件を決める必要がある。 | 既存基準を満たした候補だけ採用すると品質を守りやすく、更新に時間がかかる。試用中の結果も制作に使える方式は比較が早いが、低品質の生成結果が本番曲に入る。 | 候補を別に試し、既存基準と未使用の課題に合格してから切り替える。低品質候補の拒否、旧版への復帰、既存曲の同一性まで確認すると1項目の受入につながる。 |

## モデル・利用許諾・契約の8項目

| 要件ID | 無料で進める選択肢と残る検証 |
|---|---|
| MS14-A05 本人声 | 本人が許諾した録音を使い、ローカル学習する方式を優先。RVCのコードはMIT。採用する初期重みや特徴抽出器は個別の許諾を確認し、学習、生成、保存・再開、同意撤回後の停止を検証する。商用利用できる一式は確認できていない。[RVC公式](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI) |
| MS16-A02 6ステムの保存・移行 | 無料候補のSpleeterは、公式論文がコードと学習済みモデルをMITと説明している。公式の最大は歌声・ドラム・ベース・ピアノ・その他の5ステムで、独立したギターを含む6ステム要件は満たせない。Demucsは6ステム候補があるが、商用に使える重みの許諾は確認できていない。[Spleeter論文](https://github.com/deezer/spleeter/blob/master/paper.md)・[Demucsモデル一覧](https://github.com/facebookresearch/demucs#readme)・[重みに関する開発者回答](https://github.com/facebookresearch/demucs/issues/327) |
| MS16-A03 分離の失敗・取消 | 6ステムの権利を確認できたモデルで、処理中の取消、失敗、再開と原音のSHA-256を検証する。当面はLogic等で権利を持つ個別WAVを手動で受け渡せる。[正式要件台帳](MACLESS_REQUIREMENTS_V1.md) |
| MS25-A04 配布依存 | 同梱する実行ファイル・重み・素材ごとの許諾と表示義務を確認する。Developer ID署名と公証を使う正式配布にはApple Developer Programが必要で、公式年会費は99米ドル相当。日本での請求額は登録画面で確認する。無償の検証配布では実機テストを継続できる。[Apple登録案内](https://developer.apple.com/help/account/membership/program-enrollment)・[公証の資料](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) |
| MS26-A02 料金の事前表示 | ローカル実行はAPI料金なし。比較候補のGemini 3.1 Flash-Liteでは、有料枠の標準単価がテキスト等の入力100万トークンあたり0.25米ドル、出力100万トークンあたり1.50米ドル。採用時はモデル名と単価を照合し、送信前の見積を検証する。[Google公式料金](https://aistudio.google.com/docs/pricing) |
| MS26-A03 上限・予約 | 課金枠に進む場合は、アプリ側で送信前の見積額を予約し、設定した上限を超える依頼を止める。Providerの課金額と照合できるテスト契約が必要。[Google公式課金案内](https://ai.google.dev/gemini-api/docs/billing) |
| MS26-A04 Provider別の使用量 | 採用Providerの取得可能な使用量に合わせて、依頼、結果、請求を照合する。ローカル実行中は外部API料金が発生しない。未公開の制作素材を送る場合は、無料枠と有料枠のデータ利用の違い、入力素材の権利、出力利用条件を確認する。[Gemini API利用規約](https://ai.google.dev/gemini-api/terms) |
| MS26-A05 失敗・取消の精算 | 成功・失敗・取消ごとに、アプリ内の仮予約額と実際の請求額を照合する。取消時の請求はProviderの仕様を実請求で確かめる。正式受入には採用先とテスト請求が必要。[Google公式課金案内](https://ai.google.dev/gemini-api/docs/billing) |

有料APIは将来の比較候補。現時点では購入・契約なしで、ローカル生成を継続できる。

## 2026年12月9日の再確認

- 作曲には SkyTNT TV2O Medium の公開ONNXと既存のローカル実行経路を使用する。旧 SkyTNT midi-model もApache-2.0の比較候補。今回は実機試聴で指摘された箇所を切り分けるため、同じモデル出力に前後の旋律補正を適用して比較する。歌詞用の Qwen2.5-1.5B-Instruct-GGUF も公式モデルカードではApache-2.0。[TV2O Medium](https://huggingface.co/skytnt/midi-model-tv2o-medium)・[旧SkyTNT](https://huggingface.co/skytnt/midi-model)・[Qwen公式](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF)
- MS14-A05は、ティアが許諾した録音だけを使う端末内学習を候補とする。RVC本体のMITに加え、初期重み・特徴抽出器・音高推定器の個別ライセンスが揃う構成だけを商用候補にする。候補一式の許諾と本人の実生成は未確認。[RVC公式ライセンス](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI/blob/main/LICENSE)・[学習手順](https://github.com/RVC-Project/Retrieval-based-Voice-Conversion-WebUI/blob/main/docs/en/training_tips_en.md)
- MS16-A02・A03は、許諾条件を確認しやすいSpleeterの5ステムと、許諾済み素材から別に取得するギターWAVを併用できる。自動6分離の受入条件には、独立ギター出力を持つ重みと実素材検証が必要。第三者がDemucsを別の形式に変換した重みの表示も、上流重みの商用配布許諾の証拠には使えない。[Spleeter論文](https://github.com/deezer/spleeter/blob/master/paper.md)・[Demucs開発元の論点](https://github.com/facebookresearch/demucs/issues/327)
- MS25-A04は端末内モデルの取得・表示義務、依存のライセンス、Developer ID署名と公証を配布構成ごとに確認する。Apple Developer Program公式価格は年99米ドル。MS26-A02〜A05は端末内実行を維持するとAPI料金は発生しない。外部有料機能の4要件を受け入れるには、採用先と実請求の照合が必要。[Apple公式](https://developer.apple.com/get-started/)・[Apple公証](https://developer.apple.com/documentation/notaryapi)・[Google公式料金](https://ai.google.dev/gemini-api/docs/pricing?hl=en)

## 2026年12月10日 JSTの追加調査

MS14-A05の歌唱用代替候補としてDiffSingerを確認した。実装のライセンスはApache-2.0。声庫・学習素材・初期重みの許諾は配布物ごとに確認し、本人の同意、公開利用と再配布の範囲まで照合する。現状は既存のSinsyで発音・音程・タイミングの比較を進める。[OpenVPI DiffSingerのライセンス](https://github.com/openvpi/DiffSinger/blob/main/LICENSE)

MS16-A02・A03は、まず権利のあるギターWAVを別に用意できる素材でSpleeterの5系統との組み合わせを検証できる。独立ギターを含む自動6分離には採用重みの商用許諾が必要。MS26-A02〜A05は、端末内の生成を使う範囲ならAPI料金と契約を避けられる。有料サービスの4条件は、採用を決めた場合に実請求で検証する。[Spleeter論文](https://github.com/deezer/spleeter/blob/master/paper.md)・[Demucsの重みの論点](https://github.com/facebookresearch/demucs/issues/327)・[Google公式料金](https://ai.google.dev/gemini-api/docs/pricing)
