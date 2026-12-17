# Ustawienia, język, motyw i integracje MCP

## Otwieranie ustawień

Przycisk ustawień w lewym dolnym rogu strony głównej otwiera panel ustawień. Ma trzy sekcje: Ogólne, Integracje i O aplikacji.

![Ustawienia ▸ Ogólne, gdzie znajdują się język, motyw, automatyczny zapis i przełącznik statystyk użycia](img/settings-general.png)

## Język

- Ustawienia oferują **23 języki interfejsu**: angielski, uproszczony chiński, japoński, koreański, francuski, niemiecki, hiszpański, tajski, indonejski, rosyjski, arabski, portugalski, włoski, polski, czeski, niderlandzki, malajski, hebrajski, hindi, tradycyjny chiński, wietnamski, turecki, węgierski.
- Zmiana działa natychmiast i zostaje zapamiętana; natywny pasek menu jest odbudowywany w nowym języku.

## Motyw

Jasny / Ciemny / Zgodnie z systemem. Opcja Zgodnie z systemem podąża za wyglądem systemu operacyjnego, a edytory zmieniają wygląd synchronicznie, bez migotania.

## Ogólne

- **Wysyłaj anonimowe statystyki użytkowania** — domyślnie włączone. Korzysta z Google Analytics 4 i wysyła publiczny adres IP i metadane transportowe; treść dokumentów ani nazwy plików nigdy nie są zbierane, a każde zdarzenie niesie tylko typ, na przykład „otwarto .docx”. W każdej chwili można je tu wyłączyć.
- **Automatycznie zapisuj wszystkie dokumenty** włącza AutoSave domyślnie w każdym edytorze; nadal można je wyłączyć dla jednego okna.
- **Wykluczone foldery** — pliki w tych folderach nie trafiają do ostatnich, wyszukiwania i przywracania sesji.
- **Lokalizacja zapisu** z przyciskiem **Zmień** oraz **Domyślna aplikacja dla dokumentów Office**, aby przejąć .docx / .xlsx / .pptx dla GenOffice.

## O aplikacji

- **Wersja**, link do projektu na GitHubie i przycisk **Gwiazdka na GitHubie**.
- **Kanał aktualizacji**: Stabilny lub Beta. Zmiana działa natychmiast i sprawdza, czy jest aktualizacja; nie cofnie instalacji Beta do kanału Stabilnego.

## Powiązanie z aplikacją domyślną

Ustawienia mogą zarejestrować GenOffice jako obsługę plików .docx / .xlsx / .pptx / .pdf i podobnych (rejestracja aplikacji domyślnej na poziomie systemu; potwierdzenie, gdy aplikacja o to poprosi).

## Informacje o oprogramowaniu innych firm i aktualizacje

- Pomoc ▸ Informacje o oprogramowaniu innych firm: pełny wykaz licencji open source dołączony do aplikacji.
- Pomoc ▸ Sprawdź aktualizacje…: uruchamia ręczne sprawdzenie; nowsza wersja wyświetla monit o instalacji.

## Integracja MCP (dla zaawansowanych użytkowników i klientów MCP)

**Integracje** to panel łączący GenOffice z zewnętrznymi narzędziami i agentami programistycznymi; ma własny artykuł: Podłączenie z agentem programistycznym. Wersja skrócona — skorzystaj z lokalnego wiersza poleceń albo MCP, wykonaj kroki z wybranej sekcji, a potem rozpocznij sesję w swoim kliencie.

![Ustawienia ▸ Integracje: stan uruchamiania CLI i opcje konfiguracji MCP](img/settings-integrations.png)

W sekcji **Lokalny serwer HTTP** aplikacja może też sama uruchomić ten serwer — przełącznik włączania i port —, a **Zaawansowane** dodaje adres sprawdzenia stanu i plik dziennika, zamiast zostawiać serwer asystentowi. Nasłuchuje wyłącznie na localhost.

## Ściągawka z poleceń

| Polecenie          | Co robi                      |
| ------------------ | ---------------------------- |
| `genoffice <plik>` | otwiera plik                 |
| `genoffice mcp`    | uruchamia lokalny serwer MCP |
| `genoffice --help` | wszystkie polecenia i opcje  |
