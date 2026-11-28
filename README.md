# zen-assignment1

NNチャットを元にした、Node.js / PostgreSQL のチャットアプリです。
Basic認証、投稿・削除、テーマ切り替えに対応しています。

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

## 投稿フォームの仕様

投稿と削除には、ユーザーに紐づいた有効期限30分のワンタイムトークンを使用します。
使用済み・期限切れのフォームは再読み込みしてください。
同じユーザーが別タブでページを開いた場合も、最後に開いたフォームが有効になります。
トークンはメモリに保持するため、単一のアプリプロセスで動かす構成です。
アプリを再起動した場合もページの再読み込みが必要です。
フォームの送信サイズは64KiBまでです。
