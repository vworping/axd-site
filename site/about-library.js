(() => {
  'use strict';
  const dialog = document.getElementById('about-library');
  if (!dialog || !window.AXDDialogs || !window.AXDDocumentZoom) return;
  const get = id => document.getElementById(`library-${id}`);
  const title = get('title'), detail = get('detail'), back = get('back'), surface = get('surface');
  const index = get('index'), reader = get('reader'), viewport = get('viewport'), canvas = get('canvas');
  const status = get('status'), pageCount = get('page-count'), download = get('download');
  const zoomOut = get('zoom-out'), zoomIn = get('zoom-in'), fit = get('fit');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = document.getElementById('motion-toggle')?.getAttribute('aria-pressed') === 'true';
  let catalogue, selected, trigger, revision = 0, animation, resizeFrame, countFrame;
  document.addEventListener('axd:motion', event => { paused = event.detail.paused; if (paused) animation?.cancel(); });
  reduced.addEventListener('change', () => { if (reduced.matches) animation?.cancel(); });
  const moving = () => !paused && !reduced.matches && typeof surface.animate === 'function';
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const href = id => `/about?library=${encodeURIComponent(id)}`;
  const linked = () => new URLSearchParams(location.search).get('library');
  function address(id, replace = false) {
    const url = new URL(location.href);
    if (id) { url.searchParams.set('library', id); url.searchParams.delete('kitchen'); }
    else url.searchParams.delete('library');
    if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](history.state, '', url);
  }
  const collections = {
    research: { title: 'Research', detail: 'Boston University · Boston Children’s Hospital',
      headline: 'Papers, posters & talks.', caption: 'Things that tickle my intellectuality.' },
    'art-projects': { title: 'Art projects', detail: 'Boston · 2021–2022, 2025',
      headline: 'Made with Urbano.', caption: 'Art projects where I learned about the importance of collaboration and self-actualization over the years.' },
  };
  const callingHome = {
    id: 'calling-home', collection: 'art-projects', title: 'Calling Home',
    label: 'Audio installation · 2022', detail: 'Urbano Project · Krystle Brown',
    cover: '/assets/media/graphic-design/calling-home.jpg', width: 500, height: 890,
  };
  const audio = get('audio'), listening = get('listening');
  const play = get('play'), seek = get('seek'), time = get('time');
  const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  audio.controls = false;
  get('player').hidden = false;
  function syncPlayer() {
    const playing = !audio.paused && !audio.ended;
    play.setAttribute('aria-label', playing ? 'Pause recording' : 'Play recording');
    play.firstElementChild.textContent = playing ? 'Ⅱ' : '▶';
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    seek.disabled = duration === 0;
    seek.max = duration;
    seek.value = audio.currentTime;
    time.textContent = clock(audio.currentTime);
    seek.setAttribute('aria-valuetext', `${time.textContent} of ${clock(duration)}`);
  }
  for (const event of ['play', 'pause', 'ended', 'timeupdate', 'durationchange']) audio.addEventListener(event, syncPlayer);
  play.addEventListener('click', async () => {
    if (!audio.paused) { audio.pause(); return; }
    try { status.textContent = ''; await audio.play(); }
    catch { status.textContent = 'The recording could not play. Press play to try again.'; }
  });
  seek.addEventListener('input', () => { audio.currentTime = Number(seek.value); });
  async function documents() {
    if (!catalogue) catalogue = fetch('/assets/data/about-documents.json', { cache: 'no-store' })
      .then(response => { if (!response.ok) throw new Error('Documents could not load. Please reopen this tab to try again.'); return response.json(); })
      .then(data => {
        if (data.version !== 1 || !Array.isArray(data.documents) || !data.documents.every(doc => doc.pages?.length)) throw new Error('The document collection is unavailable.');
        return data.documents;
      }).catch(error => { catalogue = null; throw error; });
    return catalogue;
  }
  function countPages() {
    countFrame = null;
    if (!selected || reader.hidden) return;
    const middle = viewport.getBoundingClientRect().top + viewport.clientHeight / 2;
    const sheets = [...canvas.children];
    const found = sheets.findIndex(sheet => sheet.getBoundingClientRect().bottom > middle);
    const current = (found === -1 ? sheets.length - 1 : found) + 1;
    const value = `${current} / ${sheets.length}`;
    if (pageCount.textContent !== value) pageCount.textContent = value;
    pageCount.setAttribute('aria-label', `Page ${current} of ${sheets.length}`);
  }
  function scheduleCount() {
    if (!countFrame) countFrame = requestAnimationFrame(countPages);
  }
  function paperSize() {
    const style = getComputedStyle(viewport);
    const paddingX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const paddingY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const width = Math.max(1, viewport.clientWidth - paddingX);
    const height = Math.max(1, viewport.clientHeight - paddingY);
    // Base the percent on a shared width, not on the PDF's aspect ratio,
    // toolbar height, or scrollbar. Fit remains specific to the document.
    const available = Math.max(1, viewport.offsetWidth - paddingX);
    const reference = Math.min(available, Math.max(520, available * .55));
    const ratio = selected.pages[0].width / selected.pages[0].height;
    return { height, reference, ratio, fittedWidth: Math.min(width, height * ratio) };
  }
  const fitScale = () => {
    if (!selected?.pages?.length) return 1;
    const { fittedWidth, reference } = paperSize();
    return fittedWidth / reference;
  };
  const maximumScale = () => selected?.pages.length === 1 ? 6 : 4;
  function layout(scale) {
    if (!selected || reader.hidden || !dialog.open) return;
    const { height, ratio, reference, fittedWidth } = paperSize();
    const level = scale ?? zoom.scale;
    const fitted = zoom.fitted;
    const paperWidth = fitted ? fittedWidth : reference * level;
    const single = selected.pages.length === 1;
    canvas.style.width = `${paperWidth}px`;
    canvas.style.marginTop = `${single ? Math.max(0, (height - paperWidth / ratio) / 2) : 0}px`;
    canvas.style.setProperty('--document-zoom', paperWidth / fittedWidth);
    fit.querySelector('span').textContent = fitted ? 'Fit' : `${Math.round(level * 100)}%`;
    viewport.dataset.zoomed = String(!fitted);
    const focused = document.activeElement;
    zoomOut.disabled = fitted;
    zoomIn.disabled = level >= maximumScale();
    if ((focused === zoomOut || focused === zoomIn) && focused.disabled) fit.focus({ preventScroll: true });
    scheduleCount();
  }
  const zoom = window.AXDDocumentZoom({ viewport, canvas, onZoom: layout,
    enabled: () => dialog.open && !!selected && !reader.hidden,
    minZoom: fitScale, maxZoom: maximumScale,
  });
  async function shutter(opening) {
    if (!moving()) return;
    animation = window.AXDSnapshot(surface, opening, { fill: 'forwards' });
    await animation.finished.catch(() => {});
  }
  async function documentPages(doc) {
    const sheets = doc.pages.map((source, number) => {
      const sheet = node('section', 'library-page');
      sheet.setAttribute('aria-label', `Page ${number + 1} of ${doc.pages.length}`);
      const image = new Image();
      image.alt = ''; image.draggable = false;
      image.width = source.width; image.height = source.height;
      image.decoding = 'async'; image.loading = number === 0 ? 'eager' : 'lazy';
      image.src = source.src;
      const error = node('p', 'library-page-error', `Page ${number + 1} could not load. Reopen this document to try again.`);
      error.hidden = true;
      image.addEventListener('error', () => { error.hidden = false; });
      sheet.append(image, node('div', 'sr-only', source.text), error);
      for (const { url, label, bounds } of source.links || []) {
        const target = new URL(url);
        const link = node('a', 'library-page-link');
        link.href = target.origin === 'https://mindofaxd.com'
          ? target.pathname + target.search + target.hash : target.href;
        link.setAttribute('aria-label', label);
        if (target.protocol === 'https:' || target.protocol === 'http:') {
          link.target = '_blank';
          link.rel = 'noopener';
        }
        const [left, top, width, height] = bounds.map(value => `${value * 100}%`);
        Object.assign(link.style, { left, top, width, height });
        sheet.append(link);
      }
      return sheet;
    });
    // Keep the current view painted until the replacement's first page is ready.
    await sheets[0].querySelector('img').decode();
    return sheets;
  }
  async function collectionCards(docs, collection) {
    const entries = docs.filter(doc => doc.collection === collection);
    if (collection === 'art-projects') {
      entries.splice(entries.findIndex(doc => doc.id === 'chapters-of-choice'), 0, callingHome);
    }
    const cards = entries.map(doc => {
      const card = node('a', 'library-print baking-print');
      card.href = href(doc.id); card.dataset.document = doc.id;
      card.setAttribute('aria-label', `Open ${doc.title}`);
      const page = doc.pages?.[0] || doc, image = new Image();
      image.src = doc.cover; image.alt = ''; image.draggable = false;
      image.width = page.width; image.height = page.height;
      card.style.setProperty('--print-ratio', page.width / page.height);
      card.append(image, node('small', '', doc.label), node('strong', '', doc.title), node('span', '', doc.detail));
      card.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); event.stopPropagation(); navigate(doc.id);
      });
      return card;
    });
    await Promise.allSettled(cards.map(card => card.querySelector('img').decode()));
    return cards;
  }
  function heading(doc) {
    const parent = collections[doc.collection];
    dialog.dataset.view = doc.id;
    dialog.dataset.collection = doc.collection;
    title.textContent = doc.collection === 'cv' ? doc.label : doc.title;
    detail.textContent = doc.collection === 'cv' ? doc.title : doc.detail;
    back.hidden = !parent;
    if (parent) { back.href = href(doc.collection); back.textContent = `← ${parent.title}`; }
  }
  function showDocument(doc, sheets) {
    selected = doc;
    dialog.dataset.reading = 'true';
    heading(doc);
    index.hidden = true; reader.hidden = false;
    viewport.setAttribute('aria-label', `${doc.label}: ${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}`);
    canvas.replaceChildren(...sheets);
    download.hidden = !doc.download;
    if (doc.download) {
      download.href = doc.download.href;
      download.download = doc.download.name;
      download.title = `Download ${doc.collection === 'cv' ? 'CV' : doc.title} (PDF)`;
      download.setAttribute('aria-label', download.title);
    } else { download.removeAttribute('href'); download.removeAttribute('download'); }
    zoom.reset();
    viewport.scrollTop = 0; viewport.scrollLeft = 0;
    pageCount.textContent = `1 / ${doc.pages.length}`;
    pageCount.setAttribute('aria-label', `Page 1 of ${doc.pages.length}`);
  }
  function showCollection(cards, collection) {
    selected = null;
    dialog.dataset.reading = 'false';
    reader.hidden = true; index.hidden = false; back.hidden = true;
    dialog.dataset.view = collection;
    dialog.dataset.collection = collection;
    title.textContent = collections[collection].title;
    detail.textContent = collections[collection].detail;
    get('shelf-title').textContent = collections[collection].headline;
    get('shelf-caption').textContent = collections[collection].caption;
    get('cards').replaceChildren(...cards);
    index.scrollTop = 0;
  }
  async function navigate(id, button, updateAddress = true) {
    const turn = ++revision, wasOpen = dialog.open, returnId = selected?.id;
    animation?.cancel();
    if (button) trigger = button;
    if (updateAddress) address(id);
    dialog.dataset.changing = 'true';
    status.textContent = '';
    const loading = setTimeout(() => {
      if (turn === revision && dialog.open) status.textContent = 'Loading document…';
    }, 200);
    try {
      const docs = await documents();
      if (turn !== revision) return;
      const doc = id === callingHome.id ? callingHome : docs.find(item => item.id === id);
      if (!Object.hasOwn(collections, id) && !doc) { id = 'research'; address(id, true); }
      const content = doc === callingHome ? null : doc ? await documentPages(doc) : await collectionCards(docs, id);
      if (turn !== revision) return;
      clearTimeout(loading); status.textContent = '';
      if (wasOpen) await shutter(false);
      if (turn !== revision) return;
      // This swap happens behind the closed shutter, within the fixed shell.
      if (!listening.hidden) audio.pause();
      listening.hidden = doc !== callingHome;
      if (doc === callingHome) {
        selected = doc;
        heading(doc);
        reader.hidden = index.hidden = true;
        dialog.dataset.reading = 'false';
        audio.preload = 'metadata';
        audio.currentTime = 0;
      } else if (doc) showDocument(doc, content);
      else showCollection(content, id);
      if (!wasOpen && !button) {
        const parent = doc?.collection || id;
        const tab = parent === 'converse' ? 'art-projects' : parent;
        trigger = document.getElementById(`${tab}-open`);
      }
      if (!wasOpen) {
        // Initial opening uses only the dialog shutter, with decoded content.
        window.AXDDialogs.open(dialog);
        layout();
        get('dismiss').focus({ preventScroll: true });
      } else {
        layout();
        const closing = animation;
        const opening = shutter(true);
        closing?.cancel();
        await opening;
        if (turn !== revision) return;
        animation?.cancel(); animation = null;
        if (doc === callingHome) play.focus({ preventScroll: true });
        else if (doc) viewport.focus({ preventScroll: true });
        else (index.querySelector(`[data-document="${returnId}"]`) || index.querySelector('a'))?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (turn !== revision) return;
      if (!dialog.open) {
        showCollection([], Object.hasOwn(collections, id) ? id : 'research');
        window.AXDDialogs.open(dialog);
        get('dismiss').focus({ preventScroll: true });
      }
      status.textContent = error.message || 'This document could not load. Please reopen it to try again.';
    } finally {
      clearTimeout(loading);
      if (turn === revision) { animation?.cancel(); animation = null; delete dialog.dataset.changing; }
    }
  }
  for (const kind of ['cv', 'research', 'art-projects']) {
    const button = document.getElementById(`${kind}-open`);
    button.hidden = false;
    button.addEventListener('pointerenter', () => documents().catch(() => {}));
    button.addEventListener('focus', () => documents().catch(() => {}));
    button.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      return navigate(kind, button);
    });
  }
  back.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); event.stopPropagation(); navigate(dialog.dataset.collection);
  });
  zoomIn.addEventListener('click', () => zoom.set(zoom.scale * 1.25));
  zoomOut.addEventListener('click', () => zoom.set(zoom.scale / 1.25));
  fit.addEventListener('click', () => zoom.set(fitScale()));
  viewport.addEventListener('scroll', scheduleCount, { passive: true });
  const resized = () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => layout());
  };
  window.addEventListener('resize', resized, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(resized).observe(viewport);
  const close = () => {
    revision++; animation?.cancel(); animation = null; delete dialog.dataset.changing;
    if (!listening.hidden) audio.pause();
    window.AXDDialogs.close(dialog);
  };
  get('dismiss').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => {
    revision++; animation?.cancel(); animation = null;
    if (linked()) address(null, true);
    trigger?.focus({ preventScroll: true });
  });
  dialog.addEventListener('contextmenu', event => { if (event.target.closest('.library-page img')) event.preventDefault(); });
  dialog.addEventListener('dragstart', event => { if (event.target.closest('img')) event.preventDefault(); });
  const outside = event => {
    const rect = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom);
  };
  let backdropPress = false;
  dialog.addEventListener('pointerdown', event => { backdropPress = outside(event); });
  dialog.addEventListener('pointercancel', () => { backdropPress = false; });
  dialog.addEventListener('click', event => { if (backdropPress && outside(event)) close(); backdropPress = false; });
  const certificate = document.getElementById('converse-certificate-open');
  certificate.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); event.stopPropagation();
    navigate('converse-certificate', certificate, false);
  });
  document.getElementById('project-dialog').addEventListener('close', () => {
    if (trigger === certificate) { revision++; if (dialog.open) close(); }
  });
  const followAddress = () => {
    const id = linked();
    if (id && location.pathname === '/about') navigate(id, null, false);
    else { revision++; if (dialog.open) close(); }
  };
  window.addEventListener('popstate', followAddress);
  followAddress();
})();
