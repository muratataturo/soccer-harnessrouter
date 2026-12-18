# 互換性と更新手順

| 製品 | 結合テスト対象 | 役割 |
| --- | --- | --- |
| TactixCore Code | 0.10.0 | `soccer-skill-candidate/v1` を生成 |
| Soccer Harness Router | 0.1.0 | 入力を選別し、プレビューまたは明示的な取り込みを実行 |
| Harness | 0.1.0 | 候補を受理し `soccer-skill-receipt/v1` を返却 |

この組み合わせのテストには Node.js 26.12.1 を使用します。各製品のリリース単位は独立です。
Router は `capabilities` が返す `soccer-harness-capabilities/v1` の `component`、
`provides`、`accepts` を確認します。製品の版番号が異なっても同じ形式を扱えます。
未知の契約版しかない場合は取り込みを開始しません。`doctor` は DB や実データに触れず、
対応する契約だけを確認します。

## データの境界

- [観察の例](../examples/observations.json) は合成データです。
  [候補の例](../examples/candidate.json) は対応する Code の出力例です。
  ハッシュは内容の照合に使います。作成者や評価結果を証明する署名ではありません。
- 候補は UTF-8 の JSON 1 件、最大 4096 バイトです。9 項目が正確に一致する必要があります。
  `evidence_count` は整数 3〜500、候補 ID とハッシュは小文字 16 進 64 桁です。
  新規 Skill のみ `baseline_sha256` は null です。状態は独立評価待ちに限定します。
- 受取証は `candidate_id`、`intake_id`、`parent_task_id`、`revision`、
  `deduplicated`、`reviewed` と `schema` を返します。レビュー済みの候補を再送しても
  履歴を初期化しません。取り込み後の結果不明時に自動再送は行いません。
- 子 CLI は OS の同じユーザーとして起動します。Router はシェルを通さず、固定の操作と引数を渡し、
  環境変数を限定します。指定した実行ファイル自体の信頼性は利用者が確認してください。

## リリース前の確認

1. 受け手が新しい形式を読めるようにしてから生成側を更新し、最後に Router を更新します。
   形式を壊す場合は契約のメジャー番号を上げます。移行中は旧版を維持します。
2. `npm version X.Y.Z --no-git-tag-version --ignore-scripts` で manifest と lockfile を更新し、
   変更履歴に影響と移行手順を記載します。同一契約での修正は patch、機能追加は minor にします。
3. 以下を実行します。結合テストには両方の CLI の絶対パスを環境変数で指定します。
   すべての作業領域と DB は一時ディレクトリに作り、終了時に破棄します。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:integration
npm pack --dry-run --ignore-scripts
```

4. PR の受入後に対象 commit に対して `vX.Y.Z` を付けます。障害時は直前の検証済み版を再インストールし、
   `doctor` で再確認します。Router は固有の DB を持たず、切戻しで既存の受付記録を削除しません。
