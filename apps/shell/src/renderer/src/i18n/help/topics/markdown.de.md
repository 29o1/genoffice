# Der Markdown-Editor

Der Markdown-Editor öffnet .md / .markdown — und .txt / .json, direkt in der Quelltextansicht — mit den Ansichten **Formatiert**, **Geteilt** und **Lesen**.

- **Öffnen**: über die Startseite oder Datei ▸ Öffnen; auch die Kommandozeile funktioniert.
- **Bearbeiten**: formatierte WYSIWYG-Bearbeitung oder geteilte Live-Ansicht mit rohem Markdown; GFM-Erweiterungen (Tabellen, Aufgabenlisten, Durchgestrichen, automatische Links) werden direkt im Text gerendert.
- **Erweiterte Blöcke**: Shiki-Syntaxhervorhebung für umzäunte Codeblöcke, GitHub-Hinweise (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), KaTeX-Matheformeln, Mermaid-Diagramme und `[[wikilinks]]` zu benachbarten Dateien.
- **Speichern**: bytegetreu — BOM, CRLF und das Vorhandensein eines abschließenden Zeilenumbruchs bleiben erhalten; ein Speichern ohne Änderung schreibt die Datei nicht neu.
- **Suchen und Ersetzen**: Strg+F durchsucht das Dokument; „Alle ersetzen“ schreibt zurück.
- **Ansichtsmodi**: wechseln Sie zwischen **Formatiert** (`⌥⌘1` / `Ctrl+Alt+1`), **Geteilt** (`⌥⌘2` / `Ctrl+Alt+2`) und **Lesen** (`⌥⌘3` / `Ctrl+Alt+3`), oder öffnen Sie die reine **Quelltext**-Ansicht (`⌘E` / `Ctrl+E`).

## Die Werkzeugleiste

Eine Zeile Schaltflächen über dem Editor (zum Tooltip mit der Maus darüberfahren):

![Die Markdown-Werkzeugleiste](img/md-toolbar.png)

- **Datei und Verlauf**: Speichern, Speichern unter, Rückgängig, Wiederholen, Suchen; der Schalter **AutoSpeichern** rechts schreibt Änderungen in regelmäßigen Abständen auf den Datenträger.
- **Ansichtsmodi**: wechseln Sie zwischen den Ansichten **Formatiert**, **Geteilt** und **Lesen**, oder schalten Sie die reine **Quelltext**-Ansicht um.
- **Absatzformat** (Dropdown): zwischen Fließtext und den Überschriftebenen wechseln.
- **Zeichenformat**: **Fett**, _Kursiv_, ~~Durchgestrichen~~, `Inline-Code`, Link.
- **Listen**: Aufzählung, nummerierte Liste, Aufgabenliste.
- **Einfügen**: Tabelle, Bild, Trennlinie.
- **Eigenschaften**: fügt den YAML-Front-Matter-Block am Dateianfang ein oder springt dorthin.
- **Gliederung**: springt nach Überschriftenhierarchie.
- **Rechtschreibung**: schaltet die Rechtschreibprüfung für dieses Dokument um.
- **Bildhost-Einstellungen**: eingefügte und gezogene Bilder gehen zuerst in Ihren eigenen Speicher — S3-kompatibel (R2/OSS/COS/MinIO), SM.MS oder GitHub — die lokale assets-Kopie bleibt als Rückfallebene.

Drei schnelle Beispiele:

- **Überschrift**: Cursor in die Zeile setzen ▸ Dropdown „Absatzformat“ ▸ „Überschrift 1“.
- **Tabelle**: auf **Tabelle einfügen** klicken ▸ Zeilen- und Spaltenzahl ziehen ▸ Zellen ausfüllen; die Vorschau rendert sie sofort.
- **Aufgabenliste**: ein paar Zeilen auswählen ▸ auf **Aufgabenliste** klicken ▸ jede Zeile wird zu `- [ ]` und in der Vorschau als Liste mit Kontrollkästchen dargestellt.

## Exportieren

Menü Datei, alles lokal und alles fragt nach, wohin das Ergebnis soll:

- **Als Word exportieren…** und **Als PDF exportieren…** schreiben eine echte .docx bzw. .pdf.
- **Als Bilder exportieren…** schreibt ein PNG pro Seite in einen Ordner, den Sie auswählen.
- **In Docs umwandeln und öffnen** konvertiert nach .docx und öffnet sie im integrierten Docs-Tab hier in der App — es ist keine Übergabe an etwas in der Cloud, und die konvertierte Kopie liegt in einem Cache-Ordner, der nach etwa einer Woche aufgeräumt wird.

## Quelltextansicht

Die Werkzeugleiste trägt einen Schalter **Quelltext** (wie die App lokalisiert). Schalten Sie ihn ein, und der Editor wird durch das rohe Markdown ersetzt: genau der Text, den ein Speichern schreibt, nichts hübsch gemacht, nichts unter der Hand normalisiert.

- **Bearbeiten ist bytegetreu.** Ein Speichern aus der Quelltextansicht erzeugt dieselben Bytes wie ein Speichern aus dem Editor — BOM, CRLF und ein abschließender Zeilenumbruch bleiben alle erhalten.
- **Es ist dasselbe Dokument.** Wechseln Sie frei hin und her; der Quelltext ist der Text des Editors selbst, keine Kopie, die zusammengeführt werden müsste.
- **Die Formatierungsleiste steht nicht zur Verfügung**, solange die Ansicht offen ist, weil die meisten dieser Schaltflächen Editor-Strukturen einfügen, die auf der gerenderten Seite erst einen Sinn ergeben. Sie ist wieder da, wenn Sie die Ansicht schließen.
- **.txt und .json** öffnen hier direkt in der Quelltextansicht: Es gibt nichts zu rendern, also ist der Quelltext das Dokument.
