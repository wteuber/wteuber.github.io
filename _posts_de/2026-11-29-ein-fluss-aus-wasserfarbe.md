---
title: "Ein Fluss aus Wasserfarbe: Er malt sich selbst, während du scrollst"
subtitle: Sieben kurze Szenen führen Kinder von sechs bis zehn Jahren vom Gletscher ans Meer und als Wolke wieder zurück. Die Schleife endet nie, jeder Pinselstrich ist Code, und inzwischen läuft alles flüssig im Browser. Ein Werkstattbericht.
cover-img: /assets/img/2026-11-29-river-returns/cover-dark.jpg
thumbnail-img: /assets/img/2026-11-29-river-returns/thumbnail.jpg
share-img: /assets/img/2026-11-29-river-returns/share.jpg
tags: [kids, animation, webgl, claude-code]
author: Wolfgang Teuber
ref: river-returns
---

Auf drei Berggipfel fällt Schnee. Sobald du scrollst, malt ein Pinsel eine dünne blaue Linie vom Eis herab. Daraus wird ein Bach, dann ein Fluss, dann ein Delta, das ins Meer mündet. Die Sonne lässt Wasserdampf aufsteigen, über den Gipfeln ziehen Wolken auf. Und du bist wieder am Anfang.

Das ist The River Returns: ein Aquarell über den Wasserkreislauf, das sich beim Scrollen selbst malt. Gedacht ist es für Kinder von sechs bis zehn Jahren.

{% include river-returns.html
   img="/assets/img/2026-11-29-river-returns/glacier-de.jpg"
   alt="Gletscher in Wasserfarbe: drei hellblaue Gipfel, ein dünner Bach fließt vom Eis herab, daneben der Text der Szene Gletscher"
   label="The River Returns öffnen" %}

## Sieben Szenen, kein Anfang, kein Ende {#seven-scenes-no-start-and-no-end}

Das Stück hat sieben kurze Szenen: Gletscher, Bach, Tal, Delta, Meer, Sonne und Wolke. In jeder erscheinen ein paar Zeilen Text in einer Ecke, wie mit Tinte gemalt. Sie erklären, warum Eis wandert, warum Wasser immer bergab fließt und warum das Meer salzig ist.

Unterwegs bringt das Wasser alles zum Leben. Am Bach wachsen Blumen und junge Tannen. Zwei Rehe kommen zum Trinken herunter, im Dorf am Fluss dreht sich ein Mühlrad. Im Delta jagt ein Reiher, Fische stehen in der Strömung, und über dem Meer segeln Möwen.

{% include river-returns.html
   img="/assets/img/2026-11-29-river-returns/valley-de.jpg"
   alt="Tal in Wasserfarbe: grüne und ockerfarbene Flächen, ein Fluss mit zwei Rehen am Ufer und eine Mühle mit Wasserrad, daneben der Text der Szene Tal" %}

Es gibt keinen Titelbildschirm und keine letzte Seite. Das letzte Bild, Wolken über den Gipfeln und fallender Schnee, ist zugleich das erste. Scrollst du weiter, beginnt der Fluss von vorn. Das klappt in beide Richtungen.

{% include river-returns.html
   img="/assets/img/2026-11-29-river-returns/peaks.jpg"
   alt="Drei Gipfel in Wasserfarbe unter einer grau-violetten Wolkenbank, Schneeflocken fallen"
   caption="Das letzte Bild einer Runde ist auch das erste: Wolken über den Gipfeln, Schnee fällt." %}

## Gemalt wird nur mit Code {#every-brush-stroke-is-code}

Kein einziges Bild darin ist gezeichnet. Farbflächen, Fluss, Tiere und sogar die Struktur des Papiers erzeugt der Code aus festgelegten Zufallszahlen. Deshalb sieht das Bild bei jedem Besuch gleich aus. Jede Farbfläche bekommt kurz vor dem Fluss ein paar weiche Pinselstriche, statt einfach eingeblendet zu werden.

Gebaut habe ich es mit Claude Code, in kleinen Schritten über zwei Wochen. Jede Änderung hat als Experiment angefangen: eine eigene Seite mit Schiebereglern für die wichtigen Werte und einem Schalter zum Vergleich mit der aktuellen Version. Die Werte habe ich nach Augenmaß eingestellt. Erst danach kam die Änderung ins Stück.

{% include river-returns.html
   img="/assets/img/2026-11-29-river-returns/sun-de.jpg"
   alt="Meer in Wasserfarbe unter einer warmen Sonne: Sonnenstrahlen, aufsteigender Dampf, ein Fischschwarm und das Delta des Flusses, daneben der Text der Szene Sonne" %}

## Schön, aber zu langsam {#beautiful-but-too-slow}

Die erste Version hat alles mit SVG und CSS gezeichnet: Hunderte kleiner Ebenen, jede mit eigenem Aquarellfilter, animiert mit GSAP. Das sah gut aus. Aber in Chrome auf meinem Intel-Mac hat ein Bild 17 bis 27 Millisekunden gebraucht. Das Scrollen hat geruckelt, am stärksten über dem Meer.

Also habe ich die Darstellung neu bauen lassen. Die Bilder entstehen immer noch aus genau demselben Code. Jedes Teil wird jetzt aber nur einmal berechnet, auf die Grafikkarte geladen und mit WebGL, der Grafikschnittstelle des Browsers, auf eine einzige Fläche gezeichnet. Aus den Pinselstrichen sind Zeitkarten geworden: Für jeden Pixel steht darin, wann der Pinsel ihn erreicht.

Das Ergebnis: Ein Bild braucht jetzt weniger als eine halbe Millisekunde Rechenzeit im Skript. Das Scrollen läuft gleichmäßig mit 60 Bildern pro Sekunde.

Beim Umbau ist unterwegs einiges kaputtgegangen. In einer Gletscherfläche ist ein gestufter weißer Streifen aufgetaucht, und manche Flächen sind eine Sekunde zu früh erschienen. Damit das nicht wiederkommt, vergleichen jetzt Tests die wichtigsten Bilder mit Referenzbildern.

## Probier es aus {#try-it}

Scroll langsam und schau dem Pinsel zu. Die Texte gibt es auf Deutsch und Englisch, umschalten kannst du oben rechts. Gemacht ist das Stück für Maus oder Trackpad. Auf Handys und Tablets habe ich es noch nicht ausprobiert.

{% include river-returns.html
   img="/assets/img/2026-11-29-river-returns/share.jpg"
   alt="Das Delta des Flusses mündet unter einer warmen Sonne in ein türkisfarbenes Meer, mit Möwen und einem Fischschwarm"
   label="Folge dem Wasser" %}
