# 03. 整備庫、裝備演進與資料 Schema

> 本文件是角色、飛行腳、武器、彈種與改裝的欄位及數值權威出處。公式見 `02`；敵人、攻擊與關卡見 `04`（`core_mark` 的偵測對應敵人的 `core.detection`）；素材與存檔 Schema 見 `01`。

## 3.1 通用規則

- 資料檔格式為 `{ "schemaVersion": 1, "items": [...] }`；同檔 `id` 不得重複。
- Schema 列出的屬性全部必填。`default` 是新增資料時的範本值，載入器**不得**自動補值，缺欄位即為錯誤。
- 數字的合法區間即 `minimum`／`maximum`（含端點）。未知欄位一律拒絕。
- Schema 無法表達的跨欄位與跨檔限制見 `05` §5.2。
- 機體與武器質量、推力是為遊戲設定的數值，不代表原著設定值 `[設計假設]`。真實武器的重量只作為相對輕重的參考。

## 3.2 `characters`

### Schema：`characters.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/characters.schema.json",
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
          "id", "displayName", "nationality", "familiar", "availability", "hpMax", "mpMax", "mpRegenPerSec", "shieldStrength", "shieldRadiusM",
          "shieldHalfAngleDeg", "gripLimitKg", "strengthOffset", "tags", "ability", "defaultLoadout", "visualId"
        ],
        "properties": {
          "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "displayName": {"type": "string", "minLength": 1, "maxLength": 24},
          "nationality": {"type": "string", "enum": ["fuso", "karlsland", "britannia", "liberion", "gallia", "orussia", "suomus", "romagna"]},
          "familiar": {"type": "string", "minLength": 1, "maxLength": 24, "description": "使魔，僅供圖鑑與耳尾外觀"},
          "availability": {"type": "string", "enum": ["mvp", "reserved"], "default": "reserved", "description": "reserved 只驗證、不出現在選單"},
          "hpMax": {"type": "number", "minimum": 50, "maximum": 200, "default": 100, "description": "HP"},
          "mpMax": {"type": "number", "minimum": 40, "maximum": 300, "default": 100, "description": "MP"},
          "mpRegenPerSec": {"type": "number", "minimum": 1, "maximum": 20, "default": 5, "description": "MP/s"},
          "shieldStrength": {"type": "number", "minimum": 0.1, "maximum": 2, "default": 1, "description": "S_char"},
          "shieldRadiusM": {"type": "number", "minimum": 1, "maximum": 6, "default": 2.5, "description": "m"},
          "shieldHalfAngleDeg": {"type": "number", "minimum": 30, "maximum": 120, "default": 70, "description": "deg"},
          "gripLimitKg": {"type": "number", "minimum": 5, "maximum": 150, "default": 24, "description": "kg，可無懲罰握持的主武器總重"},
          "strengthOffset": {"type": "number", "minimum": 0, "maximum": 1, "default": 0, "description": "σ，怪力抵銷係數；>0 時 tags 必含 strength.superhuman"},
          "tags": {
            "type": "array",
            "items": {
              "type": "string",
              "enum": ["shield.reinforced", "melee.swordsmanship", "vision.core", "precision.ballistics", "strength.superhuman", "radar.night", "storm.area"]
            },
            "minItems": 0,
            "maxItems": 8,
            "uniqueItems": true
          },
          "ability": {
            "type": "object",
            "additionalProperties": false,
            "required": ["type", "displayName", "mpCost", "durationSec", "cooldownSec", "params"],
            "properties": {
              "type": {"type": "string", "enum": ["heal_aura", "core_mark", "bullet_time", "strength_burst", "night_radar", "storm_aoe"]},
              "displayName": {"type": "string", "minLength": 1, "maxLength": 32},
              "mpCost": {"type": "number", "minimum": 0, "maximum": 200, "default": 30, "description": "MP，施放瞬間扣除"},
              "durationSec": {"type": "number", "minimum": 0.1, "maximum": 60, "default": 5, "description": "s"},
              "cooldownSec": {"type": "number", "minimum": 0, "maximum": 120, "default": 20, "description": "s，自效果結束起算"},
              "params": {"type": "object"}
            },
            "allOf": [
              {
                "if": {"properties": {"type": {"const": "heal_aura"}}},
                "then": {
                  "properties": {
                    "params": {
                      "type": "object",
                      "additionalProperties": false,
                      "required": ["healHpPerSec", "radiusM", "shieldStrengthMul"],
                      "properties": {
                        "healHpPerSec": {"type": "number", "minimum": 0, "maximum": 50, "default": 12, "description": "HP/s"},
                        "radiusM": {"type": "number", "minimum": 5, "maximum": 300, "default": 60, "description": "m"},
                        "shieldStrengthMul": {"type": "number", "minimum": 1, "maximum": 2, "default": 1.25, "description": "持續期間 S_char 倍率"}
                      }
                    }
                  }
                }
              },
              {
                "if": {"properties": {"type": {"const": "core_mark"}}},
                "then": {
                  "properties": {
                    "params": {
                      "type": "object",
                      "additionalProperties": false,
                      "required": ["rangeM", "coreDamageMul", "revealHiddenCore"],
                      "properties": {
                        "rangeM": {"type": "number", "minimum": 100, "maximum": 4000, "default": 1500, "description": "m"},
                        "coreDamageMul": {"type": "number", "minimum": 1, "maximum": 2, "default": 1.2, "description": "k_mark：標記核心受到的核心傷害倍率"},
                        "revealHiddenCore": {"type": "boolean", "default": true}
                      }
                    }
                  }
                }
              },
              {
                "if": {"properties": {"type": {"const": "bullet_time"}}},
                "then": {
                  "properties": {
                    "params": {
                      "type": "object",
                      "additionalProperties": false,
                      "required": ["worldTimeScale", "weaponTimeScale", "spreadMul", "apMul", "requiredWeaponTag"],
                      "properties": {
                        "worldTimeScale": {"type": "number", "minimum": 0.1, "maximum": 1, "default": 0.35},
                        "weaponTimeScale": {"type": "number", "minimum": 0.1, "maximum": 1, "default": 0.7},
                        "spreadMul": {"type": "number", "minimum": 0.05, "maximum": 1, "default": 0.2},
                        "apMul": {"type": "number", "minimum": 1, "maximum": 2, "default": 1.2},
                        "requiredWeaponTag": {"type": "string", "enum": ["precision"], "default": "precision"}
                      }
                    }
                  }
                }
              },
              {
                "if": {"properties": {"type": {"const": "strength_burst"}}},
                "then": {
                  "properties": {
                    "params": {
                      "type": "object",
                      "additionalProperties": false,
                      "required": ["strengthOffsetBonus", "fireRateMul"],
                      "properties": {
                        "strengthOffsetBonus": {"type": "number", "minimum": 0, "maximum": 1, "default": 0.1},
                        "fireRateMul": {"type": "number", "minimum": 1, "maximum": 1.5, "default": 1.1}
                      }
                    }
                  }
                }
              },
              {
                "if": {"properties": {"type": {"const": "night_radar"}}},
                "then": {
                  "properties": {
                    "params": {
                      "type": "object",
                      "additionalProperties": false,
                      "required": ["rangeM", "lockCount"],
                      "properties": {
                        "rangeM": {"type": "number", "minimum": 100, "maximum": 6000, "default": 3000, "description": "m"},
                        "lockCount": {"type": "integer", "minimum": 1, "maximum": 9, "default": 6}
                      }
                    }
                  }
                }
              },
              {
                "if": {"properties": {"type": {"const": "storm_aoe"}}},
                "then": {
                  "properties": {
                    "params": {
                      "type": "object",
                      "additionalProperties": false,
                      "required": ["radiusM", "damagePerSec", "ap", "clearsBolts", "speedMul"],
                      "properties": {
                        "radiusM": {"type": "number", "minimum": 5, "maximum": 150, "default": 40, "description": "m"},
                        "damagePerSec": {"type": "number", "minimum": 0, "maximum": 1000, "default": 180, "description": "HP/s"},
                        "ap": {"type": "number", "minimum": 1, "maximum": 300, "default": 30},
                        "clearsBolts": {"type": "boolean", "default": true},
                        "speedMul": {"type": "number", "minimum": 1, "maximum": 2, "default": 1.2}
                      }
                    }
                  }
                }
              }
            ]
          },
          "defaultLoadout": {
            "type": "object",
            "additionalProperties": false,
            "required": ["strikerId", "mainWeaponId", "dualWield", "secondaryWeaponId"],
            "properties": {
              "strikerId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
              "mainWeaponId": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
              "dualWield": {"type": "boolean", "default": false},
              "secondaryWeaponId": {"type": ["string", "null"], "default": null}
            }
          },
          "visualId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"}
        }
      }
    }
  }
}
```

### 完整資料（`data/characters.json`，首波 MVP 三人）

```json
{
  "schemaVersion": 1,
  "items": [
    {
      "id": "miyafuji_yoshika",
      "displayName": "宮藤芳佳",
      "nationality": "fuso",
      "familiar": "豆柴",
      "availability": "mvp",
      "hpMax": 100,
      "mpMax": 160,
      "mpRegenPerSec": 8.0,
      "shieldStrength": 1.6,
      "shieldRadiusM": 4.0,
      "shieldHalfAngleDeg": 90,
      "gripLimitKg": 24,
      "strengthOffset": 0,
      "tags": ["shield.reinforced"],
      "ability": {
        "type": "heal_aura",
        "displayName": "治癒魔法",
        "mpCost": 45,
        "durationSec": 4,
        "cooldownSec": 20,
        "params": {"healHpPerSec": 12, "radiusM": 60, "shieldStrengthMul": 1.25}
      },
      "defaultLoadout": {"strikerId": "a6m3a_zero22ko", "mainWeaponId": "type99_2_2_kai", "dualWield": false, "secondaryWeaponId": null},
      "visualId": "vis.character.miyafuji_yoshika"
    },
    {
      "id": "sakamoto_mio",
      "displayName": "坂本美緒",
      "nationality": "fuso",
      "familiar": "杜賓犬",
      "availability": "mvp",
      "hpMax": 110,
      "mpMax": 100,
      "mpRegenPerSec": 4.5,
      "shieldStrength": 0.4,
      "shieldRadiusM": 1.8,
      "shieldHalfAngleDeg": 55,
      "gripLimitKg": 28,
      "strengthOffset": 0,
      "tags": ["melee.swordsmanship", "vision.core"],
      "ability": {
        "type": "core_mark",
        "displayName": "魔眼",
        "mpCost": 25,
        "durationSec": 15,
        "cooldownSec": 18,
        "params": {"rangeM": 1500, "coreDamageMul": 1.2, "revealHiddenCore": true}
      },
      "defaultLoadout": {
        "strikerId": "a6m3a_zero22ko",
        "mainWeaponId": "type99_2_2_kai",
        "dualWield": false,
        "secondaryWeaponId": "fuso_gunto"
      },
      "visualId": "vis.character.sakamoto_mio"
    },
    {
      "id": "lynette_bishop",
      "displayName": "莉涅特・畢曉普",
      "nationality": "britannia",
      "familiar": "蘇格蘭摺耳貓",
      "availability": "mvp",
      "hpMax": 100,
      "mpMax": 110,
      "mpRegenPerSec": 5.0,
      "shieldStrength": 0.9,
      "shieldRadiusM": 2.5,
      "shieldHalfAngleDeg": 70,
      "gripLimitKg": 24,
      "strengthOffset": 0,
      "tags": ["precision.ballistics"],
      "ability": {
        "type": "bullet_time",
        "displayName": "彈道安定",
        "mpCost": 35,
        "durationSec": 4,
        "cooldownSec": 16,
        "params": {
          "worldTimeScale": 0.35,
          "weaponTimeScale": 0.7,
          "spreadMul": 0.2,
          "apMul": 1.2,
          "requiredWeaponTag": "precision"
        }
      },
      "defaultLoadout": {"strikerId": "spitfire_mk9", "mainWeaponId": "boys_at_rifle", "dualWield": false, "secondaryWeaponId": null},
      "visualId": "vis.character.lynette_bishop"
    }
  ]
}
```

設計定位：

| 角色 | 強項 | 代價 |
|---|---|---|
| 宮藤芳佳 | 魔力上限與回復最高；護盾強、範圍大；可治療船團 | 固有魔法耗魔高，沒有近戰與射擊特化 |
| 坂本美緒 | 魔眼找核心；可用烈風丸清彈、截斷光束 | 護盾強度只有 0.4，必須主動閃避 |
| 莉涅特・畢曉普 | 精密射擊；博伊斯可由遠距離破甲 | 射速低，被近身時處理子機較慢 |

### 擴充標籤

`tags` 與 `ability.type` 是未來角色的介面。新增角色只加資料；只有尚未實作的 `ability.type` 才需要新增 handler。

| 規劃角色 | `tags` | `ability.type` | 依賴欄位 |
|---|---|---|---|
| 巴克霍隆 | `strength.superhuman` | `strength_burst` | `strengthOffset`、`gripLimitKg`、`dualWield` |
| 桑妮亞 | `radar.night` | `night_radar` | `lockCount` |
| 艾莉卡 | `storm.area` | `storm_aoe` | `radiusM`、`damagePerSec`、`clearsBolts` |

`tags` 的作用：`melee.swordsmanship` 用於武器限制（`requiredCharacterTag`）；`strength.superhuman` 是 `strengthOffset > 0` 的必要條件；`shield.reinforced`、`vision.core`、`precision.ballistics`、`radar.night`、`storm.area` 只供圖鑑與篩選，效果由數值及 `ability` 決定，不得在邏輯中讀取它們來加成。

怪力公式的測試使用下列測試資料，置於 `tests/fixtures/characters.fixture.json`，不得放入 `data/`：

```json
{
  "schemaVersion": 1,
  "items": [
    {
      "id": "fixture_strength_dual",
      "displayName": "測試用怪力角色",
      "nationality": "karlsland",
      "familiar": "測試",
      "availability": "reserved",
      "hpMax": 110,
      "mpMax": 135,
      "mpRegenPerSec": 6.0,
      "shieldStrength": 1.0,
      "shieldRadiusM": 2.5,
      "shieldHalfAngleDeg": 70,
      "gripLimitKg": 100,
      "strengthOffset": 0.9,
      "tags": ["strength.superhuman"],
      "ability": {
        "type": "strength_burst",
        "displayName": "怪力",
        "mpCost": 30,
        "durationSec": 8,
        "cooldownSec": 20,
        "params": {"strengthOffsetBonus": 0.1, "fireRateMul": 1.1}
      },
      "defaultLoadout": {"strikerId": "fw190d9", "mainWeaponId": "mg42", "dualWield": true, "secondaryWeaponId": null},
      "visualId": "vis.character.fixture_strength_dual"
    }
  ]
}
```

### 501 其餘八名成員

考據來源與可信度見 `08`。`data/characters.json` 與各 `schemas/*.json` 是現行欄位與數值的依據；上方完整資料僅列首波三人。

| 角色 | 固有魔法 | 飛行腳 | 主武器 | 副武器 | σ |
|---|---|---|---|---|---|
| `minna_wilcke` | 三次元空間把握（`spatial_grasp`） | Bf109K-4 | MG42 | 無 | 0 |
| `gertrud_barkhorn` | 怪力（`strength_burst`） | Fw190D-9 | MG151/20 | MG131 | 0.5 |
| `erica_hartmann` | 疾風（`storm_aoe`） | Bf109K-4 | MG42 | MP40 | 0 |
| `charlotte_yeager` | 超加速（`super_accel`） | P-51D | BAR | M1911A1 | 0 |
| `francesca_lucchini` | 光熱攻撃（`photon_strike`） | G55S Strega | Browning M1919A6 | 無 | 0 |
| `perrine_clostermann` | 雷撃（トネール）（`thunder`） | VG.39 Bis | Bren Mk1 | 軍刺 | 0 |
| `sanya_litvyak` | 広域探査（`night_radar`） | MiG I-225 | Fliegerhammer | 無 | 0 |
| `eila_juutilainen` | 未来予知（`foresight`） | Bf109K-4 | MG42 | Suomi M1931 | 0 |

- 機型採第 2 期（`08` §3）。第 1 期機型 G55、VG.39、MiG 60（僅日文維基、與官方寫法有出入，待查）、Fw190D-6 原型機，以及戰役後段的 P-51H，列為科技樹節點：`g55_centauro → g55s_strega`、`vg39 → vg39bis`、`mig60 → i225`、`bf109g6 → fw190d6`、`p51d → p51h`。
- 露琪尼的固有魔法採官方名稱「光熱攻撃」，多重護盾的描述僅見日文維基，以護盾倍率呈現 `[設計假設]`。
- HP、MP、護盾、握力、σ、使魔以外的所有遊戲數值、機體與武器性能皆為遊戲設定 `[設計假設]`；使魔未查證，填「未查證」。
- 加入條件依 `requiresMissionId`（表見 `01` 增補）`[設計假設]`。`issuedDefaultLoadout: true` 表示預設配裝配發給本人：本人可裝備與改裝，其他角色仍須研發；不寫入全域 `unlocked`，V-06 的初始解鎖要求不適用 `[設計假設]`。
- 預設裝備一律為最基本的一級，之後靠研發升級 `[設計假設]`。取代上表與本節 JSON 範例中的預設配裝：
  - 飛行腳為該國最弱的戰鬥機型，免費且初始解鎖：扶桑 `ki10_type95`、不列顛尼亞 `nimrod`、卡爾斯蘭 `he51`、利貝里昂 `f2f`、高盧 `s510`、羅馬涅 `cr32`、奧拉西亞 `i16`、蘇奧穆斯 `fokker_d21`（該國沒有 1 級戰鬥機，以最低的 2 級代替）。
  - 主武器為 `type99_2_2_kai`；有 `precision.ballistics` 標籤者為 `boys_at_rifle`。`mp40`（AP 7）打不穿裝甲值 25 的敵人，不作為預設。
  - 副武器一律無；美緒帶 `fuso_gunto`、佩琳帶 `rapier`（近戰特長）。
  - 原免費的 `a6m3a_zero22ko`、`spitfire_mk9` 改為研發取得（2000 補給、2 核心），性能數值不變。
  - 舊存檔已解鎖的裝備與改裝等級保留；配裝用到未研發的裝備時改回預設。
- 新增 `weapons.kind = rocket_launcher`、`ranged.blastRadiusM`（選填，0–50）、角色標籤 `melee.rapier`。

## 3.3 `strikers`

### Schema：`strikers.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/strikers.schema.json",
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
          "id", "displayName", "nationality", "tier", "massKg", "thrustN", "refPayloadKg", "maxSpeedMps", "turnRateDegPerSec", "boostSpeedMul",
          "boostMpPerSec", "reqMpMax", "reqMpRegenPerSec", "prerequisiteStrikerIds", "requiresMissionId", "unlockCost", "visualId"
        ],
        "properties": {
          "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "displayName": {"type": "string", "minLength": 1, "maxLength": 40},
          "nationality": {"type": "string", "enum": ["fuso", "karlsland", "britannia", "liberion", "gallia", "orussia", "suomus", "romagna"]},
          "tier": {"type": "integer", "minimum": 1, "maximum": 10, "default": 1, "description": "科技樹階層，不是稀有度"},
          "massKg": {"type": "number", "minimum": 15, "maximum": 60, "default": 26, "description": "kg，一組（雙腳）"},
          "thrustN": {"type": "number", "minimum": 1000, "maximum": 6000, "default": 2000, "description": "N"},
          "refPayloadKg": {"type": "number", "minimum": 5, "maximum": 60, "default": 20, "description": "kg，性能標定時的武器載重"},
          "maxSpeedMps": {"type": "number", "minimum": 40, "maximum": 120, "default": 65, "description": "m/s，標定載重下的巡航極速"},
          "turnRateDegPerSec": {"type": "number", "minimum": 40, "maximum": 180, "default": 100, "description": "deg/s"},
          "boostSpeedMul": {"type": "number", "minimum": 1.1, "maximum": 2, "default": 1.5},
          "boostMpPerSec": {"type": "number", "minimum": 1, "maximum": 20, "default": 6, "description": "MP/s"},
          "reqMpMax": {"type": "number", "minimum": 0, "maximum": 300, "default": 80, "description": "MP，魔力上限門檻"},
          "reqMpRegenPerSec": {"type": "number", "minimum": 0, "maximum": 20, "default": 3.5, "description": "MP/s，魔力回復率門檻"},
          "prerequisiteStrikerIds": {"type": "array", "items": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"}, "minItems": 0, "maxItems": 2, "uniqueItems": true},
          "requiresMissionId": {"type": ["string", "null"], "default": null},
          "unlockCost": {
            "type": "object",
            "additionalProperties": false,
            "required": ["supplyPoints", "coreSalvage"],
            "properties": {
              "supplyPoints": {"type": "integer", "minimum": 0, "maximum": 99999, "default": 0},
              "coreSalvage": {"type": "integer", "minimum": 0, "maximum": 999, "default": 0}
            }
          },
          "visualId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"},
          "variantOf": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$", "description": "折疊歸屬的母型"},
          "variantClass": {"type": "string", "enum": ["refit", "unit", "ace", "paper"]},
          "pilotBonus": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["characterIds", "note", "speedMul", "accelMul", "turnMul", "reqMul"],
              "properties": {
                "characterIds": {"type": "array", "minItems": 1, "uniqueItems": true, "items": {"type": "string"}},
                "note": {"type": "string", "minLength": 1, "maxLength": 60},
                "speedMul": {"type": "number", "minimum": 1, "maximum": 1.1},
                "accelMul": {"type": "number", "minimum": 1, "maximum": 1.1},
                "turnMul": {"type": "number", "minimum": 1, "maximum": 1.1},
                "reqMul": {"type": "number", "minimum": 0.85, "maximum": 1}
              }
            }
          },
          "lowSpeed": {
            "type": "object",
            "additionalProperties": false,
            "required": ["ratio", "turnMul"],
            "properties": {
              "ratio": {"type": "number", "minimum": 0.2, "maximum": 0.8},
              "turnMul": {"type": "number", "minimum": 0.3, "maximum": 1}
            }
          }
        }
      }
    }
  }
}
```

`jetEngine` 另有選填 `spoolSec`（0–8）與 `wearPerFault`（0–20），機制見 `02` 增補。選填 `loanOnly: true` 表示任務借用限定：不進研發樹、不可購買或改裝、不寫入存檔，只能由任務 `restrictions.loanStrikerId` 出借（V-19 要求它沒有前置、關卡門檻與 `variantOf`，也不得當其他機型的前置或角色預設機）。上列資料驗證：

- V-05：前置機型 `tier` 須低於本機型；有 `variantOf` 的機體可以同階。
- V-18（改型）：`variantOf` 須存在、同國，且母型本身沒有 `variantOf`；改型恰有一個前置，且是母型或同母型的改型；任何機體都不得以部隊機／王牌機為前置（它們是母型旁的分支）；非改型可以要求一般改型；`refit`／`unit`／`ace` 必須有 `variantOf`（`paper` 可以沒有）；`pilotBonus.characterIds` 須是已知角色且同一機體內不重複。

### 科技演進樹

```text
扶桑          零戰二二型甲（研發）─→ 零戰五二型 ─→ 紫電改 ─→ 震電 J7W1（另需完成 mission_03）
卡爾斯蘭      Bf109G-2 ─→ Bf109G-6 ─┬→ Bf109K-4
                                    └→ Fw190D-9
不列顛尼亞    噴火式 Mk.IX（研發）─→ 噴火式 Mk.XXII
```

箭頭即 `prerequisiteStrikerIds`。解鎖條件：所有前置機型已解鎖、`requiresMissionId` 指定的關卡 `clearCount ≥ 1`，且支付 `unlockCost`。解鎖不會消耗前一代機型。Bf109K-4 與 Fw190D-9 可以都研發。所有角色都能使用所有國籍的飛行腳，差別只在補正與魔力門檻。

### 完整資料

| id | displayName | nationality | tier | massKg | thrustN | refPayloadKg | maxSpeedMps | turnRateDegPerSec |
|---|---|---|---|---|---|---|---|---|
| `a6m3a_zero22ko` | 零戰二二型甲 | fuso | 1 | 24 | 1700 | 18 | 60 | 115 |
| `a6m5_zero52` | 零戰五二型 | fuso | 2 | 25 | 1850 | 18 | 62.8 | 110 |
| `n1k2j_shidenkai` | 紫電改 | fuso | 3 | 28 | 2350 | 24 | 66 | 105 |
| `j7w1_shinden` | 震電 J7W1 | fuso | 4 | 32 | 3300 | 28 | 83.3 | 98 |
| `bf109g2` | Bf109G-2 | karlsland | 1 | 26 | 2150 | 18 | 71.1 | 92 |
| `bf109g6` | Bf109G-6 | karlsland | 2 | 27.5 | 2250 | 26 | 69 | 90 |
| `bf109k4` | Bf109K-4 | karlsland | 3 | 28.5 | 2800 | 24 | 78.9 | 90 |
| `fw190d9` | Fw190D-9 | karlsland | 3 | 31 | 2850 | 34 | 76.2 | 84 |
| `spitfire_mk9` | 噴火式 Mk.IX | britannia | 1 | 25.5 | 2100 | 18 | 73 | 102 |
| `spitfire_mk22` | 噴火式 Mk.XXII | britannia | 3 | 30 | 2950 | 26 | 80.4 | 96 |

| id | boostSpeedMul | boostMpPerSec | reqMpMax | reqMpRegenPerSec | prerequisiteStrikerIds | requiresMissionId | supplyPoints | coreSalvage |
|---|---|---|---|---|---|---|---|---|
| `a6m3a_zero22ko` | 1.45 | 5 | 60 | 2.8 | [] | null | 2000 | 2 |
| `a6m5_zero52` | 1.45 | 5.2 | 70 | 3.2 | a6m3a_zero22ko | null | 1500 | 3 |
| `n1k2j_shidenkai` | 1.5 | 6 | 95 | 4.4 | a6m5_zero52 | null | 4000 | 10 |
| `j7w1_shinden` | 1.6 | 8.5 | 150 | 7.5 | n1k2j_shidenkai | mission_03 | 9000 | 30 |
| `bf109g2` | 1.5 | 5.6 | 80 | 3.6 | [] | null | 2000 | 2 |
| `bf109g6` | 1.5 | 5.8 | 85 | 3.9 | bf109g2 | null | 2200 | 4 |
| `bf109k4` | 1.6 | 7 | 120 | 5.6 | bf109g6 | null | 6000 | 16 |
| `fw190d9` | 1.55 | 6.6 | 115 | 5.2 | bf109g6 | null | 5800 | 15 |
| `spitfire_mk9` | 1.5 | 5.5 | 80 | 3.5 | [] | null | 2000 | 2 |
| `spitfire_mk22` | 1.55 | 7.2 | 115 | 5.5 | spitfire_mk9 | null | 6000 | 15 |

`visualId` 一律為 `vis.striker.` 加上 `id`。

機型特性：

- 扶桑：低速迴轉最佳；震電推力最高，但門檻也最高。
- 卡爾斯蘭：G-6 極速與迴轉略低於 G-2，換取較高推力與標定載重（18 → 26 kg），適合帶較重的武器；K-4 重視極速；Fw190D-9 標定載重 34 kg，是雙持與機砲平台。
- 不列顛尼亞：均衡；Mk.IX 門檻適中，Mk.XXII 需要魔力迴路配合。

### 範例

```json
[
  {
    "id": "a6m3a_zero22ko",
    "displayName": "零戰二二型甲",
    "nationality": "fuso",
    "tier": 1,
    "massKg": 24,
    "thrustN": 1700,
    "refPayloadKg": 18,
    "maxSpeedMps": 60.0,
    "turnRateDegPerSec": 115,
    "boostSpeedMul": 1.45,
    "boostMpPerSec": 5.0,
    "reqMpMax": 60,
    "reqMpRegenPerSec": 2.8,
    "prerequisiteStrikerIds": [],
    "requiresMissionId": null,
    "unlockCost": {"supplyPoints": 0, "coreSalvage": 0},
    "visualId": "vis.striker.a6m3a_zero22ko"
  },
  {
    "id": "j7w1_shinden",
    "displayName": "震電 J7W1",
    "nationality": "fuso",
    "tier": 4,
    "massKg": 32,
    "thrustN": 3300,
    "refPayloadKg": 28,
    "maxSpeedMps": 83.3,
    "turnRateDegPerSec": 98,
    "boostSpeedMul": 1.6,
    "boostMpPerSec": 8.5,
    "reqMpMax": 150,
    "reqMpRegenPerSec": 7.5,
    "prerequisiteStrikerIds": ["n1k2j_shidenkai"],
    "requiresMissionId": "mission_03",
    "unlockCost": {"supplyPoints": 9000, "coreSalvage": 30},
    "visualId": "vis.striker.j7w1_shinden"
  }
]
```

### 國籍適性

角色與飛行腳同國籍時，迴轉率 ×1.03、加速度 ×1.02、魔力門檻 ×0.97（`tuning.affinity`，公式見 `02` §2.4、§2.6）。這是微幅補正，不同國籍沒有額外懲罰。

### 各角色的原廠魔力負載率

下表為練度 0；實際出擊另乘練度倍率（`02` §2.6）。

| 飛行腳 | 宮藤芳佳 | 坂本美緒 | 莉涅特・畢曉普 |
|---|---|---|---|
| `a6m3a_zero22ko` | 0.36 安全 | 0.60 安全 | 0.56 安全 |
| `a6m5_zero52` | 0.42 安全 | 0.69 安全 | 0.64 安全 |
| `n1k2j_shidenkai` | 0.58 安全 | 0.95 警告 | 0.88 警告 |
| `j7w1_shinden` | 0.91 警告 | 1.62 過載 | 1.50 過載 |
| `bf109g2` | 0.50 安全 | 0.80 安全 | 0.73 安全 |
| `bf109g6` | 0.53 安全 | 0.87 警告 | 0.78 安全 |
| `bf109k4` | 0.75 安全 | 1.24 過載 | 1.12 過載 |
| `fw190d9` | 0.72 安全 | 1.16 過載 | 1.05 過載 |
| `spitfire_mk9` | 0.50 安全 | 0.80 安全 | 0.71 安全 |
| `spitfire_mk22` | 0.72 安全 | 1.22 過載 | 1.07 過載 |

### 八國科技樹（二戰機種擴充）`[設計假設]`

飛行腳共 223 項：20 項原有手調機型（數值不變，只補 `category`、`year`），203 項由 `tools/gen-strikers.mjs` 依 `docs/research/aircraft_*.json` 換算（改研究資料或公式後執行 `node tools/gen-strikers.mjs`，勿手改產生項目）。產生項目中 **125 項（62%）的研究數據為 `estimated`**，78 項為 `sourced`。上面的 schema 與完整資料表只描述原有機型；現行 schema 以 `schemas/strikers.schema.json` 為準。

排除：起飛重 ≥ 12,000 kg 的飛行艇、水偵、陸偵、連絡／運輸類（ju88d、ju188、fw200、ju290、bv138、do24、sunderland_mk3、pby_catalina、z506、tu2r、gst、breguet521）。重型夜間戰鬥機保留。少於 3 字元的研究 id 加國別前綴。

| 欄位 | 換算（V=km/h 極速、c=爬升 m/s、T=迴轉秒、E/M=空重/最大起飛重 kg、R=航程 km、P=掛載 kg） |
|---|---|
| maxSpeedMps | 12 + 0.095V，限 42–108 |
| turnRateDegPerSec | 100 × (18/T)^0.6，艦載 ×1.05，限 55–135；缺 T：13 + E/700（雙發 +4） |
| thrustN | 1150 + 68c（陸軍單發 ×1.04）；噴射／火箭 2700 + 0.6×kgf（缺 kgf 欄時取 powerHp 所記推力）；活塞＋火箭複合機（i250、su5）按活塞式；限 1500–4300；缺 c：30×hp/M |
| massKg | 19 + M/450（水上 +1.5），限 20–44 |
| refPayloadKg | 9 + P/120 + (M−E)/250（陸軍單發 +2），限 12–50；缺 P：0.2(M−E) |
| boostMpPerSec | (3.6 + 0.085×max(0, v−45)) × 類別（噴射與複合機 1.5、火箭 2.6）÷ clamp((R/1200)^0.35, 0.65, 1.55) |
| reqMpMax | 12 + 1.7(v−40) + 0.022(推力−1500) + 0.25(迴轉−90) + 0.4(載重−18)，限 30–170，索穆斯 ×0.95；回復門檻 = ×0.046 |
| 角色加成（選填） `[設計假設]` | `pilotBonus` 除四項倍率外，可有 `boostCostMul`（Boost 耗魔）、`mpRegenMul`（回魔）、`faultMul`（引擎升溫與故障機率）、`searchMul`（鎖定距離，及有雷達機體的搜索距離） |
| 可靠性 | 1–2 級活塞機與所有噴射／火箭加上 `jetEngine`（Boost 升溫、過熱可能熄火） |
| radar | 夜戰、各類偵察、飛行艇、連絡機、水上戰鬥機：鎖定距離 ×1.1–1.5，並有常駐偵測 2000–6000 m、2–4 個目標 |

取捨：艦載機迴轉與續航佳；陸軍機推力與載重佳；水偵／夜戰有雷達但慢；噴射／火箭極快但耗魔大且會熄火。

科技樹 `[設計假設]`：`nationality` 為樹、`category` 為分支；`tier` 1–10 只依年代（原型、噴射各 +1），前置年份不得晚於後者，價格隨階級與年份遞增。完整規則、例外（震電）與前置指定表見 `docs/10` §11。純火箭機（類別 `rocket`）曾移除（存檔版本 3 退還費用），現以研究案／架空機型的形式重新收錄，皆帶關卡門檻。新機型不要求關卡（震電等例外），噴射機不要求 `pilot.jet_test`（以魔力門檻限制）。

**跨國相容**：索穆斯機型帶 `universalAffinity`，任何角色使用都享有同國籍補正；索穆斯角色使用任何國籍機型也享有該補正。

## 3.4 `weapons`

### Schema：`weapons.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/weapons.schema.json",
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
          "id", "displayName", "kind", "slots", "dualWieldable", "requiredCharacterTag", "tags", "massKg", "ranged", "melee", "unlockCost",
          "visualId", "sfxId"
        ],
        "properties": {
          "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "displayName": {"type": "string", "minLength": 1, "maxLength": 40},
          "kind": {"type": "string", "enum": ["machine_gun", "autocannon", "anti_tank_rifle", "melee_magic"]},
          "slots": {"type": "array", "items": {"type": "string", "enum": ["main", "secondary"]}, "minItems": 1, "maxItems": 2, "uniqueItems": true},
          "dualWieldable": {"type": "boolean", "default": false},
          "requiredCharacterTag": {
            "type": ["string", "null"],
            "enum": [
              "shield.reinforced", "melee.swordsmanship", "vision.core", "precision.ballistics", "strength.superhuman", "radar.night", "storm.area",
              null
            ],
            "default": null
          },
          "tags": {"type": "array", "items": {"type": "string", "enum": ["precision"]}, "minItems": 0, "maxItems": 1, "uniqueItems": true},
          "massKg": {"type": "number", "minimum": 0.5, "maximum": 80, "default": 20, "description": "kg，單把，含滿載彈藥；飛行中不隨彈藥消耗變動"},
          "ranged": {"oneOf": [{"type": "null"}, {"$ref": "#/$defs/ranged"}]},
          "melee": {"oneOf": [{"type": "null"}, {"$ref": "#/$defs/melee"}]},
          "unlockCost": {
            "type": "object",
            "additionalProperties": false,
            "required": ["supplyPoints", "coreSalvage"],
            "properties": {
              "supplyPoints": {"type": "integer", "minimum": 0, "maximum": 99999, "default": 0},
              "coreSalvage": {"type": "integer", "minimum": 0, "maximum": 999, "default": 0}
            }
          },
          "visualId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"},
          "sfxId": {"type": "string", "pattern": "^(vis|sfx|bgm|ui)\\.[a-z0-9_.]{2,60}$"}
        },
        "allOf": [
          {
            "if": {"properties": {"kind": {"const": "melee_magic"}}},
            "then": {
              "properties": {"ranged": {"type": "null"}, "melee": {"type": "object"}, "slots": {"const": ["secondary"]}, "dualWieldable": {"const": false}}
            },
            "else": {"properties": {"ranged": {"type": "object"}, "melee": {"type": "null"}}}
          }
        ]
      }
    }
  },
  "$defs": {
    "ranged": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "damage", "ap", "coreMul", "fireRateRpm", "fireMode", "magSize", "reserveMags", "reloadSec", "heatPerShot", "coolPerSec", "dispersionDeg",
        "recoilDeg", "muzzleVelocityMps", "effectiveRangeM", "maxRangeM", "magicMpPerShot", "supplyCostPerMag", "ammoTypes"
      ],
      "properties": {
        "damage": {"type": "number", "minimum": 1, "maximum": 1000, "default": 20, "description": "HP／發，普通彈"},
        "ap": {"type": "number", "minimum": 1, "maximum": 300, "default": 20, "description": "穿甲力，單位 AV"},
        "coreMul": {"type": "number", "minimum": 0.5, "maximum": 3, "default": 1, "description": "武器核心係數"},
        "fireRateRpm": {"type": "number", "minimum": 10, "maximum": 1500, "default": 600, "description": "發／分，單槍"},
        "fireMode": {"type": "string", "enum": ["auto", "semi"], "default": "auto"},
        "magSize": {"type": "integer", "minimum": 1, "maximum": 500, "default": 100, "description": "發"},
        "reserveMags": {"type": "integer", "minimum": 0, "maximum": 20, "default": 5, "description": "備用彈匣數，雙持時為每槍"},
        "reloadSec": {"type": "number", "minimum": 0.5, "maximum": 10, "default": 3, "description": "s，換整匣"},
        "heatPerShot": {"type": "number", "minimum": 0, "maximum": 50, "default": 2, "description": "熱量／發，上限 100"},
        "coolPerSec": {"type": "number", "minimum": 1, "maximum": 60, "default": 12, "description": "熱量／s"},
        "dispersionDeg": {"type": "number", "minimum": 0, "maximum": 5, "default": 0.5, "description": "deg，散佈錐半角"},
        "recoilDeg": {"type": "number", "minimum": 0, "maximum": 15, "default": 0.4, "description": "deg／發，m_tot=100 kg 時"},
        "muzzleVelocityMps": {"type": "number", "minimum": 200, "maximum": 2000, "default": 800, "description": "m/s"},
        "effectiveRangeM": {"type": "number", "minimum": 50, "maximum": 2500, "default": 500, "description": "m"},
        "maxRangeM": {"type": "number", "minimum": 100, "maximum": 4000, "default": 1200, "description": "m，須大於 effectiveRangeM"},
        "magicMpPerShot": {"type": "number", "minimum": 0, "maximum": 20, "default": 0.5, "description": "MP／發，僅 magic 彈種"},
        "supplyCostPerMag": {"type": "integer", "minimum": 0, "maximum": 200, "default": 8, "description": "補給點數／匣，普通彈"},
        "ammoTypes": {"type": "array", "items": {"type": "string", "enum": ["ball", "api", "magic"]}, "minItems": 1, "maxItems": 3, "uniqueItems": true}
      }
    },
    "melee": {
      "type": "object",
      "additionalProperties": false,
      "required": ["damage", "ap", "coreMul", "swingSec", "rangeM", "arcDeg", "lungeM", "mpPerSwing", "clearsBolts", "clearRadiusM", "beamCutSec"],
      "properties": {
        "damage": {"type": "number", "minimum": 1, "maximum": 1000, "default": 100, "description": "HP／次"},
        "ap": {"type": "number", "minimum": 1, "maximum": 300, "default": 60, "description": "AV"},
        "coreMul": {"type": "number", "minimum": 0.5, "maximum": 3, "default": 1.5},
        "swingSec": {"type": "number", "minimum": 0.1, "maximum": 2, "default": 0.5, "description": "s／次"},
        "rangeM": {"type": "number", "minimum": 1, "maximum": 30, "default": 8, "description": "m"},
        "arcDeg": {"type": "number", "minimum": 10, "maximum": 360, "default": 120, "description": "deg"},
        "lungeM": {"type": "number", "minimum": 0, "maximum": 100, "default": 40, "description": "m，出招時的最大突進距離"},
        "mpPerSwing": {"type": "number", "minimum": 0, "maximum": 50, "default": 0, "description": "MP／次"},
        "clearsBolts": {"type": "boolean", "default": false},
        "clearRadiusM": {"type": "number", "minimum": 0, "maximum": 50, "default": 0, "description": "m"},
        "beamCutSec": {"type": "number", "minimum": 0, "maximum": 3, "default": 0, "description": "s，截斷光束的時間"}
      }
    }
  }
}
```

`kind` 決定 `ranged` 與 `melee` 哪一個有值；另一個必為 `null`。`slots` 限定可裝欄位，沒有第三個欄位。

### 完整資料：射擊武器

| 欄位 | `type99_2_2_kai` | `mg42` | `mg151_20` | `boys_at_rifle` | `lahti_l39` |
|---|---|---|---|---|---|
| `displayName` | 九九式二號二型改 | MG42 | MG151/20 | 博伊斯反戰車步槍 | Lahti L-39 |
| `kind` | machine_gun | machine_gun | autocannon | anti_tank_rifle | anti_tank_rifle |
| `slots` | main、secondary | main、secondary | main | main | main |
| `dualWieldable` | true | true | true | false | false |
| `tags` | [] | [] | [] | precision | precision |
| `massKg` | 22 | 14 | 46 | 17.5 | 52 |
| `damage` | 24 | 17 | 36 | 220 | 300 |
| `ap` | 22 | 18 | 34 | 90 | 120 |
| `coreMul` | 1 | 1.05 | 1.1 | 1.6 | 1.6 |
| `fireRateRpm` | 750 | 1200 | 700 | 30 | 45 |
| `fireMode` | auto | auto | auto | semi | semi |
| `magSize` | 100 | 200 | 150 | 5 | 10 |
| `reserveMags` | 9 | 7 | 5 | 9 | 4 |
| `reloadSec` | 2.8 | 3.4 | 4 | 3 | 4.5 |
| `heatPerShot` | 2 | 1.4 | 2.9 | 8 | 16 |
| `coolPerSec` | 13 | 14 | 15 | 10 | 10 |
| `dispersionDeg` | 0.55 | 0.75 | 0.6 | 0.08 | 0.12 |
| `recoilDeg` | 0.42 | 0.3 | 0.8 | 4 | 5.5 |
| `muzzleVelocityMps` | 800 | 750 | 780 | 850 | 800 |
| `effectiveRangeM` | 500 | 400 | 600 | 1200 | 1400 |
| `maxRangeM` | 1200 | 1000 | 1400 | 2500 | 2600 |
| `magicMpPerShot` | 0.5 | 0.3 | 0.8 | 6 | 8 |
| `supplyCostPerMag` | 8 | 8 | 20 | 10 | 24 |
| `ammoTypes` | ball、api、magic | ball、api、magic | ball、api、magic | ball、api、magic | ball、api、magic |
| `unlockCost.supplyPoints` | 0 | 800 | 3500 | 0 | 4000 |
| `unlockCost.coreSalvage` | 0 | 0 | 6 | 0 | 8 |

註：`type99_2_2_kai` 的 `magSize`（100）與 `massKg`（22）是遊戲設定值。作品未記載彈匣容量與攜行重量；史實的九九式二號為 20 mm 機砲，數值與此不同（`06` §2.2）。

### 完整資料：近戰魔導武裝

| 欄位 | `fuso_gunto` | `reppumaru` |
|---|---|---|
| `displayName` | 扶桑刀 | 烈風丸 |
| `slots` | secondary | secondary |
| `requiredCharacterTag` | melee.swordsmanship | melee.swordsmanship |
| `massKg` | 1.5 | 1.6 |
| `damage` | 110 | 320 |
| `ap` | 60 | 200 |
| `coreMul` | 1.2 | 1.5 |
| `swingSec` | 0.45 | 0.5 |
| `rangeM` | 8 | 12 |
| `arcDeg` | 110 | 140 |
| `lungeM` | 25 | 40 |
| `mpPerSwing` | 2 | 10 |
| `clearsBolts` | false | true |
| `clearRadiusM` | 0 | 15 |
| `beamCutSec` | 0 | 0.6 |
| `unlockCost.supplyPoints` | 0 | 2500 |
| `unlockCost.coreSalvage` | 0 | 6 |

未列欄位：`requiredCharacterTag` 在射擊武器為 `null`；近戰武器 `kind` 為 `melee_magic`、`dualWieldable` 為 `false`、`tags` 為 `[]`；`visualId`、`sfxId` 為 `vis.weapon.`、`sfx.weapon.` 加上 `id`。

- `fuso_gunto`（扶桑刀）不在需求清單中，是為了讓美緒在研發烈風丸之前有合理的初始副武器而加入 `[設計假設]`。
- 九九式與 MG42 可裝在副武器欄，提供沒有劍術的角色一個以重量換火力的選項。
- 烈風丸的耗魔很高（每次 10 MP），對應原著中它會大量汲取使用者魔力的設定。

### 範例

```json
[
  {
    "id": "mg42",
    "displayName": "MG42",
    "kind": "machine_gun",
    "slots": ["main", "secondary"],
    "dualWieldable": true,
    "requiredCharacterTag": null,
    "tags": [],
    "massKg": 14,
    "ranged": {
      "damage": 17,
      "ap": 18,
      "coreMul": 1.05,
      "fireRateRpm": 1200,
      "fireMode": "auto",
      "magSize": 200,
      "reserveMags": 7,
      "reloadSec": 3.4,
      "heatPerShot": 1.4,
      "coolPerSec": 14,
      "dispersionDeg": 0.75,
      "recoilDeg": 0.3,
      "muzzleVelocityMps": 750,
      "effectiveRangeM": 400,
      "maxRangeM": 1000,
      "magicMpPerShot": 0.3,
      "supplyCostPerMag": 8,
      "ammoTypes": ["ball", "api", "magic"]
    },
    "melee": null,
    "unlockCost": {"supplyPoints": 800, "coreSalvage": 0},
    "visualId": "vis.weapon.mg42",
    "sfxId": "sfx.weapon.mg42"
  },
  {
    "id": "boys_at_rifle",
    "displayName": "博伊斯反戰車步槍",
    "kind": "anti_tank_rifle",
    "slots": ["main"],
    "dualWieldable": false,
    "requiredCharacterTag": null,
    "tags": ["precision"],
    "massKg": 17.5,
    "ranged": {
      "damage": 220,
      "ap": 90,
      "coreMul": 1.6,
      "fireRateRpm": 30,
      "fireMode": "semi",
      "magSize": 5,
      "reserveMags": 9,
      "reloadSec": 3.0,
      "heatPerShot": 8,
      "coolPerSec": 10,
      "dispersionDeg": 0.08,
      "recoilDeg": 4.0,
      "muzzleVelocityMps": 850,
      "effectiveRangeM": 1200,
      "maxRangeM": 2500,
      "magicMpPerShot": 6,
      "supplyCostPerMag": 10,
      "ammoTypes": ["ball", "api", "magic"]
    },
    "melee": null,
    "unlockCost": {"supplyPoints": 0, "coreSalvage": 0},
    "visualId": "vis.weapon.boys_at_rifle",
    "sfxId": "sfx.weapon.boys_at_rifle"
  },
  {
    "id": "reppumaru",
    "displayName": "烈風丸",
    "kind": "melee_magic",
    "slots": ["secondary"],
    "dualWieldable": false,
    "requiredCharacterTag": "melee.swordsmanship",
    "tags": [],
    "massKg": 1.6,
    "ranged": null,
    "melee": {
      "damage": 320,
      "ap": 200,
      "coreMul": 1.5,
      "swingSec": 0.5,
      "rangeM": 12,
      "arcDeg": 140,
      "lungeM": 40,
      "mpPerSwing": 10,
      "clearsBolts": true,
      "clearRadiusM": 15,
      "beamCutSec": 0.6
    },
    "unlockCost": {"supplyPoints": 2500, "coreSalvage": 6},
    "visualId": "vis.weapon.reppumaru",
    "sfxId": "sfx.weapon.reppumaru"
  }
]
```

## 3.5 `ammo_types`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/ammo_types.schema.json",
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
        "required": ["id", "displayName", "apMul", "armorMul", "coreMul", "heatMul", "costMul", "usesMagicMp"],
        "properties": {
          "id": {"type": "string", "enum": ["ball", "api", "magic"]},
          "displayName": {"type": "string", "minLength": 1, "maxLength": 24},
          "apMul": {"type": "number", "minimum": 0.5, "maximum": 2, "default": 1, "description": "k_ap"},
          "armorMul": {"type": "number", "minimum": 0.5, "maximum": 2, "default": 1, "description": "k_armor"},
          "coreMul": {"type": "number", "minimum": 0.5, "maximum": 2, "default": 1, "description": "k_core"},
          "heatMul": {"type": "number", "minimum": 0.5, "maximum": 2, "default": 1, "description": "k_heat"},
          "costMul": {"type": "number", "minimum": 1, "maximum": 5, "default": 1, "description": "補給費倍率"},
          "usesMagicMp": {"type": "boolean", "default": false}
        }
      }
    }
  }
}
```

完整資料為 `02` §2.10 的彈種修正係數表。範例：

```json
[
  {
    "id": "api",
    "displayName": "徹甲燃燒彈（API）",
    "apMul": 1.35,
    "armorMul": 1.1,
    "coreMul": 0.9,
    "heatMul": 1.15,
    "costMul": 1.5,
    "usesMagicMp": false
  },
  {
    "id": "magic",
    "displayName": "魔力凝聚彈",
    "apMul": 1.15,
    "armorMul": 1.0,
    "coreMul": 1.5,
    "heatMul": 1.0,
    "costMul": 1.2,
    "usesMagicMp": true
  }
]
```

## 3.6 `upgrades`

### Schema：`upgrades.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "sw/upgrades.schema.json",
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
        "required": ["id", "displayName", "target", "appliesToKinds", "maxLevel", "effects", "unlockAmmoByLevel", "costByLevel"],
        "properties": {
          "id": {"type": "string", "pattern": "^[a-z][a-z0-9_]{2,47}$"},
          "displayName": {"type": "string", "minLength": 1, "maxLength": 24},
          "target": {"type": "string", "enum": ["striker", "weapon"]},
          "appliesToKinds": {
            "type": "array",
            "items": {"type": "string", "enum": ["machine_gun", "autocannon", "anti_tank_rifle"]},
            "minItems": 0,
            "maxItems": 3,
            "uniqueItems": true,
            "description": "target=striker 時必為空陣列"
          },
          "maxLevel": {"type": "integer", "minimum": 1, "maximum": 5, "default": 5},
          "effects": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["stat", "op", "valueByLevel"],
              "properties": {
                "stat": {
                  "type": "string",
                  "enum": [
                    "boostMpPerSec", "coolPerSec", "heatPerShot", "magSize", "massKg", "maxSpeedMps", "mpRegenPerSec", "reloadSec", "reqMagic",
                    "shieldStrength", "thrustN", "turnRateDegPerSec"
                  ]
                },
                "op": {"type": "string", "enum": ["mul", "add"], "default": "mul"},
                "valueByLevel": {"type": "array", "items": {"type": "number", "minimum": -50, "maximum": 50, "default": 1}, "minItems": 1, "maxItems": 5}
              }
            },
            "minItems": 0,
            "maxItems": 4
          },
          "unlockAmmoByLevel": {"type": "array", "items": {"type": "string", "enum": ["ball", "api", "magic"]}, "minItems": 0, "maxItems": 5},
          "costByLevel": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["supplyPoints", "coreSalvage"],
              "properties": {
                "supplyPoints": {"type": "integer", "minimum": 0, "maximum": 99999, "default": 0},
                "coreSalvage": {"type": "integer", "minimum": 0, "maximum": 999, "default": 0}
              }
            },
            "minItems": 1,
            "maxItems": 5
          }
        }
      }
    }
  }
}
```

套用規則見 `02` §2.1。`unlockAmmoByLevel[i]` 是達到 `i+1` 級時可用的彈種；普通彈恆可用。有效彈種還必須在武器的 `ammoTypes` 內。`reqMagic` 同時影響 `reqMpMax` 與 `reqMpRegenPerSec`。改裝等級依**機型／武器型號**保存，不依角色保存。沒有降級或退款；近戰魔導武裝不可改裝。

### 等級曲線與代價

表內為各等級總值：

| 改裝 | stat | op | Lv1 | Lv2 | Lv3 | Lv4 | Lv5 | 性質 |
|---|---|---|---|---|---|---|---|---|
| 引擎調校 | `thrustN` | mul | 1.03 | 1.06 | 1.09 | 1.12 | 1.15 | 效益 |
| 引擎調校 | `boostMpPerSec` | mul | 1.02 | 1.04 | 1.06 | 1.08 | 1.1 | 代價 |
| 引擎調校 | `massKg` | add | 0.3 | 0.6 | 0.9 | 1.2 | 1.5 | 代價 |
| 翼面強化 | `turnRateDegPerSec` | mul | 1.025 | 1.05 | 1.075 | 1.1 | 1.12 | 效益 |
| 翼面強化 | `maxSpeedMps` | mul | 0.995 | 0.99 | 0.985 | 0.98 | 0.975 | 代價 |
| 翼面強化 | `massKg` | add | 0.4 | 0.8 | 1.2 | 1.6 | 2 | 代價 |
| 魔力迴路 | `reqMagic` | mul | 0.97 | 0.94 | 0.91 | 0.88 | 0.85 | 效益 |
| 魔力迴路 | `mpRegenPerSec` | mul | 1.02 | 1.04 | 1.06 | 1.08 | 1.1 | 效益 |
| 魔力迴路 | `thrustN` | mul | 0.99 | 0.98 | 0.97 | 0.96 | 0.95 | 代價 |
| 出力擴大器 | `shieldStrength` | mul | 1.05 | 1.1 | 1.15 | 1.2 | 1.25 | 效益 |
| 出力擴大器 | `maxSpeedMps` | mul | 1.012 | 1.024 | 1.036 | 1.048 | 1.06 | 效益 |
| 出力擴大器 | `reqMagic` | mul | 1.03 | 1.06 | 1.09 | 1.12 | 1.15 | 代價 |
| 彈種切換 | `massKg` | mul | 1.01 | 1.02 | — | — | — | 代價 |
| 供彈系統 | `magSize` | mul | 1.1 | 1.2 | 1.3 | 1.4 | 1.5 | 效益 |
| 供彈系統 | `reloadSec` | mul | 0.96 | 0.92 | 0.88 | 0.84 | 0.8 | 效益 |
| 供彈系統 | `massKg` | mul | 1.03 | 1.06 | 1.09 | 1.12 | 1.15 | 代價 |
| 槍管冷卻 | `coolPerSec` | mul | 1.1 | 1.2 | 1.3 | 1.4 | 1.5 | 效益 |
| 槍管冷卻 | `heatPerShot` | mul | 0.98 | 0.96 | 0.94 | 0.92 | 0.9 | 效益 |
| 槍管冷卻 | `massKg` | mul | 1.02 | 1.04 | 1.06 | 1.08 | 1.1 | 代價 |

| 改裝 | 目標 | Lv1 補給／殘骸 | Lv2 | Lv3 | Lv4 | Lv5 |
|---|---|---|---|---|---|---|
| `engine_tuning` 引擎調校 | striker | 300／0 | 600／0 | 1000／2 | 1600／6 | 2400／12 |
| `wing_reinforcement` 翼面強化 | striker | 300／0 | 600／0 | 1000／2 | 1600／6 | 2400／12 |
| `magic_circuit` 魔力迴路 | striker | 300／0 | 600／0 | 1000／2 | 1600／6 | 2400／12 |
| `output_amplifier` 出力擴大器 | striker | 300／0 | 600／0 | 1000／2 | 1600／6 | 2400／12 |
| `ammo_conversion` 彈種切換 | weapon | 500／0 | 1500／2 | — | — | — |
| `feed_system` 供彈系統 | weapon | 200／0 | 400／0 | 700／1 | 1100／3 | 1600／6 |
| `barrel_cooling` 槍管冷卻 | weapon | 200／0 | 400／0 | 700／1 | 1100／3 | 1600／6 |

| 改裝 | 工程內容 | 取捨 |
|---|---|---|
| 引擎調校 | 調整魔導引擎進氣與轉速上限 | 推力上升，Boost 更耗魔、略增重 |
| 翼面強化 | 補強翼面與控制面 | 迴轉上升，極速下降、增重 |
| 魔力迴路 | 改善魔力傳導效率 | 降低門檻、提升回魔，推力下降 |
| 出力擴大器 | 提高魔力輸出上限 | 護盾與極速上升，魔力門檻提高 |
| 彈種切換 | 更換供彈導槽與裝藥規格；Lv1 解鎖 API，Lv2 解鎖魔力凝聚彈 | 略增重，彈種本身另有過熱、耗魔與補給費代價 |
| 供彈系統 | 加大彈鼓／彈鏈與快速換彈 | 彈匣與換彈改善，增重 |
| 槍管冷卻 | 散熱套筒與重槍管 | 冷卻改善，增重 |

### 範例

```json
[
  {
    "id": "output_amplifier",
    "displayName": "出力擴大器",
    "target": "striker",
    "appliesToKinds": [],
    "maxLevel": 5,
    "effects": [
      {"stat": "shieldStrength", "op": "mul", "valueByLevel": [1.05, 1.1, 1.15, 1.2, 1.25]},
      {"stat": "maxSpeedMps", "op": "mul", "valueByLevel": [1.012, 1.024, 1.036, 1.048, 1.06]},
      {"stat": "reqMagic", "op": "mul", "valueByLevel": [1.03, 1.06, 1.09, 1.12, 1.15]}
    ],
    "unlockAmmoByLevel": [],
    "costByLevel": [
      {"supplyPoints": 300, "coreSalvage": 0},
      {"supplyPoints": 600, "coreSalvage": 0},
      {"supplyPoints": 1000, "coreSalvage": 1},
      {"supplyPoints": 1600, "coreSalvage": 2},
      {"supplyPoints": 2400, "coreSalvage": 4}
    ]
  },
  {
    "id": "ammo_conversion",
    "displayName": "彈種切換",
    "target": "weapon",
    "appliesToKinds": ["machine_gun", "autocannon", "anti_tank_rifle"],
    "maxLevel": 2,
    "effects": [{"stat": "massKg", "op": "mul", "valueByLevel": [1.01, 1.02]}],
    "unlockAmmoByLevel": ["api", "magic"],
    "costByLevel": [{"supplyPoints": 500, "coreSalvage": 0}, {"supplyPoints": 1500, "coreSalvage": 2}]
  }
]
```

## 3.7 整備庫規則

### 配裝驗證

依序檢查，全部錯誤一起顯示；有任何錯誤就不能出擊：

| 錯誤碼 | 條件 |
|---|---|
| `E_NOT_UNLOCKED` | 角色、機型、武器或所選彈種尚未解鎖 |
| `E_RESERVED_CHARACTER` | 角色為 `reserved` |
| `E_SLOT_MISMATCH` | 武器的 `slots` 不含該欄位 |
| `E_DUAL_NOT_ALLOWED` | `dualWield = true` 但主武器不可雙持，或角色沒有 `weapon.dual` 標籤 |
| `E_TAG_REQUIRED` | 角色缺少 `requiredCharacterTag` |
| `E_SECONDARY_AMMO` | 副武器為槍械但 `secondaryAmmoType` 為 `null`，或近戰／空欄卻有彈種 |
| `E_TWR_TOO_LOW` | `TWR < flight.twrMinSortie` |

主武器與副武器可以是同一型號，視為兩件獨立裝備；它不是雙持。魔力過載不是錯誤，只需玩家確認一次警告。`TWR` 在 1.0 至 1.3 間可以出擊，面板顯示「沉重」。

### 任務出擊限定（`missions.json` 選填 `restrictions`）`[設計假設]`

省略的欄位不限制；`src/hangar/sortieRules.ts` 為唯一判定處。

| 欄位 | 意義 |
|---|---|
| `leaderIds` | 可出戰的主角。目前角色在名單內就由她出擊，否則改由名單中第一位已加入者，使用她自己保存的配裝 |
| `wingmen.max` | 僚機上限，0 為單機出擊；省略 `wingmen` 時照一般規則（`chooseWingmen`） |
| `wingmen.fixedIds` | 必定同行，主角本人除外；不需已加入，也不受「僚機同行」設定影響 |
| `wingmen.poolIds` | 補滿上限時可選的已加入角色；省略為一般人選，`[]` 為只帶固定僚機 |
| `strikerIds` | 只能使用這些已擁有的機型 |
| `loanStrikerId` | 任務借用：出擊時強制換上，不需解鎖、不寫入解鎖清單、改裝紀錄與配裝；與 `strikerIds` 互斥 |

例：利巴烏的三羽烏可寫成 `leaderIds` 與 `wingmen.fixedIds` 都是三人、`max: 2`、`poolIds: []`，任一人當主角時另外兩人就是僅有的僚機。

出擊前先檢查限定，再檢查配裝（借用機視為已擁有）：

| 錯誤碼 | 條件 |
|---|---|
| `E_LEADER_RESTRICTED` | 主角不在 `leaderIds`，或名單中沒有已加入的角色 |
| `E_STRIKER_RESTRICTED` | 實際出擊的機型不是借用機，或不在 `strikerIds` |

整備庫簡報、再次出擊、下一關與開發用網址都經同一檢查；`main.ts` 啟動模擬前再檢查一次，不符就拒絕出擊並顯示原因。任務卡片與簡報列出每條限定。

`sideStory: true` 的任務為角色支線：任務頁以支線分頁獨立顯示，不進主線章節、`nextMission`、訓練加成與角色加入；「下一關」只在同一條支線內前進。V-19：支線的 `prerequisiteMissionId` 不可為空、不可為無盡模式，主線任務不可以支線為前置，角色、機型與奧義的 `requiresMissionId` 不可指向支線；`restrictions` 的角色與機型須存在，`leaderIds`、`poolIds` 須為 `mvp`，固定僚機扣掉主角後不超過 `max`，限定主角須能使用借用機（`requiredCharacterTag`）。

| 支線 | 任務 | 內容 |
|---|---|---|
| 夏莉的高速截擊（`mission_26` 通關後開放，依序解鎖；限定夏莉、單機、借用 XJ-46） | `mission_side_charlotte_01` 試飛：野兔離地 | 偵察三點，熟悉推力延遲與過熱 |
| | `mission_side_charlotte_02` 追擊：疾行體 | 敵速 ×1.35，擊落 8 架疾行體 |
| | `mission_side_charlotte_03` 截擊：高速轟炸體 | 敵速 ×1.8，擊落 2 架層艙轟炸體 |

劇情為本作原創，只參考原作第三季第 4 話高速轟炸型的氛圍。可通關性由 `tests/unit/sideStory.test.ts` 的簡易機器人確認（瞄準誤差 2.3°、不用護盾與閃避，三個亂數種子都在 B 評價時間的 1.5 倍內通關）。

### 交易

`unlock` 與 `upgrade` 都需檢查：資料存在、前置條件、尚未擁有或未達 `maxLevel`、資源足夠。任何一項失敗即以 `hangar:transactionRejected` 回報，`reason` 為 `not_found`、`prerequisite`、`already_owned`、`max_level` 或 `insufficient`。資源不得為負。

### 即時配裝面板（必須顯示）

選取或預覽任何裝備、彈種、改裝時，100 ms 內更新，並列出目前值、預覽值與差異。面板與出擊必須使用同一份 `stats` 函式。

| 指標 | 公式 | 顯示 |
|---|---|---|
| 推重比 | `TWR`（`02` §2.4） | 兩位小數。< 1 禁止出擊；< 1.3 沉重；< 2.5 標準；其餘輕快 |
| 魔力負載狀態 | `L`、`loadState`（`02` §2.6） | 百分比與安全／警告／過載；過載時附 `K_mp`、`K_sh`、`K_rg` |
| 破甲效率 | `DPS_armor`，基準裝甲 `combat.refArmorValue` | 瞬間值與持續值，另列「標準貫穿裝甲」＝`ap × k_ap` |
| 對核心火力 | `DPS_core` | 瞬間值與持續值 |

```text
rps        = W.fireRateRpm / 60
DPS_armor  = n × W.damage × A.armorMul × η(W.ap × A.apMul / combat.refArmorValue) × rps
DPS_core   = n × W.damage × A.coreMul × W.coreMul × rps

t_mag      = magSize_eff / rps                              magSize_eff = floor(W.magSize × U×(magSize))
u_mag      = t_mag / (t_mag + W.reloadSec × U×(reloadSec))
h          = W.heatPerShot × U×(heatPerShot) × A.heatMul
u_heat     = min(1, W.coolPerSec × U×(coolPerSec) / max(h × rps, 0.000001))
u          = min(u_mag, u_heat)
持續值      = 瞬間值 × u
```

`u` 是比較用估計，不影響戰鬥。面板以主武器與目前彈種計算；副武器近戰另列每次對裝甲與核心的傷害。面板另可顯示極速、加速度、迴轉率、Boost 耗魔、後座與散佈，但上述四項必須在不捲動的情況下可見。狀態除了顏色，也必須有文字與圖示。

**飛行腳 3D 預覽** [設計假設]：配裝的「飛行腳」頁與研發的國家樹，面板最上方顯示目前選看機型（含未解鎖）的左右飛行腳，斜俯視、緩慢旋轉，可左右拖曳（滑鼠另可上下改變仰角）。`render/unitPreview.ts` 使用與出擊相同的 `AssetLibrary` 模型；`ui/screens/unitViewer.ts` 在 3D 模組載入後才開啟，離開該頁或出擊時釋放模型並交還 WebGL context。捲出畫面時不算繪；系統要求減少動態時只在拖曳時重畫；沒有 WebGL 時不顯示。高度 420 px 以下的畫面縮小預覽，使上述四項仍不需捲動。

| 案例 | 配裝 | TWR | L | 破甲 瞬間／持續 | 標準貫穿 AV | 核心 瞬間／持續 |
|---|---|---|---|---|---|---|
| TC-A | 芳佳＋零戰二二型甲＋九九式 | 1.81 | 36% 安全 | 235／122 | 22.0 | 300／156 |
| TC-B | 芳佳＋震電＋九九式 | 3.23 | 91% 警告 | 235／122 | 22.0 | 300／156 |
| TC-C | 美緒＋震電＋九九式＋烈風丸 | 3.19 | 162% 過載 | 235／122 | 22.0 | 300／156 |
| TC-D | 莉涅特＋噴火 Mk.IX＋博伊斯 | 2.30 | 71% 安全 | 138／106 | 90.0 | 176／135 |
| TC-E | 莉涅特＋噴火 Mk.XXII＋博伊斯 | 3.08 | 107% 過載 | 138／106 | 90.0 | 176／135 |
| TC-F | 芳佳＋Fw190D-9＋雙持 MG42（無怪力） | 2.67 | 72% 安全 | 183／80 | 16.0 | 468／205 |
| TC-G | 測試怪力角色＋Fw190D-9＋單持 MG42 | 3.06 | 84% 安全 | 92／40 | 16.0 | 234／102 |
| TC-H | 測試怪力角色＋Fw190D-9＋雙持 MG42 | 2.67 | 84% 安全 | 183／80 | 16.0 | 468／205 |
| TC-I | 芳佳＋零戰二二型甲＋雙持 MG151/20 | 1.04 | 36% 安全 | 1050／466 | 34.0 | 924／410 |
| TC-J | 莉涅特＋噴火 Mk.IX＋Lahti L-39 | 1.68 | 71% 安全 | 281／210 | 120.0 | 360／269 |

### 樹狀介面（配裝／研發／改裝）與角色清單

佈局由 `src/hangar/tree.ts` 純函式推導，只影響顯示；解鎖、費用與配裝規則仍以 `hangar/rules` 與 `transactions` 為準。

| 頁面 | 欄 | 列 | 連線 |
|---|---|---|---|
| 研發・各國飛行腳 | 分類（艦載、陸基、重戰・夜戰、噴射、水上、偵察） | 年份，由上到下不遞減；機體少的相鄰年份共用一列，列首標「起–迄」 | 每條前置一條，另加母型到資料夾 |
| 研發・武器 | `kind` | `weapons[].tier`（選填 1–4，預設 1） | 無（武器沒有前置） |
| 配裝・飛行腳 | 同研發頁（一次一國） | 同研發頁 | 同研發頁 |
| 配裝・主武器／副武器 | `kind`（副武器另有「無」欄） | `weapons[].tier` | 無 |
| 配裝・彈種與雙持 | 分支 | 第一列為裝備中的武器，第二列為彈種與雙持 | 武器到各選項 |
| 改裝（選定裝備） | 每個 upgrade 一欄 | 等級，I 在最下方 | 由下往上串接 |

節點狀態：裝備中、已解鎖、可研發、資源不足、前置未滿足、任務鎖定。樹可雙向捲動（拖曳或捲軸），欄與階級標頭固定。方向鍵與手把十字鍵優先沿連線移動，走到邊緣時移出樹。研發頁點未研發節點開研發確認；點已擁有或裝備中的節點只顯示資訊並提供「前往配裝」，不直接換裝。出戰角色國籍沒有機型時顯示第一個分頁。

**各國飛行腳版面**：同分類同年有多架時最多並排 2 欄，只在能讓整棵樹變矮時才加欄。有隊長／航空隊機的母型固定在該分類第一欄，隊長機獨占其右側一欄。資料夾卡自成矮列，只有資料夾的欄縮窄。連線走卡片間隙。第一次開啟、或裝備機體已改變時，捲到裝備中的機體；研發頁預設開啟裝備中機體的國家。

**改型折疊**（`10` §3）：樹上平常只列母型與獨立機。有改型的母型正下方有一張資料夾卡（節點 id `family:<母型id>`），顯示「已取得／總數」、裝備中與目前角色專用機；點擊、Enter 或手把 A 展開，改型接在資料夾下方同一欄（依 `tier`、`year`、資料順序），沿用母型的分類與階級帶，卡片自行標階級。一次只展開一個家族。未手動操作過的國家自動展開裝備中改型的家族，換角色時重置；此狀態不寫入存檔。卡片標題以 `【改】【隊】【王】【試】` 區分類別（邊框另有樣式），目前角色有加成者加「★」，詳細面板列出母型、專用加成與噴射缺點。

配裝分頁不再列角色。「角色」分頁不用科技樹，是依國籍分組的卡片清單（組標題為國籍），保留鎖定條件、固有魔法與詳情；右側面板顯示角色詳情。

新增裝備只需改資料：欄、列與連線由 `nationality`、`kind`、`tier`、`prerequisiteStrikerIds`、`slots` 推導。新的國籍或武器類別仍需在 schema 與 `labels.ts` 補名稱；飛行腳 `tier` 上限為 10（schema），武器仍為 4。

## 3.8 原著考據狀態

依 `06_lore_verification.md`（2026-12-26）更新。

| 項目 | 狀態 |
|---|---|
| 芳佳曾使用零戰系、紫電改與震電；主武裝為九九式二號二型改；固有魔法為治癒 | 確認；作品中的九九式為 13 mm 機槍，與史實同名 20 mm 機砲不同 |
| 美緒具有魔眼、使用扶桑刀與烈風丸 | 魔眼確認；刀的名稱部分確認（官方角色頁只列「扶桑刀」，日文維基記載第 2 期為扶桑刀「烈風丸」） |
| 美緒護盾能力因年齡衰退 | 查無可靠來源；視為遊戲設定 |
| 莉涅特使用噴火系與博伊斯反戰車步槍 | 確認 |
| 莉涅特固有魔法名稱 | 採用「彈道安定」（官方角色頁；日文維基另有「射撃弾道安定」寫法）；`bullet_time` 子彈時間是遊戲化呈現 |
| 九九式的彈匣容量與攜行重量 | 作品查無可靠來源；本作數值為遊戲設定值 |
| 三人的使魔（豆柴、杜賓犬、蘇格蘭摺耳貓） | 採用；本次未核對 |
| Lahti L-39 在原著中的使用者 | 查無可靠來源；史實為芬蘭武器，MVP 為無使用者限制的研發武器 |
| 各飛行腳的推力、質量、魔力門檻 | 遊戲設定值，無原著來源 |
| 中文譯名（角色、國名、機型） | 查無官方台灣譯名來源；發行前以採用的授權譯名統一替換 `displayName`。人名中點統一用「・」 |

期別差異：

- 坂本美緒：官方第 2 期的後期機型為紫電改五型（N1K5-J，史實為未完成的試製機）；本作以 `n1k2j_shidenkai`（N1K2-J）代用。
- 莉涅特：第 1 期使用噴火式 Mk.IX，第 2 期使用 Mk.22（即 `spitfire_mk22`）；本作預設配裝為 Mk.IX。

## 增補：新欄位與整備庫顯示 `[設計假設]`

| 檔案 | 欄位 | 型別與區間 | 預設 |
|---|---|---|---|
| characters | requiresMissionId | 任務 id 或 null | null |
| characters | shieldMpMul | 0.1–1 | 1 |
| characters | shieldCoverM | 0–500 | 0 |
| weapons | ultimate | displayName、requiresMissionId、usesPerSortie 1–9、chargeSec 0.1–5、damage、ap 0–1000、coreMul 0–10、rangeM 10–500、arcDeg 5–180 | 無 |

- 解鎖分組：mission_01 → perrine_clostermann、charlotte_yeager、francesca_lucchini；mission_02 → gertrud_barkhorn、erica_hartmann、minna_wilcke；mission_03 → sanya_litvyak、eila_juutilainen。
- 配發裝備只在擁有者已加入時視為持有。
- 驗證：任務 id 必須存在（V-03）；至少一名角色開局可用、`ultimate` 只能在近戰武器（V-06）。
- 整備庫：未加入角色顯示停用按鈕與「通關某任務後加入」；有 `shieldMpMul < 1` 的角色顯示護盾特長；帶 `ultimate` 的武器顯示次數或解鎖條件。

## 增補：付費機槍定位 `[設計假設]`

免費的九九式不變（前 8 關難度不變），付費機槍調高到至少在一個面向勝過它。數值為單持、普通彈、未改裝，沿用 §3.7 的估算（裝甲以 AV 25 計）；九九式為裝甲瞬 235／續 122、核心瞬 300／續 156、22 kg。

| 武器 | damage | ap | coreMul | 其他變更 | 裝甲 瞬／續 | 核心 瞬／續 | 勝過九九式之處 |
|---|---|---|---|---|---|---|---|
| MG42 | 17 | 18 | 1.05 | heatPerShot 1.4 | 169／84 | 357／179 | 露出的核心與輕裝甲、14 kg；攻堅仍弱 |
| MG131 | 21 | 23 | 0.95 | — | 270／157 | 299／175 | 持續破甲、17 kg；射程較短 |
| Bren Mk1 | 26 | 26 | 0.9 | reloadSec 2.2 | 232／144 | 195／121 | 精準、不過熱、穿甲、10 kg |
| M1919A6 | 26 | 25 | 0.95 | — | 217／191 | 206／182 | 機槍中持續火力最高、不過熱 |
| BAR | 30 | 26 | 0.9 | — | 295／147 | 247／123 | 瞬間破甲、8.8 kg；彈匣小 |
| DP-28 | 27 | 25 | 0.95 | — | 247／160 | 235／152 | 持續破甲、11.5 kg |
| Suomi M1931 | 18 | 10 | 1.25 | heatPerShot 1.2 | 26／17 | 319／210 | 近距離核心、4.6 kg |
| MP40 | 18 | 10 | 1.25 | — | 16／10 | 195／126 | 4 kg、不過熱 |
| M1911A1 | 30 | 14 | 1.3 | — | 31／15 | 195／91 | 1.1 kg 副武器 |

`02`、`04`、`05` 與 §3.7 的 MG42 黃金表以舊值推導，由 `tests/fixtures/weapons.golden.json` 固定；實際數值以本表與 `data/weapons.json` 為準。

## 增補：整備庫搜尋、任務頁與結算 `[設計假設]`

- **搜尋・篩選**：配裝與研發的飛行腳頁，籌碼列第一項開啟；取代科技樹、跨全部國家。以空白分隔的每個詞都要符合名稱、id、國家、分類、年份、類別或專用角色（忽略全半形、大小寫與標點）。篩選：全部、已擁有、可研發、差資源、專用機；排序：階級、極速、迴轉、推重、負重、費用。先畫 60 張，其餘按「顯示更多」。卡片列出與裝備機的極速（km/h）、迴轉、負重差。
- 邏輯在純函式 `src/ui/screens/strikerFilter.ts`。輸入時只重畫結果區，不更換輸入框，輸入法不會中斷；Enter 跳到第一張結果，Escape 或手把 B 回科技樹；手把以籌碼操作（無文字輸入）。
- **研發視窗**：缺前置時有「查看前置」；從搜尋開啟時有「科技樹位置」。
- **任務頁**：一次一章，預設為下次出擊所在章；卡片顯示獎勵、首次通關加入的角色與開放架數。再按一次已選任務即開簡報。
- **角色頁**：全部／已加入／未加入篩選、與目前角色的 HP、魔力、回魔、護盾比較，以及目前角色專用機的捷徑。
- **結算**：成功且有後續任務時「下一關」（開簡報）為預設焦點，並有「再次出擊」；失敗時只有「再次出擊」。再次出擊直接起飛，配裝不合規或過載時改開簡報。出擊時按住未放的 Space／Enter 不會觸發。
