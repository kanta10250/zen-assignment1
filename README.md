# zen-assignment1

NNチャットを元にした、Node.js / PostgreSQL のチャットアプリです。
Basic認証、投稿・編集・削除、テーマ切り替えに対応しています。

## 起動

DockerとDocker Composeを使用します。

```sh
cp .env.example .env
docker compose up --build
```

依存パッケージのインストール、Prismaクライアントの生成、DBの初期化後に
<http://localhost:8003/posts> を開いてください。
DBの起動完了を待ってからアプリを起動します。

DBは従来と同じ `../nn-chat-db` に保存されます。
既存データを使用する場合、`.env` の `POSTGRES_PASSWORD` はDB作成時の値に合わせてください。
変更する場合は英数字・ハイフン・アンダースコアを使用してください。
`.env` はGitに登録されません。

ログインユーザーは `users.htpasswd` で管理しています。
Apacheの `htpasswd` コマンドが利用できる環境では、次の操作で自分のユーザーを追加できます。
パスワードは対話形式で入力します。追加後はアプリを再起動してください。

```sh
htpasswd -B users.htpasswd yourname
docker compose restart app
```

停止するには `docker compose down` を実行します。DBのファイルは残ります。

## テスト

```sh
docker compose exec app yarn test
```

Dockerを使わずテストする場合はNode.js 22とYarn 1を使用します。テスト用DBは不要です。

```sh
yarn install --frozen-lockfile
yarn prisma generate
yarn test
```

## パスワード生成

```sh
node password-generator.js
```

暗号学的な乱数を使用し、英小文字・英大文字・数字を含む12文字を生成します。

## 投稿の編集

自分の投稿に表示される「編集」を押すと、現在の本文が入力された編集画面を開きます。
本文を修正して「保存」を押すと、一覧に戻ります。Ctrl(Command)+Enterでも保存できます。
「キャンセル」を押すと、内容を保存せず一覧に戻ります。

編集できるのは投稿した本人だけです。管理者も他の人の投稿は編集できません。
投稿者・投稿日時・表示順は維持し、本文だけを更新します。
空文字・空白だけの本文は保存せず、編集画面にエラーを表示します。
編集中に対象の投稿が削除された場合は、保存時に404を返します。

## 投稿フォームの仕様

投稿・編集・削除には、ユーザーに紐づいた有効期限30分のワンタイムトークンを使用します。
使用済み・期限切れのフォームは再読み込みしてください。
同じユーザーが別タブでページを開いた場合も、最後に開いたフォームが有効になります。
編集画面を開くと、それ以前に開いていた一覧のフォームも無効になります。
トークンのハッシュと有効期限はDBに保存し、検証と消費を単一の削除クエリで行います。
Vercelで複数のFunctionインスタンスが動く場合も、同じフォームを一度だけ使用できます。
フォームの送信サイズは64KiBまでです。

## Vercelへの公開

Vercel Functionsと、SupabaseのPostgreSQLを使用する構成です。
Dockerの起動には引き続き `docker compose up --build` を使用します。
Vercelでは `api/index.js` から同じ認証・ルーター・Pug画面を呼び出します。
開発用の `Dockerfile` と `compose.yaml` は `.vercelignore` で除外し、コンテナとしての自動ビルドを防ぎます。
`.env.example` はローカルDocker用の設定例です。以下の公開用設定の実際の値は、VercelのEnvironment Variablesへ登録します。

1. Supabaseで公開用のPostgreSQLを作成します。
2. Supabaseの直接接続URL（IPv4環境ではSession Poolerの5432番）を `DIRECT_DATABASE_URL` に設定し、`yarn db:deploy` でマイグレーションを適用します。初回は空のDBを使用します。
3. 下記の手順で、既存の投稿データを空の公開用DBへコピーします。
4. VercelにこのGitHubリポジトリをインポートし、下記の環境変数を設定します。
5. 公開するブランチを選んでデプロイします。ビルド設定は `vercel.json` にあります。

| Vercelの環境変数 | 設定する値 |
| --- | --- |
| `DATABASE_URL` | SupabaseのTransaction Pooler接続URL（6543番）。`sslmode=require&pgbouncer=true&connection_limit=1` を使用 |
| `BASIC_AUTH_USERS` | `htpasswd -nB admin` で生成する `ユーザー名:bcryptハッシュ`。複数ユーザーは改行で区切る |
| `NODEJS_HELPERS` | `0`。既存のHTTPストリームでフォームを読み込むため |

公開用の認証情報は環境変数から読み込みます。`users.htpasswd` はローカル用です。
既存の投稿を引き続き本人が編集するには、公開用にも同じユーザー名を設定してください。
`/` にアクセスすると `/posts` に移動します。
ビルドではPrismaクライアントを生成します。公開用DBの変更履歴は `prisma/migrations` で管理し、デプロイ前に `DIRECT_DATABASE_URL` を設定した環境で `yarn db:deploy` を実行します。ローカルDockerは従来の `db push` を使用します。既存テーブルがあるDBへ初回マイグレーションを適用する場合は、リセットせずにベースライン登録を行ってください。
PreviewとProductionでは別のDBを使用し、それぞれの接続先で初期化します。まずPreviewで投稿・編集・削除・認証を確認してから本番へ反映します。
SupabaseはDBとして利用します。マイグレーションで両テーブルのRLSを有効にし、公開API用のポリシーは作成しません。Prismaはテーブル所有者の接続でアクセスし、編集権限はアプリ側で検証します。SupabaseのData APIを利用しない場合は無効化してください。

### ローカルの投稿データを移す

ローカルDBを起動した状態で、投稿のデータとID採番用シーケンスをエクスポートします。
`.local/` はGitとVercelへのアップロード対象から除外しています。

```sh
mkdir -p .local/backups
docker compose exec -T db pg_dump -U postgres -d nn_chat \
  --data-only --no-owner --no-acl --table='public."Post"' \
  > .local/backups/posts-data.sql
chmod 600 .local/backups/posts-data.sql
```

初回マイグレーション適用済みで投稿が0件の公開用DBへ、Supabaseの直接接続URLまたはSession Pooler（5432番）を使ってインポートします。
接続URLは環境変数 `DIRECT_DATABASE_URL` に設定し、シェル履歴やGitへ保存しないでください。
PostgreSQLの `psql` コマンドが必要です。

```sh
psql "$DIRECT_DATABASE_URL" --single-transaction --set ON_ERROR_STOP=1 \
  --file .local/backups/posts-data.sql
```

投稿ID・投稿者・投稿日時・本文を引き継ぎます。ローカルの元データは残ります。
インポート後は件数と内容を確認し、公開先で新しい投稿ができることも確認してください。
使用中のフォーム用トークンはコピーせず、公開先で発行し直します。

構成の判断理由は [ADR 0001](docs/adr/0001-vercel-hosting.md) に記録しています。
