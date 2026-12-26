# 09. 遊戲性與美術升級設計案

> 本文件是「遊戲性一批、美術一批」的實作依據。公式仍以 `02`、Schema 以 `03`／`04` 為準；本案新增或變更的欄位，由實作批次同步寫回該文件。
> 角色任務解鎖、宮藤護盾強化、真烈風斬由另一工作處理，本案不定義，也不得改動其規則。
> 以下數值全為 `[設計假設]`。「必須」為驗收條件。

## 0. 現況與方向

讀過程式後的判斷：

| 現況 | 影響 | 對策 |
|---|---|---|
| 命中只有事件，HUD 沒有訂閱 `enemy:plateHit`、`enemy:coreHit` | 玩家不知道有沒有打中、有沒有打穿 | A1 |
| 分裂、真核、偽裝、雲霧護盾、追蹤火箭、凍結吐息、`bomb_run` 都已實作並有測試，但三關完全沒用到 | 敵人看起來只有四種 | A3，只加資料 |
| 波次必須全滅才出下一波，最後一架會拖慢節奏 | 大量空窗 | A4 `remainingAtMost` |
| 評價只看時間 | 打法沒有差別 | A5 |
| 要塞從頭到尾行為相同 | 王關是耐力戰 | A6 |
| `assets/library.ts` 已是「ID → 節點」的單一入口 | 美術可集中在工廠替換，不必動模擬 | B1 |

共同限制：

- 裝備仍是飛行腳、主武器、副武器三欄；沒有稀有度、詞綴、元素附魔，也沒有局內隨機強化。
- 視覺、音效、關卡與文字全部原創。不臨摹官方角色外觀與服裝、塗裝、徽章、魔法陣、動畫場面或台詞。
- `src/` 不得出現資料 ID（V-15）；L3 模組不互相 import（V-14）；模擬不用 `Math.random`、不依賴畫面（P-08）。
- 所有閃爍、震動與頓挫受 `settings.reduceFlashes` 控制。狀態必須同時以形狀或文字表示，不只靠顏色。

---

# A. 遊戲性

## A0. 排序

效益與工作量以 1–5 評估，依比值與相依性排列。

| 序 | 項目 | 效益 | 工作量 | 範圍 |
|---|---|---|---|---|
| A1 | 打擊回饋、命中標記、擊破演出 | 5 | 2 | 必做 |
| A2 | 傷害方向、來襲預警、完美閃避 | 5 | 2 | 必做 |
| A3 | 八種新敵人（沿用既有機制） | 5 | 2 | 必做 |
| A4 | 波次節奏、五個新關卡、`survive` 目標 | 5 | 3 | 必做 |
| A5 | 連擊與綜合評價、附加目標 | 4 | 3 | 必做 |
| A6 | 王關階段 | 4 | 3 | 必做 |
| A7 | 四段難度 | 3 | 2 | 必做 |
| A8 | 情境教學 | 3 | 2 | 必做（可砍，見 C2） |
| L1 | 僚機協同 | 5 | 5 | 之後，最優先 |
| L2 | 夾擊與編隊戰術 | 3 | 3 | 之後 |
| L3 | 攔截線與據點目標 | 3 | 3 | 之後 |
| L4 | 程式化配樂 | 4 | 3 | 之後 |
| L5 | 關卡紀錄與戰績頁 | 2 | 2 | 之後 |

## A1. 打擊回饋

**事件變更**

| 事件 | 變更 |
|---|---|
| `enemy:plateHit` | 加 `sourceId: string`、`kind: 'normal'｜'pierce'｜'glance'` |
| `enemy:coreHit` | 加 `sourceId: string`、`hidden: boolean` |
| `enemy:destroyed` | 加 `sourceId: string`、`sizeClass` |

`kind`：`efficiency ≥ 1` 為 `pierce`，`≤ 0.35` 為 `glance`，其餘 `normal`。`EnemyPort.applyPlateDamage`、`applyCoreDamage` 加選填末位參數 `sourceId = 'player'`；L1 僚機才會傳其他值。

**HUD 規則**（常數放 `src/ui/hud/feedback.ts`，純狀態與繪圖分離）

| 元件 | 規則 |
|---|---|
| 命中標記 | 準星外四條斜線，半徑 10 → 16 px，0.12 s。貫穿為雙線、跳彈為短橫線、核心為菱形 |
| 擊破標記 | 八條放射線，0.35 s；同時顯示「擊破 ＋名稱」0.8 s |
| 傷害數字 | 同一 `actorId`＋部位在 0.25 s 內合併；上浮 28 px、壽命 0.7 s；同時最多 12 個，觸控 6 個，滿了丟最舊 |
| 文字 | 貫穿附「貫」、跳彈附「彈」、核心附「核」；數字取整數，0 不顯示 |
| 鎖定敵人 | 目標框下方顯示目前部位耐久條 48×4 px，核心露出時改畫核心條與階段刻度 |

**頓挫（hit stop）**只在 `main.ts` 縮放送進 `clock.advance` 的時間，不改模擬步：

| 觸發 | 倍率 | 真實時間 |
|---|---|---|
| 外殼 → `BROKEN` | 0.35 | 0.04 s |
| 擊破 medium／large | 0.2 | 0.07 s |
| 擊破 fortress、階段轉換 | 0.15 | 0.12 s |

不疊加，取較長者；兩次間隔至少 0.35 s；small 不觸發；`reduceFlashes` 時全部關閉。任務已有結果後不觸發。

**音效**：`GameAudio.play(id, { rate?, gain? })`。新增 `src/audio/synth.ts`，用振盪器、濾波噪音與包絡產生聲音，素材檔仍可覆蓋：

| id | 合成 |
|---|---|
| `sfx.hit.plate` | 帶通噪音 1.8 kHz，35 ms；貫穿 `rate` 1.25、跳彈 0.7 |
| `sfx.hit.core` | 正弦 880 → 1320 Hz，70 ms |
| `sfx.fx.kill_small` | 三角波 520 → 180 Hz＋高通噪音，180 ms |
| `sfx.fx.kill_large` | 正弦 110 → 38 Hz＋低通噪音，700 ms |
| `sfx.ui.incoming` | 方波 660 Hz，兩聲各 50 ms |
| `sfx.ui.perfect` | 正弦 660、990、1320 Hz 依序，各 45 ms |
| `sfx.ui.chain` | 正弦，頻率 440 × 2^(階/12) |
| `sfx.ui.phase` | 鋸齒波 70 → 140 Hz，低通 600 Hz，600 ms |

原有槍聲也改用配方：依武器 `kind`（機槍、機砲、反戰車、火箭、近戰）選噪音中心頻率 2200／1100／700／500／3200 Hz，長度 60／110／220／300／160 ms，`toneFrequency(id)` 只作 ±8% 微調。

**驗收**：連射時不看敵人狀態列就能分辨打中、打穿、跳彈與打到核心；自動射擊不會造成持續頓挫。
**測試**：合併窗口、上限、`kind` 邊界 0.35／1、頓挫最短間隔；加 `sourceId` 後 P-08 仍通過。

## A2. 受擊與來襲提示

- `combat:actorDamaged` 加 `toSource: Vec3｜null`。HUD 在半徑 `min(w,h) × 0.24` 畫 40° 弧線指向來源，1.0 s 淡出，最多 4 條，同方向 30° 內合併。
- HP 低於 30%：畫面四邊出現固定紅色邊框（不閃爍）與文字「體力低下」。
- `SceneView.threats` 改為涵蓋所有以玩家為目標的攻擊，欄位 `{ x, y, onScreen, kind, phase, etaSec }`。`kind`：`beam`、`bolt`、`rocket`、`cone`，各用 ●、▲、◆、▽ 圖示。`etaSec` 為到 ACTIVE 的剩餘秒數。
- 螢幕外維持箭頭；`CHARGE` 期間在箭頭或發射口畫收縮圈，並播 `sfx.ui.incoming`，每個攻擊實例一次，全域間隔 0.4 s。

**完美閃避**：EVADE 無敵期間擋掉一次敵方攻擊，算一次完美閃避。

| 項目 | 值 |
|---|---|
| 獎勵 | MP +12（不超過 `mpMax`）、閃避冷卻立即減 0.4 s、連擊 +1 |
| 次數 | 每次 EVADE 最多一次；瘴氣、海面不算 |
| 資料 | `tuning.reward: { perfectEvadeMp: 12, perfectEvadeCooldownCutSec: 0.4 }` |
| 狀態 | `WitchState.evadeRewarded: boolean`，進入 EVADE 時設為 false |
| 介面 | `MagicPort.grant(actorId, amount)`（MP 仍只由 `magic` 寫入）；`DamageSource.ambient?: true` 標示海面與瘴氣 |
| 事件 | `combat:perfectEvade { actorId, sourceId, position }` |

**驗收**：玩家背後的攻擊在發射前有聲音與方向；完美閃避有明確文字與聲音。
**測試**：連續光束在同一次 EVADE 只給一次；海面與瘴氣不給；`grant` 不解除枯竭，也不超過上限；預警聲節流。

## A3. 新敵人

八種敵人只用既有 `behavior`、`pattern` 與 `traits`，不新增 AI 列舉。造型見 B4。

| 欄位 | `neuroi_runner_s` | `neuroi_lancer_m` | `neuroi_bulwark_m` | `neuroi_rocket_m` |
|---|---|---|---|---|
| 名稱 | 投彈疾行體 | 長稜狙擊體 | 盾冠護衛體 | 箭束齊射體 |
| `sizeClass`／`threat` | small／1 | medium／7 | medium／8 | medium／7 |
| `behavior` | bomb_run | swarm | strafe_pass | swarm |
| 速度／加速／迴轉 | 60／25／60 | 45／20／45 | 42／15／28 | 48／20／50 |
| `preferredRangeM` | 300 | 800 | 350 | 500 |
| 再生延遲／時間 s | 30／30 | 12／6 | 14／7 | 12／6 |
| 核心（位置皆 0,0,0）直徑／HP | null | 2／450 | 2／500 | 1.8／450 |
| 核心再生 延遲／每秒／上限比 | — | 4／25／0.25 | 4／25／0.25 | 4／25／0.25 |
| 獎勵 補給／殘骸 | 20／0 | 130／1 | 150／1 | 140／1 |
| 攻擊 | `bolt_burst_s` w1 | `beam_snipe_m` w1 | `bolt_burst_s` w1、`beam_track_m` w1 | `rocket_salvo_m` w1 |
| 發射口 | 0,−0.75,0 | 0,0,−10 | 0,0,−3 | 0,0,−4.5 |
| 對策 | 快速攔截 | 橫移後接近 | 繞到背面 | 閃避、近戰清彈 |

| 欄位 | `neuroi_mimic_m` | `neuroi_frost_l` | `neuroi_splitter_l` | `neuroi_carrier_xl` |
|---|---|---|---|---|
| 名稱 | 雲隱擬體 | 凍息環體 | 分光巢片 | 真核母體 |
| `sizeClass`／`threat` | medium／7 | large／15 | large／16 | fortress／70 |
| `behavior` | strafe_pass | bomber_run | swarm | fortress |
| 速度／加速／迴轉 | 58／25／60 | 35／10／25 | 40／15／30 | 8／2／4 |
| `preferredRangeM` | 400 | 380 | 550 | 700 |
| 再生延遲／時間 s | 12／6 | 14／6 | 12／6 | 22／6 |
| 核心直徑／HP | 2／500 | 3.5／1100 | 3／1000 | 8／2400 |
| 核心再生 延遲／每秒／上限比 | 4／30／0.25 | 4／45／0.25 | 4／45／0.25 | 5／70／0.15 |
| 獎勵 補給／殘骸 | 130／1 | 320／2 | 360／2 | 1400／10 |
| 攻擊 | `bolt_burst_s` w2、`beam_track_m` w1 | `frost_cone_l` w2、`bolt_burst_s` w1 | `beam_fan_l` w1、`bolt_burst_s` w2 | `beam_grid_xl` w2、`bolt_radial_xl` w2、`rocket_ring_xl` w2、`beam_focus_xl` w3（≤0.5） |
| 發射口 | 0,0,−4 | 0,0,−7 | 0,0,−10 | 0,0,−36；0,18,0；0,−18,0；0,0,−36 |
| 特性 | `disguise` cloud、顯形 220 m | `cloudShield` HP 500、AV 30、再生 18 s | `split` 子機 `neuroi_drone_s`、共 4、≤0.5 | `trueCore` 位置 0,12,−20、直徑 5、HP 1600、再生 5／50／0.15、exposure |

未列的 `traits` 為 null，核心 `detection` 皆為 `exposure`。攻擊未註明者 `enableWhenCoreHpBelow = 1`。

外殼（`shape` 皆 box；格式：id／sector 後綴／layer，offset，size，AV，HP）：

| 敵人 | 外殼 |
|---|---|
| runner | hull 0：0,0,0；3×1.5×6；12；100 |
| lancer | front 0：0,0,−5；4×4×10；22；320 ／ rear 0：0,0,5；4×4×10；22；320 |
| bulwark | front 0：0,0,−1.5；16×12×3；60；900 ／ rear 0：0,0,2.5；6×6×5；18；250 |
| rocket | upper 0：0,1.5,0；9×3×9；24；330 ／ lower 0：0,−1.5,0；9×3×9；24；330 |
| mimic | port 0：−3.5,0,0；7×4×8；22；350 ／ starboard 0：3.5,0,0；7×4×8；22；350 |
| frost | upper 0：0,4,0；26×8×14；30；650 ／ lower 0：0,−4,0；26×8×14；30；650 |
| splitter | front 0：0,0,−5；20×10×10；28；550 ／ rear 0：0,0,5；20×10×10；28；550 |
| carrier | port_outer 0：−12,0,0；24×36×72；38；1300 ／ port_inner 1：−6,0,0；12×18×36；30；900 ／ starboard 兩片為 X 鏡射 |

核心都落在兩個 sector 的交界，所以打開任一側即可從該側命中。實作後以 `raycastEnemy` 測試確認。

新攻擊（未列欄位 `sweepDegPerSec = 0`；光彈用 `vis.attack.bolt_red`／`sfx.attack.bolt`，光束用 `vis.attack.beam_red`／`sfx.attack.beam`）：

| 欄位 | `beam_snipe_m` | `rocket_salvo_m` | `frost_cone_l` | `rocket_ring_xl` |
|---|---|---|---|---|
| `kind`／`pattern` | beam／single_track | bolt／rocket_salvo | beam／freeze_cone | bolt／rocket_salvo |
| telegraph／charge／active／cooldown | 1.8／0.5／1／6 | 0.8／0.4／0.75／7 | 1.2／0.6／1.5／8 | 1.2／0.5／1.08／9 |
| `count`／`intervalSec`／`spreadDeg` | 1／0／0 | 6／0.15／40 | 1／0／36 | 10／0.12／120 |
| `trackDegPerSec` | 25 | 40 | 25 | 20 |
| `damage`／`widthM` | 60／1.2 | 12／0.9 | 14／1 | 14／1.1 |
| `speedMps`／`rangeM` | 0／1400 | 110／1100 | 0／500 | 120／1600 |
| 其他 | `sweepDegPerSec` 4.5 | `homingDegPerSec` 28 | `thrustMul` 0.55、`slowSec` 3 | `homingDegPerSec` 24 |

狙擊光束在 800 m 所需橫移為 62.8 m/s，落在 `04` §4.4 的可閃避範圍。凍結仍只降低推力，不是附魔。

**驗收**：不看名稱也能從行動方式分辨八種敵人；每種至少有一種不靠高階裝備的解法。
**測試**：V-03、V-11、V-12 全過；各敵人任一 sector 開啟後，由該側射線先命中核心；偽裝體在接近後會顯形，不會讓波次卡住（模擬 60 s）。

## A4. 節奏與關卡

**波次欄位**（皆選填，舊資料可不填）

| 欄位 | 型別／區間 | 預設 | 用途 |
|---|---|---|---|
| `waves[].remainingAtMost` | 整數 0–20 | 0 | `previous_wave_cleared` 改為前一波剩餘數 ≤ 此值即開始計時；含分裂子機，不含階段召喚 |
| `waves[].callout` | 1–30 字 | 無 | 出現時的 HUD 一行提示；缺少時沿用「敵群出現」 |
| `chainPar` | 整數 1–50 | 8 | A5 滿分所需最高連擊 |

`EnemyPort.anyAlive` 改為 `countAlive(ids): number`。V-13 增加：`remainingAtMost` 必須小於前一波總數，且只有 `previous_wave_cleared` 可填非 0。

**既有三關調整**：敵人總數、獎勵與 ID 不變，因此 `05` §5.8 的 1260／3、2460／9、4540／22 仍成立。

| 關卡 | 調整 |
|---|---|
| `mission_01` | 第 2 波 `remainingAtMost` 1、延遲 2；第 3 波 2、延遲 3；加入 A8 教學；`chainPar` 6 |
| `mission_02` | 第 2 波 2、延遲 3，其中 4 架子機改為 `neuroi_runner_s`；第 3 波 1、延遲 5；`chainPar` 10 |
| `mission_03` | 第 2 波 2、延遲 4；第 3 波 0、延遲 8；要塞加入 A6 階段；`chainPar` 10 |

**新目標 `survive`**：`objective.surviveSec`（整數 60–900，只有此類型必填）。任務時間達標且玩家存活即勝利；其餘敵機撤離、不給獎勵。V-13：`surviveSec ≤ timeLimitSec`，`convoy` 必為 null。

**新環境**：`storm_front`、`night_clear`。只改光照與顏色，不影響模擬。

**新關卡**：前置依序串接 `mission_03` → `04` → … → `08`，`miasmaZones` 皆空，`enemyHpMul` 皆 1。不綁定角色解鎖，除非解鎖工作另行指定。

| 欄位 | `mission_04` | `mission_05` | `mission_06` | `mission_07` | `mission_08` |
|---|---|---|---|---|---|
| 名稱 | 碎雲伏擊 | 長程壓制 | 凍港護航 | 分光迷陣 | 母體決戰 |
| 目標 | destroy_all | survive 210 s | protect_convoy | destroy_all | destroy_core（carrier） |
| 環境 | storm_front | sea_dusk | channel_overcast | night_clear | night_clear |
| 場地半徑 | 3500 | 3500 | 3500 | 3500 | 4000 |
| 玩家起點 | 0,700,500 | 0,900,0 | 0,500,300 | 0,900,500 | 0,1100,1500 |
| 時限 s | 540 | 240 | 660 | 720 | 900 |
| `enemyDamageMul` | 1 | 1 | 1 | 1.1 | 1.1 |
| 補給區（半徑 120、停留 6 s） | 0,500,1800；2 次 | 0,600,1200；2 次 | 0,300,1200；3 次 | 0,600,1800；3 次 | 0,700,2900；3 次 |
| `rankTimeSec` | 210／300／420 | 180／200／210 | 300／420／540 | 330／450／600 | 420／600／780 |
| `chainPar` | 10 | 14 | 12 | 12 | 12 |
| 通關獎勵 | 1700／5 | 1900／5 | 2200／6 | 2600／8 | 3600／12 |
| `bgmId` | `bgm.mission_01` | `bgm.mission_02` | `bgm.mission_02` | `bgm.mission_01` | `bgm.mission_03` |
| 全擊破收入（B、不含召喚與分裂子機） | 2710／11 | 3470／14 | 3550／12 | 4500／20 | 6000／27 |

`mission_06` 船團：4 艘、每艘 1500 HP、至少存活 2、中心 0,5,0、間距 150、速度 6、`vis.ally.convoy_ship`。

波次（`P≤n +d` 為前一波剩 n 架後 d 秒；`E t` 為任務時間；其餘為敵人×數量、隊形、中心、間距）：

| 關卡 | 波次 |
|---|---|
| 04 | ① start +3：drone×6 vee 0,700,−1300 間 40<br>② P≤2 +2：mimic×2 line 0,800,−1200 間 300，提示「雲層中有異常反應」<br>③ P≤1 +3：drone×6 line −900,700,−900 間 40；mimic×1 single 900,800,−900<br>④ P≤2 +4：fighter×1 single 0,900,−1500；mimic×2 line 0,900,−1300 間 300 |
| 05 | ① start +3：drone×6 vee 0,900,−1300 間 40<br>② E 35：lancer×2 line 0,1100,−1500 間 300，提示「遠方有狙擊反應」<br>③ E 70：drone×6 line 1200,900,0 間 40；rocket×1 single 0,900,1300<br>④ E 105：fighter×2 line −1300,1000,0 間 200<br>⑤ E 140：lancer×1 single 0,1200,−1500；rocket×2 line 0,900,−1200 間 200<br>⑥ E 175：drone×8 sphere 0,1000,1300 間 100；fighter×1 single 0,1000,−1300 |
| 06 | ① start +4：runner×8 line 0,500,−1600 間 60<br>② E 40：runner×6 line 1300,500,−400 間 60；bulwark×1 single 0,600,−1500，提示「右舷有另一群」<br>③ P≤2 +4：frost×1 single 0,700,−1500；drone×4 vee 400,600,−1400 間 40<br>④ P≤1 +5：bomber×1 single 0,900,−2000；runner×6 line −1300,500,−400 間 60 |
| 07 | ① start +4：lancer×2 line 0,1100,−1500 間 300；drone×4 vee 0,900,−1200 間 40<br>② P≤1 +3：splitter×1 single 0,1000,−1500<br>③ P≤2 +4：rocket×2 line 1200,900,−600 間 200；mimic×2 line −1200,900,−600 間 200<br>④ P≤1 +5：splitter×1 single 0,1000,−1600；bulwark×2 line 0,900,−1300 間 250 |
| 08 | ① start +5：drone×8 vee 0,1100,−900 間 40；rocket×1 single 0,1200,−1000<br>② P≤2 +4：frost×1 single 400,1200,−1300；lancer×2 line −400,1300,−1500 間 300<br>③ P≤0 +6：carrier×1 single 0,1500,−1600；drone×6 sphere 0,1500,−1400 間 120，提示「母體接近」 |

表中敵名省略 `neuroi_` 與尺寸後綴。簡報原創，80 字內，說明目標、主要威脅與一種對策。

**驗收**：每關開戰後不會有超過 12 s 沒有敵人（刻意延遲除外）；八關的主要對策不相同；新存檔可依序通關。
**測試**：`remainingAtMost` 邊界；`survive` 勝利與同一步戰敗仍以勝利優先；全部生成點在場地內；重算各關收入與上表相同。

## A5. 連擊、附加目標與評價

`mission` 持有計分狀態，`app` 包裝 `EnemyPort` 與 `DamagePort`，同步呼叫 `ScorePort`。**不可**訂閱事件來計分，因為事件在步驟 10 才送出。

`ScoreState = { chain, chainTimer, maxChain, points, damageTaken, kills, killedThreat, spawnedThreat, perfectEvades, lossCooldown }`，放在 `WorldState.score`；測試場景為 null。計時使用世界時間。

| 行為 | 連擊 | 分數（再乘倍率） |
|---|---|---|
| 命中外殼或核心 | 不增加；`chainTimer = max(chainTimer, 3)` | 0 |
| 外殼擊破 | +1 | 40 |
| 敵人擊破 | +1 | `threat × 100` |
| 完美閃避 | +1 | 60 |

- 任何增加都把 `chainTimer` 設為 6 s；歸零時連擊歸 0。
- 倍率為 `1 + min(chain, 20) × 0.05`。分數只供顯示，不影響資源。
- HP 受傷時連擊改為 `floor(chain / 2)`，1.5 s 內只減一次；完全被護盾擋下不影響。

**附加目標**：關卡選填 `bonusObjectives`，0–3 項，`{ type, value }`，只影響評價，不給裝備或額外資源。

| `type` | 達成條件 | `value` 區間 |
|---|---|---|
| `time_under` | 完成時間 ≤ value 秒 | 30–1800 |
| `hp_above` | 結束時 HP 比例 ≥ value | 0.1–1 |
| `chain_at_least` | 最高連擊 ≥ value | 1–50 |
| `convoy_intact` | 沒有損失船隻；`value` 固定 1 | 1 |
| `perfect_evades` | 完美閃避 ≥ value | 1–30 |

| 關卡 | 附加目標 |
|---|---|
| 01 | `hp_above` 0.5、`chain_at_least` 5 |
| 02 | `convoy_intact`、`chain_at_least` 8 |
| 03 | `time_under` 480、`perfect_evades` 3 |
| 04 | `chain_at_least` 9、`hp_above` 0.5 |
| 05 | `perfect_evades` 4、`chain_at_least` 12 |
| 06 | `convoy_intact`、`time_under` 420 |
| 07 | `chain_at_least` 10、`time_under` 480 |
| 08 | `perfect_evades` 5、`hp_above` 0.4 |

**評價**（0–100）：

```text
time     = 40／30／18／8，依 rankTimeSec 的 s／a／b／其餘
           survive 改為 40 × killedThreat ÷ max(1, spawnedThreat)
chain    = 20 × min(1, maxChain ÷ chainPar)
survival = 25 × (1 − min(1, damageTaken ÷ hpMax))
bonus    = 15 × 達成數 ÷ 項目數；沒有附加目標時為 15
S ≥ 85、A ≥ 65、B ≥ 45，其餘 C；護衛任務損失船隻時最高 A
```

`rankMul*` 與結算公式不變。`MissionResult` 加 `performance: { time, chain, survival, bonus, total, points, maxChain, bonusResults: boolean[] }`。係數放 `tuning.score`。存檔的 `bestRank` 欄位不變，舊紀錄保留。

HUD：畫面右側中段顯示連擊數、倍率與剩餘時間條；連擊每滿 5 播 `sfx.ui.chain`。附加目標在暫停畫面顯示進度，結算列出四項得分。

事件：`score:chainChanged { chain, mul, reason: 'gain'｜'hit_taken'｜'timeout' }`。

**驗收**：無傷且保持攻勢的玩家，比單純拖時間高至少一級；評價原因在結算畫面看得懂。
**測試**：評價邊界 85／65／45；`hpMax`、威脅總值與項目數為 0 時不出現 NaN；護盾完全格擋不斷連；同一步連續命中只減半一次。`05` 原本只看時間的評價測試須依新規則改寫，並在回報中列出。

## A6. 王關階段

敵人加選填 `phases`，最多 4 項，依序進入，不可逆：

| 欄位 | 型別／區間 | 說明 |
|---|---|---|
| `id` | snake_case | 事件用 |
| `label` | 1–12 字 | HUD 顯示 |
| `coreStage` | 0｜1 | 對應第一核心或真核 |
| `coreHpBelow` | 0–1 | `lowestHp ÷ 最大值` ≤ 此值時進入 |
| `staggerSec` | 0–8 | 中止目前攻擊並禁止攻擊 |
| `restoreShell` | boolean | 外殼全滿復原 |
| `attackCooldownMul`／`turnRateMul`／`plateRegenDelayMul` | 0.3–3 | 該階段倍率 |
| `summon` | null 或 `{ enemyId, count 1–8, formation, spacingM }` | 以本體為中心生成；`parentId` 指向本體，**不給獎勵、不計入 `spawnedThreat`** |

| 敵人 | 階段 |
|---|---|
| 要塞 | 「外殼重組」：0、≤0.66、停頓 3 s、復原外殼、冷卻 ×0.85、召喚 drone×2 sphere 間 110 |
| 要塞 | 「核心過熱」：0、≤0.33、停頓 2 s、不復原、冷卻 ×0.65、迴轉 ×2、外殼再生延遲 ×1.6、不召喚 |
| 母體 | 「護衛展開」：0、≤0.5、停頓 3 s、復原、冷卻 ×0.85、召喚 drone×3 sphere 間 100 |
| 母體 | 「真核甦醒」：1、≤1、停頓 4 s、不另復原（真核切換已復原）、冷卻 ×0.8、迴轉 ×1.5、召喚 runner×2 line 間 80 |
| 母體 | 「最後反撲」：1、≤0.4、停頓 2 s、不復原、冷卻 ×0.6、迴轉 ×2、外殼再生延遲 ×1.8、不召喚 |

未列倍率為 1。要塞另加攻擊 `rocket_ring_xl`，發射口 0,−40,0，權重 2，`enableWhenCoreHpBelow` 0.33。

- 一次傷害跨過多個門檻時，只套用最後一個階段；不設傷害上限，讓高威力攻擊保有價值。
- 核心歸零優先於階段。`EnemyState.phaseIndex` 初始 −1，每步在外殼更新前判定一次；進入時不清除已射出的光彈。
- 只有進入階段的敵人存活時，召喚才生成。
- 事件：`enemy:phaseChanged { actorId, enemyId, phaseId, index, total }`。HUD 顯示階段名稱 1.5 s，王的核心條畫出門檻刻度。

**驗收**：不看說明也能感覺到三段節奏；進入階段後有明確的喘息窗口。
**測試**：每階段只進一次；核心再生不會倒退；跨門檻只召喚一次；同一步致死不召喚；V-11 檢查 `phases` 的敵人必有核心、同一 `coreStage` 內門檻遞減、`coreStage = 1` 時必有 `trueCore`、`summon.enemyId` 存在。

## A7. 難度

`tuning.difficulty` 四組；設定頁選擇，出擊時固定。

| 值 | 名稱 | 敵人 HP | 敵人傷害 | 預警時間 | 攻擊權杖 | 補給倍率 |
|---|---|---|---|---|---|---|
| `relaxed` | 輕鬆 | 0.75 | 0.5 | 1.3 | 3 | 0.8 |
| `normal` | 標準 | 1 | 1 | 1 | 4 | 1 |
| `hard` | 困難 | 1.2 | 1.35 | 0.85 | 5 | 1.2 |
| `ace` | 王牌 | 1.35 | 1.7 | 0.7 | 6 | 1.4 |

- HP 與傷害和關卡倍率相乘。預警只縮放 `telegraphSec`，下限 0.35 s；`chargeSec`、追瞄速度不變，因此可閃避性約束仍成立。
- 補給倍率只乘在成功時的 `supply_gain`，之後再取整；殘骸不變。核心命中、解鎖與關卡開放和難度無關。
- 船團固定使用關卡傷害倍率，不乘難度傷害。
- `settings.difficulty`：預設 `normal`。舊存檔缺欄位時在 Schema 驗證前補值，不列為修復，也不因此提升 `saveVersion`；若解鎖工作已提升版本，沿用其遷移流程。
- `MissionResult.difficulty` 供結算顯示。

**測試**：四種難度的 V-12 與 P-08；舊存檔載入無損；標準難度的模擬結果與未加入難度前相同。

## A8. 情境教學

關卡選填 `tutorial`：`[{ id, text, touchText, padText, trigger, completeOn, timeoutSec }]`，文字 ≤ 28 字。純 UI 狀態機在 `src/app/tutorial.ts`，不暫停、不改模擬。只在該關 `clearCount = 0` 時出現，同時一則；設定頁可關閉（`settings.showTips`，預設 true，補值方式同難度）。

`trigger`：`start`、`previous_done`、`core_enemy`、`core_exposed`、`low_ammo`。`completeOn`：`moved`、`fired_hit`、`locked`、`evaded`、`shield_blocked`、`plate_broken`、`core_hit`、`resupplied`。

`mission_01` 依序：移動 → 命中敵人 → 鎖定 → 閃避 → 以護盾擋下攻擊 → 出現帶核心敵人時「集中打同一面外殼」→ 核心露出時「核心露出，攻擊紅光」→ 彈匣用盡時提示補給區。每則逾時 14 s，自動跳到下一則。

**驗收**：鍵鼠、手把、觸控顯示對應操作；教學文字不蓋住準星與觸控鈕。
**測試**：純狀態機的完成、逾時、裝置切換與重玩不顯示。

## A9. 之後

**L1 僚機協同**（建議下一批優先）

- 出擊前從已解鎖且非出戰角色中選一名，使用其預設配裝；存檔加 `wingmanId: string｜null`。
- 新 L3 模組 `wingman`，更新 V-14 分層；以 `EnemyPort.raycast` 判定，不使用玩家彈丸池。
- 位置在玩家右後方 25 m，速度上限為玩家極速 × 1.05；離玩家 400 m 以上先歸隊。不會死亡：HP 歸零後撤離 25 s 再回來。
- 三種命令循環：集中（玩家鎖定目標）、掩護（最近玩家的敵人）、歸隊（不射擊）。鍵盤 G、手把 L3 長按 0.4 s、觸控一顆 22 px 半徑按鈕。
- 每 1.6 s 一次 0.5 s 連射，命中率 55%，實際 DPS 固定為玩家基準武器的 25%；不能打掉核心最後 5%，擊破權留給玩家。
- 事件 `wingman:orderChanged`、`wingman:retreated`、`wingman:returned`。不加對白。
- 驗收：開與關僚機的通關時間差在 10–20%；僚機射擊不推進玩家連擊。

**L2 夾擊**：`tuning.ai.pincer`。同時有 3 架以上 `swarm` 時，權杖優先給與玩家夾角差 ≥ 90° 的敵人；同一秒內開始的攻擊不超過 2。

**L3 新目標**：`intercept`（敵人越過 Z 線達 N 架即失敗）、`hold_zone`（在半徑內累計停留，敵人進入時暫停累計）。

**L4 配樂**：Web Audio 排程器，4 小節循環、五聲音階、低音／琶音／打擊三軌；依「平靜、交戰、王關階段」切換音軌音量，每關只換調性、速度與種子。不用任何既有旋律。

**L5 戰績**：每關最佳分數、連擊與附加目標完成標記；需存檔遷移。

---

# B. 美術

## B0. 風格與預算

方向：**清晰剪影的低多邊形航空插畫**。大塊平面色、少量發光線、敵我明暗相反：我方明亮帶暖色，敵方近黑帶紅光。不使用寫實貼圖。

原創界線：

- 魔女全部穿本作自訂的長袖連身飛行服、長褲、護膝與頭部裝備；不畫獸耳、尾巴、官方髮型、制服或徽章。
- 角色以體型、頭部裝備、背負設備與配色區分，不重現官方配色。
- 飛行腳與武器只取功能外形（機鼻、翼片、槍管長度），不畫國籍標誌、編號、字樣或真實塗裝。
- 護盾與施法陣沿用本作的六角與刻度圖形，不加文字或符號。

| 指標 | high | medium | low | 觸控（medium 上限） |
|---|---|---|---|---|
| Draw calls（P95） | 180 | 140 | 90 | 110 |
| 三角形 | 220k | 140k | 70k | 90k |
| 粒子 | 5000 | 2000 | 800 | 1200 |
| DPR 上限 | 2 | 1.5 | 1 | 1.5；low 為 1 |
| 雲面片 | 240 | 144 | 48 | 80 |
| 雲層同畫素重疊目標 | 6 | 5 | 3 | 3 |
| 畫面時間 P95 | 16.7 ms | 16.7 ms | 16.7 ms | 22 ms，最低 30 fps |
| 程式化貼圖 | 共 ≤ 4 MB GPU | 同左 | 256² 以下 | 256² 以下 |

- 不用陰影貼圖，不用 EffectComposer。發光用加法混色面片。色調映射用 `ACESFilmicToneMapping`、輸出 sRGB；光束、HUD 標記與核心設 `toneMapped = false`。
- **自動降級**：SORTIE 中 3 s 平均畫面時間大於 20 ms（觸控 28 ms）時，依序關閉雲層一半、海面細節、敵人次要裝飾、DPR 降 0.25；每次間隔 5 s，不自動升回。只改呈現，不改設定值。
- 首次載入仍 ≤ 5 MB gzip；本案新增 JS 目標 ≤ 80 KB gzip。

## B1. 架構

```text
data/visuals.json ＋ schemas/visuals.schema.json    只含外觀，不進模擬
src/assets/procedural/
  geometry.ts    合併、頂點色、倒角稜柱、六角面、包圍盒檢查
  textures.ts    以 DataTexture 產生可平鋪六角紋與雜訊；不用 DOM canvas
  materials.ts   共用材質與釋放
  witch.ts  striker.ts  weapon.ts  neuroi.ts  ship.ts
src/render/
  environment.ts  天空、海面、雲、光照
  witchView.ts    關節動作與掛點
  shatter.ts      實例化碎片與擊破殘影
src/vfx/tracers.ts、ribbon.ts、flash.ts
```

- `AssetLibrary.fill` 順序：外部 `source` → `visuals.json` 配方 → 原佔位物。熱替換、失敗回退與釋放規則不變。
- 工廠輸入只有配方與畫質，輸出 `THREE.Group`；相同輸入產生相同頂點資料，隨機使用 `core/rng`。
- 每個節點最多一個共用頂點色材質與一個發光材質。使用 `BufferGeometryUtils.mergeGeometries` 合併同關節零件。共用材質由 `materials.ts` 計數釋放，`disposeObject` 不得提前釋放。
- 模型缺少具名關節時（例如替換成 GLB），動作系統直接略過。
- V-04 擴充：`visualId` 屬於角色、飛行腳、武器、敵人的 mesh，都必須恰有一份配方；V-17 也掃描此檔。

`visuals.json` 頂層：`schemaVersion, environments, characters, strikers, weapons, enemies, quality`。除 `environments` 外皆以 `assetId` 對應 `assets.json`。顏色為 `#rrggbb`，長度為 0.01–200 m。

## B2. 魔女

玩家鏡頭在後上方約 6 m，優先做**背面、腿部與飛行腳**，臉部只做面罩與簡單面部平面。

### 幾何

| 關節 | 組成 | 三角形上限 |
|---|---|---|
| `torso` | 6 邊錐台胸部＋腰部楔形＋肩環；兩色分片 | 420 |
| `head` | 低面數球＋臉部平面＋護目鏡 | 420 |
| `headgear` | 依配方 11 種 | 360 |
| `armL`、`armR` | 上臂、前臂 6 邊錐台＋護腕＋簡化手套 | 各 240 |
| `legL`、`legR` | 大腿短錐台，接入飛行腳環 | 各 180 |
| `pack` | 依配方 11 種 | 480 |
| `ribbon` | 兩條 6 節窄布條，代表安全繫帶 | 120 |
| `aura` | 頭側兩片菱形光翼，只在施法、護盾或 Boost 時出現 | 32 |

單人不含裝備 ≤ 2700 面、≤ 11 draw；含飛行腳與武器 ≤ 6000 面、≤ 22 draw。原點、尺寸與碰撞不變；總高 1.5–1.7 m。

### 角色配方

| 角色 | 高度倍率／肩寬 m | 頭部裝備 | 背負設備 | 主色／輔色／點色 | 待機習慣 |
|---|---|---|---|---|---|
| 宮藤 | 0.96／0.38 | `round_cap` 圓頂短帽 | `twin_canister` 雙圓筒 | #F2A65A／#3C4A5C／#7FE3D0 | 雙手略向前張開 |
| 坂本 | 1.04／0.42 | `crest_helm` 低中脊頭盔 | `optic_mast` 單根光學桅 | #3F7F73／#D9D3C0／#FFB347 | 身體最平穩 |
| 莉涅特 | 0.99／0.39 | `soft_hood` 圓錐軟兜帽 | `long_case` 縱向長盒 | #8A6FB0／#E9E2D0／#F6D365 | 槍身略下垂、緩慢校準 |
| 米娜 | 1.04／0.41 | `visor_band` 橫向護目帶 | `antenna_ring` 半圓天線 | #2F6F9F／#E7E1D3／#F28C8C | 每 4 s 緩慢環視 |
| 巴克霍隆 | 1.03／0.47 | `slit_helm` 方正窄縫頭盔 | `load_frame` 寬肩承重架 | #8C4A3A／#C9C2B2／#FFD166 | 雙肘外張、起伏小 |
| 哈特曼 | 0.95／0.37 | `goggles_up` 高位護目鏡 | `vane_cluster` 四片渦輪葉 | #5BA3C7／#2F3640／#F7F06D | 身體放鬆、滾轉幅度大 |
| 夏莉 | 1.06／0.42 | `aero_helm` 水滴頭盔 | `twin_booster` 後掠雙管 | #D9534F／#F0E6D2／#4ECDC4 | 前傾 8° |
| 露琪尼 | 0.92／0.35 | `short_fin` 單側短鰭帽 | `prism` 菱形聚光器 | #59A96A／#F4EBD9／#FF7F50 | 雙腿交錯擺動快 |
| 佩琳 | 0.98／0.37 | `flat_cap` 斜頂平帽 | `coil` 三環線圈 | #B5838D／#F7F3E8／#C8F169 | 手臂收攏 |
| 桑妮亞 | 0.94／0.35 | `muff_band` 大型耳罩 | `rack` 六孔方形架 | #5C5470／#CFC8E0／#9BF6FF | 緩慢上下漂浮 |
| 艾拉 | 1.00／0.38 | `half_hood` 不對稱半兜帽 | `dial` 偏心圓盤 | #A7C957／#3A4F41／#FFC8DD | 每 5 s 小幅側傾 |

剪影檢查：在 160 px 高的純黑後視圖中，11 名角色兩兩至少在頭部、背部或肩寬其中兩處不同。

### 動作

全部依 `WorldState` 計算，以指數平滑混合，不進模擬。

| 狀態 | 姿勢參數 | 時間常數 |
|---|---|---|
| 巡航 | 身體沿用現有 −75°；0.8 Hz、±0.05 m 漂浮；腿 ±4° | 0.18 s |
| 轉向 | 依橫向速度滾轉 ≤ 32°，頭反向補正 40% | 0.12 s |
| Boost | 手臂後收 35°、腿併攏至 2°、繫帶拉直 | 0.12 s |
| 急停 | 身體抬起 28°、腿前擺 18° | 0.10 s |
| 閃避 | 沿閃避方向一圈 360° 滾轉，配合實際閃避時間 | 0 |
| 射擊 | 肩與武器後退 0.03–0.10 m，依後座力；0.09 s 回位 | — |
| 換彈 | 左手到彈匣再回槍，依 `reloadTimer` 比例 | — |
| 近戰 | 右肩 −80° → +70°，依 `swingTimer`；真烈風斬只提供掛點，不改其規則 | — |
| 護盾 | 左臂前伸 65°、掌心朝前 | 0.10 s |
| 施法 | 雙臂外張 30°，光翼 0 → 1 | 0.15 s |
| 失速／戰敗 | 四肢放鬆，緩慢翻滾；戰敗淡出並出現撤離光點 | 0.30 s |

`reduceFlashes` 不關閉動作，但閃避滾轉只作用於角色，不帶動鏡頭。

LOD：玩家固定 LOD0。整備庫或日後僚機在 40 m 外使用 LOD1（≤ 900 面、無手指與布條），150 m 外使用 LOD2（≤ 180 面、1 draw）。

## B3. 飛行腳與武器

### 飛行腳

每腳由前段錐體、主筒、膝環、短翼、尾鰭、進氣口、尾端光環組成；主體合併 1 draw，兩組光葉共 1 draw。每腳 ≤ 650 面。掛在 `legL`／`legR`，前段朝腳尖。

| 系列 | 剪影 | 底色／嵌線 |
|---|---|---|
| 扶桑 | 細長圓筒、圓鼻、寬短翼 | #C7CCB8／#6E8F72 |
| 卡爾斯蘭 | 窄六角筒、尖鼻、方翼 | #8D96A3／#D2B04C |
| 不列顛尼亞 | 橢圓短翼、收腰主筒 | #A9967C／#557A95 |
| 利比里昂 | 粗筒、腹部進氣盒 | #B8BDC2／#C96F4A |
| 羅馬涅 | 長鼻、後掠翼片 | #9CAF88／#E0C097 |
| 高盧 | 小筒徑、梯形翼片 | #9DB4C0／#F1C0B9 |
| 奧羅希亞 | 大前環、短胖機身 | #A3A3A3／#7A9E9F |

| 階層變化 | 內容 |
|---|---|
| tier 1 | 單尾鰭、1 條嵌線 |
| tier 2 | 主筒長 +6%、雙散熱片 |
| tier 3 | 主筒長 +10%、雙尾鰭、2 條嵌線 |
| tier 4 | 反向配置：光葉在膝側、主翼後移、前方小翼 |

例外：Fw 系列筒徑 +18%、環形進氣口；P-51H 翼長 +8%、主筒 −6%；G55S 腹側加一條長盒，不附武裝功能；I-225 雙側進氣盒。階層變化只代表機型，不是稀有度，畫面不得以等級色外框呈現。

光葉為三片半透明弧面；巡航 6 rev/s、Boost 11 rev/s、失速 0。Boost 時尾端光錐 0.8 → 2.4 m。升級不改剪影，只有推力改裝讓尾光亮度每級 +4%。

### 武器

同類共用工廠，單把 ≤ 700 面、1–2 draw。槍口位置仍取遊戲資料。

| 類型 | 組成 | 個別差異 |
|---|---|---|
| 機槍 | 機匣、冷卻套、槍管、準星、槍托、供彈件 | 九九式：上方圓鼓；MG42：長孔套＋側彈鏈；MG131：粗短套；M1919：方機匣＋彈鏈盒；BAR：下彈匣；Bren：上弧形彈匣 |
| 衝鋒槍 | 短機匣、短管 | MP40：直彈匣＋折疊框托；Suomi：下圓鼓＋木托 |
| 手槍 | 滑套、握把 | M1911：短方輪廓 |
| 機砲 | 大機匣、粗管、雙握把 | MG151：長管、側彈盒 |
| 反戰車 | 長管、制退器、肩托 | 博伊斯：上彈匣、T 形制退器；L-39：更長槍管、前滑橇架 |
| 火箭 | 環形筒束、肩架 | 九孔筒束，不畫真實標示 |
| 近戰 | 錐形刃、護手、握柄 | 扶桑刀：弧 5°；烈風丸：弧 7°、中央光槽；軍刺：直細刃、碗形護手 |

武器底色 #30363D、金屬 #747E87、握把 #6C5548；魔力彈時槍管環線變為 `accent`。過熱以槍管漸層與熱氣面片表示，不只變紅。

## B4. 異形軍

### 材質

| 名稱 | 色 |
|---|---|
| 主殼 | #0B0B10 |
| 斜面 | #171720 |
| 六角接縫 | #2B2A38 |
| 紅色發光區 | #FF2A2A，高光 #FFB3A0 |
| 裂紋 | #FF7A3C |
| 再生 | #F2F4FF，透明度 0.45 |

- `textures.ts` 產生 256² 可平鋪 RGBA：RG 為六角接縫法線近似、B 為接縫遮罩、A 為稀疏發光遮罩。盒投影 UV，一格約 2.5 m，不隨大小拉伸。
- 三種共用材質：正常、破裂、再生。狀態切換換材質，不為每片複製。邊線烘入材質，移除每片 `LineSegments`。
- 發光強度：巡航 0.45；TELEGRAPH 0.7；CHARGE 以 4 Hz 平滑脈動至 1.3；ACTIVE 1.6。`reduceFlashes` 時改為單向增強。
- `sense` 且未標記的核心不得由光效洩漏位置；普通隱藏核心也不顯示內部紅光。

### 造型

工廠在每片 `plate` 的盒內建立倒角稜柱，至少覆蓋其前、側、上投影面積 85%，外凸裝飾不超過盒 3% 或 0.4 m。這是為了讓看起來會打中的地方確實有碰撞。

| 敵人 | 原創外形 | 動作 | LOD0 上限 |
|---|---|---|---|
| 稜片子機 | 不等邊菱形薄片，尾端缺角 | 沿前向緩慢自轉 ±10° | 220 面、1 draw |
| 雙稜迎擊體 | 前後兩個錯位斜楔，中間窄縫 | 發射時縫隙亮度增加 | 700、5 |
| 層艙轟炸體 | 三層階梯長翼，中央凹槽 | 腹面分段亮起 | 1800、9 |
| 四象巢體 | 四個不規則厚楔拼成中空菱柱 | 階段轉換時四片向外錯位 ≤ 0.4 m | 4200、14 |
| 投彈疾行體 | 前寬後窄雙尾片 | 投彈時腹線亮起 | 260、1 |
| 長稜狙擊體 | 兩根錯開 1 m 的長稜晶 | 蓄能時紅點由尾端移到前端 | 620、5 |
| 盾冠護衛體 | 前方破角六邊大板、後方小楔體 | 大板裂紋由中心擴散 | 800、5 |
| 箭束齊射體 | 上下兩片五角板，邊緣六個凹孔 | 發射孔依序亮起 | 760、5 |
| 雲隱擬體 | 左右不對稱彎月片 | 雲團 0.6 s 散開後顯形 | 700、5 |
| 凍息環體 | 上下半環夾一枚斜晶 | 吐息前環內出現淡青粒子流 | 1600、8 |
| 分光巢片 | 前後兩組三尖扇片 | 分裂前裂線展開 | 1500、7 |
| 真核母體 | 左右兩座偏心階梯巢，前端單尖 | 真核階段外形不變、紅線路徑改變 | 4800、16 |

子機與疾行體使用 `InstancedMesh`，每實例帶發光值；其他用一般 mesh。距離超過 700 m：large 以下 LOD1（面數 35%、無小型裝飾）；超過 1400 m：LOD2（12%、六角接縫關閉）。要塞只降裝飾，不降輪廓。

### 破壞

- CRACKED：裂紋由最近命中點擴散 0.4 s。
- BROKEN：平面碎成 8／16／28／44 片（依體型）；碎片為原創非等邊五角薄片，重力 4 m/s²、壽命 0.9–1.6 s。
- 擊破時 `EnemyLayer` 保留純視覺殘影：small 0.45 s、medium 0.8 s、large 1.4 s、fortress 2.2 s。外殼分離 → 白色晶片 → 一圈薄光環；殘影沒有碰撞。
- 碎片共用一個 `InstancedMesh`，high／medium／low 上限 320／200／80，觸控 120。滿了取代最舊。

## B5. 環境

### 色票

| 環境 | 天頂／地平／海深／海淺 | 日光色與強度 | 半球光 | 霧 起／迄 m | 雲亮／雲暗 |
|---|---|---|---|---|---|
| `channel_day` | #3F7FB8／#CFE6F2／#123E5A／#3E8C9B | #FFF0CF 2.0 | 1.35 | 2500／10500 | #FFFFFF／#AFC5D5 |
| `channel_overcast` | #66727D／#B9C2C6／#26363F／#526A70 | #DDE5EA 0.8 | 1.65 | 1500／8000 | #D7DDE0／#7F8A92 |
| `sea_dusk` | #28304F／#F2A36B／#18233D／#75556A | #FFB06B 2.1 | 1.05 | 2200／10000 | #FFD0A3／#665A75 |
| `storm_front` | #26323E／#7D8F94／#14252B／#36545A | #B9D1DB 0.7 | 1.45 | 1000／6500 | #9CA9AD／#45535C |
| `night_clear` | #080E20／#304865／#07131F／#1C3C4C | #B8CCFF 0.7 | 0.85 | 1800／9000 | #7587A0／#28354B |

敵人在夜間另有 #7F96C8、0.45 的輪廓方向光；玩家與敵人不得暗到只能靠 HUD 辨識。

### 天空、海面、雲

- **天空**：隨相機移動的反向球 24×12，1 draw；三段漸層、日月光盤、夜間 180 顆固定星點。`depthWrite = false`。
- **海面**：以相機為中心的 24 km 平面，每 64 m 對齊世界格，1 draw，移除 `GridHelper`。片元著色器用兩層反向捲動雜訊算法線，加菲涅耳、日光反射與稀疏浪沫。low 只用一層雜訊、沒有反射亮點。物理海面仍是 Y = 0，不做頂點起伏。
- **雲**：實例化柔邊面片，每團 5–7 片，高度 700–1800 m；1 draw。距相機小於 180 m 線性淡出，避免遮住準星。雲底用雲暗色。遊戲判定不受雲影響。
- **速度感**：Boost 時 20／12／0 條細風線（high／medium／low），只在畫面外側 35%；reduceFlashes 時為 0。海面 80 m 以下保留 24 個水花粒子。

### 船與補給區

- 船隻在 12×10×80 m 判定盒內做一般貨船：尖艏船體、低矮駕駛台、三段貨艙、桅杆與兩座起重架；不使用國籍標誌。每艘 ≤ 900 面、1 draw。甲板 #B9A98C、船身 #485B66、水線 #8C5046。
- 每船一片 18×90 m 航跡，1 個實例化 draw。HP < 50% 時一處灰煙；沉沒時 5 s 內側傾 18°、下沉 14 m 後移除。
- 補給區改為三枚環形浮標、每個 180 面，加上淡青色垂直光柱；停留進度由環的填滿比例表示。用盡後變灰且停止旋轉。

## B6. 特效

| 特效 | 組成與參數 | medium／觸控上限 |
|---|---|---|
| 我方彈道 | 相機對齊細長面；普通 #FFE6A3、API #FFB05A、魔力 #79E6FF；長度 6–14 m | 400 實例，1 draw |
| 槍口 | 兩片交叉三角焰，0.045 s；低閃光時亮度 ×0.4 | 8 |
| 護盾 | 19 格六角面＋外框；命中格 0.18 s 亮起，向鄰格衰減 | 2 draw |
| 護盾破碎 | 19 格依法線飛散，0.8 s | 19 實例 |
| 光束 | 白粉色芯 20%＋紅色外殼；兩層各池化；邊緣慢速雜訊 | 32 組 |
| 光束警示 | 一條細線＋每 60 m 小箭頭；CHARGE 沿線收束 | 32 |
| 光彈 | 紅外稜晶＋白芯，低速自轉；火箭加尾錐 | 300，2 draw |
| 凍結吐息 | 空心錐＋淡青短線；不畫雪花符號 | 2 draw |
| 尾跡 | 雙側 32 節帶狀網格；Boost 寬 0.18 m、巡航 0.08 m | 1 draw |
| 命中 | 外殼火花 5、貫穿 9、核心 12；跳彈沿反射方向 | 共用粒子 |
| 完美閃避 | 兩片半透明角色輪廓，0.22 s | 2 |

鏡頭震動：外殼擊破 0.05°、medium 0.12°、large 0.22°、fortress 0.35°；HP 受傷 0.18°。以 18 Hz 低通雜訊、0.18 s 衰減，總量上限 0.45°，不平移鏡頭；reduceFlashes 時關閉。準星仍指向真實方向。

## B7. HUD、整備庫與標題

共用語言：左上切角 8 px 的深藍半透明板、1 px 細線、點色短槓；避免整片霓虹與大量光暈。

| Token | 值 |
|---|---|
| 背景／面板／浮起 | #0A141D／#122331E6／#1B3344 |
| 文字／次要 | #F3F5EF／#AFC0C8 |
| 我方／警告／危險／成功 | #72D6D0／#F3B557／#FF6B62／#9FD77F |
| 線／焦點 | #45616E／#FFE28A |
| 字級 | 觸控 12／14／18／24；桌面 13／15／20／30 px |
| 間距 | 4、8、12、16、24 px |

- HUD 左下為 HP、MP、護盾、固有魔法；右下為武器；中下僅有危急狀態；右中為連擊；上方為任務與王血條。
- HP 用實心分段條、MP 用斜切條、護盾用六格，因此不靠顏色也可分辨。數值保留。
- 準星依散佈放大 6–22 px；鎖定框為四個角；預瞄點為中空圓；補給點為上下括弧。
- 觸控鈕保留現有命中圈與位置。圖示用 Canvas 線條，文字移至下方；小於 24 px 半徑只顯示文字。
- 所有標記避開安全區與觸控鈕。812×375、932×430、1280×720、1920×1080 必須無重疊。
- 標題與整備庫使用 CSS 漸層、內嵌 SVG 六角線與雲層輪廓，不載入圖片。標題按鈕改為主操作色，不再用棕色。
- 任務卡增加環境色帶、目標圖示與威脅長條；角色卡用該角色三色與頭部裝備線稿。擁有、可購買、鎖定仍保留文字。
- 轉場 160 ms；`prefers-reduced-motion` 或 reduceFlashes 時設為 0。

### B7 更新：扁平現代風格與科技樹

- 設計變數（色彩、間距、圓角、字級）定義在 `index.html` 的 `:root`；HUD 對應值在 `src/ui/hud/theme.ts`。取代上述切角樣式。字型只用系統堆疊。
- 飛行腳科技樹（配裝與研發頁）先選國家，欄依類別群組（`STRIKER_GROUPS`，`src/hangar/tree.ts`），列依 tier 並標年份；側欄列出完整性能並與裝備中機型比較。
- 資料沒有航程與可靠性欄位：側欄以 Boost 耗魔、魔力門檻、回魔需求代替航程，可靠性取自 `jetEngine` 故障率。

## B8. 驗收與測試

自動：

- 每個配方可在 Node 產生幾何，沒有 NaN、空索引或未釋放資源；面數與 draw 估計符合上限。
- 11 名角色配方兩兩不同；所有出貨飛行腳、武器、敵人都有對應配方。
- 敵人外形的投影覆蓋率 ≥ 85%，外凸限制成立。
- 同種子輸出位置緩衝一致；外部 GLB 成功與失敗仍符合既有熱替換測試。
- 連續開關出擊 20 次，`renderer.info.memory` 回到基準；所有實例緩衝被釋放。
- `SceneView.stats()` 回傳 calls、triangles、points、DPR、降級階段，只供開發工具使用。

人工：

1. 後視純黑剪影能分辨角色；敵人在 800 m 內能由輪廓分類。
2. 八關各錄一段 30 s，確認警示、紅色敵彈與我方彈道不互混。
3. 降低閃光時沒有震動、頓挫、高頻明滅或全螢幕閃白。
4. 在實體 iPhone 與 Android 各測第 6、8 關 5 分鐘。無法取得裝置時標示「未驗證」，不得以瀏覽器模擬代替。
5. 檢視全部角色與機體，確認沒有官方服裝、標誌、塗裝或魔法陣特徵。

## B9. 美術之後再做

1. 整備庫 3D 預覽：獨立小畫布，最高 30 fps，可換角色、飛行腳與武器；離開整備庫即釋放。
2. 近景海浪頂點起伏、雲層陰影、船隻爆損分件。
3. 每名角色的開場與結算姿勢；不得模仿動畫場面。
4. 高畫質選用 bloom；觸控不啟用。

---

# C. 實作批次

## C1. 順序與衝突

**先等角色解鎖／護盾／真烈風斬工作結束，且 `npm run check` 全過，再開始第一批。該工作會碰 `types.ts`、`simulation.ts`、`main.ts`、存檔、HUD 與近戰。**

採序列執行：**批次一遊戲性 → 審查與基準檢查 → 批次二美術**。兩批都需要接線 `main.ts`、`scene.ts` 與 `hud.ts`，不建議平行。每批開始前先存下 `git status` 與檢查結果，不得覆蓋既有未提交變更。

若一定要平行，先只並行以下不重疊的檔案，接線留到最後由單一工作完成：

- 遊戲性：`data/missions.json`、`enemies.json`、`enemy_attacks.json`、`src/enemy`、`src/mission`。
- 美術：`data/visuals.json`、`src/assets/procedural`、尚未接入的 `src/render/environment.ts`。

## C2. 批次一：遊戲性（Sonnet，effort high，約 40 回合）

| 步驟 | 內容 | 估計回合 |
|---|---|---|
| G1 | 事件來源、命中回饋純狀態、HUD、音效、頓挫 | 8 |
| G2 | 來襲提示、完美閃避 | 5 |
| G3 | 新敵人、攻擊、佔位素材 | 5 |
| G4 | 波次、`survive`、五關資料與既有三關調整 | 6 |
| G5 | 計分、附加目標、難度、舊存檔補值 | 8 |
| G6 | 王關階段 | 4 |
| G7 | 教學、文件同步、完整檢查 | 4 |

**檔案範圍**

- 資料與 Schema：`missions`、`enemies`、`enemy_attacks`、`tuning`、`assets`、`save`（僅 Schema）。
- 模擬：`src/core`、`src/enemy`、`src/mission`、`src/app`、`src/magic`、`src/combat/damage.ts`、`src/flight`（僅閃避重置與海面標記）、`src/save`、`src/data/crossCheck.ts`。
- 呈現：`src/ui/hud`、`src/audio`、`src/ui/screens/hangarScreen.ts`、`labels.ts`、`src/main.ts`；`src/render/scene.ts` 只加威脅資料、世界座標投影與新環境的暫用色。
- `scripts/lib/requiredAssets.ts`、相關測試，以及 `01`、`02`、`04`、`05` 對應段落。

新敵人先用現有外殼佔位渲染，不在本批做模型。`data/characters.json`、`weapons.json` 與真烈風斬流程不改。

**完成條件**

- A1–A7 全部可玩，八關可由新存檔依序開啟；`npm run check` 通過。
- 新增 `tests/unit/feedback.test.ts`、`score.test.ts`、`bossPhase.test.ts`、`difficulty.test.ts`、`tutorial.test.ts`，並更新關卡、存檔、決定性與資料驗證測試。
- 以固定種子、標準難度模擬每一關的波次流程，不會卡關；勝敗可用測試輸入觸發。
- 瀏覽器確認第 1、5、8 關的桌面與 812×375 觸控畫面，主控台沒有錯誤。
- 回報列出因評價規則改變而改寫的測試，不得直接刪除。

回合不足時依序延後 A8、附加目標的暫停畫面進度、傷害數字文字標籤。不得延後測試、存檔相容或 `reduceFlashes`。

## C3. 批次二：美術（Sonnet，effort high，約 40 回合）

| 步驟 | 內容 | 估計回合 |
|---|---|---|
| R1 | 配方、Schema、工廠、共用材質、素材庫接線與釋放測試 | 6 |
| R2 | 魔女、關節動作與 11 份配方 | 8 |
| R3 | 飛行腳與武器 | 6 |
| R4 | 十二種敵人、六角材質、破壞殘影 | 7 |
| R5 | 五種環境、船、補給區 | 5 |
| R6 | 特效、鏡頭震動、自動降級 | 4 |
| R7 | HUD、整備庫與標題視覺、文件與完整檢查 | 4 |

**檔案範圍**

- 新增：`data/visuals.json`、`schemas/visuals.schema.json`、`src/assets/procedural/*`、`src/render/environment.ts`、`witchView.ts`、`shatter.ts`、`src/vfx` 新檔。
- 修改：`src/assets/library.ts`、`src/render/*`、`src/vfx/*`、`src/ui/hud/*`、`hangar.css`、`index.html` 的樣式、`titleScreen.ts`、`hangarScreen.ts`（只加外觀標記）、`src/main.ts`（只接呈現）。
- 資料載入：`src/data/bundled.ts`、`registry.ts`、`schemaCheck.ts`、`crossCheck.ts`，以及 `core/types.ts` 的外觀型別。
- `01` 的目錄、素材與預算；`04` 將佔位的靛色裝甲改為本案黑色外殼，不改碰撞與數值。

不得修改 `src/enemy`、`src/mission`、`src/combat`、`src/flight`、`src/magic`、`src/save`，也不得改任何傷害或碰撞資料。

**完成條件**

- 所有出貨角色、飛行腳、武器與敵人都不再以膠囊、單錐或單方盒顯示；B8 自動測試與 `npm run check` 通過。
- 沒有新增圖片、模型、字型、聲音檔或執行期相依套件。
- 固定視角比較第 1、6、8 關與整備庫的前後截圖；檢查日景、夜景、手機尺寸與降低閃光。
- 第 8 關最大敵量時，回報實測 draw calls、面數、P95 畫面時間與裝置。無實機資料必須註明。
- 素材熱替換仍能覆蓋程式化外觀，離開出擊後資源完整釋放。

回合不足時依序延後標題背景、船隻細節、特殊待機動作。不得延後玩家後視剪影、敵人外形、海空、資源釋放或手機降級。

## C4. 每批結束

1. 實作 agent 執行完整檢查與畫面驗收。
2. 派 `code-reviewer` 審查；批次一重點為決定性、存檔與數值，批次二重點為資源釋放、手機效能與原創性。
3. 修正後重跑檢查，由主 session 整合。未驗證項目照實列出。
4. 第二批通過後，再決定是否開始 L1 僚機；不要塞進前兩批。

## C5. 批次二實作備註

為避免外觀貼近原作，實作與 B 章有下列刻意差異：
- 飛行腳為掛在小腿外側的推進艙（露出腿部，分段推力環），不是包住腿部的螺旋槳機體。
- 敵人外殼為石板青、三角切面發光紋與琥珀色接縫，取代黑殼與六角紋；碰撞不變。
- 多管火箭為 3×2 方盒發射器。

延後：敵人 LOD 與 InstancedMesh、護盾命中格擴散、裂紋由命中點擴散、彈種彈道色與熱氣面片、光束芯殼與警示箭頭、尾跡帶、完美閃避殘影、水花、任務卡與角色卡線稿、真烈風斬掛點、`01`／`04` 文件同步。
