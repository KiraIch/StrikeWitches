# 扶桑（日本）機體數據來源與說明

資料擷取日期：2026-12-26。輸出檔：`docs/research/aircraft_fuso.json`（41 筆：sourced 26、estimated 15）。

## 方法與限制

- 主要來源為英文維基百科各機型頁面，透過 WebFetch 工具擷取摘要（工具以小模型整理內容），**並未逐字核對原始 infobox 或表格**。數值以摘要中標示的單位為準。
- 未開啟的原文：Mitsubishi A6M 頁面超過 20 萬字元，僅讀到 A6M2 Model 21 規格段與 A6M5 性能段，A6M3 / A6M7 的重量與航程未取得。
- 二手來源（搜尋摘要）僅用於 A6M5 重量、Ki-76 數據、E14Y 首飛描述，已標示。
- 維基百科若有內部矛盾，採用規格表數字，矛盾處記於下方。

## 實際使用的一手來源（英文維基百科，2026-12-26 擷取）

| 機型 id | 網址 |
| --- | --- |
| a5m_type96 | https://en.wikipedia.org/wiki/Mitsubishi_A5M |
| a6m2_zero21 / a6m3a_zero22ko / a6m5_zero52 / a6m7_zero63 | https://en.wikipedia.org/wiki/Mitsubishi_A6M （僅部分段落，見上方限制） |
| a6m2n_rufe | https://en.wikipedia.org/wiki/Nakajima_A6M2-N |
| a7m_reppu | https://en.wikipedia.org/wiki/Mitsubishi_A7M |
| n1k1_kyofu / n1k1j_shiden / n1k2j_shidenkai | https://en.wikipedia.org/wiki/Kawanishi_N1K |
| j2m_raiden | https://en.wikipedia.org/wiki/Mitsubishi_J2M |
| j1n1s_gekko | https://en.wikipedia.org/wiki/Nakajima_J1N |
| j7w1_shinden | https://en.wikipedia.org/wiki/Mitsubishi_J7W_Shinden （頁面標題為 Kyūshū J7W Shinden） |
| j8m_shusui | https://en.wikipedia.org/wiki/Mitsubishi_J8M |
| ki10_type95 | https://en.wikipedia.org/wiki/Kawasaki_Ki-10 |
| ki27_type97 | https://en.wikipedia.org/wiki/Nakajima_Ki-27 |
| ki43_hayabusa | https://en.wikipedia.org/wiki/Nakajima_Ki-43 |
| ki44_shoki | https://en.wikipedia.org/wiki/Nakajima_Ki-44 |
| ki45_toryu | https://en.wikipedia.org/wiki/Kawasaki_Ki-45 |
| ki61_hien | https://en.wikipedia.org/wiki/Kawasaki_Ki-61 |
| ki84_hayate | https://en.wikipedia.org/wiki/Nakajima_Ki-84 |
| ki100_type5 | https://en.wikipedia.org/wiki/Kawasaki_Ki-100 |
| ki83_heavy | https://en.wikipedia.org/wiki/Mitsubishi_Ki-83 |
| ki102_heavy | https://en.wikipedia.org/wiki/Kawasaki_Ki-102 |
| ki15_babs | https://en.wikipedia.org/wiki/Mitsubishi_Ki-15 |
| ki36_ann | https://en.wikipedia.org/wiki/Tachikawa_Ki-36 |
| ki51_sonia | https://en.wikipedia.org/wiki/Mitsubishi_Ki-51 |
| ki46_dinah | https://en.wikipedia.org/wiki/Mitsubishi_Ki-46 |
| ki76_stella（僅作為參考） | https://en.wikipedia.org/wiki/Kokusai_Ki-76 （搜尋結果列出，未擷取） |
| c3n_recon | https://en.wikipedia.org/wiki/Nakajima_C3N |
| d4y1c_suisei | https://en.wikipedia.org/wiki/Yokosuka_D4Y |
| c6n_saiun | https://en.wikipedia.org/wiki/Nakajima_C6N |
| r2y_keiun | https://en.wikipedia.org/wiki/Yokosuka_R2Y |
| e7k_alf | https://en.wikipedia.org/wiki/Kawanishi_E7K |
| e8n_dave | https://en.wikipedia.org/wiki/Nakajima_E8N |
| e11a_laura | https://en.wikipedia.org/wiki/Aichi_E11A |
| e13a_jake | https://en.wikipedia.org/wiki/Aichi_E13A |
| e14y_glen | https://en.wikipedia.org/wiki/Yokosuka_E14Y （Glen 為橫須賀設計，不是愛知） |
| e15k_shiun | https://en.wikipedia.org/wiki/Kawanishi_E15K |
| e16a_zuiun | https://en.wikipedia.org/wiki/Aichi_E16A |
| f1m_pete | https://en.wikipedia.org/wiki/Mitsubishi_F1M |

## 二手來源（搜尋摘要，未開啟原文）

- A6M5 重量與速度交叉比對：https://www.armedconflicts.com/Mitsubishi-A6M5-Model-52-Reisen-38646-24335-33382-19978-25126-38360-27231-20116-20108-22411-t36068 、https://www.chuckhawks.com/zero_A6M.htm 、https://airpages.ru/eng/jp/a6m5.shtml （空重 1876 kg、最大起飛重 2743 kg 為多數來源的共識；airpages 數字略不同）
- Ki-76：https://en.wikipedia.org/wiki/Kokusai_Ki-76 、https://www.daveswarbirds.com/Nippon/aircraft/Stella.htm （空重約 1110 kg、最大起飛約 1623 kg、Ha-42 310 hp）
- E14Y 補充：https://pacificwrecks.com/aircraft/e14y/tech.html （未開啟）

## 擷取失敗的網址

- https://en.wikipedia.org/wiki/Mitsubishi_J7W （404）、https://en.wikipedia.org/wiki/Mitsubishi_J7W1_Shinden （404）
- https://en.wikipedia.org/wiki/Tachikawa_Ki-76 （404，搜尋結果顯示 Ki-76 實為 Kokusai 所造）
- https://en.wikipedia.org/wiki/Aichi_E14Y （404，E14Y 實為 Yokosuka）

## 推論與換算（非原文直接數字）

- **climbMs**：原文給「到達 X 公尺所需時間」者，以 高度 / 秒數 換算平均爬升率（推論）。原文直接給爬升率者（Ki-61 15.2、Ki-84 21.84、N1K1-J 19.7、Ki-10 16.67、Ki-102 11.9、Ki-45 11.7、J1N1-S 8.7、J8M 43.47、Ki-100 以外的直接值）直接採用。
- **震電 J7W1**：8000 m 用時 640 秒換算 12.5 m/s（推論）。
- **A6M2 Model 21 / A6M3 Model 22 / A6M5 / A6M7**：Wikipedia A6M 頁面的性能段未標示型號，數字依型號分配做推論；A6M2 的 533 km/h 與 15.7 m/s 來自未標型號的段落，可能不是 Model 21。
- **A6M3 Model 22 最高速**：由「Model 32 比 Model 21 快約 11 km/h」推得 544 km/h（推論）。
- **N1K2-J 空重**：由「比 N1K1-J 輕約 250 kg」推得 2650 kg（推論）。
- **J8M 重量**：採 J8M1 列；原文表格欄位對應不清楚。
- **C6N 航程**：原文為渡洋（ferry）航程 5300 km，不是戰鬥航程，已在 traits 說明。
- **Ki-61 航程 580 km**：原文即為此數字，疑為作戰半徑而非最大航程，未另行確認。
- **Ki-45 最高速**：原文未標高度，直接採用。
- **powerHp 欄位**：依 schema 對噴射/火箭機放推力（kgf）。J8M 的 powerHp 1500 即為推力 1500 kgf，不是馬力。雙發機為兩具引擎合計。

## 不確定或原文矛盾處

- **A5M**：服役年份在 infobox（1936）與內文（1937 初）不一致，採 1936。
- **E13A**：首飛在 infobox（1939 中後期）與內文（1938 末）不一致，採 firstServiceYear=1941（服役）；首飛年未寫入欄位。
- **E14Y**：首飛年 1939 來自 Wikipedia infobox，搜尋摘要未確認。
- **Ki-15**：Ha-8 引擎功率在規格（640 hp）與設計段（750 hp）不一致，採規格表 640 hp。
- **Ki-44**：原文 Ki-44-II Otsu 與 Ko、I 數字不同，採 II Otsu 規格。
- **Ki-43**：規格表標示 Ki-43-IIb，說明文字為 Ki-43-I，採 Ki-43-II 系列數字。
- **C3N**：清單寫「九八式陸偵」，維基百科標為 Type 97 艦上偵察機（C3N-1），採艦上偵察機分類。
- **Ki-36**：維基百科稱 Allied 代號為 Ida，清單與一般用法為 Ann，已在 nameEn 並列。
- **C6N 引擎功率**：規格 1485 kW（1991 hp），內文 1820 hp，採規格表值。
- **Ki-100 重量**：原文只給 gross weight，以之作為 maxTakeoffKg。Ki-45、Ki-83 亦同理（Ki-45 只給 gross，採 8820）。
- **R2Y、J7W1**：原文均為試作，firstServiceYear 填首飛年（1945）。
- **Ki-51**：原文沒有服役年份，firstServiceYear=1940 為估計。
- **A7M 航程**：原文未給，由「巡航 417 km/h × 2.5 小時」推得 1040 km（推論）。
- **A6M7 數字**：只有 Model 62/63 引擎功率（Sakae 31，1130 hp 起飛）來自原文，其餘為估計。

## 估計（estimated）欄位清單

| id | 估計或未取得的欄位 |
| --- | --- |
| a6m2_zero21 | 爬升率與最高速來自未標型號段落，屬推測；轉彎時間估計 |
| a6m3a_zero22ko | 空重、最大起飛重、最高速、爬升率、航程、升限全為估計或推論 |
| a6m5_zero52 | 航程、升限、引擎功率估計；重量來自搜尋摘要 |
| a6m7_zero63 | 幾乎全部為估計，僅引擎功率為原文 |
| a7m_reppu | 航程由推論得出 |
| n1k1_kyofu | 重量、航程、升限、爬升率估計；最高速為 1942 年試飛值，高度未標 |
| n1k2j_shidenkai | 最高速、爬升率、MTOW、航程、升限估計；空重由推論得出 |
| j1n1s_gekko | 升限原文未給，估計 10000 m |
| ki10_type95 | 航程原文未給，估計 700 km |
| ki27_type97 | 升限原文未給，估計 9000 m |
| ki76_stella | 最高速、爬升率、航程、升限估計；重量與引擎為搜尋摘要 |
| c3n_recon | 爬升率原文未給，估計；彈藥載量估計 0 |
| d4y1c_suisei | 重量、最高速、爬升率、航程、升限取自 D4Y2 參考值或估計；引擎 1200 hp 為原文 |
| e7k_alf | 航程、升限估計 |
| e11a_laura | 爬升率原文未給，估計 3 m/s |

所有 estimated 記錄之 `turnTimeSec` 都是估計值（原文沒有轉彎時間），sourced 記錄的 `turnTimeSec` 也都是估計值。`reliability` 1–5 為依原文定性描述做的判斷，不是量化數據。`payloadKg` 多為外掛炸彈或副油箱的估計，原文未給者已標示。

## 版本與適用範圍

- 數據為各機型最常引用的代表型號，型號差異見上方說明。
- 來源為英文維基百科當前版本（2026-12-26 擷取），版本號與修訂日未知。
- 本檔僅涵蓋清單內 41 款機型；Ki-30 等未列入清單的機型未處理。

## 產出檔案

- `/Users/hibiki/Desktop/Projects/StrikeWitches/docs/research/aircraft_fuso.json`
- `/Users/hibiki/Desktop/Projects/StrikeWitches/docs/research/aircraft_fuso_sources.md`
