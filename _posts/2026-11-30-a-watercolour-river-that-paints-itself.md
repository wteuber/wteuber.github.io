---
layout: post
title: "A Watercolour River That Paints Itself as You Scroll"
subtitle: A digital art experiment, a web page that runs in a circle. A watercolour river flows from a glacier to the sea and comes back as a cloud, painted by code as you scroll.
cover-img: /assets/img/2026-11-30-river-returns/cover-dark.jpg
thumbnail-img: /assets/img/2026-11-30-river-returns/thumbnail.jpg
share-img: /assets/img/2026-11-30-river-returns/share.jpg
tags: [kids, animation, webgl, claude-code]
author: Wolfgang Teuber
ref: river-returns
---

## Try it

The River Returns opens in your browser and works on a computer, a phone or a tablet. Scroll slowly. The words come in English and German, with a switch in the top right corner.

{% include river-returns.html
   img="/assets/img/2026-11-30-river-returns/glacier-en.jpg"
   alt="Watercolour glacier: three pale blue peaks, a thin stream running down from the ice, and the text of the Glacier scene"
   label="Open The River Returns" %}

## Endless, but contained

Snow falls on three mountain peaks. As you scroll, a brush paints a thin blue line down from the ice. It becomes a stream, a river, a delta, the sea. Then the sun lifts vapour into the sky, clouds gather over the peaks, and you're back where you started.

Most scrolling never stops. Feeds keep going, and most of the time we scroll without really looking. The River Returns is endless too, but it's contained: one river, one loop, and something worth looking at. Mindful, not mindless.

I'd never seen a web page that runs in a circle before. This one has no title screen and no last page. Its final picture, clouds over the peaks with snow falling, is also its first, so you can keep scrolling in either direction and the river starts again.

That moment, when the clouds turn back into the beginning, is my favourite part. Along the way a few lines of text appear, and the water brings the landscape to life: fir trees, deer, a heron, gulls over the sea.

## Water, painted with water

Watercolour is the perfect fit for a piece about the water cycle. It's calm and soft, too, a contrast to the way most websites look today.

There isn't a single drawn image in it. Every wash, every animal and even the grain of the paper is created by code. It starts from the same random values each time, so the picture looks the same on every visit. And instead of fading in, each colour is brushed on just ahead of the river.

I built it with Claude Code over two weeks. For each change I made a test page with sliders, and tuned the wash colours, the brush timing and the paper texture by eye before the change went into the piece. The first version was too slow to scroll smoothly, so it's now drawn by your device's graphics chip, using a web technology called WebGL.

So scroll slowly, and stay for the moment the clouds over the peaks become the beginning again.

{% include river-returns.html
   img="/assets/img/2026-11-30-river-returns/share.jpg"
   alt="The river's delta flowing into a teal sea under a warm watercolour sun, with gulls and a shoal of fish"
   label="Follow the water" %}
