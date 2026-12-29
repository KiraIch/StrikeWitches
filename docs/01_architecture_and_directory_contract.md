# 01. 系統總架構與目錄契約

> 本文件定義目錄、模組邊界、事件、執行順序、素材熱替換與存檔。
> 數值與公式的權威出處是 `02`；遊戲資料 Schema 是 `03`；敵人與關卡 Schema 是 `04`；驗證與里程碑是 `05`。
> 同一項定義只在一處維護；其他文件引用章節編號。若文件間出現矛盾，以上述權威出處為準。

## 1.1 閱讀規則

- 「必須」「不得」為強制要求。`[設計假設]` 是需求未指定、由本規劃直接決定的事項，實作時照做，不需再詢問。`[考據待確認]` 是原著細節尚未核對的事項，不影響實作。
- 資料欄位用 `camelCase`，ID 用 `snake_case`，事件用 `domain:verbPhrase`。
- 下游不得新增 Schema 以外的欄位。確有需要時，先改規劃書與 Schema，再改資料。

### 原著紅線的技術落實

| 紅線 | 落實方式 |
|---|---|
| 禁止稀有度、詞綴、元素附魔 | 所有 Schema 設 `additionalProperties: false`，沒有 `rarity`、`affix`、`element` 欄位；`strikers.tier` 只是科技樹階層。徹甲燃燒彈只有穿甲與過熱修正，沒有燃燒持續傷害 |
| 裝備槽位鎖定 | 出擊配裝只有 `strikerId`、`mainWeaponId`＋`dualWield`、`secondaryWeaponId`（§1.8） |
| 重量影響機動 | `02` §2.4 以總質量計算極速、加速度與迴轉率 |
| 魔力門檻與角色掛鉤 | `02` §2.6 以角色 `mpMax`、`mpRegenPerSec` 計算魔力負載率 `L` |
| 邏輯不得寫死角色 | 程式碼不得出現任何角色、機型、武器、敵人或關卡 ID；能力依 `ability.type` 與 `tags` 分派（檢查規則見 `05` V-15） |

角色戰敗一律以「失去戰力、撤退」呈現，不做血腥或肢體傷害表現 `[設計假設]`。不重製官方美術、台詞與音樂。

## 1.2 技術棧與全域慣例 `[設計假設]`

| 項目 | 決定 |
|---|---|
| 語言與建置 | TypeScript 5.x（`strict`）、Vite 6.x、npm；提交 `package-lock.json` |
| 3D | Three.js `0.170.0`（鎖定精確版本）、`WebGLRenderer`（WebGL2） |
| 畫布 | 兩張重疊的 `<canvas>`：`#world`（Three.js）與 `#hud`（Canvas 2D）。整備庫與選單使用 HTML DOM |
| 測試 | Vitest 2.x（單元與整合）、Playwright 1.x（冒煙）、Ajv 8.x（JSON Schema 2020-12） |
| 資料格式 | JSON，UTF-8，不使用 TOML（避免維護兩套解析器） |
| 支援平台 | 桌面版 Chrome、Edge、Firefox、Safari 的最新兩個主要版本；行動版 iOS Safari 與 Android Chrome 的最新兩個主要版本（橫向遊玩） |
| 座標系 | 右手系，Y 向上，機體前向為 −Z，右為 +X；1 單位＝1 公尺 |
| 單位 | 公尺、秒、公斤、牛頓、度；資料檔角度為 deg，載入後才轉為 rad |
| 模擬步頻 | 固定 60 Hz（`sim.fixedHz`），渲染以前後兩個模擬狀態內插 |
| 姿態 | 四元數；不得以歐拉角保存模擬姿態 |
| 亂數 | 模擬層只用帶種子的 PRNG；禁止呼叫 `Math.random` |

世界速度採實際空速的 0.4 倍，讓交戰距離維持在 300–1500 m。HUD 顯示值＝`v × flight.displayKmhPerMps`；例如 60 m/s 顯示為 540 km/h。

### 行動裝置與部署 `[設計假設]`

- 以橫向為主，直向只顯示轉向提示；觸控規格見 `02` §2.3。
- 觸控實作在 `src/input`（純狀態與版面在 `input/touch.ts`），輸出與其他裝置相同的 `InputSnapshot`。`ui` 只讀取版面與按壓狀態來繪製。
- `vite.config.ts` 使用相對 `base: './'`，建置結果可放在任何子路徑（例如 GitHub Pages 的專案頁）。

### 效能預算

以 1920×1080、中等畫質、內建顯示晶片等級筆電為基準：

| 指標 | 上限 |
|---|---|
| 畫面時間 | P95 ≤ 16.7 ms；其中模擬 ≤ 4 ms、渲染提交 ≤ 6 ms |
| Draw calls | 200 |
| 同時存在的我方彈丸／敵方光彈／光束 | 400／300／32（皆用物件池） |
| 粒子 | 5000 |
| 首次載入（不含替換素材） | 5 MB（gzip 後） |

物件池滿時：我方與敵方彈丸回收最舊的一筆；光束不得回收，改為拒絕該次攻擊並在開發模式記錄警告。

## 1.3 資料夾結構

```text
/
├─ index.html
├─ package.json / package-lock.json / tsconfig.json / vite.config.ts
├─ docs/                       本規劃書
├─ public/
│  └─ assets/                  可替換素材；models/ sprites/ audio/ weapons/ 等
├─ data/                       所有遊戲資料（唯一來源）
│  ├─ version.json             { "contentVersion": "0.1.0" }
│  ├─ tuning.json              全域常數，見 02 附錄 A
│  ├─ characters.json  strikers.json  weapons.json  ammo_types.json  upgrades.json
│  ├─ enemies.json  enemy_attacks.json  missions.json
│  └─ assets.json              素材清單，見 §1.7
├─ schemas/                    每個資料檔一份 *.schema.json，另含 save.schema.json
├─ src/
│  ├─ main.ts                  組裝根（composition root），唯一可建立所有模組的檔案
│  ├─ core/                    eventBus、clock、rng、math、pool、ports、types
│  ├─ data/                    載入、Schema 驗證、交叉檢查、唯讀 registry
│  ├─ stats/                   衍生數值純函式（02 的全部公式）
│  ├─ input/                   鍵鼠、手把與觸控 → InputSnapshot
│  ├─ flight/                  飛行狀態機與運動積分
│  ├─ magic/                   MP 帳本、護盾、枯竭
│  ├─ ability/                 固有魔法 handler，以 ability.type 註冊
│  ├─ combat/                  射擊、熱量、後座、彈丸、近戰、命中與傷害
│  ├─ enemy/                   敵人生成、AI、外殼與核心、光束攻擊
│  ├─ mission/                 波次、目標、船團、補給區、結算
│  ├─ hangar/                  研發、購買、改裝、配裝驗證、面板計算、任務出擊限定（sortieRules.ts）
│  ├─ save/                    存檔讀寫、遷移、修復
│  ├─ render/                  Three.js 場景、相機、實體視圖；main.ts 只經 stage.ts 動態載入
│  ├─ vfx/                     魔法陣、光束、粒子、碎裂
│  ├─ audio/                   音效與音樂
│  ├─ assets/                  素材解析、佔位生成、熱替換
│  ├─ ui/                      hud/（Canvas 2D）、screens/（DOM）
│  └─ app/                     遊戲模式狀態機、固定步長迴圈
├─ tests/
│  ├─ unit/  integration/  smoke/
│  └─ fixtures/                characters.fixture.json 等，不進正式建置
└─ scripts/
   └─ validate-data            執行 05 §5.2 的資料檢查
```

## 1.4 模組職責與相依方向

| 層 | 模組 | 負責 | 不得負責 |
|---|---|---|---|
| L0 | `core` | 事件、時鐘、亂數、數學、物件池、port 介面、共用型別 | 任何遊戲規則 |
| L1 | `data` | 載入、驗證、凍結資料、以 ID 查詢 | 計算衍生值 |
| L1 | `input` | 產生每步一份的 `InputSnapshot` | 判斷動作是否合法 |
| L2 | `stats` | 由資料與配裝算出 `DerivedStats`；純函式 | 保存執行期狀態 |
| L3 | `flight` | 飛行狀態、速度、姿態、失速、場地邊界 | 直接改 MP 或 HP |
| L3 | `magic` | MP 的唯一寫入者；回魔、過載、護盾、枯竭 | 判斷命中 |
| L3 | `combat` | 射擊、近戰、碰撞查詢、傷害；HP 的唯一寫入者 | 決定敵人行為 |
| L3 | `ability` | 固有魔法的條件、計時與效果 | 用角色 ID 分支 |
| L3 | `enemy` | AI、攻擊階段、外殼與核心的狀態及再生 | 直接扣玩家 HP |
| L3 | `mission` | 波次、勝敗、補給區、船團、結算資料 | 寫入存檔 |
| L4 | `hangar` | 整備庫交易與配裝規則 | 自行重寫公式；必須呼叫 `stats` |
| L4 | `save` | 序列化、遷移、修復 | 決定獎勵 |
| L4 | `app` | 模式切換、執行順序、交易協調 | 遊戲數值 |
| L5 | `render` `vfx` `audio` `ui` `assets` | 讀取唯讀狀態、訂閱事件、呈現 | 修改模擬狀態 |

相依規則：

1. 只能 import 相同層以下的模組，且 **L3 模組之間不得互相 import**。L5 可讀 L0–L4 的型別與唯讀 selector。
2. L3 之間需要同步結果時，透過 `core/ports` 的介面，由 `main.ts` 注入：

| Port | 提供者 | 使用者 | 契約 |
|---|---|---|---|
| `MagicPort` | `magic` | `flight` `combat` `ability` | `trySpend(actorId, baseCost, reason) → boolean`：全額足夠才扣，扣除量為 `baseCost × K_mp`；`spendContinuous(actorId, basePerSec, dt, reason) → fraction`：回傳可支付比例 0–1；`canSpend(actorId, baseCost) → boolean`；`has(actorId, threshold) → boolean`：不乘 `K_mp` 的門檻判定；`recover(actorId)`：墜海後解除枯竭；`absorb(actorId, damage, toSource) → 未擋下的傷害`，`toSource` 為指向傷害來源的方向（02 §2.7） |
| `DamagePort` | `combat` | `enemy` `ability` `flight` | `applyToActor(targetId, damage, source)`（`source` 含來源 ID 與指向來源的方向）、`heal(targetId, amount)`、`areaHit(center, radius, damage, ap)` |
| `EnemyPort` | `enemy` | `combat` `ability` `mission` | 依部位查詢碰撞箱（`raycast`）、`applyPlateDamage`、`applyCoreDamage`、`cutBeams(center, arc, sec)`、`clearBolts(center, radius)`、`spawn(enemyId, transform)`、`aliveCount()` |
| `ModifierPort` | `ability` | `flight` `magic` `combat` | 查詢目前生效的倍率；無效果時一律回傳 1（加算項回傳 0） |
| `ActorQueryPort` | `app` | 全部 L3 | 唯讀查詢位置、速度、陣營、狀態 |

3. 事件用於通知「已經發生的事」，不得用來要求回傳值，也不得承載同一步內必要的計算結果。
4. `05` V-14 以 import 圖檢查循環相依與跨層引用。

## 1.5 狀態流與單步執行順序

```text
裝置輸入 ─→ InputSnapshot ─→ 模擬（固定 60 Hz）─→ WorldState（唯讀快照）─→ render / ui
資料檔 ─→ registry ─→ stats ─┘                      └→ EventBus ─→ vfx / audio / ui / app
```

每一模擬步必須依此順序執行：

1. 讀取 `InputSnapshot`；玩家為 STALL 或 DEFEATED 時，動作按鍵視為放開，但固有魔法鍵保留，讓施放被 `ability:rejected` 拒絕（不扣 MP）`[設計假設]`。
2. `mission`：到期的波次生成敵人。
3. `enemy`：AI 決策、敵人移動、攻擊階段計時。
4. `flight`：閃避判定與扣魔（`02` §2.5 扣除順序，先於固有魔法與護盾維持）`[設計假設]`；接著 `ability`：施放、計時、更新修正值。
5. `magic`：護盾開關、持續耗魔、回魔。
6. `flight`：其餘狀態轉移（含 Boost 扣魔）、姿態與位置。
7. `combat`：熱量與後座衰減、射擊與近戰、彈丸移動、命中與傷害；隨後 `enemy` 結算光束與光彈對玩家的命中（經 `DamagePort`）。
8. `enemy`：外殼與核心狀態轉移、再生、擊破處理。
9. `mission`：補給區、目標與時限判定。
10. 套用本步標記的生成與移除，再依序發送事件佇列。

單一畫面累積時間上限為 `sim.maxSubsteps ÷ sim.fixedHz` 秒，超過的部分捨棄。`bullet_time` 的時間縮放見 `02` §2.8。分頁失去焦點時自動暫停。

### 遊戲模式 `[設計假設]`

`BOOT → TITLE → HANGAR → BRIEFING → SORTIE ⇄ PAUSED → DEBRIEF → HANGAR`

`BOOT` 若遇資料驗證錯誤，停在錯誤畫面並列出檔名、JSON 路徑與規則編號，不得以預設值繼續。素材載入失敗不算資料錯誤，改用佔位物。

## 1.6 事件匯流排

`emit(type, payload)` 只排入佇列，於步驟 10 依先進先出送出。處理期間再發出的事件併入同一佇列；單步上限 2048 筆，超過時拋出開發錯誤。訂閱者拋出例外時，記錄後繼續送給其他訂閱者。UI 與 hangar 在非出擊模式發出的事件，於當前 microtask 結束時送出。

所有 payload 自動附加 `simTime`（s；非出擊時為 0）與 `seq`（遞增整數），下表不重複列出。

| 事件 | Payload | 發送者 | 主要訂閱者 |
|---|---|---|---|
| `game:modeChanged` | `from, to` | app | ui audio render |
| `input:deviceChanged` | `device: "kbm"｜"gamepad"｜"touch"` | input | ui |
| `flight:stateChanged` | `actorId, from, to` | flight | vfx audio ui |
| `flight:seaImpact` | `actorId, damage` | flight | vfx audio |
| `magic:shieldRaised` | `actorId` | magic | vfx audio |
| `magic:shieldLowered` | `actorId, reason: "released"｜"broken"｜"state"` | magic | vfx audio |
| `magic:shieldBlocked` | `actorId, position, damage, mpCost` | magic | vfx audio ui |
| `magic:shieldBroken` | `actorId, position` | magic | vfx audio ui |
| `magic:exhausted` | `actorId` | magic | vfx audio ui |
| `magic:recovered` | `actorId` | magic | ui audio |
| `ability:activated` | `actorId, abilityType, durationSec` | ability | vfx audio ui |
| `ability:ended` | `actorId, abilityType` | ability | vfx audio ui |
| `ability:rejected` | `actorId, reason: "mp"｜"cooldown"｜"state"｜"weapon"` | ability | ui audio |
| `weapon:fired` | `actorId, slot, hand: 0｜1, weaponId, ammoType, muzzle, direction` | combat | vfx audio |
| `weapon:reloadStarted` | `actorId, slot, durationSec` | combat | ui audio |
| `weapon:reloadFinished` | `actorId, slot` | combat | ui audio |
| `weapon:overheated` | `actorId, slot, hand` | combat | ui audio vfx |
| `weapon:cooledDown` | `actorId, slot, hand` | combat | ui |
| `weapon:ammoFallback` | `actorId, slot, reason: "mp"` | combat | ui |
| `melee:swung` | `actorId, weaponId, origin, direction` | combat | vfx audio |
| `melee:boltsCleared` | `actorId, center, count` | combat | vfx audio |
| `combat:actorDamaged` | `targetId, sourceId, amount, position` | combat | ui vfx audio mission |
| `combat:actorHealed` | `targetId, amount` | combat | ui vfx |
| `combat:actorDefeated` | `targetId, sourceId` | combat | mission ui audio |
| `enemy:spawned` | `actorId, enemyId` | enemy | render audio |
| `enemy:attackPhaseChanged` | `actorId, attackInstanceId, attackId, phase` | enemy | vfx audio ui |
| `enemy:plateHit` | `actorId, plateId, damage, efficiency, position` | enemy | vfx audio ui |
| `enemy:plateStateChanged` | `actorId, plateId, from, to` | enemy | vfx audio |
| `enemy:coreHit` | `actorId, damage, position` | enemy | vfx audio ui |
| `enemy:coreStateChanged` | `actorId, from, to` | enemy | vfx audio ui |
| `enemy:destroyed` | `actorId, enemyId, position` | enemy | mission vfx audio ui |
| `mission:started` | `missionId` | mission | ui audio |
| `mission:waveSpawned` | `missionId, waveId` | mission | ui audio |
| `mission:resupplied` | `actorId, usesLeft` | mission | combat ui audio |
| `mission:event` | `missionId, eventId, kind, state` | mission | ui audio |
| `mission:ended` | `missionId, success, reason, timeSec, rank, rewards, ammoUsed` | mission | app ui audio |
| `hangar:loadoutChanged` | `characterId, loadout, panel` | hangar | ui app |
| `hangar:transactionCompleted` | `kind: "unlock"｜"upgrade", targetId, cost` | hangar | app ui audio |
| `hangar:transactionRejected` | `kind, targetId, reason` | hangar | ui audio |
| `save:written` | `revision` | save | ui |
| `save:failed` | `reason` | save | ui |
| `asset:fallbackUsed` | `assetId, reason` | assets | ui（開發模式） |

高頻連續數值（位置、MP、熱量、後座偏移）不走事件，由 L5 每幀讀取 `WorldState`。`slot` 為 `"main"` 或 `"secondary"`。`mission:resupplied` 由 `combat` 訂閱後補滿彈藥，是唯一會改變模擬狀態的訂閱；它在下一步生效。

### 執行期狀態結構

| 結構 | 欄位 |
|---|---|
| `ActorState` | `actorId, kind("witch"｜"enemy"｜"convoy"), faction("ally"｜"neuroi"), defId, position, orientation, velocity, hp, hpMax` |
| `WitchState` | `ActorState ＋ flightState, flightTimer, evadeCooldown, mp, regenDelay, exhausted, shieldState("DOWN"｜"DEPLOYING"｜"UP"), shieldTimer, shieldLock, abilityActiveTimer, abilityCooldown, recoilPitchDeg, recoilYawDeg, lockTargetId, lunge, weapons.main, weapons.secondary, derived: DerivedStats` |
| `WeaponState` | `weaponId, ammoType, hands: [{ rounds, heat, overheated, fireCooldown, magCost }], reserveMags, reloadTimer, swingTimer, spentMagCost, loaded("ball"｜"api")` |
| `EnemyState` | `ActorState ＋ aiState, aiTimer, plates: [{ plateId, state, hp, timer }], core: { state, hp, lowestHp, sinceHitSec, markedUntil }｜null, attack: { instanceId, attackId, phase, timer, axis, targetId }｜null, attackCooldowns` |
| `InputSnapshot` | `move{x,y,z}, lookDelta{x,y}, boost, brake, evadePressed, firePrimary, fireSecondary, aim, shield, abilityPressed, reloadPressed, lockPressed, ammoSelect: "ball"｜"api"｜"magic"｜null, ammoCycle: -1｜0｜1（手把十字左右、觸控彈種鈕）, pausePressed` |

`DerivedStats` 的欄位見 `02` §2.2。

## 1.7 素材熱替換

遊戲資料只引用邏輯 ID（`visualId`、`sfxId`、`bgmId`），不得引用路徑。`data/assets.json` 將 ID 對應到佔位物與可選的正式素材。

- `source` 為 `null`：依 `placeholder` 以程式生成。
- `source` 有值：先顯示佔位物，載入成功後在同一節點替換；載入失敗保留佔位物並發送 `asset:fallbackUsed`。
- 替換只改變外觀。碰撞箱、槍口邏輯位置與傷害範圍一律來自遊戲資料，不讀模型網格。
- 模型慣例：glTF 2.0、公尺、Y 向上、前向 −Z。不符者用 `rotationDeg`、`scale` 修正。`anchors` 可含 `muzzle`、`grip`、`exhaust_l`、`exhaust_r`、`shield`；缺少時取佔位物外框的中心或前端。
- 開發模式監看 `data/assets.json` 與 `public/assets/`：變更後釋放舊的 geometry、material、texture，再載入新素材，不重啟模擬。
- `synth_tone` 佔位音由 Web Audio 振盪器產生：頻率＝220 ＋（ID 的 FNV-1a 32 位元雜湊 mod 24）× 20 Hz，長度 0.08 s，音量 0.3。

### Schema：`assets.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/assets.schema.json",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "items"],
  "properties": {
    "schemaVersion": {"const": 1},
    "items": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "kind", "placeholder", "source"],
        "properties": {
          "id": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"},
          "kind": {"type": "string", "enum": ["mesh", "sprite", "magic_circle", "particle", "beam", "sound", "music"]},
          "placeholder": {
            "type": "object",
            "additionalProperties": false,
            "required": ["primitive", "color", "sizeM"],
            "properties": {
              "primitive": {
                "type": "string",
                "enum": ["capsule", "cone", "box", "sphere", "icosahedron", "plane", "line", "hex_ring", "points", "synth_tone", "silence"]
              },
              "color": {"type": ["string", "null"], "pattern": "^#[0-9a-f]{6}$"},
              "sizeM": {
                "oneOf": [{"type": "null"}, {"type": "array", "items": {"type": "number", "minimum": 0.01, "maximum": 500}, "minItems": 3, "maxItems": 3}]
              }
            }
          },
          "source": {
            "oneOf": [
              {"type": "null"},
              {
                "type": "object",
                "additionalProperties": false,
                "required": ["url", "format", "scale", "rotationDeg", "anchors"],
                "properties": {
                  "url": {"type": "string", "pattern": "^[a-z0-9_./-]+$", "description": "相對於 public/assets/"},
                  "format": {"type": "string", "enum": ["glb", "png", "webp", "ktx2", "ogg", "mp3"]},
                  "scale": {"type": "number", "minimum": 0.001, "maximum": 1000, "default": 1},
                  "rotationDeg": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
                  "anchors": {
                    "type": "object",
                    "additionalProperties": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3}
                  }
                }
              }
            ],
            "default": null
          }
        }
      }
    }
  }
}
```

正式素材替換範例：

```json
{
  "id": "vis.weapon.mg42",
  "kind": "mesh",
  "placeholder": {"primitive": "box", "color": "#303438", "sizeM": [0.1, 0.15, 1.2]},
  "source": {
    "url": "weapons/mg42.glb",
    "format": "glb",
    "scale": 1,
    "rotationDeg": [0, 180, 0],
    "anchors": {"muzzle": [0, 0.05, -0.62], "grip": [0, -0.08, 0.2]}
  }
}
```

`[設計假設]` 替換實作：`src/assets/library.ts` 支援 `glb`、`png`、`webp`（視覺）與 `ogg`、`mp3`（聲音）；`ktx2` 尚未支援，視同載入失敗。開發模式的監看由 `vite.config.ts` 的插件送出 `sw:assets` 事件完成。

### 必備素材清單

以下項目必須存在於 `assets.json`，初始 `source` 全為 `null`：

| id | kind | primitive | color | sizeM |
|---|---|---|---|---|
| `vis.character.miyafuji_yoshika` | mesh | capsule | #e8e8f0 | 0.5×1.6×0.5 |
| `vis.character.sakamoto_mio` | mesh | capsule | #f4f4f4 | 0.5×1.6×0.5 |
| `vis.character.lynette_bishop` | mesh | capsule | #d8c8a8 | 0.5×1.6×0.5 |
| `vis.striker.a6m3a_zero22ko` | mesh | cone | #4a6a4a | 0.3×1×0.3 |
| `vis.striker.a6m5_zero52` | mesh | cone | #4a6a4a | 0.3×1×0.3 |
| `vis.striker.n1k2j_shidenkai` | mesh | cone | #4a6a4a | 0.3×1×0.3 |
| `vis.striker.j7w1_shinden` | mesh | cone | #4a6a4a | 0.3×1×0.3 |
| `vis.striker.bf109g2` | mesh | cone | #6a7078 | 0.3×1×0.3 |
| `vis.striker.bf109g6` | mesh | cone | #6a7078 | 0.3×1×0.3 |
| `vis.striker.bf109k4` | mesh | cone | #6a7078 | 0.3×1×0.3 |
| `vis.striker.fw190d9` | mesh | cone | #6a7078 | 0.3×1×0.3 |
| `vis.striker.spitfire_mk9` | mesh | cone | #7a6a4a | 0.3×1×0.3 |
| `vis.striker.spitfire_mk22` | mesh | cone | #7a6a4a | 0.3×1×0.3 |
| `vis.weapon.type99_2_2_kai` | mesh | box | #303438 | 0.12×0.16×1.4 |
| `vis.weapon.mg42` | mesh | box | #303438 | 0.1×0.15×1.2 |
| `vis.weapon.mg151_20` | mesh | box | #303438 | 0.16×0.2×1.8 |
| `vis.weapon.boys_at_rifle` | mesh | box | #303438 | 0.08×0.14×1.6 |
| `vis.weapon.lahti_l39` | mesh | box | #303438 | 0.12×0.2×2.2 |
| `vis.weapon.fuso_gunto` | mesh | box | #c8d0e0 | 0.04×0.04×0.9 |
| `vis.weapon.reppumaru` | mesh | box | #c8d0e0 | 0.04×0.04×1 |
| `vis.enemy.neuroi_drone_s` | mesh | box | #2b2650 | 4×1.5×4 |
| `vis.enemy.neuroi_fighter_m` | mesh | box | #2b2650 | 14×4×10 |
| `vis.enemy.neuroi_bomber_l` | mesh | box | #2b2650 | 60×12×24 |
| `vis.enemy.neuroi_fortress_xl` | mesh | box | #2b2650 | 80×80×80 |
| `vis.ally.convoy_ship` | mesh | box | #5a6470 | 12×10×80 |
| `vis.attack.beam_red` | beam | line | #ff2a2a | 1×1×1 |
| `vis.attack.bolt_red` | particle | sphere | #ff4a3a | 1×1×1 |
| `vis.fx.shield` | magic_circle | hex_ring | #7ad0ff | 5×5×0.1 |
| `vis.fx.cast_circle` | magic_circle | hex_ring | #9ad8ff | 4×4×0.1 |
| `vis.fx.core_glow` | particle | icosahedron | #ff3040 | 1×1×1 |
| `vis.fx.shatter` | particle | points | #ffffff | 1×1×1 |
| `vis.fx.muzzle` | particle | points | #ffe0a0 | 0.4×0.4×0.4 |
| `vis.fx.trail` | particle | points | #a0e0ff | 0.3×0.3×0.3 |
| `vis.fx.core_mark` | sprite | plane | #ff3040 | 1×1×1 |
| `sfx.weapon.type99_2_2_kai` | sound | synth_tone | null | null |
| `sfx.weapon.mg42` | sound | synth_tone | null | null |
| `sfx.weapon.mg151_20` | sound | synth_tone | null | null |
| `sfx.weapon.boys_at_rifle` | sound | synth_tone | null | null |
| `sfx.weapon.lahti_l39` | sound | synth_tone | null | null |
| `sfx.weapon.fuso_gunto` | sound | synth_tone | null | null |
| `sfx.weapon.reppumaru` | sound | synth_tone | null | null |
| `sfx.attack.beam` | sound | synth_tone | null | null |
| `sfx.attack.bolt` | sound | synth_tone | null | null |
| `sfx.fx.shield_raise` | sound | synth_tone | null | null |
| `sfx.fx.shield_hit` | sound | synth_tone | null | null |
| `sfx.fx.shield_break` | sound | synth_tone | null | null |
| `sfx.fx.core_destroyed` | sound | synth_tone | null | null |
| `sfx.fx.plate_break` | sound | synth_tone | null | null |
| `sfx.fx.overheat` | sound | synth_tone | null | null |
| `sfx.fx.exhausted` | sound | synth_tone | null | null |
| `ui.confirm` | sound | synth_tone | null | null |
| `ui.cancel` | sound | synth_tone | null | null |
| `bgm.mission_01` | music | silence | null | null |
| `bgm.mission_02` | music | silence | null | null |
| `bgm.mission_03` | music | silence | null | null |
| `bgm.hangar` | music | silence | null | null |

魔法陣為自行設計的六角環、放射線與同心圓向量圖，不臨摹官方圖樣。敵人的佔位外觀依各 `plates` 的 `offsetM` 與 `sizeM` 逐片生成，`vis.enemy.*` 的尺寸只供圖鑑與遠景使用。

## 1.8 存檔資料結構

只有兩種資源：`supplyPoints`（軍費／補給點數）與 `coreSalvage`（異形軍核心殘骸／戰術資料）。

### Schema：`save.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/save.schema.json",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "saveVersion", "contentVersion", "revision", "updatedAt", "resources", "unlocked", "upgradeLevels", "activeCharacterId", "loadouts", "missions",
    "settings"
  ],
  "properties": {
    "saveVersion": {"const": 2},
    "contentVersion": {"type": "string", "pattern": "^[0-9]+\\.[0-9]+\\.[0-9]+$", "description": "寫入時的資料檔版本"},
    "revision": {"type": "integer", "minimum": 0, "maximum": 2147483647, "default": 0, "description": "每次寫入 +1"},
    "updatedAt": {"type": "string", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$", "description": "ISO 8601 UTC"},
    "resources": {
      "type": "object",
      "additionalProperties": false,
      "required": ["supplyPoints", "coreSalvage"],
      "properties": {
        "supplyPoints": {"type": "integer", "minimum": 0, "maximum": 9999999, "default": 1000},
        "coreSalvage": {"type": "integer", "minimum": 0, "maximum": 99999, "default": 0}
      }
    },
    "unlocked": {
      "type": "object",
      "additionalProperties": false,
      "required": ["characterIds", "strikerIds", "weaponIds"],
      "properties": {
        "characterIds": {"type": "array", "items": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"}, "minItems": 1, "uniqueItems": true},
        "strikerIds": {"type": "array", "items": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"}, "minItems": 1, "uniqueItems": true},
        "weaponIds": {"type": "array", "items": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"}, "minItems": 1, "uniqueItems": true}
      }
    },
    "upgradeLevels": {
      "type": "object",
      "additionalProperties": false,
      "required": ["strikers", "weapons"],
      "properties": {
        "strikers": {
          "type": "object",
          "propertyNames": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "additionalProperties": {
            "type": "object",
            "additionalProperties": false,
            "required": ["engine_tuning", "wing_reinforcement", "magic_circuit", "output_amplifier"],
            "properties": {
              "engine_tuning": {"type": "integer", "minimum": 0, "maximum": 5, "default": 0},
              "wing_reinforcement": {"type": "integer", "minimum": 0, "maximum": 5, "default": 0},
              "magic_circuit": {"type": "integer", "minimum": 0, "maximum": 5, "default": 0},
              "output_amplifier": {"type": "integer", "minimum": 0, "maximum": 5, "default": 0}
            }
          }
        },
        "weapons": {
          "type": "object",
          "propertyNames": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "additionalProperties": {
            "type": "object",
            "additionalProperties": false,
            "required": ["ammo_conversion", "feed_system", "barrel_cooling"],
            "properties": {
              "ammo_conversion": {"type": "integer", "minimum": 0, "maximum": 2, "default": 0},
              "feed_system": {"type": "integer", "minimum": 0, "maximum": 5, "default": 0},
              "barrel_cooling": {"type": "integer", "minimum": 0, "maximum": 5, "default": 0}
            }
          }
        }
      }
    },
    "activeCharacterId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
    "loadouts": {
      "type": "object",
      "propertyNames": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
      "additionalProperties": {
        "type": "object",
        "additionalProperties": false,
        "required": ["strikerId", "mainWeaponId", "dualWield", "mainAmmoType", "secondaryWeaponId", "secondaryAmmoType"],
        "properties": {
          "strikerId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "mainWeaponId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "dualWield": {"type": "boolean", "default": false},
          "mainAmmoType": {"type": "string", "enum": ["ball", "api", "magic"], "default": "ball"},
          "secondaryWeaponId": {"type": ["string", "null"], "default": null},
          "secondaryAmmoType": {"type": ["string", "null"], "enum": ["ball", "api", "magic", null], "default": null}
        }
      }
    },
    "missions": {
      "type": "object",
      "propertyNames": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
      "additionalProperties": {
        "type": "object",
        "additionalProperties": false,
        "required": ["clearCount", "bestRank", "bestTimeSec"],
        "properties": {
          "clearCount": {"type": "integer", "minimum": 0, "maximum": 99999, "default": 0},
          "bestRank": {"type": ["string", "null"], "enum": ["S", "A", "B", "C", null], "default": null},
          "bestTimeSec": {"type": ["number", "null"], "minimum": 0, "default": null}
        }
      }
    },
    "settings": {
      "type": "object",
      "additionalProperties": false,
      "required": ["masterVolume", "bgmVolume", "sfxVolume", "mouseSensitivity", "invertY", "reduceFlashes", "holdToShield", "holdToAim", "quality"],
      "properties": {
        "masterVolume": {"type": "number", "minimum": 0, "maximum": 1, "default": 0.8},
        "bgmVolume": {"type": "number", "minimum": 0, "maximum": 1, "default": 0.7},
        "sfxVolume": {"type": "number", "minimum": 0, "maximum": 1, "default": 0.8},
        "mouseSensitivity": {"type": "number", "minimum": 0.1, "maximum": 5, "default": 1},
        "invertY": {"type": "boolean", "default": false},
        "reduceFlashes": {"type": "boolean", "default": false},
        "holdToShield": {"type": "boolean", "default": true},
        "holdToAim": {"type": "boolean", "default": false},
        "quality": {"type": "string", "enum": ["low", "medium", "high"], "default": "medium"}
      }
    }
  }
}
```

`issuedDefaultLoadout` 角色的預設配裝不計入 `unlocked`（見 `03` §3.2）。舊存檔載入時會自動取得新角色與其配裝，不需遷移，`saveVersion` 不變。新存檔的 `characterIds`、`loadouts` 只含開局可用的三名 502 成員，解鎖表見本文件末的增補 `[設計假設]`。

### 新存檔初始值

初始解鎖規則：`availability = "mvp"` 的角色，以及 `unlockCost` 兩項皆 0 且無前置條件的機型與武器。預設裝備為各國最基本的一級（見 `03` §3.2）`[設計假設]`。目前資料產生的新存檔必須等於下列內容（`updatedAt` 除外）：

```json
{
  "saveVersion": 2,
  "contentVersion": "0.1.0",
  "revision": 0,
  "updatedAt": "2026-01-01T00:00:00.000Z",
  "resources": {"supplyPoints": 1000, "coreSalvage": 0},
  "unlocked": {
    "characterIds": ["karibuchi_hikari", "kanno_naoe", "nikka_katajainen"],
    "strikerIds": ["nimrod", "cr32", "he51", "ki10_type95", "i16", "f2f", "s510", "fokker_d21"],
    "weaponIds": ["type99_2_2_kai", "boys_at_rifle", "fuso_gunto"]
  },
  "upgradeLevels": {
    "strikers": {
      "nimrod": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0},
      "cr32": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0},
      "he51": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0},
      "ki10_type95": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0},
      "i16": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0},
      "f2f": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0},
      "s510": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0},
      "fokker_d21": {"engine_tuning": 0, "wing_reinforcement": 0, "magic_circuit": 0, "output_amplifier": 0}
    },
    "weapons": {
      "type99_2_2_kai": {"ammo_conversion": 0, "feed_system": 0, "barrel_cooling": 0},
      "boys_at_rifle": {"ammo_conversion": 0, "feed_system": 0, "barrel_cooling": 0}
    }
  },
  "activeCharacterId": "karibuchi_hikari",
  "loadouts": {
    "karibuchi_hikari": {
      "strikerId": "ki10_type95",
      "mainWeaponId": "type99_2_2_kai",
      "dualWield": false,
      "mainAmmoType": "ball",
      "secondaryWeaponId": null,
      "secondaryAmmoType": null
    },
    "kanno_naoe": {
      "strikerId": "ki10_type95",
      "mainWeaponId": "type99_2_2_kai",
      "dualWield": false,
      "mainAmmoType": "ball",
      "secondaryWeaponId": null,
      "secondaryAmmoType": null
    },
    "nikka_katajainen": {
      "strikerId": "fokker_d21",
      "mainWeaponId": "type99_2_2_kai",
      "dualWield": false,
      "mainAmmoType": "ball",
      "secondaryWeaponId": null,
      "secondaryAmmoType": null
    }
  },
  "missions": {
    "mission_01": {"clearCount": 0, "bestRank": null, "bestTimeSec": null},
    "mission_02": {"clearCount": 0, "bestRank": null, "bestTimeSec": null},
    "mission_03": {"clearCount": 0, "bestRank": null, "bestTimeSec": null}
  },
  "settings": {
    "masterVolume": 0.8,
    "bgmVolume": 0.7,
    "sfxVolume": 0.8,
    "mouseSensitivity": 1,
    "invertY": false,
    "reduceFlashes": false,
    "holdToShield": true,
    "holdToAim": false,
    "quality": "medium"
  }
}
```

### 讀寫規則 `[設計假設]`

1. 使用 `localStorage` 的 `sw.save.a` 與 `sw.save.b` 兩個鍵交替寫入；每次 `revision + 1`，寫入 `revision` 較小或無效的一份。
2. 讀取時兩份都做 Schema 驗證，採用有效且 `revision` 較大者。任一份無效時，先把該份原文附加到 `sw.save.corrupt`，成功後才清空那一格（有效的一格不動），並提示玩家，不得無聲覆蓋；寫入前若發現某格在載入後損毀，同樣處理。兩份皆無效時，先依下述方式嘗試復原，沒有結果才建立新存檔。`[設計假設]` 讀取時，若兩格都沒有有效存檔，或沒有損毀的格且現有存檔零進度（資源為初始值，沒有任務紀錄、無盡紀錄、研發與改裝；設定與初始裝備的配裝不算進度），就從 `sw.save.corrupt` 復原可通過遷移與驗證、有進度且 `revision` 最大的一份，並提示玩家。現有存檔有任何進度時不動它。`sw.save.corrupt` 一律保留。
3. 寫入時機：任務結算、整備庫交易成功、配裝或設定變更後 1 秒（防抖）。出擊中不寫入。`[設計假設]` 寫入前若格內最大 `revision` 高於本分頁載入時（或上次寫入成功後）所見，視為其他分頁已更新，拒絕寫入；不以記憶體中存檔的 `revision` 判斷，因為復原的存檔可能遠高於格內。
4. 一次交易的扣款與解鎖必須在記憶體中同時完成，再寫入同一份 `revision`。寫入失敗時發送 `save:failed`，保留記憶體狀態並允許重試。
5. `saveVersion` 低於目前版本時，逐版執行純函式遷移；高於目前版本時拒絕載入並保留原檔。版本 1→2 `[設計假設]`：收回舊版免費贈送、現需研發的 `a6m3a_zero22ko` 與 `spitfire_mk9`，使用它們的配裝改回角色預設；改裝等級與資源不變。版本 2→3 退款以帳戶上限（9,999,999／99,999）為限，並在驗證前補上目前的免費初始飛行腳，避免清單變空而驗證失敗。
6. 語意修復：移除資料檔中不存在的 ID；改裝等級限制在該改裝的 `maxLevel` 內；配裝不合法時改用角色的 `defaultLoadout`，若其中裝備尚未解鎖則一併解鎖。每次修復都要記錄。
7. 近戰武器沒有 `upgradeLevels.weapons` 項目。新解鎖的機型或槍械立即建立全為 0 的等級紀錄。
8. `[設計假設]` 新存檔為 `missions.json` 的每個任務（含角色支線）建立紀錄。Phase 4 的舊存檔只有部分紀錄，讀取時靜默補上缺少的任務（不列為修復訊息），既有紀錄與不在資料中的紀錄都保留；`saveVersion` 維持 1。
9. `[設計假設]` 僅推重比不足（`E_TWR_TOO_LOW`）的配裝可以保存，修復時不改回預設。
10. `[設計假設]` 任一份的 `saveVersion` 較新、儲存空間不可用，或損毀原文無法移到 `sw.save.corrupt` 時，本次以記憶體資料遊玩且不寫入。多份損毀原文以換行串接保存。
11. `[設計假設]` 設定中的 `invertY` 作用於所有裝置的垂直視角；`holdToShield = false` 時鍵鼠與手把的護盾鍵改為切換。音量、畫質與降低閃光自 Phase 5 起在整備庫「設定」分頁調整 `[設計假設]`：畫質決定抗鋸齒、雲點數與粒子上限（800／2000／5000），觸控裝置的「高」以「中」執行。

## 增補：任務解鎖與存檔 `[設計假設]`

- `unlocked.characterIds` 由通關紀錄推導：`availability: mvp` 且 `requiresMissionId` 為空，或該任務 `clearCount > 0`（`src/hangar/roster.ts`）。存檔版本維持 1。
- 修復（1.8 規則 6）：移除未達條件的角色（回報一次），補上已達條件者（不回報）。未加入角色既有的配裝與改裝紀錄原樣保留。目前角色未解鎖時改用第一位可選角色。
- 加入關卡 `[設計假設]`（前期 502／孝美，後期 501）。先前存檔依通關紀錄重算。
- 角色支線（`sideStory: true`）不算加入條件：V-19 禁止角色、機型研發與奧義以支線為 `requiresMissionId`。registry 的 `missions` 只含主線與無盡模式，支線在 `sideMissions`；`mission(id)` 兩者都查得到。支線的 `restrictions` 只決定該次出擊，不改 `activeCharacterId`、`loadouts` 或解鎖清單。
- `loanOnly` 機型不在 registry 的 `strikers`（研發樹、購買、改裝與存檔解鎖都看不到），只在 `loanStrikers`；`striker(id)` 兩者都查得到。存檔的 `unlocked.strikerIds` 若含此類機型，修復時移除。

| 加入條件 | 成員 |
|---|---|
| 開局 | 雁淵光、管野直枝、尼卡 |
| `mission_01` | 下原定子、喬潔特、羅斯曼 |
| `mission_02` | 克魯平斯基、拉爾、波克雷什金 |
| `mission_03` | 雁淵孝美（508「浩瀚魔女」） |
| `mission_18` | 宮藤芳佳、坂本美緒、莉涅特 |
| `mission_22` | 米娜、巴克霍恩、哈特曼 |
| `mission_26` | 夏洛特、露琪尼、佩琳 |
| `mission_30` | 桑妮亞、艾拉 |
- 結算時 `Hangar.settle` 回傳本次新加入的角色 id，結算畫面列出名稱。
- 事件新增 `ultimate:charging { actorId }`、`ultimate:released { actorId, weaponId, origin, direction, rangeM, arcDeg }`。
- `src/combat/ultimate.ts` 只經 `EnemyPort.sweep` 傷害敵人；`Selection.ultimate` 表示本次出擊是否開放。

## 增補：批次一遊戲性（09 A1–A8）

- 新檔：`src/core/formation.ts`（`formationPoints`，供 `enemy` 召喚與 `mission` 共用）、`src/mission/score.ts`、`src/app/tutorial.ts`、`src/ui/hud/feedback.ts`、`src/audio/synth.ts`。
- 計分以 `ScorePort` 同步呼叫（`EnemyContext.score`、`createDamagePort` 的 `score`），不經事件。
- 事件：`enemy:plateHit` 加 `sourceId`、`kind`；`enemy:coreHit` 加 `sourceId`、`hidden`；`enemy:destroyed` 加 `sourceId`、`sizeClass`；`combat:actorDamaged` 加 `toSource`；新增 `enemy:phaseChanged`、`combat:perfectEvade`、`score:chainChanged`。
- `settings.difficulty`、`settings.showTips`、`settings.wingmen`（僚機同行，預設 `true`）：`saveVersion` 不變，讀檔時於 Schema 驗證前補預設值。
