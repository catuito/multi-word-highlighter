# Multi Word Highlighter

開いているファイル内の任意の文字列（複数登録可）を、文字列ごとの色で自動的にハイライトする VSCode 拡張機能です。

## 主な機能

- **複数文字列のハイライト**: 登録した文字列をすべて同時に、それぞれ別の色（パレットから自動割り当て）でハイライトします。
- **サイドバー専用ビュー**: アクティビティバーの **Word Highlighter** アイコンから、登録済み文字列の一覧確認・チェックボックスでの ON/OFF 切替・ヒット件数確認・色変更・編集・削除ができます。
- **エディタからワンクリック追加**: テキストを選択して右クリック → **Highlight Selected Text** で即座に登録できます。
- **次の一致箇所へジャンプ**: サイドバーの文字列をクリックすると、アクティブなエディタ内の次の一致箇所へジャンプします。
- **大文字・小文字の区別（`Aa`） / 正規表現（`.*`）**: 登録項目ごとに個別に切り替え可能です。`^` と `$` は各行の先頭・末尾に一致します。1秒以内に終わらない正規表現は中断し、サイドバーにエラーを表示します。
- **永続化**: 登録した文字列と設定は VSCode 再起動後も保持されます（設定でグローバル／ワークスペース単位を切替可能）。

## 開発・動作確認方法

1. このフォルダ（`multi-word-highlighter`）を VSCode で開きます。
2. `npm install` やビルドは不要でそのまま動作します。`F5` キーを押して **Extension Development Host** を起動すると、新しい VSCode ウィンドウで拡張機能を試せます。
3. ユニットテストを実行する場合（Node.js 標準機能のみで実行可能）：
   ```bash
   node --test src/test/**/*.test.js
   ```

## インストール方法

同梱の VSIX ファイルをインストールする場合：

```bash
code --install-extension multi-word-highlighter-1.0.0.vsix
```

または、このフォルダ自体を VSCode の拡張機能フォルダ（`~/.vscode/extensions/multi-word-highlighter` 等）へ直接コピーしても動作します。

## 設定項目 (`settings.json`)

| 設定キー | デフォルト | 説明 |
| --- | --- | --- |
| `multiWordHighlighter.defaultCaseSensitive` | `false` | 新規追加時に大文字・小文字を区別するか |
| `multiWordHighlighter.defaultIsRegex` | `false` | 新規追加時に正規表現として扱うか |
| `multiWordHighlighter.storageScope` | `"global"` | 保存先（`"global"` または `"workspace"`） |
| `multiWordHighlighter.backgroundOpacity` | `0.35` | ハイライト背景色の不透明度（`0.1`〜`1.0`） |
| `multiWordHighlighter.showInOverviewRuler` | `true` | スクロールバーにハイライト位置を表示するか |
| `multiWordHighlighter.maxMatchesPerPattern` | `5000` | 1ファイル・1パターンあたりの最大ハイライト数 |
| `multiWordHighlighter.colorPalette` | 10色パレット | 自動配色に使用する `#RRGGBB` カラー一覧 |
