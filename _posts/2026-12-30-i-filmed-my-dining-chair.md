---
layout: post
title: "I Filmed My Dining Chair. An Hour Later I Could Turn It Around in a Browser."
subtitle: Two short phone videos, a sheet of A4 paper and two prompts. How my dining chair became a 3D model, and what I'd do differently next time.
cover-img: /assets/img/2026-12-30-dining-chair/cover-dark.jpg
thumbnail-img: /assets/img/2026-12-30-dining-chair/thumbnail.jpg
share-img: /assets/img/2026-12-30-dining-chair/share.jpg
tags: [3d, webgl, claude-code]
author: Wolfgang Teuber
ref: dining-chair-3d
---

## Try it

This is one of my dining chairs. Drag to turn it, zoom in on the fabric, look underneath, or switch on the measurements, which were worked out from the video.

{% include dining-chair.html
   img="/assets/img/2026-12-30-dining-chair/measurements-en.jpg"
   alt="3D model of an oak dining chair with a slatted back and a grey woven seat, with lines showing its width, depth, height and seat height"
   label="Turn the chair around" %}

## Two videos and a sheet of paper

I put a sheet of A4 paper down next to the chair, so there would be something of a known size in the picture. Then I filmed two clips with my phone, 70 and 34 seconds long.

I gave both videos to Claude Code and asked for a 3D model I could open in Blender, a free 3D program. I told it that the white sheet was A4, and asked for some pictures so I could judge how close the model came to the real chair.

The second prompt was one sentence: "make an interactive html page to look at the chair from all sides."

I wrote nothing else until the page was finished. The first clip is from 16:44, the page from 17:45.

## What happened in that hour

First, the software worked out where my phone had been. It matched hundreds of small details between the video frames and followed how they shifted. The A4 sheet gave it the scale, because A4 is always 210 by 297 mm.

Then it measured the chair in the frames and wrote a short program that builds it from separate parts: legs, slats, seat. So this isn't a scan. The oak grain and the fabric are generated to look like mine, not copied.

Drag the handle to compare a frame from my video with the model, seen from the same spot.

{% include sketch-to-game.html
   sketch="/assets/img/2026-12-30-dining-chair/chair-video.jpg"
   game="/assets/img/2026-12-30-dining-chair/chair-model.jpg"
   ratio="640 / 710"
   sketch_alt="Frame from the video: the oak chair on a wooden floor, seen from above"
   game_alt="The 3D model of the chair, seen from the same spot"
   left_tag="video"
   right_tag="3D model"
   slider_label="Slide between the video frame and the 3D model"
   slider_hint="Drag the handle to compare the video and the model" %}

## Felt pads right, screws wrong

I was surprised how close it looks. It even got the felt pads under the legs.

The screws on the underside look nice too, but they're wrong. I find that interesting: so many details are right, and then the screws aren't.

## What I'd do differently

I like the result, but it used a lot of tokens, the units AI usage is measured in. So afterwards I asked the AI what I could have done better. Its main tips:

- Take a tape measure and about ten photos instead of a video.
- Say what the model is for and how accurate it has to be. I had written "true-to-original". "Within 1 cm" would have been far cheaper.
- Name everything you want at the start, including the web page.
- Ask for a rough version first, then send all corrections in one message.

It also said it should have asked me for a few measurements before starting. That chat is where I learned the most.

## Why a chair?

I didn't need a 3D model of a chair. I was curious how much effort something like this would be for me. I had some 3D experience, and I'd expected more work.

That makes me optimistic. If there's something you've always wanted to try, this might be a good time to find out how much work it really is.

{% include dining-chair.html
   img="/assets/img/2026-12-30-dining-chair/below.jpg"
   alt="The 3D chair seen from below: four legs, the dark underside of the seat and the wooden frame"
   label="Look underneath"
   view="below" %}
