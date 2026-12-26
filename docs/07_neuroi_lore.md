# 07. 異形軍（ネウロイ）原著設定查證

> 查證日期：2026-12-26。用途：供 `docs/04_neuroi_and_game_loop.md` 的原創敵人規格對照。
> 本文件只記錄性質與判定，不抄錄台詞或官方個體外觀；所有判定都附來源網址。

## 0. 來源品質與存取狀況

| 來源 | 類別 | 存取結果 | 用途與限制 |
|---|---|---|---|
| 官方日文站 `s-witch.cute.or.jp`（ANN 列出） | 官方 | 連線被拒（ECONNREFUSED），**未能讀取** | 無法直接核對官方設定頁 |
| `strikewitches.com` | 非官方 | 302 轉至網域停放頁 | 不採用，不視為官方 |
| Funimation 官方頁（ANN 列出） | 官方（英文發行） | 未開啟 | 僅列為線索 |
| 日文維基「ストライクウィッチーズ」與「ストライクウィッチーズ2」（用語條目） | 維基（二手） | 已讀取 | 有瘴氣、外觀、巢穴等概述；無核心與再生細節 |
| 英文維基 劇集列表（三季、ROAD to BERLIN、Brave Witches、劇場版） | 維基（二手，劇情摘要） | 已讀取 | 集數與劇情摘要，是本文最主要的集數對應來源 |
| 英文維基 角色列表 | 維基（二手） | 已讀取 | 核心偵測能力與盾、光束相關描述，多數未標季數 |
| ANN 作品頁 | 資料庫（二手） | 已讀取 | 1939 年出現等劇情概述 |
| 日文維基「ネウロイ」 | — | 讀到的是另一條目（古代「ネウリ」民族），**不採用** | — |
| Fandom `worldwitches` Neuroi 頁 | 粉絲維基 | HTTP 402，**未能讀取**；僅有搜尋摘要 | 搜尋摘要內容只列為線索 |
| 日文 pixiv 百科、atwiki、Namu Wiki | 粉絲維基 | HTTP 403，**未能讀取**；僅有搜尋摘要 | 相關結論列為「未確認」 |
| 部落格「「ネウロイ」とは何だったのか」（2010） | 個人評論 | 已讀取 | 引述官方「坂本少佐の歷史講座」段落（但該段落我未能在官方站核對）；作者的反核詮釋屬個人見解 |
| TV Tropes、Fandom 劇集摘要 | 粉絲/二手 | 僅有搜尋摘要 | 只作線索 |

**未能取得官方一手來源**，因此本文所有「確認」均為「維基或資料庫的劇情摘要層級」。若要升級為官方確認，需要官方設定資料（設定資料集、官方站）。

## 1. 判定總表

判定代號：
- **A**：英文或日文維基劇情摘要明確寫出，且有集數或季數可對應（二手，但有明確對應）。
- **B**：多個二手來源或只寫於摘要性段落，集數未明。
- **C**：只出現在搜尋摘要或粉絲資料，未能打開原文。
- **X**：查無來源。依規定照實寫「未確認」，不推測。

| # | 項目 | 判定 | 作品與集數 | 來源 |
|---|---|---|---|---|
| 1 | 出現年代 | A | 作品背景；ANN 寫 1939 年出現 | https://www.animenewsnetwork.com/encyclopedia/anime.php?id=9139 |
| 1b | 金屬形態的年代 | A（與 1 衝突，見 §3） | 日文維基寫自 1914 年大戰後轉為金屬形態 | https://ja.wikipedia.org/wiki/%E3%82%B9%E3%83%88%E3%83%A9%E3%82%A4%E3%82%AF%E3%82%A6%E3%82%A3%E3%83%83%E3%83%81%E3%83%BC%E3%82%BA2 |
| 2 | 核心存在、位於體內，被外殼包覆 | A | S1 ep10、S1 ep12、S2 ep2、S2 ep6（核心位置與可見性） | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Strike_Witches_characters |
| 3 | 核心會被體表遮蔽，需特殊能力才能找到 | A | 坂本魔眼可看見核心（characters 頁）；Hikari 的 Contact Eye（BW ep3、ep4、ep9） | https://en.wikipedia.org/wiki/List_of_Strike_Witches_characters ；https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes |
| 4 | 摧毀核心即可擊破本體 | A | S1 ep12（核心被破）、ROAD ep8、BW ep12 | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes |
| 5 | 核心被破壞後會復活／再生 | A | BW ep8（Waltrud 擊破後再生，並拖走其 Striker）；BW ep10（Grigori 復活） | https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes |
| 6 | 核心中還有真核（核中核） | A（集數）／C（機制細節） | BW ep10、ep11（較小的真核，Takami 的 Absolute Eye 無法精確鎖定）、ep12（以 AP 彈與 Waltrud 的槍擊破壞）；S2 ep2「核心位置會變動」 | https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes |
| 7 | 外殼快速再生 | B | 搜尋摘要稱外殼會迅速再生；BW ep5 寫凍結外殼需破開 | https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes（凍結部分）；快速再生的來源為 C |
| 8 | 分裂以藏核心 | A | BW ep9「Break Witches」（分裂成多部分藏核心）；S1 ep8「分裂」 | https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes |
| 9 | 攻擊：光束 | B | 日文維基未寫；部落格引述官方段落稱「從黑雲出現、發射光線」；Fandom 摘要稱「光束充斥戰場」 | https://kyuusyuuzinn.hatenablog.com/entry/20100926/1285442051 ；https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes |
| 10 | 攻擊：火箭彈 | A | ROAD ep9「Mina's Sky」：自巢穴頂端發射的火箭型 | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes（ROAD ep9 摘要）；ep9 的詳細描述來自 Fandom 摘要（C） |
| 11 | 攻擊：自爆式衝撞 | C | ROAD ep10 結尾據搜尋摘要有 Neuroi 自殺式攻擊 Kiel 基地（未能打開原文，未確認） | https://tvtropes.org/pmwiki/pmwiki.php/Manga/StrikeWitches（搜尋摘要） |
| 12 | 攻擊：凍結吐息 | A | BW ep5：以冰冷吐息凍結 Striker | https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes |
| 13 | 攻擊：轟炸衝線 | A | ROAD ep4「Beyond Two Hundred Miles Per Hour」：轟炸衝線 | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes |
| 14 | 護盾格擋光束 | B | 搜尋摘要（Fandom 設定）稱魔女護盾可擋光束；角色列表：S2 的 Mio 因缺乏盾而造出可切斷光束的 Reppumaru；BW ep9 以拳頭打穿光束（僅搜尋摘要，C） | https://en.wikipedia.org/wiki/List_of_Strike_Witches_characters ；https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes |
| 15 | 核心自帶護盾（雲霧或殼） | A | BW ep12：Grigori 重新展開雲霧護盾，擋下 AP 彈 | https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes |
| 16 | 瘴氣（侵蝕、有毒） | A（存在）／B（效果細節） | 日文維基概述寫侵略伴隨「瘴気の汚染」，土地無法居住 | https://ja.wikipedia.org/wiki/%E3%82%B9%E3%83%88%E3%83%A9%E3%82%A4%E3%82%AF%E3%82%A6%E3%82%A3%E3%83%83%E3%83%81%E3%83%BC%E3%82%BA ；英文維基 Strike_Witches 條目寫「腐蝕性瘴氣（corrosive miasma）」 https://en.wikipedia.org/wiki/Strike_Witches |
| 17 | 瘴氣需要魔力防護 | C | 攻略 wiki 搜尋摘要稱需要魔力防瘴場域 | 未能打開原文，**未確認** |
| 18 | 外觀：多為黑色；1940 年前多為銀色 | A | 日文維基：作品多以黑色呈現，1940 年前的時代作品為銀色 | https://ja.wikipedia.org/wiki/%E3%82%B9%E3%83%88%E3%83%A9%E3%82%A4%E3%82%AF%E3%82%A6%E3%82%A3%E3%83%83%E3%83%81%E3%83%BC%E3%82%BA2 |
| 19 | 外觀：原為有機感，1914 年後轉為金屬形態 | A（與 1 衝突） | 日文維基 | 同上 |
| 20 | 體型分類（小型／大型／要塞） | X | 未找到官方或維基的體型分類，作品中也未見此三分法 | — |
| 21 | 類型名稱（作品內用語） | A | ROAD：火箭型、牆型（wall-type）、迎擊型（interceptor-type）、轟炸型（bomber-type）；BW：艦型（ship-type）、標記型（marker-type）、魔女型（witch-like，會模仿魔女能力） | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Strike_Witches_characters |
| 22 | 子機（母體派生的小型個體） | X | 未找到原文；搜尋摘要稱「非子機有核心」，來源為 C | 未確認 |
| 23 | 巢穴與母體 | A | S2 ep1 威尼斯巢穴；S2 ep12 巢穴中央的巨大核心；ROAD 柏林巢穴（ep9、ep12）；BW 格里戈里巢穴（ep10–12） | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes ；日文維基補充巢穴名 |
| 24 | 擬態：人型 | A（季數有出入，見 §3） | 英文維基 S1 ep9「Neuroi takes human form」；2010 部落格寫在 S1 最終話有「人型 Neuroi」；日文維基寫 S2 有與人型 Neuroi 溝通的實驗 | 見 §3 |
| 25 | 擬態：偽裝成冰山 | A | ROAD ep1「The Magical Girl of the Alps」：冰山偽裝 | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes |
| 26 | 擬態：偽裝（迷彩）與形狀變化 | A | BW ep6 形狀變化的標記型；BW ep7 偽裝 | https://en.wikipedia.org/wiki/List_of_Brave_Witches_episodes |
| 27 | 可用核心製成兵器（Warlock） | A | S1 ep10–12；核心改造的機體 | https://en.wikipedia.org/wiki/List_of_Strike_Witches_episodes ；https://en.wikipedia.org/wiki/List_of_Strike_Witches_characters |
| 28 | 核心會阻止其他 Neuroi 自爆或衝撞 | X | 未找到來源 | — |
| 29 | 水為弱點 | C | 搜尋摘要稱 Namu Wiki 列有「弱水」，但未能打開原文 | **未確認**，不採用 |
| 30 | 核心的大小與形狀 | X | S2 ep12 有「巨大核心」，但未見直徑資料 | 未確認 |
| 31 | 目的與起源 | A | 日文維基：目的未解明，起源不明，怪異古代即存在 | https://ja.wikipedia.org/wiki/%E3%82%B9%E3%83%88%E3%83%A9%E3%82%A4%E3%82%AF%E3%82%A6%E3%82%A3%E3%83%83%E3%83%81%E3%83%BC%E3%82%BA |
| 32 | 「怪異」為舊稱，金屬吞噬、腐土 | B | 日文維基稱「怪異」為古代形態；部落格引述官方段落（未核對原文） | 同上；https://kyuusyuuzinn.hatenablog.com/entry/20100926/1285442051 |
| 33 | 飛翔原理未解明，不擅長越過水面與山脈 | B | 日文維基「未解明」；搜尋摘要寫不擅越水與山（來源 C） | https://ja.wikipedia.org/wiki/%E3%82%B9%E3%83%88%E3%83%A9%E3%82%A4%E3%82%AF%E3%82%A6%E3%82%A3%E3%83%83%E3%83%81%E3%83%BC%E3%82%BA2 |
| 34 | 洗腦被擊落的魔女，使其成為間諜 | B | 角色列表（Giuseppina 條目，與 Suomus 事件相關） | https://en.wikipedia.org/wiki/List_of_Strike_Witches_characters |
| 35 | 「反戰、反核」的解讀 | 個人見解 | 部落格作者的詮釋，不是作品官方說明 | https://kyuusyuuzinn.hatenablog.com/entry/20100926/1285442051 |

## 2. 作品對應（季與劇場版）

| 作品 | 與本文相關的 Neuroi 內容 |
|---|---|
| 《Strike Witches》（2008，S1） | ep8 分裂；ep9 擬態人型；ep10 巢穴與核心歷史；ep11–12 Warlock 與核心破壞 |
| 《Strike Witches 2》（2010，S2） | ep1 威尼斯巢穴；ep2 核心位置變動；ep6 高處的核心；ep7 核心蟲；ep12 巨大核心藏於巢穴穹頂；人型溝通實驗（日文維基） |
| 《ROAD to BERLIN》（2020，S3） | ep1 冰山偽裝；ep4 轟炸衝線；ep8 霧與核心；ep9 火箭型；ep10 迎擊、轟炸與自爆式；ep11–12 地下要塞與柏林巢穴核心 |
| 《Brave Witches》（2016，BW） | ep3–4 Contact Eye 偵測核心；ep5 凍結吐息；ep6 形狀變化標記型；ep7 偽裝；ep8 擊破後再生；ep9 分裂藏核；ep10–12 真核與雲霧護盾 |
| 《Strike Witches: The Movie》（2012） | 變形型、可鑽入地下的塔型、具干擾能力的艦型（英文維基劇情摘要，集數不適用） |

注意：本作的 ep 編號以英文維基劇情列表為準；Brave Witches 與 Witches of Africa 的集數資料我未在官方頁核對。

## 3. 與 docs/04 的不符、缺漏與修改建議

### 3.1 既有設定與原著不符或需修正的地方

| docs/04 現行設定 | 原著依據（判定） | 建議 |
|---|---|---|
| `neuroi_drone_s` 是無核心的「小型子機」，外殼全破即擊破（§4.1 第 367 行） | 原著的分裂小型個體有無核心，未查證到明確來源（#22 X）。原著的分裂（#8）是把核心藏起來，而不是「無核心的子機」。 | 保留設計，但在檔案標註 `[原創]`，並把「分裂」改寫為「由本體分出的小型個體，本體存活時可再分裂」。避免宣稱是原著的子機。 |
| 核心為單一球體，外殼被打開 sector 後才會 EXPOSED（§4.2） | 原著核心被遮蔽、需要魔眼或 Contact Eye 才能找到（#2、#3）；核心可能有真核（#6）。 | 可保留「開殼才露出」的遊戲機制，但應加入「偵測」設計：未偵測到的核心不顯示弱點，對應魔眼與 Contact Eye。 |
| 核心被擊破後整個敵人立即擊破（§4.2 核心狀態機 DESTROYED） | 原著核心被擊破後，本體可能復活或再生，並有真核（#5、#6）。 | 建議新增 `trueCore`（第二核心）階段：第一核心碎裂後，本體可重新展開或暴露真核，作為 `core_revive` 機制。這樣與原著 BW ep10–12 一致。 |
| 核心回復速率 `regenPerSec`、`regenCapRatio`（§4.2） | 原著的再生是本體復活（#5），外殼快速修復（#7，C 級）。 | 核心回復作為遊戲平衡數值可保留，但名稱應改為「外殼與核心的修復」，並在文件中標註非原著數值。 |
| 攻擊以紅色細光束的警示線為 telegraph（§4.4） | 原著光束顏色未查證到來源（X）；光束存在（#9，B）。 | 紅色警示線標註為 `[設計假設]`，不宣稱原著。 |
| 光彈 `bolt_burst_s`、`bolt_radial_xl` | 原著可見火箭型（#10）與自爆式（#11），但沒有「光彈」的名稱。 | 建議改名：`rocket_salvo`（對應火箭型，#10）與 `kamikaze_dive`（對應自爆式，#11）；保留機制，換成原著的攻擊性質。 |
| 要塞型沒有分類依據（§4.1 `fortress`） | 原著有地下要塞與巢穴穹頂的巨大核心（#23、#30），但無體型分類（#20）。 | 保留要塞型為遊戲分類，標註為 `[設計假設]`，並以「巢穴母體」作為原著對應。 |
| 威脅、速度、AV、HP 等數值（§4.1） | 原著無數值（X）。 | 全部標註為 `[設計假設]`，文件中說明非原著數據。 |
| 無瘴氣機制 | 原著有瘴氣（#16，A）。 | 新增 `miasmaZone` 環境設定：地區汙染（非戰鬥性敵人的攻擊），瘴氣防護方式標註為 `[設計假設]`（#17 未確認）。 |
| 無擬態機制 | 原著有擬態與偽裝（#24–#26）。 | 新增 `disguise` 行為：敵人在生成時偽裝（冰山、雲或迷彩），被發現後解除。 |
| 無雲霧護盾 | 原著有 Neuroi 的雲霧護盾（#15）。 | 新增 `cloudShield` 行為：某些型態展開護盾，抵擋 AP 彈，直到護盾被破壞。 |
| 無水弱點 | 水弱點未確認（#29）。 | 不要加入，除非取得原文。 |

### 3.2 建議新增的遊戲內部名稱（本作自訂，原創造型）

- 行為類型：`disguise`（偽裝）、`split`（分裂）、`nest_core`（巢穴核心）、`cloud_shield`（雲霧護盾）、`freeze_breath`（凍結吐息）。
- 攻擊類型：`rocket_salvo`（火箭齊射）、`kamikaze_dive`（自爆衝撞）、`bomb_run`（轟炸衝線）、`freeze_cone`（凍結吐息）。
- 環境：`miasmaZone`（瘴氣區）。
- 偵測：`core_sight`（核心偵測，對應魔眼與 Contact Eye 類型的能力）。

以上名稱與造型皆為本作原創。不照抄官方個體的外觀，只取性質描述。

## 4. 不確定處與未完成的查證

1. 官方站點無法連線，未能核對任何官方設定資料。所有「確認」等級為維基或資料庫的劇情摘要層級。
2. 人型 Neuroi 的季數有出入：英文維基寫 S1 ep9、部落格寫 S1 最終話，日文維基寫 S2 的溝通實驗。需要官方集數資料才能定案。
3. 「1939 年出現」（ANN）與「1914 年後轉金屬形態」（日文維基）並存，可能是不同層級的時間敘述，尚無法確認是否衝突。
4. 體型分類、子機、核心大小、水弱點、瘴氣防護，均未取得一手來源。
5. 部落格引述的「官方坂本少佐歷史講座」未能在官方站核對，只作為線索。
6. Fandom、pixiv、atwiki、Namu Wiki 的原文未能打開（402／403），相關內容只依搜尋摘要，全部列為未確認。

## 5. 資料版本與日期

- 查證日期：2026-12-26。
- 英文維基頁面以 2026-12-26 存取時的版本為準，集數與季數資訊以其頁面為準。
- 作品發行年份以各頁面所列為準（S1 2008、S2 2010、ROAD 2020、Brave Witches 2016、劇場版 2012）。

## 6. 產出檔案

- `/Users/hibiki/Desktop/Projects/StrikeWitches/docs/07_neuroi_lore.md`（本檔）。
- 其他檔案：無。未修改 `docs/04_neuroi_and_game_loop.md`，依指示只新增本檔。
