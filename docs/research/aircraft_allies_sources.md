# 英國與美國機體數據：來源紀錄

存取日期：2026-12-26。資料版本：英文維基百科於上述日期的頁面內容（版本不明，未記錄 revision id）。

## 方法與限制

- 所有「sourced」數值，來自以 WebFetch 讀取英文維基百科頁面，再由摘要模型抽取的規格段落。這是二手彙整，不是原始手冊、Jane's 或 NACA/RAE 報告的直接查證。
- 多數頁面超過單次讀取長度，被截斷。僅讀了第一段（部分頁面另讀了 offset 100000）。截斷之後的規格表未讀取。
- 維基頁面的規格常混合多個變體，個別記錄會有「混用」情況，下表已標註。
- 未能在可用來源中查到的欄位（如 Spitfire Mk IX/XIV/21 的規格、P-51D 的規格、Mosquito 各型、Typhoon 以外的多數爬升率與迴轉時間），一律以「estimated」標示，數值為我的估計，不是查證值。
- `climbMs`、`turnTimeSec`、`reliability`、`traits`、`firstServiceYear`（除非另註）即使在 sourced 記錄中，也多半是我的判斷或常識，並非來源直接給出。
- 權威性的下一步：用原始 Pilot's Notes、AAF/AAP 技術報告或 Jane's 核對（未完成）。

## 已讀取的來源（URL）

英國：
- https://en.wikipedia.org/wiki/Supermarine_Spitfire（Mk Vb 規格表）
- https://en.wikipedia.org/wiki/Hawker_Typhoon（Mk Ib 規格）
- https://en.wikipedia.org/wiki/Hawker_Hurricane（Mk IIC 規格，部分混用 Mk IIA）
- https://en.wikipedia.org/wiki/de_Havilland_Mosquito（僅讀到 FB Mk VI 片段，未用於 NF/PR 數值）
- https://en.wikipedia.org/wiki/Hawker_Tempest（Mk V 規格，gross weight 非 max）
- https://en.wikipedia.org/wiki/Bristol_Beaufighter（TF Mk X 規格）
- https://en.wikipedia.org/wiki/Gloster_Meteor（F.1 規格）
- https://en.wikipedia.org/wiki/Fairey_Firefly（規格框，Mk I 數值，框內混用引擎資訊）
- https://en.wikipedia.org/wiki/Supermarine_Seafire（F Mk III 規格）
- https://en.wikipedia.org/wiki/Boulton_Paul_Defiant（Mk I 規格）
- https://en.wikipedia.org/wiki/Gloster_Gladiator（僅 Mk I 引擎與服役年，其餘未取得）
- https://en.wikipedia.org/wiki/Westland_Whirlwind_(fighter)（Mk I 規格）
- https://en.wikipedia.org/wiki/Fairey_Fulmar（Mk II 規格）
- https://en.wikipedia.org/wiki/Blackburn_Skua（Mk II 規格）
- https://en.wikipedia.org/wiki/Westland_Lysander（Mk III 規格）
- https://en.wikipedia.org/wiki/Short_Sunderland（未取得 Mk III 規格）
- https://en.wikipedia.org/wiki/Supermarine_Walrus（Walrus I 規格）
- https://en.wikipedia.org/wiki/Bristol_Blenheim（Mk IF 未取得，僅服役年）
- https://en.wikipedia.org/wiki/Vought_OS2U_Kingfisher（OS2U-3，見下）

美國：
- https://en.wikipedia.org/wiki/Grumman_F6F_Hellcat（F6F-5 規格）
- https://en.wikipedia.org/wiki/North_American_P-51_Mustang（未取得 P-51D/H 規格，僅服役年）
- https://en.wikipedia.org/wiki/Vought_F4U_Corsair（僅引擎 2000 hp，其餘未取得）
- https://en.wikipedia.org/wiki/Republic_P-47_Thunderbolt（P-47D 規格）
- https://en.wikipedia.org/wiki/Curtiss_P-40_Warhawk（未取得 P-40E 規格）
- https://en.wikipedia.org/wiki/Lockheed_P-38_Lightning（未取得 J/L 規格）
- https://en.wikipedia.org/wiki/Consolidated_PBY_Catalina（PBY-5A 規格）
- https://en.wikipedia.org/wiki/Bell_P-39_Airacobra（僅 N 型速度與引擎）
- https://en.wikipedia.org/wiki/Grumman_F4F_Wildcat（F4F-3 規格）
- https://en.wikipedia.org/wiki/Grumman_F7F_Tigercat（規格表屬 F7F-3N/4N，非 F7F-3 本體）
- https://en.wikipedia.org/wiki/Grumman_F8F_Bearcat（F8F-1 引擎與爬升；規格表屬 F8F-2，未採用）
- https://en.wikipedia.org/wiki/Bell_P-63_Kingcobra（P-63A 規格）
- https://en.wikipedia.org/wiki/Northrop_P-61_Black_Widow（僅 A-1/A-5 引擎）
- https://en.wikipedia.org/wiki/Lockheed_P-80_Shooting_Star（未取得 P-80A 規格）
- https://en.wikipedia.org/wiki/Brewster_F2A_Buffalo（F2A-3 規格）
- https://en.wikipedia.org/wiki/Seversky_P-35（P-35 規格）
- https://en.wikipedia.org/wiki/Grumman_F3F（F3F-2 規格）
- https://en.wikipedia.org/wiki/Piper_L-4_Grasshopper（L-4 引擎與速度，其餘 J3C-65 數值未採用）
- https://en.wikipedia.org/wiki/Stinson_L-5_Sentinel（L-5 規格）
- https://en.wikipedia.org/wiki/Curtiss_SOC_Seagull（SOC-1 規格，SOC-3 未取得）

## 未讀取但在條目中提到的來源

- Blackburn Roc、Sea Gladiator、Hawker Nimrod、Mosquito NF/PR、Spitfire PR、Auster、Sea Otter、Seafox、Anson、Spitfire 浮筒試作、Gauntlet：未取得任何來源，數值全為估計。
- US：F2F、F4F-3S、F4U-1D（僅引擎）、F7F（非本體）、F8F-1（僅引擎）、FR-1、P-36、P-40E、P-39D、P-51B/D/H、P-38、P-61、P-59、P-80A、F-4/F-5/F-6、O-47、SO3C、SC Seahawk：全為估計或部分估計。

## 已知應注意的記錄

- `spitfire_mk9`、`spitfire_mk22`、`p51d`、`p51h`、`p80_jet` 沿用 data/strikers.json 既有 id。`spitfire_mk22`（Mk 22）與 `p51h` 不在原清單中，但已在 strikers.json 出現，故一併收錄。
- `beaufighter_mk10`（TF Mk X 規格）與 `sc_seahawk`、`f7f_tigercat` 等條目混用了不同型號的數值，遊戲使用前應再核對。
- `f4f_wildcat` 採 F4F-3 規格，`martlet_f4f` 為英國租借版，數值沿用 F4F-4 的速度（512 km/h），其餘為估計。
- Fulmar 條目採 Mk II 規格與 1941 服役年（Mk I 為 1940）。
- Firefly 條目使用維基規格框的 Mk I 數值，框內同時有 Griffon 74 與 Mk I 引擎的敘述不一致，屬於低可信度的 sourced。

## 未查證、仍需補正的主要缺口

1. P-51D、P-51H、P-47 以外的美製主力機，多數爬升率、迴轉時間缺漏。
2. Spitfire Mk I/IX/XIV/21 的規格，應查 Spitfire 專門頁面的 variant 段或 Jane's。
3. Mosquito NF II、PR IV/XVI 的規格，應查 Mosquito 頁面後段（截斷處）。
4. 本次未取得 NACA 或 AAF 原始測試報告，所有數值未以一手技術文件核對。
