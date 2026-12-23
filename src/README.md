# DeskTouch 5.0 開發與驗證

這是獨立的 5.0.0.0 Windows x64 版。使用者先看 [使用說明](../使用说明.txt)，已測結果見 [驗收報告](../validation/驗收報告.md)，外部專案與授權見 [來源清單](../licenses/SOURCES.md)。完整解壓 [Windows 發行包](https://github.com/KevinQianjin/DeskTouch/releases/tag/v5.0.0) 後可直接執行上層的 DeskTouch.exe。從 Git 取得原始碼時，先在根目錄執行 `.\src\build.ps1` 編譯主程式。

如要核對解壓後的 Windows 發行包，先在主目錄執行 `.\src\verify-package.ps1`。它使用 `CHECKSUMS.sha256` 逐一檢查發行檔，無須網路、Python 或 Node。清單只驗證檔案一致性，無法替代發行者的數位簽章。

## 入口及資料流

1. [DeskTouch.cs](DeskTouch.cs) 啟動 WinForms + WebView2，本機虛擬主機映射 `app`。用 [HostServices.cs](HostServices.cs) 管理 GPU 子程序、雲端候選和中文對照。輸入防護見 [Output.cs](Output.cs)，獨立中文計分視窗見 [ImeTrial.cs](ImeTrial.cs)。
2. [camera.js](ui/camera.js) 和 [frame-sync.mjs](ui/frame-sync.mjs) 產生幀序、影格時間和機位版本，將辨識點畫在同一張已分析的影像上，避免顯示新影像配舊點。[tracker.worker.js](../app/tracker.worker.js) 執行 MediaPipe WebGL 或 CPU，[outline.js](../app/outline.js) 從逐指橫切線檢查左右邊緣，[mesh-contact.js](../app/mesh-contact.js) 接收 GPU 結果。每次只用一個主要關節來源。攝像頭與顯示座標分開，保持正視、鏡像和原始取景的投影一致。
3. [paper.js](../app/paper.js) 鎖定紙面，[camera-pose.js](../app/camera-pose.js)、[pads.js](../app/pads.js) 估計指腹，[oblique.js](../app/oblique.js) 處理既有斜拍校準。紙面版本、姿態和樣本相容性會影響學習及套用。
4. [strike.js](../app/strike.js) 跟蹤逐指動作和音畫關聯。[key-engine.js](../app/key-engine.js) 分配事件、處理同時下落、暫存邊界、確認、抑制連發和釋放。[precision.js](../app/precision.js) 將不確定區域和鍵框、個人樣本與方向整合成鍵位候選。XYZ 或 XY 都可輸入，後者沒有假造的指尖高度。
5. [assessment.js](ui/assessment.js) 封裝試打、回放、校準和獨立的 V2.1 [判鍵副本](../app/key-engine-v210.js)。[practice.js](../app/practice.js) 提供事後對齊、評分、配對統計及需使用者確認的練習樣本。[temporal.js](../app/temporal.js) 由已確認的正例和伴隨動作學習時序訊號，進入對照分支。
6. [words.js](../app/words.js) 讀取 `words-en.txt` 建立刪字索引。辨識與文字修正分開，人工確認可教模型，詞典和雲端排序不能寫入訓練。介面見 [studio.jsx](ui/studio.jsx)、[measurement.jsx](ui/measurement.jsx)、[controls.jsx](ui/controls.jsx)。Windows 單一目標輸出和一次性 DeepSeek 排序見 [services.js](ui/services.js)。

7. [pressure.js](../app/pressure.js) 配合 [pressure.py](../gpu-sidecar/pressure.py) 做可選的本機接觸區複核。[spot.js](../app/spot.js) 只根據已選落點、紙面版本及同影格準備預覽。[LandingReview.cs](LandingReview.cs) 重驗數字、候選、JPEG 內容及尺寸，再建立單次 DeepSeek 請求。兩者都不自動改字或訓練。輪廓與個人落點的統計使用明確確認的樣本。

`app/*.js` 大多是直接執行的程式。介面原始碼在 `src/ui`，重建會覆寫 `app/desk.js`、`app/index.html`、`app/style.css` 和 `app/measure.css`。舊版引擎、回放與測試檔保留給歷史回歸。相同試打的 V2.1 成績使用保存的 2.1 判鍵邏輯及同輪提取的特徵，不能代表重跑整個舊攝像頭管線。

## 5.0 的改動

- [contact-time.js](../app/contact-time.js) 將每指動作與相機時間對齊。強光流回彈使用相鄰三點估計峰值，限制時間和位置外推。慢幀補判要求安靜的前後幀、獨立影像變化及三維下落證據。間隔中位數達 60 ms 時調整等候時間，上限 222 ms。補判會被移手、換紙、重按及跨越長空檔取消。
- [pad-field.js](../app/pad-field.js) 在同鍵內去中心後擬合接近方向與屈曲偏差，並在同指鄰域按距離插值。逐指殘差、幀距和速度調整落點分佈。保護明確鍵中心和手動校準。缺少三維、光流和字形證據時仍用原來的空間模型。
- [ink.js](../app/ink.js) 需要在同機位取得三次清晰空紙觀測。每鍵暫存對比度特徵，偵測到指尖附近的印刷字形被遮擋才給有限加分。手離開且紙面輕微偏移持續四次完整定位時可更新紙面，訓練和試打時不作微調。
- [precision.js](../app/precision.js) 接受既有四欄及帶屈曲的五欄偏移資料。新時序輔助使用 7 個訊號的當前值、一階差和二階差。至少 20 組人工確認敲擊與同手競爭指，最後四分之一留出，至少 75% 的成對分數差超過 0.025 才重新擬合並輔助仲裁。原有 TCN 權重未替換。自動解碼及 API 回覆不得成為標籤。
- [words.js](../app/words.js) 每個字保留前三個鍵，最多 48 條候選序列，最多兩處變動。多處變動只供手選。既有單詞自動糾錯仍可關閉。
- 用 [benchmark-v500.cjs](benchmark-v500.cjs) 在相同觀測下比較兩套判鍵，並獨立測試有方向性偏差的落點。對應測試見 [v500.test.cjs](v500.test.cjs)。

- [surface.js](../app/surface.js) 在紙面追蹤時共用手部模型用過的當幀影像，讓角標、輪廓和局部動作減少各自的複製和回讀。裁切區、翻轉、鍵距及指緣向量都轉回感測器座標。取不到共用影像時走獨立讀取。
- [impact.js](../app/impact.js) 使用手指相對掌面的下行、橫移、同手跟隨動作、急停和回彈。影像有足夠證據才啟動過濾，缺少立體關節時保留原來的判定流程。重新抬起下落可重複打字。對靠近鍵界的敲擊，使用前後觀測微調。證據不足時保留待選。
- 在 [assessment.js](ui/assessment.js) 的紙面普通試打，同一組關節、光流、機位和個人設定分給兩個引擎，只有 `contactClock` 相反，預設的「4.1 对照」為同感測資料的判鍵基線。比較用引擎不輸出文字、不參與學習。短測、靜放、實體對照及獨立 RTX 手部來源略過。中斷或更換條件時不顯示此項比較。驗證開關與低幀率行為見 [v410.test.cjs](v410.test.cjs) 及 [benchmark-v410.cjs](benchmark-v410.cjs)。
- [words.js](../app/words.js) 在空格前提供離線英文及拼音建議。點選後只改輸入區，可撤銷。停用解碼、原樣和外部輸出不啟用，舊版英文空格後解碼獨立處理。

## 兩條影像路徑

- [motion.mjs](ui/motion.mjs) 在單槽模型排隊之前分出同一張影格，最多三張在途。[luma.worker.js](../app/luma.worker.js) 只做縮小、方向修正與亮度擷取。切換工作階段先結束上一個世代，逾時結果不採用。灰階環形緩衝最多 22 張，時間跨度上限 520 ms。
- [flow.js](../app/flow.js) 只從序號和時間吻合的關節影格回查。小區塊往返比對、多區塊一致性及明暗差異驗證，最多六段、205 ms。取樣間隔超過 78 ms 會中止該軌跡。所有方向和偏移先轉到紙面鍵距。主模型仍可替換過時影格，快路徑也可能丟幀。
- [pulse.js](../app/pulse.js) 處理紙面朝向、輕微平移、稀疏取樣和影格之間的急停回彈。光流判擊限非拇指，舊 F/G 補償指走自己的判定。手掌整體移動、多指同步、低紋理及不可靠回程會削弱或取消候選。個人分類器至少需要八個正樣本和八個負樣本。
- [probe.js](../app/probe.js) 和 [probe.jsx](ui/probe.jsx) 實作定時短測。引擎看不到題目。完整時段結束後才對照答案。未確認的落點不寫入個人模型。有效軌跡的分母為嘗試追蹤的指部觀測。另報已提交按鍵中有同指軌跡跨越估計接觸時間的次數，無法從此推算漏鍵率。
- 執行 `node.exe .\src\benchmark-v400.cjs` 可檢查 30 Hz 紋理位移與 10 Hz 靜態關節的對照。其餘基準沿用原來的腳本檔名，內部載入 5.0 引擎。

## 重建

在解壓後的 DeskTouch-5.0 根目錄執行 PowerShell。建議在獨立副本工作，以保留原始檢查碼。

- Windows x64、.NET Framework 4.8、WebView2 Runtime。使用 `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe` 和 WPF 的 UI Automation 程式庫，根目錄已有 WebView2 SDK DLL。
- 本次以 Node.js 24、pnpm 11、esbuild 0.25.12、Tailwind 4.3.3 打包。完整 Node 測試需把 Poppler 的 `pdftoppm` 加入 PATH，直接渲染隨附的 PDF 檢驗定位。日常使用不需要建置工具。

```powershell
Set-Location .\src\ui
pnpm.cmd install --frozen-lockfile --ignore-scripts
Set-Location ..\..
.\src\rebuild.ps1
```

已有相同 pnpm 快取時首次命令可加 `--offline`。重建腳本不自行安裝或下載。`.\src\rebuild.ps1 -SkipUi` 沿用已打包的介面，重新編譯主程式並執行測試。`-SkipTests` 只用於縮短編譯循環。正式建置不加 `-Verify`。可執行檔未經商業程式碼簽署，重新編譯可能改變檔案雜湊。

如需重建紙張，安裝 Python、ReportLab 並準備 Windows 字型 Segoe UI 和微軟正黑體，執行 `py .\src\print-keyboard.py .\reprint.pdf`。鍵位源自 `app/key-engine.js` 和 `src/paper-layout.json`。5.0 沿用 V2.1 紙張，無需重印。

## 測試與重現

以下命令可各自執行。合成測試不讀取攝像頭、麥克風、私人試打或雲端服務。

```powershell
$tests = Get-ChildItem -LiteralPath .\src -File -Filter '*.test.cjs' | Sort-Object Name | Select-Object -ExpandProperty FullName
node.exe --test --test-reporter=spec @tests
node.exe .\src\verify-results.cjs
node.exe .\src\verify-results.cjs --reproduce
.\src\verify-windows.ps1
```

- [verify-results.cjs](verify-results.cjs) 核對 [凍結清單](../validation/engine.sha256) 及十二份數據報告的加總與幾何指標。`--reproduce` 再從頭生成全部手勢和文字案例，逐值比較，約需幾分鐘，不覆寫原檔。修改演算法後驗證原清單會失敗，這是預期的版本差異。
- [verify-windows.ps1](verify-windows.ps1) 在測試目錄建立另一份帶 `VERIFY` 的隱藏程式，讀內附固定樣圖和合成設定。測試目錄預設位於 TEMP，保留驗證記錄。可用 `-TestRoot` 指定現有目錄。驗證 GPU 可加入 `-Gpu -GpuPython 'D:\path\to\python.exe'`，需兩個手部權重及通用深度權重。見 [GPU.md](../gpu-sidecar/GPU.md)。若要測試本機指腹複核，另設 `DESKTOUCH_PRESSURE_MODEL` 和增加 `-Pressure`。測試不向外部程式輸入。
- 用 `node .\src\benchmark-outline.cjs --verify` 檢查指緣合成對照，或用 `node .\src\benchmark-neighbours.cjs --sound off --verify` 檢查相鄰鍵。後者聲音可選 `off`、`timed` 和 `noise`。
- `node .\src\benchmark-pins.cjs --verify` 驗證兩鍵校準。[practice.js](../app/practice.js) 的 `pinPair` 只把兩組一致樣本暫存到 `profile.pins`，確認後才替換對應項目。[precision.js](../app/precision.js) 的 `offsetsAt` 限制適用手指和區域，不會加入整指偏移統計。舊版共用兩鍵校準仍可用於空桌。
- 個別量測可執行 `node .\src\benchmark-v300.cjs --holdout --report .\new-stress.json` 或 `node .\src\benchmark-corpus.cjs --report .\new-corpus.json`。加 `--xy` 改用只保留平面關節的案例。不要用保留測試反覆調參，改版後再保留新的獨立場景。

## 重播自願記錄的試打

```powershell
$trial = Get-ChildItem -LiteralPath "$env:LOCALAPPDATA\DeskTouch500\logs" -Filter 'trial-*.json' -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($trial) { node.exe .\src\replay-v300.cjs $trial.FullName }
```

最多 3,600 幀，主程式另有大小限制。回放可檢查三條輸出、候選原因、模型比較和當時記錄的差異。5.0 回放載入已記錄的光流特徵。逐幀結果不符會以 2 結束。較舊的紀錄僅顯示版本差異，無法補回未擷取的影格。中斷、設定變動或記錄截短時只作除錯。回放不含原始影像，無法重新跑另一個影像模型。歷史 `real-replay.cjs` 供舊格式回歸。回放可能含個人軌跡和文字，禁止放入公開測試或發行包。

若只需同輪統計，可用 `node.exe .\src\compare-v500.cjs $trial.FullName`。可傳入多個普通紙面試打檔。只顯示整體數字、幀距和原因次數。加 `--include-mixed` 可納入機位或設定曾變動的完整試打，結果會標記為僅供診斷。中斷、截短、短測及靜放紀錄另用上方工具。

## 儲存與輸出邊界

- 5.0 資料使用 `%LOCALAPPDATA%\DeskTouch500`。在沒有 5.0 存檔和略過遷移標記時，依序讀取 `%LOCALAPPDATA%\DeskTouch410\layout-v410.json`、`%LOCALAPPDATA%\DeskTouch400\layout-v400.json`、`%LOCALAPPDATA%\DeskTouch300\layout-v300.json` 和 `%LOCALAPPDATA%\DeskTouch200\layout-v200.json`。另存設定採臨時檔替換。只保留與機位、追蹤來源、手型及指腹回退設定匹配的啟用狀態。
- 每次輸出須由使用者主動選取 Windows 的一個可驗證、可編輯、非密碼欄位。F8 停止。每次送鍵前檢查前景、焦點、目標程序及 UI Automation 身分。輸出不允許任意控制鍵，佇列過期時丟棄。依賴目標程式提供可靠的協助工具資訊，不適用敏感場景。
- DeepSeek 預設不呼叫。金鑰可透過 Windows 密碼框只在本次程序中覆蓋 `DEEPSEEK_API_KEY`。不寫入設定、不交給網頁、GPU 或漢字測試子程序。設定本身不發出請求。每次都由使用者預覽，單獨確認。英文詞排序可發最多四個英文候選及前兩個英文詞。
- 落點複核使用 `deepseek-flash`。每次只送兩到三個字母候選、相對位置、方向、手指編號、分數，可選兩段各至多十二字母的前文及一張預覽中的 224 × 224 JPEG。附圖和前文預設不勾。相機暫存預設關閉，最多十二幀，停用時釋放。畫面與事件不符則不提供圖。舊回應、超時、非候選索引不套用。有效結果也需使用者選用。詳見 [使用說明](../使用说明.txt)。
