# Soccer Harness Router

分析対象と手元の素材から Skill を選び、計画を確認してから実行する CLI です。
分析後に繰り返し見つけた課題を、ローカルのレビュー待ち一覧にも渡せます。
たとえば「根拠に映像の時刻がない」という所見を 3 回確認したら、
対象の Skill、変更前後のハッシュ、根拠の件数を確認し、改善候補を 1 件登録できます。

```mermaid
flowchart LR
  F[対象と台帳または映像] --> G[Code で計画を確認]
  G -->|--execute と照合値| H[分析して HTML と根拠を照合]
  A[Code で確認済みの観察を集計] --> B[Router で候補を照合]
  B --> C[プレビュー]
  B -->|明示的な --apply| D[Harness のローカル受付]
  D --> E[親タスクと revision を含む受取証]
```

## 手元で試す

Node.js 22.19 以上を使います。外部パッケージ、API キー、ログインは不要です。

```sh
node bin/soccer-harnessrouter.mjs plan < examples/candidate.json
npm test
```

`applied: false` はプレビューです。`plan` は標準入力だけを読み、他の CLI や DB に接続しません。
どこからでも起動するには、このリポジトリで次を実行します。

```sh
npm install --global --ignore-scripts --install-links .
soccer-harnessrouter --version
```

## 分析する

[TactixCore Code](https://github.com/muratataturo/tactixcore-code) の実行ファイルと、
分析用の作業領域を用意します。分析には Harness やレビュー用 DB は不要です。

```sh
export SOCCER_CODE_CLI="$(command -v tactixcore-code)"
export PLAYGROUND=/path/to/playground
soccer-harnessrouter doctor
soccer-harnessrouter analyze --playground "$PLAYGROUND" --team team-a --game match-1 --input own.json
```

`doctor` の `analysis_available` が true なら分析の計画を取得できます。
Code 0.12.0 以降で `readiness_available` が true の場合は
`soccer-harnessrouter doctor --playground "$PLAYGROUND"` で 5 経路の準備状況も確認できます。
使いたい Skill の `missing` に項目があれば [Code の導入手順](https://github.com/muratataturo/tactixcore-code)
を確認してください。診断ではキーや試合データを調べず、エンジンも起動しません。

`analyze` は最初に Code の `--dry-run` を実行します。
共通の `--playground DIR --team ID` に次の引数を加えてください。

| 分析対象 | 追加の引数 | Skill |
| --- | --- | --- |
| 自チーム | `--game ID --input own.json` | `soccer-ownteam` |
| 対戦相手 | `--game ID --input opponent.json --opponent ID` | `soccer-opponent` |
| 選手 | `--game ID --input player.json --player ID` | `soccer-player` |
| 自チームの監査済み映像 | `--video MATCH` | `own-team-match-review` |
| 対戦相手の監査済み映像 | `--opponent ID --video MATCH` を使い、映像は合計 1〜3 本 | `opponent-scouting-gameplan` |

台帳は [Code の入力形式](https://github.com/muratataturo/tactixcore-code/blob/main/docs/analysis-inputs.md)
で用意します。映像は監査済みバンドルに登録した MP4 または Veo・YouTube の URL を指定します。
複数試合では `--video` を繰り返します。候補が複数あるときは `--review-bundle DIR` で指定します。
Router からサンプル抽出や外部への映像送信を許可する操作はできません。

### 計画を確認して実行する

`status` が `planned` のときは、まだ分析を開始していません。
Skill、対象の ID、Code の版、試合一覧を確認し、`plan_sha256` を
`PLAN_SHA256` に設定して同じコマンドに追加します。信頼できる Code と作業領域を使ってください。
台帳による分析では既存エンジンが外部モデルを使い、料金が発生することがあります。

```sh
soccer-harnessrouter analyze --playground "$PLAYGROUND" --team team-a --game match-1 \
  --input own.json --execute "$PLAN_SHA256"
```

実行時は Router と Code がそれぞれ計画を再照合します。完了時は Code の
`reports verify` で出力を照合し、`status` が `verified` となります。
`directory` の下にある `report` と `evidence` を確認してください。
後日再確認する場合は実行結果の `run_sha256` を別に保管します。
ここで確認できるのはファイルの整合性です。映像の内容、選手の本人確認や戦術判断にはコーチの確認が必要です。

```sh
tactixcore-code reports verify --directory "$RUN_DIR" --expected-run-sha256 "$RUN_SHA256"
```

## 実際の候補を確認する

1. [TactixCore Code](https://github.com/muratataturo/tactixcore-code) を用意し、
   CLI の絶対パスを指定します。npm が作る実行ファイルへのリンクも使えます。
   Router は指定した JavaScript を現在の Node.js で実行します。信頼できる CLI を選んでください。
2. `PLAYGROUND` に管理済みの `.local/autonomy/` がある作業領域を指定します。
   `improve scan` が返した 64 桁の `candidate_id` を `CANDIDATE_ID` に設定します。

```sh
export SOCCER_CODE_CLI="$(command -v tactixcore-code)"
soccer-harnessrouter doctor
tactixcore-code improve scan --playground "$PLAYGROUND" --observations "$OBSERVATIONS"
soccer-harnessrouter review --playground "$PLAYGROUND" --candidate "$CANDIDATE_ID"
```

Code は現在の Skill と保存済みの候補を照合します。Router は所見と Skill の組み合わせ、
候補 ID、根拠数、契約版を確認します。動画、トレース ID、自由記述、Skill 本文を渡しません。

## ローカルでレビュー待ちに登録する

対応する Harness を使える環境では、両方の CLI が動く Node.js を選択します。
動作確認した組み合わせは [互換性と更新手順](docs/compatibility.md) にあります。
登録済み workspace とその保存先を明示します。

```sh
export SOCCER_HARNESS_CLI="/absolute/path/to/tactixcore-harness"
soccer-harnessrouter doctor
soccer-harnessrouter review --playground "$PLAYGROUND" --candidate "$CANDIDATE_ID" \
  --apply --project "$PROJECT" --state-dir "$STATE_DIR"
```

受取証の `parent_task_id` と `intake_id` で候補を追跡できます。
同じ保存先に同じ候補を再送すると `deduplicated: true` になります。
モデル呼び出し、Skill の有効化、GitHub への公開は行いません。
環境変数の代わりに `--code PATH` と `--harness PATH` も使えます。

## エラーから復帰する

| エラー | 確認すること |
| --- | --- |
| `PROBE_FAILED` / `INCOMPATIBLE_CLI` | Node.js の版、CLI の場所、各 CLI の `capabilities` を確認します。 |
| `ANALYSIS_PLAN_FAILED` | 入力形式、監査済みの素材、Code 側の `run … --dry-run` を確認します。 |
| `ANALYSIS_PLAN_CHANGED` / `ANALYSIS_SCOPE_MISMATCH` | `--execute` を外し、対象と計画を再確認します。 |
| `ANALYSIS_UNCONFIRMED` | 実行済みの可能性があります。再実行前に出力先と `engine.log` を確認します。 |
| `EXPORT_FAILED` / `CANDIDATE_MISMATCH` | Code で現在の基準版と候補 ID を確認し、必要に応じて再スキャンします。 |
| `SKILL_CANDIDATE_CONFLICT` | 同じ ID の既存内容を調べます。既存の履歴は保たれます。 |
| `RECEIPT_UNCONFIRMED` | 保存済みの可能性があります。同じ ID、workspace、保存先で再度実行します。 |

成功は標準出力へ、エラーは標準エラーへ JSON で返します。終了コードは成功が 0、
連携や入力の失敗が 1、コマンドの引数の誤りが 2 です。

[変更履歴](CHANGELOG.md) · [ライセンス](LICENSE)
