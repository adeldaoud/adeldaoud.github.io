---
layout: default
title: Selected Work
permalink: /research/articles/
---

<div class="atlas selected-work">
  <div class="atlas-head">
    <h1>Selected Work</h1>
    <a href="{{ '/research/' | relative_url }}">Search all {{ site.data.research | size }} works →</a>
  </div>
  <nav class="selected-index" aria-label="Selected research themes">
    <a href="#imf">Public policy and sustainability</a>
    <a href="#earth">Earth observation</a>
    <a href="#statistics">Data Science and Social Statistics</a>
    <a href="#causal">Causal machine learning</a>
    <a href="#health">Poverty, health, disasters and crises</a>
    <a href="#scarcity">The Political Economy of Scarcity, Abundance, and Sufficiency</a>
  </nav>

  <section class="selected-group" id="imf">
    <h2>The Political Economy of Public Policy and Sustainability</h2>
    <p class="theme-blurb">Loan programs from the International Monetary Fund reshape the budgets of borrowing governments, often through austerity. In a series of studies I trace how these conditions ripple down to the health and welfare of children, and ask what a fairer set of policies would look like.</p>
    {% assign selection = site.data.research | where: 'selection', 'imf' | sort: 'position' %}
    {% for paper in selection %}
      {% include paper-row.html selected=true %}
    {% endfor %}
  </section>

  <section class="selected-group" id="earth">
    <h2>Seeing poverty from space</h2>
    <p class="theme-blurb">Surveys and censuses are expensive and quickly go out of date. With co-authors I train deep learning models to read satellite imagery and estimate living standards at fine spatial resolution, building proxies that extend social measurement to places and times where survey data are missing.</p>
    {% assign selection = site.data.research | where: 'selection', 'earth' | sort: 'position' %}
    {% for paper in selection %}
      {% include paper-row.html selected=true %}
    {% endfor %}
  </section>

  <section class="selected-group" id="statistics">
    <h2>Data Science and Social Statistics</h2>
    <p class="theme-blurb">When can a model that predicts an outcome also help us explain it? These papers examine how the question we ask shapes the data we need, the assumptions we make and the conclusions we can draw.</p>
    {% assign selection = site.data.research | where: 'selection', 'statistics' | sort: 'position' %}
    {% for paper in selection %}
      {% include paper-row.html selected=true %}
    {% endfor %}
  </section>

  <section class="selected-group" id="causal">
    <h2>Causal machine learning</h2>
    <p class="theme-blurb">Much of my methodological work asks how machine learning can serve causal questions rather than mere prediction. These papers develop tools for encoding causal assumptions as graphs, estimating heterogeneous effects, and clarifying when learned models can and cannot support causal claims.</p>
    {% assign selection = site.data.research | where: 'selection', 'causal' | sort: 'position' %}
    {% for paper in selection %}
      {% include paper-row.html selected=true %}
    {% endfor %}
  </section>

  <section class="selected-group" id="health">
    <h2>The Political Economy of Poverty, Health, Disasters, and Crises</h2>
    <p class="theme-blurb">Who is most likely to lose a home, go hungry or fall ill after a disaster? My co-authors and I study how poverty and public policy shape these risks, from child deprivation across countries to the long-term health of people who lost their homes in Japan.</p>
    {% assign selection = site.data.research | where: 'selection', 'health' | sort: 'position' %}
    {% for paper in selection %}
      {% include paper-row.html selected=true %}
    {% endfor %}
  </section>

  <section class="selected-group" id="scarcity">
    <h2>The Political Economy of Scarcity, Abundance, and Sufficiency</h2>
    <p class="theme-blurb">Before the empirical work, a conceptual question motivated me. What do we actually mean by scarcity? These papers reconstruct the idea across economics and sociology, and connect it to abundance and sufficiency as alternative ways of relating human wants to available resources.</p>
    {% assign selection = site.data.research | where: 'selection', 'scarcity' | sort: 'position' %}
    {% for paper in selection %}
      {% include paper-row.html selected=true %}
    {% endfor %}
  </section>

  <div class="atlas-related">
    <a href="{{ '/research/' | relative_url }}">Search all works →</a>
    <a href="{{ '/research/' | relative_url }}?view=map">Map and timeline →</a>
    <a href="https://scholar.google.com/citations?user=iCDKhFsAAAAJ&amp;hl=en">Google Scholar ↗</a>
  </div>
</div>
