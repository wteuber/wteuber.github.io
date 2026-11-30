---
title: "Ein Fluss aus Wasserfarbe: Er malt sich selbst, während du scrollst"
subtitle: Eine Webseite, die im Kreis läuft. Ein Fluss aus Wasserfarbe fließt vom Gletscher ins Meer und kehrt als Wolke zurück, beim Scrollen Strich für Strich von Code gemalt. Ein digitales Kunstexperiment.
cover-img: /assets/img/2026-11-30-river-returns/cover-dark.jpg
thumbnail-img: /assets/img/2026-11-30-river-returns/thumbnail.jpg
share-img: /assets/img/2026-11-30-river-returns/share.jpg
tags: [kids, animation, webgl, claude-code]
author: Wolfgang Teuber
ref: river-returns
---

## Probier es aus {#try-it}

„Der Kreislauf des Wassers“ öffnet sich im Browser und funktioniert auf dem Computer genauso wie auf Handy und Tablet. Scroll langsam. Die Texte gibt es auf Deutsch und Englisch, umschalten kannst du oben rechts.

{% include river-returns.html
   img="/assets/img/2026-11-30-river-returns/glacier-de.jpg"
   alt="Gletscher in Wasserfarbe: drei hellblaue Gipfel, ein dünner Bach fließt vom Eis herab, daneben der Text der Szene Gletscher"
   label="Den Kreislauf des Wassers öffnen" %}

## Endlos, aber in sich geschlossen {#endless-but-contained}

Auf drei Berggipfel fällt Schnee. Sobald du scrollst, malt ein Pinsel eine dünne blaue Linie vom Eis herab. Daraus wird ein Bach, ein Fluss, ein Delta, das Meer. Dann lässt die Sonne Wasserdampf aufsteigen, über den Gipfeln ziehen Wolken auf. Und du bist wieder am Anfang.

Scrollen hört fast nie auf. Feeds laufen endlos weiter, und meistens scrollen wir, ohne wirklich hinzuschauen. „Der Kreislauf des Wassers“ ist auch endlos, aber in sich geschlossen: ein Fluss, eine Runde und etwas, das sich anzuschauen lohnt. Achtsam statt gedankenlos.

Eine Webseite, die im Kreis läuft, habe ich vorher noch nie gesehen. Hier gibt es keinen Titelbildschirm und keine letzte Seite. Das letzte Bild, Wolken über den Gipfeln und fallender Schnee, ist zugleich das erste. Scrollst du weiter, beginnt der Fluss von vorn, in beide Richtungen.

Genau das ist mein liebster Moment: wenn die Wolken wieder zum Anfang werden. Unterwegs erscheinen ein paar Zeilen Text, und das Wasser bringt die Landschaft zum Leben: Tannen, Rehe, ein Reiher, Möwen über dem Meer.

## Wasser, gemalt mit Wasser {#water-painted-with-water}

Für ein Stück über den Wasserkreislauf passt Aquarell einfach perfekt. Die Farben sind ruhig und weich, ein Gegensatz zu den meisten Webseiten von heute.

Kein einziges Bild darin ist gezeichnet. Farbflächen, Tiere und sogar die Struktur des Papiers erzeugt der Code. Er startet jedes Mal mit denselben Zufallszahlen, deshalb sieht das Bild bei jedem Besuch gleich aus. Und statt einfach eingeblendet zu werden, malt der Pinsel jede Farbe kurz vor dem Fluss auf.

Gebaut habe ich es mit Claude Code in zwei Wochen. Für jede Änderung gab es eine Testseite mit Schiebereglern. Farben, Tempo des Pinsels und Papierstruktur habe ich nach Augenmaß eingestellt, erst dann kam die Änderung ins Stück. Die erste Version hat beim Scrollen geruckelt. Deshalb zeichnet jetzt der Grafikchip deines Geräts das Bild, mit WebGL, einer Grafiktechnik des Browsers.

Also: Scroll langsam, und bleib bis zu dem Moment, in dem die Wolken über den Gipfeln wieder zum Anfang werden.

{% include river-returns.html
   img="/assets/img/2026-11-30-river-returns/share.jpg"
   alt="Das Delta des Flusses mündet unter einer warmen Sonne in ein türkisfarbenes Meer, mit Möwen und einem Fischschwarm"
   label="Folge dem Wasser" %}
