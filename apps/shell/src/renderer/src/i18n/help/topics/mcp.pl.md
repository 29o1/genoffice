# Podłączenie z agentem programistycznym

GenOffice mówi językiem Model Context Protocol, więc agent programistyczny może czytać, zapisywać i renderować twoje dokumenty przez te same silniki, których używa aplikacja. Agent nie zgaduje formatu pliku: otrzymuje typowane schematy op z tych samych definicji, względem których waliduje executor.

## Rejestrowanie w aplikacji

Robisz to w **Ustawienia ▸ Integracje**. Panel pokazuje stan lokalnego programu uruchamiającego CLI oraz obie ścieżki połączenia MCP.

**Wiersz poleceń.** Każde uruchomienie zapisuje lokalizację programu uruchamiającego w `~/.genoffice/launcher`, a panel podaje jednolinijkowe polecenie dodające `genoffice` do zmiennej PATH w terminalu, jeśli zajdzie taka potrzeba.

**MCP.** Dostępne są dwie drogi: **Uruchamiany przez asystenta (zalecane)** — tam dodajesz pokazaną konfigurację do swojego klienta, a asystent sam uruchamia serwer — oraz **Lokalny serwer HTTP**, który aplikacja prowadzi za ciebie. Tak czy inaczej klient łączy się z GenOffice bez ręcznego wpisywania poleceń CLI.

**Wypróbuj** Otwórz nowy czat w asystencie i poproś zwykłymi słowami, na przykład:

- “Zamień ~/Downloads/report.md na dokument Word”
- “Zrób prezentację z 6 slajdów o naszych wynikach za III kwartał”
- “Przekonwertuj budget.xlsx do PDF i otwórz w GenOffice”

## Rejestrowanie z wiersza poleceń

To samo z terminala — to jest ścieżka zaawansowana, po którą sięgasz, gdy agent jest tam, gdzie panel nie potrafi go znaleźć:

```sh
genoffice mcp install all
```

Znajduje agentów programistycznych na tym komputerze i zapisuje wpis serwera stdio we własnej konfiguracji każdego z nich, nie ruszając reszty pliku.

```sh
genoffice mcp list             # where each agent stands
genoffice mcp install cursor    # just one
genoffice mcp uninstall cursor  # take it back out
```

Agent zainstalowany w nietypowym miejscu wymaga `--dir <path>`; `--force` przepisuje wpis, który już tam jest.

Wszystko, co przyjmuje serwer, mieści się na jednym ekranie — formularze rejestracji, usuwania i listowania, udostępnianie przez HTTP oraz dwie flagi schematów:

![Prawdziwe wyjście genoffice mcp --help: formularze install, uninstall i list wraz z opcjami --http, --host, --token, --compact-schemas, --dir i --force](img/mcp.png)

## Uruchamianie samodzielne

Dla klienta na innym komputerze udostępnij go przez HTTP:

```sh
genoffice mcp --http 8765 --token <secret>
```

`--host <addr>` zmienia adres nasłuchu. Przekaż ten sam token klientowi.

Przez HTTP przesyłane są też pliki: `PUT /files/<name>` wgrywa jeden, każde narzędzie przyjmuje adres `http(s)` zamiast ścieżki, a wyniki wracają jako adresy do pobrania — a gdy są dość małe, jako zasoby osadzone. Op, specy i Markdown są przekazywane w treści w obu przypadkach.

## Co agent otrzymuje

Każde polecenie jest narzędziem. Najciekawsze:

- **`docs`, `sheet`, `slides`** — czytają i edytują plik przez ścieżkę zapisu aplikacji, jedna **op** na raz. Nowa prezentacja przechodzi przez `deck_start`, `deck_page`, `deck_build`.
- **`render`** — jeden PNG na stronę, ułożony przez renderujący aplikacji, więc agent może obejrzeć slajdę, zamiast ją zgadywać.
- **`pdf`** — warstwa tekstowa PDF-a, strona po stronie, bez procesu aplikacji.
- **`info`** — metadane i podsumowanie struktury, zwykle najtańsze pierwsze wywołanie przy nieznanym pliku.
- **`merge`** — wypełnia szablon `{{key}}`.

## Schematy i mniejszy budżet

`apply` i `create` deklarują parametry `ops`, `cells` i `data` wraz z typowanym schematem dla każdej op, wygenerowanym z `genoffice guide <domain> --json`. To jest precyzyjne, ale nie małe. Klient o ciasnym oknie kontekstowym może zamiast tego poprosić o zwykłe tablice:

```sh
genoffice mcp --compact-schemas
GENOFFICE_MCP_COMPACT_SCHEMAS=1 genoffice mcp
```

## Dokumentacja operacji op i przewodniki projektowe

Agent, który nie zna słownictwa op, będzie zgadywał. GenOffice udostępnia dokumentację operacji op i przewodniki projektowania slajdów bezpośrednio przez narzędzie `guide` oraz zasoby MCP `genoffice://guide/*` — ten sam materiał, który wypisuje `genoffice guide` — dzięki czemu klient tworzy operacje op ściśle według schematów sprawdzanych przez executor.

## Do czego sięga w aplikacji

Serwer nie ogranicza się do plików na dysku. Dopóki GenOffice działa, agent może pracować także przez okno:

- **`open_in_genoffice`** otwiera plik w karcie i ustawia na niej fokus.
- **`open_documents`** wymienia każdy otwarty dokument — id, typ, ścieżkę i to, czy ma niezapisane zmiany —, a następnie czyta bieżącą zawartość jednego z nich, zapisuje go w miejscu albo go zamyka, najpierw zapisując, chyba że każesz mu odrzucić zmiany.
- **Narzędzia od treści** przyjmują to id (albo ścieżkę) jako argument `document`, więc zmiana trafia do karty, którą już masz otwartą, a okno przełącza się na jej pokazanie.

Jedna rzecz pozostaje poza zasięgiem: okno aktualizacji w aplikacji nie ma tu zastosowania.

## Panel lokalnego serwera HTTP

W sekcji **Lokalny serwer HTTP** aplikacja prowadzi serwer sama, zamiast zostawiać to asystentowi: przełącznik włączania, pole **Port**, wskaźnik **Działa / Zatrzymany** i **Generowanie w tle** (zapisywanie dokumentów prosto pod ścieżką bez otwierania interfejsu) oraz **Przykładowa konfiguracja klienta** do skopiowania. Otwarcie sekcji **Zaawansowane** dodaje oba adresy połączenia — Streamable HTTP i starszy adres SSE —, adres **Sprawdzenia stanu** oraz przełącznik **Rejestrowanie**, który zapisuje pracę serwera i narzędzi do lokalnego pliku, który można stamtąd **Otworzyć**, **Odświeżyć** lub **Wyczyścić**. Nasłuchuje tylko na localhost.
