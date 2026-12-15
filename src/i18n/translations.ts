import type { Language, PlantPrototypeId } from '../types/plant';

export interface TranslationDictionary {
  appTitle: string;
  modeHerbaceous: string;
  modeCanopy: string;
  calibrationBtn: string;
  langToggle: string;

  // Controls & Generation
  sceneSettings: string;
  canopySettings: string;
  difficulty: string;
  levelShort: (level: number) => string;
  levelDesc: Record<1 | 2 | 3 | 4, string>;
  canopyLevelDesc: Record<1 | 2 | 3 | 4, string>;
  targetCoverage: string;
  canopyTargetCoverage: string;
  targetCoverageHint: string;
  canopyTargetCoverageHint: string;
  seedLabel: string;
  seedApply: string;
  regenerateScene: string;
  generatingScene: string;
  generatingCanopy: string;

  // Viewport controls
  cameraTopDown: string;
  cameraOblique: string;
  cameraLowAngle: string;
  cameraReset: string;
  canopyZenithView: string;
  canopyTiltInspect: string;
  displayModeLabel: string;
  modeNatural: string;
  modeSilhouette: string;
  modeSpeciesColor: string;
  modeCanopyLayers: string;
  breezeOn: string;
  breezeOff: string;
  grid10x10On: string;
  grid10x10Off: string;
  quadratScaleLabel: string;
  canopyScaleLabel: string;
  restPoseNotice: string;
  canopyTiltWarning: string;

  // Species & Estimation (Herbaceous)
  estimationTitle: string;
  absoluteCoverNote: string;
  speciesCode: (letter: string) => string;
  individualsUnit: (n: number) => string;
  estimateInputLabel: string;
  submitAnswer: string;
  nextQuestion: string;
  nextCanopyQuestion: string;
  totalEstimatedSum: string;
  sumCanExceedNote: string;

  // Canopy Estimation & Results
  canopyEstimationTitle: string;
  canopyEstimationNote: string;
  canopyCoverInputLabel: string;
  canopyActualCoverLabel: string;
  canopySkyGapLabel: string;
  canopyWoodyLabel: string;
  canopyTreeCountUnit: (n: number) => string;
  canopyProjectionNoteTitle: string;
  canopyProjectionNoteBody: string;
  canopyStratumSub: string;
  canopyStratumMid: string;
  canopyStratumHigh: string;

  // Answer feedback
  resultsTitle: string;
  estimatedLabel: string;
  actualLabel: string;
  biasLabel: string;
  absErrorLabel: string;
  unionCoverLabel: string;
  sumCoverLabel: string;
  meanAbsError: string;
  verdictAccurate: string;
  verdictOver: (pp: string) => string;
  verdictUnder: (pp: string) => string;
  ppUnit: string;
  ppTooltipTitle: string;
  ppTooltipBody: string;
  ppTooltipExample: string;
  errorScaleLabel: string;

  // Answer visualization
  analysisToolsTitle: string;
  view3DScene: string;
  view3DCanopy: string;
  viewSideBySide: string;
  viewBinaryMask: string;
  viewColorOverlay: string;
  gridOverlayToggle: string;
  gridCellHint: string;
  canopyGridCellHint: string;
  isolateSpeciesLabel: string;
  allSpeciesOption: string;
  sideBySideLeftLabel: string;
  sideBySideRightLabel: string;
  canopySideBySideLeftLabel: string;
  canopySideBySideRightLabel: string;
  soloActiveNotice: (code: string, actual: string) => string;

  // Plant Prototypes
  prototypes: Record<
    PlantPrototypeId,
    {
      name: string;
      traits: string;
    }
  >;

  // Calibration & Accuracy Audit Modal
  auditTitle: string;
  auditSubtitle: string;
  auditRunBtn: string;
  auditRunning: string;
  auditSyntheticTitle: string;
  auditCanopySyntheticTitle: string;
  auditConvergenceTitle: string;
  auditCanopyConvergenceTitle: string;
  auditConvergenceDesc: string;
  auditColTest: string;
  auditColExpected: string;
  auditColMeasured: string;
  auditColError: string;
  auditColStatus: string;
  auditPass: string;
  auditFail: string;
  auditResCol: string;
  auditUnionCol: string;
  auditDeltaCol: string;
  auditTimeCol: string;
  auditClose: string;
  auditTests: Record<string, { title: string; desc: string }>;

  // Error / Fallback
  webglUnavailableTitle: string;
  webglUnavailableDesc: string;
}

export const TRANSLATIONS: Record<Language, TranslationDictionary> = {
  'zh-TW': {
    appTitle: 'Plant Cover Trainer',
    modeHerbaceous: '草本樣區',
    modeCanopy: '林下冠層',
    calibrationBtn: '精度驗證',
    langToggle: 'EN',

    sceneSettings: '樣區設定',
    canopySettings: '冠層樣點設定',
    difficulty: '難度等級',
    levelShort: (level) => `L${level}`,
    levelDesc: {
      1: '單一植物形態，輪廓明確',
      2: '2–3 種植物，輕度重疊',
      3: '3–4 種植物，多元形態與交錯',
      4: '4–5 種植物，垂直分層與複雜重疊',
    },
    canopyLevelDesc: {
      1: '單純冠層及明顯大型林隙',
      2: '較細碎枝葉與中等林隙',
      3: '多棵樹木、複葉與不規則林隙',
      4: '多層冠層（次冠／主冠）與複雜枝葉',
    },
    targetCoverage: '目標總覆蓋度區間',
    canopyTargetCoverage: '目標天空遮蔽區間',
    targetCoverageHint: '僅控制生成密度並含隨機擾動，答案由正交像素精算',
    canopyTargetCoverageHint: '僅引導樹冠密度並含隨機擾動，答案嚴格扣除枝葉天空間隙',
    seedLabel: '種子碼',
    seedApply: '套用',
    regenerateScene: '重新生成',
    generatingScene: '建構植群與計算中…',
    generatingCanopy: '建構森林分枝冠層與計算中…',

    cameraTopDown: '正俯視',
    cameraOblique: '斜視',
    cameraLowAngle: '低角',
    cameraReset: '重置視角',
    canopyZenithView: '垂直仰視（計算基準）',
    canopyTiltInspect: '微傾觀察分層',
    displayModeLabel: '顯示模式',
    modeNatural: '自然',
    modeSilhouette: '剪影',
    modeSpeciesColor: '分類色',
    modeCanopyLayers: '冠層分層色',
    breezeOn: '微風：開',
    breezeOff: '微風：關',
    grid10x10On: '10×10 格線：開',
    grid10x10Off: '10×10 格線：關',
    quadratScaleLabel: '1.0 × 1.0 m 樣區 · 正交垂直投影',
    canopyScaleLabel: '林下仰望 · FOV 65° 固定矩形透視（4:3）',
    restPoseNotice: '已平滑回歸無風靜止基準姿態，與 2D 投影遮罩完全對齊',
    canopyTiltWarning: '目前為微傾檢視模式，估測前請切回「垂直仰視」以對齊計算視野',

    estimationTitle: '絕對覆蓋度估測',
    absoluteCoverNote: '各植物獨立計算水平垂直投影（0–100%），總和可超過 100%',
    speciesCode: (letter) => `Plant ${letter}`,
    individualsUnit: (n) => `${n} 株`,
    estimateInputLabel: '估測覆蓋度',
    submitAnswer: '提交估測答案',
    nextQuestion: '下一題（生成全新樣區）',
    nextCanopyQuestion: '下一題（生成全新冠層）',
    totalEstimatedSum: '各物種估測加總',
    sumCanExceedNote: '不須加總為 100%',

    canopyEstimationTitle: '冠層天空遮蔽率估測',
    canopyEstimationNote:
      '請估測整個矩形畫面中被樹幹、枝條與葉片遮蔽的天空比例（0–100%），必須扣除樹冠內部所有可見天空之細碎間隙。',
    canopyCoverInputLabel: '估測天空遮蔽比例',
    canopyActualCoverLabel: '實際天空遮蔽率',
    canopySkyGapLabel: '可見天空間隙（林隙）',
    canopyWoodyLabel: '枝幹獨立遮蔽占比',
    canopyTreeCountUnit: (n) => `${n} 棵喬木`,
    canopyProjectionNoteTitle: '透視畫面比例 vs. 半球立體角說明',
    canopyProjectionNoteBody:
      '本模式採用與畫面完全一致的 65° 固定視野透視矩形像素遮蔽率，確保所見即所算；與森林生態學魚眼半球攝影（天頂角餘弦加權立體角比例）在邊緣視角權重上略有差異。',
    canopyStratumSub: '次冠層',
    canopyStratumMid: '主冠層',
    canopyStratumHigh: '突出冠層',

    resultsTitle: '答案解析與誤差評估',
    estimatedLabel: '你的估測',
    actualLabel: '實際計算',
    biasLabel: '偏差',
    absErrorLabel: '絕對誤差',
    unionCoverLabel: '全樣區總植被覆蓋度（聯集）',
    sumCoverLabel: '各物種覆蓋度加總',
    meanAbsError: '平均絕對誤差',
    verdictAccurate: '準確（誤差 ≤ 2 pp）',
    verdictOver: (pp) => `高估 ${pp} pp`,
    verdictUnder: (pp) => `低估 ${pp} pp`,
    ppUnit: 'pp',
    ppTooltipTitle: '什麼是 pp（百分點）？',
    ppTooltipBody:
      'pp 為「Percentage Points（百分點）」的縮寫，代表你的估測值與實際覆蓋度之間的直接相減差值（估測值 − 實際值），而非相對誤差百分比。',
    ppTooltipExample:
      '例如：實際為 38%、估測為 45%，誤差為 +7.0 pp（高估 7 個百分點）；估測為 31% 則為 -7.0 pp（低估 7 個百分點）。',
    errorScaleLabel: '誤差色階：小（綠）→ 大（紅）',

    analysisToolsTitle: '視覺化投影解析',
    view3DScene: '3D 樣區',
    view3DCanopy: '3D 冠層',
    viewSideBySide: '並排比較',
    viewBinaryMask: '黑白遮罩',
    viewColorOverlay: '色彩標示',
    gridOverlayToggle: '10×10 等面積格線',
    gridCellHint: '每格 = 1% 樣區面積（10 × 10 cm）',
    canopyGridCellHint: '每格 = 1% 觀測畫面像素面積（10 × 10 等分）',
    isolateSpeciesLabel: '單一物種隔離檢視',
    allSpeciesOption: '全部物種',
    sideBySideLeftLabel: '正交俯視原始植群',
    sideBySideRightLabel: '正交覆蓋投影分析',
    canopySideBySideLeftLabel: '垂直仰視原始冠層',
    canopySideBySideRightLabel: '天空遮蔽二值遮罩（扣除所有林隙）',
    soloActiveNotice: (code, actual) => `僅顯示 ${code} 完整獨立投影（不受他種遮蔽）：${actual}%`,

    prototypes: {
      graminoid: {
        name: '禾本科型',
        traits: '線形彎曲葉 · 叢生型 · 基生',
      },
      smallBroadleaf: {
        name: '小型單葉型',
        traits: '細小卵形單葉 · 分枝型 · 互生',
      },
      largeBroadleaf: {
        name: '大型單葉型',
        traits: '寬大心形單葉 · 直立型 · 明顯遮蔽',
      },
      prostrateCreeper: {
        name: '匍匐蔓生型',
        traits: '貼地匍匐莖 · 三出複葉 · 跨隙延伸',
      },
      palmateLobed: {
        name: '掌狀裂葉型',
        traits: '掌狀深裂鋸齒葉緣 · 不規則內隙',
      },
      pinnateLobed: {
        name: '羽狀裂葉型',
        traits: '直立羽狀深裂葉 · 交錯缺刻輪廓',
      },
      pinnateCompound: {
        name: '羽狀複葉型',
        traits: '拱形葉軸對生小葉 · 細碎透空輪廓',
      },
      basalRosette: {
        name: '貼地蓮座型',
        traits: '倒披針波狀葉 · 基生放射排列',
      },
    },

    auditTitle: '覆蓋度引擎精度驗證',
    auditSubtitle: '於瀏覽器 GPU 離屏管線即時執行解析幾何基準與多解析度收斂測試',
    auditRunBtn: '重新執行測試',
    auditRunning: '執行驗證中…',
    auditSyntheticTitle: '草本正交解析幾何基準測試（1024 × 1024）',
    auditCanopySyntheticTitle: '冠層透視視野基準測試（1024 × 768 · FOV 65°）',
    auditConvergenceTitle: '當前真實植群之多解析度收斂驗證',
    auditCanopyConvergenceTitle: '當前森林冠層之多解析度收斂驗證',
    auditConvergenceDesc: '比較低至高解析度下同幾何場景的覆蓋度收斂誤差與 GPU 計算耗時',
    auditColTest: '測試項目',
    auditColExpected: '理論值',
    auditColMeasured: 'GPU 實測',
    auditColError: '誤差',
    auditColStatus: '結果',
    auditPass: '通過',
    auditFail: '超標',
    auditResCol: '解析度',
    auditUnionCol: '覆蓋度',
    auditDeltaCol: '與最高解析度差值',
    auditTimeCol: '耗時',
    auditClose: '關閉',
    auditTests: {
      rect25: {
        title: '單一矩形面積基準',
        desc: '0.50 × 0.50 m 水平方片（理論面積 0.25 m²）',
      },
      circle: {
        title: '圓形曲線面積基準',
        desc: '半徑 0.30 m 圓盤（理論面積 π × 0.09 ≈ 28.27%）',
      },
      overlapUnion: {
        title: '同種重疊去重驗證',
        desc: '兩片 0.50 × 0.50 m 同種方片重疊 50%（聯集 37.50%，不可重複計數）',
      },
      boundaryClip: {
        title: '樣區邊界裁切驗證',
        desc: '0.50 × 0.50 m 方片置於樣區右緣中心（框外 50% 不計入）',
      },
      occludedSpeciesB: {
        title: '跨種垂直遮蔽獨立計算',
        desc: '物種 A（36%）完全覆蓋下方物種 B（25%），驗證 B 獨立完整計得 25%',
      },
      canopyHalfSky: {
        title: '透視半天遮蔽基準',
        desc: '於仰望視錐左半幅放置精確遮板（理論天空遮蔽 50.00%）',
      },
      canopyHollowFrame: {
        title: '冠層內部天空間隙扣除驗證',
        desc: '外框佔畫面 64% 但中央開孔佔 25%，驗證實際遮蔽為 39.00%（不計外輪廓凸包）',
      },
    },

    webglUnavailableTitle: '無法初始化 WebGL2 3D 渲染環境',
    webglUnavailableDesc: '請確認瀏覽器已啟用硬體加速或使用支援 WebGL2 的現代瀏覽器。',
  },

  en: {
    appTitle: 'Plant Cover Trainer',
    modeHerbaceous: 'Herbaceous Quadrat',
    modeCanopy: 'Forest Canopy',
    calibrationBtn: 'Accuracy Audit',
    langToggle: '繁中',

    sceneSettings: 'Quadrat Setup',
    canopySettings: 'Canopy Station Setup',
    difficulty: 'Difficulty',
    levelShort: (level) => `L${level}`,
    levelDesc: {
      1: 'Single morphology, clear outline',
      2: '2–3 species, light overlap',
      3: '3–4 species, mixed forms & overlap',
      4: '4–5 species, vertical strata & dense overlap',
    },
    canopyLevelDesc: {
      1: 'Simple canopy with distinct open gaps',
      2: 'Finer branching & moderate sky gaps',
      3: 'Multiple trees, mixed foliage & irregular gaps',
      4: 'Multi-stratum crowns & complex twig network',
    },
    targetCoverage: 'Target Cover Range',
    canopyTargetCoverage: 'Target Sky Occlusion Range',
    targetCoverageHint: 'Guides generation density with random jitter; answers are pixel-computed',
    canopyTargetCoverageHint: 'Guides crown density with jitter; exact answer deducts all internal sky gaps',
    seedLabel: 'Seed',
    seedApply: 'Load',
    regenerateScene: 'Regenerate',
    generatingScene: 'Building plants & computing…',
    generatingCanopy: 'Building forest canopy & computing…',

    cameraTopDown: 'Top-Down',
    cameraOblique: 'Oblique',
    cameraLowAngle: 'Low Angle',
    cameraReset: 'Reset View',
    canopyZenithView: 'Zenith View (Exact Scope)',
    canopyTiltInspect: 'Tilt Inspect Strata',
    displayModeLabel: 'Display',
    modeNatural: 'Natural',
    modeSilhouette: 'Silhouette',
    modeSpeciesColor: 'Species Color',
    modeCanopyLayers: 'Canopy Strata',
    breezeOn: 'Breeze: On',
    breezeOff: 'Breeze: Off',
    grid10x10On: '10×10 Grid: On',
    grid10x10Off: '10×10 Grid: Off',
    quadratScaleLabel: '1.0 × 1.0 m Quadrat · Orthographic Vertical Cover',
    canopyScaleLabel: 'Understory Zenith · Fixed 65° Perspective (4:3)',
    restPoseNotice: 'Settled to windless rest pose for pixel-exact alignment with 2D masks',
    canopyTiltWarning: 'Tilt inspection active—return to Zenith View to match exact measured frame',

    estimationTitle: 'Absolute Cover Estimates',
    absoluteCoverNote: 'Each species is measured independently (0–100%); totals may exceed 100%',
    speciesCode: (letter) => `Plant ${letter}`,
    individualsUnit: (n) => `${n} plants`,
    estimateInputLabel: 'Estimated Cover',
    submitAnswer: 'Submit Estimates',
    nextQuestion: 'Next Quadrat',
    nextCanopyQuestion: 'Next Canopy Scene',
    totalEstimatedSum: 'Sum of Estimates',
    sumCanExceedNote: 'Need not sum to 100%',

    canopyEstimationTitle: 'Canopy Sky Occlusion Estimate',
    canopyEstimationNote:
      'Estimate the percentage of the rectangular sky frame occluded by trunks, branches, and leaves (0–100%). Deduct all visible sky gaps inside crown outlines.',
    canopyCoverInputLabel: 'Estimated Sky Occlusion',
    canopyActualCoverLabel: 'Actual Sky Occlusion',
    canopySkyGapLabel: 'Open Sky Gaps',
    canopyWoodyLabel: 'Woody Branch Occlusion',
    canopyTreeCountUnit: (n) => `${n} trees`,
    canopyProjectionNoteTitle: 'Perspective Pixel Ratio vs. Hemispherical Closure',
    canopyProjectionNoteBody:
      'This mode computes exact 65° planar perspective pixel occlusion matching your screen frame 1:1. Unlike fisheye hemispherical photography (cosine-weighted solid angle), every visible screen pixel carries equal weight.',
    canopyStratumSub: 'Sub-canopy',
    canopyStratumMid: 'Main Canopy',
    canopyStratumHigh: 'Emergent',

    resultsTitle: 'Results & Error Analysis',
    estimatedLabel: 'Estimated',
    actualLabel: 'Actual',
    biasLabel: 'Bias',
    absErrorLabel: 'Abs. Error',
    unionCoverLabel: 'Total Ground Cover (Union)',
    sumCoverLabel: 'Sum of Species Covers',
    meanAbsError: 'Mean Abs. Error',
    verdictAccurate: 'Accurate (≤ 2 pp)',
    verdictOver: (pp) => `Over +${pp} pp`,
    verdictUnder: (pp) => `Under -${pp} pp`,
    ppUnit: 'pp',
    ppTooltipTitle: 'What is pp (Percentage Points)?',
    ppTooltipBody:
      'pp stands for percentage points—the direct arithmetic difference between your estimate and the actual cover (Estimated − Actual), rather than a relative percentage error.',
    ppTooltipExample:
      'Example: if actual cover is 38% and you estimate 45%, the bias is +7.0 pp (overestimated by 7 percentage points).',
    errorScaleLabel: 'Error scale: Small (Green) → Large (Red)',

    analysisToolsTitle: 'Projection Analysis',
    view3DScene: '3D Quadrat',
    view3DCanopy: '3D Canopy',
    viewSideBySide: 'Side-by-Side',
    viewBinaryMask: 'Binary Mask',
    viewColorOverlay: 'Color Overlay',
    gridOverlayToggle: '10×10 Equal-Area Grid',
    gridCellHint: 'Each cell = 1% quadrat area (10 × 10 cm)',
    canopyGridCellHint: 'Each cell = 1% viewport pixel area (10 × 10 equal cells)',
    isolateSpeciesLabel: 'Isolate Species Projection',
    allSpeciesOption: 'All Species',
    sideBySideLeftLabel: 'Orthographic Top-Down Scene',
    sideBySideRightLabel: 'Orthographic Cover Mask',
    canopySideBySideLeftLabel: 'Zenith Upward Canopy',
    canopySideBySideRightLabel: 'Binary Sky-Gap Mask (Gaps Excluded)',
    soloActiveNotice: (code, actual) =>
      `Showing full isolated projection for ${code} (including occluded leaves): ${actual}%`,

    prototypes: {
      graminoid: {
        name: 'Tufted Graminoid',
        traits: 'Linear arched blades · Tufted · Basal',
      },
      smallBroadleaf: {
        name: 'Small Simple-Leaf',
        traits: 'Fine ovate simple leaves · Branching · Alternate',
      },
      largeBroadleaf: {
        name: 'Large Simple-Leaf',
        traits: 'Wide cordate simple blades · Erect · Strong shade',
      },
      prostrateCreeper: {
        name: 'Prostrate Creeper',
        traits: 'Creeping stolons · Trifoliate · Gap-spanning',
      },
      palmateLobed: {
        name: 'Palmate-Lobed Forb',
        traits: 'Deeply palmate-lobed margins · Internal gaps',
      },
      pinnateLobed: {
        name: 'Pinnate-Lobed Forb',
        traits: 'Upright deeply pinnate-lobed blades · Serrate sinuses',
      },
      pinnateCompound: {
        name: 'Pinnate Compound',
        traits: 'Arched rachis paired leaflets · Fine airy texture',
      },
      basalRosette: {
        name: 'Basal Rosette',
        traits: 'Undulate oblanceolate leaves · Radial basal',
      },
    },

    auditTitle: 'Coverage Engine Accuracy Audit',
    auditSubtitle: 'Live GPU offscreen benchmarks and multi-resolution convergence checks',
    auditRunBtn: 'Re-run Benchmarks',
    auditRunning: 'Running audit…',
    auditSyntheticTitle: 'Herbaceous Orthographic Benchmarks (1024 × 1024)',
    auditCanopySyntheticTitle: 'Canopy Perspective Benchmarks (1024 × 768 · FOV 65°)',
    auditConvergenceTitle: 'Live Plant Scene Resolution Convergence',
    auditCanopyConvergenceTitle: 'Live Forest Canopy Resolution Convergence',
    auditConvergenceDesc: 'Compares identical 3D geometry across increasing offscreen resolutions',
    auditColTest: 'Benchmark',
    auditColExpected: 'Expected',
    auditColMeasured: 'Measured',
    auditColError: 'Error',
    auditColStatus: 'Status',
    auditPass: 'Pass',
    auditFail: 'Fail',
    auditResCol: 'Resolution',
    auditUnionCol: 'Cover',
    auditDeltaCol: 'Δ vs Max Res',
    auditTimeCol: 'Time',
    auditClose: 'Close',
    auditTests: {
      rect25: {
        title: 'Known-Area Square',
        desc: '0.50 × 0.50 m horizontal square (exact area 25.00%)',
      },
      circle: {
        title: 'Known-Area Disk',
        desc: 'Radius 0.30 m disk (exact area π × 0.09 ≈ 28.27%)',
      },
      overlapUnion: {
        title: 'Same-Species Overlap Union',
        desc: 'Two 0.50 × 0.50 m squares overlapping 50% (union 37.50%, no double count)',
      },
      boundaryClip: {
        title: 'Quadrat Boundary Clipping',
        desc: '0.50 × 0.50 m square centered on quadrat edge (outside half excluded → 12.50%)',
      },
      occludedSpeciesB: {
        title: 'Occluded Understory Species',
        desc: 'Species A (36%) fully covers Species B (25%); verifies B still computes 25.00%',
      },
      canopyHalfSky: {
        title: 'Perspective Half-Sky Occlusion',
        desc: 'Exact occlusion plane covering left half of upward 65° frustum (50.00%)',
      },
      canopyHollowFrame: {
        title: 'Internal Canopy Sky-Gap Deduction',
        desc: 'Outer crown frame covers 64% with a 25% open sky gap inside → verifies 39.00%',
      },
    },

    webglUnavailableTitle: 'WebGL2 Renderer Unavailable',
    webglUnavailableDesc: 'Please enable hardware acceleration or open this app in a browser supporting WebGL2.',
  },
};
