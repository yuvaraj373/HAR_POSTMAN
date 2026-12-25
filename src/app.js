(function () {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const setVisible = (element, visible) => { element.hidden = !visible; };
  const countLabel = (count, singular) => count + ' ' + singular + (count === 1 ? '' : 's');

  let capture = null;
  let matches = [];
  let page = 0;
  const pageSize = 25;

  function download(content, type, filename) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function refresh() {
    const selected = matches.filter((row) => row.selected).length;
    byId('count').textContent = selected + ' of ' + capture.rows.length + ' selected for export';
    byId('save').disabled = selected === 0;
    byId('all').disabled = matches.length === 0;
    byId('all').checked = selected > 0 && selected === matches.length;

    const bearer = matches.filter((row) => row.selected && row.authKind === 'Bearer').length;
    const missing = matches.filter((row) => row.selected && ['Missing', 'Redacted'].includes(row.authKind) && row.method !== 'OPTIONS');
    const origins = [...new Set(missing.map((row) => row.url.origin))].sort();
    const fallback = byId('fallback');
    const previous = fallback.value;
    fallback.replaceChildren(new Option('Leave missing Authorization unchanged', ''));
    origins.forEach((origin) => fallback.add(new Option(origin, origin)));
    fallback.value = origins.includes(previous) ? previous : '';

    byId('missingAuth').hidden = missing.length === 0;
    byId('details').hidden = selected === 0;
    byId('summary').textContent = countLabel(bearer, 'Bearer token') + ' captured · ' + countLabel(missing.length, 'missing Authorization');
    byId('authInfo').textContent = 'Bearer values use Postman bearer authentication. Custom headers remain in the Headers section.';
    byId('resInfo').textContent = byId('examples').checked
      ? 'Captured HTTP responses will be included as Postman examples.'
      : 'Response examples are disabled.';

    const notices = [];
    if (!byId('mask').checked) notices.push('Masking is off. Captured secrets may be stored as plain text.');
    if (matches.some((row) => row.selected && row.embeddedAuth)) notices.push('Credentials embedded in a URL will be removed. Configure authentication in Postman.');
    byId('warning').textContent = notices.join(' ');
    setVisible(byId('warning'), notices.length > 0);
  }

  function renderRows() {
    const root = byId('rows');
    root.replaceChildren();
    const first = page * pageSize;

    for (const row of matches.slice(first, first + pageSize)) {
      const line = document.createElement('label');
      line.className = 'row';

      const selected = document.createElement('input');
      selected.type = 'checkbox';
      selected.checked = row.selected;
      selected.addEventListener('change', () => { row.selected = selected.checked; refresh(); });

      const method = document.createElement('span');
      method.className = 'method';
      method.textContent = row.method;

      const address = document.createElement('span');
      address.className = 'address';
      address.innerHTML = '<span class="host"></span><span class="path"></span>';
      address.querySelector('.host').textContent = row.url.host;
      address.querySelector('.path').textContent = row.url.pathname;

      const auth = document.createElement('span');
      auth.className = 'authCol';
      auth.textContent = row.authKind === 'Missing' ? 'None' : row.authKind;

      const response = document.createElement('span');
      response.className = 'exampleCol';
      response.textContent = row.response ? 'Body' : 'None';

      const status = document.createElement('span');
      status.textContent = row.status || '—';

      line.append(selected, method, address, auth, response, status);
      root.append(line);
    }

    if (!matches.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No matching requests.';
      root.append(empty);
    }

    byId('range').textContent = matches.length ? (first + 1) + '–' + Math.min(first + pageSize, matches.length) + ' of ' + matches.length : '0 of 0';
    byId('prev').disabled = page === 0;
    byId('next').disabled = first + pageSize >= matches.length;
    setVisible(byId('pager'), matches.length > pageSize);
    refresh();
  }

  function applyFilters() {
    if (!capture) return;
    page = 0;
    const words = byId('search').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const domain = byId('domain').value;
    matches = capture.rows.filter((row) => {
      if (byId('api').checked && !row.api) return false;
      if (domain && row.url.host !== domain) return false;
      const haystack = (row.method + ' ' + row.url.host + row.url.pathname).toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
    renderRows();
  }

  function showLoaded(loaded) {
    setVisible(byId('drop'), !loaded);
    setVisible(byId('ready'), loaded);
    setVisible(byId('preview'), loaded);
    document.body.classList.toggle('loaded', loaded);
  }

  function loadFile(file) {
    const reader = file.text();
    byId('drop').classList.add('busy');
    reader.then((text) => {
      let data;
      try { data = JSON.parse(text.replace(/^\ufeff/, '')); }
      catch { throw new Error('Could not read this as HAR JSON.'); }
      capture = HarConverter.readHar(data);
      showLoaded(true);
      byId('filename').textContent = file.name;
      byId('filemeta').textContent = countLabel(capture.rows.length, 'request') + ' · ' + Math.round(file.size / 1024) + ' KB';
      byId('name').value = file.name.replace(/\.har\.json|\.har|\.json$/i, '') || 'HAR requests';

      const domain = byId('domain');
      domain.replaceChildren(new Option('All hosts', ''));
      [...new Set(capture.rows.map((row) => row.url.host))].sort().forEach((host) => domain.add(new Option(host, host)));
      byId('search').value = '';
      applyFilters();
    }).catch((error) => {
      byId('error').textContent = error.message || 'Could not read this HAR file.';
      setVisible(byId('error'), true);
    }).finally(() => byId('drop').classList.remove('busy'));
  }

  byId('choose').addEventListener('click', () => byId('picker').click());
  byId('picker').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) loadFile(file);
  });

  window.addEventListener('dragover', (event) => { event.preventDefault(); if (!capture) byId('drop').classList.add('drag'); });
  window.addEventListener('dragleave', () => byId('drop').classList.remove('drag'));
  window.addEventListener('drop', (event) => {
    event.preventEvent?.();
    event.preventDefault();
    byId('drop').classList.remove('drag');
    if (capture) return;
    const file = event.dataTransfer.files[0];
    if (file) loadFile(file);
  });

  byId('remove').addEventListener('click', () => {
    capture = null;
    matches = [];
    showLoaded(false);
  });

  byId('search').addEventListener('input', applyFilters);
  byId('domain').addEventListener('change', applyFilters);
  byId('api').addEventListener('change', applyFilters);
  byId('examples').addEventListener('change', refresh);
  byId('mask').addEventListener('change', refresh);
  byId('fallback').addEventListener('change', refresh);

  byId('all').addEventListener('change', () => {
    matches.forEach((row) => { row.selected = byId('all').checked; });
    renderRows();
  });

  byId('prev').addEventListener('click', () => { if (page > 0) { page--; renderRows(); } });
  byId('next').addEventListener('click', () => { if ((page + 1) * pageSize < matches.length) { page++; renderRows(); } });

  byId('save').addEventListener('click', () => {
    const selected = matches.filter((row) => row.selected);
    if (!selected.length) return;
    const result = HarConverter.buildCollection(selected, byId('name').value, {
      mask: byId('mask').checked,
      examples: byId('examples').checked,
      fallbackOrigin: byId('fallback').value
    });
    const name = (result.collection.info.name || 'collection').replace(/[\\/:*?"<>|]/g, '_');
    download(JSON.stringify(result.collection, null, 2), 'application/json', name + '.postman_collection.json');
    byId('result').textContent = countLabel(selected.length, 'request') + ' exported. Import the JSON in Postman.';
    setVisible(byId('result'), true);
  });

  byId('openHelp').addEventListener('click', () => byId('helpBox').showModal());
  byId('closeHelp').addEventListener('click', () => byId('helpBox').close());
  byId('done').addEventListener('click', () => byId('helpBox').close());

  byId('offline').addEventListener('click', () => {
    download(document.documentElement.outerHTML, 'text/html;charset=utf-8', 'har-to-postman.html');
  });

  byId('sampleBtn').addEventListener('click', () => {
    const entries = [
      { request: { method: 'GET', url: 'https://api.example.com/v1/products', headers: [{ name: 'Authorization', value: 'Bearer sample-token' }] }, response: { status: 200, statusText: 'OK', headers: [{ name: 'Content-Type', value: 'application/json' }], content: { mimeType: 'application/json', text: '{"products":[{"id":1,"name":"Notebook"}]}' } }, _resourceType: 'fetch' },
      { request: { method: 'POST', url: 'https://api.example.com/v1/cart', headers: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Authorization', value: 'Bearer sample-token' }], postData: { mimeType: 'application/json', text: '{"productId":1,"quantity":2}' } }, response: { status: 201, statusText: 'Created', headers: [{ name: 'Content-Type', value: 'application/json' }], content: { mimeType: 'application/json', text: '{"created":true}' } }, _resourceType: 'xhr' }
    ];
    const data = new File([JSON.stringify({ log: { entries } })], 'Shop demo.har', { type: 'application/json' });
    loadFile(data);
  });
})();
