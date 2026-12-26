// The site embeds the reviewed catalogue at build time. No client-side API calls.
(() => {
  'use strict';
  const root = document.querySelector('.atlas');
  if (!root) return;
  const find = selector => root.querySelector(selector);
  const papers = JSON.parse(find('#atlas-works').textContent).sort((a,b) => b.year - a.year || a.title.localeCompare(b.title));
  if (!papers.length) return;

  // Map coordinates in fractions of the width, then vertical positions in pixels.
  // Narrow screens use two columns. Short names label the mobile timeline.
  // The timeline moves from substantive research to methods, independent of first year.
  const themes = [
    {id:'scarcity', name:'The Political Economy\nof Scarcity, Abundance,\nand Sufficiency', short:'Pol. economy', color:'#404f32', x:.122, y:145, mobile:[0,0]},
    {id:'poverty-health', name:'Global Poverty, Health,\nand the Social Epidemiology\nof Disaster', short:'Poverty & health', color:'#dd9c6e', x:.369, y:145, mobile:[1,0]},
    {id:'public-policy', name:'The Political Economy\nof Public Policy, Poverty,\nInequality, and Development', short:'Public policy', color:'#9b5031', x:.616, y:141, mobile:[1,1]},
    {id:'text', name:'Language Models\nand Text Analysis', short:'Text & AI', color:'#705043', x:.774, y:311, mobile:[.5,3]},
    {id:'statistics', name:'Data Science and\nSocial Statistics', short:'Statistics', color:'#886d63', x:.218, y:308, mobile:[0,1]},
    {id:'causal', name:'The Application and\nDevelopment of Causal\nMachine Learning', short:'Causal ML', color:'#252821', x:.493, y:318, mobile:[0,2]},
    {id:'earth', name:'Computer Vision,\nEarth Observation\nand Poverty Mapping', short:'Vision & EO', color:'#758452', x:.867, y:145, mobile:[1,2]}
  ];
  const byId = Object.fromEntries(themes.map(t => [t.id, t]));
  const name = t => t.name.replaceAll('\n',' ');
  const yearMin = papers.at(-1).year, yearMax = papers[0].year;
  const years = Array.from({length: yearMax - yearMin + 1}, (_,i) => yearMin + i);
  const chart = find('.atlas-chart'), tip = find('.atlas-tip');
  const dialog = find('dialog'), body = find('.atlas-body'), back = find('.atlas-back');
  let timeline = false;
  const heading = find('.atlas-summary');
  heading.textContent = papers.length + ' works · ' + themes.length + ' themes · ' + yearMin + '–' + yearMax;
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  function button(cls, text, action) {
    const el = make('button', cls, text);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  }
  function link(label, url) {
    const el = make('a', '', label + ' ↗');
    el.href = url;
    el.target = '_blank';
    el.rel = 'noopener';
    return el;
  }
  function color(el, t) {
    el.style.setProperty('--tone', t.color);
    return el;
  }
  const position = (el, x, y) => Object.assign(el.style, {left:x+'px', top:y+'px'});
  const workId = p => p.scholar || p.id;
  const isBook = p => p.kind === 'book';
  const date = p => p.dateLabel || String(p.year);
  const status = p => isBook(p) ? 'Book' : p.status === 'working' ? 'Working paper' : 'Published';
  const metadata = p => [date(p),p.venue,status(p),p.starred ? '★ Special mention' : ''].filter(Boolean).join(' · ');
  const dotMap = new Map();

  // A line counts works assigned to this pair of themes. It is not a citation.
  const bridges = new Map();
  const pair = (a,b) => [a,b].sort().join('--');
  for (const p of papers) {
    if (!p.also) continue;
    const key = pair(p.theme,p.also);
    if (!bridges.has(key)) bridges.set(key, []);
    bridges.get(key).push(p);
  }

  // Match primary markers only. Keep the full layout so positions never shift.
  const keyTests = {
    published: p => !isBook(p) && p.status === 'published',
    working: p => p.status === 'working',
    starred: p => p.starred,
    book: p => isBook(p) && p.status === 'published',
    planned: p => isBook(p) && p.status === 'planned',
    shared: p => p.also
  };
  let activeKey = '';
  const keyButtons = [...root.querySelectorAll('button[data-key]')];
  const matchesKey = p => !activeKey || keyTests[activeKey](p);
  const relatedWorks = (a,b) => (bridges.get(pair(a.id,b.id)) || []).filter(matchesKey);
  function chooseKey(key) {
    activeKey = activeKey === key ? '' : key;
    hideTip();
    for (const control of keyButtons) {
      control.setAttribute('aria-pressed',String(control.dataset.key === activeKey));
    }
    for (const t of themes) {
      const shown = t.works.filter(matchesKey);
      for (const p of t.works) {
        const dot = dotMap.get(p);
        dot.disabled = !matchesKey(p);
        dot.tabIndex = p === shown[0] ? 0 : -1;
      }
      for (const el of [t.label,t.bubble]) {
        el.disabled = !shown.length;
        el.setAttribute('aria-label',name(t) + ', ' + shown.length + (shown.length === 1 ? ' work' : ' works'));
      }
    }
    const count = papers.filter(matchesKey).length;
    find('.atlas-count').textContent = activeKey ? count + ' of ' + papers.length + ' works highlighted' : '';
    find('.atlas-reset').hidden = !activeKey;
    render(false);
  }
  for (const el of keyButtons) el.onclick = () => chooseKey(el.dataset.key);
  find('.atlas-reset').onclick = () => {
    const current = find('.atlas-key [aria-pressed="true"]');
    chooseKey('');
    current?.focus({preventScroll:true});
  };
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && activeKey && !dialog.open && view !== 'papers') chooseKey('');
  });

  const hideTip = () => {
    tip.hidden = true;
    chart.querySelector('.atlas-path.active')?.classList.remove('active');
  };
  function showTip(el, text, meta, bridge) {
    hideTip();
    if (dialog.open) return;
    if (bridge) {
      const line = chart.querySelector('#connection-' + bridge);
      if (line) {
        line.classList.add('active');
        line.style.setProperty('--tone',el.style.getPropertyValue('--tone'));
      }
    }
    tip.replaceChildren(make('small','',meta), document.createTextNode(text));
    tip.hidden = false;
    const spot = el.getBoundingClientRect(), container = root.getBoundingClientRect();
    const x = spot.left - container.left + (spot.width - tip.offsetWidth) / 2;
    const header = document.querySelector('.site-header')?.getBoundingClientRect().bottom || 0;
    const above = spot.top - tip.offsetHeight - 12;
    const y = above > header || spot.bottom + 12 + tip.offsetHeight > innerHeight ? above : spot.bottom + 12;
    position(tip, Math.max(0, Math.min(container.width - tip.offsetWidth,x)), y - container.top);
  }
  function hint(el, show) {
    el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(); });
    el.addEventListener('focus', () => { if (el.matches(':focus-visible')) show(); });
    el.addEventListener('blur', hideTip);
    el.addEventListener('pointerleave', hideTip);
  }
  window.addEventListener('scroll', hideTip, {passive:true});
  root.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });

  // One dialog for theme lists, cross-topic lists and individual works.
  // Native modal focus trapping and Escape handling also work on touch devices.
  function openPanel(title, previous) {
    hideTip();
    back.hidden = !previous;
    back.onclick = previous || null;
    const h = make('h2','', title);
    h.id = 'atlas-title';
    h.tabIndex = -1;
    body.replaceChildren(h);
    if (!dialog.open) dialog.showModal();
    h.focus({preventScroll:true});
    dialog.scrollTop = 0;
  }
  find('.atlas-close').onclick = () => dialog.close();
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
  });
  function listWorks(t, second) {
    const list = second ? relatedWorks(t,second) : t.works.filter(matchesKey);
    if (!list.length) return;
    const title = second ? name(t) + ' × ' + name(second) : name(t);
    openPanel(title);
    body.prepend(make('p','atlas-meta', list.length + (list.length === 1 ? ' work' : ' works') + ' · ' + (list.at(-1).year === list[0].year ? list[0].year : list.at(-1).year + '–' + list[0].year)));
    const section = {'public-policy':'imf',earth:'earth',causal:'causal',scarcity:'scarcity','poverty-health':'health',statistics:'statistics'}[t.id];
    if (!second && section) {
      const row = make('p','atlas-meta');
      row.append(link('Read the theme overview',root.dataset.articles + '#' + section));
      body.append(row);
    }
    if (!second) {
      const connections = make('div','atlas-tags');
      for (const other of themes) {
        const shared = relatedWorks(t,other);
        if (shared.length) connections.append(color(button('', 'With ' + other.short + ' (' + shared.length + ')', () => listWorks(t,other)),other));
      }
      body.append(connections);
    } else {
      back.hidden = false;
      back.onclick = () => listWorks(t);
    }
    for (const p of list) {
      const entry = button('atlas-entry', p.title, () => {
        const top = dialog.scrollTop;
        showWork(p, list, () => {
          listWorks(t, second);
          dialog.scrollTop = top;
          body.querySelectorAll('.atlas-entry')[list.indexOf(p)].focus({preventScroll:true});
        });
      });
      entry.append(make('small','',metadata(p)));
      body.append(entry);
    }
  }
  function showWork(p, list = byId[p.theme].works.filter(matchesKey), previous = null) {
    openPanel(p.title, previous);
    const tags = make('div','atlas-tags');
    for (const key of [p.theme,p.also].filter(Boolean)) {
      const t = byId[key];
      const primary = byId[p.theme];
      const target = t.works.some(matchesKey) ? () => listWorks(t) : () => listWorks(primary,t);
      tags.append(color(button('',name(t) + ' →', target),t));
    }
    body.prepend(tags, make('p','atlas-meta',metadata(p)));
    if (p.subtitle) body.append(make('p','paper-subtitle',p.subtitle));
    body.append(make('p','',p.authors));
    // Reuse the same chart and links on the home map and in the catalogue.
    const source = document.getElementById('paper-' + workId(p));
    const content = source.content || source;
    const figure = content.querySelector('figure');
    const actions = make('div','atlas-links');
    const access = content.querySelector('.paper-actions');
    if (access) actions.append(...access.cloneNode(true).children);
    if (!isBook(p)) {
      const scholar = 'https://scholar.google.com/citations?view_op=view_citation&hl=en&user=iCDKhFsAAAAJ&citation_for_view=iCDKhFsAAAAJ:' + encodeURIComponent(p.scholar);
      actions.append(link(p.status === 'working' ? 'View working paper' : 'View publication',p.url),link('Google Scholar', scholar));
    }
    body.append(actions);
    if (figure) body.append(figure.cloneNode(true));
    if (list.length < 2) return;
    const i = list.indexOf(p), nav = make('div','atlas-nav');
    const step = n => showWork(list[(i + n + list.length) % list.length], list, previous);
    nav.append(button('','← Previous',() => step(-1)), make('span','',(i+1) + ' of ' + list.length), button('','Next →',() => step(1)));
    body.append(nav);
  }
  const makeSvg = (type,cls,attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg',type);
    node.setAttribute('class',cls);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    return node;
  };
  const backdrop = makeSvg('svg','atlas-bg',{'aria-hidden':'true',width:'100%',height:'100%'});
  const tickLayer = make('div','atlas-ticks');
  tickLayer.setAttribute('aria-hidden','true');
  chart.append(backdrop,tickLayer);

  for (const t of themes) {
    t.works = papers.filter(p => p.theme === t.id);
    t.label = color(button('atlas-label', t.name, () => listWorks(t)), t);
    t.label.setAttribute('aria-label',name(t) + ', ' + t.works.length + ' works');
    t.label.id = 'theme-' + t.id;
    t.bubble = button('atlas-group','',() => listWorks(t));
    t.bubble.tabIndex = -1;
    t.bubble.setAttribute('aria-label',t.label.getAttribute('aria-label'));
    chart.append(t.bubble, t.label);
    t.works.forEach((p,i) => {
      const dot = color(button('atlas-dot ' + p.status, '', () => showWork(p)),t);
      dot.id = 'work-' + workId(p);
      if (p.starred) dot.classList.add('starred');
      if (isBook(p)) {
        dot.classList.add('book');
        dot.append(find('.key-book svg').cloneNode(true));
      }
      dot.setAttribute('aria-label',p.title + ', ' + metadata(p));
      dot.setAttribute('aria-haspopup','dialog');
      dot.tabIndex = i === 0 ? 0 : -1;
      hint(dot, () => showTip(dot,p.title,[date(p),isBook(p) ? 'Book' : '',p.starred ? '★ Special mention' : '',name(t)].filter(Boolean).join(' · '),p.also && pair(p.theme,p.also)));
      dot.addEventListener('keydown', e => {
        const shift = {ArrowLeft:-1, ArrowUp:-1, ArrowRight:1, ArrowDown:1}[e.key];
        if (!shift) return;
        e.preventDefault();
        const step = timeline && !chart.classList.contains('narrow') ? -shift : shift;
        const shown = t.works.filter(matchesKey);
        const next = dotMap.get(shown[(shown.indexOf(p)+step+shown.length) % shown.length]);
        for (const work of t.works) dotMap.get(work).tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      });
      dotMap.set(p,dot);
      chart.append(dot);
    });
  }

  // A golden-angle spiral keeps the arrangement stable across screen sizes.
  function cluster(t, spacing) {
    const points = t.works.map((p,i) => {
      const a = i * Math.PI * (3 - Math.sqrt(5)) + t.x * 17;
      const r = spacing * Math.sqrt(i + .5);
      return [r * Math.cos(a),r * Math.sin(a)];
    });
    const radius = Math.sqrt(t.works.length - .5) * spacing + spacing * 1.18;
    return {points,radius};
  }
  function drawMap(width, mobile) {
    const spacing = mobile ? Math.min(14,(width / 2 - 5) / 11.65) : Math.min(16,width / 51);
    const diameter = Math.round(spacing * 1.21);
    chart.style.setProperty('--dot',diameter+'px');
    chart.style.setProperty('--hit',Math.floor(spacing * 1.55)+'px');
    const rowHeight = 11.65 * spacing + 70;
    const scale = mobile ? 1 : Math.min(1, .6 + width / 2350);
    const height = mobile ? rowHeight * 3 + spacing * 8 + 78 : 482 * scale + 54;
    chart.style.height = height + 'px';
    for (const t of themes) {
      const {points,radius} = cluster(t,spacing);
      const [col,row] = t.mobile;
      const x = width * (mobile ? .25 + col * .5 : t.x);
      const y = mobile ? row * rowHeight + 64 + (row === 3 ? 4 : 5.65) * spacing : t.y * scale + 24;
      Object.assign(t,{x0:x,y0:y,radius});
      position(t.bubble,x,y);
      t.bubble.style.width = t.bubble.style.height = 2*radius+'px';
      t.bubble.hidden = false;
      t.label.textContent = t.name;
      const gap = t.name.split('\n').length === 3 ? 41 : 30;
      position(t.label,x,mobile ? row*rowHeight + 33 : (t.y < 200 ? y-radius-gap : y+radius+gap));
      points.forEach(([dx,dy],i) => position(dotMap.get(t.works[i]),x+dx,y+dy));
    }
    for (const [key, all] of bridges) {
      const list = all.filter(matchesKey);
      if (!list.length) continue;
      const [a,b] = key.split('--').map(k => byId[k]);
      const dx = b.x0-a.x0, dy = b.y0-a.y0, len = Math.hypot(dx,dy);
      const bend = (mobile ? 10 : 24) * (dy < 0 ? -1 : 1);
      const midX = (a.x0+b.x0)/2 - dy*bend/len, midY = (a.y0+b.y0)/2 + dx*bend/len;
      function edge(t) {
        const angle = Math.atan2(midY-t.y0,midX-t.x0);
        return (t.x0+t.radius*Math.cos(angle))+' '+(t.y0+t.radius*Math.sin(angle));
      }
      const path = makeSvg('path','atlas-path',{id:'connection-'+key,
        d:'M '+edge(a)+' Q '+midX+' '+midY+' '+edge(b),
        'stroke-width':(mobile ? 1 : 1.35) * (1 + list.length)});
      // A wider hit area makes even a single shared work easy to pick.
      // The same lists are available to keyboard users through the themes.
      const hit = makeSvg('path','atlas-hit',{d:path.getAttribute('d'),'data-lavish-action':'true'});
      hit.addEventListener('click', () => listWorks(a,b));
      color(hit,a);
      hint(hit, () => showTip(hit, name(a) + ' × ' + name(b),
        list.length + (list.length === 1 ? ' work on both topics' : ' works on both topics'), key));
      backdrop.append(path,hit);
    }
    for (const t of themes) {
      backdrop.append(color(makeSvg('circle','atlas-halo',{cx:t.x0,cy:t.y0,r:t.radius}),t));
    }
  }

  function tick(year,x,y) {
    const label = make('span','atlas-year',String(year));
    position(label,x,y);
    tickLayer.append(label);
  }
  function drawTimeline(width, mobile) {
    const margin = mobile ? 42 : Math.min(187, Math.max(161,width * .25));
    const span = (width - margin - (mobile ? 13 : 10)) / (mobile ? themes.length : years.length);
    const cols = span >= 38 ? 2 : 1;
    const pitch = Math.min(22,Math.floor(span / cols) - 1);
    chart.style.setProperty('--hit',pitch+'px');
    chart.style.setProperty('--dot',Math.min(pitch-4,17)+'px');
    const lanes = mobile ? years.slice().reverse() : themes;
    const slots = mobile ? themes : years;
    const center = i => margin + (i+.5) * span;
    let offset = mobile ? 110 : 12;
    const boundaries = [];
    lanes.forEach((lane,i) => {
      const cells = slots.map(slot => {
        const [year,t] = mobile ? [lane,slot] : [slot,lane];
        return t.works.filter(p => p.year === year);
      });
      const height = Math.max(mobile ? 32 : 70, 12 + Math.ceil(Math.max(...cells.map(c=>c.length))/cols)*pitch);
      const y = offset + height/2;
      if (mobile) tick(lane,19,y);
      else position(lane.label,6,y);
      cells.forEach((cell,j) => {
        const rows = Math.ceil(cell.length/cols);
        cell.forEach((p,k) => {
          const row = Math.floor(k/cols);
          const count = Math.min(cols,cell.length-row*cols);
          const dx = (k % cols - (count-1)/2) * pitch;
          position(dotMap.get(p),center(j)+dx,y+(row-(rows-1)/2)*pitch);
        });
      });
      if (i) boundaries.push(offset);
      offset += height;
    });
    themes.forEach((t,i) => {
      t.bubble.hidden = true;
      t.label.textContent = mobile ? t.short : t.name;
      if (mobile) position(t.label,center(i)-6,96);
    });
    if (!mobile) years.forEach((year,i) => {
      const ends = i === 0 || i === years.length-1;
      const separated = Math.min(i,years.length-1-i) * span >= 44;
      if (ends || (separated && year % 2 === 0)) tick(year,center(i),offset+19);
    });
    chart.style.height = offset + (mobile ? 6 : 46) + 'px';
    for (const y of boundaries) backdrop.append(makeSvg('line','atlas-axis',{x1:0,x2:width,y1:y,y2:y}));
    slots.forEach((slot,i) => {
      backdrop.append(makeSvg('line','atlas-axis',{x1:center(i),x2:center(i),y1:mobile?110:12,y2:offset,'stroke-dasharray':'2 5'}));
    });
  }
  function render(animate) {
    hideTip();
    const width = chart.clientWidth;
    const mobile = width <= 614;
    const old = new Map();
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const el of dotMap.values()) old.set(el,[el.offsetLeft,el.offsetTop]);
    }
    backdrop.replaceChildren();
    tickLayer.replaceChildren();
    chart.classList.toggle('timeline',timeline);
    chart.classList.toggle('narrow',mobile);
    chart.setAttribute('aria-label',timeline ? 'Works by year and theme' : 'Works grouped by theme');
    find('.atlas-help').textContent = timeline
      ? 'Select a legend item to highlight works, or a marker to read more.'
      : 'Select a legend item to highlight works. Thicker lines mean more shared works.';
    if (timeline) drawTimeline(width,mobile);
    else drawMap(width,mobile);
    for (const [el,[x,y]] of old) {
      el.animate([{translate:(x-el.offsetLeft)+'px '+(y-el.offsetTop)+'px'},{translate:'0px 0px'}],
        {duration:500,easing:'cubic-bezier(.22,.85,.25,1)'});
    }
  }
  // Keep the list in the HTML so readers and search engines can see it without JS.
  const library = find('#papers');
  const controls = [...root.querySelectorAll('[data-view]')];
  const params = new URLSearchParams(location.search);
  // Keep links to earlier theme names usable.
  if (params.get('theme') === 'aid') params.set('theme','public-policy');
  if (['poverty','health'].includes(params.get('theme'))) params.set('theme','poverty-health');
  let view = library ? 'papers' : 'map';

  function saveState() {
    if (!library || !/^https?:$/.test(location.protocol)) return;
    const url = new URL(location.href);
    const values = {
      view:view === 'papers' ? '' : view,
      q:find('.library-search input').value.trim(), theme:find('.lib-topic').value,
      status:find('.lib-status').value, pdf:find('.lib-pdf').value,
      figures:find('.lib-figures').checked ? '1' : '', starred:find('.lib-starred').checked ? '1' : '',
      sort:find('.lib-sort').value
    };
    for (const [k,v] of Object.entries(values)) {
      if (!v || (k === 'sort' && v === 'featured')) url.searchParams.delete(k);
      else url.searchParams.set(k,v);
    }
    history.replaceState(null,'',url);
  }

  function setupLibrary() {
    const input = find('.library-search input'), topic = find('.lib-topic');
    const status = find('.lib-status'), order = find('.lib-sort'), clear = find('.lib-reset');
    const results = find('.library-results'), available = find('.lib-pdf');
    const starred = find('.lib-starred');
    const illustrated = find('.lib-figures'), more = find('.lib-more'), extras = find('#extra-filters');
    function showFilters(show) {
      extras.hidden = !show;
      more.setAttribute('aria-expanded',String(show));
    }
    more.onclick = () => showFilters(extras.hidden);
    const fold = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
      .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const imageCount = papers.filter(p=>p.figure).length;
    const records = papers.map(p => {
      const topics = [p.theme,p.also].filter(Boolean);
      const text = [p.title,p.subtitle || '',p.authors,p.venue,p.year,p.url,isBook(p) ? 'book' : '',p.dateLabel || '',...p.keywords,...(p.concepts || []),...topics.map(id=>name(byId[id]))];
      return {p,topics,haystack:fold(text.join(' ')),node:document.getElementById('paper-'+workId(p))};
    });
    for (const t of themes) topic.add(new Option(name(t),t.id));
    input.value = params.get('q') || '';
    for (const [key,select] of [['theme',topic],['status',status],['pdf',available],['sort',order]]) {
      const initial = params.get(key);
      if ([...select.options].some(o=>o.value === initial)) select.value = initial;
    }

    illustrated.checked = params.get('figures') === '1';
    starred.checked = params.get('starred') === '1';
    const extraCount = () => [status.value,available.value,illustrated.checked,starred.checked].filter(Boolean).length;
    showFilters(extraCount() > 0);

    function filter() {
      const words = fold(input.value).split(/\s+/).filter(Boolean);
      let count = 0;
      for (const {p,topics,haystack,node} of records) {
        const match = (!topic.value || topics.includes(topic.value))
          && (!status.value || (status.value === 'book' ? isBook(p) : status.value === p.status))
          && (!available.value || (!isBook(p) && !!p.pdf === (available.value === '1')))
          && (!starred.checked || p.starred)
          && (!illustrated.checked || p.figure)
          && words.every(word => haystack.includes(word));
        node.hidden = !match;
        if (match) count++;
      }
      find('.library-row [role=status]').textContent = count === papers.length
        ? imageCount + ' works with figures, tables or panels' : count + ' of ' + papers.length + ' works';
      more.querySelector('span').textContent = extraCount() ? 'Filters (' + extraCount() + ')' : 'Filters';
      find('.lib-empty').hidden = count !== 0;
      clear.hidden = !(input.value || topic.value || extraCount());
      saveState();
    }
    function sort() {
      records.sort(({p:a},{p:b}) => {
        if (order.value === 'featured') {
          const priority = p => p.featured || (p.selection ? 10 : 11);
          if (priority(a) !== priority(b)) return priority(a) - priority(b);
        }
        return (order.value === 'oldest' ? a.year-b.year : b.year-a.year) || a.title.localeCompare(b.title);
      });
      results.append(...records.map(r=>r.node));
      filter();
    }
    input.oninput = filter;
    topic.onchange = filter;
    status.onchange = available.onchange = illustrated.onchange = starred.onchange = filter;
    order.onchange = sort;
    clear.onclick = () => {
      input.value = topic.value = status.value = '';
      available.value = '';
      illustrated.checked = starred.checked = false;
      filter();
      input.focus();
    };
    results.addEventListener('click', e => {
      const tag = e.target.closest('.paper-tags a');
      if (!tag || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      input.value = tag.textContent;
      topic.value = status.value = available.value = '';
      illustrated.checked = starred.checked = false;
      filter();
      root.scrollIntoView({block:'start'});
    });
    find('.library-tools').hidden = false;
    sort();
  }

  function setView(next, animate = false) {
    const previous = view;
    view = next;
    timeline = view === 'timeline';
    if (library) library.hidden = view !== 'papers';
    find('.atlas-stage').hidden = find('#atlas-guide').hidden = view === 'papers';
    controls.forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.view === view)));
    if (view === 'papers') hideTip();
    else render(animate && previous !== 'papers');
    saveState();
  }
  for (const el of controls) el.onclick = () => {
    if (view !== el.dataset.view) setView(el.dataset.view,true);
  };
  find('.atlas-switch').hidden = false;
  const initial = params.get('view') || root.dataset.start;
  if (library) setupLibrary();
  setView(controls.some(btn=>btn.dataset.view === initial) ? initial : view);
  let width = chart.clientWidth;
  new ResizeObserver(() => {
    if (!chart.clientWidth || width === chart.clientWidth || view === 'papers') return;
    width = chart.clientWidth;
    render(false);
  }).observe(chart);
})();
