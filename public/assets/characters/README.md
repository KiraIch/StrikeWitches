# 角色 VRM 模型資料夾說明

本遊戲支援逐步將角色從程式生成模型遷移為 VRM 模型（支援 VRM 0.x 與 VRM 1.0）。  
只要某位角色尚未放置或註冊 `.vrm` 檔案，或載入失敗，遊戲會自動退回原本的程式生成魔女模型，不影響遊玩。

## 路徑規則

所有角色 VRM 模型皆依所屬航空團分類存放：

```text
public/assets/characters/<unit>/<characterId>.vrm
```

`data/assets.json` 中 `source.url` 使用相對於 `public/assets/` 的路徑：

```text
characters/<unit>/<characterId>.vrm
```

## 資料夾一覽

| 資料夾 | 說明 | 目前角色數 |
| --- | --- | --- |
| `501/` | 第501統合戰鬥航空團 | 11 |
| `502/` | 第502統合戰鬥航空團 | 9 |
| `503/` | 第503統合戰鬥航空團（預留） | 0 |
| `504/` | 第504統合戰鬥航空團（預留） | 0 |
| `505/` | 第505統合戰鬥航空團（預留） | 0 |
| `506/` | 第506統合戰鬥航空團（預留） | 0 |
| `507/` | 第507統合戰鬥航空團（預留） | 0 |
| `508/` | 第508統合戰鬥航空團 | 1 |
| `other/` | 未分類或其他所屬（預留） | 0 |

## 目前角色清單與預期路徑

### 501（第501統合戰鬥航空團）

| 角色 ID | 名稱 | 預期 VRM 路徑 |
| --- | --- | --- |
| `miyafuji_yoshika` | 宮藤芳佳 | `public/assets/characters/501/miyafuji_yoshika.vrm` |
| `sakamoto_mio` | 坂本美緒 | `public/assets/characters/501/sakamoto_mio.vrm` |
| `lynette_bishop` | 莉涅特・畢曉普 | `public/assets/characters/501/lynette_bishop.vrm` |
| `minna_wilcke` | 米娜 | `public/assets/characters/501/minna_wilcke.vrm` |
| `gertrud_barkhorn` | 巴克霍隆 | `public/assets/characters/501/gertrud_barkhorn.vrm` |
| `erica_hartmann` | 哈特曼 | `public/assets/characters/501/erica_hartmann.vrm` |
| `charlotte_yeager` | 夏莉 | `public/assets/characters/501/charlotte_yeager.vrm` |
| `francesca_lucchini` | 露琪尼 | `public/assets/characters/501/francesca_lucchini.vrm` |
| `perrine_clostermann` | 佩琳 | `public/assets/characters/501/perrine_clostermann.vrm` |
| `sanya_litvyak` | 桑妮亞 | `public/assets/characters/501/sanya_litvyak.vrm` |
| `eila_juutilainen` | 艾拉 | `public/assets/characters/501/eila_juutilainen.vrm` |

### 502（第502統合戰鬥航空團）

| 角色 ID | 名稱 | 預期 VRM 路徑 |
| --- | --- | --- |
| `karibuchi_hikari` | 雁淵光 | `public/assets/characters/502/karibuchi_hikari.vrm` |
| `kanno_naoe` | 管野直枝 | `public/assets/characters/502/kanno_naoe.vrm` |
| `nikka_katajainen` | 妮卡・卡塔亞伊寧 | `public/assets/characters/502/nikka_katajainen.vrm` |
| `waltrud_krupinski` | 華特露德・克魯平斯基 | `public/assets/characters/502/waltrud_krupinski.vrm` |
| `aleksandra_pokryshkin` | 亞歷珊卓・波克雷什金 | `public/assets/characters/502/aleksandra_pokryshkin.vrm` |
| `georgette_lemare` | 喬潔特・勒馬爾 | `public/assets/characters/502/georgette_lemare.vrm` |
| `shimohara_sadako` | 下原定子 | `public/assets/characters/502/shimohara_sadako.vrm` |
| `edytha_rossmann` | 艾迪塔・羅斯曼 | `public/assets/characters/502/edytha_rossmann.vrm` |
| `gundula_rall` | 貢杜拉・拉爾 | `public/assets/characters/502/gundula_rall.vrm` |

### 508（第508統合戰鬥航空團）

| 角色 ID | 名稱 | 預期 VRM 路徑 |
| --- | --- | --- |
| `karibuchi_takami` | 雁淵孝美 | `public/assets/characters/508/karibuchi_takami.vrm` |

## VRM 模型規格建議

- **格式**：VRM 1.0（`VRMC_vrm`）優先；VRM 0.x（`VRM`）亦可，載入時會自動呼叫 `VRMUtils.rotateVRM0` 轉正朝向。
- **必要 Humanoid 骨骼**：
  - 軀幹與頭部：`hips`、`spine`、`head`
  - 手臂：`leftUpperArm`、`rightUpperArm`
  - 腿部與腳：`leftUpperLeg`、`rightUpperLeg`、`leftLowerLeg`、`rightLowerLeg`、`leftFoot`、`rightFoot`
  - 建議補齊（選用）：`chest`、`upperChest`、`neck`、`leftLowerArm`、`rightLowerArm`、`leftHand`、`rightHand`、`leftToes`、`rightToes`
- **效能預算（網頁 / 手機）**：
  - 建議三角形數：`≤ 70,000 tris`（超過 `70,000` 會提示效能警告，超過 `120,000` 強烈建議減面）
  - 建議貼圖數量：`≤ 16` 張（單張建議 `≤ 1024×1024` 或 `2048×2048`）
  - 建議檔案大小：`≤ 20 MB`
- **防穿模提醒**：
  - 程式生成的戰鬥腳（Striker Unit）會自動量測小腿（`leftLowerLeg` / `rightLowerLeg`）半徑與長度，計算包覆比例、偏移與最小張腿角度，並自動收束腳掌避免穿出前緣。
  - 若模型穿著較厚重靴子或長裙，可使用 `vrmFit` 微調參數（`heightM`、`strikerScale`、`strikerClearance`、`strikerOffsetY`、`strikerOffsetZ`、`legSpreadDeg`、`hideFeet`）。

## 匯入與預覽流程

### 1. 遊戲內機庫即時預覽與調參（不改寫檔案與存檔）

1. 進入「機庫」→「角色」分頁。
2. 在右側角色詳情欄按下 **「預覽 VRM」**。
3. 選擇本機 `.vrm` 檔案後，即可看到角色與目前裝備的**程式生成戰鬥腳**同框旋轉預覽。
4. 使用滑桿即時微調 `vrmFit` 參數確認無穿模後，複製畫面產生的 CLI 指令或 JSON 片段。
5. 按 **「清除預覽」** 即可恢復原狀。

### 2. CLI 正式匯入

```bash
# 查看所有角色的 VRM 遷移狀態
npm run import-vrm -- --list

# 匯入模型（自動驗證 GLB/VRM 與骨骼、複製到對應航空團資料夾、更新 data/assets.json）
npm run import-vrm -- --character miyafuji_yoshika --file ~/Downloads/yoshika.vrm

# 連同防穿模微調參數匯入
npm run import-vrm -- --character miyafuji_yoshika --file ~/Downloads/yoshika.vrm \
  --height 1.55 --scale 1.08 --clearance 1.15 --offset-y 0.02 --offset-z -0.01 --leg-spread 8 --hide-feet

# 乾跑測試（只檢查不寫入檔案）
npm run import-vrm -- --character miyafuji_yoshika --file ~/Downloads/yoshika.vrm --dry-run

# 驗證所有已註冊的 VRM 檔案
npm run import-vrm -- --validate

# 退回程式生成模型（加上 --delete-file 會一併刪除 public/assets 內檔案）
npm run import-vrm -- --remove --character miyafuji_yoshika
```

匯入後建議執行：

```bash
npm run validate-data
```
