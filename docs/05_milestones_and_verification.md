# 05. 分階段實作里程碑與驗證契約

> 本文件定義開發順序、資料檢查規則、公式測試值與驗收標準。欄位、公式與流程的內容以 `01`–`04` 為準。

## 5.1 共同規則

- 依 Phase 1 → 5 進行。前一階段的自動檢查與人工驗收全部通過後，才開始下一階段。
- 每個 Phase 的 `npm run check` 必須通過：依序執行型別檢查、lint、`validate-data`、單元測試、整合測試與正式建置。任何一項失敗即回傳非 0。
- 發現規格矛盾時停下來修正規劃書，不得自行發明數值或欄位，也不得放寬測試。
- 公式期望值容許相對誤差 0.1%；期望值為 0 時容許絕對誤差 `1e-9`。
- 模擬測試不得依賴 WebGL、音效或 DOM，必須能在 Node 執行。

## 5.2 資料驗證規則

`validate-data` 檢查 `data/` 全部檔案，一次列出所有錯誤，格式為 `檔名:JSON 路徑: 規則編號: 說明`。

| 編號 | 規則 |
|---|---|
| V-01 | 每個資料檔通過對應 Schema；未知欄位、缺欄位、型別錯誤與超出區間都失敗 |
| V-02 | 同檔 `id` 唯一；`version.json` 為有效的 `x.y.z` |
| V-03 | 所有引用存在：機型、武器、彈種、攻擊、敵人、關卡 ID；敵人的 `attackId`、`traits.split.childEnemyId`、關卡的 `enemyId` 與 `targetEnemyId` 亦同 |
| V-04 | `visualId`、`sfxId`、`bgmId` 都存在於 `assets.json`，且 `kind` 相符；`01` §1.7 必備清單齊全 |
| V-05 | `prerequisiteStrikerIds` 與 `prerequisiteMissionId` 沒有循環；前置機型 `tier` 小於本機型 |
| V-06 | 角色 `defaultLoadout` 對該角色合法，且預設機型與武器屬於初始解鎖內容（`reserved` 角色免後半項） |
| V-07 | `strengthOffset > 0` 時 `tags` 含 `strength.superhuman` |
| V-08 | 射擊武器 `maxRangeM > effectiveRangeM`；`ammoTypes` 必含 `ball` |
| V-09 | `melee.clearsBolts = false` 時 `clearRadiusM = 0`；為 `true` 時 `clearRadiusM > 0` |
| V-10 | 改裝的 `valueByLevel` 與 `costByLevel` 長度等於 `maxLevel`；`unlockAmmoByLevel` 長度為 0 或 `maxLevel`；`mul` 值在 0.5 至 2；`stat` 屬於 `target` 可用的集合（見下）；每項改裝至少有一個代價效果；`target = "weapon"` 時 `appliesToKinds` 非空，否則為空 |
| V-11 | 敵人同一 `sector` 的 `layer` 從 0 連續且不重複；`plateId` 唯一；`core = null` 時所有 `enableWhenCoreHpBelow = 1`；外層 box 完整包住同 sector 的內層 box。非 null 的後期特性列為警告（尚未實作）；`core.detection = "sense"` 自 Phase 3 起已實作，不再警告 `[設計假設]` |
| V-12 | `single_track` 的使用者符合 `sweepDegPerSec × π/180 × preferredRangeM ≤ 85`；`grid_cross.count` 為偶數；攻擊 `rangeM ≥ preferredRangeM`；bolt 的 `activeSec = (count − 1) × intervalSec`（±0.001） |
| V-13 | 關卡 `rankTimeSec.s < a < b ≤ timeLimitSec`；`protect_convoy` 必有 `convoy`，其他類型必為 `null`；`minSurvivors ≤ count`；`destroy_core` 的目標存在於某一波、總數為 1 且有核心；生成點與補給區在場地內；第一波觸發不是 `previous_wave_cleared` |
| V-14 | import 圖沒有循環，且符合 `01` §1.4 的分層 |
| V-15 | `src/` 的非測試程式碼中，不得出現 `characters`、`strikers`、`weapons`、`upgrades`、`enemies`、`enemy_attacks`、`missions` 的任何 `id` 字串 |
| V-16 | `tuning.json` 符合 `02` 附錄 A；另需 `evadeIframeSec ≤ evadeDurationSec`、`twrMinSortie ≤ twrCaution ≤ twrAgile`、`loadWarn < loadOver < loadMax`、`penStart < overpenStart`、`climbMin ≤ climbMax`、`disengageRangeMul > engageRangeMul` |
| V-17 | 資料與 Schema 中不得有名為 `rarity`、`affix`、`element`、`enchantment`、`helmet`、`accessory`、`amulet` 的 key |

`upgrades` 可用的 `stat`：

- `target = "striker"`：`thrustN`、`massKg`、`maxSpeedMps`、`turnRateDegPerSec`、`boostMpPerSec`、`reqMagic`、`shieldStrength`、`mpRegenPerSec`
- `target = "weapon"`：`massKg`、`magSize`、`reloadSec`、`heatPerShot`、`coolPerSec`

代價效果的判定：`massKg` 增加；`thrustN`、`maxSpeedMps`、`turnRateDegPerSec`、`shieldStrength`、`mpRegenPerSec`、`magSize`、`coolPerSec` 下降；`boostMpPerSec`、`reqMagic`、`reloadSec`、`heatPerShot` 上升。

### 必備反例

每條規則至少有一個應失敗的 fixture。下列邊界必須包含：

| 輸入 | 預期 |
|---|---|
| `massKg`、`thrustN`、`gripLimitKg`、`armorValue`、`fireRateRpm` 分別為 0 或負數 | V-01 失敗 |
| 任一數值為字串、`null`；JSON 中出現 `NaN` | V-01 或解析失敗 |
| 近戰武器的 `slots` 為 `["main"]`，或槍械的 `ranged` 為 `null` | V-01 失敗 |
| 角色新增 `helmet` 欄位 | V-01 與 V-17 失敗 |
| 兩機型互為前置 | V-05 失敗 |
| `maxRangeM = effectiveRangeM` | V-08 失敗 |
| 每個數值欄位剛好等於 `minimum`、`maximum` | V-01 通過 |

## 5.3 公式測試

### 配裝黃金值

使用 `03` 資料、普通彈、改裝全為 0。TC-F 至 TC-H 需載入測試角色 `fixture_strength_dual`。

| 案例 | characterId | strikerId | mainWeaponId | 雙持 | secondaryWeaponId |
|---|---|---|---|---|---|
| TC-A | `miyafuji_yoshika` | `a6m3a_zero22ko` | `type99_2_2_kai` | false | null |
| TC-B | `miyafuji_yoshika` | `j7w1_shinden` | `type99_2_2_kai` | false | null |
| TC-C | `sakamoto_mio` | `j7w1_shinden` | `type99_2_2_kai` | false | `reppumaru` |
| TC-D | `lynette_bishop` | `spitfire_mk9` | `boys_at_rifle` | false | null |
| TC-E | `lynette_bishop` | `spitfire_mk22` | `boys_at_rifle` | false | null |
| TC-F | `miyafuji_yoshika` | `fw190d9` | `mg42` | true | null |
| TC-G | `fixture_strength_dual` | `fw190d9` | `mg42` | false | null |
| TC-H | `fixture_strength_dual` | `fw190d9` | `mg42` | true | null |
| TC-I | `miyafuji_yoshika` | `a6m3a_zero22ko` | `mg151_20` | true | null |
| TC-J | `lynette_bishop` | `spitfire_mk9` | `lahti_l39` | false | null |

| 案例 | 配裝 | totalMassKg | twr | maxSpeedMps | accelMps2 | turnRate | boostSpeedMps |
|---|---|---|---|---|---|---|---|
| TC-A | 芳佳＋零戰二二型甲＋九九式 | 96.0 | 1.8051 | 58.737 | 18.062 | 114.973 | 85.17 |
| TC-B | 芳佳＋震電＋九九式 | 104.0 | 3.2345 | 85.669 | 32.365 | 104.982 | 137.07 |
| TC-C | 美緒＋震電＋九九式＋烈風丸 | 105.6 | 3.1855 | 85.018 | 31.875 | 103.866 | 136.03 |
| TC-D | 莉涅特＋噴火 Mk.IX＋博伊斯 | 93.0 | 2.3018 | 73.196 | 23.032 | 105.455 | 109.79 |
| TC-E | 莉涅特＋噴火 Mk.XXII＋博伊斯 | 97.5 | 3.0842 | 83.831 | 30.862 | 104.838 | 129.94 |
| TC-F | 芳佳＋Fw190D-9＋雙持 MG42（無怪力） | 109.0 | 2.6653 | 78.269 | 26.147 | 78.490 | 121.32 |
| TC-G | 測試怪力角色＋Fw190D-9＋單持 MG42 | 95.0 | 3.0581 | 83.838 | 30.600 | 104.811 | 129.95 |
| TC-H | 測試怪力角色＋Fw190D-9＋雙持 MG42 | 109.0 | 2.6653 | 78.269 | 26.670 | 98.728 | 121.32 |
| TC-I | 芳佳＋零戰二二型甲＋雙持 MG151/20 | 166.0 | 1.0439 | 44.667 | 10.446 | 70.527 | 64.77 |
| TC-J | 莉涅特＋噴火 Mk.IX＋Lahti L-39 | 127.5 | 1.6790 | 62.513 | 16.800 | 84.557 | 93.77 |

| 案例 | 配裝 | magicLoad | mpCostMul | shieldDecayMul | mpRegenPerSec | blockMpPerDamage | gripPenalty | recoilPeakDeg | spreadDeg |
|---|---|---|---|---|---|---|---|---|---|
| TC-A | 芳佳＋零戰二二型甲＋九九式 | 0.3637 | 1.0000 | 1.0000 | 8.0000 | 0.3125 | 1.0000 | 2.098 | 0.5500 |
| TC-B | 芳佳＋震電＋九九式 | 0.9094 | 1.0000 | 1.0000 | 8.0000 | 0.3125 | 1.0000 | 2.016 | 0.5500 |
| TC-C | 美緒＋震電＋九九式＋烈風丸 | 1.6167 | 2.3053 | 0.5747 | 3.1125 | 2.1750 | 1.0000 | 2.000 | 0.5500 |
| TC-D | 莉涅特＋噴火 Mk.IX＋博伊斯 | 0.7055 | 1.0000 | 1.0000 | 5.0000 | 0.5556 | 1.0000 | 4.162 | 0.0800 |
| TC-E | 莉涅特＋噴火 Mk.XXII＋博伊斯 | 1.0670 | 1.1050 | 0.9256 | 4.8325 | 0.6002 | 1.0000 | 4.064 | 0.0800 |
| TC-F | 芳佳＋Fw190D-9＋雙持 MG42（無怪力） | 0.7188 | 1.0000 | 1.0000 | 8.0000 | 0.3125 | 1.1333 | 7.558 | 1.1475 |
| TC-G | 測試怪力角色＋Fw190D-9＋單持 MG42 | 0.8407 | 1.0000 | 1.0000 | 6.0000 | 0.5000 | 1.0000 | 1.272 | 0.7500 |
| TC-H | 測試怪力角色＋Fw190D-9＋雙持 MG42 | 0.8407 | 1.0000 | 1.0000 | 6.0000 | 0.5000 | 1.0000 | 2.430 | 0.7762 |
| TC-I | 芳佳＋零戰二二型甲＋雙持 MG151/20 | 0.3637 | 1.0000 | 1.0000 | 8.0000 | 0.3125 | 3.0000 | 12.000 | 2.4300 |
| TC-J | 莉涅特＋噴火 Mk.IX＋Lahti L-39 | 0.7055 | 1.0000 | 1.0000 | 5.0000 | 0.5556 | 1.9333 | 9.630 | 0.2320 |

改裝案例（以 TC-B 配裝為基礎）：

| 案例 | 改裝 | totalMassKg | twr | maxSpeedMps | magicLoad | mpCostMul | mpRegenPerSec | blockMpPerDamage |
|---|---|---|---|---|---|---|---|---|
| TC-K | `output_amplifier` 5 | 104.0000 | 3.2345 | 90.8093 | 1.0458 | 1.0708 | 7.8169 | 0.2637 |
| TC-L | `magic_circuit` 5 | 104.0000 | 3.0728 | 83.5000 | 0.7730 | 1.0000 | 8.8000 | 0.3125 |
| TC-M | `engine_tuning` 5 | 105.5000 | 3.6668 | 91.2145 | 0.9094 | 1.0000 | 8.0000 | 0.3125 |

### 傷害黃金值

除另註明外，距離為有效射程內、`φ = 1`、無標記。

| 案例 | 條件 | P | η 或係數 | 每發傷害 |
|---|---|---|---|---|
| DM-1 | 九九式 ball → AV 25 | 0.8800 | 0.7840 | 18.816 |
| DM-2 | 九九式 api → AV 36 | 0.8250 | 0.6850 | 18.084 |
| DM-3 | MG42 ball → AV 36（跳彈） | 0.4444 | 0.1000 | 1.300 |
| DM-4 | 博伊斯 ball → AV 36 | 2.5000 | 1.2500 | 275.000 |
| DM-5 | 博伊斯 ball → 核心 | — | 1.6 | 352.000 |
| DM-6 | 博伊斯 magic → 核心 | — | 1.5 × 1.6 | 528.000 |
| DM-7 | 博伊斯 ball 穿過 AV 36、AV 28 → 核心 | 2.5、3.214 | φ = 0.25 | 88.000 |
| DM-8 | 九九式 ball → 核心，距離 850 m | — | f_range = 0.7 | 16.800 |
| DM-9 | 九九式 ball → 核心，距離 1200 m／1200.01 m | — | 0.4／0 | 9.600／0 |
| DM-10 | 烈風丸 → AV 36／核心 | 5.556 | 1.25／1.5 | 400／480 |
| DM-11 | DM-5 且有魔眼標記 | — | k_mark = 1.2 | 422.400 |

### 性質與防呆測試

| 編號 | 內容 |
|---|---|
| P-01 | 窮舉所有角色（含 fixture）× 機型 × 主武器 × 單雙持 × 副武器 × 改裝 0／5 級：所有 `DerivedStats` 為有限值；`maxSpeedMps`、`accelMps2`、`turnRateDegPerSec`、`mpRegenPerSec` 均大於 0 |
| P-02 | 在 P-01 中，TWR < 1 的組合都被 `E_TWR_TOO_LOW` 阻擋，TWR ≥ 1 的不因此錯誤被阻擋。目前資料中，芳佳＋零戰二二型甲＋雙持 MG151/20＋副武器九九式為 0.9218，必須被阻擋；TC-I 必須允許 |
| P-03 | 其他條件相同時，主武器 `massKg` 增加，極速、加速度與迴轉率不得增加；未觸及 clamp 時必須嚴格下降 |
| P-04 | `L` 增加時，`K_mp` 不得下降，`K_sh`、`K_rg` 不得上升；`L = 1` 時三者都恰為 1 且狀態為 `WARNING` |
| P-05 | `σ` 由 0 到 1：雙持後座與散佈不增加、迴轉不減少，極速與加速度不變 |
| P-06 | AP 增加時 `η`、`ψ` 不減少；`η ∈ [0.1, 1.25]`、`ψ ∈ [0, 0.5]` |
| P-07 | 直接對公式函式傳入 `mpMax = 0`、`mpRegenPerSec = 0`、冷卻與熱量皆為 0：仍得到有限值，不出現 `NaN`、`Infinity` |
| P-08 | 相同種子與輸入序列執行 60 秒兩次，最終 `WorldState` 完全相同；以 30、60、144 fps 畫面更新率執行同一輸入序列，模擬結果相同 |
| P-09 | MP 恆在 `[0, mpMax]`；HP 恆在 `[0, hpMax]`；資源與彈匣數不為負 |
| P-10 | 任一模擬步的 `position`、`velocity`、`orientation` 為有限值；四元數長度與 1 相差不超過 `1e-6` |

## 5.4 Phase 1：基礎飛行射擊

**實作範圍**

- 專案骨架、`core`、`data`、`stats`、`input`、`flight`、`app`、`render`、`assets`（佔位生成）。
- `tuning`、`strikers`、`characters`、`weapons`、`ammo_types`、`upgrades`、`assets` 的資料與 Schema。
- CRUISE、BOOST、BRAKE、EVADE、場地邊界、第三人稱相機。
- 自動與半自動射擊、彈丸池、散佈、後座、熱量、換彈；固定靶與基本 HUD（速度、彈藥、熱量）。
- 觸控輸入與行動裝置版面（`02` §2.3「觸控輸入與行動裝置」）`[設計假設]`。
- 推重比、機動性、後座與散佈公式。`MagicPort` 使用一律允許的替代實作。

**明確不做**：MP、護盾、STALL、敵人 AI、核心、固有魔法、近戰、整備庫介面、存檔、音效、正式模型。

**自動檢查**

- V-01 至 V-10、V-14 至 V-17 適用於已建立的資料與程式碼；引用尚未建立的關卡 ID 時列為警告，Phase 5 起改為錯誤。
- §5.3 中 TC-A 至 TC-J 的第一張數值表與 `gripPenalty`、`recoilPeakDeg`、`spreadDeg`；P-01、P-03、P-05、P-08、P-10。
- 狀態轉移表的每個 Phase 1 轉移與同一步優先序都有測試。
- 觸控映射：多指同時移動／視角／按鈕、`pointercancel` 放開、瞄準切換、按鈕彼此不重疊且在 812×375 畫面內。
- MG42 連續射擊：第一次過熱的時間介於 5.4 至 5.7 s，鎖定 5.0 s（±1 步）後可再射擊。

**人工驗收**

1. 以 TC-A 配裝直線加速，HUD 顯示約 529 km/h；Boost 約 767 km/h。
2. 可連續垂直翻轉三圈，沒有視角鎖死、突然翻正或抖動。
3. 放開移動鍵會明顯滑行，急停在約 1.5 s 內停止；兩者能清楚分辨。
4. 換成 TC-I 配裝後，加速、極速、轉向都明顯變慢。
5. 接上手把可完成飛行、射擊與閃避；中途切換裝置不需重新整理。
6. 手機橫向可同時移動、轉視角與射擊；直向顯示轉向提示；切到背景或轉向後為暫停；頁面不捲動、不縮放；812×375 下 HUD 與按鈕不重疊。

## 5.5 Phase 2：護盾與異形軍核心

**實作範圍**

- `magic`：MP 帳本、回魔、過載、護盾、破盾、枯竭與 STALL。
- `combat`：外殼、核心、過度貫穿、射程衰減、HP。
- `enemy`：四種敵人、四種行為、部位碰撞、狀態機、再生、六種攻擊與所有階段。
- `enemies`、`enemy_attacks` 資料與 Schema（含 `04` §4.0 的後期欄位，只驗證不執行）；單一敵人測試場景（`?enemy=<id>`，擊破後重生 `[設計假設]`）。
- 護盾的鍵鼠、手把與觸控按鈕；HP／MP、護盾與枯竭 HUD。

**明確不做**：固有魔法、近戰與清彈、角色選擇、關卡波次、獎勵、整備庫、正式特效；偵測、分裂、真核、偽裝、雲霧護盾、瘴氣與後期攻擊類型。測試場景只使用芳佳的資料，但程式碼不得依角色 ID 判斷。

**自動檢查**

- V-11、V-12；TC 第二張數值表全部欄位；DM-1 至 DM-9；P-04、P-06、P-07、P-09。
- 枯竭時間：`K_rg = 1` 為 2.50 s（±1 步）；TC-C 為 3.61 s（±1 步）。STALL 期間 `v_max` 等公式輸出仍為正數。
- TC-A 在護盾已展開（UP）、MP 全滿時開始正面承受 45 HP/s 光束，8.86 s（±0.05 s）後破盾；同時發送一次 `magic:shieldBroken` 與一次 `magic:exhausted`。
- 只打破外層時核心為 HIDDEN；同一 sector 全部打開時為 EXPOSED；打破不同 sector 的各一層時仍為 HIDDEN。
- 外殼在 `plateRegenDelaySec + plateRegenSec` 後回到 INTACT；核心再生不超過 `lowestHp + regenCapRatio × hpMax`。
- TELEGRAPH、CHARGE 期間傷害為 0；重疊光束不重複傷害；敵人擊破後同一步內沒有殘留光束。

**人工驗收**

1. 由側面打開轟炸型的一個 sector，只能從該側擊中核心；等待後外殼會恢復。
2. 看見警示線後，以零戰 Boost 或閃避能避開 `beam_track_m`；一般側移通常無法完全避開。
3. 護盾正面擋下光束，從背後受到的攻擊會穿過。
4. MP 耗盡時出現明確的破盾、下墜與恢復過程，恢復後可正常操作。
5. 擊破核心時整架敵人立即碎裂，沒有殘留碰撞。

## 5.6 Phase 3：角色與固有魔法

**實作範圍**

- 三名 MVP 角色與切換；`heal_aura`、`core_mark`、`bullet_time`；三種保留類型的 Schema 與未實作註冊項。
- 近戰魔導武裝、突進、清彈、光束截斷；副武器欄與彈種切換。
- 核心偵測：`core_mark` 顯示隱藏核心與 `core.detection = "sense"` 的核心。
- 魔力凝聚彈、時間縮放、目標鎖定與預瞄點。

**明確不做**：巴克霍隆、桑妮亞、艾莉卡的正式資料與能力；AI 隊友；羈絆或角色等級；劇情演出；整備庫購買。

**自動檢查**

- DM-10、DM-11；V-06、V-07。
- 使用不同 ID、相同數值的角色 fixture，能力結果必須相同，證明邏輯未依賴角色 ID。
- 固有魔法：MP 不足、冷卻中、STALL、武器標籤不符四種拒絕原因；拒絕時不扣 MP。
- `bullet_time` 期間真實 4.0 s，敵人模擬前進 1.4 s，武器計時前進 2.8 s；結束後倍率恢復為 1。
- 美緒滿 MP、零戰二二型甲，不回魔時可揮烈風丸 10 次；第 10 次使 MP 歸零並進入枯竭。
- 烈風丸清除 15 m 內光彈而不清除 15 m 外的光彈；扶桑刀不清彈。
- 魔力彈 MP 不足時改以普通彈傷害計算，並消耗一發子彈。

**人工驗收**

1. 三名角色在 30 秒內可感受到不同玩法：護盾支援、標記與近戰、遠距狙擊。
2. 魔眼能顯示隱藏核心的位置；效果結束後標記消失。
3. 莉涅特施放能力時敵方明顯變慢，而視角操控速度不變。
4. 美緒可用烈風丸穿越光彈並截斷光束，但護盾只能維持很短時間。
5. 重複施放、死亡、暫停後，畫面與時間倍率都能恢復正常。

## 5.7 Phase 4：整備庫與改裝資料層

**實作範圍**

- `hangar`、`save`、整備庫 DOM 介面、科技樹、改裝、配裝比較與四項必要面板指標。
- 存檔初始值、雙份寫入、驗證、修復與遷移架構。
- 測試用的資源增加指令只存在於開發建置。

**明確不做**：裝備稀有度、隨機屬性、額外裝備欄、改裝退款、商店折扣、多存檔欄位、雲端同步；戰役獎勵的實際發放留到 Phase 5。

**自動檢查**

- TC-K 至 TC-M；P-01、P-02 全部通過；`03` §3.7 每個錯誤碼與交易拒絕原因都有測試。
- 面板數值與同一配裝進入出擊後的 `DerivedStats` 完全相同。
- 解鎖震電：缺少前置機型、未完成 `mission_03`、補給少 1、殘骸少 1 都必須失敗且不扣資源；條件剛好足夠時成功，餘額為 0。
- 存檔往返後深度相等；損壞其中一份可讀取另一份；兩份都損壞時保留原文；含未知武器 ID 的存檔可修復。
- 寫入拋出配額錯誤時，發送 `save:failed` 且遊戲不中止。

**人工驗收**

1. 將芳佳的零戰換成震電，面板由安全變為警告；升出力擴大器 5 級後變為過載，改升魔力迴路則恢復安全。
2. 在裝備間切換時，四項指標立即更新，並顯示增減。
3. 過載配裝可在確認後出擊；推重比不足時不能出擊，且說明原因。
4. 整個整備庫可只用鍵盤操作；資訊不只靠顏色傳達。
5. 重新整理頁面後，解鎖、改裝、配裝與設定保持不變。

## 5.8 Phase 5：特效、音效與戰役循環

**實作範圍**

- 三個關卡、波次、船團、補給區、評價、結算與獎勵；三種環境。
- `04` §4.0 的分裂藏核、真核、偽裝、雲霧護盾、瘴氣區與後期攻擊類型；每項附單元測試。
- 魔法陣、護盾、光束、碎裂、槍口與尾跡特效；佔位音與音樂掛接點；音量設定。
- 模型、圖像與聲音的熱替換；完整主選單到結算流程；降低閃光；效能調整。

**明確不做**：官方素材、配音、過場動畫、多人連線、第四關以後的內容、夜戰與雷達玩法、線上排行榜。

**自動檢查**

- V-01 至 V-17 全部適用，沒有警告。
- 每種目標的勝利、失敗與同一步勝敗優先序；船隻損失後最高評價為 A。
- 以 B 評價全擊破計算三關獎勵，必須分別為 1260／3、2460／9、4540／22（補給／殘骸，未扣彈藥）。
- 失敗時殘骸為 0；彈藥費超過餘額時結果為 0，不為負，且仍可出擊。
- 冒煙測試：標題 → 整備庫 → 出擊 → 強制完成 → 結算 → 整備庫，存檔資源正確增加，主控台沒有錯誤。
- 素材 URL 不存在時使用佔位物並繼續；替換 `vis.weapon.mg42` 時，碰撞與彈道不變；連續替換 20 次後 `renderer.info.memory` 的 geometry 與 texture 數回到基準。
- 關卡 3 最終波連續執行 10 分鐘，物件池不成長，沒有失控記憶體增長（JS heap 強制回收後增加不超過 10 MB）。

**人工驗收**

1. 新存檔玩家能依序完成三關；第一次通關關卡 1 約需 3–6 分鐘。
2. 關卡 3 使用初始九九式可以完成，換用 API 或反戰車步槍後明顯較快。
3. 不看說明即可分辨警示、蓄能與發射三個光束階段。
4. 1080p、中等畫質在基準電腦維持 `01` §1.2 的畫面時間預算。
5. 開啟降低閃光後，沒有全螢幕閃白或高頻閃爍，但仍能辨識攻擊預警。
6. 全程沒有稀有度、隨機詞綴、元素附魔或額外裝備欄。

## 5.9 完成定義

全部 Phase 完成時必須提供：`npm run check` 完整輸出、每項人工驗收的執行日期與結果、尚未解決的 `[考據待確認]` 清單，以及實際執行的瀏覽器與硬體。任何未執行的項目須標示「未驗證」，不得視為通過。

## 增補：任務解鎖、護盾特長、限次斬擊的驗收

自動化（`tests/unit/unlocks.test.ts`）：三組角色依通關加入且配發裝備可出擊；舊存檔依紀錄收斂並退回預設角色；護盾耗魔 0.4 倍、150 m 內替船格擋；斬擊開放條件、蓄力、拆除大型敵人外殼、露出核心擊殺、兩次上限、範圍外不受傷；鍵盤、手把、觸控輸入與 812x375 / 667x375 按鈕不重疊。

人工：實機確認蓄力與六角門特效可辨識、觸控鈕不擋視線、整備庫鎖定文字與結算新角色顯示正確。

## 增補：批次一驗收

- 評價改為時間、連擊、生存、附加目標四項（`09` A5）；失敗無評價，護衛損失船隻最高 A。§5.8 的 1260／3、2460／9、4540／22 仍是 rank B 的付款值。
- 新測試：`feedback`、`score`（含全戰役固定種子流程）、`campaign`（章節鏈、偵察與獵殺目標）、`bossPhase`、`difficulty`、`tutorial`。
- 延後：暫停畫面的附加目標進度。
