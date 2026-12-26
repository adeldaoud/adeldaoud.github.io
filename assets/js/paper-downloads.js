// Keep ordinary source links for no-JS visits and repositories that require
// browser navigation. For CORS-enabled PDFs, save the file with a readable name.
document.addEventListener('click', async event => {
  const link = event.target.closest('a.paper-download[data-save]');
  if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
  event.preventDefault();
  if (link.hasAttribute('aria-busy')) return;
  const label = link.querySelector('span');
  link.setAttribute('aria-busy','true');
  label.textContent = 'Downloading…';
  const timer = new AbortController();
  const timeout = setTimeout(() => timer.abort(), 45000);
  try {
    const response = await fetch(link.href, {credentials:'omit',signal:timer.signal});
    if (!response.ok) throw Error('Unavailable');
    const pdf = await response.blob();
    if (await pdf.slice(0,5).text() !== '%PDF-') throw Error('No PDF');
    const save = document.createElement('a');
    save.href = URL.createObjectURL(pdf);
    save.download = link.dataset.save;
    document.body.append(save);
    save.click();
    save.remove();
    setTimeout(() => URL.revokeObjectURL(save.href),60000);
    label.textContent = 'Download PDF';
  } catch {
    // Network policies can differ across repositories. Offer the original link
    // without opening an unsolicited new page or losing the current search.
    delete link.dataset.save;
    label.textContent = 'Open PDF at source ↗';
  } finally {
    clearTimeout(timeout);
    link.removeAttribute('aria-busy');
  }
});

// The regular image and source links also work without JavaScript.
document.addEventListener('click', event => {
  const trigger = event.target.closest('a.open-figure, a.figure-enlarge');
  if (!trigger || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey ||
      event.shiftKey || event.altKey || !window.HTMLDialogElement) return;
  event.preventDefault();

  const figure = trigger.closest('figure');
  const paper = figure.closest('.paper-row, .atlas-body');
  const viewer = document.createElement('dialog');
  viewer.className = 'figure-viewer';
  viewer.setAttribute('aria-labelledby', 'figure-title');
  viewer.innerHTML = `
    <div class="figure-bar">
      <strong id="figure-title"></strong>
      <button type="button" class="figure-close" aria-label="Close figure" autofocus>×</button>
    </div>
    <div class="figure-viewport" tabindex="0"><img></div>
    <div class="figure-footer">
      <span></span>
      <button type="button" class="figure-zoom" aria-pressed="false">Actual size</button>
    </div>`;
  const image = viewer.querySelector('img');
  const viewport = viewer.querySelector('.figure-viewport');
  const zoom = viewer.querySelector('.figure-zoom');
  const label = figure.querySelector('.figure-enlarge').textContent.trim();
  const title = paper.querySelector('h2, h3').textContent.trim();
  viewer.querySelector('#figure-title').textContent = title;
  viewer.querySelector('.figure-footer span').textContent = label;
  zoom.before(figure.querySelector('.figure-source').cloneNode(true));
  image.alt = figure.querySelector('img').alt;
  image.src = trigger.href;
  function scale(x,y) {
    const full = viewport.classList.toggle('actual');
    zoom.textContent = full ? 'Fit to screen' : 'Actual size';
    zoom.setAttribute('aria-pressed',String(full));
    viewport.scrollLeft = image.clientWidth*x - viewport.clientWidth/2;
    viewport.scrollTop = image.clientHeight*y - viewport.clientHeight/2;
  }
  zoom.onclick = () => scale(.5,.5);
  image.onclick = e => scale(e.offsetX/image.clientWidth, e.offsetY/image.clientHeight);
  viewer.querySelector('.figure-close').onclick = () => viewer.close();
  viewer.onclick = e => { if (e.target === viewer) viewer.close(); };
  viewer.onclose = () => viewer.remove();
  document.body.append(viewer);
  viewer.showModal();
});
