# Changelog

## 0.2.12

- **競合最新 PR 反映マラソン Batch 3（R151–R170）**:
  - `src/router.mjs`: 重複プロトコル拒否（`t3code#62643`）、パーセントエンコード traversal 拒否（`hermes-agent#174185`）、`checkReadiness()` 単一 `Map` 化（`t3code#62669`）、`closed()`/`protocols()` 直接ループ化（`orca#76677`）。
  - `src/transport.mjs`: `directory()` 空/非文字列即拒否（`orca#76713`）、`PATH`/`HOME`/`XDG_CONFIG_HOME` の相対パス排除（`hermes-agent#174259`）、`ETIMEDOUT` 明示エラー（`hermes-agent#174069`）。
  - `src/analysis.mjs`: `engineEnvironment()` 制御文字・空値・相対 `PATH` 除外、`invoke()` シグナル終了検証・即時バッファ解放（`orca#76694`）、出力先 symlink 拒否（`orca#76687`）。
  - `src/cli.mjs`: 空白のみオプション値拒否、`readCandidate()` バッファ即時解放・非オブジェクト拒否。

## 0.2.2

- `safeGitEnv` を `src/transport.mjs` に共通化し、`GIT_TERMINAL_PROMPT=0` / `GIT_CONFIG_NOSYSTEM=1` / `GIT_NO_LAZY_FETCH=1` を追加しました。
- `reports verify` 子プロセス起動にも `safeGitEnv` を伝播し、Code / Harness と安全 Git 環境契約を揃えました。

## 0.2.1

- 子 CLI・分析エンジン起動環境に Git メンテナンス嵐防止ガード（`maintenance.auto=false` / `gc.auto=0`）を伝播しました（T3 Code #59956）。
- `analysis.mjs` で標準出力が上限（32 KiB）を超えた時点で保持済みチャンク配列を即時解放し、不要なメモリ保持を抑えるようにしました（Orca #73843）。

## 0.2.0

- `analyze` が対象と素材に合わせて 5 種類の Skill を選び、計画を表示します。
- `--execute PLAN_SHA256` で確認済みの計画を実行し、実行記録と HTML・根拠を照合します。
- `doctor` に `analysis_available` と `readiness_available` を追加しました。
  対応する Code では `--playground DIR` で不足項目を確認できます。Code 0.10.0 との候補レビューも維持します。
- 分析を使うときは Code を 0.11.0 以降の対応版に更新してください。既存の DB 移行は不要です。

## 0.1.0

- `plan` で合成データを使ったオフライン確認に対応。
- `doctor` で各 CLI の製品版と対応契約を照合。
- `review` で候補をプレビューし、明示的な `--apply` でローカルのレビュー待ちに登録。
- 同じ候補の再送と、書き込み後の結果不明を区別する受取証を追加。
