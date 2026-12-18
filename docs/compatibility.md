# 互換性と更新手順

| 製品 | 結合テスト対象 | 役割 |
| --- | --- | --- |
| TactixCore Code | 0.10.0 | `soccer-skill-candidate/v1` を生成 |
| TactixCore Code | 0.11.0 | 上記に加えて `soccer-analysis-plan/v1` と `soccer-verified-report/v1` に対応 |
| TactixCore Code | 0.12.0 | 上記に加えて `soccer-code-readiness/v1` によるローカル診断に対応 |
| Soccer Harness Router | 0.2.0 | 分析計画・実行、候補のプレビュー・取り込みを別々に判定 |
| Harness | 0.1.0 | 候補を受理し `soccer-skill-receipt/v1` を返却 |

この組み合わせのテストには Node.js 26.12.1 を使用します。各製品のリリース単位は独立です。
Router は `capabilities` が返す `soccer-harness-capabilities/v1` の `component`、
`provides`、`accepts` を確認します。製品の版番号が異なっても同じ形式を扱えます。
未知の契約版しかない場合は取り込みを開始しません。`doctor` は DB や実データに触れず、
対応する契約だけを確認します。

| doctor の項目 | 必要な機能 |
| --- | --- |
| `analysis_available` | Code による分析計画とレポート検証 |
| `readiness_available` | Code による作業領域の診断。必要な場合のみ `doctor --playground DIR` で照会 |
| `preview_available` | Code による改善候補の出力 |
| `import_available` | 上記の出力と、Harness による候補の受付・受取証の返却 |

分析と候補レビューは独立しています。分析結果を自動でレビューに送りません。
計画の照合は作業領域、対象、入力台帳、解決済みの引数、実行版を対象にします。
動画本体や Python 環境を丸ごと固定する機能はありません。
同じ計画での再実行は新しい分析になります。確認できない分析を自動再試行しません。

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
- 作業領域の診断では Python の有無の確認に `PATH` を渡し、所定の不足項目のみを返します。
  計画照会時には Studio キャッシュ参照用の `HOME` と `XDG_CONFIG_HOME` を許可します。
  分析の実行時には `PATH`、`LANG`、`TMPDIR` も渡します。台帳経由の ADK 実行に限り、
  Code が使う Google Cloud 設定と Google・Gemini・YouTube の認証用変数を許可します。
  `NODE_OPTIONS`、OpenRouter キー、GitHub の環境変数は引き継ぎません。
- `soccer-analysis-route/v1` の計画出力には元映像の URL やパスを含めません。
  実行後にはローカルの出力先やハッシュが含まれます。ID と合わせて私有の領域で保管してください。

## リリース前の確認

1. 受け手が新しい形式を読めるようにしてから生成側を更新し、最後に Router を更新します。
   形式を壊す場合は契約のメジャー番号を上げます。移行中は旧版を維持します。
2. `npm version X.Y.Z --no-git-tag-version --ignore-scripts` で manifest と lockfile を更新し、
   変更履歴に影響と移行手順を記載します。同一契約での修正は patch、機能追加は minor にします。
3. 以下を実行します。`test:analysis` には `SOCCER_CODE_CLI` と Python 3.11 以上を用意します。
   映像の 2 経路は同梱の Python 処理にダミー素材を渡します。台帳の 3 経路は代替エンジンを使います。
   `test:integration` は候補取り込み用に `SOCCER_HARNESS_CLI` も必要です。
   どちらも一時領域だけで検証し、`SOCCER_ROUTER_CLI` を設定すればインストールした Router で実行できます。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:analysis
npm run test:integration
npm pack --dry-run --ignore-scripts
```

4. PR の受入後に対象 commit に対して `vX.Y.Z` を付けます。障害時は直前の検証済み版を再インストールし、
   `doctor` で再確認します。Router は固有の DB を持たず、切戻しで既存の受付記録を削除しません。
