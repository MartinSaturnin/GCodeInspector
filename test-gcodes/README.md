# Kalibrační G-code pro FDM (Marlin, 1 extruder, 1,75 mm)

Hotové G-code soubory, vygenerované přímo (bez sliceru) skriptem `fdm_calib_gen.py`.
Každá hodnota stupnice je na výtisku **vytištěná jako vystouplé číslice**: na věžích
jako reliéf na přední stěně (orientace k obsluze, −Y), u plochých vzorků na
štítku před vzorkem nebo na horní ploše.
**Název souboru = název parametru v Cura (anglicky)**, který podle výsledku upravíte.

## Výchozí stroj (upravitelné ve skriptu / přes `--bed`)
- Podložka 220×220 mm, střed 110/110 (Ender-3 Pro, Kobra, Vyper…). Pro Anycubic Mega S (210×210)
  přegenerujte s `--bed 210 210`.
- Tryska 0,4 mm, šířka linky 0,45 mm (první vrstva 0,50), vrstva 0,20 mm, M83 (relativní E), Marlin.
- Start: G28 → ohřev podložky → ohřev trysky → čistící čára vpředu vlevo (X=3, Y 20–140).
  `M420 S1` je v hlavičce zakomentovaný – odkomentujte, pokud máte ABL/mesh.
- Seam (šev) je vždy vzadu, takže popisky vpředu nejsou poškozené.
- Bez Z-hopu, „combing“ uvnitř dílu (retrakce jen při přejezdu mimo díl > 1,5 mm).

## Složky
| Složka | Materiál | Výchozí retrakce |
|---|---|---|
| `PLA_Bowden` | PLA 210 °C / podložka 60 °C / ventilátor 100 % | 5,0 mm @ 40 mm/s |
| `PLA_Direct` | PLA | 0,8 mm @ 35 mm/s |
| `PETG_Bowden` | PETG 240 °C / 75 °C / ventilátor 40 % (mosty 70 %) | 5,5 mm @ 35 mm/s |
| `PETG_Direct` | PETG | 1,0 mm @ 30 mm/s |

Výchozí rychlosti PLA: vnější stěna 30, vnitřní 45, výplň 60, skin 40, mosty 25, 1. vrstva 20, přejezd 150 mm/s
(PETG: 25/35/50/30/20/20/150). Min. layer time 10 s (min. rychlost 10 mm/s + lift head).

## Doporučené pořadí a čtení výsledků

| # | Soubor | Cura parametr | Stupnice | Co hodnotit |
|---|---|---|---|---|
| 00a | Build_Plate_Leveling_Ender3Pro_220x220 / _Chiron_400x400 | (vyrovnání / Z-offset, Initial Layer Height) | 1 vrstva přes celou desku (190 / 350 mm) | Ladí se **za chodu**: pořadí 1–4 rohová L (vpředu vlevo, vpravo, vzadu vpravo, vlevo), 5–8 čtveřice čar po úhlopříčkách, 9 kříž uprostřed, 10–13 čáry u okrajů (vpředu, vlevo, vpravo, vzadu). Během tisku dotáhněte šroub u právě tištěné části, až jsou čáry ploché, lehce rozmáčknuté a dotýkají se. Generuje `bedlevel_gen.py` |
| 00b | E-Steps_Extrude_100mm | firmware `M92 E…` + `M500` | 100 mm @ 1 mm/s | Označte filament 120 mm nad vstupem extruderu; nové E = staré × 100 / (120 − zbytek) |
| 01 | Printing_Temperature | **Printing Temperature** | PLA 230→190, PETG 260→220, segment 7 mm | Lesk, vrstvení, 45° převis (vlevo), 10mm most (vpravo), stringing; zlomte věž v segmentech – pevnost |
| 02 | Flow | **Flow** | 85–115 % | Otevřená krabička 2 stěny: změřte stěnu, cíl **0,90 mm**; spodní vnitřní plocha bez mezer a bez „vlnění“ |
| 03 | Linear_Advance_K_M900 | (není v Cura) → `M900 K` do start G-code/EEPROM | Bowden 0–1,0, Direct 0–0,20 | Linky 20→100→20 mm/s: nejostřejší přechody, konstantní šířka. Stock Ender-3 Pro LA nemá (příkaz se ignoruje). Klipper: `SET_PRESSURE_ADVANCE` |
| 04 | Retraction_Distance | **Retraction Distance** | Bowden 2–8 mm, Direct 0,2–1,6 mm | Vlásky mezi blokem a sloupkem (mezera 18 mm). Nejmenší hodnota bez vlásků (+0,5 / +0,1 rezerva) |
| 05 | Retraction_Speed | **Retraction Speed** | Bowden 20–70, Direct 20–60 mm/s | Vlásky vs. drcení filamentu / díry na začátku perimetru |
| 06 | Print_Speed | **Print Speed** (všechny prvky stejnou rychlostí) | 40–160 mm/s | Kde začne podextruze = limit hotendu. Objem. průtok = v × 0,45 × 0,2 (160 → 14,4 mm³/s) |
| 07 | Print_Acceleration | **Print Acceleration** (Acceleration Control) | 500–5000 mm/s² | Ringing za rohy a zářezy, stěny 100 mm/s. `M201` se dočasně zvedne a na konci vrátí na 500 |
| 08 | Minimum_Layer_Time_sequential | **Minimum Layer Time** | 0 (vyp.), 5, 10, 20 s | Kužely tištěné **jeden po druhém** (každý má vlastní čas vrstvy). Tvar špičky, ohnutí / ulomení špičky |
| 09 | Bridge_Skin_Speed | **Bridge Skin Speed** | 10–50 mm/s | Mosty 30 mm, spodní strana: prověšení, přetržené linky |
| 10 | Bridge_Skin_Material_Flow | **Bridge Skin Material Flow** | 60–110 % | Stejné mosty, rychlost = výchozí bridge |
| 11 | Support_Overhang_Angle | **Support Overhang Angle** | 40–75° (od svislice, jako Cura) | Nejvyšší čistý úhel → nastavte o ~5° méně |
| 12 | Support_Z_Distance_layer0.1 | **Support Z Distance** (Top) | 0,1–0,5 mm | Tisk ve vrstvě 0,1 mm, aby byla mezera přesná. Odlomení vs. kvalita spodní plochy. V Cura zaokrouhlete na násobek výšky vrstvy |
| 13 | Support_Density | **Support Density** | 10–40 % (Z mezera 0,2) | Stejné konzoly, hustota podpor |
| 14 | Horizontal_Expansion_clearance | **Horizontal Expansion / Hole Horizontal Expansion** (+ Initial Layer Horizontal Expansion) | radiální vůle 0,10–0,50 mm | Kolík v kroužku (print-in-place). Nejmenší vůle, která se protočí = vůle pro stavebnice / klouby |
| 15 | Horizontal_Expansion_Dimensions_XY-Z_holes | **Horizontal Expansion**, **Hole Horizontal Expansion**, **Scaling Factor Shrinkage Compensation** (příp. `M92 X/Y`) | rámečky 60 (vnitř. 52) a 40 (vnitř. 32) mm, blok 20×20×10, otvory Ø5/10/15/20 | Změřte X i Y (osy jsou označené na rámečcích). Chyba vs. jmenovitá míra ≈ a·L + b: **b** = konstantní chyba → Horizontal Expansion = −b/2; **a** = chyba úměrná délce → Shrinkage Compensation (−a·100 %), při velké chybě kroky / řemeny. Vnější míra roste a vnitřní klesá → přetlak (flow / expanze). Otvory → Hole Horizontal Expansion. Výška bloku 10,00 → Z kroky / první vrstva |
| 16 | Wall_Line_Width | **Wall Line Width** (→ Wall Thickness = n × šířka) | 0,35–0,70 mm | Krabičky 15×15×10 s JEDNOU stěnou tištěnou šířkou podle štítku. Naměřená tloušťka ≈ štítek → flow OK. Zkuste stěnu zlomit (spojení vrstev). Úzké linky = slabé, široké = přetékání |
| 17 | Horizontal_Expansion_Slot_Gap | **Horizontal Expansion** (záporná otevře štěrbiny) | štěrbiny 0,2–1,0 mm mezi 10mm žebry | Nejmenší štěrbina průchozí v celé výšce 8 mm (prosviťte / zkuste papír, spároměr) = min. mezera mezi stěnami / pro posuvné uložení |
| 18 | Spiralize_Outer_Contour_vase_Print_Speed | **Spiralize Outer Contour** (vase mode) + limit **Print Speed** | 40–180 mm/s po 5 mm | Zaoblená krabice 80×40, jedna 0,45mm spirálová stěna, 3 spodní vrstvy. Plynulá plocha bez švu, Z-wobble, tloušťka 0,45. Kde stěna řídne / matní = max. objemový průtok (v × 0,09 mm³/s; 120 mm/s = 10,8 mm³/s) |
| 99 | ALL_IN_ONE | vše najednou (konstantní teplota) | viz níže | Úsporná deska ~2,5–3 h |

### 99_ALL_IN_ONE – mapa desky (pohled shora, vpředu = dole)
```
  zadní řada:  [A-věž 500-4000] [S-věž 40-160]   [R páry ×4]   (kužel)
               [mosty 24 mm: 15/25/40 mm/s] [podpory Z 0.2/0.4] [převisy 45/55/65/75]
                                                  [štěrbiny .2/.3/.4/.6/.8] [deska s otvory 3/4/5/6/8]
               [vůle 0.15/0.20/0.25/0.30/0.40]
  přední řada: [flow 90/95/100/105/110 %]                       [kostka 20×20×10]
```
- **A-věž** = Print Acceleration (hodnota v reliéfu), **S-věž** = Print Speed.
- **R páry** = Retraction Distance (Bowden 3,0/4,5/6,0/7,5 mm, Direct 0,4/0,8/1,2/1,6 mm), hodnota na horní ploše bloku.
- Mosty, podpory, převisy, vůle a flow mají hodnotu na štítku / na horní ploše.
- Štěrbiny 0,2/0,3/0,4/0,6/0,8 mm (štítek bez nuly: .2 = 0,2) → minimální mezera.
- Deska s otvory → Hole Horizontal Expansion (měřte kalibrem / vrtáky), kostka → rozměrová přesnost XY a horní plocha.
- Teplota se v kombinovaném testu nemění (ovlivnila by vše) – nejdřív udělejte 01.

### 98 compact test (`98_COMPACT_50x50_all_tests`) – vše na jedné desce 50×50 mm (~55–60 min, ~3 m)
Generuje `compact98_gen.py` (bez závislostí), schéma `tools/compact98_schema.py`. Základní deska je
**přesně 50,0 × 50,0 × 1 mm** (vpředu 3,5 mm proužek s čísly) a slouží zároveň jako **rozměrový test**:
změřte posuvkou X i Y (a teplotní věž 10,0 × 10,0 mm). Odchylka ukazuje kalibraci kroků / smrštění.

![98 compact test – schéma prvků a čísel](98_compact_test_schema.png)

- Teplota je jedna pro celou trysku, proto je test rozdělený **po výšce**: deska a všechny nízké testy
  (Z 1–9 mm) se tisknou referenční teplotou (PLA 205 °C, PETG 195 °C podle věže na Chironu),
  nad nimi pokračuje už jen věž: 6 segmentů po 3 mm 230→180 °C (M104), každý segment má drážku
  (rozhraní) a 45° převis vlevo. Na vrcholu věže jsou **dvě špičky** (kužely Ø4,4 × 8 mm) zpět na
  referenční teplotě – tisknou se samotné, takže vrstva je krátká a ukáže přehřívání (heat load).
- **Čisticí věž** 5×5 mm (2 stěny) vedle teplotní věže, od desky až pod špičky. Každý přejezd mezi
  věžemi má výchozí retrakci, takže vlásky mezi věžemi ukazují retrakci při každé teplotě, a krátké
  vrstvy věže se prodlouží. Končí pod špičkami, aby heat-load test zůstal „sám“. Prodlouží tisk jen
  o ~1–2 min (~0,1 m filamentu), protože na věži stejně platí minimální čas vrstvy.
- **Retrakce**: 6 párů sloupků Ø2 mm, mezi předním a zadním sloupkem 5 mm volného přejezdu. Daná
  délka retrakce platí jen pro přejezd uvnitř páru; přejezdy mezi páry mají výchozí retrakci
  (Bowden 3 mm, Direct 0,8 mm). Hodnotí se vlásky mezi sloupky páru.
- **Flow**: čtverečky 5×5×1,2 mm s plnou horní plochou, `M221 S80…130` jen pro daný čtverec.
- **Print speed**: duté obdélníky 22×2,2×4 mm (2 stěny), celý obdélník tištěný danou rychlostí.
- **Detaily** (vpravo):
  - **Mosty** 4 / 8 / 12 mm: sloupky 2×3 mm, výška 3 mm, první vrstva paluby jsou čáry napříč mezerou
    (`;TYPE:BRIDGE`, 20 mm/s PLA, 15 mm/s PETG). Hodnotí se prověšení spodní strany.
  - **Mikro kostička** 0,5 × 0,5 × 0,5 mm, přesně 1 perimetr, vrstvy 0,1 mm – vytiskne se vůbec?
  - **Vypadávací test**: prstenec Ø10 mm s otvorem Ø6,4 a uvnitř kotouč Ø6,0, výška 3 mm, mezera
    **0,2 mm** na stranu (běžný standard pro print-in-place). Dobrý výsledek = kotouč jde po tisku
    vytlačit prstem (bez nástroje), nedrží na spodní vrstvě (sloní noha).
  - **Koule Ø10 mm, jediný perimetr** („vase“), dole seříznutá o 2 mm, tištěná ve vrstvách **0,1 mm**
    (dvě podvrstvy v každé vrstvě 0,2 mm – nejdřív koule na Z−0,1, pak vše na Z). Nahoře se postupně
    uzavírá: ukazuje, jak velký převis tenká stěna zvládne, než se uzavření rozpadne.
- Min. layer time 10 s (min. 10 mm/s) se uplatní jen na věži a špičkách, rychlostní test neovlivní.
- **Čísla na výtisku**: každý prvek má vystouplé číslo 1…n (sedmisegmentové, 0,4 mm nad deskou,
  na věži vystouplé z přední stěny). Pořadí je vždy zleva doprava / zepředu dozadu / u věže zespodu.

#### Legenda – číslo → hodnota
| Test | Kde je číslo | 1 | 2 | 3 | 4 | 5 | 6 | Co je „dobré“ |
|---|---|---|---|---|---|---|---|---|
| Flow (M221) | proužek vpředu pod čtverečky | 80 % | 90 % | 100 % | 110 % | 120 % | 130 % | horní plocha zavřená bez mezer, bez přetečení a hřebínků na hranách |
| Rychlost tisku | vpravo vedle každé stěny, zepředu dozadu | 30 | 50 | 70 | 100 | 150 mm/s | – | nejvyšší číslo, kde stěna nemá vlnky, díry ani posunuté vrstvy |
| Mosty | vlevo od každého mostu, zepředu dozadu | 4 | 8 | 12 mm | – | – | – | nejdelší most s rovnou spodní stranou (bez prověšených čar) |
| Retrakce | mezi přední a zadní řadou sloupků | 0,1 | 0,5 | 1 | 2 | 4 | 6 mm | nejmenší číslo bez vlásků mezi sloupky páru (bez děr a cvakání extruderu) |
| Teplota (věž) | na přední stěně segmentu, zespodu | 230 | 220 | 210 | 200 | 190 | 180 °C | segment s nejhladší stěnou, ostrým převisem a bez vlásků; pevné spojení vrstev |

Mikro kostička, vypadávací kotouč a koule jsou na desce jen jednou, proto nemají číslo.
Číslo vítězného prvku z každého řádku přepište podle tabulky do nastavení sliceru.
- V GCodeInspectoru je vidět každá hodnota v heatmapách Nozzle Temperature, Flow Override, Print Speed,
  Retraction Length a Heat Load. Najetím na stupnici heatmapy se zvětší a zvýrazní na modelu všechna
  místa s hodnotou pod kurzorem (klik = zamknout).

### Test guide v Inspectoru
Po načtení testu s vlastním návodem se u názvu souboru objeví tlačítko **📋 Test guide**. Otevře anglický
návod se schématem, tabulkami číslo → hodnota a postupem čtení. Klik na hodnotu zvýrazní místo na modelu.
Návody jsou v `guides/<číslo testu>.md` (zatím jen `98.md`); stejným souborem lze doplnit další test.

## Poznámky
- Odhad časů v hlavičce (`;TIME:`) nezapočítává zrychlení, reálně počítejte s +20–40 %.
- Soubory obsahují `;LAYER:` a `;TYPE:` komentáře, takže jdou zobrazit v náhledu Cura / PrusaSlicer G-code vieweru.
- Testy 07 a 99 posílají `M201 X… Y…` (povolení vyšších zrychlení). Na konci se vrací `M201 X500 Y500`
  a `M204 S500` (stock Ender-3 Pro). Pokud máte jiné hodnoty, změňte `restore_max_accel` / `base_accel` ve skriptu.
- Pokud tiskárna používá Junction Deviation místo Jerku, test 07 měří jen zrychlení (jerk se nemění).
- Sekvenční test 08: kužely 18 mm < výška gantry (Ender 25 mm), rozteč 70 mm > rozměr hlavy.

## Přegenerování / vlastní rozsahy
```
pip install shapely
python3 fdm_calib_gen.py --out moje_gcode --bed 210 210 --materials PLA --extruders Bowden
python3 fdm_calib_gen.py --only Retraction        # jen vybrané testy
```
Teploty, rychlosti, retrakce a rozsahy stupnic jsou ve slovnících `MATERIALS`, `EXTRUDERS`, `RANGES`
na začátku skriptu.

`_previews_PLA_Bowden/` – náhledy drah (shora, zepředu, šikmo) pro kontrolu rozložení.
