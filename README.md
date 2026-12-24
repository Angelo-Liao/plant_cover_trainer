# Plant Cover Trainer｜植物覆蓋度估測訓練平台

互動式 3D 程序化植物覆蓋度估測訓練平台，協助植物生態學、森林生態學與野外植群調查學習者建立精準的覆蓋度面積比例直覺。

**線上體驗**：[https://angelo-liao.github.io/plant_cover_trainer/](https://angelo-liao.github.io/plant_cover_trainer/)

## 主要功能

- **草本樣區模式（Herbaceous Quadrat）**：1 × 1 m 野外樣區，8 種程序化草本植物形態原型，支援多角度 3D 觀察與各物種獨立絕對覆蓋度估測。
- **森林樹冠模式（Forest Canopy）**：模擬林下 1.55 m 眼高仰望 10 × 10 m 成熟林冠，支援左鍵環視、右鍵水平平移站位、雙層視差對位樣線、自然／剪影／分層色切換與「正投影彩顯」輔助檢視。
- **精準 GPU 離屏計算與精度驗證**：標準答案一律於無風靜止姿態下透過瀏覽器本地 WebGL2 離屏渲染逐像素計數，並內建即時「精度驗證（Accuracy Audit）」面板供檢驗。
- **教學友善與防作弊設計**：提供「隨機盲測」與「指定比例」兩種出題模式；支援固定種子碼（Seed）供課堂同步練習，並完整支援繁體中文／英文切換與自然風聲環境音。
- **純前端、免登入**：所有 3D 幾何、貼圖與運算皆於使用者瀏覽器本地執行。

## 本地開發

```bash
# 安裝依賴（使用 Bun 或 npm 皆可）
bun install

# 啟動本地開發伺服器（預設 http://localhost:3000）
bun run dev

# 型別檢查
bun run lint

# 打包正式版本（輸出至 dist/）
bun run build
```

## 自動部署

專案已設定 GitHub Actions（[.github/workflows/deploy.yml](.github/workflows/deploy.yml)），推送至 `main` 分支後會自動建置並部署至 GitHub Pages。

## 技術堆疊

- React 19 + TypeScript + Vite 8 + Tailwind CSS v4
- Three.js（WebGL2 + 自訂微風／正投影彩顯 Shader）
- Web Audio API（自然環境風聲）

更詳細的系統架構、模組地圖與設計決策紀錄請見 [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md)。
