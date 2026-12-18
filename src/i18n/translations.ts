import type { Language, PlantPrototypeId } from '../types/plant';

export interface AboutSectionContent {
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface TranslationDictionary {
  appTitle: string;
  modeHerbaceous: string;
  modeCanopy: string;
  aboutBtn: string;
  ambientBtn: string;
  ambientTooltipOn: string;
  ambientTooltipOff: string;
  calibrationBtn: string;
  langToggle: string;

  // Controls & Generation
  sceneSettings: string;
  canopySettings: string;
  difficulty: string;
  levelShort: (level: number) => string;
  levelDesc: Record<1 | 2 | 3 | 4, string>;
  canopyLevelDesc: Record<1 | 2 | 3 | 4, string>;
  densityModeLabel: string;
  densityModeRandom: string;
  densityModeTarget: string;
  densityRandomHint: string;
  targetCoverage: string;
  canopyTargetCoverage: string;
  seedLabel: string;
  seedApply: string;
  regenerateScene: string;
  generatingScene: string;
  generatingCanopy: string;
  generatingCalibrating: string;
  generatingReady: string;

  // Viewport controls
  cameraTopDown: string;
  cameraOblique: string;
  cameraLowAngle: string;
  cameraReset: string;
  canopyZenithView: string;
  canopyTiltInspect: string;
  canopyRecenterView: string;
  displayModeLabel: string;
  modeNatural: string;
  modeSilhouette: string;
  modeSpeciesColor: string;
  modeCanopyLayers: string;
  breezeOn: string;
  breezeOff: string;
  canopyOrthoMaskOn: string;
  canopyOrthoMaskOff: string;
  canopyOrthoMaskTooltip: string;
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

  // About This Website Page
  aboutTitle: string;
  aboutSubtitle: string;
  aboutBackBtn: string;
  aboutQuickStepsTitle: string;
  aboutQuickSteps: Array<{ step: string; title: string; desc: string }>;
  aboutSections: AboutSectionContent[];
  aboutAuditCtaTitle: string;
  aboutAuditCtaDesc: string;
  aboutAuditCtaBtn: string;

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
    modeHerbaceous: '草本',
    modeCanopy: '樹冠',
    aboutBtn: '關於本站',
    ambientBtn: '環境音',
    ambientTooltipOn: '關閉自然環境風聲',
    ambientTooltipOff: '開啟自然環境音（風吹草地與樹葉聲）',
    calibrationBtn: '精度驗證',
    langToggle: 'EN',

    sceneSettings: '練習設定',
    canopySettings: '練習設定',
    difficulty: '難度等級',
    levelShort: (level) => `Lv. ${level}`,
    levelDesc: {
      1: '單一植物，輪廓明確',
      2: '2–3 種植物，輕度重疊',
      3: '3–4 種植物，多元交錯',
      4: '4–5 種植物，多層重疊',
    },
    canopyLevelDesc: {
      1: '單純冠層、明顯大林隙',
      2: '細碎枝葉、中等林隙',
      3: '多棵樹木、不規則林隙',
      4: '多層冠層、複雜枝葉',
    },
    densityModeLabel: '覆蓋度出題方式',
    densityModeRandom: '隨機盲測',
    densityModeTarget: '指定比例',
    densityRandomHint: '每次出題皆隨機決定密度，作答前不提示數值。',
    targetCoverage: '目標比例（約略值）',
    canopyTargetCoverage: '目標比例（約略值）',
    seedLabel: '種子碼',
    seedApply: '載入',
    regenerateScene: '換一題',
    generatingScene: '正在生成植群樣區…',
    generatingCanopy: '正在建構森林冠層與枝葉…',
    generatingCalibrating: '正在校準覆蓋度與光影…',
    generatingReady: '準備完成',

    cameraTopDown: '正俯視',
    cameraOblique: '斜視',
    cameraLowAngle: '低角',
    cameraReset: '重置視角',
    canopyZenithView: '垂直仰視（計算基準）',
    canopyTiltInspect: '動態觀察',
    canopyRecenterView: '回正視角',
    displayModeLabel: '顯示模式',
    modeNatural: '自然',
    modeSilhouette: '剪影',
    modeSpeciesColor: '分類色',
    modeCanopyLayers: '冠層分層色',
    breezeOn: '微風：開',
    breezeOff: '微風：關',
    canopyOrthoMaskOn: '正投影彩顯：開',
    canopyOrthoMaskOff: '正投影彩顯：關',
    canopyOrthoMaskTooltip:
      '僅保留 10×10 m 樣框垂直正投影範圍內的枝葉為彩色，範圍外自動轉為黑白',
    grid10x10On: '10×10 格線：開',
    grid10x10Off: '10×10 格線：關',
    quadratScaleLabel: '1.0 × 1.0 m 樣區 · 垂直投影',
    canopyScaleLabel: '10 × 10 m 樣區 · 林下地面仰望',
    restPoseNotice: '已切換回無風靜止姿態，與 2D 投影答案完全對齊',
    canopyTiltWarning: '動態觀察模式（拖曳環視完整 10×10 m 框、滾輪縮放），點「垂直仰視」或雙擊可回正',

    estimationTitle: '估測各植物覆蓋度',
    absoluteCoverNote: '分別估測每種植物佔樣區的百分比（可重疊，總和可超過 100%）。',
    speciesCode: (letter) => `Plant ${letter}`,
    individualsUnit: (n) => `${n} 株`,
    estimateInputLabel: '估測覆蓋度',
    submitAnswer: '對答案',
    nextQuestion: '下一題',
    nextCanopyQuestion: '下一題',
    totalEstimatedSum: '各植物估測總和',
    sumCanExceedNote: '可超過 100%',

    canopyEstimationTitle: '估測天空遮蔽比例',
    canopyEstimationNote:
      '左鍵拖曳環視、右鍵拖曳可於同水平面移動站位，估測 10×10 m 框內被枝幹與葉片遮住的天空比例。',
    canopyCoverInputLabel: '你的估測比例',
    canopyActualCoverLabel: '實際天空遮蔽率',
    canopySkyGapLabel: '可見天空間隙',
    canopyWoodyLabel: '其中枝幹佔比',
    canopyTreeCountUnit: (n) => `${n} 棵喬木`,
    canopyStratumSub: '次冠層',
    canopyStratumMid: '主冠層',
    canopyStratumHigh: '突出冠層',

    resultsTitle: '作答結果',
    estimatedLabel: '你的估測',
    actualLabel: '答案',
    biasLabel: '偏差',
    absErrorLabel: '絕對誤差',
    unionCoverLabel: '全樣區總覆蓋度（聯集）',
    sumCoverLabel: '各植物覆蓋度加總',
    meanAbsError: '平均誤差',
    verdictAccurate: '準確（≤ 2 pp）',
    verdictOver: (pp) => `高估 ${pp} pp`,
    verdictUnder: (pp) => `低估 ${pp} pp`,
    ppUnit: 'pp',
    ppTooltipTitle: '什麼是 pp（百分點）？',
    ppTooltipBody:
      'pp 為「Percentage Points（百分點）」的縮寫，代表你的估測值與實際覆蓋度之間的直接相減差值（估測值 − 實際值），而非相對誤差百分比。',
    ppTooltipExample:
      '例如：實際為 38%、估測為 45%，誤差為 +7.0 pp（高估 7 個百分點）；估測為 31% 則為 -7.0 pp（低估 7 個百分點）。',
    errorScaleLabel: '誤差色階：準確（綠）→ 偏大（紅）',

    analysisToolsTitle: '視覺化投影解析',
    view3DScene: '3D 樣區',
    view3DCanopy: '3D 冠層',
    viewSideBySide: '並排比較',
    viewBinaryMask: '黑白遮罩',
    viewColorOverlay: '色彩標示',
    gridOverlayToggle: '10×10 格線',
    gridCellHint: '每格 = 1% 樣區面積（10 × 10 cm）',
    canopyGridCellHint: '每格 = 1% 觀測畫面面積（10 × 10 等分）',
    isolateSpeciesLabel: '點選單一植物可單獨查看投影',
    allSpeciesOption: '顯示全部',
    sideBySideLeftLabel: '正交俯視原始植群',
    sideBySideRightLabel: '覆蓋投影分析',
    canopySideBySideLeftLabel: '垂直仰視原始冠層',
    canopySideBySideRightLabel: '天空遮蔽遮罩（扣除所有林隙）',
    soloActiveNotice: (code, actual) => `僅顯示 ${code} 完整獨立投影（不受他種遮蔽）：${actual}%`,

    prototypes: {
      graminoid: {
        name: '禾草型',
        traits: '叢生草本；葉基生，線形，全緣，平行脈',
      },
      smallBroadleaf: {
        name: '分枝小葉型',
        traits: '直立分枝草本；單葉互生，卵形，鋸齒緣',
      },
      largeBroadleaf: {
        name: '心形闊葉型',
        traits: '直立草本；單葉互生，心形，波狀緣，具長葉柄',
      },
      prostrateCreeper: {
        name: '匍匐三出葉型',
        traits: '匍匐草本，具走莖；三出複葉，小葉橢圓形，全緣',
      },
      palmateLobed: {
        name: '掌狀裂葉型',
        traits: '基生草本，具長葉柄；單葉掌狀 5–7 深裂，裂片具鋸齒',
      },
      pinnateLobed: {
        name: '羽狀裂葉型',
        traits: '直立草本；單葉互生，羽狀深裂，裂片具齒緣',
      },
      pinnateCompound: {
        name: '羽狀複葉型',
        traits: '叢生草本；一回奇數羽狀複葉，小葉對生，披針形，鋸齒緣',
      },
      basalRosette: {
        name: '蓮座草本型',
        traits: '根生葉蓮座狀排列；單葉羽狀深裂，波狀緣',
      },
    },

    aboutTitle: '關於本網站與計算方法',
    aboutSubtitle:
      'Plant Cover Trainer 是一套專為植物生態學、森林生態學與野外植群調查設計的互動式覆蓋度視覺訓練平台，完全於瀏覽器本地即時運算，免登入即可開始練習。',
    aboutBackBtn: '返回練習',
    aboutQuickStepsTitle: '三步驟快速上手',
    aboutQuickSteps: [
      {
        step: '01',
        title: '觀察 3D 植群或冠層',
        desc: '在草本模式中可自由旋轉、切換正俯視與斜視；在林下冠層模式中以垂直仰視觀察枝葉與天空間隙，也可切換剪影與分類色輔助辨識。',
      },
      {
        step: '02',
        title: '估測覆蓋百分比',
        desc: '選擇難度等級（L1–L4）與「隨機盲測」或「指定比例」，拉動滑桿或輸入數值，寫下你對各植物或冠層遮蔽率的目視估測。',
      },
      {
        step: '03',
        title: '比對誤差與投影遮罩',
        desc: '點擊「對答案」後，系統會顯示精確像素計算結果、誤差百分點（pp），並提供黑白遮罩、色彩標示與 10×10 等面積格線協助校準手感。',
      },
    ],
    aboutSections: [
      {
        title: '草本樣區：絕對覆蓋度計算規則（1 × 1 m 正交投影）',
        paragraphs: [
          '草本模式模擬標準 1 × 1 m 野外樣區，利用 WebGL2 離屏正交相機以 1024 × 1024 解析度（超過一百萬個等面積取樣像素）將 3D 植物幾何垂直投影至地面，計算精確的絕對覆蓋度（Absolute Cover）。',
        ],
        bullets: [
          '單一物種範圍為 0% 至 100%，同種植物葉片重疊區域僅計入一次（空間聯集去重）。',
          '不同物種分開獨立渲染計算：即使下層植物被上層寬葉遮住，其完整投影面積仍計入該物種自身的絕對覆蓋度。',
          '因此不同物種的絕對覆蓋度加總可以超過 100%，不須強制相加為 100%。',
          '伸出 1 × 1 m 樣框邊界以外的葉片與枝條會被正交視錐嚴格裁切，不計入樣區覆蓋度。',
        ],
      },
      {
        title: '林下冠層：固定視野透視比例與半球攝影之差異說明',
        paragraphs: [
          '林下冠層模式模擬調查者站立於林下垂直仰望樹冠。為了確保「眼睛看到的畫面」與「系統計算的答案」完全一致，本模式採用與畫面 1:1 鎖定的 65° 垂直視角、1:1 正方形透視投影（離屏計算解析度 1024 × 1024）。',
          '覆蓋度答案嚴格計算所有樹幹、多級分枝、小枝與葉片遮蔽天空的實際像素比例，並精確扣除樹冠外緣與枝葉內部所有透出天空的細碎林隙，而非僅以樹冠外輪廓凸包估算。',
          '方法學備註：本模式計算的是「平面透視正方形畫面的等權像素遮蔽率」，與森林生態學中使用魚眼鏡頭進行之半球攝影（Hemispherical Photography，依天頂角進行立體角餘弦加權的 Canopy Closure）在視野邊緣權重上略有不同，特此說明以便教學與研究人員正確解讀。',
        ],
      },
      {
        title: '隨機盲測、指定比例擾動與無風靜止基準',
        paragraphs: [
          '為了避免使用者在練習時透過介面設定反推標準答案，本平台在生成機制上採用以下設計原則：',
        ],
        bullets: [
          '「隨機盲測」模式會依你選擇的難度等級，於每次出題時在寬廣的自然密度區間內隨機生成場景，且在提交答案前完全不顯示任何目標比例提示。',
          '「指定比例」模式中的目標滑桿僅用於引導生成密度，並刻意加入小幅隨機擾動；最終標準答案一律以實際生成之 3D 幾何像素投影為準，絕非直接回傳滑桿數值。',
          '微風擺動動畫僅供視覺觀察立體層次與野外臨場感；所有標準答案均固定於「無風靜止基準姿態（Rest Pose）」下計算，提交答案後畫面亦會平滑回歸靜止姿態，與 2D 遮罩完美對齊。',
          '每道題目皆具備可重現的「種子碼（Seed）」，課堂教學時可將種子碼分享給全班，讓所有學生在完全相同的 3D 樣區下進行估測比較。',
        ],
      },
    ],
    aboutAuditCtaTitle: '想確認 GPU 面積計算是否準確？',
    aboutAuditCtaDesc:
      '你可以隨時開啟內建的「覆蓋度引擎精度驗證」，在你的瀏覽器上即時執行已知面積幾何體基準測試（矩形、圓盤、重疊聯集、邊界裁切、跨種遮蔽、透視中空林隙）以及多解析度收斂驗證。',
    aboutAuditCtaBtn: '開啟精度驗證面板',

    auditTitle: '覆蓋度引擎精度驗證',
    auditSubtitle: '於瀏覽器 GPU 離屏管線即時執行解析幾何基準與多解析度收斂測試',
    auditRunBtn: '重新執行測試',
    auditRunning: '執行驗證中…',
    auditSyntheticTitle: '草本正交解析幾何基準測試（1024 × 1024）',
    auditCanopySyntheticTitle: '冠層透視視野基準測試（1024 × 1024 · FOV 65°）',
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
    modeHerbaceous: 'Herbaceous',
    modeCanopy: 'Canopy',
    aboutBtn: 'About',
    ambientBtn: 'Ambience',
    ambientTooltipOn: 'Mute ambient wind & foliage sounds',
    ambientTooltipOff: 'Play natural wind through grass & leaves',
    calibrationBtn: 'Accuracy Audit',
    langToggle: '繁中',

    sceneSettings: 'Practice Setup',
    canopySettings: 'Practice Setup',
    difficulty: 'Difficulty',
    levelShort: (level) => `Lv. ${level}`,
    levelDesc: {
      1: 'Single plant, clear outline',
      2: '2–3 species, light overlap',
      3: '3–4 species, mixed forms',
      4: '4–5 species, dense layers',
    },
    canopyLevelDesc: {
      1: 'Simple canopy, wide gaps',
      2: 'Finer twigs, moderate gaps',
      3: 'Multiple trees, irregular gaps',
      4: 'Multi-stratum, dense twigs',
    },
    densityModeLabel: 'Density Mode',
    densityModeRandom: 'Blind Random',
    densityModeTarget: 'Target %',
    densityRandomHint: 'Randomizes density every round with no hints before you answer.',
    targetCoverage: 'Target Cover (Approx.)',
    canopyTargetCoverage: 'Target Cover (Approx.)',
    seedLabel: 'Seed',
    seedApply: 'Load',
    regenerateScene: 'New Scene',
    generatingScene: 'Building quadrat…',
    generatingCanopy: 'Building forest canopy & foliage…',
    generatingCalibrating: 'Calibrating cover & lighting…',
    generatingReady: 'Ready',

    cameraTopDown: 'Top-Down',
    cameraOblique: 'Oblique',
    cameraLowAngle: 'Low Angle',
    cameraReset: 'Reset View',
    canopyZenithView: 'Zenith View (Exact Scope)',
    canopyTiltInspect: 'Dynamic View',
    canopyRecenterView: 'Recenter',
    displayModeLabel: 'Display',
    modeNatural: 'Natural',
    modeSilhouette: 'Silhouette',
    modeSpeciesColor: 'Species Color',
    modeCanopyLayers: 'Canopy Strata',
    breezeOn: 'Breeze: On',
    breezeOff: 'Breeze: Off',
    canopyOrthoMaskOn: 'Ortho Scope: On',
    canopyOrthoMaskOff: 'Ortho Scope: Off',
    canopyOrthoMaskTooltip:
      'Keep only foliage inside the 10×10 m vertical orthographic projection in color; turn exterior foliage black & white',
    grid10x10On: '10×10 Grid: On',
    grid10x10Off: '10×10 Grid: Off',
    quadratScaleLabel: '1.0 × 1.0 m Quadrat · Vertical Cover',
    canopyScaleLabel: '10 × 10 m Plot · Forest Floor Zenith',
    restPoseNotice: 'Settled to windless rest pose for exact alignment with 2D masks',
    canopyTiltWarning: 'Dynamic View (drag to inspect full 10×10 m frame, scroll to zoom) — click Zenith View or double-click to recenter',

    estimationTitle: 'Estimate Plant Cover',
    absoluteCoverNote: 'Estimate each plant independently (0–100%; totals may exceed 100%).',
    speciesCode: (letter) => `Plant ${letter}`,
    individualsUnit: (n) => `${n} plants`,
    estimateInputLabel: 'Estimated Cover',
    submitAnswer: 'Check Answer',
    nextQuestion: 'Next Question',
    nextCanopyQuestion: 'Next Question',
    totalEstimatedSum: 'Total of Estimates',
    sumCanExceedNote: 'Can exceed 100%',

    canopyEstimationTitle: 'Estimate Sky Occlusion',
    canopyEstimationNote:
      'Left-drag to look around and right-drag to move horizontally across the plot, then estimate how much sky inside the 10×10 m frame is blocked.',
    canopyCoverInputLabel: 'Your Estimate',
    canopyActualCoverLabel: 'Actual Sky Occlusion',
    canopySkyGapLabel: 'Open Sky Gaps',
    canopyWoodyLabel: 'Woody Branches Only',
    canopyTreeCountUnit: (n) => `${n} trees`,
    canopyStratumSub: 'Sub-canopy',
    canopyStratumMid: 'Main Canopy',
    canopyStratumHigh: 'Emergent',

    resultsTitle: 'Results',
    estimatedLabel: 'Your Estimate',
    actualLabel: 'Answer',
    biasLabel: 'Bias',
    absErrorLabel: 'Abs. Error',
    unionCoverLabel: 'Total Ground Cover (Union)',
    sumCoverLabel: 'Sum of Species Covers',
    meanAbsError: 'Avg. Error',
    verdictAccurate: 'Accurate (≤ 2 pp)',
    verdictOver: (pp) => `Over +${pp} pp`,
    verdictUnder: (pp) => `Under -${pp} pp`,
    ppUnit: 'pp',
    ppTooltipTitle: 'What is pp (Percentage Points)?',
    ppTooltipBody:
      'pp stands for percentage points—the direct arithmetic difference between your estimate and the actual cover (Estimated − Actual), rather than a relative percentage error.',
    ppTooltipExample:
      'Example: if actual cover is 38% and you estimate 45%, the bias is +7.0 pp (overestimated by 7 percentage points).',
    errorScaleLabel: 'Error scale: Accurate (Green) → Large (Red)',

    analysisToolsTitle: 'Projection Analysis',
    view3DScene: '3D Quadrat',
    view3DCanopy: '3D Canopy',
    viewSideBySide: 'Side-by-Side',
    viewBinaryMask: 'Binary Mask',
    viewColorOverlay: 'Color Overlay',
    gridOverlayToggle: '10×10 Grid',
    gridCellHint: 'Each cell = 1% quadrat area (10 × 10 cm)',
    canopyGridCellHint: 'Each cell = 1% viewport area (10 × 10 cells)',
    isolateSpeciesLabel: 'Click a plant below to inspect its solo projection',
    allSpeciesOption: 'Show All',
    sideBySideLeftLabel: 'Top-Down Scene',
    sideBySideRightLabel: 'Cover Mask',
    canopySideBySideLeftLabel: 'Zenith Canopy',
    canopySideBySideRightLabel: 'Sky-Gap Mask (Gaps Excluded)',
    soloActiveNotice: (code, actual) =>
      `Showing full isolated projection for ${code} (including occluded leaves): ${actual}%`,

    prototypes: {
      graminoid: {
        name: 'Tufted Graminoid',
        traits: 'Caespitose herb; leaves basal, linear, entire, parallel-veined',
      },
      smallBroadleaf: {
        name: 'Branching Ovate Herb',
        traits: 'Branched herb; leaves simple, alternate, ovate, serrate',
      },
      largeBroadleaf: {
        name: 'Cordate Broadleaf',
        traits: 'Erect herb; leaves simple, alternate, cordate, undulate, long-petiolate',
      },
      prostrateCreeper: {
        name: 'Stoloniferous Creeper',
        traits: 'Prostrate stoloniferous herb; leaves trifoliolate, leaflets elliptic, entire',
      },
      palmateLobed: {
        name: 'Palmatipartite Herb',
        traits: 'Basal long-petiolate herb; blades palmately 5–7-parted, lobes serrate',
      },
      pinnateLobed: {
        name: 'Pinnatipartite Herb',
        traits: 'Erect herb; leaves simple, alternate, pinnatipartite, lobes dentate',
      },
      pinnateCompound: {
        name: 'Odd-Pinnate Compound',
        traits: 'Tufted herb; once odd-pinnate, leaflets opposite, lanceolate, serrate',
      },
      basalRosette: {
        name: 'Rosulate Herb',
        traits: 'Leaves basal, rosulate; blades pinnatifid with undulate margins',
      },
    },

    aboutTitle: 'About This Website & Methodology',
    aboutSubtitle:
      'Plant Cover Trainer is a lightweight interactive training tool for plant ecology, forest ecology, and field vegetation surveys—running entirely in your browser with no account required.',
    aboutBackBtn: 'Back to Practice',
    aboutQuickStepsTitle: 'How to Practice in 3 Steps',
    aboutQuickSteps: [
      {
        step: '01',
        title: 'Inspect the 3D Scene',
        desc: 'Orbit or switch top-down/oblique views in the 1×1 m quadrat, or look straight up at the forest canopy. Toggle Silhouette or Color modes anytime for visual study.',
      },
      {
        step: '02',
        title: 'Enter Your Estimates',
        desc: 'Pick a difficulty level (L1–L4) and choose Blind Random or Target % mode, then enter your visual percentage estimate for each species or total sky occlusion.',
      },
      {
        step: '03',
        title: 'Review Masks & Calibrate',
        desc: 'Submit to see exact GPU-measured cover, signed error in percentage points (pp), binary/color masks, and a 10×10 equal-area grid to sharpen your visual intuition.',
      },
    ],
    aboutSections: [
      {
        title: 'Herbaceous Quadrat: Absolute Cover Rules (1 × 1 m Orthographic Projection)',
        paragraphs: [
          'The herbaceous mode simulates a standard 1 × 1 m field quadrat. An offscreen WebGL2 orthographic camera renders each species vertically onto the ground plane at 1024 × 1024 resolution (>1 million equal-area pixels) to compute exact Absolute Cover.',
        ],
        bullets: [
          'Each species is scored from 0% to 100%; overlapping leaves of the same species are counted only once (spatial union).',
          'Different species are evaluated independently: understory foliage shaded by taller species still counts in full toward its own species cover.',
          'Because strata overlap, the sum of individual species covers may naturally exceed 100%.',
          'Foliage extending beyond the 1 × 1 m quadrat frame is strictly clipped by the orthographic frustum and excluded.',
        ],
      },
      {
        title: 'Forest Canopy: Perspective Pixel Ratio vs. Hemispherical Closure',
        paragraphs: [
          'The canopy mode simulates an understory observer looking vertically up through multi-stratum woody crowns. To guarantee 1:1 visual fidelity between what you see and what is measured, both the viewport and offscreen GPU analyzer share an identical fixed 65° vertical FOV and 1:1 square aspect ratio (1024 × 1024).',
          'The measured answer counts every pixel occluded by trunks, woody boughs, twigs, and leaves while strictly deducting all open sky gaps inside crown silhouettes—never approximating crowns as solid convex hulls.',
          'Methodological note: this mode measures equal-weight planar perspective pixel occlusion across the 1:1 square frame. Unlike fisheye hemispherical photography (cosine-weighted solid-angle canopy closure), peripheral pixels are weighted equally with central pixels so visual judgment directly matches the screen.',
        ],
      },
      {
        title: 'Blind Random Mode, Target Jitter & Windless Rest Pose',
        paragraphs: [
          'To ensure genuine estimation training rather than reverse-engineering UI controls, the generator follows four transparent rules:',
        ],
        bullets: [
          'Blind Random mode chooses a fresh unpredictable cover density every round across a wide natural range while honoring your selected Difficulty (L1–L4), with zero numeric hints before submission.',
          'Target % mode uses your slider only to guide generation density and adds intentional random jitter; the ground-truth answer is always measured directly from the rendered 3D geometry.',
          'Wind animation is strictly for realistic field observation. Ground-truth cover is always calculated in the windless Rest Pose, and submitting smoothly settles plants to Rest Pose for 1:1 alignment with 2D masks.',
          'Every scene has a reproducible Scene ID (Seed) so instructors and students can load the exact same 3D quadrat or canopy station for classroom comparison.',
        ],
      },
    ],
    aboutAuditCtaTitle: 'Verify GPU Area Accuracy Live',
    aboutAuditCtaDesc:
      'Open the built-in Accuracy Audit anytime to run live synthetic benchmarks (known-area square, disk, overlap union, boundary clip, occluded understory, perspective hollow sky-gap frame) and multi-resolution convergence checks directly on your GPU.',
    aboutAuditCtaBtn: 'Open Accuracy Audit',

    auditTitle: 'Coverage Engine Accuracy Audit',
    auditSubtitle: 'Live GPU offscreen benchmarks and multi-resolution convergence checks',
    auditRunBtn: 'Re-run Benchmarks',
    auditRunning: 'Running audit…',
    auditSyntheticTitle: 'Herbaceous Orthographic Benchmarks (1024 × 1024)',
    auditCanopySyntheticTitle: 'Canopy Perspective Benchmarks (1024 × 1024 · FOV 65°)',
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
