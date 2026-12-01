# JK-Elternseite: Video-/Merch-Kacheln, Karten und Raster – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Elternseite zeigt Video- („Bald verfügbar“) und Merch-Kachel, Trainingskarten laden zum Klicken ein, Camps/Trainings/Galerie bleiben bei jeder Anzahl ruhig ausgerichtet.

**Architecture:** Nur Frontend unter `frontend/app/pilot/[org]/`. Vereinsbezogene Kacheln kommen aus `clubAssets.ts` (Muster wie Sponsor/Team), Raster über ein `data-cols`-Attribut aus einer reinen Hilfsfunktion, Stil in `publicTheme.css`.

**Tech Stack:** Next.js 16 (App Router), React 19, Vitest + jsdom, reines CSS.

**Spec:** `docs/superpowers/specs/2026-12-01-jk-bereiche-karten-design.md`; Stilvorgabe `frontend/app/pilot/[org]/DESIGN.md`; Stilvorbild für Karten: `frontend/app/(marketing)/campspilot/marketing.css` (Akzentrand mit Schein bei der hervorgehobenen Karte, große Preisziffer, Bildfläche oben + Text + Knopf).

## Global Constraints
- Zielumgebung lokal, Mock-API mit erfundenen Daten. Kein Backend, keine Migration, kein Push.
- Radien nur 9999/28/24/12 px; Abstände aus 8/16/24/32/48/72; eine Akzentfarbe `--brand-strong`; Hover 0,25 s; `prefers-reduced-motion` schaltet Bewegung ab; SSR ohne `opacity:0`.
- Keine Icon-Reihen (DESIGN.md 1.8).
- Andere Vereine ohne `extras` sehen keinen neuen Abschnitt; Themes `tradition`/`kompakt` und KSV-Sonderregeln (`[data-org='ksv-baunatal']`) bleiben im Aussehen der Camp-Karten unverändert.
- Externe Links: `target="_blank" rel="noopener noreferrer"`.

## Review Focus
1. Verein ohne `extras` oder ohne Trainings: kein leerer Abschnitt, keine leere Überschrift.
2. Merch ohne Link (`href` fehlt/leer/nicht https): Kachel wird nicht gezeigt, nie ein toter Link.
3. Sehr langer Angebotstitel oder Preistext „ab X für Mitglieder, ab Y sonst …“: Karte bricht um, kein horizontaler Überlauf bei 390 px.
4. 1, 2, 3, 4, 5, 7 Karten: keine einzelne Restkarte neben zwei leeren Spalten bei 4; Reihen gleich hoch.
5. Galerie mit 1–5 Bildern am Handy: kein Loch.

---

### Task 1: Raster nach Anzahl
**Files:** Create `frontend/app/pilot/[org]/cardGrid.ts`, `cardGrid.test.ts`; Modify `ParentFlow.tsx` (`.camps` der kommenden Camps, `.tr-list`), `publicTheme.css`.
**Interfaces:** Produces `balancedCols(count: number): 1 | 2 | 3`.
- [ ] Test: `balancedCols` → 0→1, 1→1, 2→2, 3→3, 4→2, 5→3, 6→3, 7→3.
- [ ] Implementieren; `data-cols={balancedCols(n)}` an beide Listen (bei Camps: Anzahl der gefilterten Camps).
- [ ] CSS ab 1100 px: `[data-cols='1']` eine Spalte mit max. 560 px, `[data-cols='2']` zwei Spalten, sonst drei; 700–1099 px wie bisher zwei (bei `1` eine). Nur für `[data-theme='akademie']`.
- [ ] `npx vitest run app/pilot` grün; Commit.

### Task 2: Trainingskarten
**Files:** Modify `ParentFlow.tsx:684-711`, `publicTheme.css` (Block „Trainingsangebote auf der Vereinsseite“), `parentTrainings.test.tsx`.
- [ ] Tests: Karte enthält `.tr-foot` mit `.tr-price` und `.tr-go`; Knopftext `Termin buchen` mit Terminen, `Ansehen` ohne; „Termine folgen“ bleibt; Link-Ziel unverändert `/pilot/{slug}/training/{offer}`.
- [ ] Aufbau: Titel → Zeile aus Art-Abzeichen und „{Art} · {Dauer} Minuten“ → Fuß (`margin-top:auto`): Preis links (groß, 20px/600, „ab“ klein), Pill rechts. Karten je Reihe gleich hoch (`height:100%`).
- [ ] Stil akademie: Glas-Rezept, Radius 24px, Padding 24px, Hover `translateY(-4px)` + Rand `--brand-strong` + weicher Schein (`box-shadow 0 12px 40px -18px` in Akzentfarbe), Fokusring 2px. Ganze Karte bleibt ein Link.
- [ ] Tests grün; Commit.

### Task 3: Abschnitt „Shop und Videos“
**Files:** Modify `clubAssets.ts` (Typ + JK), Create `ClubExtras.tsx`, `clubExtras.test.tsx`; Modify `ParentFlow.tsx` (nach Trainings, vor Sponsor), `publicTheme.css`.
**Interfaces:** `ClubAssets.extras?: { merch?: { href: string | null; title: string; text: string; cta: string; imageSrc?: string; imageAlt?: string }; video?: { title: string; text: string } }`; `ClubExtras({ orgName, extras })` gibt `null` zurück, wenn keine Kachel sichtbar ist.
- [ ] Tests: ohne `extras` → nichts; nur Video → `#s-extras` mit „Bald verfügbar“, kein `<a>`; Merch mit `https://…` → ein `<a>` mit `target="_blank"` und `rel="noopener noreferrer"`; Merch mit `null`, `''`, `javascript:…`, `http://…` → keine Merch-Kachel; Seite eines Vereins ohne Assets enthält kein `id="s-extras"`.
- [ ] JK: `video` gesetzt, `merch.href: null` (Link von Serkan offen).
- [ ] Stil: Label „Mehr von {Verein}“, h2 „Shop und Videos“; zwei Kacheln ab 700 px, sonst untereinander; Radius 28px; oben Bildfläche (Verlauf in Akzentfarbe oder Foto, 16:9, max. 220 px), darunter Label, Titel 24/600, ein Satz, Knopf über die volle Breite. Merch: Akzentrand + Schein beim Hover, Pfeil „↗“. Video: gedämpft (Deckung .7), Abzeichen „Bald verfügbar“, `aria-disabled="true"`. Ist nur eine Kachel sichtbar: eine Spalte, max. 640 px.
- [ ] Tests grün; Commit.

### Task 4: Galerie am Handy
**Files:** Modify `publicTheme.css:4147-4172`.
- [ ] Unter 900 px: `.camp-gallery-item:last-child:nth-child(even)` läuft über beide Spalten (16:9). Desktop-Anordnung bleibt für 4 Bilder; für 2, 3, 5 Bilder Desktop ohne Loch (Fallback: gleichmäßiges Raster, wenn nicht genau 4).
- [ ] Commit.

### Task 5: Prüfung
- [ ] `npx vitest run`, `npx tsc --noEmit`, `npm run lint` grün.
- [ ] Screenshots 1440×900 und 390×844 mit 1/2/3/4/5 Camps und Trainings gegen DESIGN.md 8 selbst ansehen; kein horizontaler Überlauf (`scrollWidth === clientWidth`).
- [ ] Review durch frischen Prüfer mit dem Diff gegen `1ff3105`.
