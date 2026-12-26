# 卡爾斯蘭（德國）軍機數據：來源清單

- 抓取日期：2026-12-26
- 資料版本：Wikipedia 英文版頁面（抓取當下版本，版本號與修訂日不明）
- 性質說明：以下來源皆為 Wikipedia 二手彙整，並非官方原廠或原始檔案；數值以「信息框／規格段」為主。`aircraft_karlsland.json` 中 `confidence: "sourced"` 代表核心數值來自下列頁面，但不代表已與一手檔案比對。

## 實際使用的來源

### 直接抓取的條目頁面（WebFetch 摘要，部分數值取自規格段）
- https://en.wikipedia.org/wiki/Messerschmitt_Bf_109
- https://en.wikipedia.org/wiki/Focke-Wulf_Fw_190
- https://en.wikipedia.org/wiki/Messerschmitt_Bf_110
- https://en.wikipedia.org/wiki/Messerschmitt_Me_262
- https://en.wikipedia.org/wiki/Junkers_Ju_88
- https://en.wikipedia.org/wiki/Dornier_Do_217
- https://en.wikipedia.org/wiki/Heinkel_He_219
- https://en.wikipedia.org/wiki/Messerschmitt_Me_163

### 原始 wikitext（action=raw，解析 `Aircraft specs` 欄位）
- https://en.wikipedia.org/w/index.php?title=Messerschmitt_Bf_109&action=raw
- https://en.wikipedia.org/w/index.php?title=Focke-Wulf_Fw_190&action=raw
- https://en.wikipedia.org/w/index.php?title=Heinkel_He_51&action=raw
- https://en.wikipedia.org/w/index.php?title=Arado_Ar_68&action=raw
- https://en.wikipedia.org/w/index.php?title=Heinkel_He_112&action=raw
- https://en.wikipedia.org/w/index.php?title=Arado_Ar_197&action=raw
- https://en.wikipedia.org/w/index.php?title=Focke-Wulf_Ta_152&action=raw
- https://en.wikipedia.org/w/index.php?title=Dornier_Do_335&action=raw
- https://en.wikipedia.org/w/index.php?title=Messerschmitt_Me_210&action=raw
- https://en.wikipedia.org/w/index.php?title=Messerschmitt_Me_410_Hornisse&action=raw（由 Me 410 重新導向）
- https://en.wikipedia.org/w/index.php?title=Focke-Wulf_Ta_154_Moskito&action=raw（由 Ta 154 重新導向）
- https://en.wikipedia.org/w/index.php?title=Heinkel_He_162_Volksjäger&action=raw（由 He 162 重新導向）
- https://en.wikipedia.org/w/index.php?title=Henschel_Hs_126&action=raw
- https://en.wikipedia.org/w/index.php?title=Focke-Wulf_Fw_189_Uhu&action=raw（由 Fw 189 重新導向）
- https://en.wikipedia.org/w/index.php?title=Fieseler_Fi_156_Storch&action=raw（由 Fi 156 重新導向）
- https://en.wikipedia.org/w/index.php?title=Dornier_Do_17&action=raw
- https://en.wikipedia.org/w/index.php?title=Junkers_Ju_188&action=raw
- https://en.wikipedia.org/w/index.php?title=Focke-Wulf_Fw_200_Condor&action=raw（由 Fw 200 重新導向）
- https://en.wikipedia.org/w/index.php?title=Junkers_Ju_290&action=raw
- https://en.wikipedia.org/w/index.php?title=Arado_Ar_234_Blitz&action=raw（由 Ar 234 重新導向）
- https://en.wikipedia.org/w/index.php?title=Heinkel_He_60&action=raw
- https://en.wikipedia.org/w/index.php?title=Heinkel_He_114&action=raw
- https://en.wikipedia.org/w/index.php?title=Arado_Ar_196&action=raw
- https://en.wikipedia.org/w/index.php?title=Blohm_%26_Voss_BV_138&action=raw
- https://en.wikipedia.org/w/index.php?title=Dornier_Do_18&action=raw
- https://en.wikipedia.org/w/index.php?title=Dornier_Do_24&action=raw
- https://en.wikipedia.org/w/index.php?title=Messerschmitt_Bf_110&action=raw

## 未能查證的項目（以估計處理）
- Bf 109 各型（B/D/E/F/G-2/G-6/K-4/T）：Wikipedia 規格段多被截斷，信息框只能部分對應型號，全部標為 estimated。
- Ju 88C/G/D、Do 217J/N、Ju 188、Ar 234、Do 17P、Fw 189、Hs 126 等：多項核心數值缺漏，改以相近型號推估或一般參考值，已於 traits 註明。
- Fw 190A-8 與 Ta 152：信息框數值對應型號不完全明確，已於 traits 註明。
- 爬升率與轉彎時間：Wikipedia 信息框大多缺漏，除明確標 sourced 者外一律為 null 或估計值。未找到「轉彎時間」的一手來源，所有 turnTimeSec 皆為估計或 null。

## 沒有使用的來源
- 未使用論壇、遊戲網站或二手部落格；未取得 Luftwaffe 原始性能手冊或 Flugzeug 技術報告（僅依 Wikipedia 彙整）。
- 未驗證 Wikipedia 數值與原始文件一致性。建議後續若要高可信度，需對照 Smith & Kay 或 Griehl 等一手彙編。
