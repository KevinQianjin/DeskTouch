# GPU 追蹤與可選模型

建議第一輪用內附的 MediaPipe，保持「GPU 加速」開啟、「RTX GPU 引擎」關閉。這條路線使用 WebView2 的 WebGL 圖形運算，保留相對深度。實際顯示卡由系統選擇，未保證使用獨立顯示卡。啟動失敗或執行中斷會切回 CPU。兩種模式均不需要 Python、CUDA 或網路。以下命令在解壓後的 DeskTouch-4.1 目錄以 PowerShell 執行。

## 這四個選項各自做甚麼

| 「RTX GPU 引擎」開啟後 | 主追蹤 | 試打附加評分 | 需要的模型 |
| --- | --- | --- | --- |
| 只追踪手部 | RTMDet、RTMPose 和光流 | 無 | 兩個手部 ONNX |
| 通用深度 | 同上 | Depth Anything V2 Small 的相對深度 | 手部模型和 FP16 通用權重 |
| D405 近距深度 | 同上 | 使用近距離資料微調的深度 | 手部模型和隨附的 D405 ONNX |
| WiLoR 指腹网格 | 同上 | 估計末節朝紙面的區域 | 手部模型、另行取得授權的 WiLoR 與 MANO |

GPU 手部輸出為二維座標。「只追踪手部」會切換主要判鍵的關節來源，使用另一組個人樣本。抬落由投影運動和局部特徵估計。GPU 斷流或無法工作會退回 CPU。若切換時正在做對照試打，請重新開始該段。

深度和網格只在「试打对比」中另算成績，不能獨立送出按鍵。深度分支每兩幀最多排一張，遮掉手部後擬合紙面，只採用同幀、及時且品質足夠的結果。請同時看覆蓋率與錯誤率。USB 單鏡頭的深度是推算值，不能直接讀出毫米距離。D405 的名稱來自訓練資料，無須接駁 D405。

## 本機指腹複核

「识别设置」中開啟「本机指腹复核 → PressureVision++」。使用內附 MediaPipe 追蹤手部，另以 CUDA 估計每次候選敲擊的接觸區。與「RTX GPU 引擎」共用同一條管道，啟動 RTX 模式會停止這項複核。停止相機或切到空桌也會關閉。

每隻手按手腕和掌指關節決定旋轉角。記憶體保留短暫的 448 × 448 手部裁圖，最多 11 幀、510 毫秒。只有符合條件的敲擊會把對應的單手圖傳給本機 Python。以連通區面積、形狀、強度、最近指尖、指別及候選鍵位置排除不可靠訊號。沒有唯一解就不建議。日常建議要自行點選，試打時會列出另一行成績，沒有命中的按鍵仍按原判斷計分。它不能測得真實力道，接觸區數量也不能當作正確率。

本工作區已完成轉換。只要保留原工作區的 `outputs` 與 `work` 結構就能載入。另行安裝時，在本機設定完整路徑 `DESKTOUCH_PRESSURE_MODEL` 或把經校驗的 `pressurevision-448.onnx` 放入 `gpu-sidecar\models`。發行包未含 PressureVision++ 權重。不要把來源不明的模型放到這些路徑。

轉換步驟如下。從 [作者專案](https://github.com/pgrady3/pressurevision2) 取得 `paper_29.pth`，確認符合自己的使用條件。使用下方「重建近距離 ONNX」所列的獨立 CPU 轉換環境，無需載入其他專案的程式碼。請指定未使用的輸出路徑。

```powershell
& 'D:\cpu-build\Scripts\python.exe' -I -B .\gpu-sidecar\convert_pressure.py 'D:\models\paper_29.pth' .\gpu-sidecar\models\pressurevision-448.onnx
.\gpu-venv\Scripts\python.exe -I -B .\gpu-sidecar\test_pressure.py
```

輸入 SHA-256 為 `565f4e766dc860454f620c9df867dd3d86e15377718bc137fd33dae083a9174c`。轉換器先驗證檔案，再讀取指定張量。執行端只接受本版已核對的輸出 SHA-256 `fd7232e6aded8e8a1b83a78b07bd17cba5ad671cbeeb0ae98b1b7cddfdc96665`。轉換環境不同可能導致檔案無法通過核對。原機快取為 `..\..\work\desk300\model-cache\pressurevision-448.onnx`。

## 本機環境與自檢

DeskTouch.exe 依次尋找 `DESKTOUCH_GPU_PYTHON` 指定的完整 Python 路徑、同目錄下的 `gpu-venv\Scripts\python.exe`，以及原開發工作區專用的 `..\..\work\gpu-venv\Scripts\python.exe`。最後一個位置僅供保留原本 outputs 和 work\desk300 結構的專案使用。本機工作區已有可用的 GPU 環境和手部模型快取。移動到另一台電腦時需要重新準備。

```powershell
.\gpu-sidecar\start-gpu-sidecar.ps1 -Mode gpu
.\gpu-sidecar\start-gpu-sidecar.ps1 -Mode d405
```

以上是靜態樣圖診斷，結束後自行退出。預期看到 `CUDAExecutionProvider`、`both` 以及耗時。它不會開攝像頭或麥克風。程式本體啟用 GPU 後自行管理一個子程序，使用標準輸入輸出的匿名管道傳送影格和結果，沒有監聽網路埠。開啟深度對照時也要核對是否有有效紙面。靜態手部圖上的四角是假設值，不能以此判斷接觸準確度。

## 另一台電腦的安裝步驟

需要 NVIDIA 驅動、64 位 Python 3.12、網路及足夠空間。下列下載是使用者手動操作。使用乾淨的獨立環境，避免同時裝入 CPU 和 GPU 兩種 ONNX Runtime。原機若自檢已通過可跳過。

```powershell
py -3.12 -m venv gpu-venv
.\gpu-venv\Scripts\python.exe -m pip install -r .\gpu-sidecar\requirements.txt
.\gpu-venv\Scripts\python.exe -m pip install rtmlib==0.0.16 --no-deps
.\gpu-venv\Scripts\python.exe -I -B .\gpu-sidecar\fetch_models.py --hands
.\gpu-sidecar\start-gpu-sidecar.ps1 -Mode gpu
```

僅在要測「通用深度」時下載額外 FP16 模型。若要測所有隨附或公開可取得的組合，可執行以下命令。

```powershell
.\gpu-venv\Scripts\python.exe -I -B .\gpu-sidecar\fetch_models.py --generic-depth
.\gpu-venv\Scripts\python.exe -I -B .\gpu-sidecar\check_models.py --mode all
.\gpu-venv\Scripts\python.exe -I -B .\gpu-sidecar\test_observers.py
```

`fetch_models.py` 只從指定的 OpenMMLab 和 Hugging Face 位址取得檔案，核對 SHA-256 後才寫入 `gpu-sidecar\models`。執行期優先使用這個目錄，手部模型亦支援 `%USERPROFILE%\.cache\rtmlib\hub\checkpoints`，通用深度支援本機 Hugging Face 快取。權重缺少或雜湊不對會拒絕使用。若原機的環境另有位置，可先設定 `$env:DESKTOUCH_GPU_PYTHON='D:\your-venv\Scripts\python.exe'`，再從該 PowerShell 啟動程式。

## 重建近距離 ONNX

正式版附有 `models\d405-vits.onnx`，無須重建。來源和授權見 [SOURCES](../licenses/SOURCES.md)。轉換另用 CPU 環境以隔離 GPU 依賴。這次使用 Python 3.12、torch 2.8.0+cpu、torchvision 0.23.0+cpu、onnx 1.24.0、onnxruntime 1.32.0、numpy 2.3.5 和 opencv-python-headless 5.1.0.95。

將 [Depth Anything V2 的 metric_depth](https://github.com/DepthAnything/Depth-Anything-V2/tree/main/metric_depth) 放在 Python 搜尋路徑，該目錄必須直接包含 `depth_anything_v2\dpt.py`。本次該檔案的 Git blob 為 `65413046b5fb4f65b90978bcdc9cc94bf8cdcae9`。使用模型卡指定的 0.5 上限，固定 336 × 336、opset 17，輸出相對紙面的近遠證據。以下以已下載來源及原始權重的位置為例。

```powershell
$env:PYTHONPATH='D:\models\Depth-Anything-V2\metric_depth'
& 'D:\cpu-build\Scripts\python.exe' -B .\gpu-sidecar\convert_d405.py 'D:\models\depth_anything_v2_vits_d405_finetuned.pth' .\d405-check.onnx
```

工具校驗原始權重，使用 `weights_only=True`，再以雙手樣圖比較 PyTorch 與 ONNX 輸出。套件或來源版本更改會影響序列化檔案。請勿用未驗證的檔案覆蓋發行版。

## WiLoR 狀態

程式提供 [WiLoR-mini](https://github.com/warmshao/WiLoR-mini) 的 `predict_with_bboxes` 介面及幾何品質檢查。需在獨立環境另裝相容的 CUDA PyTorch、wilor_mini 及上述 RTM 依賴。使用者須有 [WiLoR](https://github.com/rolpotamias/WiLoR#license) 和 [MANO](https://mano.is.tue.mpg.de/) 的相應使用權。將 `DESKTOUCH_WILOR_DIR` 指向包含 `pretrained_models` 的父目錄，內含 `MANO_RIGHT.pkl`、`mano_mean_params.npz`、`detector.pt`、`wilor_final.ckpt`。只使用可信來源的權重。

本包不附這些檔案。測試只涵蓋合成網格對齊、遮擋和缺檔時的處理，未以授權模型跑完整推理。第一次試打無須啟用此項。
