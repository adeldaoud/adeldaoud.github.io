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
