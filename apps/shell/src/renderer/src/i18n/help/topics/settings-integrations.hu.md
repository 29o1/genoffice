# Beállítások, nyelv, téma és MCP-integrációk

## A beállítások megnyitása

A Kezdőképernyő bal alsó sarkában lévő Beállítások gomb megnyitja a Beállítások panelt. Három szakasza van: Általános, Integrációk és Névjegy.

![Beállítások ▸ Általános: itt állíthatod be a nyelvet, a témát, az automatikus mentést és a használati statisztika kapcsolóját](img/settings-general.png)

## Nyelv

- A Beállítások **23 felületi nyelvet** kínálnak: angol, egyszerűsített kínai, japán, koreai, francia, német, spanyol, thai, indonéz, orosz, arab, portugál, olasz, lengyel, cseh, holland, maláj, héber, hindi, hagyományos kínai, vietnámi, török, magyar.
- A váltás azonnal életbe lép, és megmarad; a natív menüsor is az új nyelven épül újra.

## Téma

Világos / sötét / rendszer szerinti. A „rendszer szerinti” az operációs rendszer megjelenését követi, és a szerkesztők villanás nélkül, vele együtt váltanak.

## Általános

- **Névtelen használati statisztikák küldése** — alapból bekapcsolva. Google Analytics 4-et használ, és elküldi a nyilvános IP-címedet és az átviteli metaadatokat; a dokumentumok tartalmát és a fájlneveket soha nem gyűjti, és minden esemény csak egy típust tartalmaz, például: „.docx megnyitása”. Itt bármikor kikapcsolhatod.
- Az **Összes dokumentum automatikus mentése** minden szerkesztőben alapértelmezetten bekapcsolja az automatikus mentést; egy-egy ablakban továbbra is kikapcsolhatod.
- **Kizárt mappák** — e mappák fájljai nem kerülnek a legutóbbiakba, a keresésbe és a munkamenet-helyreállításba.
- **Mentési hely** egy **Módosítás** gombbal, valamint az **Alapértelmezett alkalmazás Office-dokumentumokhoz**, amellyel a .docx / .xlsx / .pptx fájlokat a GenOffice-hoz rendelheted.

## Névjegy

- **Verzió**, a projekt GitHub-hivatkozása és egy **Csillag a GitHubon** gomb.
- **Frissítési csatorna**: Stable vagy Beta. A módosítás azonnal életbe lép, és rögtön frissítést is keres; a Beta-telepítést nem állítja vissza Stable-re.

## Alapértelmezett alkalmazástársítások

A Beállításokban a GenOffice beállítható alapértelmezett kezelőként a .docx / .xlsx / .pptx / .pdf és hasonló fájltípusokhoz (ez rendszerszintű beállítás; ha a rendszer kéri, hagyd jóvá).

## Harmadik felek közleményei és frissítések

- Súgó ▸ Harmadik felek közleményei: az alkalmazással szállított nyílt forráskódú összetevők teljes licenclistája.
- Súgó ▸ Frissítések keresése: kézi ellenőrzést indít; ha van újabb verzió, felajánlja a telepítést.

## MCP-integráció (haladó felhasználóknak / MCP-klienseknek)

Az **Integrációk** az a panel, amely összeköti a GenOffice-ot külső eszközökkel és kódoló ügynökökkel, és külön cikk is szól róla: Kódoló ügynök csatlakoztatása. Röviden: használd a helyi parancssort vagy az MCP-t, kövesd az adott szakaszt, majd indíts munkamenetet a kliensedből.

![Beállítások ▸ Integrációk: a CLI-indító állapota és az MCP-konfigurációs beállítások](img/settings-integrations.png)

A **Helyi HTTP-kiszolgáló** alatt az alkalmazás maga is futtathatja a kiszolgálót — van hozzá egy engedélyezési kapcsoló és egy port —, a **Speciális** rész pedig az állapotellenőrző URL-t és a naplófájlt is megjeleníti. Csak a localhoston figyel.

## Parancssori gyorsreferencia

| Parancs            | Mit csinál                        |
| ------------------ | --------------------------------- |
| `genoffice <file>` | fájl megnyitása                   |
| `genoffice mcp`    | a helyi MCP-kiszolgáló elindítása |
| `genoffice --help` | az összes parancs és kapcsoló     |
