# DeskTouch 5.0 第三方來源與變更記錄

5.0 沿用 4.1 的外部依賴、模型和詞表。新增的動作定時、逐指偏移模型、紙張字形量測與候選搜尋在本專案實作，沒有增加第三方權重或網路服務。

本目錄保存隨包元件的授權及聲明。以下區分附帶的檔案、需要另外安裝的依賴，以及依公開設計自行撰寫的功能。外部專案的研究數字沒有併入 DeskTouch 的測試成績。

## 隨附的近距離模型

- [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) 的 Small / ViT-S 架構及 [metric_depth](https://github.com/DepthAnything/Depth-Anything-V2/tree/main/metric_depth)。本包只包含 Small 衍生權重。授權見 [Apache License 2.0](Depth-Anything-V2-Apache-2.0.txt)。
- [muxiddin19 的 D405 近距離微調模型](https://huggingface.co/muxiddin19/vrkeyb-cvpr2026) 及 [深度與運動融合研究](https://github.com/muxiddin19/Multimodal-Fingertip-Contact-Detection-via-Depth-and-Motion-Fusion)。模型卡標示 Apache-2.0。原檔 `depth_anything_v2_vits_d405_finetuned.pth` 的 SHA-256 為 `5215f4cebf4857248d99d7a7bf54e370db8c64a8434db2e4500dba2c91ae6180`。
- **DeskTouch 變更**　2026-12-19 將權重轉換成 ONNX，移除訓練封裝與 state dict 前綴，以固定 336 × 336 輸入、max_depth 0.5、opset 17 匯出。保留原始學習參數。`gpu-sidecar/models/d405-vits.onnx` 為已修改格式的副本，SHA-256 為 `5d7a73c6027328675a22139936b7daeacf589ac3ca811c7f00008dce1bbfe003`。不含原始訓練資料。詳見 [轉換腳本](../gpu-sidecar/convert_d405.py) 和 [GPU 說明](../gpu-sidecar/GPU.md)。

## 英文詞頻和文字處理

- `app/words-en.txt` 取自 Wolf Garbe 的 [SymSpell 英文詞頻檔](https://github.com/wolfgarbe/SymSpell/blob/master/SymSpell/frequency_dictionary_en_82_765.txt)。SHA-256 為 `c604e1121e398ae7c7fbf777f11e0a0f2fa66eda932cb9fba1321466cf3acd7b`。檔案改用本地名稱，載入時保留有效的小寫英文詞、剔除重複詞。請保留 [SymSpell MIT](SymSpell-MIT.txt) 及 [SCOWL 版權聲明](SCOWL-Copyright.txt)。
- 上游詞頻由 Google 的 [Google Books Ngram Viewer 資料](https://storage.googleapis.com/books/ngrams/books/datasetsv2.html) 經詞彙篩選而成。Google 原始資料依 [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/) 使用。詞典的合成和處理方法見 [SymSpell](https://github.com/wolfgarbe/SymSpell)。
- DeskTouch 自行實作刪字索引、限制式 Damerau 編輯、感測證據和撤銷，亦參考 [Android LatinIME 的輸入權重設計](https://android.googlesource.com/platform/packages/inputmethods/LatinIME/+/1109ab9c65d06bc5c7003e31ce8bee90a2dfda24/native/jni/src/suggest/policyimpl/typing/typing_weighting.h)。Windows 拼音沿用使用者選取的系統輸入法。未捆綁其他中文輸入法或後台雲端服務。
- 外部選項使用 [DeepSeek 圖像理解](https://api-docs.deepseek.com/zh-cn/guides/vision/)、[DeepSeek JSON 輸出介面](https://api-docs.deepseek.com/zh-cn/guides/json_mode/) 和 [模型與計費說明](https://api-docs.deepseek.com/quick_start/pricing/)。使用者自行提供金鑰，依預覽逐次確認。測試用模擬回應。

## 指腹辨識和手指邊界

- [PressureVision++](https://github.com/pgrady3/pressurevision2) 的單張彩色影像與接觸熱區設計，作者提供的模型下載點見原專案說明。原專案程式碼授權見 [MIT](PressureVision-MIT.txt)。本版依權重結構重建僅作推理的網路，移除其他任務，只取施力分支，另實作區域篩選、影格核對、指別分配和投回紙面。轉換前後的模型均未放進發行包。原作者的資料集和模型須按各自條款取得和使用，請勿假定程式碼授權涵蓋所有權重。
- [指甲分割工具](https://github.com/blackorange-mega/nail-segmentation-toolkit) 的逐指局部區域和 [hand-boundary-poc](https://github.com/Megesh07/hand-boundary-poc) 的色度與輪廓方法提供了設計參考。`app/outline.js` 的紙面自適應色度、兩側截線、逐指偏差和個人驗證均自行實作。沒有內附這兩個專案的程式碼或權重。
- [requestVideoFrameCallback](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback) 提供逐幀時間資訊。`src/ui/frame-sync.mjs` 驗證可用時間來源、去重，並把同一張位圖配回 CPU、WebGL 或 CUDA 的追蹤結果。

## 應用程式與執行環境

- [Liquid Glass](https://github.com/bilalgursen/liquid-glass/tree/eb79ea775ff7f099145a2731c4468dc756337fbf/src/components/liquid-glass) 的 40 個元件原始檔保留在 `src/ui/components/liquid-glass`。DeskTouch 調整呼叫端以及版面樣式。見 [MIT](Liquid-Glass-MIT.txt)。
- [React](react-LICENSE.txt)、[React DOM](react-dom-LICENSE.txt)、[Scheduler](scheduler-LICENSE.txt)、[UI SDK Core](ui-sdk-core-LICENSE.txt)、[UI SDK React](ui-sdk-react-LICENSE.txt)、[Lucide React](lucide-react-LICENSE.txt) 和 [Tailwind CSS](tailwindcss-LICENSE.txt)。版本見 [package.json](../src/ui/package.json) 和 [鎖檔](../src/ui/pnpm-lock.yaml)。
- [MediaPipe Tasks Vision 1.4.0](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.4.0) 的瀏覽器套件和 WebAssembly 由本機讀取。見 [MediaPipe LICENSE](MediaPipe-LICENSE.txt) 和 [NOTICE](MediaPipe-NOTICE.txt)。
- [Google Hand Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) 的 SHA-256 為 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`。[官方模型說明](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)。
- [Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) 的 WinForms、Core 和 x64 Loader。見 [WebView2 LICENSE](WebView2-LICENSE.txt) 和 [NOTICE](WebView2-NOTICE.txt)。另需已安裝的 WebView2 Runtime。
- 正放雙手示意圖沿用舊版的生成圖片，僅用於方向及離線處理測試。發行包未附使用者錄影、練習記錄或個人模型。

## 自行實作的判鍵方法與選用依賴

| 設計來源 | 對應位置及範圍 |
| --- | --- |
| [DeskType](https://github.com/amalnathvp/DeskType/blob/main/lib/touch_detection/tap_state_machine.dart) | `app/strike.js`、`app/key-engine.js` 逐指運動狀態、確認及釋放 |
| [KetikKertas](https://github.com/reayf/ketik-kertas) | [音畫同步](https://github.com/reayf/ketik-kertas/blob/main/ketikkertas/sync.py)、[運動特徵](https://github.com/reayf/ketik-kertas/blob/main/ketikkertas/features.py)、[手指和按鍵分層](https://github.com/reayf/ketik-kertas/blob/main/ketikkertas/models.py) 的設計，配合本程式的紙面與個人落點 |
| [TouchInsight](https://siplab.org/projects/TouchInsight) | `app/precision.js` 以落點不確定範圍和實際鍵框估分 |
| [inKey](https://github.com/Mr-vero/inKey/blob/main/scripts/train_tap_model.py) | `app/temporal.js` 用確認樣本訓練歷史軌跡分類器，只供同輪試打對照 |
| [WiLoR-mini](https://github.com/warmshao/WiLoR-mini) | `gpu-sidecar/wilor_server.py` 選用外部推理介面，另作網格對齊及指腹估計。未分發 [WiLoR 權重](https://github.com/rolpotamias/WiLoR#license)、[MANO](https://mano.is.tue.mpg.de/) 或其程式庫 |

GPU 的可選環境使用 [rtmlib](https://github.com/Tau-J/rtmlib)、[OpenMMLab MMPose](https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose)、[ONNX Runtime](https://github.com/microsoft/onnxruntime) 等。可選的 [通用 Depth Anything V2 Small FP16](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d) 與兩個 RTM 模型由使用者另行取得。來源及校驗值見 [fetch_models.py](../gpu-sidecar/fetch_models.py)。以上外部專案僅提供設計參考或執行期整合，所列出處不代表各專案為本軟件背書。


## 4.0 設計參考

以下列出設計依據及對應的本機程式。4.0 新增部份自行撰寫，沒有新增下列專案的程式碼、資料集或訓練權重，也不會在執行時連到這些網站。

- 參考 [MediaPipe 手部追蹤圖](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/tasks/cc/vision/hand_landmarker/hand_landmarker_graph.cc#L278-L316) 與 [Flow Limiter](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/calculators/core/flow_limiter_calculator.cc#L31-L65) 的追蹤、重新偵測和佇列行為。分流與時序控制實作在 [camera.js](../src/ui/camera.js)。
- [OpenCV lk_track](https://github.com/opencv/opencv/blob/4.x/samples/python/lk_track.py#L53-L81) 提供前後追蹤誤差檢查的參考。[flow.js](../app/flow.js) 用 JavaScript 實作小區塊搜尋、細化、逆向誤差和鄰近區塊驗證，未加入 OpenCV 執行庫。
- [hand-sonar 的手部特徵](https://github.com/PowerK3000/hand-sonar/blob/master/handctl/features.py#L51-L73) 和 [ketik-kertas 的訊號對時](https://github.com/reayf/ketik-kertas/blob/main/ketikkertas/sync.py#L27-L50) 用於檢視掌心相對運動、聲音和影像時序。[pulse.js](../app/pulse.js) 與 [key-engine.js](../app/key-engine.js) 仍要求局部影像或動作證據。
- [TouchInsight](https://static.siplab.org/papers/uist2024-touchinsight.pdf#page=6) 啟發落點不確定性和鍵面範圍的結合。[precision.js](../app/precision.js) 用平面機位、方向、散布與個人樣本估計相關橢圓，再對矩形鍵域積分。
- 參考 [Qualisys 敲擊評估](https://github.com/BKrishna-Prasad/qualisys-tap-detection/blob/main/src/tap_detection/evaluation.py#L9-L52) 將敲擊事件與文字評分分開。有時間真值的合成資料做一對一配對。真人短測按時段計分，缺少獨立觸點的紀錄只做文字對齊。
