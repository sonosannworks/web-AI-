# CLAUDE.md

## CSSのキャッシュ対策(?v= の番号)

CSSファイルは、読み込むページで `href="style.css?v=YYYYMMDD"` のようにバージョン番号を付けて読み込む。

**style.css などのCSSを変更したときは、そのCSSを読み込んでいる全ページの `?v=` の番号も更新する。**
番号は変更した日付(YYYYMMDD)にする。同じ日に2回以上変えるときは `20261217b` のように末尾に文字を足す。

いま番号を付けているCSSと、読み込んでいるページ:

| CSS | 読み込んでいるページ |
|---|---|
| style.css | index.html、certification-survey-app.html、kaigo-nintei-app.html |
| big5/style.css | big5/index.html |
| kobayashi-bot-menu.css | kobayashi-bot.html、kobayashi-bot-ai.html |

CSSを新しく作ったり、別のページで読み込んだりしたときも、番号を付けて、この表に追記する。
漏れがないかは `grep -rn '\.css' --include=*.html .` で確認する。
