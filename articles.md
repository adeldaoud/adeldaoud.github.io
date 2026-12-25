---
layout: default
title: Selected Work
permalink: /research/articles/
---

# Selected Work

[Search papers by keyword, author or year →]({{ '/research/' | relative_url }})

<p class="work-intro">
My research sits at the intersection of causal inference, machine learning, and global development. Rather than list everything, this page highlights selected work grouped by theme, each with a visualization that captures the core idea. For the complete and always-current list of publications, see my <a href="https://scholar.google.se/citations?user=iCDKhFsAAAAJ&amp;hl=sv" target="_blank" rel="noopener">Google Scholar profile</a>.
</p>

<section class="work-theme" id="imf">
  <figure>
    <img src="{{ '/assets/images/research/imf-child-poverty-map.png' | relative_url }}" alt="World map shading the low- and middle-income countries by level of child poverty">
    <figcaption>Where child poverty concentrates: the low- and middle-income countries most exposed to IMF programs. <span class="fig-src">Figure from Daoud &amp; Johansson, &ldquo;Estimating Treatment Heterogeneity of IMF Programs on Child Poverty,&rdquo; 2019.</span></figcaption>
  </figure>
  <h2>The IMF, austerity, and children</h2>
  <p class="theme-blurb">Loan programs from the International Monetary Fund reshape the budgets of borrowing governments, often through austerity. In a series of studies I trace how these conditions ripple down to the health and welfare of children, and ask what a fairer set of policies would look like.</p>
  <ul class="featured-papers">
    <li>Daoud, Nosrati, Reinsberg, Kentikelenis, Stubbs &amp; King, &ldquo;Impact of IMF programs on child health,&rdquo; <span class="paper-venue">PNAS</span>, 2017. <a class="doi-link" href="https://doi.org/10.1073/pnas.1617353114" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Daoud &amp; Reinsberg, &ldquo;Structural adjustment, state capacity, and child health: Evidence from IMF programs,&rdquo; <span class="paper-venue">International Journal of Epidemiology</span>, 2018.</li>
    <li>Daoud, Reinsberg, Kentikelenis, Stubbs &amp; King, &ldquo;The IMF&rsquo;s Interventions in Food and Agriculture,&rdquo; <span class="paper-venue">Food Policy</span>, 2019. <a class="doi-link" href="https://doi.org/10.1016/j.foodpol.2019.01.005" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Daoud, Herlitz &amp; Subramanian, &ldquo;IMF fairness: Calibrating the policies of the IMF based on distributive justice,&rdquo; <span class="paper-venue">World Development</span>, 2022. <a class="doi-link" href="https://doi.org/10.1016/j.worlddev.2022.105924" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
  </ul>
</section>

<section class="work-theme" id="earth">
  <figure>
    <img src="{{ '/assets/images/research/eo-satellite-composite.jpg' | relative_url }}" alt="Satellite composite imagery of study regions in India, with a small locator map">
    <figcaption>Satellite composite imagery of study regions in India. Deep learning models read images like these to estimate living standards where survey data are missing. <span class="fig-src"><a href="https://doi.org/10.1007/s11205-023-03112-x">Daoud et al. (2023), Fig. 2</a>, reproduced under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</span></figcaption>
  </figure>
  <h2>Seeing poverty from space</h2>
  <p class="theme-blurb">Surveys and censuses are expensive and quickly go out of date. With co-authors I train deep learning models to read satellite imagery and estimate living standards at fine spatial resolution, building proxies that extend social measurement to places and times where survey data are missing.</p>
  <ul class="featured-papers">
    <li>Daoud, Jordan, Sharma, Johansson, Dubhashi, Paul &amp; Banerjee, &ldquo;Using satellite images and deep learning to measure health and living standards in India,&rdquo; <span class="paper-venue">Social Indicators Research</span>, 2023. <a class="doi-link" href="https://doi.org/10.1007/s11205-023-03112-x" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Kakooei &amp; Daoud, &ldquo;Increasing the confidence of predictive uncertainty: earth observations and deep learning for poverty estimation,&rdquo; <span class="paper-venue">IEEE Transactions on Geoscience and Remote Sensing</span>, 2024. <a class="doi-link" href="https://doi.org/10.1109/TGRS.2024.3392605" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Pettersson, Kakooei, Ortheden, Johansson &amp; Daoud, &ldquo;Time series of satellite imagery improve deep learning estimates of neighborhood-level poverty in Africa,&rdquo; <span class="paper-venue">IJCAI</span>, 2023.</li>
  </ul>
</section>

<section class="work-theme" id="causal">
  <figure>
    <img src="{{ '/assets/images/research/dag-blau-duncan.png' | relative_url }}" alt="Directed acyclic graph of a status-attainment model with nodes V, X, U, W, Y and their error terms">
    <figcaption>A directed acyclic graph encoding the causal assumptions of a model, here a reanalysis of Blau and Duncan&rsquo;s classic status-attainment model. These methods learn such structures directly with deep models. <span class="fig-src">Figure from Balgi, Daoud et al., &ldquo;Deep Learning with DAGs,&rdquo; 2025.</span></figcaption>
  </figure>
  <h2>Causal inference with machine learning</h2>
  <p class="theme-blurb">Much of my methodological work asks how machine learning can serve causal questions rather than mere prediction. These papers develop tools for encoding causal assumptions as graphs, estimating heterogeneous effects, and clarifying when learned models can and cannot support causal claims.</p>
  <ul class="featured-papers">
    <li>Balgi, Daoud, Pe&ntilde;a, Wodtke &amp; Zhou, &ldquo;Deep Learning with DAGs,&rdquo; <span class="paper-venue">Sociological Methods &amp; Research</span>, 2025.</li>
    <li>Daoud &amp; Dubhashi, &ldquo;Statistical Modeling: The Three Cultures,&rdquo; <span class="paper-venue">Harvard Data Science Review</span>, 2023. <a class="doi-link" href="https://doi.org/10.1162/99608f92.89f6fe66" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Jerzak, Johansson &amp; Daoud, &ldquo;Image-based Treatment Effect Heterogeneity,&rdquo; <span class="paper-venue">CLeaR</span>, 2023.</li>
    <li>Daoud, Jerzak &amp; Johansson, &ldquo;Conceptualizing Treatment Leakage in Text-based Causal Inference,&rdquo; <span class="paper-venue">NAACL</span>, 2022.</li>
  </ul>
</section>

<section class="work-theme" id="health">
  <figure>
    <img src="{{ '/assets/images/research/imf-effect-histogram.png' | relative_url }}" alt="Histogram of the estimated IMF effect on each individual child, spread around a dashed average line">
    <figcaption>The estimated effect of IMF programs on each child&rsquo;s poverty risk. The dashed line marks the average, while the spread shows how much the effect varies from child to child. <span class="fig-src">Figure from Daoud &amp; Johansson, 2019.</span></figcaption>
  </figure>
  <h2>Beyond the average: disasters, austerity, and uneven effects</h2>
  <p class="theme-blurb">An average effect summarizes a whole population in a single number, which can obscure real differences between people. Using machine learning to estimate effects at the individual level, these studies examine how the consequences of disasters and austerity vary from person to person, and how to recover that variation from data.</p>
  <ul class="featured-papers">
    <li>Shiba, Daoud, Hikichi, Yazawa, Aida, Kondo &amp; Kawachi, &ldquo;Heterogeneity in cognitive decline after a major disaster: a natural experiment study,&rdquo; <span class="paper-venue">Science Advances</span>, 2021. <a class="doi-link" href="https://doi.org/10.1126/sciadv.abj2610" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Daoud &amp; Johansson, &ldquo;The Impact of Austerity on Children: Uncovering effect heterogeneity in low- and middle-income countries,&rdquo; <span class="paper-venue">Social Science Research</span>, 2024.</li>
    <li>Shiba et al., &ldquo;Long-term Associations Between Disaster-related Home Loss and Health and Wellbeing of Older Survivors,&rdquo; <span class="paper-venue">Environmental Health Perspectives</span>, 2022. <a class="doi-link" href="https://doi.org/10.1289/EHP10903" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
  </ul>
</section>

<section class="work-theme" id="scarcity">
  <h2>Scarcity, abundance, and sufficiency</h2>
  <p class="theme-blurb">Before the empirical work, a conceptual question motivated me. What do we actually mean by scarcity? These papers reconstruct the idea across economics and sociology, and connect it to abundance and sufficiency as alternative ways of relating human wants to available resources.</p>
  <ul class="featured-papers">
    <li>Daoud, &ldquo;Unifying studies of Scarcity, Abundance, and Sufficiency,&rdquo; <span class="paper-venue">Ecological Economics</span>, 2018. <a class="doi-link" href="https://doi.org/10.1016/j.ecolecon.2018.01.019" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Daoud, &ldquo;A Framework for Synthesizing the Malthusian and Senian approaches: the 1943 Bengal Famine,&rdquo; <span class="paper-venue">Cambridge Journal of Economics</span>, 2017. <a class="doi-link" href="https://doi.org/10.1093/cje/bew071" target="_blank" rel="noopener">DOI&nbsp;&rarr;</a></li>
    <li>Daoud, &ldquo;(Quasi)Scarcity and Global Hunger: A Sociological Critique of the Scarcity Postulate,&rdquo; <span class="paper-venue">Journal of Critical Realism</span>, 2007.</li>
  </ul>
</section>

<section class="scholar-cta">
  <p>This is a curated selection. For the full and continuously updated list of publications, including working papers and conference proceedings, visit my <a href="https://scholar.google.se/citations?user=iCDKhFsAAAAJ&amp;hl=sv" target="_blank" rel="noopener">Google Scholar profile</a>.</p>
  <p><a class="btn btn-secondary" href="{{ '/research/' | relative_url }}">&larr; Back to Research</a></p>
</section>
