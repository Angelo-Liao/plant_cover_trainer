# Plant Cover Trainer｜專案開發脈絡與架構決策紀錄

> 本文件彙整 **Plant Cover Trainer（植物覆蓋度估測訓練平台）** 截至匯出至 Antigravity 前的產品定位、系統架構、歷次關鍵設計決策（ADR）與後續版本迭代建議，方便接續開發與 AI 協作快速掌握完整脈絡。

---

## 1. 專案定位與核心設計原則

- **目標對象**：植物生態學、森林生態學教學與野外植群調查訓練者。
- **部署與隱私原則**：純前端 SPA、免登入、免外部圖片／模型資源（100% 程式碼程序化生成幾何、貼圖與自然環境風聲），所有 GPU 面積運算皆於使用者瀏覽器本地 WebGL2 完成。
- **語系支援**：完整繁體中文（`zh-TW`，預設）與英文（`en`）雙語切換（`src/i18n/translations.ts`）。
- **防作弊與教學嚴謹性**：
  - 支援「隨機盲測（Blind Random）」與「指定比例（Target %，附帶隨機擾動）」兩種出題模式。
  - 所有題目均由確定性亂數種子（`SeededRNG`）驅動，方便課堂輸入相同種子碼同步練習。
  - 微風動畫僅供視覺觀察；標準答案一律於**無風靜止姿態（Rest Pose）**透過 WebGL2 離屏無反鋸齒（`samples: 0`）RenderTarget 進行精確像素計數。
  - 內建即時「精度驗證（Accuracy Audit）」面板，可於瀏覽器 GPU 現場跑解析幾何基準測試與多解析度收斂驗證。

---

## 2. 技術堆疊與模組地圖

- **前端框架**：React 19 + TypeScript + Vite 8.3 + Tailwind CSS v4 + Lucide Icons
- **3D 渲染與運算**：Three.js `0.187`（WebGL2 + `RoomEnvironment` PMREM + 自訂 `onBeforeCompile` GPU Shader）

```text
/
├── index.html                        # 頁面入口 + 零依賴即時啟動畫面（植物動畫、進度條、%）
├── metadata.json                     # 應用程式名稱與描述
├── package.json                      # 腳本：dev (port 3000), build, lint (tsc --noEmit)
└── src/
    ├── main.tsx                      # React 掛載與開機進度回報
    ├── App.tsx                       # 主流程協調（草本/樹冠切換、生成進度、估測提交、分析視圖）
    ├── index.css                     # Tailwind v4 入口與載入動畫樣式
    ├── types/
    │   └── plant.ts                  # 全域型別定義（草本、樹冠、分析結果、驗證資料）
    ├── utils/
    │   └── bootLoader.ts             # 連接 index.html 啟動畫面與 React 初始化的進度橋接器
    ├── i18n/
    │   └── translations.ts           # 繁體中文 / 英文完整詞典與方法學說明
    ├── engine/
    │   ├── prng.ts                   # 確定性偽亂數生成器（SeededRNG）
    │   ├── proceduralTextures.ts     # 全程序化 CanvasTexture（葉脈、針葉氣孔帶、樹皮、橡樹皮、土壤）
    │   ├── windMaterial.ts           # 微風 Shader、葉緣暗化、冠層逆光透射、10×10 m 正投影彩顯/黑白 Shader
    │   ├── morphologyLibrary.ts      # 8 種草本植物形態藍圖（葉形、葉緣、葉序、株型、階層）
    │   ├── plantGeometryGenerator.ts # 草本 3D 植物幾何與標本縮圖生成
    │   ├── sceneGenerator.ts         # 草本 1×1 m 樣區生成與密度疊代校準
    │   ├── canopyGenerator.ts        # 森林冠層多階層喬木骨架、枝葉與果實生成及 Beer-Lambert 校準
    │   ├── coverageEngine.ts         # 統一離屏 GPU 覆蓋度計算引擎（草本正交 / 樹冠透視 / 視覺快照 / 精度審計）
    │   └── ambientAudioEngine.ts     # Web Audio API 程序化自然風聲與枝葉沙沙聲
    └── components/
        ├── TopBar.tsx                # 頂部導覽（草本/樹冠模式、關於、環境音、精度驗證、語言）
        ├── QuadratViewport.tsx       # 草本 1×1 m 互動 3D 視窗（OrbitControls）
        ├── CanopyViewport.tsx        # 樹冠 10×10 m 互動 3D 視窗（動態仰視、右鍵水平平移、雙層樣框、正投影彩顯）
        ├── TrainingPanel.tsx         # 右側控制、估測輸入與作答結果/偏差（pp）面板
        ├── AnswerAnalysisView.tsx    # 提交後的 2D 並排、黑白遮罩、色彩疊加與單種獨立投影分析
        ├── CalibrationModal.tsx      # 內建 GPU 精度驗證與多解析度收斂彈窗
        └── AboutPage.tsx             # 方法學說明與三步驟上手頁
```

---

## 3. 歷次核心脈絡與架構決策（Decision Log）

### D1｜草本與樹冠雙訓練模式
- **草本模式（Herbaceous）**：標準 `1.0 × 1.0 m` 野外樣區，8 種植物原型，離屏 `OrthographicCamera(-0.5, 0.5, 0.5, -0.5)` 以 `1024 × 1024` 計算各物種獨立絕對覆蓋度（可重疊、總和可超過 100%）與全樣區聯集覆蓋度。
- **樹冠模式（Canopy）**：模擬調查者站立於林下地面（眼高 `1.55 m`）仰望成熟林冠，提供自然、剪影、冠層分層色三種即時零重建顯示切換。

### D2｜Liquid Glass 半透明底部控制列
- 使用者回饋底部控制列原本偏實心、稍顯遮擋畫面，因此將透明度再調降約 10% 並導入類 **Liquid Glass** 質感（多層半透明漸層、頂部細緻高光反射線、柔和內外陰影與飽和度濾鏡）。
- 控制列統一收斂於畫面底部中央，保持 3D 觀測視野開闊不受左右懸浮卡片干擾。

### D3｜外部樹種參考（ProcThreeTree）之實測與取捨（重要避坑紀錄）
- **背景**：曾評估引入開源專案 ProcThreeTree 的外部樹種模型（如歐洲櫟 `Quercus robur`、赤松、垂柳等）。
- **實測結果**：
  1. **原生輕量擴充（保留）**：參考 `Quercus robur` 的生長參數與形態特徵（粗壯深裂溝樹幹、寬展主枝、深裂橡樹葉與對生橡實），直接以我們原生輕量引擎實作為 `foliageType: 'oak'`（搭配 512×512 Canvas 貼圖與實心幾何），效果良好且效能流暢。
  2. **獨立移植外部高細節模型（已刪除）**：後續嘗試完整移植 ProcThreeTree 原始 `Quercus robur` 建模與材質（曾為 `src/engine/procThreeOak.ts`），因包含大型 CPU 逐像素 Noise/Sobel 法線貼圖生成、2×2 Alpha-cutout Mipmap 圖集與高面數葉片卡，導致載入極慢甚至偶發白屏，依使用者決策**已完整刪除該獨立樹種與所有 Alpha-cutout 管線**。
- **後續指引**：未來若要擴充新樹種（如歐洲赤松、垂柳、糖楓、挪威雲杉、黃金白蠟樹等），**請一律走原生 `canopyGenerator.ts` 的輕量參數化管線 + 預先快取的 CanvasTexture**，避免於主執行緒即時生成高解析度逐像素 DataTexture 或大量 Alpha-cutout 葉卡。

### D4｜成熟林冠尺度、枝下高與枝葉比例平衡
- **問題**：初期樹冠高度偏低，觀察者感覺站在枝下高（最低分枝處）緊貼樹冠下緣；且高密度覆蓋時細碎枝條過多顯得雜亂。
- **決策與實作**：
  - 全面拉高成熟林木尺度：次冠層約 `10–13.5 m`、主冠層 `14–18.5 m`、突出冠層 `18.5–23 m`，大幅提高枝下高（約 `5–11 m`），拉開樹幹圍繞 `10 × 10 m` 樣區的距離，營造真正站立於林下地面仰望高大冠層的空間感。
  - 重新平衡枝葉比：縮減各樹種主枝／二級枝／三級枝的裸枝數量與 `bareOrder2Budget`，放大並豐富葉片叢集，使高密度覆蓋時呈現「葉片飽滿、枝幹俐落不雜亂」的林相。
  - 目前原生樹種包含：`broadleaf`、`oak`、`palmate`、`pinnate`、`conifer`（冷杉，具反面雙條粉白氣孔帶與稀少直立毬果彩蛋）。

### D5｜10×10 m 雙層視差對位樣框、右鍵水平平移與「正投影彩顯」
這是樹冠模式在空間認知與野外調查擬真度上最關鍵的一系列迭代：
1. **常駐動態觀察 + 單一「回正視角」按鈕**：
   - 取消原本「垂直仰視 / 動態觀察」兩段式切換與左上角黃色提示條，改為隨時皆可直接左鍵拖曳環視（最大仰角偏移 `60°`）、滾輪縮放；底部僅保留精簡的「回正視角」按鈕（雙擊畫面亦可回正）。
2. **右鍵水平平移站位（與草本操作一致）**：
   - 按住**滑鼠右鍵**（或 Shift＋左鍵／中鍵）拖曳，可讓觀察者在**同一眼高水平面（`y = 1.55 m`）**內於 `±7.5 m`（`15 × 15 m`）範圍自由移動站位，能走到 `10 × 10 m` 樣框任意邊線或角落的正下方仰望觀察，且阻擋瀏覽器右鍵選單。
   - 「回正視角」、雙擊、換題或送出對答案時，站位與視角會平滑阻尼回歸樣區中心 `(0, 1.55, 0)`。
3. **半空雙層 10×10 m 視差對位樣線 + 加密黑色刻度環**：
   - 下層主樣框懸浮於 `y = CANOPY_FRAME_HEIGHT_M`（約 `5.90 m`），上層對位樣線位於其正上方 `+2.5 m`（約 `8.40 m`），兩層擁有完全相同的水平 `±centerOffset` 邊界座標。
   - 兩層樣線每邊皆配置 **19 條高對比黑色刻度環**（每 `0.5 m` 一格，依 `5 m` 中點 > `1 m` 主刻度 > `0.5 m` 次刻度區分寬度）。
   - 當使用者右鍵水平移動站位，看到**上下兩條樣線與對應黑線重疊成一條線**時，即代表正處於該邊界的垂直正下方（光學準星／視差對位原理）。送出對答案且鎖定中心 `10×10` 格線對照時，上層樣線會自動暫隱以免干擾格線。
4. **「正投影彩顯」即時切換按鈕（GPU Shader）**：
   - 解決站在中心仰望時因透視視差難以判斷高處枝葉是否在 `10 × 10 m` 正投影範圍內的痛點。
   - 透過 `windMaterial.ts` 中的 `CanopyOrthoMaskUniforms`（`uOrthoMaskStrength`、`uOrthoHalfSize = 5.0`），於光照與逆光計算後（`#include <opaque_fragment>` 之後、線性空間內）依世界座標 `max(|x|, |z|) <= 5.0` 判斷：
     - **範圍內**：維持完整彩色（自然色／冠層分層色）。
     - **範圍外**：平滑轉為純淨黑白灰階（避免陽光／半球光／逆光將外部誤染偏綠或偏黃；剪影模式下則淡化為柔和中灰以利區分邊界）。
   - 開啟時同步於樣框四角向上延伸細緻白色虛線至 `y = 25 m`，清楚標示垂直正投影柱體。

### D6｜即時載入動畫與進度回饋
- 於 `index.html` 內建零依賴純 HTML/CSS/SVG 開機載入畫面（植物脈動圖示、平滑進度條與即時百分比 `%`），網頁一開啟即可立即呈現視覺回饋，並透過 `src/utils/bootLoader.ts` 由 `main.tsx` 與 `App.tsx` 驅動進度直到首個 3D 場景就緒後淡出。
- 切換模式或換題生成場景時，於主畫面上方顯示同步的 Liquid Glass 階段進度條與百分比卡片。

---

## 4. 重要幾何常數與一致性備忘（後續開發必讀）

目前定義於 `src/engine/coverageEngine.ts`：

```ts
export const CANOPY_PLOT_SIZE_M = 10.0;      // 10 x 10 m 樣區寬度
export const CANOPY_FOV_DEG = 98;            // 中心透視基準垂直視角
export const CANOPY_ASPECT = 1;              // 1:1 正方形計算畫面
export const CANOPY_EYE_HEIGHT_M = 1.55;     // 林下觀察者眼高 (m)
export const CANOPY_FRAME_HEIGHT_M = 5.90... // 1.55 + 5.0 / tan(49°)
```

### ⚠️ 核心待討論／後續迭代重點
1. **樹冠覆蓋率計算基準（透視視錐 vs. 真實垂直正投影）**：
   - **現況**：`coverageEngine.ts` 中的 `canopyCam` 目前仍是位於 `(0, 1.55, 0)` 的 `PerspectiveCamera(98° FOV, 1:1)`（計算從中心仰望穿過下層 `10×10 m` 框的透視天空遮蔽率）；而「正投影彩顯」與「雙層對位樣線」呈現的是 `|x| <= 5.0 && |z| <= 5.0` 的**真實垂直正投影柱體**。
   - **後續若要將樹冠答案改為「10×10 m 垂直正投影覆蓋率（Orthographic Canopy Cover）」**（或提供「中心仰望透視 / 10×10 m 正投影」雙計分模式）：
     - 於 `coverageEngine.ts` 新增或切換 `canopyOrthoCam = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 120)`（由地面垂直向上看或由高空垂直向下看）。
     - 同步更新 `renderCanopyVisualSnapshot`、`analyzeCanopy` 與 `CalibrationModal` 的冠層解析幾何基準測試。
     - 同步更新 `CanopyViewport.tsx` 提交後的 Review 視角／格線對齊方式。
2. **文案細節同步**：
   - `src/i18n/translations.ts` 中「關於本網站」與「精度驗證」標題仍保留早期 `65°` FOV 描述（實際常數已調整為 `CANOPY_FOV_DEG = 98` 配合 `10×10 m` 樣框），建議下次更新說明文案時一併同步（或依上述計分基準決定後統一更新）。
3. **偶發載入白屏與 WebGL 穩定度**：
   - 使用者曾回報偶發白屏。建議後續可在 `QuadratViewport.tsx` 與 `CanopyViewport.tsx` 加入 `webglcontextlost` / `webglcontextrestored` 主動重建或友善重載提示，並將兩邊重複建立的 `createProceduralTextures` 改為跨元件／與 `CoverageAnalysisEngine` 共用或依需求延遲初始化，進一步降低首屏記憶體峰值與建構耗時。
4. **後續功能迭代方向建議**：
   - **擴充原生輕量樹種**：以原生骨架管線新增歐洲赤松（*Pinus sylvestris*）、垂柳（*Salix babylonica*）、糖楓（*Acer saccharum*）、挪威雲杉（*Picea abies*）等，並允許使用者在設定面板篩選樹種或林型。
   - **觸控與行動裝置支援**：目前右鍵平移以滑鼠為主，後續可於 `CanopyViewport.tsx` 加入雙指拖曳水平平移與雙指捏合縮放。
   - **練習統計與誤差校正曲線**：利用 `localStorage`（或後續接雲端）記錄每次估測的 MAE、高估／低估傾向（Bias）與不同覆蓋率區間的誤差分布圖。

---

## 5. 本地開發與建置注意事項

- **啟動開發伺服器**：`npm run dev`（預設監聽 `0.0.0.0:3000`）
- **型別檢查**：`npm run lint`（執行 `tsc --noEmit`）
- **正式打包**：`npm run build`（輸出至 `dist/`）
- **Three.js 開發守則**：
  - 所有動態建立的 `BufferGeometry`、`Material`、`Texture` 與 `WebGLRenderTarget` 均須於換題或元件卸載時呼叫 `.dispose()`。
  - 修改 `windMaterial.ts` 的 `onBeforeCompile` 時，務必維持 `customProgramCacheKey` 的唯一性，避免離屏靜態材質與互動視窗材質共用錯誤的 Shader Program。
  - 維持軟體 WebGL（`detectSoftwareWebGL()`）的按需渲染（`requestRender`）與 `afterDraw` 節流邏輯，確保無獨立顯卡環境亦不會卡死主執行緒。
