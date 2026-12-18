# Soccer Harness Router

サッカー分析で繰り返し見つかった課題を、ローカルのレビュー待ち一覧に渡す CLI です。
たとえば「試合映像の時刻が根拠から抜けている」という所見を 3 回確認したとき、
対象の Skill、変更前後のハッシュ、根拠の件数を確認し、改善候補を 1 件登録できます。

```mermaid
flowchart LR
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

### エラーから復帰する

| エラー | 確認すること |
| --- | --- |
| `PROBE_FAILED` / `INCOMPATIBLE_CLI` | Node.js の版、CLI の場所、各 CLI の `capabilities` を確認します。 |
| `EXPORT_FAILED` / `CANDIDATE_MISMATCH` | Code で現在の基準版と候補 ID を確認し、必要に応じて再スキャンします。 |
| `SKILL_CANDIDATE_CONFLICT` | 同じ ID の既存内容を調べます。既存の履歴は保たれます。 |
| `RECEIPT_UNCONFIRMED` | 保存済みの可能性があります。同じ ID、workspace、保存先で再度実行します。 |

成功は標準出力へ、エラーは標準エラーへ JSON で返します。終了コードは成功が 0、
連携や入力の失敗が 1、コマンドの引数の誤りが 2 です。

[変更履歴](CHANGELOG.md) · [ライセンス](LICENSE)
