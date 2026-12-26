# 04. 異形軍行為與戰役循環

> 本文件是敵人、敵方攻擊、關卡與資源循環的權威出處。傷害公式見 `02` §2.10。

## 4.0 原著依據與原創聲明

性質判定見 `07_neuroi_lore.md`（編號 `#n` 為該文件 §1 的項目）。只採用判定為 A（有作品對應的二手摘要）的性質；官方一手資料未能取得。

| 性質 | 依據 | 資料欄位 | 實作 Phase |
|---|---|---|---|
| 核心藏於體內、由外殼包覆；摧毀核心即擊破 | #2、#4 | `plates`、`core` | 2 |
| 核心被遮蔽，需偵測能力定位 | #3 | `core.detection`；角色能力 `core_mark` | 欄位 2；偵測 3 |
| 分裂以藏核心 | #8 | `traits.split` | 5 |
| 核心被破後復活／真核 | #5、#6 | `traits.trueCore` | 5 |
| 偽裝與擬態（冰山、雲、迷彩） | #25、#26 | `traits.disguise` | 5 |
| 核心的雲霧護盾 | #15 | `traits.cloudShield` | 5 |
| 瘴氣汙染區 | #16 | 關卡 `miasmaZones` | 5 |
| 火箭齊射、轟炸衝線、凍結吐息 | #10、#13、#12 | 攻擊與行為列舉（§4.4「後期攻擊類型」） | 5 |

以下是本作決定，不宣稱為原著設定：

- **紅色雷射光束**（警示線 → 蓄能 → 持續掃射）與光彈彈幕是使用者指定需求，予以保留。光束存在僅有 B 級來源（#9），**紅色在 `07` 查無可靠來源**。
- 外殼破損露核、外殼與核心的再生是使用者指定的遊戲機制；再生速率與上限是平衡數值。
- 所有數值、威脅值、體型分類（#20 查無來源）皆為 `[設計假設]`。
- 敵人名稱為本作自訂，造型為原創的多面體與方盒組合、靛色裝甲，不描摹任何官方個體。`id` 前綴只是內部代號。
- 未確認的性質（水弱點、子機、瘴氣防護方式、自爆衝撞等，#17、#22、#29、#11）不採用。

## 4.1 敵人資料

### Schema：`enemies.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/enemies.schema.json",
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
        "required": [
          "id", "displayName", "sizeClass", "threat", "behavior", "speedMps", "accelMps2", "turnRateDegPerSec", "preferredRangeM", "plates",
          "plateRegenDelaySec", "plateRegenSec", "core", "traits", "attacks", "rewards", "visualId"
        ],
        "properties": {
          "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "displayName": {"type": "string", "minLength": 1, "maxLength": 24},
          "sizeClass": {"type": "string", "enum": ["small", "medium", "large", "fortress"]},
          "threat": {"type": "integer", "minimum": 1, "maximum": 100, "default": 1, "description": "威脅值"},
          "behavior": {"type": "string", "enum": ["swarm", "strafe_pass", "bomber_run", "fortress"]},
          "speedMps": {"type": "number", "minimum": 0, "maximum": 150, "default": 60, "description": "m/s"},
          "accelMps2": {"type": "number", "minimum": 1, "maximum": 100, "default": 20, "description": "m/s²"},
          "turnRateDegPerSec": {"type": "number", "minimum": 1, "maximum": 180, "default": 60, "description": "deg/s"},
          "preferredRangeM": {"type": "number", "minimum": 50, "maximum": 1500, "default": 400, "description": "m"},
          "plates": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["id", "sector", "layer", "shape", "offsetM", "sizeM", "armorValue", "hp"],
              "properties": {
                "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
                "sector": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
                "layer": {"type": "integer", "minimum": 0, "maximum": 3, "default": 0, "description": "0 為最外層"},
                "shape": {"type": "string", "enum": ["box", "sphere"], "default": "box"},
                "offsetM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
                "sizeM": {"type": "array", "items": {"type": "number", "minimum": 0.01, "maximum": 500}, "minItems": 3, "maxItems": 3},
                "armorValue": {"type": "number", "minimum": 1, "maximum": 150, "default": 25, "description": "AV"},
                "hp": {"type": "number", "minimum": 1, "maximum": 10000, "default": 400, "description": "HP"}
              }
            },
            "minItems": 1,
            "maxItems": 24
          },
          "plateRegenDelaySec": {"type": "number", "minimum": 1, "maximum": 120, "default": 12, "description": "s，BROKEN 後開始再生前的等待"},
          "plateRegenSec": {"type": "number", "minimum": 1, "maximum": 60, "default": 6, "description": "s，0→滿 HP 所需時間"},
          "core": {"oneOf": [{"type": "null"}, {"$ref": "#/$defs/core"}]},
          "traits": {
            "type": "object",
            "additionalProperties": false,
            "description": "後期行為；null 表示沒有。Phase 2 只驗證，不執行",
            "required": ["split", "trueCore", "disguise", "cloudShield"],
            "properties": {
              "split": {
                "oneOf": [
                  {"type": "null"},
                  {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["childEnemyId", "count", "triggerCoreHpBelow"],
                    "properties": {
                      "childEnemyId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
                      "count": {"type": "integer", "minimum": 2, "maximum": 8, "default": 2},
                      "triggerCoreHpBelow": {"type": "number", "minimum": 0, "maximum": 1, "default": 0.5}
                    }
                  }
                ]
              },
              "trueCore": {"oneOf": [{"type": "null"}, {"$ref": "#/$defs/core"}]},
              "disguise": {
                "oneOf": [
                  {"type": "null"},
                  {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["kind", "revealRangeM"],
                    "properties": {
                      "kind": {"type": "string", "enum": ["iceberg", "cloud", "camouflage"]},
                      "revealRangeM": {"type": "number", "minimum": 50, "maximum": 2000, "default": 400}
                    }
                  }
                ]
              },
              "cloudShield": {
                "oneOf": [
                  {"type": "null"},
                  {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["hp", "armorValue", "regenDelaySec"],
                    "properties": {
                      "hp": {"type": "number", "minimum": 1, "maximum": 20000, "default": 1000},
                      "armorValue": {"type": "number", "minimum": 1, "maximum": 150, "default": 40},
                      "regenDelaySec": {"type": "number", "minimum": 1, "maximum": 120, "default": 20}
                    }
                  }
                ]
              }
            }
          },
          "attacks": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["attackId", "emitterOffsetM", "weight", "enableWhenCoreHpBelow"],
              "properties": {
                "attackId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
                "emitterOffsetM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
                "weight": {"type": "number", "minimum": 0.1, "maximum": 10, "default": 1, "description": "加權隨機"},
                "enableWhenCoreHpBelow": {"type": "number", "minimum": 0, "maximum": 1, "default": 1, "description": "核心 HP 比例≤此值才可用；無核心敵人填 1"}
              }
            },
            "minItems": 1,
            "maxItems": 6
          },
          "rewards": {
            "type": "object",
            "additionalProperties": false,
            "required": ["supplyPoints", "coreSalvage"],
            "properties": {
              "supplyPoints": {"type": "integer", "minimum": 0, "maximum": 99999, "default": 0},
              "coreSalvage": {"type": "integer", "minimum": 0, "maximum": 999, "default": 0}
            }
          },
          "visualId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"}
        }
      }
    }
  },
  "$defs": {
    "core": {
      "type": "object",
      "additionalProperties": false,
      "required": ["offsetM", "diameterM", "hp", "regenDelaySec", "regenPerSec", "regenCapRatio", "detection"],
      "properties": {
        "offsetM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
        "diameterM": {"type": "number", "minimum": 0.5, "maximum": 30, "default": 2, "description": "m"},
        "hp": {"type": "number", "minimum": 1, "maximum": 50000, "default": 600, "description": "HP"},
        "regenDelaySec": {"type": "number", "minimum": 1, "maximum": 60, "default": 4, "description": "s"},
        "regenPerSec": {"type": "number", "minimum": 0, "maximum": 1000, "default": 30, "description": "HP/s"},
        "regenCapRatio": {"type": "number", "minimum": 0, "maximum": 1, "default": 0.25, "description": "自歷史最低 HP 起可回復的上限，佔 hp 比例"},
        "detection": {"type": "string", "enum": ["exposure", "sense"], "default": "exposure", "description": "exposure：外殼打開即可看見；sense：露出仍不顯示，需偵測能力（Phase 3）"}
      }
    }
  }
}
```

`plates[].layer` 由外往內從 0 起算。同一 `sector` 是通往核心的一條路徑；同一 sector 內 `layer` 不得重複，且必須從 0 連續。所有偏移都以敵人本地座標表示，前向為 −Z。

### 完整資料

```json
{
  "schemaVersion": 1,
  "items": [
    {
      "id": "neuroi_drone_s",
      "displayName": "稜片子機",
      "sizeClass": "small",
      "threat": 1,
      "behavior": "swarm",
      "speedMps": 55,
      "accelMps2": 30,
      "turnRateDegPerSec": 90,
      "preferredRangeM": 300,
      "plates": [{"id": "hull", "sector": "sector_hull", "layer": 0, "shape": "box", "offsetM": [0, 0, 0], "sizeM": [4, 1.5, 4], "armorValue": 12, "hp": 120}],
      "plateRegenDelaySec": 30,
      "plateRegenSec": 30,
      "core": null,
      "traits": {"split": null, "trueCore": null, "disguise": null, "cloudShield": null},
      "attacks": [{"attackId": "bolt_burst_s", "emitterOffsetM": [0, 0, -2], "weight": 1, "enableWhenCoreHpBelow": 1}],
      "rewards": {"supplyPoints": 20, "coreSalvage": 0},
      "visualId": "vis.enemy.neuroi_drone_s"
    },
    {
      "id": "neuroi_fighter_m",
      "displayName": "雙稜迎擊體",
      "sizeClass": "medium",
      "threat": 6,
      "behavior": "strafe_pass",
      "speedMps": 62,
      "accelMps2": 25,
      "turnRateDegPerSec": 60,
      "preferredRangeM": 450,
      "plates": [
        {
          "id": "front",
          "sector": "sector_front",
          "layer": 0,
          "shape": "box",
          "offsetM": [0, 0, -2.5],
          "sizeM": [12, 4, 5],
          "armorValue": 25,
          "hp": 400
        },
        {"id": "rear", "sector": "sector_rear", "layer": 0, "shape": "box", "offsetM": [0, 0, 2.5], "sizeM": [12, 4, 5], "armorValue": 25, "hp": 400}
      ],
      "plateRegenDelaySec": 12,
      "plateRegenSec": 6,
      "core": {"offsetM": [0, 0, 0], "diameterM": 2, "hp": 600, "regenDelaySec": 4, "regenPerSec": 30, "regenCapRatio": 0.25, "detection": "exposure"},
      "traits": {"split": null, "trueCore": null, "disguise": null, "cloudShield": null},
      "attacks": [
        {"attackId": "beam_track_m", "emitterOffsetM": [0, 0, -5], "weight": 2, "enableWhenCoreHpBelow": 1},
        {"attackId": "bolt_burst_s", "emitterOffsetM": [0, 0, -5], "weight": 1, "enableWhenCoreHpBelow": 1}
      ],
      "rewards": {"supplyPoints": 120, "coreSalvage": 1},
      "visualId": "vis.enemy.neuroi_fighter_m"
    },
    {
      "id": "neuroi_bomber_l",
      "displayName": "層艙轟炸體",
      "sizeClass": "large",
      "threat": 20,
      "behavior": "bomber_run",
      "speedMps": 30,
      "accelMps2": 6,
      "turnRateDegPerSec": 12,
      "preferredRangeM": 600,
      "plates": [
        {
          "id": "dorsal_outer",
          "sector": "sector_dorsal",
          "layer": 0,
          "shape": "box",
          "offsetM": [0, 3, -5],
          "sizeM": [60, 6, 14],
          "armorValue": 32,
          "hp": 700
        },
        {
          "id": "dorsal_inner",
          "sector": "sector_dorsal",
          "layer": 1,
          "shape": "box",
          "offsetM": [0, 2, -4.5],
          "sizeM": [12, 4, 13],
          "armorValue": 25,
          "hp": 450
        },
        {
          "id": "ventral_outer",
          "sector": "sector_ventral",
          "layer": 0,
          "shape": "box",
          "offsetM": [0, -3, -5],
          "sizeM": [60, 6, 14],
          "armorValue": 32,
          "hp": 700
        },
        {
          "id": "ventral_inner",
          "sector": "sector_ventral",
          "layer": 1,
          "shape": "box",
          "offsetM": [0, -2, -4.5],
          "sizeM": [12, 4, 13],
          "armorValue": 25,
          "hp": 450
        },
        {
          "id": "tail_outer",
          "sector": "sector_tail",
          "layer": 0,
          "shape": "box",
          "offsetM": [0, 0, 7],
          "sizeM": [60, 12, 10],
          "armorValue": 32,
          "hp": 700
        },
        {
          "id": "tail_inner",
          "sector": "sector_tail",
          "layer": 1,
          "shape": "box",
          "offsetM": [0, 0, 4.5],
          "sizeM": [12, 8, 5],
          "armorValue": 25,
          "hp": 450
        }
      ],
      "plateRegenDelaySec": 10,
      "plateRegenSec": 6,
      "core": {"offsetM": [0, 0, 2], "diameterM": 4, "hp": 1800, "regenDelaySec": 4, "regenPerSec": 60, "regenCapRatio": 0.25, "detection": "exposure"},
      "traits": {"split": null, "trueCore": null, "disguise": null, "cloudShield": null},
      "attacks": [
        {"attackId": "beam_fan_l", "emitterOffsetM": [0, 0, -12], "weight": 2, "enableWhenCoreHpBelow": 1},
        {"attackId": "beam_track_m", "emitterOffsetM": [0, 6, 0], "weight": 2, "enableWhenCoreHpBelow": 1},
        {"attackId": "bolt_burst_s", "emitterOffsetM": [0, -6, 0], "weight": 1, "enableWhenCoreHpBelow": 1}
      ],
      "rewards": {"supplyPoints": 400, "coreSalvage": 3},
      "visualId": "vis.enemy.neuroi_bomber_l"
    },
    {
      "id": "neuroi_fortress_xl",
      "displayName": "四象巢體",
      "sizeClass": "fortress",
      "threat": 60,
      "behavior": "fortress",
      "speedMps": 8,
      "accelMps2": 2,
      "turnRateDegPerSec": 4,
      "preferredRangeM": 700,
      "plates": [
        {
          "id": "q1_outer",
          "sector": "sector_q1",
          "layer": 0,
          "shape": "box",
          "offsetM": [20, 20, 0],
          "sizeM": [40, 40, 80],
          "armorValue": 36,
          "hp": 1200
        },
        {
          "id": "q1_inner",
          "sector": "sector_q1",
          "layer": 1,
          "shape": "box",
          "offsetM": [8, 8, 0],
          "sizeM": [16, 16, 32],
          "armorValue": 28,
          "hp": 800
        },
        {
          "id": "q2_outer",
          "sector": "sector_q2",
          "layer": 0,
          "shape": "box",
          "offsetM": [-20, 20, 0],
          "sizeM": [40, 40, 80],
          "armorValue": 36,
          "hp": 1200
        },
        {
          "id": "q2_inner",
          "sector": "sector_q2",
          "layer": 1,
          "shape": "box",
          "offsetM": [-8, 8, 0],
          "sizeM": [16, 16, 32],
          "armorValue": 28,
          "hp": 800
        },
        {
          "id": "q3_outer",
          "sector": "sector_q3",
          "layer": 0,
          "shape": "box",
          "offsetM": [-20, -20, 0],
          "sizeM": [40, 40, 80],
          "armorValue": 36,
          "hp": 1200
        },
        {
          "id": "q3_inner",
          "sector": "sector_q3",
          "layer": 1,
          "shape": "box",
          "offsetM": [-8, -8, 0],
          "sizeM": [16, 16, 32],
          "armorValue": 28,
          "hp": 800
        },
        {
          "id": "q4_outer",
          "sector": "sector_q4",
          "layer": 0,
          "shape": "box",
          "offsetM": [20, -20, 0],
          "sizeM": [40, 40, 80],
          "armorValue": 36,
          "hp": 1200
        },
        {
          "id": "q4_inner",
          "sector": "sector_q4",
          "layer": 1,
          "shape": "box",
          "offsetM": [8, -8, 0],
          "sizeM": [16, 16, 32],
          "armorValue": 28,
          "hp": 800
        }
      ],
      "plateRegenDelaySec": 22,
      "plateRegenSec": 6,
      "core": {"offsetM": [0, 0, 0], "diameterM": 10, "hp": 3000, "regenDelaySec": 5, "regenPerSec": 80, "regenCapRatio": 0.15, "detection": "exposure"},
      "traits": {"split": null, "trueCore": null, "disguise": null, "cloudShield": null},
      "attacks": [
        {"attackId": "beam_grid_xl", "emitterOffsetM": [0, 0, -40], "weight": 2, "enableWhenCoreHpBelow": 1},
        {"attackId": "bolt_radial_xl", "emitterOffsetM": [0, 40, 0], "weight": 2, "enableWhenCoreHpBelow": 1},
        {"attackId": "beam_focus_xl", "emitterOffsetM": [0, 0, -40], "weight": 3, "enableWhenCoreHpBelow": 0.5}
      ],
      "rewards": {"supplyPoints": 1000, "coreSalvage": 8},
      "visualId": "vis.enemy.neuroi_fortress_xl"
    }
  ]
}
```

敵人摘要：

| id | 威脅 | 外殼（每 sector） | 核心 HP | 速度 m/s | 外殼再生 等待＋時間 | 核心再生 延遲／每秒／上限 | 補給／殘骸 |
|---|---|---|---|---|---|---|---|
| `neuroi_drone_s` | 1 | L0 AV12/120 × 1 | 無 | 55 | 30＋30 s | — | 20／0 |
| `neuroi_fighter_m` | 6 | L0 AV25/400 × 2 | 600 | 62 | 12＋6 s | 4 s／30／25% | 120／1 |
| `neuroi_bomber_l` | 20 | L0 AV32/700；L1 AV25/450 × 3 | 1800 | 30 | 10＋6 s | 4 s／60／25% | 400／3 |
| `neuroi_fortress_xl` | 60 | L0 AV36/1200；L1 AV28/800 × 4 | 3000 | 8 | 22＋6 s | 5 s／80／15% | 1000／8 |

稜片子機沒有核心 `[原創]`，所有外殼 BROKEN 即擊破。它是獨立的小型個體，不代表原著的子機設定。

## 4.2 外殼與核心

### 碰撞箱

- `plate`：依 `shape` 建立 OBB 或球。`sizeM` 是完整長寬高；`sphere` 取三個分量的最小值作直徑。
- `core`：以 `diameterM` 為直徑的球。
- 粗篩使用整個敵人的包圍球，再檢查部位；彈丸以「上一步到這一步」的線段測試，避免高速穿透。
- 同一射線依進入點距離排序；距離差小於 0.001 m 時 `layer` 小者在前。外層與內層的盒子可互相包覆，這是預期設計。
- BROKEN 的外殼沒有碰撞；INTACT、CRACKED、REGENERATING 都有碰撞。因此打開某個 sector 時，只能從該方向命中核心。

### 外殼狀態機

| 狀態 | 進入條件 | 行為 |
|---|---|---|
| `INTACT` | 初始；或再生完成 | 正常 |
| `CRACKED` | `hp ≤ hpMax × combat.crackedRatio` | 只改變外觀，顯示裂紋；不改 AV |
| `BROKEN` | `hp ≤ 0` | HP 設為 0、關閉碰撞、播放碎裂；開始 `plateRegenDelaySec` 計時 |
| `REGENERATING` | BROKEN 計時結束，且核心存活 | 半透明白色成形；HP 由 0 起，每秒增加 `hpMax / plateRegenSec`；仍可受傷 |

REGENERATING 的外殼在這段期間有碰撞箱，但**不遮蔽**核心判定（核心仍為 EXPOSED）；彈丸命中它時先扣外殼 HP，並以 `φ = 1` 繼續前進。HP 再次歸零則回到 BROKEN 並重新計時；HP 滿時轉為 INTACT。外殼在未破損前不再生。

### 核心狀態機

`sector 開啟` 定義為：該 sector 的每一片外殼都是 BROKEN 或 REGENERATING。

| 狀態 | 條件 | 行為 |
|---|---|---|
| `HIDDEN` | 沒有任何 sector 開啟 | 不顯示；只有過度貫穿可傷害 |
| `EXPOSED` | 至少一個 sector 開啟 | 紅色發光；播放暴露提示音 |
| `DESTROYED` | `hp ≤ 0` | 整個敵人立即擊破，碎成白色晶片；所有攻擊中止 |

核心再生：

```text
lowestHp ← min(lowestHp, hp)                                      每次受傷後更新
若 sinceHitSec ≥ core.regenDelaySec：
    hp ← min(hp + core.regenPerSec × dt, lowestHp + core.regenCapRatio × hpMax, hpMax)
```

公式中的 `hpMax` 與 `core.regenPerSec` 是已套用關卡 `enemyHpMul` 之後的值（§4.5 流程規則）。

HIDDEN 與 EXPOSED 都會再生。上限以歷史最低 HP 計算，因此玩家的進度不會被完全抵銷。

暴露窗口＝最後一片外殼破損後，直到該 sector 最早破損的外殼完成再生：

| 敵人 | 最長窗口 s | 九九式普通彈 60% 命中時可造成的核心傷害 | 占核心 HP |
|---|---|---|---|
| `neuroi_fighter_m` | 18 | 3240 | 540% |
| `neuroi_bomber_l` | 16 | 2880 | 160% |
| `neuroi_fortress_xl` | 28 | 5040 | 168% |

這是上限估算，未計過熱、換彈，以及先破外層後還要花在內層的時間。以 60 Hz 模擬單一 sector 的完整循環（含過熱、換彈、外殼與核心再生；不含移動、閃避、補給中斷與核心標記），單人擊破要塞的時間如下。「—」表示 900 s 內無法完成：

| 武器 | 彈種 | 命中率 40% | 60% | 80% |
|---|---|---|---|---|
| 九九式二號二型改（單持） | ball | — | 142 s | 106 s |
| 九九式二號二型改（單持） | api | 360 s | 104 s | 46 s |
| MG42（單持） | ball | — | — | 516 s |
| MG42（單持） | api | — | — | 470 s |
| MG151/20（單持） | ball | 94 s | 39 s | 30 s |
| 博伊斯反戰車步槍（單持） | ball | 106 s | 52 s | 33 s |
| Lahti L-39（單持） | ball | 41 s | 23 s | 18 s |

設計意圖：初始九九式在正常命中率下可以完成；API 不是必要條件，但在低命中率時差異明顯。單持 MG42 即使換用 API 也不適合攻堅；雙持 MG42＋API 在 60% 命中率約需 120 s，才是可行的卡爾斯蘭式配置。反戰車步槍與機砲破甲最快，代價是射速、重量與面對子機的處理能力。

## 4.3 AI 行為 `[設計假設]`

共同狀態：`APPROACH`（接近到 `preferredRangeM × ai.engageRangeMul` 內）→ `ENGAGE`（依行為移動並攻擊）→ `REPOSITION`（`ai.repositionSec`）→ `ENGAGE`；距離超過 `preferredRangeM × ai.disengageRangeMul` 時回到 `APPROACH`。

| `behavior` | ENGAGE 移動 | REPOSITION |
|---|---|---|
| `swarm` | 以 `preferredRangeM` 為半徑環繞目標；軸向在生成時由 PRNG 決定 | 每次攻擊後移到環上另一點（相差 60–120°） |
| `strafe_pass` | 朝目標前進並攻擊；距離小於 `ai.breakAwayM` 時脫離 | 沿目前前向飛離，再轉回 |
| `bomber_run` | 有船團時，直線飛向船團中心上方 400 m，到達後以 600 m 半徑盤旋；無船團時以玩家為中心 | 不使用；持續移動 |
| `fortress` | 維持生成高度，以 `speedMps` 朝場地中心軸前進，到達後停留並緩慢朝向玩家 | 不使用 |

- 移動限制為 `speedMps`、`accelMps2`、`turnRateDegPerSec`。同類之間保持 `ai.separationM`。敵人不會互相碰撞或互相傷害。
- 目標：船團存活時，每次開始攻擊以 `ai.convoyTargetRatio` 的機率選擇最近的船，否則選玩家。`fortress` 一律選玩家。進行中的攻擊其目標船沉沒時，攻擊軸改指向該船最後位置，追蹤彈停止導引並直飛，不會無預警轉向玩家 `[設計假設]`。
- 每個敵人同時只進行一次攻擊。可用攻擊需符合：冷卻結束、目標在 `rangeM` 內、`hp/hpMax ≤ enableWhenCoreHpBelow`（以核心計；門檻為 1 時恆成立）。再依 `weight` 加權隨機。
- 全場同時處於攻擊階段的敵人不超過 `ai.attackTokenCount`。權杖依等待時間最久者優先；`fortress` 不占用權杖。
- 波次開始後 2 s 內不攻擊。

## 4.4 光束與彈幕

### Schema：`enemy_attacks.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/enemy_attacks.schema.json",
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
        "required": [
          "id", "kind", "pattern", "telegraphSec", "chargeSec", "activeSec", "cooldownSec", "count", "intervalSec", "spreadDeg", "trackDegPerSec",
          "sweepDegPerSec", "damage", "widthM", "speedMps", "rangeM", "visualId", "sfxId"
        ],
        "properties": {
          "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "kind": {"type": "string", "enum": ["beam", "bolt"]},
          "pattern": {"type": "string", "enum": ["single_track", "fan_sweep", "grid_cross", "burst", "radial"]},
          "telegraphSec": {"type": "number", "minimum": 0.4, "maximum": 5, "default": 1.2, "description": "s"},
          "chargeSec": {"type": "number", "minimum": 0.2, "maximum": 5, "default": 0.5, "description": "s"},
          "activeSec": {"type": "number", "minimum": 0.1, "maximum": 10, "default": 1.5, "description": "s；bolt 為 (count-1)×intervalSec，由設定直接給值"},
          "cooldownSec": {"type": "number", "minimum": 0.5, "maximum": 30, "default": 5, "description": "s，自 active 結束起算"},
          "count": {"type": "integer", "minimum": 1, "maximum": 64, "default": 1, "description": "光束數或光彈數"},
          "intervalSec": {"type": "number", "minimum": 0, "maximum": 1, "default": 0, "description": "s，bolt 發射間隔；beam 填 0"},
          "spreadDeg": {"type": "number", "minimum": 0, "maximum": 360, "default": 0, "description": "deg，全張角"},
          "trackDegPerSec": {"type": "number", "minimum": 0, "maximum": 90, "default": 30, "description": "deg/s，telegraph 期間追瞄"},
          "sweepDegPerSec": {"type": "number", "minimum": 0, "maximum": 30, "default": 6, "description": "deg/s，active 期間轉速；bolt 填 0"},
          "damage": {"type": "number", "minimum": 1, "maximum": 300, "default": 35, "description": "beam 為 HP/s；bolt 為 HP／發"},
          "widthM": {"type": "number", "minimum": 0.2, "maximum": 20, "default": 1.5, "description": "m，直徑"},
          "speedMps": {"type": "number", "minimum": 0, "maximum": 600, "default": 0, "description": "m/s；beam 填 0（即時）"},
          "rangeM": {"type": "number", "minimum": 100, "maximum": 3000, "default": 1200, "description": "m"},
          "visualId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"},
          "sfxId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"}
        },
        "allOf": [
          {
            "if": {"properties": {"kind": {"const": "beam"}}},
            "then": {"properties": {"pattern": {"enum": ["single_track", "fan_sweep", "grid_cross"]}, "speedMps": {"const": 0}, "intervalSec": {"const": 0}}},
            "else": {"properties": {"pattern": {"enum": ["burst", "radial"]}, "speedMps": {"minimum": 50}, "sweepDegPerSec": {"const": 0}}}
          }
        ]
      }
    }
  }
}
```

### 完整資料

| 欄位 | `bolt_burst_s` | `beam_track_m` | `beam_fan_l` | `beam_grid_xl` | `beam_focus_xl` | `bolt_radial_xl` |
|---|---|---|---|---|---|---|
| `kind` | bolt | beam | beam | beam | beam | bolt |
| `pattern` | burst | single_track | fan_sweep | grid_cross | single_track | radial |
| `telegraphSec` | 0.5 | 1.2 | 1.4 | 1.6 | 1.5 | 0.8 |
| `chargeSec` | 0.2 | 0.5 | 0.6 | 0.8 | 1 | 0.4 |
| `activeSec` | 0.36 | 1.2 | 2 | 2.5 | 2.5 | 0.92 |
| `cooldownSec` | 3.5 | 5 | 7 | 9 | 8 | 6 |
| `count` | 4 | 1 | 5 | 10 | 1 | 24 |
| `intervalSec` | 0.12 | 0 | 0 | 0 | 0 | 0.04 |
| `spreadDeg` | 3 | 0 | 60 | 60 | 0 | 360 |
| `trackDegPerSec` | 60 | 30 | 20 | 15 | 30 | 0 |
| `sweepDegPerSec` | 0 | 6 | 8 | 24 | 6.5 | 0 |
| `damage` | 8 | 35 | 40 | 45 | 80 | 12 |
| `widthM` | 0.6 | 1.5 | 2 | 2.5 | 5 | 1 |
| `speedMps` | 220 | 0 | 0 | 0 | 0 | 160 |
| `rangeM` | 900 | 1200 | 1500 | 1800 | 1800 | 1200 |
| `visualId` | vis.attack.bolt_red | vis.attack.beam_red | vis.attack.beam_red | vis.attack.beam_red | vis.attack.beam_red | vis.attack.bolt_red |
| `sfxId` | sfx.attack.bolt | sfx.attack.beam | sfx.attack.beam | sfx.attack.beam | sfx.attack.beam | sfx.attack.bolt |

### 攻擊階段

| `phase` | 時間 | 判定與表現 |
|---|---|---|
| `TELEGRAPH` | `telegraphSec` | 顯示細紅線（直徑 0.15 m、不透明度 35%），長度為 `rangeM`；攻擊軸以 `trackDegPerSec` 追蹤目標；沒有傷害 |
| `CHARGE` | `chargeSec` | 攻擊軸停止追蹤；警示線以 8 Hz 閃爍並逐漸增粗到 `widthM`，發射口聚光；沒有傷害 |
| `ACTIVE` | `activeSec` | 光束造成傷害並依 `sweepDegPerSec` 移動；或依序發射光彈 |
| `COOLDOWN` | `cooldownSec` | 沒有傷害，該敵人的這項攻擊不可再用；其他攻擊可在 1 s 後使用 |

TELEGRAPH 起到 ACTIVE 結束，HUD 對螢幕外的攻擊顯示方向箭頭。`reduceFlashes = true` 時，閃爍改成不閃爍的線寬漸增，並關閉全螢幕閃白。發射口所在外殼即使 BROKEN，攻擊仍可進行；敵人擊破時立即移除光束，已射出的光彈在 0.5 s 內消散且不造成傷害。

### 模式定義

攻擊軸在 TELEGRAPH 開始時由發射口指向目標，TELEGRAPH 期間依 `trackDegPerSec` 追蹤。令 `d0` 為 CHARGE 開始時的攻擊軸（即玩家看到的警示線方向）；`right`、`up` 由敵人本地上軸正交化取得，若與 `d0` 夾角小於 5° 則改用本地右軸。

| `pattern` | 定義 |
|---|---|
| `single_track` | 一束沿 `d0`；ACTIVE 期間以 `sweepDegPerSec` 轉向目標目前位置 |
| `fan_sweep` | `count` 束在 `d0`–`right` 平面均勻分布，角度為 `−spread/2 + i × spread/(count−1)`；整體繞 `up` 以 `sweepDegPerSec` 旋轉，方向由 PRNG 決定 |
| `grid_cross` | `count` 必為偶數；一半在 `right` 平面、一半在 `up` 平面，各自如 fan 均勻分布；整體繞 `d0` 以 `sweepDegPerSec` 滾轉 |
| `burst` | 每隔 `intervalSec` 發射一枚，方向為 `d0`，在全張角 `spreadDeg` 的錐內隨機散佈 |
| `radial` | `count` 枚以黃金角螺旋均勻分布在球面，每隔 `intervalSec` 發射一枚；第一枚朝 `d0` |

`count = 1` 時角度為 0，不使用 `count − 1` 作除數。

### 後期攻擊類型（Phase 5 加入列舉，同時更新 Schema 與測試）

| 名稱 | 欄位位置 | 內容 `[設計假設]` |
|---|---|---|
| `rocket_salvo` | `enemy_attacks.pattern`（`kind = "bolt"`） | 齊射的追蹤火箭型彈體 |
| `bomb_run` | `enemies.behavior` | 朝目標的轟炸衝線 |
| `freeze_cone` | `enemy_attacks.pattern` | 錐形凍結吐息；降低推力，不是元素附魔 |

`[設計假設]` Phase 5 的具體定義：

| 項目 | 行為 |
|---|---|
| `rocket_salvo` | `kind = "bolt"`；以 `spreadDeg` 錐形射出，之後以 `homingDegPerSec` 轉向當次攻擊的目標 |
| `freeze_cone` | `kind = "beam"`；目標在攻擊軸 `spreadDeg/2`、`rangeM` 內即命中，傷害為 `damage` HP/s；玩家未以護盾面向來源時，推力（加速度、極速、Boost 速度）乘上 `thrustMul`，持續 `slowSec`；閃避中不受影響；不能被近戰截斷 |
| `bomb_run` | 以生成高度飛向最近的船（無船團時為玩家）上方，水平距離小於 `ai.breakAwayM` 後沿前向脫離 `ai.repositionSec` |
| `traits.split` | 核心 HP 比例降到 `triggerCoreHpBelow` 時一次性分裂：本體（帶核心）外殼全部復原並移到隨機一個環上位置，其餘 `count − 1` 個位置生成 `childEnemyId` 誘餌 |
| `traits.trueCore` | 第一個核心歸零時不擊破：換成真核資料（位置、直徑、HP），外殼全部復原；真核歸零才擊破 |
| `traits.disguise` | 偽裝中不攻擊、不可鎖定、不顯示狀態；玩家接近到 `revealRangeM` 內、受到任何傷害，或被可顯形的核心標記時解除。`kind = "cloud"` 畫成雲團，其他值畫成楔形體 |
| `traits.cloudShield` | 以核心為中心、半徑等於核心直徑的球，先於核心承受命中（依 `armorValue`，適用過度貫穿）；歸零後消失，`regenDelaySec` 內未再受擊即全滿復原 |

出貨的三關依本節原資料，沒有配置這些特性與 `miasmaZones`。

### 命中玩家

- 玩家受擊體為半徑 0.9 m 的球 `[設計假設]`；船隻為 12×10×80 m 的 OBB。
- 光束為直徑 `widthM` 的膠囊體。傷害每步為 `damage × enemyDamageMul × dt`；同一攻擊實例的多束光束，每步對同一目標只計一次。
- 光彈以球掃掠測試；命中、超過 `rangeM` 或被清除時消失。
- 傷害先交給 `MagicPort.absorb`，剩餘值才扣 HP。受擊沒有無敵時間；EVADE 無敵期間不扣 HP 也不扣 MP。
- 展開護盾時，光束在護盾面終止；護盾後方目標不受傷。

### 可閃避性約束

`single_track` 的目標在 `preferredRangeM` 處，所需橫向速度為 `sweepDegPerSec × π/180 × preferredRangeM`。它必須高於零戰的側移速度（約 41 m/s），且低於其 Boost 速度 85.2 m/s。

| 攻擊 | 使用者 | 所需橫向速度 m/s |
|---|---|---|
| `beam_track_m` | `neuroi_fighter_m` | 47.1 |
| `beam_track_m` | `neuroi_bomber_l` | 62.8 |
| `beam_focus_xl` | `neuroi_fortress_xl` | 79.4 |

## 4.5 關卡

### Schema：`missions.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/missions.schema.json",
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
        "required": [
          "id", "displayName", "briefing", "order", "prerequisiteMissionId", "environment", "arenaRadiusM", "playerSpawnM", "timeLimitSec", "enemyHpMul",
          "enemyDamageMul", "objective", "convoy", "resupplyZone", "miasmaZones", "waves", "clearReward", "rankTimeSec", "bgmId"
        ],
        "properties": {
          "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "displayName": {"type": "string", "minLength": 1, "maxLength": 32},
          "briefing": {"type": "string", "minLength": 1, "maxLength": 200, "description": "任務簡報文字（自行原創） [設計假設]"},
          "order": {"type": "integer", "minimum": 1, "maximum": 99, "default": 1},
          "prerequisiteMissionId": {"type": ["string", "null"], "default": null},
          "environment": {"type": "string", "enum": ["channel_day", "channel_overcast", "sea_dusk"]},
          "arenaRadiusM": {"type": "number", "minimum": 1000, "maximum": 6000, "default": 3000, "description": "m"},
          "playerSpawnM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
          "timeLimitSec": {"type": "integer", "minimum": 60, "maximum": 1800, "default": 600, "description": "s"},
          "enemyHpMul": {"type": "number", "minimum": 0.5, "maximum": 3, "default": 1, "description": "同乘 plate.hp 與 core.hp"},
          "enemyDamageMul": {"type": "number", "minimum": 0.5, "maximum": 3, "default": 1},
          "objective": {
            "type": "object",
            "additionalProperties": false,
            "required": ["type", "targetEnemyId"],
            "properties": {
              "type": {"type": "string", "enum": ["destroy_all", "protect_convoy", "destroy_core"]},
              "targetEnemyId": {"type": ["string", "null"], "default": null}
            }
          },
          "convoy": {
            "oneOf": [
              {"type": "null"},
              {
                "type": "object",
                "additionalProperties": false,
                "required": ["count", "hpEach", "minSurvivors", "centerM", "spacingM", "speedMps", "visualId"],
                "properties": {
                  "count": {"type": "integer", "minimum": 1, "maximum": 10, "default": 3},
                  "hpEach": {"type": "number", "minimum": 100, "maximum": 20000, "default": 1500},
                  "minSurvivors": {"type": "integer", "minimum": 1, "maximum": 10, "default": 1},
                  "centerM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
                  "spacingM": {"type": "number", "minimum": 10, "maximum": 500, "default": 120},
                  "speedMps": {"type": "number", "minimum": 0, "maximum": 30, "default": 6},
                  "visualId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"}
                }
              }
            ]
          },
          "resupplyZone": {
            "type": "object",
            "additionalProperties": false,
            "required": ["centerM", "radiusM", "dwellSec", "uses"],
            "properties": {
              "centerM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
              "radiusM": {"type": "number", "minimum": 20, "maximum": 500, "default": 120},
              "dwellSec": {"type": "number", "minimum": 1, "maximum": 30, "default": 6},
              "uses": {"type": "integer", "minimum": 0, "maximum": 9, "default": 2}
            }
          },
          "miasmaZones": {
            "type": "array",
            "maxItems": 8,
            "description": "瘴氣汙染區（Phase 5）；防護方式未查證，傷害可由護盾抵擋 [設計假設]",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["centerM", "radiusM", "damagePerSec"],
              "properties": {
                "centerM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
                "radiusM": {"type": "number", "minimum": 50, "maximum": 2000, "default": 300},
                "damagePerSec": {"type": "number", "minimum": 0, "maximum": 50, "default": 3}
              }
            }
          },
          "waves": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["id", "trigger", "delaySec", "spawns"],
              "properties": {
                "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
                "trigger": {"type": "string", "enum": ["mission_start", "previous_wave_cleared", "elapsed"]},
                "delaySec": {"type": "number", "minimum": 0, "maximum": 600, "default": 3, "description": "s；elapsed 時為任務時間"},
                "spawns": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["enemyId", "count", "formation", "centerM", "spacingM"],
                    "properties": {
                      "enemyId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
                      "count": {"type": "integer", "minimum": 1, "maximum": 40, "default": 1},
                      "formation": {"type": "string", "enum": ["single", "line", "vee", "sphere"], "default": "single"},
                      "centerM": {"type": "array", "items": {"type": "number", "minimum": -5000, "maximum": 5000}, "minItems": 3, "maxItems": 3},
                      "spacingM": {"type": "number", "minimum": 0, "maximum": 300, "default": 40, "description": "m"}
                    }
                  },
                  "minItems": 1,
                  "maxItems": 8
                }
              }
            },
            "minItems": 1,
            "maxItems": 12
          },
          "clearReward": {
            "type": "object",
            "additionalProperties": false,
            "required": ["supplyPoints", "coreSalvage"],
            "properties": {
              "supplyPoints": {"type": "integer", "minimum": 0, "maximum": 99999, "default": 0},
              "coreSalvage": {"type": "integer", "minimum": 0, "maximum": 999, "default": 0}
            }
          },
          "rankTimeSec": {
            "type": "object",
            "additionalProperties": false,
            "required": ["s", "a", "b"],
            "properties": {
              "s": {"type": "integer", "minimum": 30, "maximum": 1800, "default": 240},
              "a": {"type": "integer", "minimum": 30, "maximum": 1800, "default": 360},
              "b": {"type": "integer", "minimum": 30, "maximum": 1800, "default": 480}
            }
          },
          "bgmId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"}
        }
      }
    }
  }
}
```

### 完整資料

```json
{
  "schemaVersion": 1,
  "items": [
    {
      "id": "mission_01",
      "displayName": "海峽攔截",
      "briefing": "觀測站回報：低空出現成群稜片，正沿海峽逼近。先肅清子機群，隨後出現的裝甲個體需打穿外殼才能看見核心。彈藥不足時返回後方的補給空域。",
      "order": 1,
      "prerequisiteMissionId": null,
      "environment": "channel_day",
      "arenaRadiusM": 3000,
      "playerSpawnM": [0, 600, 0],
      "timeLimitSec": 480,
      "enemyHpMul": 0.9,
      "enemyDamageMul": 0.8,
      "objective": {"type": "destroy_all", "targetEnemyId": null},
      "convoy": null,
      "resupplyZone": {"centerM": [0, 400, 1500], "radiusM": 120, "dwellSec": 6, "uses": 2},
      "miasmaZones": [],
      "waves": [
        {
          "id": "wave_1",
          "trigger": "mission_start",
          "delaySec": 3,
          "spawns": [{"enemyId": "neuroi_drone_s", "count": 4, "formation": "vee", "centerM": [0, 600, -1200], "spacingM": 40}]
        },
        {
          "id": "wave_2",
          "trigger": "previous_wave_cleared",
          "delaySec": 4,
          "spawns": [{"enemyId": "neuroi_drone_s", "count": 6, "formation": "line", "centerM": [400, 700, -1200], "spacingM": 40}]
        },
        {
          "id": "wave_3",
          "trigger": "previous_wave_cleared",
          "delaySec": 5,
          "spawns": [
            {"enemyId": "neuroi_fighter_m", "count": 1, "formation": "single", "centerM": [0, 800, -1400], "spacingM": 0},
            {"enemyId": "neuroi_drone_s", "count": 2, "formation": "line", "centerM": [0, 800, -1300], "spacingM": 80}
          ]
        }
      ],
      "clearReward": {"supplyPoints": 900, "coreSalvage": 2},
      "rankTimeSec": {"s": 150, "a": 240, "b": 360},
      "bgmId": "bgm.mission_01"
    },
    {
      "id": "mission_02",
      "displayName": "船團護衛",
      "briefing": "三艘運輸船正向北航行。敵群會分出兵力攻擊船隻，至少保住一艘抵達即可完成任務；全部保住才能取得最高評價。",
      "order": 2,
      "prerequisiteMissionId": "mission_01",
      "environment": "channel_overcast",
      "arenaRadiusM": 3500,
      "playerSpawnM": [0, 500, 300],
      "timeLimitSec": 600,
      "enemyHpMul": 1.0,
      "enemyDamageMul": 1.0,
      "objective": {"type": "protect_convoy", "targetEnemyId": null},
      "convoy": {"count": 3, "hpEach": 1500, "minSurvivors": 1, "centerM": [0, 5, 0], "spacingM": 150, "speedMps": 6, "visualId": "vis.ally.convoy_ship"},
      "resupplyZone": {"centerM": [0, 300, 1200], "radiusM": 120, "dwellSec": 6, "uses": 2},
      "miasmaZones": [],
      "waves": [
        {
          "id": "wave_1",
          "trigger": "mission_start",
          "delaySec": 5,
          "spawns": [{"enemyId": "neuroi_drone_s", "count": 8, "formation": "vee", "centerM": [0, 500, -1500], "spacingM": 40}]
        },
        {
          "id": "wave_2",
          "trigger": "previous_wave_cleared",
          "delaySec": 5,
          "spawns": [
            {"enemyId": "neuroi_fighter_m", "count": 2, "formation": "line", "centerM": [-600, 700, -1500], "spacingM": 200},
            {"enemyId": "neuroi_drone_s", "count": 4, "formation": "vee", "centerM": [600, 500, -1500], "spacingM": 40}
          ]
        },
        {
          "id": "wave_3",
          "trigger": "previous_wave_cleared",
          "delaySec": 8,
          "spawns": [
            {"enemyId": "neuroi_bomber_l", "count": 1, "formation": "single", "centerM": [0, 900, -2000], "spacingM": 0},
            {"enemyId": "neuroi_drone_s", "count": 4, "formation": "sphere", "centerM": [0, 900, -1900], "spacingM": 80}
          ]
        }
      ],
      "clearReward": {"supplyPoints": 1500, "coreSalvage": 4},
      "rankTimeSec": {"s": 270, "a": 390, "b": 510},
      "bgmId": "bgm.mission_02"
    },
    {
      "id": "mission_03",
      "displayName": "要塞突入",
      "briefing": "高空偵測到巨大的結晶巢體。摧毀巢體核心即可結束作戰，其餘敵機會隨之撤離。外殼再生很快，請集中攻擊單一方向。",
      "order": 3,
      "prerequisiteMissionId": "mission_02",
      "environment": "sea_dusk",
      "arenaRadiusM": 4000,
      "playerSpawnM": [0, 1000, 1500],
      "timeLimitSec": 900,
      "enemyHpMul": 1.0,
      "enemyDamageMul": 1.15,
      "objective": {"type": "destroy_core", "targetEnemyId": "neuroi_fortress_xl"},
      "convoy": null,
      "resupplyZone": {"centerM": [0, 600, 2800], "radiusM": 120, "dwellSec": 6, "uses": 3},
      "miasmaZones": [],
      "waves": [
        {
          "id": "wave_1",
          "trigger": "mission_start",
          "delaySec": 5,
          "spawns": [
            {"enemyId": "neuroi_fighter_m", "count": 2, "formation": "line", "centerM": [0, 1000, -900], "spacingM": 250},
            {"enemyId": "neuroi_drone_s", "count": 6, "formation": "vee", "centerM": [0, 1100, -900], "spacingM": 40}
          ]
        },
        {
          "id": "wave_2",
          "trigger": "previous_wave_cleared",
          "delaySec": 6,
          "spawns": [
            {"enemyId": "neuroi_bomber_l", "count": 1, "formation": "single", "centerM": [500, 1200, -1500], "spacingM": 0},
            {"enemyId": "neuroi_fighter_m", "count": 1, "formation": "single", "centerM": [-500, 1100, -1200], "spacingM": 0}
          ]
        },
        {
          "id": "wave_3",
          "trigger": "previous_wave_cleared",
          "delaySec": 10,
          "spawns": [
            {"enemyId": "neuroi_fortress_xl", "count": 1, "formation": "single", "centerM": [0, 1500, -1500], "spacingM": 0},
            {"enemyId": "neuroi_drone_s", "count": 8, "formation": "sphere", "centerM": [0, 1500, -1350], "spacingM": 120}
          ]
        }
      ],
      "clearReward": {"supplyPoints": 2500, "coreSalvage": 8},
      "rankTimeSec": {"s": 420, "a": 600, "b": 780},
      "bgmId": "bgm.mission_03"
    }
  ]
}
```

### 流程規則

- `mission_start`：從任務開始後 `delaySec`。`previous_wave_cleared`：前一波敵人全數擊破後 `delaySec`。`elapsed`：任務時間達 `delaySec`。
- 隊形以 `centerM` 為中心、`spacingM` 為間距：`single` 都在中心；`line` 沿 X 軸置中排列；`vee` 第一架在前（−Z 為前，朝向玩家），其餘左右交替往後；`sphere` 以黃金角螺旋分布在半徑 `spacingM` 的球面。生成時朝向玩家。
- `enemyHpMul` 套用於外殼與核心的 `hpMax`、外殼再生量，以及核心 `regenPerSec`；不影響 AV。
- 船團 `count` 艘沿 X 軸排列，以 `speedMps` 往 −Z 前進，超出場地 90% 時停止。
- 補給區：玩家在圓柱範圍（半徑 `radiusM`，中心上下各 150 m）停留 `dwellSec` 後補滿所有彈匣、備彈，並把熱量歸零；離開則計時歸零，每次消耗一次 `uses`。補給不回復 HP 或 MP。區域內仍可能受到攻擊。
- 天候只改變光照、雲霧與天空色，不影響模擬。

| `objective.type` | 勝利 | 額外失敗條件 |
|---|---|---|
| `destroy_all` | 所有波次已生成且敵人全滅 | 無 |
| `protect_convoy` | 所有波次已生成且敵人全滅，並且存活船數 ≥ `minSurvivors` | 存活船數 < `minSurvivors` |
| `destroy_core` | `targetEnemyId` 的敵人被擊破；其餘敵人立即撤離，不給獎勵 | 無 |

共同失敗條件：玩家 HP ≤ 0，或任務時間超過 `timeLimitSec`。同一步同時符合勝敗時判定勝利。

`[設計假設]` 補充：`vee` 的首機最靠近玩家，其餘往 −Z 排開；補給區每次進入只補給一次，需離開後才能再用；任務時間隨世界時間（子彈時間中變慢）；出擊中途放棄不結算、不扣彈藥費；結果一確定即寫入存檔，2.5 秒後進入結算。

### 難度曲線

| 關卡 | 敵人總數 | 威脅總值 | HP／傷害倍率 | 教學與壓力重點 |
|---|---|---|---|---|
| 海峽攔截 | 稜片子機 ×12、雙稜迎擊體 ×1 | 18 | 0.9／0.8 | 飛行、射擊與閃避；首次遇到核心敵人 |
| 船團護衛 | 稜片子機 ×16、雙稜迎擊體 ×2、層艙轟炸體 ×1 | 48 | 1／1 | 保護目標，學習護盾、治療與雙層外殼 |
| 要塞突入 | 雙稜迎擊體 ×3、稜片子機 ×14、層艙轟炸體 ×1、四象巢體 ×1 | 112 | 1／1.15 | 破甲配裝、多方向彈幕與核心再生 |

三關總威脅約為 18 → 48 → 112。關卡 3 可以用初始裝備完成（見 §4.2 模擬），但時間與補給壓力較高；完成關卡 1 後即可負擔 API 彈種改裝。

## 4.6 雙資源補給循環

```text
出擊 → 擊墜與完成任務 → supplyPoints ─→ 補彈、改裝、研發的共同費用
                      └→ coreSalvage ──→ 新機型、進階武器、高階改裝
         ↑                                         │
         └──────────── 更強但有代價的配裝 ←─────────┘
```

| 資源 | 介面名稱 | 主要來源 | 主要用途 |
|---|---|---|---|
| `supplyPoints` | 軍費／補給點數 | 擊墜、完成任務 | 彈藥、基礎改裝、研發費 |
| `coreSalvage` | 異形軍核心殘骸／戰術資料 | 有核心的敵人、完成任務 | 飛行腳原型機、烈風丸、高階改裝 |

### 結算公式

```text
成功：supply_gain = floor((clearReward.supplyPoints + 擊墜補給總和) × economy.rankMul[S｜A｜B｜C])
      salvage_gain = clearReward.coreSalvage + 擊墜殘骸總和
失敗：supply_gain = floor(擊墜補給總和 × economy.failKillRewardMul)
      salvage_gain = 0
ammo_cost = ceil(Σ (使用彈匣數 × W.supplyCostPerMag × A.costMul))
新餘額 = max(0, 舊餘額 + supply_gain − ammo_cost)
```

- `[設計假設]` 補給區直接填滿槍內彈匣視為同一彈匣，不重複計費。
- 使用彈匣數為任務中裝入槍枝的彈匣數（含初始彈匣；雙持的兩槍分開計），但**完全沒發射**的彈匣不計。補給區補充不另收費。魔力彈取 `magic` 的倍率；同一彈匣混用普通與魔力彈時取較高者。
- 餘額不足不阻止出擊，因此玩家不會因破產而卡關。
- 評價：`timeSec ≤ rankTimeSec.s` 為 S，`≤ a` 為 A，`≤ b` 為 B，其餘為 C。`protect_convoy` 若損失任何船隻，最高為 A。C 為完成但超過 B 的時間。
- 重複遊玩可取得完整獎勵，沒有首次通關加成 `[設計假設]`。

### 每關基準收入（B 評價、全擊破、未扣彈藥）

| 關卡 | supplyPoints | coreSalvage |
|---|---|---|
| `mission_01` | 1260 | 3 |
| `mission_02` | 2460 | 9 |
| `mission_03` | 4540 | 22 |
| 合計 | 8260 | 34 |

`destroy_core` 在要塞擊破時若仍有子機存活，會少拿子機的補給。扶桑線由零戰五二型到震電共需 14500 補給與 43 殘骸，約為兩輪三關戰役的收入，未含改裝與彈藥。

### 新增敵人與關卡

新增既有 `behavior`、`pattern`、`objective.type` 的內容只需改資料。新增列舉值屬於程式變更，必須同時更新 Schema、本文件與測試。

## 增補：戰役解鎖 `[設計假設]`

通關 mission_01–03 解鎖其餘 502 與孝美，mission_18、22、26、30 依序解鎖四組 501（開局為三名 502 成員；表見 01 增補），mission_20 另開放真烈風斬（02 增補；持有者坂本於 mission_18 後加入）。任務失敗不解鎖。護衛任務中，帶 `shieldCoverM` 的角色展開護盾時可替附近船隻承受攻擊。

## 增補：新敵人、關卡與王關階段

- 八種新敵人、四種攻擊、五個新關卡、波次欄位 `remainingAtMost`／`callout`、目標 `survive`、`chainPar`、`bonusObjectives`、`tutorial`：數值以 `data/` 為準，規則見 `09` A3–A5、A8。
- 王關 `phases` 見 `09` A6，但有一項不同 `[設計假設]`：**單次命中的核心傷害最多推進到下一個未進入階段的門檻**（含真烈風斬），因此任何高威力攻擊都不能跳過階段。這取代 `09`「不設傷害上限」。
- 階段召喚不給獎勵、不計威脅總值、不佔波次存活數，但仍須擊落才算 `destroy_all` 清場。
- V-13：`remainingAtMost` 的前一波總數把分裂子機算入（`mission_07` 需要）。

## 增補：章節戰役 `[設計假設]`

戰役為 36 關單一前後置鏈（`mission_01`–`mission_36`）加無限模式。`mission_01`–`08` 與 `mission_endless` 的 id 不變，舊存檔的通關紀錄照用，新關接在 `mission_08` 之後。任務選單依 `chapter` 分組，標題列顯示已通關數。簡報與關卡名為原創文字。

| 章節 | 關卡 | 目標類型 | enemyHpMul（首–末） | 通關補給 | 通關殘骸 |
|---|---|---|---|---|---|
| 第一章 不列顛尼亞・海峽防線 | mission_01–08 | destroy_all、protect_convoy、destroy_core、survive | 0.9–1 | 900–3600 | 2–12 |
| 第二章 高盧・西岸反攻 | mission_09–13 | recon、protect_convoy、hunt、destroy_all、destroy_core | 1.05–1.15 | 3800–5400 | 12–18 |
| 第三章 卡爾斯蘭・黑雲壓境 | mission_14–18 | survive、protect_convoy、recon、hunt、destroy_core | 1.15–1.25 | 5000–7000 | 16–24 |
| 第四章 羅馬涅・藍海爭奪 | mission_19–23 | destroy_all、protect_convoy、recon、destroy_core | 1.25–1.3 | 6000–8600 | 20–30 |
| 第五章 蘇穆斯・雪原防線 | mission_24–27 | destroy_all、protect_convoy、hunt、survive | 1.3–1.35 | 7400–9000 | 24–30 |
| 第六章 歐拉西亞・長空遠征 | mission_28–31 | destroy_all、recon、hunt、destroy_core | 1.35–1.4 | 9000–11000 | 28–36 |
| 第七章 扶桑近海・最終迎擊 | mission_32–36 | protect_convoy、recon、survive、destroy_core | 1.45–1.55 | 10200–18000 | 32–60 |

全戰役一次通關的基礎獎勵合計為補給 235500、殘骸 770（未含擊墜、評價倍率與彈藥費），供大幅擴充後的科技樹長期研發；各關數值以 `data/missions.json` 為準。

新增兩種目標類型：

- `recon`（偵察）：依序飛抵 `reconPoints`（水平半徑 `radiusM`、上下各 150 m），每處停留 `reconDwellSec` 秒；離開則該處重新計時。全部完成即勝利，不需清場。HUD 顯示序號、距離或掃描進度，場景以黃色光環標示目前目標。
- `hunt`（獵殺）：擊落 `targetCount` 架 `targetEnemyId` 即勝利，其他敵人不需清除；召喚出的敵人不計。

V-13 增補：`reconPoints`／`reconDwellSec` 僅限 `recon` 且點位在場地內；`targetCount` 僅限 `hunt`，且各波目標總數不得少於它。
