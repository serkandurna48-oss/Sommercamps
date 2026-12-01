# JK-Elternseite: Video- und Merch-Bereich, Karten und Bilder ausrichten

Stand: 01.12.2026 · Basis `demo/jan` `1ff3105` · Branch `wt/jk-bereiche-karten` · Größe: kleine bis mittlere Änderung, nur Frontend
Zielumgebung: lokal, Mock-API mit erfundenen Daten. Kein Prod, kein Backend, keine Migration (R1).

## Warum
JK Soccerakademie soll vollständig starten können. Die Elternseite soll alle Bereiche zeigen (Camps, Trainings, Video, Merch), die Karten sollen zum Klicken einladen, und die Seite soll ruhig bleiben, egal wie viele Camps oder Trainings Jan anlegt, auf Handy und Desktop.

## Ziele
1. Neuer Abschnitt nach den Trainings mit zwei großen Kacheln: Merch (ganze Kachel ist Link zum externen Shop, neuer Tab) und Video („Bald verfügbar“, nicht klickbar).
2. Trainingskarten bekommen denselben Aufbau wie Camp-Karten: Titel, Art und Dauer, unten Preis links und Pill-Knopf rechts; gleiche Höhe je Reihe; ganze Karte klickbar.
3. Ein gemeinsames Raster für Camps und Trainings, das sich der Anzahl anpasst: 1 Karte breit, 2 und 4 Karten zweispaltig, sonst dreispaltig (Desktop); 700–1099 px zweispaltig; Handy einspaltig. Keine einzelne Restkarte neben leerer Fläche bei 4.
4. Camp-Bildergalerie ohne Lücke auf dem Handy bei jeder Bildanzahl (ein Restbild läuft über die volle Breite).

## Nicht-Ziele
- Kein echter Videobereich, kein Shop in der Plattform, keine Bereichsnavigation oben.
- Kein Einzeltraining im Code: Angebotsart „Einzeltraining“ existiert; 100 € werden in der Verwaltung als Angebot angelegt (durch Serkan/Jan, nicht durch diese Arbeit).
- Keine Änderung an Anmeldeformular, Trainings-Detailseite, Verwaltung, anderen Themes als nötig.

## Anti-Ziele
- Andere Vereine sehen plötzlich Video- oder Merch-Kacheln.
- Template-Signale laut `frontend/app/pilot/[org]/DESIGN.md` 1.8 (Icon-Reihen, „Features“-Grid).
- Inhalte nur per Animation sichtbar (SSR muss vollständig sichtbar sein).

## Vorgaben
`DESIGN.md` der Elternseite ist verbindlich: Glas-Rezept, eine Akzentfarbe, Radien 9999/28/24/12, 8-Punkt-Raster, Label über jeder h2, Hover 0,25 s, `prefers-reduced-motion`.

## Wege
- **A (gewählt): Konfiguration je Verein in `clubAssets.ts`** (`extras: { merch?: { href, … }, video?: { comingSoon } }`), Darstellung in `ParentFlow.tsx`, Stil in `publicTheme.css`. Passt zum bestehenden Muster (Sponsor, Team, Galerie), kein Backend, sofort für JK und die JK-Demo.
- B: Felder an der Organisation in der Datenbank plus Verwaltungsmaske. Sauber für viele Vereine, aber Migration, API und Maske; für einen Verein zu viel. Später möglich.
- C: Nur ein Link im Footer. Billig, verleitet aber nicht zum Klicken.

## Aufbau der neuen Kacheln
- Abschnitt `#s-extras`, Label „Mehr von {Verein}“, h2 „Shop und Videos“.
- Zwei Kacheln nebeneinander ab 700 px, sonst untereinander; Radius 28 px, Mindesthöhe 280 px (Handy 220 px).
- Merch: Verlauf in Vereinsfarbe bzw. Foto, falls geliefert; Label „Merch“, Titel, ein Satz, Pill „Zum Shop ↗“; `target="_blank" rel="noopener noreferrer"`; Hover hebt an.
- Video: gedämpft, Abzeichen „Bald verfügbar“, kein Link, `aria-disabled`.
- Ohne Merch-Link wird die Merch-Kachel nicht gezeigt.

## Offen (Serkan)
- Merch-Link. Optional ein Merch-Foto.

## Dem Bauenden überlassen
Genaue Texte der Kacheln, Verlaufswerte, Klassennamen, Aufteilung der Tests.
