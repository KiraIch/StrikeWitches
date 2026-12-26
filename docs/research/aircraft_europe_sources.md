# 歐洲軸心/盟軍/芬蘭軍機數據來源（1935–1945）

整理日期：2026-12-26。所有 JSON 數值為初版，見「可信度說明」。

## 一、已打開原文查核的來源（Wikipedia 英文版，經 WebFetch 讀取）

以下頁面由 WebFetch 取得並擷取規格段落。WebFetch 使用小模型摘要，數值應再與原頁面比對一次。

| 機型 | URL |
| --- | --- |
| Macchi C.202 | https://en.wikipedia.org/wiki/Macchi_C.202 |
| Fiat G.50 | https://en.wikipedia.org/wiki/Fiat_G.50 |
| Reggiane Re.2000 | https://en.wikipedia.org/wiki/Reggiane_Re.2000 |
| Reggiane Re.2001 | https://en.wikipedia.org/wiki/Reggiane_Re.2001 |
| Polikarpov I-16 | https://en.wikipedia.org/wiki/Polikarpov_I-16 |
| Mikoyan-Gurevich MiG-3 | https://en.wikipedia.org/wiki/Mikoyan-Gurevich_MiG-3 |
| LaGG-3 | https://en.wikipedia.org/wiki/LaGG-3 |
| Yakovlev Yak-9 | https://en.wikipedia.org/wiki/Yakovlev_Yak-9 |
| Yakovlev Yak-3 | https://en.wikipedia.org/wiki/Yakovlev_Yak-3 |
| Lavochkin La-7 | https://en.wikipedia.org/wiki/Lavochkin_La-7 |
| Petlyakov Pe-3 | https://en.wikipedia.org/wiki/Petlyakov_Pe-3 |
| Petlyakov Pe-2 | https://en.wikipedia.org/wiki/Petlyakov_Pe-2 |
| Polikarpov Po-2 | https://en.wikipedia.org/wiki/Polikarpov_Po-2 |
| VL Myrsky | https://en.wikipedia.org/wiki/VL_Myrsky |
| Fokker D.XXI | https://en.wikipedia.org/wiki/Fokker_D.XXI |
| Brewster Buffalo（含芬蘭服役段落） | https://en.wikipedia.org/wiki/Brewster_Buffalo |
| Dewoitine D.520 | https://en.wikipedia.org/wiki/Dewoitine_D.520 |
| Loire 210 | https://en.wikipedia.org/wiki/Loire_210 |
| Morane-Saulnier MS.406 | https://en.wikipedia.org/wiki/Morane-Saulnier_MS.406 |
| Bloch MB.150 系列（含 MB.152） | https://en.wikipedia.org/wiki/Bloch_MB.150 |
| Potez 63（含 63.11） | https://en.wikipedia.org/wiki/Potez_63 |
| Breguet 521 Bizerte | https://en.wikipedia.org/wiki/Breguet_521_Bizerte |
| Curtiss H-75（僅 P-36A 數據，法國型未列出） | https://en.wikipedia.org/wiki/Curtiss_H-75 |

## 二、僅搜尋結果摘要（鏡像站，未打開原文，只作線索）

| 用途 | URL |
| --- | --- |
| Re.2005、G.55、C.202 速度與航程線索 | https://military-history.fandom.com/wiki/Fiat_G.55 |
| 同上 | https://military-history.fandom.com/wiki/Reggiane_Re.2005 |
| 同上 | https://military-history.fandom.com/wiki/Macchi_C.202 |
| 同上（HandWiki 鏡像） | https://handwiki.org/wiki/Engineering:Fiat_G.55 |

注意：Re.2005（628 km/h）與 G.55（623 km/h）數字來自鏡像站摘要，未與原文核對。Re.2005 的 980 km/h 為頁面標註 citation needed 的俯衝速度，未採用。

## 三、未查核、以模型既有知識估計的機型

多數未在本次讀取的頁面中查到規格的機型（如 CR.32、CR.42、C.200、Re.2002、Ca.310、Ca.313、Ro.43、Z.501、Z.506、I-15bis、I-153、Yak-1、Yak-7B、Yak-4、R-5、MBR-2、Be-2、Be-4、GST、P-39 租借版、BI-1、I-250、Su-5、Tu-2R、D.376、D.510、Loire 46、S.510、MB.155、C.714、VG-33、Potez 631、MB.131、MB.174、Les Mureaux 115、Loire 130、Latécoère 298、VL Humu、VL Pyörremyrsky、Fokker C.X、Mörkö-Morane）依 confidence = "estimated"，未附來源。這些數字不可作為定論。

## 可信度說明

- confidence = "sourced" 只表示「核心性能欄位（速度、航程、升限、空重、總重、功率）大多來自上列原文頁面」。
- 下列欄位在所有筆數中都是估計值，未逐筆查證：turnTimeSec（依類別給定預設值）、部分 payloadKg（依武裝估計）、reliability（1–5 的主觀評分）。
- climbMs 有部分由頁面的「到達某高度所需時間」推算（平均爬升率），已在 traits 註明，例如 Re.2000、MiG-3、Yak-3、MS.406、MB.152、Fokker D.XXI、Breguet 521。
- Re.2001 頁面規格段標註 citation needed，雖列為 sourced，仍建議再查。
- Brewster B-239 的 maxTakeoffKg 採頁面的 loaded weight，不是 MTOW。
- Yak-9、La-7、Pe-3 的 maxTakeoffKg 採頁面的 gross weight。
- Pe-2R、Yak-9R、Tu-2R 的偵察型規格為估計，Pe-2 基型數據來自頁面。
- powerHp：雙發/三發機為合計馬力；BI-1 的欄位為推力 kgf；I-250、Su-5 為活塞功率（非推力）。
- 與既有 data/strikers.json 的關係：G.55 沿用既有 id `g55_centauro`。既有的 `mig60`（MiG 60）與 `i225`（MiG I-225）不是本次清單的 MiG-3 或 I-250，因此本次另建 id，未取代。
