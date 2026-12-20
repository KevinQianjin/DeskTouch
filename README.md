# DeskTouch

用一支 USB 攝像頭和一張 A4 紙試打 QWERTY 鍵盤。DeskTouch 追蹤十指，估計指腹落點，並在螢幕鍵盤上顯示偵測到的按鍵。

**[下載 DeskTouch 4.1 · Windows x64](https://github.com/KevinQianjin/DeskTouch/releases/download/v4.1.0/DeskTouch-4.1-Windows-x64.zip)**　·　[列印 A4 鍵盤](DeskTouch-A4.pdf)　·　[發行說明與校驗碼](https://github.com/KevinQianjin/DeskTouch/releases/tag/v4.1.0)　·　[22 個歷史版本](ARCHIVE.md)

![DeskTouch 輸入區顯示本機拼字候選，底部鍵盤標出十指估計落點](validation/本機拼字候選.png)

*介面示範使用虛擬攝像頭與合成手指動作。*

## 第一次試打

1. 完整解壓 Windows ZIP，雙擊 `DeskTouch.exe`。請將主程式與其餘檔案放在一起。需要 Windows x64、.NET Framework 4.8 和 WebView2 Runtime。
2. 用 A4 橫向、100% 實際尺寸列印 [DeskTouch-A4.pdf](DeskTouch-A4.pdf)。空格鍵靠近自己。調整鏡頭，讓四個角標和雙手都能入鏡。
3. 選擇攝像頭和「纸键盘」，按「启动摄像头」。先移開雙手，等「纸张已定位」。第一輪可沿用預設的 MediaPipe，關閉麥克風及選用的 RTX 引擎。
4. 點「自然练习」，按提示打一次，再按「结束并评分」。比較「4.1 原始」與「关过滤」的按對、錯鍵、漏鍵和多打。若漏鍵太多，可以在「识别设置」調整「过滤移手和重复敲击」。

**目前為實驗版本。** 手指遮擋、鏡頭斜拍、低幀率和快速連打仍可能造成錯打或漏打。請先在程式內試用。Windows 輸出預設關閉，啟用時可按 F8 停止。避免用於密碼和重要操作。

## 4.1 的變更

- 共用同一幀的裁切影像，減少手部追蹤、指緣和角標檢查的重複讀取。
- 結合指尖相對手掌的運動和回彈，過濾移手與重複觸發。普通紙鍵盤試打可在同一輪比較開關效果。
- 英文和拼音輸入可在空格前選擇本機建議。點選後可以撤銷。英文模式另有空格後的詞典修正。

## 資料與測試

基本辨識在本機執行。使用者可選擇保存個人校準和試打紀錄，紀錄可能包含打字內容、關節座標與判定。請勿把這些檔案提交到公開倉庫。DeepSeek 輔助預設關閉，啟用後需預覽並確認才會送出所選資料。

[驗收報告](validation/驗收報告.md) 列出固定影像、合成動作及程式測試的結果。真人輸入仍需用獨立的未練習句子測試。

## 從原始碼建置

倉庫內含預先建置的介面、WebView2 相依檔與一般模式的手部模型。在 Windows PowerShell 進入倉庫根目錄，執行下列命令即可編譯主程式。

```powershell
.\src\build.ps1
```

如需重建介面或重跑測試，請看 [開發與驗證](src/README.md)。選用的 D405 深度模型隨 Windows ZIP 提供。從原始碼使用此功能時，將 ZIP 內的 `gpu-sidecar/models/d405-vits.onnx` 放到相同相對位置，並按 [GPU 設定](gpu-sidecar/GPU.md) 準備環境。

[使用說明](使用说明.txt)　·　[MIT 授權](LICENSE)　·　[第三方程式、模型與詞表的來源及授權](licenses/SOURCES.md)
