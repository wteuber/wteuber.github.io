---
title: "Mein Esszimmerstuhl in 3D: Eine Stunde nach dem Filmen konnte ich ihn im Browser drehen"
subtitle: Zwei kurze Handyvideos, ein Blatt A4-Papier und zwei Prompts, mehr hat es für das 3D-Modell nicht gebraucht. Wie das ging und was ich beim nächsten Mal anders machen würde. Ein Erfahrungsbericht.
cover-img: /assets/img/2026-12-30-dining-chair/cover-dark.jpg
thumbnail-img: /assets/img/2026-12-30-dining-chair/thumbnail.jpg
share-img: /assets/img/2026-12-30-dining-chair/share.jpg
tags: [3d, webgl, claude-code]
author: Wolfgang Teuber
ref: dining-chair-3d
---

## Probier es aus {#try-it}

Das ist einer meiner Esszimmerstühle. Du kannst ihn drehen, an den Stoff heranzoomen, von unten anschauen oder dir die Maße anzeigen lassen. Die stammen aus dem Video.

{% include dining-chair.html
   img="/assets/img/2026-12-30-dining-chair/measurements-de.jpg"
   alt="3D-Modell eines Esszimmerstuhls aus Eiche mit Lehne aus Holzstreben und grau gewebtem Sitz, dazu Linien mit Breite, Tiefe, Höhe und Sitzhöhe"
   label="Dreh den Stuhl" %}

## Zwei Videos und ein Blatt Papier {#two-videos-and-a-sheet-of-paper}

Neben den Stuhl habe ich ein weißes Blatt A4 gelegt. So war etwas im Bild, dessen Größe feststeht. Dann habe ich mit dem Handy zwei Videos gedreht, 70 und 34 Sekunden lang.

Beide Videos habe ich Claude Code gegeben, mit einer Bitte: Bau mir daraus ein 3D-Modell, das ich in Blender öffnen kann, einem kostenlosen 3D-Programm. Dazu der Hinweis, dass das weiße Blatt A4 ist. Und ein paar Bilder wollte ich, um das Modell mit dem echten Stuhl zu vergleichen.

Der zweite Prompt war ein einziger Satz, auf Englisch: Mach eine interaktive HTML-Seite, auf der man den Stuhl von allen Seiten anschauen kann.

Mehr habe ich nicht geschrieben, bis die Seite fertig war. Das erste Video ist von 16:44 Uhr, die Seite von 17:45 Uhr.

## Was in dieser Stunde passiert ist {#what-happened-in-that-hour}

Zuerst hat die Software herausgefunden, wo mein Handy beim Filmen war. Dafür hat sie in den Videobildern Hunderte kleiner Details wiedererkannt und verfolgt, wie sie sich verschieben. Den Maßstab lieferte das Blatt Papier: A4 ist immer 210 mal 297 Millimeter groß.

Danach hat sie den Stuhl in den Bildern vermessen und ein kurzes Programm geschrieben, das ihn aus einzelnen Teilen zusammensetzt: Beine, Streben, Sitz. Ein Scan ist das also nicht. Maserung und Stoff sind nachgemacht, nicht kopiert.

Zieh den Regler, dann siehst du ein Bild aus meinem Video und das Modell vom selben Standpunkt aus.

{% include sketch-to-game.html
   sketch="/assets/img/2026-12-30-dining-chair/chair-video.jpg"
   game="/assets/img/2026-12-30-dining-chair/chair-model.jpg"
   ratio="640 / 710"
   sketch_alt="Bild aus dem Video: der Eichenstuhl auf Holzboden, von oben gesehen"
   game_alt="Das 3D-Modell des Stuhls, vom selben Standpunkt aus gesehen"
   left_tag="Video"
   right_tag="3D-Modell"
   slider_label="Zwischen Videobild und 3D-Modell wechseln"
   slider_hint="Zieh den Regler, um Video und Modell zu vergleichen" %}

## Filzgleiter richtig, Schrauben falsch {#felt-pads-right-screws-wrong}

Mich hat überrascht, wie ähnlich das Modell dem Stuhl sieht. Sogar die Filzgleiter unter den Beinen sind da.

Auch die Schrauben an der Unterseite sehen gut aus. Sie sind nur falsch. Das finde ich interessant: So viele Details stimmen, und ausgerechnet die Schrauben nicht.

## Was ich anders machen würde {#what-id-do-differently}

Das Ergebnis gefällt mir, aber es hat viele Tokens verbraucht. Das ist die Einheit, in der KI-Nutzung gemessen wird. Also habe ich die KI hinterher gefragt, was ich hätte besser machen können. Ihre wichtigsten Tipps:

- Maßband und etwa zehn Fotos statt Video.
- Vorher sagen, wofür das Modell ist und wie genau es sein muss. Ich wollte es originalgetreu. „Auf 1 cm genau“ wäre viel günstiger gewesen.
- Gleich am Anfang alles nennen, was am Ende herauskommen soll, auch die Webseite.
- Erst eine grobe Version verlangen, dann alle Korrekturen in einer Nachricht schicken.

Sich selbst hat sie auch kritisiert: Sie hätte mich vor dem Start nach ein paar Maßen fragen sollen. Aus diesem Gespräch habe ich am meisten gelernt.

## Warum ein Stuhl? {#why-a-chair}

Ich habe kein 3D-Modell von einem Stuhl gebraucht. Ich war neugierig, wie viel Aufwand so etwas für mich wäre. Etwas 3D-Erfahrung hatte ich schon, und ich hatte mit mehr Arbeit gerechnet.

Das macht mich optimistisch. Wenn du etwas schon immer mal ausprobieren wolltest: Vielleicht findest du gerade jetzt heraus, wie viel Arbeit es wirklich ist.

{% include dining-chair.html
   img="/assets/img/2026-12-30-dining-chair/below.jpg"
   alt="Der 3D-Stuhl von unten: vier Beine, die dunkle Unterseite des Sitzes und der Holzrahmen"
   label="Schau drunter"
   view="below" %}
