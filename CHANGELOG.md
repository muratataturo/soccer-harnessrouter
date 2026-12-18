# Changelog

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
