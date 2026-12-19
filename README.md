# 活動報告サイト

写真と文章で活動を記録するサイトです。ビルドツールや外部ライブラリは使っていません(HTML / CSS / JavaScript のみ)。

- 背景は WebGL シェーダで描く流体アニメーション。開いた報告の表紙写真から色を取り出し、背景の色が変わります
- 一覧 ⇄ 詳細は View Transitions API で写真がそのまま拡大・縮小してつながります
- タグ絞り込み・キーワード検索、写真ギャラリー、拡大ビューア(スワイプ・矢印キー対応)
- 「動きを減らす」設定の端末ではアニメーションを止めます

## 公開のしくみ

`main` に変更が入るたびに GitHub Actions が `gh-pages` ブランチを作り直し、`https://<ユーザー名>.github.io/<リポジトリ名>/` に公開されます。
(Settings → Pages の Source は「Deploy from a branch」/ `gh-pages` / `/ (root)`)

※ 無料プランでは、Pages を使うにはリポジトリを **Public** にする必要があります。

## 報告の追加

### 方法A:投稿スタジオ(スマホ向け)

公開したサイトの右上「投稿する」(`studio.html`)を開き、タイトル・本文・写真を入れて「公開する」。
初回だけ「接続設定」に GitHub のアクセストークンを入れます(作り方は画面内に記載)。
写真は自動で長辺 2000px の JPEG に軽量化されます。

### 方法B:ファイルを直接置く

`content/reports/` に `日付-名前` のフォルダを作り、`index.md` と写真を入れます。

```
content/reports/2027-01-15-new-year/
├── index.md
├── 01.jpg      ← フォルダ内の画像はすべてギャラリーに並ぶ
└── 02.jpg
```

```markdown
---
title: 新年のごあいさつ
date: 2027-01-15
tags: [お知らせ, イベント]
location: 〇〇会館
summary: 一覧に表示する要約(省略すると本文の冒頭)
cover: 01.jpg
---

本文をここに書きます。**太字**、[リンク](https://example.com)、箇条書きが使えます。

## 見出し

![写真の説明](02.jpg)
```

`cover` を省略すると最初の画像が表紙になります。報告を消すときはフォルダごと削除します。

## サイト名・紹介文の変更

`content/site.json` を編集します(`title` サイト名 / `org` 団体名 / `tagline` キャッチコピー / `about` 紹介文 / `links` リンク)。

## 手元で確認する

```
node tools/build.mjs        # data/reports.json を作り直す
python3 -m http.server 8000 # http://localhost:8000 を開く
```

`content/reports/` の最初からある3件はサンプル(写真も生成したダミー画像)です。削除して構いません。
