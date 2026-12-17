# A Markdown-szerkesztő

A Markdown-szerkesztő .md / .markdown — illetve .txt / .json fájlokat nyit meg — ez utóbbiakat egyből forrásnézetben —, **Formázott**, **Osztott** és **Olvasó** nézetekkel.

- **Megnyitás**: a Kezdőképernyőről vagy a Fájl ▸ Megnyitás paranccsal; a CLI-ből is megy.
- **Szerkesztés**: formázott WYSIWYG-szerkesztés vagy élő osztott nézet nyers Markdownnal; a GFM-bővítmények (táblázatok, teendőlisták, áthúzott szöveg, automatikus hivatkozások) közvetlenül a szövegben jelennek meg.
- **Bővített blokkok**: Shiki szintaxiskiemelés a kódblokkokhoz, GitHub-figyelmeztetések (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), KaTeX matematikai képletek, Mermaid-diagramok és `[[wikilinks]]` hivatkozások a szomszédos fájlokra.
- **Mentés**: bájthű — a BOM, a CRLF és a záró soremelés megléte is megmarad; a módosítás nélküli mentés nem írja újra a fájlt.
- **Keresés és csere**: a ctrl+F a dokumentumban keres; az Összes cseréje visszaírja a módosítást a fájlba.
- **Nézetmódok**: válts a **Formázott** (`⌥⌘1` / `Ctrl+Alt+1`), **Osztott** (`⌥⌘2` / `Ctrl+Alt+2`) és **Olvasó** (`⌥⌘3` / `Ctrl+Alt+3`) nézetek között, vagy nyisd meg a nyers **Forrás** nézetet (`⌘E` / `Ctrl+E`).

## Az eszköztár

Egy sornyi gomb a szerkesztő fölött (a súgószövegekhez vidd fölé az egérmutatót):

![A Markdown eszköztár](img/md-toolbar.png)

- **Fájl és előzmények**: Mentés, Mentés másként, Visszavonás, Újra, Keresés; a jobb oldali **Automatikus mentés** kapcsoló időzítővel írja lemezre a módosításokat.
- **Nézetmódok**: válts a **Formázott**, **Osztott** és **Olvasó** nézetek között, vagy kapcsold be a nyers **Forrás** nézetet.
- **Bekezdésstílus** (legördülő lista): válthatsz a szövegtörzs és a címsorszintek között.
- **Karakterformázás**: **félkövér**, _dőlt_, ~~áthúzott~~, `inline code`, hivatkozás.
- **Listák**: felsorolás, számozás, teendőlista.
- **Beszúrás**: táblázat, kép, vízszintes elválasztó.
- **Tulajdonságok**: a fájl elején lévő YAML front matter blokk beszúrása, illetve ugrás oda.
- **Vázlat**: ugrás a címsorok hierarchiája alapján.
- **Helyesírás-ellenőrzés**: a helyesírás-ellenőrzés be- és kikapcsolása az adott dokumentumhoz.
- **Képtárhely-beállítások**: a beillesztett és behúzott képeket előbb a saját tárhelyedre tölti fel — S3-kompatibilis (R2/OSS/COS/MinIO), SM.MS vagy GitHub —, tartaléknak pedig a helyi assets-mappába készített másolat szolgál.

Három gyors példa:

- **Címsor**: állítsd a kurzort a sorba ▸ bekezdésstílus legördülő lista ▸ „Címsor 1”.
- **Táblázat**: kattints a **Táblázat beszúrása** gombra ▸ húzással add meg a sorok és oszlopok számát ▸ gépelj a cellákba; az előnézet azonnal megjeleníti.
- **Teendőlista**: jelölj ki néhány sort ▸ kattints a **Teendőlista** gombra ▸ minden sor `- [ ]` kezdetű lesz, ami az előnézetben jelölőnégyzetként jelenik meg.

## Exportálás

A Fájl menüben találhatók; mindegyik helyben fut, és mindegyik megkérdezi, hová kerüljön az eredmény:

- Az **Exportálás Wordbe…** és az **Exportálás PDF-ként…** valódi .docx, illetve .pdf fájlt hoz létre.
- **Exportálás képként…** tartalomelemenként egy-egy PNG-t ír az általad kiválasztott mappába.
- Az **Átalakítás és megnyitás a Docsban** .docx fájllá alakít, és az alkalmazás beépített Docs-lapján nyitja meg — nem adja át semmilyen felhős szolgáltatásnak, a konvertált másolat pedig egy gyorsítótármappában van, amelyet nagyjából egy hét után kitisztít a rendszer.

## Forrásnézet

A menüszalagon van egy **Forrás** kapcsoló (a neve az alkalmazás nyelvét követi). Kapcsold be, és a szerkesztő helyét a nyers Markdown veszi át: pontosan az a szöveg, amelyet a mentés kiír — semmi szépítés, a háttérben semmi átalakítás.

- **A szerkesztés bájthű.** A forrásnézetből mentve ugyanazok a bájtok keletkeznek, mint a szerkesztőből mentve — a BOM, a CRLF és a záró soremelés megléte is megmarad.
- **Ugyanaz a dokumentum.** Válts szabadon oda-vissza; a forrás a szerkesztő saját szövege, nem egy külön másolat, amelyet össze kellene vezetni.
- **A formázási eszköztár nem érhető el**, amíg a nézet nyitva van, mert a gombok többsége olyan szerkesztői elemeket szúr be, amelyeknek csak a formázott oldalon van értelmük. A nézet bezárásakor az eszköztár visszatér.
- **A .txt és a .json** itt egyből a forrásnézetben nyílik meg: nincs mit formázva megjeleníteni, így a forrás _maga_ a dokumentum.
