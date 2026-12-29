# 02. 飛行機動、戰鬥與魔力系統規格

> 本文件是所有公式、常數、狀態機與操作映射的權威出處。常數值見附錄 A（`data/tuning.json`），角色與裝備欄位見 `03`，敵人欄位見 `04`。

## 2.1 記號與計算順序

- `clamp(x, a, b) = max(a, min(b, x))`；`exp` 為自然指數；角度單位 deg。
- 欄位簡寫：`C.*` 角色、`K.*` 飛行腳、`W.*` 武器、`A.*` 彈種、`E.*` 敵人攻擊；`tuning` 常數直接寫 `flight.xxx`。
- 改裝：`U×(stat)` 為所有適用改裝在目前等級的 `mul` 值連乘，沒有則為 1；`U+(stat)` 為 `add` 值總和，沒有則為 0。`valueByLevel[level−1]` 是該等級的**總值**，不是逐級增量；等級 0 不套用。
- 計算順序固定為：基礎值 → 改裝 → 國籍補正 → 過載 → 暫時效果。中途不四捨五入，只有顯示時才取位。`magSize` 例外，改裝後向下取整。

## 2.2 DerivedStats 一覽

配裝改變時由 `stats` 重算一次，出擊中不變。符號與欄位名稱一對一：

| 符號 | `DerivedStats` 欄位 | 單位 | 定義處 |
|---|---|---|---|
| `m_pay` `m_tot` `m_h` | `payloadKg` `totalMassKg` `handlingMassKg` | kg | §2.4 |
| `T_eff` | `thrustN` | N | §2.4 |
| `TWR` | `twr` | — | §2.4 |
| `ρ` `ρ_h` | `massRatio` `handlingRatio` | — | §2.4 |
| `v_max` `v_boost` | `maxSpeedMps` `boostSpeedMps` | m/s | §2.4 |
| `a_fwd` | `accelMps2` | m/s² | §2.4 |
| `ω` | `turnRateDegPerSec` | deg/s | §2.4 |
| `f_climb` | `climbFactor` | — | §2.4 |
| `L` `X` | `magicLoad` `overload` | — | §2.6 |
| `K_mp` `K_sh` `K_rg` | `mpCostMul` `shieldDecayMul` `mpRegenMul` | — | §2.6 |
| `R_mp` | `mpRegenPerSec` | MP/s | §2.6 |
| `B_mp` | `blockMpPerDamage` | MP/HP | §2.7 |
| `S_grip` | `gripPenalty` | — | §2.9 |
| `θ_shot` `θ_peak` | `recoilPerShotDeg` `recoilPeakDeg` | deg | §2.9 |
| `δ` | `spreadDeg` | deg | §2.9 |

`DerivedStats` 另含 `loadState`（`"SAFE"｜"WARNING"｜"OVERLOAD"`）。

## 2.3 飛行操控

### 360 度操控模型

- 相機以玩家為軸自由旋轉，俯仰沒有角度上限。滑鼠增量以相機的局部上軸與右軸套用；相機翻過頂點時不得強制翻正。俯仰角絕對值小於 75° 且連續 0.5 s 沒有視角輸入時，滾轉以 45 deg/s 回正 `[設計假設]`。
- 機體朝向以有效迴轉率追趕相機朝向。因此迴轉率低的配裝會明顯「跟不上準星」。
- 射擊方向：機體前向與瞄準線夾角 ≤ `flight.aimConvergeDeg` 時，彈道從槍口收束到準星命中點（沒有命中則取 1000 m 處）；超過時沿機體前向射出。之後再加後座偏移與散佈。
- 移動輸入以相機座標為準：前後、左右、上下。輸入向量長度大於 1 時正規化。

目標速度：

```text
d = 正規化後的輸入方向；(dr, du, df) 為相機右、上、前分量，後退時 df < 0
s_axis = 1 / sqrt( (dr/flight.strafeMul)² + (du/f_climb)² + (df/s_f)² )
         s_f = 1（df ≥ 0）或 flight.backMul（df < 0）
v_target = d × v_max × s_axis × s_ads
s_ads = flight 狀態為 CRUISE 且按住瞄準時取 combat.adsSpeedMul，否則為 1
```

分母的 `d` 為單位向量且各除數大於 0，故不會除以零；沒有輸入時直接令 `v_target = 0`。`du < 0`（下降）時以 1 取代 `f_climb`。

每步速度變化：`v ← v + clampLength(v_target − v, a_use × dt)`。`a_use` 有輸入時為 `a_fwd`，無輸入時為 `a_fwd × flight.coastDecelMul`。無輸入時重力由飛行腳抵銷，因此可以懸停。

有效迴轉率：

```text
r = |v| / v_max
f_speed = 1 − flight.highSpeedTurnLoss × clamp( (r − flight.cornerSpeedRatio) / (1 − flight.cornerSpeedRatio), 0, 1 )
ω_now = ω × f_speed × k_state
```

`v_max > 0` 由 §2.4 的下限保證。`k_state`：CRUISE 為 1；CRUISE 且瞄準時為 `combat.adsTurnMul`；BRAKE 為 1；BOOST 為 `flight.boostTurnMul`；EVADE 為 0；STALL 為 `flight.stallTurnMul`。`f_speed` 使「急停後轉向」成為有意義的操作。

### 飛行狀態機

```text
            Shift 且 MP 足夠                 閃避鍵、冷卻完成且 MP 足夠
  CRUISE ─────────────→ BOOST      任一 CRUISE/BOOST/BRAKE ─────→ EVADE
    ↑ ↖──放開或 MP 不足──┘                                          │ 0.45 s
    │ └────────急停鍵 / 放開──────── BRAKE                          ↓
    └──────────────────────────────────────────────────────── CRUISE
  任一非 DEFEATED 狀態 ── magic:exhausted ──→ STALL ── MP ≥ 25% ──→ CRUISE
  任一狀態 ── HP ≤ 0 ──→ DEFEATED（終止）
```

同一步有多個轉移成立時，優先序為 DEFEATED > STALL > EVADE > BRAKE > BOOST > CRUISE。

| 狀態 | 進入條件 | 行為 | 離開條件 |
|---|---|---|---|
| CRUISE | 預設 | 依目標速度巡航；無輸入時滑行到懸停 | 其他狀態成立 |
| BOOST | 按住 Boost、有移動輸入、`MP ≥ flight.boostMinMp`、護盾未展開 | 目標速度＝輸入方向 × `v_boost`，不套用 `s_axis`；`a_use = a_fwd × flight.boostAccelMul`；持續耗魔 | 放開、無輸入、展開護盾或 MP 用盡 |
| BRAKE | 按住急停 | 目標速度為 0；`a_use = a_fwd × flight.brakeDecelMul` | 放開 |
| EVADE | 閃避鍵、`evadeCooldown = 0`、可支付 `flight.evadeMpCost` | 進入時將速度設為輸入方向（無輸入則為機體左側）× `v_max × flight.evadeSpeedMul`，期間速度不變；前 `flight.evadeIframeSec` 免疫傷害 | 滿 `flight.evadeDurationSec`；速度乘上 `flight.evadeExitSpeedRatio` 後回 CRUISE，並開始冷卻 |
| STALL | `magic:exhausted` | 不接受移動輸入；`v ← v × exp(−flight.stallDragPerSec × dt)`，再加向下的 `g × flight.stallGravityMul × dt`；不能射擊、近戰、展盾、施法 | MP 達 `magic.exhaustRecoverRatio × mpMax` |
| DEFEATED | HP ≤ 0 | 停用輸入，播放撤退表現，2 s 後任務失敗 | 無 |

BOOST 超過 `v_max` 的速度在離開後以 `a_fwd` 減速，不瞬間歸位。護盾、射擊與瞄準可在 CRUISE、BRAKE 使用；BOOST 中可射擊但瞄準無效；EVADE 中不可射擊，已展開的護盾會收起。

操控手感基準（芳佳＋零戰二二型甲＋九九式，TC-A）：

- 靜止到極速：`v_max / a_fwd` ＝ 3.25 s。
- 從極速急停：1.48 s，滑行距離 43 m；放開輸入自然停止則需 9.29 s，滑行 273 m，慣性差異清楚。
- 一次閃避位移：42 m。

### 場地邊界

以原點為圓心、水平距離超過 `arenaRadiusM × arena.softBoundaryRatio` 時，把朝外的速度分量線性縮減，到 `arenaRadiusM` 時為 0。高度限制在 `arena.minAltitudeM` 至 `arena.maxAltitudeM`，以相同方式在最後 50 m 縮減（STALL 時不套用下限）。STALL 中 `y ≤ 0`：受到 `arena.seaImpactDamage` 傷害、位置改為 `arena.seaRecoverAltitudeM`、速度歸零、MP 設為 `magic.exhaustRecoverRatio × mpMax` 並結束枯竭，發送 `flight:seaImpact`。

### 相機與鎖定

相機位於後方 `camera.distanceM`、上方 `camera.heightM`，位置以時間常數 0.08 s 平滑 `[設計假設]`。鎖定鍵選取錐角與距離內、離準星角度最小的敵人；再次按下則切換到下一個，沒有其他目標時解除。鎖定只顯示距離、狀態與預瞄點，不會自動瞄準。預瞄點以 `muzzleVelocityMps` 解一次相對運動攔截方程；無正實數解時不顯示。

### 輸入映射 `[設計假設]`

| 動作 | 鍵鼠 | 手把（Standard Gamepad） |
|---|---|---|
| 前後左右 | W A S D | 左搖桿 |
| 上升／下降 | Space／C | A／L3 |
| 視角 | 滑鼠 | 右搖桿 |
| Boost（按住） | 左 Shift | LB |
| 急停（按住） | X | 十字鍵下 |
| 閃避 | F | B |
| 主武器 | 滑鼠左鍵或 J | RT |
| 瞄準 | 滑鼠右鍵（依 `holdToAim` 為按住或切換，預設切換） | LT（按住） |
| 副武器／近戰 | Q | Y |
| 魔力護盾 | E（依 `holdToShield` 為按住或切換） | RB |
| 固有魔法 | V | 十字鍵上 |
| 換彈 | R | X |
| 鎖定／切換目標 | T | R3 |
| 彈種：普通／API／魔力 | 1／2／3 | 十字鍵左右循環 |
| 暫停 | Esc | Start |

**出擊與返回整備庫** `[設計假設]`：角色與配裝只在整備庫選擇。暫停畫面有「返回整備庫」按鈕（滑鼠或觸控點選、鍵盤 H、手把十字上），戰敗後點擊或按 Start 返回整備庫。網址參數 `character`、`striker`、`main`、`dual`、`secondary` 只在開發建置有效，直接以該配裝出擊，不讀寫存檔；`mission` 改飛該任務（視為全員已加入、不結算），未指定的角色與機型取任務的第一位限定主角與借用機，違反出擊限定時拒絕啟動；`enemy` 在所有建置都可用來指定測試敵人。

**整備庫操作** `[設計假設]`：鍵盤用 Tab／Shift+Tab 或方向鍵移動、Enter／Space 選取、Esc 關閉對話框。手把用十字鍵或左搖桿移動、A 選取、B 關閉、LB／RB 切換分頁、Start 出擊。觸控直接點選；清單與面板可上下捲動。

**瞄準按法** `[設計假設]`：觸控板只有一個實體鍵，兩指按住時無法再送出左鍵，所以 `holdToAim` 預設 `false`：右鍵（兩指點）點一下進入瞄準、再點一下退出。暫停、失焦、換用手把或觸控、重新出擊時退出瞄準。手把 LT 仍為按住，觸控不變。

鍵鼠進入出擊時請求 Pointer Lock；失去 Pointer Lock 即暫停。搖桿死區內輸入為 0，死區外重新映射到 0–1。

### 觸控輸入與行動裝置 `[設計假設]`

觸控與鍵鼠、手把一樣只產生 `InputSnapshot`；遊戲邏輯不得分辨裝置。以 pointer events 的 `pointerId` 追蹤每根手指，支援同時多指；`pointerup`、`pointercancel`、`lostpointercapture` 一律放開該手指持有的輸入。

| 動作 | 觸控 |
|---|---|
| 前後左右 | 畫面左側 45% 的虛擬搖桿（以手指落點為中心；滿推半徑 `touch.stickRadiusPx`，死區 `touch.stickDeadzone`） |
| 視角 | 其餘空白處拖曳；在射擊、加速、上升、下降、煞車鈕上按住拖曳也會轉視角 |
| 主武器／副武器 | 按住射擊鈕／副武器鈕 |
| 瞄準 | 點一下切換（其他裝置為按住） |
| 魔力護盾 | 點一下切換（其他裝置依 `holdToShield`，預設按住）；破盾或枯竭時自動關閉 |
| Boost、急停、上升、下降 | 按住對應按鈕 |
| 閃避、換彈、暫停 | 點一下 |

- 按鈕以右下安全區為錨點，暫停鈕在上方中央；護盾鈕已在 Phase 2 加入；固有魔法、鎖定與彈種按鈕在對應功能實作的 Phase 加入。
- 按鈕分兩級 `[設計假設]`：射擊、瞄準、Boost、閃避、護盾、固有魔法、上升、下降、副武器為大鈕；換彈、彈種（點一下循環主武器彈種）、急停、鎖定為大鈕上方一列只有圖示的小鈕，暫停畫面列出圖示說明。沒有副武器時不顯示副武器鈕。
- 敵人狀態列在暫停鈕下方、左右資訊板之間；教學與敵人提示疊在它下面，觸控一次只顯示一張，有爆炸警告時不顯示 `[設計假設]`。
- 觸控不使用 Pointer Lock：暫停畫面上完整的一次點擊（同一手指在暫停中按下並放開）即開始或繼續。
- 切到背景、視窗失焦或轉向時自動暫停；直向時顯示「請轉為橫向」且不得開始。
- 瞄準輔助只減速、不吸附：瞄準線通過目標半徑×`touch.aimAssistRadiusMul` 時，視角增量乘 `touch.aimSlowdown`。
- viewport 使用 `viewport-fit=cover`，按鈕與文字避開 safe-area；遊戲畫面禁止頁面捲動與縮放手勢。
- `devicePixelRatio` 上限：觸控為 `touch.maxPixelRatio`，其他裝置為 2。
- 觸控時速度、高度等讀數移到左上、彈藥與熱量移到右上，812×375 下不得與按鈕重疊。

## 2.4 公式一：推重比與機動性

```text
m_pay = n × W_main.massKg × U×(massKg) + W_sec.massKg × U×_sec(massKg)      n = 1 單持，2 雙持；無副武器則後項為 0
m_K   = K.massKg × U×(massKg) + U+(massKg)
m_tot = flight.pilotMassKg + m_K + m_pay
T_eff = K.thrustN × U×(thrustN)
TWR   = T_eff / (m_tot × flight.gravityMps2)

m_ref = flight.pilotMassKg + K.massKg + K.refPayloadKg
τ_T   = T_eff / K.thrustN
ρ     = τ_T × m_ref / m_tot
m_h   = flight.pilotMassKg + m_K + m_pay × (1 − combat.strengthHandlingCut × σ)
ρ_h   = τ_T × m_ref / m_h

v_max   = K.maxSpeedMps × U×(maxSpeedMps) × clamp(ρ ^ flight.speedExp, flight.speedFactorMin, flight.speedFactorMax)
v_boost = v_max × K.boostSpeedMul
a_fwd   = flight.accelCoef × T_eff / m_tot × N_acc
D_turn  = 1（單持）；1 − (1 − combat.dualTurnMul) × (1 − σ)（雙持）
ω       = K.turnRateDegPerSec × U×(turnRateDegPerSec) × clamp(ρ_h ^ flight.turnExp, flight.turnFactorMin, flight.turnFactorMax) × N_turn × D_turn
f_climb = clamp(flight.climbBase + flight.climbPerTwr × TWR, flight.climbMin, flight.climbMax)
```

- 國籍相同（`C.nationality = K.nationality`）時 `N_acc = affinity.accelMul`、`N_turn = affinity.turnMul`；否則皆為 1。
- `σ = C.strengthOffset`，範圍 0–1。怪力只抵銷**操控**載重，不改變 `m_tot`；極速與加速度仍承受完整重量。
- `ρ` 表示相對於標定配重的推重比。武器重於 `refPayloadKg` 時 `ρ < 1`。
- 安全性：Schema 保證 `massKg ≥ 15`、`pilotMassKg ≥ 40`、`thrustN ≥ 1000`，分母恆為正；兩個 clamp 的下限為正，因此航速、加速度與迴轉率不可能小於或等於零。

出擊限制：`TWR < flight.twrMinSortie` 時不得出擊，錯誤碼 `E_TWR_TOO_LOW`，但可保存配裝供比較。公式函式仍須回傳有限正數。

### 試算

| 案例 | 配裝 | m_tot kg | TWR | ρ | v_max m/s | HUD km/h | a_fwd m/s² | ω deg/s | f_climb |
|---|---|---|---|---|---|---|---|---|---|
| TC-A | 芳佳＋零戰二二型甲＋九九式 | 96.0 | 1.81 | 0.958 | 58.7 | 529 | 18.1 | 115.0 | 0.77 |
| TC-B | 芳佳＋震電＋九九式 | 104.0 | 3.23 | 1.058 | 85.7 | 771 | 32.4 | 105.0 | 0.95 |
| TC-C | 美緒＋震電＋九九式＋烈風丸 | 105.6 | 3.19 | 1.042 | 85.0 | 765 | 31.9 | 103.9 | 0.95 |
| TC-D | 莉涅特＋噴火 Mk.IX＋博伊斯 | 93.0 | 2.30 | 1.005 | 73.2 | 659 | 23.0 | 105.5 | 0.85 |
| TC-E | 莉涅特＋噴火 Mk.XXII＋博伊斯 | 97.5 | 3.08 | 1.087 | 83.8 | 754 | 30.9 | 104.8 | 0.95 |
| TC-F | 芳佳＋Fw190D-9＋雙持 MG42（無怪力） | 109.0 | 2.67 | 1.055 | 78.3 | 704 | 26.1 | 78.5 | 0.90 |
| TC-G | 測試怪力角色＋Fw190D-9＋單持 MG42 | 95.0 | 3.06 | 1.211 | 83.8 | 755 | 30.6 | 104.8 | 0.95 |
| TC-H | 測試怪力角色＋Fw190D-9＋雙持 MG42 | 109.0 | 2.67 | 1.055 | 78.3 | 704 | 26.7 | 98.7 | 0.90 |
| TC-I | 芳佳＋零戰二二型甲＋雙持 MG151/20 | 166.0 | 1.04 | 0.554 | 44.7 | 402 | 10.4 | 70.5 | 0.66 |
| TC-J | 莉涅特＋噴火 Mk.IX＋Lahti L-39 | 127.5 | 1.68 | 0.733 | 62.5 | 563 | 16.8 | 84.6 | 0.75 |

逐步示範（TC-A）：`m_tot = 50 + 24 + 22 = 96`；`TWR = 1700 / (96 × 9.81) = 1.805`；`ρ = 92 / 96 = 0.958`；`v_max = 60 × 0.958^0.5 = 58.7`；`ω = 115 × 0.958^0.7 × 1.03 = 115.0`。

設計意圖：TC-I 把雙持 MG151/20 掛在零戰上，極速只剩 TC-A 的 76%，迴轉只剩 61%，再加裝一把九九式就會低於出擊門檻（TWR 0.92）。

## 2.5 魔力帳本（MP）

- 初始 `mp = C.mpMax`，範圍恆為 `[0, mpMax]`。`magic` 是唯一寫入者。
- 每次消耗後 `regenDelay = magic.regenDelaySec`。`regenDelay` 歸零且護盾未展開時，`mp += R_mp × dt`。一般巡航不另外耗魔；其成本已計入淨回復率 `[設計假設]`。
- 離散消耗（閃避、固有魔法、近戰、魔力彈）必須全額足夠，否則拒絕且不扣。
- 持續消耗（Boost、護盾維持）不足時扣到 0。
- 同一步的扣除順序：閃避 → 固有魔法 → 護盾維持 → Boost → 近戰與魔力彈 → 護盾格擋。閃避成立時狀態立即為 EVADE：同一步的固有魔法以 `state` 拒絕且不扣魔，護盾收起不收維持費 `[設計假設]`。
- 任一消耗使 `mp ≤ 0`：設為 0 並進入枯竭（§2.7）。

| 消耗來源 | 基礎值 | 是否乘 `K_mp` |
|---|---|---|
| Boost | `K.boostMpPerSec × U×(boostMpPerSec)`，每秒 | 是 |
| 閃避 | `flight.evadeMpCost`，每次 | 是 |
| 護盾維持 | `magic.shieldUpkeepMpPerSec`，每秒 | 是 |
| 護盾格擋 | `damage × B_mp` | 否；過載已反映在 `K_sh`，避免重複計罰 |
| 固有魔法 | `C.ability.mpCost`，每次 | 是 |
| 近戰魔導武裝 | `W.melee.mpPerSwing`，每次 | 是 |
| 魔力凝聚彈 | `W.ranged.magicMpPerShot`，每發 | 是 |

`flight.boostMinMp` 與 `magic.shieldMinMp` 是門檻，不乘 `K_mp`。

## 2.6 公式二：魔力出力門檻與過載

```text
N_req = affinity.reqMul（同國籍）或 1
T     = max(magic.trainMin, 1 − magic.trainPerMission × 已通關的主線任務數)
Q     = U×(reqMagic) × N_req × T
L_max = K.reqMpMax × Q / max(C.mpMax, 1)
L_reg = K.reqMpRegenPerSec × Q / max(C.mpRegenPerSec, 0.1)
L     = clamp(max(L_max, L_reg), 0, magic.loadMax)
X     = max(0, L − magic.loadOver)

K_mp = min(magic.overMpMax, 1 + magic.overMpLinear × X + magic.overMpQuad × X²)
K_sh = max(magic.overShieldMin, 1 / (1 + magic.overShieldSlope × X))
K_rg = max(magic.overRegenMin, 1 − magic.overRegenSlope × X)
R_mp = C.mpRegenPerSec × U×(mpRegenPerSec) × K_rg
```

`L_reg` 使用角色的**原始**回復率，改裝帶來的回魔加成不計入，避免循環。

| `loadState` | 條件 | 效果 |
|---|---|---|
| `SAFE` 安全 | `L ≤ magic.loadWarn` | 無 |
| `WARNING` 警告 | `magic.loadWarn < L ≤ magic.loadOver` | 只顯示警示，沒有數值懲罰 |
| `OVERLOAD` 過載 | `L > magic.loadOver` | 套用 `K_mp`、`K_sh`、`K_rg` |

過載允許出擊；玩家可以承擔代價駕駛超出能力的機體。

`T` 是**練度** `[設計假設]`：由存檔的首次通關數推得（重刷與無盡模式不計），不另存欄位，舊存檔直接適用。沒有存檔的模擬（沙盒、下列試算）為 1。負載低於 1 本來就沒有懲罰，因此練度不會讓前期更強，只避免換新機變成懲罰。

### 試算

| 案例 | 配裝 | L | 狀態 | K_mp | K_sh | K_rg | R_mp MP/s | Boost MP/s |
|---|---|---|---|---|---|---|---|---|
| TC-A | 芳佳＋零戰二二型甲＋九九式 | 0.364 | 安全 | 1.000 | 1.000 | 1.000 | 8.00 | 5.00 |
| TC-B | 芳佳＋震電＋九九式 | 0.909 | 警告 | 1.000 | 1.000 | 1.000 | 8.00 | 8.50 |
| TC-C | 美緒＋震電＋九九式＋烈風丸 | 1.617 | 過載 | 2.305 | 0.575 | 0.692 | 3.11 | 19.59 |
| TC-D | 莉涅特＋噴火 Mk.IX＋博伊斯 | 0.705 | 安全 | 1.000 | 1.000 | 1.000 | 5.00 | 5.50 |
| TC-E | 莉涅特＋噴火 Mk.XXII＋博伊斯 | 1.067 | 過載 | 1.105 | 0.926 | 0.967 | 4.83 | 7.96 |
| TC-H | 測試怪力角色＋Fw190D-9＋雙持 MG42 | 0.841 | 安全 | 1.000 | 1.000 | 1.000 | 6.00 | 6.60 |

- 芳佳＋震電：`Q = 0.97`；`L_max = 150 × 0.97 / 160 = 0.909`，`L_reg = 7.5 × 0.97 / 8 = 0.909`，為**警告**。她是首波角色中唯一能不過載駕駛原廠震電的人；若把出力擴大器升到 5 級，`L = 1.046` 轉為過載；改升魔力迴路 5 級則為 0.773（安全）。
- 美緒＋震電：`L_reg = 7.275 / 4.5 = 1.617`，Boost 耗魔由 8.5 增為 19.59 MP/s，滿魔力只能衝刺 5.1 s。
- 美緒＋紫電改：`L = 0.948`，警告但可用，是她的合理畢業機型。
- 莉涅特＋噴火 Mk.XXII：原廠輕微過載；魔力迴路 5 級後 `L = 0.907`，形成明確的改裝目標。

## 2.7 六角形魔力護盾與枯竭

```text
S_eff = C.shieldStrength × U×(shieldStrength) × K_sh × M_shield        M_shield = 固有魔法的 shieldStrengthMul，未生效為 1
B_mp  = magic.shieldBlockMpPerDamage / S_eff                           DerivedStats 以 M_shield = 1 計算
格擋扣魔 = damage × B_mp
```

`S_eff ≥ 0.1 × 1 × magic.overShieldMin > 0`，不會除以零。

- 形狀：以機體前方 1 m 為中心、`C.shieldRadiusM` 為半徑的六角形魔法陣；判定簡化為朝機體前向、半角 `C.shieldHalfAngleDeg` 的球面扇區。傷害來源方向落在扇區內才格擋；光束使用光束來向，光彈使用其速度的反方向。
- 展開條件：`mp ≥ magic.shieldMinMp`、`shieldLock = 0`，且狀態為 CRUISE 或 BRAKE。BOOST 中按下且可展開時，先退出 BOOST，下一步展開。按下後經 `magic.shieldDeploySec` 才開始格擋，但從按下起扣維持費。
- 格擋：若 `mp > damage × B_mp`，全額擋下。否則擋下 `mp / B_mp` 的傷害，其餘進入 HP，MP 歸零，發送 `magic:shieldBroken` 與 `magic:exhausted`，並設 `shieldLock = magic.shieldRedeployLockSec`。
- 護盾展開期間不回魔。友軍目標不受玩家護盾保護，除非位於玩家身後且攻擊先與護盾扇區相交 `[設計假設]`。

**魔力枯竭**：不論由何種消耗造成，`flightState` 轉為 STALL、護盾收起，固有魔法的進行中效果立即結束並開始冷卻。期間 `mp += C.mpMax × magic.exhaustRegenRatioPerSec × K_rg × dt`，不受 `regenDelay` 影響，也不套用 `R_mp`。達到 `C.mpMax × magic.exhaustRecoverRatio` 時解除，發送 `magic:recovered`。

```text
枯竭時間 = magic.exhaustRecoverRatio / (magic.exhaustRegenRatioPerSec × K_rg)
```

安全配裝為 2.50 s；美緒＋震電（`K_rg = 0.692`）為 3.61 s；最差（`K_rg = 0.4`）為 6.25 s。

### 試算：滿 MP 正面承受光束的時間

`時間 = mpMax / (每秒傷害 × B_mp + magic.shieldUpkeepMpPerSec × K_mp)`

| 角色＋飛行腳 | B_mp | 35 HP/s | 45 HP/s | 80 HP/s |
|---|---|---|---|---|
| 宮藤芳佳＋零戰二二型甲 | 0.312 | 10.7 s | 8.9 s | 5.5 s |
| 宮藤芳佳＋震電 J7W1 | 0.312 | 10.7 s | 8.9 s | 5.5 s |
| 坂本美緒＋零戰二二型甲 | 1.250 | 2.1 s | 1.7 s | 1.0 s |
| 坂本美緒＋震電 J7W1 | 2.175 | 1.2 s | 0.9 s | 0.5 s |
| 莉涅特・畢曉普＋噴火式 Mk.IX | 0.556 | 4.7 s | 3.8 s | 2.3 s |

芳佳可以替船團擋下整段掃射；美緒的護盾已衰退，必須閃避或以烈風丸截斷光束。

## 2.8 固有魔法

施放條件全部成立才扣魔：`abilityCooldown = 0`、`mp ≥ mpCost × K_mp`、狀態為 CRUISE、BOOST 或 BRAKE，以及該類型的額外條件。若不成立，發送 `ability:rejected`，`reason` 依 `state → cooldown → weapon → mp` 的順序取第一個原因。冷卻從效果結束起算。

| `ability.type` | 效果 | 額外條件 |
|---|---|---|
| `heal_aura` | 持續期間，半徑內的自己與友軍（含船團）每秒回復 `healHpPerSec`；自身 `M_shield = shieldStrengthMul` | 無 |
| `core_mark` | 標記施放瞬間 `rangeM` 內所有存活且有核心的敵人，效果期間顯示核心位置（包含 HIDDEN）；對被標記者 `k_mark = coreDamageMul` | 範圍內至少一個目標，否則以 `reason: "state"` 拒絕 |
| `bullet_time` | 見下方時間縮放；散佈乘 `spreadMul`、AP 乘 `apMul` | 主武器 `tags` 含 `requiredWeaponTag` |
| `strength_burst` | `σ` 暫時加上 `strengthOffsetBonus`（上限 1），射速乘 `fireRateMul` | 無 |
| `night_radar` | HUD 標出 `rangeM` 內最近的 `lockCount` 個敵人與距離 | 無 |
| `storm_aoe` | 半徑 `radiusM` 內每 0.25 秒造成 `damagePerSec` 的脈衝傷害、可清除光彈，極速與加速度乘 `speedMul` | 無 |
| `spatial_grasp` | HUD 標出 `rangeM` 內敵人；`revealHiddenCore` 時顯示隱藏核心（不解除偽裝）；散佈乘 `spreadMul` | 無 |
| `super_accel` | 極速乘 `speedMul`、加速度乘 `accelMul` | 無 |
| `photon_strike` | 同 `storm_aoe` 的小半徑高 AP 脈衝傷害，另有護盾強度乘 `shieldStrengthMul`、速度乘 `speedMul` | 無 |
| `thunder` | 施放瞬間對 `radiusM` 內每個敵人造成一次 `damage`，可清除光彈 | 無 |
| `foresight` | 敵方攻擊傷害乘 `damageTakenMul`（墜海不受影響）；HUD 標出敵人 `leadSec` 秒後的預測位置 | 無 |

偵測類效果不回報、也不解除偽裝中的敵人（`04` §4.0 的核心標記顯形只適用於 `core_mark`）。沒有自訂上限的類型最多回報 `tuning.magic.senseMaxContacts` 個。完全閃避（`damageTakenMul = 0`）時，攻擊附帶的減速也一併略過。

`strength_burst` 生效期間改用以暫時 `σ` 算出的 `DerivedStats`，結束後還原，是 §2.2 的唯一例外。HUD 在偵測類效果生效時顯示目標數與畫面內標記。以上數值與效果形式皆為遊戲設定 `[設計假設]`。

含 `ranged.blastRadiusM` 的彈丸（`rocket_launcher`）命中外殼或可見核心時，對範圍內每個敵人各結算一次傷害。

`core_mark` 不需要視線。治癒每個模擬步套用 `healHpPerSec × dt`，不超過 `hpMax`，且不能復活。

**時間縮放**（`bullet_time`）：敵人、敵方彈幕、船團、粒子與玩家移動使用 `dt × worldTimeScale`；玩家武器射速、換彈、熱量與後座回正使用 `dt × weaponTimeScale`；玩家彈丸與敵方相同，使用 `worldTimeScale`；視角輸入、機體迴轉、固有魔法計時、MP 消耗與回復使用未縮放的 `dt`。任務計時使用 `worldTimeScale`。莉涅特 4 秒的效果中，世界只前進 1.4 秒，博伊斯可用時間為 2.8 秒，約兩發精準射擊。

## 2.9 公式三：重量、雙持、後座力與散佈

```text
m_main  = n × W_main.massKg × U×(massKg)
G       = m_main / C.gripLimitKg                                  Schema 保證 gripLimitKg ≥ 5
S_grip  = clamp(1 + combat.gripPenaltySlope × max(0, G − 1), 1, combat.gripPenaltyMax)
D_rec   = 1（單持）；1 + (combat.dualRecoilMul − 1) × (1 − σ)（雙持）
D_spr   = 1（單持）；1 + (combat.dualSpreadMul − 1) × (1 − σ)（雙持）

θ_shot  = W.recoilDeg × sqrt(combat.recoilRefMassKg / m_tot) × D_rec × S_grip × (1 − combat.strengthRecoilCut × σ)
每步    θ ← min(combat.recoilMaxDeg, θ × exp(−dt / combat.recoilTauSec) + 本步發射數 × θ_shot)
rps     = W.fireRateRpm / 60
θ_peak  = min(combat.recoilMaxDeg, θ_shot / (1 − exp(−1 / (n × rps × combat.recoilTauSec))))

δ       = W.dispersionDeg × D_spr × S_grip
δ_now   = δ × (1 + combat.heatSpreadGain × heat / combat.heatMax) × s_ads_spr × M_spread
```

- `s_ads_spr` 瞄準時為 `combat.adsSpreadMul`，否則為 1；`M_spread` 為 `bullet_time.spreadMul`，未生效為 1。彈著在 `δ_now` 錐內依圓盤面積均勻取樣。
- 後座偏移 `θ` 中，`combat.recoilPitchShare` 往機體上方，其餘往左右（每發隨機正負）。偏移改變實際彈道；相機只跟隨 30% 的量 `[設計假設]`。
- 只有帶 `weapon.dual` 標籤的角色可以雙持（目前僅巴克霍隆）。
- 雙持必須是同一型號且 `dualWieldable = true`。兩槍交替擊發，各自有彈匣與熱量；第二槍的第一發延後半個射擊間隔。換彈同時進行，備用彈匣數為每槍數量，兩槍各消耗一個。雙持不需要兩份解鎖費用，但彈藥費與重量加倍 `[設計假設]`。
- 抵銷判定只看數值 `strengthOffset`，不看角色 ID。`σ > 0` 時 `tags` 必含 `strength.superhuman`。
- 副武器槍械使用相同公式，但 `n = 1`；若主武器正在發射，兩者的後座偏移相加後再套用上限。

### 試算

| 案例 | 配裝 | m_main/握持 | S_grip | D_rec | θ_shot deg | θ_peak deg | δ deg | ω deg/s |
|---|---|---|---|---|---|---|---|---|
| TC-A | 芳佳＋零戰二二型甲＋九九式 | 0.92 | 1.000 | 1.00 | 0.429 | 2.10 | 0.550 | 115.0 |
| TC-D | 莉涅特＋噴火 Mk.IX＋博伊斯 | 0.73 | 1.000 | 1.00 | 4.148 | 4.16 | 0.080 | 105.5 |
| TC-J | 莉涅特＋噴火 Mk.IX＋Lahti L-39 | 2.17 | 1.933 | 1.00 | 9.417 | 9.63 | 0.232 | 84.6 |
| TC-F | 芳佳＋Fw190D-9＋雙持 MG42（無怪力） | 1.17 | 1.133 | 1.60 | 0.521 | 7.56 | 1.148 | 78.5 |
| TC-G | 測試怪力角色＋Fw190D-9＋單持 MG42 | 0.14 | 1.000 | 1.00 | 0.169 | 1.27 | 0.750 | 104.8 |
| TC-H | 測試怪力角色＋Fw190D-9＋雙持 MG42 | 0.28 | 1.000 | 1.06 | 0.168 | 2.43 | 0.776 | 98.7 |
| TC-I | 芳佳＋零戰二二型甲＋雙持 MG151/20 | 3.83 | 3.000 | 1.60 | 2.980 | 12.00 | 2.430 | 70.5 |

同一套 Fw190D-9＋雙持 MG42：沒有怪力時穩定後座為 7.56°、迴轉 78.5 deg/s，只能近距離壓制；`σ = 0.9` 時為 2.43°、98.7 deg/s，後座接近一般單持。兩者極速相同（78.3 m/s），因為怪力不會讓武器變輕。

### 射擊、過熱與換彈

- 每槍以 `60 / fireRateRpm` 秒為間隔；`auto` 按住連發，`semi` 每次按下最多一發，並接受提前 0.1 s 的輸入緩衝 `[設計假設]`。
- 每發熱量：`heatPerShot × U×(heatPerShot) × A.heatMul`。隨時冷卻：`coolPerSec × U×(coolPerSec)`。熱量達 `combat.heatMax` 時該槍鎖定，降到 `combat.heatResumeLevel` 才能射擊。
- 彈匣歸零且仍有備彈時自動換彈；換彈丟棄彈匣內剩餘子彈，備用彈匣減 1。閃避會取消換彈且不扣彈匣；Boost 不影響換彈。
- 普通彈與 API 共用備用彈匣，切換兩者會觸發一次換彈。魔力凝聚彈是對普通彈灌注魔力，從普通彈切換或切回不需換彈；從 API 切到魔力彈需換彈。
- 魔力彈 MP 不足時該發改以普通彈射出，並發送 `weapon:ammoFallback`，每秒最多一次。
- 結算彈藥費見 `04` §4.6。

## 2.10 公式四：異形軍傷害判定

```text
f_range = 1                                                              d ≤ W.effectiveRangeM
        = 1 − (1 − combat.falloffMinMul) × (d − eff) / (max − eff)       eff < d ≤ max
        = 0（彈丸消失）                                                   d > W.maxRangeM

P       = W.ap × A.apMul × M_ap / plate.armorValue                       M_ap = bullet_time.apMul，未生效為 1
η(P)    = clamp(combat.penFloor + combat.penSlope × (P − combat.penStart), combat.penFloor, combat.penMax)
D_armor = W.damage × A.armorMul × η(P) × f_range × φ

ψ(P)    = clamp((P − combat.overpenStart) / combat.overpenRange, 0, combat.overpenMax)
φ       = 已穿過各層的 ψ 連乘；初值 1

D_core  = W.damage × A.coreMul × W.coreMul × f_range × k_mark × φ
```

- Schema 保證 `armorValue ≥ 1`；交叉檢查保證 `maxRangeM > effectiveRangeM`，分母恆正。
- `P < 0.5` 為跳彈，只有 10% 傷害；`P = 1` 為標準貫穿；`P ≥ 1.139` 達效率上限。
- 彈丸沿射線由近到遠處理未 BROKEN 的外殼，扣除 `D_armor` 後以 `φ × ψ(P)` 繼續（REGENERATING 外殼例外，`φ` 不變，見 `04` §4.2）；`φ = 0` 或已穿過 4 片時停止。外殼被該發打破時，過剩傷害不轉移。
- 射線打到核心時套用 `D_core`。核心為 HIDDEN 時只有 `φ > 0` 的過度貫穿能到達它；核心為 EXPOSED 且射線未受阻時 `φ = 1`。
- 近戰使用 `W.melee` 的 `damage`、`ap`、`coreMul`；`f_range = 1`、所有彈種係數為 1、`ψ = 0`。每次揮擊對同一敵人只命中最近的一個部位；弧內多個敵人各判定一次。
- 近戰觸發時若鎖定目標在 `rangeM + lungeM` 內，以 `combat.meleeLungeSpeedMps` 突進到 `rangeM × 0.8` 處後出招。`clearsBolts = true` 時清除 `clearRadiusM` 內的敵方光彈；`beamCutSec > 0` 時，把弧內光束在玩家位置截斷該秒數。突進沒有無敵時間。
- 實作細節 `[設計假設]`：比照彈丸規則，REGENERATING 外殼不遮蔽核心——露出的核心優先於它前方的再生中外殼。「最近的部位」以正前方射線先命中者優先，射線未命中時取弧內最近點距離最小者；隱藏核心不可被近戰命中。突進距離以玩家到目標表面（朝目標中心的射線首個部位）計算；突進逾時（預估時間 ×1.5 ＋0.1 s）則原地出招，閃避、枯竭與陣亡取消突進，枯竭與陣亡取消時速度限到 `v_max`，突進中不進入 BOOST、不扣 Boost 魔力。按住副武器鍵在 `swingSec` 後可連續揮擊。魔力在按下時扣除。
- 光束截斷作用於通過 `max(rangeM, clearRadiusM)` 範圍內、來向位於弧內的發射中光束。
- 彈種切換套用於所有支援該彈種的射擊武器；沒有備用彈匣時拒絕需要換彈的切換，循環時跳過被拒的彈種。換彈中改變所需實體彈種會重置換彈（切回原彈種即取消，不耗備匣）。整備庫完成前 `ammoTypes` 內的彈種皆可選。
- 對船團不會造成友軍傷害。

### 彈種修正係數（`data/ammo_types.json` 的完整內容）

| id | displayName | apMul | armorMul | coreMul | heatMul | costMul | usesMagicMp |
|---|---|---|---|---|---|---|---|
| ball | 普通彈 | 1 | 1 | 1 | 1 | 1 | false |
| api | 徹甲燃燒彈（API） | 1.35 | 1.1 | 0.9 | 1.15 | 1.5 | false |
| magic | 魔力凝聚彈 | 1.15 | 1 | 1.5 | 1 | 1.2 | true |

API 適合破甲但過熱較快；魔力凝聚彈對核心最有效，但持續耗魔。普通彈免費解鎖且沒有副作用。

### 試算

- 九九式普通彈對中型外殼（AV 25）：`P = 22/25 = 0.88`，`η = 0.1 + 1.8 × 0.38 = 0.784`，每發 `24 × 0.784 = 18.8`。
- 九九式 API 對要塞外層（AV 36）：`P = 29.7/36 = 0.825`，`η = 0.685`，每發 `24 × 1.1 × 0.685 = 18.1`；普通彈只有 7.2。
- 博伊斯普通彈隔著完整的要塞兩層外殼射中核心：兩層 `ψ` 皆為 0.5，`φ = 0.25`，`D_core = 220 × 1 × 1.6 × 0.25 = 88`。隔牆狙殺可行但效率低，仍應先打開外殼。
- 烈風丸對要塞外層：`P = 200/36 > 1.139`，每擊 `320 × 1.25 = 400`；對暴露核心每擊 `320 × 1.5 = 480`。

> 下表 MG42 列為調整前數值（damage 13、AP 16）；現行數值見 `03` 增補「付費機槍定位」。

各武器在有效射程內、全數命中、不計換彈與過熱的「擊破發數／連射秒數」：

| 武器 | 彈種 | 小型子機外殼<br>AV12/120 | 中型外殼<br>AV25/400 | 大型外層<br>AV32/700 | 大型內層<br>AV25/450 | 要塞外層<br>AV36/1200 | 要塞內層<br>AV28/800 | 要塞核心<br>3000 |
|---|---|---|---|---|---|---|---|---|
| 九九式二號二型改 | ball | 4 發／0.2 | 22 發／1.7 | 67 發／5.3 | 24 發／1.8 | 167 發／13.3 | 55 發／4.3 | 125 發／9.9 |
| 九九式二號二型改 | api | 4 發／0.2 | 13 發／1.0 | 31 發／2.4 | 14 發／1.0 | 67 發／5.3 | 28 發／2.2 | 139 發／11.0 |
| 九九式二號二型改 | magic | 4 發／0.2 | 17 發／1.3 | 47 發／3.7 | 19 發／1.4 | 108 發／8.6 | 41 發／3.2 | 84 發／6.6 |
| MG42 | ball | 8 發／0.3 | 88 發／4.3 | 539 發／26.9 | 99 發／4.9 | 924 發／46.1 | 270 發／13.4 | 257 發／12.8 |
| MG42 | api | 7 發／0.3 | 38 發／1.9 | 118 發／5.8 | 42 發／2.0 | 300 發／14.9 | 96 發／4.8 | 285 發／14.2 |
| MG42 | magic | 8 發／0.3 | 59 發／2.9 | 230 發／11.4 | 66 發／3.2 | 770 發／38.5 | 161 發／8.0 | 171 發／8.5 |
| MG151/20 | ball | 3 發／0.2 | 9 發／0.7 | 18 發／1.5 | 10 發／0.8 | 38 發／3.2 | 18 發／1.5 | 76 發／6.4 |
| MG151/20 | api | 3 發／0.2 | 9 發／0.7 | 15 發／1.2 | 10 發／0.8 | 25 發／2.1 | 17 發／1.4 | 85 發／7.2 |
| MG151/20 | magic | 3 發／0.2 | 9 發／0.7 | 16 發／1.3 | 10 發／0.8 | 29 發／2.4 | 18 發／1.5 | 51 發／4.3 |
| 博伊斯反戰車步槍 | ball | 1 發／0.0 | 2 發／2.0 | 3 發／4.0 | 2 發／2.0 | 5 發／8.0 | 3 發／4.0 | 9 發／16.0 |
| 博伊斯反戰車步槍 | api | 1 發／0.0 | 2 發／2.0 | 3 發／4.0 | 2 發／2.0 | 4 發／6.0 | 3 發／4.0 | 10 發／18.0 |
| 博伊斯反戰車步槍 | magic | 1 發／0.0 | 2 發／2.0 | 3 發／4.0 | 2 發／2.0 | 5 發／8.0 | 3 發／4.0 | 6 發／10.0 |
| Lahti L-39 | ball | 1 發／0.0 | 2 發／1.3 | 2 發／1.3 | 2 發／1.3 | 4 發／4.0 | 3 發／2.7 | 7 發／8.0 |
| Lahti L-39 | api | 1 發／0.0 | 1 發／0.0 | 2 發／1.3 | 2 發／1.3 | 3 發／2.7 | 2 發／1.3 | 7 發／8.0 |
| Lahti L-39 | magic | 1 發／0.0 | 2 發／1.3 | 2 發／1.3 | 2 發／1.3 | 4 發／4.0 | 3 發／2.7 | 5 發／5.3 |

實戰調校以中小型目標命中率 40%、大型與要塞 60% 為參考 `[設計假設]`，實際時間約為表列的 1.7–2.5 倍，再加上換彈與過熱。

## 附錄 A：`data/tuning.json`

`tuning.json` 為單一物件：最上層有 `"schemaVersion": 1`，其餘依 key 的第一段分組，例如 `flight.speedExp` 位於 `{"flight": {"speedExp": 0.5}}`。`tuning.schema.json` 由下表機械式產生：每個 key 必填、型別為 `number`（`sim.*`、`ai.attackTokenCount`、`economy.start*` 為 `integer`）、`minimum`／`maximum`／`default` 取表中數值、每層 `additionalProperties: false`。

| key | 值 | 最小 | 最大 | 單位 | 說明 |
|---|---|---|---|---|---|
| `sim.fixedHz` | 60 | 30 | 120 | Hz | 固定模擬步頻 |
| `sim.maxSubsteps` | 5 | 1 | 10 | 步 | 單一畫面最多補算步數 |
| `flight.pilotMassKg` | 50 | 40 | 80 | kg | 標準化操作者質量，所有角色共用 |
| `flight.gravityMps2` | 9.81 | 9 | 10 | m/s² | 重力加速度 g |
| `flight.speedExp` | 0.5 | 0.1 | 1 | — | 極速對 ρ 的指數 a_v |
| `flight.speedFactorMin` | 0.55 | 0.2 | 1 | — | 極速係數下限 |
| `flight.speedFactorMax` | 1.25 | 1 | 2 | — | 極速係數上限 |
| `flight.turnExp` | 0.7 | 0.1 | 1.5 | — | 迴轉對 ρ_h 的指數 a_ω |
| `flight.turnFactorMin` | 0.45 | 0.2 | 1 | — | 迴轉係數下限 |
| `flight.turnFactorMax` | 1.25 | 1 | 2 | — | 迴轉係數上限 |
| `flight.accelCoef` | 1.0 | 0.2 | 2 | — | 推力轉水平加速度係數 |
| `flight.twrMinSortie` | 1.0 | 1 | 2 | — | 出擊最低推重比 |
| `flight.twrCaution` | 1.3 | 1 | 3 | — | 面板「沉重」門檻 |
| `flight.twrAgile` | 2.5 | 1.5 | 5 | — | 面板「輕快」門檻 |
| `flight.strafeMul` | 0.7 | 0.3 | 1 | — | 側移速度倍率 |
| `flight.backMul` | 0.5 | 0.2 | 1 | — | 後退速度倍率 |
| `flight.climbBase` | 0.5 | 0 | 1 | — | 爬升係數常數項 |
| `flight.climbPerTwr` | 0.15 | 0 | 0.5 | — | 爬升係數推重比斜率 |
| `flight.climbMin` | 0.65 | 0.3 | 1 | — | 爬升係數下限 |
| `flight.climbMax` | 0.95 | 0.5 | 1 | — | 爬升係數上限 |
| `flight.coastDecelMul` | 0.35 | 0.05 | 1 | — | 無輸入滑行減速倍率（乘 a_fwd） |
| `flight.brakeDecelMul` | 2.2 | 1 | 5 | — | 急停減速倍率（乘 a_fwd） |
| `flight.cornerSpeedRatio` | 0.6 | 0.2 | 0.95 | — | 最佳迴轉速度比 |
| `flight.highSpeedTurnLoss` | 0.35 | 0 | 0.8 | — | 極速時的迴轉損失 |
| `flight.boostAccelMul` | 1.8 | 1 | 4 | — | Boost 加速度倍率 |
| `flight.boostTurnMul` | 0.6 | 0.2 | 1 | — | Boost 迴轉倍率 |
| `flight.boostMinMp` | 10 | 0 | 50 | MP | 啟動 Boost 所需 MP |
| `flight.evadeSpeedMul` | 1.6 | 1 | 3 | — | 閃避速度倍率（乘 v_max） |
| `flight.evadeDurationSec` | 0.45 | 0.1 | 1 | s | 閃避時間 |
| `flight.evadeIframeSec` | 0.35 | 0 | 1 | s | 無敵時間，須≤閃避時間 |
| `flight.evadeCooldownSec` | 0.9 | 0.1 | 5 | s | 自閃避結束起算 |
| `flight.evadeMpCost` | 8 | 0 | 50 | MP | 閃避耗魔 |
| `flight.evadeExitSpeedRatio` | 0.6 | 0 | 1 | — | 閃避結束保留速度比 |
| `flight.stallGravityMul` | 0.6 | 0 | 1 | — | 失速重力倍率 |
| `flight.stallDragPerSec` | 0.5 | 0 | 5 | 1/s | 失速速度指數衰減率 |
| `flight.stallTurnMul` | 0.5 | 0.1 | 1 | — | 失速迴轉倍率 |
| `flight.displayKmhPerMps` | 9 | 3.6 | 12 | km/h÷m/s | HUD 換算；世界速度為實速的 0.4 倍 |
| `affinity.turnMul` | 1.03 | 1 | 1.1 | — | 同國籍迴轉補正 |
| `affinity.accelMul` | 1.02 | 1 | 1.1 | — | 同國籍加速補正 |
| `affinity.reqMul` | 0.97 | 0.9 | 1 | — | 同國籍魔力門檻補正 |
| `magic.loadWarn` | 0.85 | 0.5 | 1 | — | 警告門檻 |
| `magic.loadOver` | 1.0 | 1 | 1 | — | 過載門檻（固定值） |
| `magic.loadMax` | 3.0 | 2 | 5 | — | 負載率 L 上限 |
| `magic.trainPerMission` | 0.014 | 0 | 0.05 | — | 每通關一個主線任務減少的魔力門檻 |
| `magic.trainMin` | 0.6 | 0.4 | 1 | — | 練度倍率下限 |
| `magic.overMpLinear` | 1.5 | 0 | 5 | — | 過載耗魔一次項 |
| `magic.overMpQuad` | 1.0 | 0 | 5 | — | 過載耗魔二次項 |
| `magic.overMpMax` | 4.0 | 1 | 10 | — | K_mp 上限 |
| `magic.overShieldSlope` | 1.2 | 0 | 5 | — | 護盾衰減斜率 |
| `magic.overShieldMin` | 0.35 | 0.1 | 1 | — | K_sh 下限 |
| `magic.overRegenSlope` | 0.5 | 0 | 2 | — | 過載回魔衰減斜率 |
| `magic.overRegenMin` | 0.4 | 0.1 | 1 | — | K_rg 下限 |
| `magic.regenDelaySec` | 0.8 | 0 | 5 | s | 最後一次耗魔後恢復回魔的延遲 |
| `magic.shieldUpkeepMpPerSec` | 4 | 0 | 30 | MP/s | 護盾持續耗魔 |
| `magic.shieldBlockMpPerDamage` | 0.5 | 0.05 | 5 | MP/HP | 格擋扣魔基準 |
| `magic.shieldMinMp` | 10 | 0 | 50 | MP | 展開護盾所需 MP |
| `magic.shieldDeploySec` | 0.12 | 0 | 1 | s | 按下到可格擋的延遲 |
| `magic.shieldRedeployLockSec` | 3 | 0 | 15 | s | 護盾破碎後鎖定，自破碎起算 |
| `magic.exhaustRegenRatioPerSec` | 0.1 | 0.02 | 1 | 1/s | 枯竭期間每秒回復 MP_max 比例 |
| `magic.exhaustRecoverRatio` | 0.25 | 0.05 | 0.9 | — | 解除枯竭所需 MP 比例 |
| `combat.recoilRefMassKg` | 100 | 50 | 200 | kg | 後座力參考質量 |
| `combat.recoilTauSec` | 0.35 | 0.05 | 2 | s | 後座偏移回正時間常數 τ |
| `combat.recoilMaxDeg` | 12 | 1 | 45 | deg | 後座偏移上限 |
| `combat.dualRecoilMul` | 1.6 | 1 | 4 | — | 雙持後座倍率 |
| `combat.dualSpreadMul` | 1.35 | 1 | 4 | — | 雙持散佈倍率 |
| `combat.dualTurnMul` | 0.9 | 0.3 | 1 | — | 雙持迴轉倍率 |
| `combat.strengthRecoilCut` | 0.5 | 0 | 0.9 | — | 怪力對總後座的削減率 |
| `combat.strengthHandlingCut` | 0.6 | 0 | 0.9 | — | 怪力對操控載重的削減率 |
| `combat.gripPenaltySlope` | 0.8 | 0 | 5 | — | 超出握持上限的懲罰斜率 |
| `combat.gripPenaltyMax` | 3 | 1 | 10 | — | S_grip 上限 |
| `combat.heatMax` | 100 | 100 | 100 | 熱量 | 過熱門檻（固定值） |
| `combat.heatResumeLevel` | 30 | 0 | 90 | 熱量 | 過熱後可再射擊的熱量 |
| `combat.heatSpreadGain` | 0.8 | 0 | 5 | — | 滿熱量時散佈增幅 |
| `combat.falloffMinMul` | 0.4 | 0 | 1 | — | 最大射程處的傷害倍率 |
| `combat.penStart` | 0.5 | 0 | 0.9 | — | 開始有效穿甲的 P |
| `combat.penSlope` | 1.8 | 0.5 | 10 | — | 穿甲效率斜率 |
| `combat.penFloor` | 0.1 | 0.01 | 0.5 | — | 未貫穿的最低效率 |
| `combat.penMax` | 1.25 | 1 | 3 | — | 穿甲效率上限 |
| `combat.overpenStart` | 1.5 | 1 | 5 | — | 開始過度貫穿的 P |
| `combat.overpenRange` | 1.5 | 0.1 | 10 | — | 過度貫穿線性區間 |
| `combat.overpenMax` | 0.5 | 0 | 1 | — | 單層過度貫穿比例上限 |
| `combat.refArmorValue` | 25 | 1 | 150 | AV | 破甲效率面板的基準裝甲 |
| `combat.crackedRatio` | 0.5 | 0.1 | 0.9 | — | 外殼進入 CRACKED 的 HP 比例 |
| `combat.adsSpreadMul` | 0.6 | 0.1 | 1 | — | 瞄準時散佈倍率 |
| `combat.adsTurnMul` | 0.6 | 0.1 | 1 | — | 瞄準時迴轉倍率 |
| `combat.adsSpeedMul` | 0.8 | 0.1 | 1 | — | 瞄準時極速倍率 |
| `flight.aimConvergeDeg` | 5 | 0.5 | 30 | deg | 機體前向與瞄準線夾角≤此值時，彈道收束到準星 |
| `combat.recoilPitchShare` | 0.8 | 0 | 1 | — | 後座偏移分配到俯仰軸的比例，其餘為左右隨機 |
| `combat.meleeLungeSpeedMps` | 140 | 20 | 400 | m/s | 近戰突進速度 |
| `camera.distanceM` | 6 | 2 | 20 | m | 相機後方距離 |
| `camera.heightM` | 1.8 | 0 | 10 | m | 相機上方偏移 |
| `camera.fovDeg` | 70 | 40 | 110 | deg | 垂直視角 |
| `camera.boostFovDeg` | 80 | 40 | 120 | deg | Boost 垂直視角 |
| `camera.lockRangeM` | 1500 | 100 | 5000 | m | 鎖定最大距離 |
| `camera.lockConeDeg` | 25 | 1 | 90 | deg | 鎖定錐半角 |
| `camera.mouseDegPerPx` | 0.12 | 0.01 | 1 | deg/px | 滑鼠靈敏度基準，再乘 settings.mouseSensitivity |
| `camera.stickDegPerSec` | 180 | 30 | 720 | deg/s | 右搖桿滿推轉速 |
| `camera.stickDeadzone` | 0.15 | 0 | 0.5 | — | 搖桿死區 |
| `camera.stickAimSlowdown` | 0.6 | 0.1 | 1 | — | 準星壓在敵人上時的搖桿轉速倍率（僅手把） |
| `touch.stickRadiusPx` | 56 | 24 | 120 | px | 虛擬搖桿滿推半徑（CSS px） |
| `touch.stickDeadzone` | 0.15 | 0 | 0.5 | — | 虛擬搖桿死區 |
| `touch.lookDegPerPx` | 0.28 | 0.05 | 1 | deg/px | 拖曳視角靈敏度，再乘滑鼠靈敏度設定 |
| `touch.aimSlowdown` | 0.6 | 0.1 | 1 | — | 準星在目標附近時的拖曳視角倍率（僅觸控） |
| `touch.aimAssistRadiusMul` | 1.6 | 1 | 3 | — | 觸控瞄準輔助判定半徑＝目標半徑×此值 |
| `touch.maxPixelRatio` | 1.5 | 1 | 2 | — | 觸控裝置的 devicePixelRatio 上限 |
| `arena.softBoundaryRatio` | 0.9 | 0.5 | 1 | — | 開始推回的半徑比例 |
| `arena.minAltitudeM` | 5 | 0 | 100 | m | 正常飛行高度下限 |
| `arena.maxAltitudeM` | 3500 | 500 | 10000 | m | 正常飛行高度上限 |
| `arena.seaImpactDamage` | 40 | 0 | 200 | HP | 失速墜海傷害 |
| `arena.seaRecoverAltitudeM` | 30 | 10 | 200 | m | 墜海後的重置高度 |
| `ai.attackTokenCount` | 4 | 1 | 16 | 個 | 同時處於 telegraph／charge／active 的敵人上限 |
| `ai.engageRangeMul` | 1.3 | 1 | 3 | — | 距離≤preferredRangeM×此值時開始攻擊 |
| `ai.disengageRangeMul` | 1.8 | 1.1 | 5 | — | 距離>preferredRangeM×此值時回到 APPROACH |
| `ai.breakAwayM` | 120 | 20 | 500 | m | strafe_pass 的脫離距離 |
| `ai.repositionSec` | 3 | 0.5 | 15 | s | REPOSITION 時間 |
| `ai.separationM` | 25 | 0 | 200 | m | 同類敵人的最小間距 |
| `ai.convoyTargetRatio` | 0.5 | 0 | 1 | — | 船團存活時，每次攻擊選船團為目標的機率 |
| `economy.startSupplyPoints` | 1000 | 0 | 99999 | 點 | 新存檔補給點數 |
| `economy.startCoreSalvage` | 0 | 0 | 999 | 個 | 新存檔核心殘骸 |
| `economy.rankMulS` | 1.3 | 1 | 3 | — | S 評價獎勵倍率 |
| `economy.rankMulA` | 1.15 | 1 | 3 | — | A 評價獎勵倍率 |
| `economy.rankMulB` | 1.0 | 0.5 | 2 | — | B 評價獎勵倍率 |
| `economy.rankMulC` | 0.85 | 0.1 | 1 | — | C 評價獎勵倍率 |
| `economy.failKillRewardMul` | 0.3 | 0 | 1 | — | 任務失敗時擊墜補給倍率 |

## 增補：角色護盾特長 `[設計假設]`

角色欄位 `shieldMpMul`（預設 1）同時乘在護盾維持耗魔與格擋扣魔上；`shieldCoverM`（預設 0）表示展開中的護盾可替此距離內（自身到船中心）的護衛船格擋，僅限護盾面向的來襲方向，扣魔與破盾規則同自身。

| 角色 | shieldMpMul | shieldRadiusM | shieldHalfAngleDeg | shieldCoverM |
|---|---|---|---|---|
| miyafuji_yoshika | 0.4 | 6.0（原 4.0） | 110（原 90） | 150 |
| 其他 | 1 | 不變 | 不變 | 0 |

耗魔 0.4 倍使相同 MP 可格擋 2.5 倍傷害，即更難破盾。本文件前述黃金數值以倍率 1 計算。

## 增補：限次斬擊 `ultimate` `[設計假設]`

近戰武器可帶 `ultimate`。烈風丸的「真烈風斬」：

| 欄位 | 值 |
|---|---|
| requiresMissionId | mission_20 |
| usesPerSortie | 2 |
| chargeSec | 0.8 |
| damage / ap / coreMul | 2500 / 400 / 3 |
| rangeM / arcDeg | 200 / 60（全角） |
| 兩次之間 | 1.5 s |

- 沿鏡頭視線的圓錐；敵人以包圍球判定。對範圍內每個敵人的雲盾與所有外殼板造成傷害（板件套用裝甲效率）；核心只有在斬擊前已露出時才受傷（damage × coreMul × 標記倍率）。不影響護衛船與光彈。
- 只能在 CRUISE / BRAKE / BOOST 起手；蓄力中暫停一般揮擊；蓄力完成時若在閃避中則延後釋放。魔力枯竭或被擊墜會中斷且不扣次數。不耗 MP，也不耗任何遊戲外資源。
- 操作：鍵盤 `G`、手把 Back/Select（按鈕 8）、觸控「真斬」鈕（僅開放時顯示；右下安全角往左 358、往上 108，半徑 26 CSS px）。
- 顯示：蓄力時收縮旋轉的六角環，釋放時沿圓錐依序出現 6 道六角門（原創幾何）；`reduceFlashes` 時降低不透明度。HUD 顯示剩餘次數與蓄力秒數。

## 增補：完美閃避與難度 `[設計假設]`

- EVADE 無敵期間擋掉敵方攻擊：MP +12（不超過上限、不解除枯竭）、本次閃避後的冷卻少 0.4 s、連擊 +1；每次 EVADE 一次，海面與瘴氣不算。
- `tuning.difficulty` 四級數值見 `09` A7；只乘敵人 HP、對玩家傷害、預警（下限 0.35 s）、權杖與成功時補給。

## 突擊衝刺（近身型固有魔法）[設計假設]

`ability.params.dash` 有值的固有魔法，施放後立即衝刺；規則不看角色 ID。

- 採用：管野直枝（壓縮超硬度護盾）、露琪尼（光熱攻撃）、哈特曼（疾風）、雁淵光（接觸魔眼）。坂本美緒的魔眼與真烈風斬不變。
- 目標：鎖定中且在射程內者 → 準星射線打到的部位 → 準星 `coneDeg` 內角度最小者；都沒有則沿準星直衝 `maxDistanceM`。追蹤時朝露出的核心，否則朝中心。
- 接觸判定用敵人實際裝甲部位、核心與雲盾（`meleeHits`），不用包圍球。撞擊停在 `hitRadiusM` 處、以 `recoilMps` 反彈，只打一次；裝甲撞擊後若核心已露出，`pierceDepthM` 內再對核心造成傷害。
- 衝刺中，`guardHalfAngleDeg` 內的非環境傷害乘 `guardDamageMul`；閃避、魔力耗盡或倒地會中斷衝刺。衝刺中不發動近戰突進。
- 管野原本的持續範圍傷害移除，改為撞擊；露琪尼光熱光環降為每秒 450。
- 衝撞傷害平衡（2026-12-27）：管野 1600→1150（AP 220→200、核心倍率 1.5→1.4）、哈特曼 400→480、雁淵光 250→310，露琪尼 800 不變。管野仍最高，不超過次高者的 1.5 倍；她的射程、減傷與冷卻不變。
- 治癒魔法的 `radiusM` 現在會回復範圍內的護衛船。

## 增補：噴射缺點、低速操縱與專用機加成 `[設計假設]`

- 推力延遲 `jetEngine.spoolSec`：有操作輸入、未煞車且引擎未熄火時，`jetSpool` 以每秒 `1/spoolSec` 上升，否則以兩倍速率下降，限 0–1；加速度乘 `0.45 + 0.55×jetSpool`。
- 渦輪壽命 `jetEngine.wearPerFault`：每次熄火累加到 `jetWear`；本次出擊的過熱門檻為 `max(40, overheatThreshold − jetWear)`。熄火判定的亂數消耗次數不變。
- 低速操縱 `lowSpeed`：速度低於 `ratio × 極速` 時，迴轉率乘 `turnMul`。
- 支線借用機 `xj46_jackrabbit`（XJ-46「野兔」，本作原創架空試製機，與 `p80_jet` 無關）：極速高於 `me262`，但推力延遲 5 s、Boost 升溫 26/s、過熱門檻 66、熄火機率與時間、渦輪磨損、低速迴轉懲罰與耗魔都更重。超加速時升溫只有 9/s 且加成 ×1.3：一次 8 s 超加速約升溫 72，接近門檻但通常不熄火，所以長距離追擊用夏莉的超加速、Boost 只補短段。
- 專用機 `pilotBonus`：名單內角色的極速、加速、迴轉與魔力需求分別乘 `speedMul`、`accelMul`、`turnMul`、`reqMul`，與同國籍補正相乘；選填的 `searchMul` 乘鎖定距離與雷達的常駐搜索距離；其他角色照常使用、沒有加成。
