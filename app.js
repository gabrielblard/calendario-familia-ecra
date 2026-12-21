var App = App || {};

(function () {
  var VISTAS = ['A', 'M', 'B', 'C']; // Semana, Mês, Hoje, Pessoas (button order)
  var KEY_CACHE = 'calendario.cache';
  var KEY_VISTA = 'calendario.vista';
  var REFRESH_MS = 5 * 60 * 1000;
  var TIMEOUT_MS = 30 * 1000;
  var MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function validVista(v) {
    v = v ? String(v).toUpperCase() : '';
    for (var i = 0; i < VISTAS.length; i++) if (VISTAS[i] === v) return v;
    return null;
  }

  function param(search, name) {
    var parts = String(search || '').replace(/^\?/, '').split('&');
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      var k = eq < 0 ? parts[i] : parts[i].slice(0, eq);
      if (k !== name) continue;
      try {
        return decodeURIComponent((eq < 0 ? '' : parts[i].slice(eq + 1)).replace(/\+/g, ' '));
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  // URL ?vista wins over the screen's stored choice; default A.
  function state(search, stored) {
    var chave = param(search, 'chave');
    var vista = validVista(param(search, 'vista')) || validVista(stored && stored.vista) || 'A';
    return { chave: chave ? chave : null, vista: vista };
  }

  function statusLine(cacheTime, ok, now) {
    if (ok) return '';
    if (!cacheTime) return 'Sem ligação';
    var quando = 'às ' + hhmm(cacheTime);
    if (now && !sameDay(cacheTime, now)) {
      quando = 'a ' + cacheTime.getDate() + ' ' + MESES_CURTOS[cacheTime.getMonth()] + ' ' + quando;
    }
    return 'Sem ligação — atualizado ' + quando;
  }

  // Feed response text → {estado: 'ok', feed} | {estado: 'chave'} | {estado: 'offline'}.
  function parse(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return { estado: 'offline' }; }
    if (!j || typeof j !== 'object') return { estado: 'offline' };
    if (j.erro === 'chave') return { estado: 'chave' };
    if (Object.prototype.toString.call(j.eventos) === '[object Array]') return { estado: 'ok', feed: j };
    return { estado: 'offline' };
  }

  function nextVista(vista, delta) {
    var i = 0;
    for (var k = 0; k < VISTAS.length; k++) if (VISTAS[k] === vista) i = k;
    return VISTAS[(i + delta + VISTAS.length) % VISTAS.length];
  }

  // ---- fit pass: B's "Próximas 2 semanas" and C's columns show exactly what fits ----

  // Pure decision: itens [{prio, grupo}] in display order (all visible at first), base = "+N"
  // already counted by the renderer, cabe(estado) -> true when that state fits. Hides from the end,
  // routine ({rot}) items before ordinary ones, never a priority item while a non-priority one is visible — unless cronologico: then strictly
  // from the end (a later day never stays while an earlier one is cut). estado = {visivel: bool[],
  // grupos: bool[] (group has a visible item), resto}. At most itens.length + 1 calls to cabe.
  function fitPlan(itens, base, cabe, cronologico) {
    var n = itens.length, visivel = [], i;
    for (i = 0; i < n; i++) visivel.push(true);
    function estado() {
      var grupos = [];
      for (var j = 0; j < n; j++) {
        var g = itens[j].grupo;
        while (grupos.length <= g) grupos.push(false);
        if (visivel[j]) grupos[g] = true;
      }
      return { visivel: visivel, grupos: grupos, resto: resto };
    }
    var resto = base || 0;
    for (var passo = 0; passo <= n; passo++) {
      if (cabe(estado())) break;
      var alvo = -1;
      if (!cronologico) for (i = n - 1; i >= 0 && alvo < 0; i--) if (visivel[i] && itens[i].rot && !itens[i].prio) alvo = i;
      if (!cronologico) for (i = n - 1; i >= 0 && alvo < 0; i--) if (visivel[i] && !itens[i].prio) alvo = i;
      for (i = n - 1; i >= 0 && alvo < 0; i--) if (visivel[i]) alvo = i;
      if (alvo < 0) break;
      visivel[alvo] = false;
      resto++;
    }
    return estado();
  }

  function porClasse(el, cls) {
    var out = [], lista = null;
    if (el && el.getElementsByClassName) lista = el.getElementsByClassName(cls);
    else if (el && el.querySelectorAll) lista = el.querySelectorAll('.' + cls);
    for (var i = 0; lista && i < lista.length; i++) out.push(lista[i]);
    return out;
  }
  function temClasse(el, cls) { return (' ' + (el.className || '') + ' ').indexOf(' ' + cls + ' ') >= 0; }

  // One .fit box: start from everything visible, then hide trailing items while it overflows.
  function ajustarCaixa(box) {
    var mais = porClasse(box, 'fit-m')[0], els = porClasse(box, 'fit-i'), grupos = porClasse(box, 'fit-g');
    if (!mais || !els.length) return;
    var base = +mais.getAttribute('data-n') || 0, sufixo = mais.getAttribute('data-s') || '', itens = [], i;
    for (i = 0; i < els.length; i++) {
      var g = -1, p = els[i].parentNode;
      while (p && p !== box && g < 0) {
        for (var j = 0; j < grupos.length; j++) if (grupos[j] === p) g = j;
        p = p.parentNode;
      }
      itens.push({ prio: temClasse(els[i], 'big') || temClasse(els[i], 'prio'), rot: temClasse(els[i], 'rot'), grupo: g < 0 ? 0 : g });
    }
    function aplicar(e) {
      for (var a = 0; a < els.length; a++) els[a].style.display = e.visivel[a] ? '' : 'none';
      for (var b = 0; b < grupos.length; b++) grupos[b].style.display = e.grupos[b] === false ? 'none' : '';
      mais.innerHTML = '+' + e.resto + sufixo;
      mais.style.display = e.resto ? '' : 'none';
    }
    aplicar(fitPlan(itens, base, function (e) {
      aplicar(e);
      return box.scrollHeight <= box.clientHeight;
    }, temClasse(box, 'fit-cron')));
  }

  // Longest prefix of texto (+ "…") for which cabe(candidate) is true; texto itself when it fits.
  // Binary search: about log2(length) calls to cabe.
  var RETIC = '\u2026';
  function encurtar(texto, cabe) {
    texto = String(texto);
    if (cabe(texto)) return texto;
    var lo = 0, hi = texto.length - 1, melhor = RETIC;
    while (lo <= hi) {
      var n = (lo + hi) >> 1, s = texto.slice(0, n).replace(/[\s,.;:\u2013-]+$/, '') + RETIC;
      if (cabe(s)) { melhor = s; lo = n + 1; } else hi = n - 1;
    }
    return melhor;
  }

  function caixaCl(el) {
    var p = el;
    while (p && !temClasse(p, 'cl')) p = p.parentNode;
    return p;
  }

  // Two-line titles: in each .cl box (the .cl-t itself or an ancestor) that overflows, the extras
  // (.cl-x, e.g. an A block's time) are hidden, then the title is cut to fit with "…" (the full
  // title kept in data-t; everything restored first on every pass). Hidden boxes are skipped.
  function reticencias(root) {
    var els = porClasse(root, 'cl-t'), extras = porClasse(root, 'cl-x'), cortar = [], i;
    for (i = 0; i < extras.length; i++) extras[i].style.display = '';
    for (i = 0; i < els.length; i++) {
      var orig = els[i].getAttribute('data-t');
      if (orig !== null) els[i].textContent = orig;
    }
    for (i = 0; i < els.length; i++) {
      var box = caixaCl(els[i]);
      if (box && box.clientHeight && !cabeNaCaixa(box)) cortar.push([els[i], box]);
    }
    for (i = 0; i < cortar.length; i++) {
      try { cortarUm(cortar[i][0], cortar[i][1]); } catch (e) { /* keep the clipped title */ }
    }
  }
  function cabeNaCaixa(box) {
    return box.scrollHeight <= box.clientHeight + 1 && !(box.scrollWidth > box.clientWidth + 1);
  }
  function cortarUm(el, box) {
    var extras = porClasse(box, 'cl-x');
    for (var i = 0; i < extras.length; i++) extras[i].style.display = 'none';
    if (cabeNaCaixa(box)) return;
    var texto = el.textContent;
    el.setAttribute('data-t', texto);
    el.textContent = encurtar(texto, function (s) {
      el.textContent = s;
      return cabeNaCaixa(box);
    });
  }

  // Layout mode — the one place it is decided: phone layout ('telemovel') on portrait viewports
  // under 900 CSS px wide (phones; portrait tablets read better as a list than as a tiny TV
  // layout), TV layout otherwise (TVs, Echo Show, landscape phones and tablets, wide portraits).
  var LARGURA_TELEMOVEL = 900;
  // Semana: minimum block height as a share of the grid, until the page has measured its probe
  // (two title lines fit at 1366×768 … 1920×1080 with the header's tallest all-day rows).
  var MINIMO_BLOCO = 0.12;

  // Share of the grid that a block needs for two title lines: (probe + 2 px for borders) / grid,
  // rounded up to 3 decimals, within 0.05 … 0.4; null when either height is unusable.
  function minimoBloco(sonda, grelha) {
    if (!(sonda > 0) || !(grelha > 0)) return null;
    var f = Math.ceil((sonda + 2) / grelha * 1000) / 1000;
    return Math.max(0.05, Math.min(0.4, f));
  }
  function modo(largura, altura) {
    return largura > 0 && largura < LARGURA_TELEMOVEL && altura >= largura ? 'telemovel' : 'tv';
  }

  // Header: make .slot as wide as the view buttons really are, then put #shell exactly over it.
  function alinharBotoes(doc, vistaEl) {
    var shell = doc.getElementById('shell'), nav = doc.getElementById('nav'), slot = porClasse(vistaEl, 'slot')[0];
    if (!shell || !nav || !slot || !slot.getBoundingClientRect || !nav.offsetWidth) return;
    var topo = slot.parentNode, depois = topo.nextSibling;
    slot.style.width = nav.offsetWidth + 'px';
    topo.style.marginBottom = '';
    var r = slot.getBoundingClientRect();
    shell.style.marginLeft = '0';
    shell.style.left = r.left + 'px';
    shell.style.width = r.width + 'px';
    // The status line under the buttons (offline) must not reach into the view below the header.
    var fundo = shell.getBoundingClientRect().bottom, limite = depois && depois.getBoundingClientRect ?
      depois.getBoundingClientRect().top : fundo;
    if (fundo + 4 > limite) topo.style.marginBottom = (fundo + 4 - topo.getBoundingClientRect().bottom) + 'px';
  }

  // Forecast fit: the fewest steps k in 0..n with cabe(k), else n (pure).
  function passosTempo(n, cabe) {
    for (var k = 0; k < n; k++) if (cabe(k)) return k;
    return n;
  }

  // Optional cues (.opc: Semana's "· Hoje"/"· Amanhã", Próximo's muted date): shown when they fit,
  // else hidden. Semana headers (.dh) go together — both or neither; any other heading on its own
  // (cut sideways, or made taller than without the cue).
  function ajustarOpcionais(root) {
    var opcs = porClasse(root, 'opc'), dias = [], i;
    for (i = 0; i < opcs.length; i++) {
      var c = opcs[i].parentNode;
      if (temClasse(c, 'dh')) dias.push(opcs[i]);
      else {
        try { ajustarOpc([opcs[i]]); } catch (e) { /* keep it as rendered */ }
      }
    }
    try { if (dias.length) ajustarOpc(dias); } catch (e) { /* keep it as rendered */ }
  }
  function ajustarOpc(opcs) {
    var i, altos = [];
    function mostrar(v) { for (var j = 0; j < opcs.length; j++) opcs[j].style.display = v ? '' : 'none'; }
    mostrar(false);
    for (i = 0; i < opcs.length; i++) altos.push(opcs[i].parentNode.offsetHeight);
    mostrar(true);
    for (i = 0; i < opcs.length; i++) {
      var c = opcs[i].parentNode;
      if (c.scrollWidth > c.clientWidth || (typeof altos[i] === 'number' && c.offsetHeight > altos[i] + 1)) {
        mostrar(false);
        return;
      }
    }
  }

  // Every forecast .tp inside root, as one set: while any row overflows (cut sideways, or a floated
  // forecast pushed onto a second line), drop on EVERY day at once the min°, then the rain %, then
  // max° (icon alone), then the whole forecast — so all days always show the same parts. A
  // .tpx-tudo row (phone clock) is separate: all of it or nothing.
  function ajustarTempo(root) {
    var tps = porClasse(root, 'tp'), grupo = [], i;
    for (i = 0; i < tps.length; i++) {
      if (temClasse(tps[i].parentNode, 'tpx-tudo')) {
        try { ajustarGrupo([tps[i]], true); } catch (e) { /* keep it as rendered */ }
      } else grupo.push(tps[i]);
    }
    try { if (grupo.length) ajustarGrupo(grupo, false); } catch (e) { /* keep it as rendered */ }
  }
  function ajustarGrupo(tps, tudo) {
    var PARTES = tudo ? [] : ['tp-min', 'tp-ch', 'tp-max'], n = PARTES.length + 1, linhas = [], i, j;
    for (i = 0; i < tps.length; i++) {
      var p = [];
      for (j = 0; j < PARTES.length; j++) p.push(porClasse(tps[i], PARTES[j])[0]);
      p.push(tps[i]);
      linhas.push({ tp: tps[i], row: tps[i].parentNode, partes: p, alto: null });
    }
    function mostrar(k) {
      for (var a = 0; a < linhas.length; a++) {
        for (var b = 0; b < n; b++) if (linhas[a].partes[b]) linhas[a].partes[b].style.display = b < k ? 'none' : '';
      }
    }
    // a floated forecast (not on its own .dh-tp line) must not make its heading taller
    mostrar(n);
    for (i = 0; i < linhas.length; i++) {
      if (!temClasse(linhas[i].row, 'dh-tp') && typeof linhas[i].row.offsetHeight === 'number') linhas[i].alto = linhas[i].row.offsetHeight;
    }
    function cabe() {
      for (var a = 0; a < linhas.length; a++) {
        var r = linhas[a].row;
        if (r.scrollWidth > r.clientWidth) return false;
        if (linhas[a].alto !== null && r.offsetHeight > linhas[a].alto + 1) return false;
      }
      return true;
    }
    mostrar(passosTempo(n, function (k) { mostrar(k); return cabe(); }));
  }

  // The DOM fit pass over every .fit box inside root (run after each render and on resize).
  function ajustar(root) {
    var caixas = porClasse(root, 'fit');
    for (var i = 0; i < caixas.length; i++) {
      try { ajustarCaixa(caixas[i]); } catch (e) { /* a broken box keeps the renderer's output */ }
    }
  }

  function storeGet(win, k) {
    try { return win.localStorage.getItem(k); } catch (e) { return null; }
  }
  function storeSet(win, k, v) {
    try { win.localStorage.setItem(k, v); } catch (e) { /* private mode / quota: keep going */ }
  }
  function storeDel(win, k) {
    try { win.localStorage.removeItem(k); } catch (e) { /* ignore */ }
  }

  function readCache(win) {
    try {
      var c = JSON.parse(storeGet(win, KEY_CACHE));
      if (c && c.feed && typeof c.time === 'number' && parse(JSON.stringify(c.feed)).estado === 'ok') return c;
    } catch (e) { /* corrupt cache */ }
    return null;
  }

  // GET url; done(text) once, or done(null) on network/HTTP error or timeout. No custom headers,
  // so the cross-origin request to Apps Script stays "simple" (no preflight) and follows its 302.
  function request(win, url, done) {
    var finished = false;
    var timer = win.setTimeout(function () { finish(null); }, TIMEOUT_MS);
    function finish(text) {
      if (finished) return;
      finished = true;
      win.clearTimeout(timer);
      done(text);
    }
    try {
      if (win.fetch) {
        win.fetch(url, { cache: 'no-store', credentials: 'omit' }).then(function (r) {
          if (!r.ok) return finish(null);
          r.text().then(finish, function () { finish(null); });
        }, function () { finish(null); });
      } else {
        var x = new win.XMLHttpRequest();
        x.open('GET', url, true);
        x.onreadystatechange = function () {
          if (x.readyState !== 4) return;
          finish(x.status >= 200 && x.status < 300 ? x.responseText : null);
        };
        x.send();
      }
    } catch (e) {
      finish(null);
    }
  }

  function start(win) {
    win = win || window;
    var doc = win.document;
    var el = function (id) { return doc.getElementById(id); };
    var stored = { vista: storeGet(win, KEY_VISTA) };
    var s = state(win.location.search, stored);
    var vista = s.vista;
    var cache = readCache(win);
    var ok = false;
    // Until the first feed answer (or a real failure) the page says "A carregar…", not "Sem ligação".
    var respondido = false;
    var invalido = !s.chave;
    var seq = 0, applied = 0;
    // Mês: month offset (memory only), reset when leaving the view or when the date changes.
    var mes = 0, diaVisto = null;
    // Semana: week offset (memory only), same resets as the month.
    var sem = 0;
    // Phone: selected day in Mês (reset with the month) and selected person in Pessoas (session).
    var diaSel = null, pessoaSel = null, modoVisto = 'tv';
    // Semana's measured minimum block height (share of the grid) and a re-render guard.
    var minimoA = MINIMO_BLOCO, remedir = false;

    function modoAgora() {
      var de = doc.documentElement;
      return modo(win.innerWidth || (de && de.clientWidth) || 0, win.innerHeight || (de && de.clientHeight) || 0);
    }

    function now() { return new win.Date(); }

    function render() {
      if (invalido) {
        el('vista').innerHTML = '<div class="msg">Link inválido</div>';
        el('estado').innerHTML = '';
        el('nav').style.display = 'none';
        return;
      }
      modoVisto = modoAgora();
      var tel = modoVisto === 'telemovel';
      if (doc.body) doc.body.className = tel ? 'telemovel' : '';
      var renderers = tel ? { A: telSemana, M: telMes, B: Ecra.telB, C: telPessoas } :
        { A: semana, M: renderMes, B: Ecra.renderB, C: Ecra.renderC };
      var t = now();
      if (diaVisto !== null && diaVisto !== t.toDateString()) { mes = 0; sem = 0; diaSel = null; }
      diaVisto = t.toDateString();
      var foco = doc.activeElement && doc.activeElement.id;
      if (!cache && !respondido) el('vista').innerHTML = '<div class="msg carregar">A carregar…</div>';
      else el('vista').innerHTML = renderers[vista](cache ? cache.feed : null, t);
      medir();
      if (foco && /^m-/.test(foco)) focarMes([foco, 'm-hoje', 'm-prev', 'm-next']);
      if (foco && /^s-/.test(foco)) focarMes([foco, 's-hoje', 's-prev', 's-next']);
      el('estado').innerHTML = respondido ? Ecra.escape(statusLine(cache ? new win.Date(cache.time) : null, ok, t)) : '';
      for (var i = 0; i < VISTAS.length; i++) {
        var b = el('b-' + VISTAS[i]), on = VISTAS[i] === vista;
        b.className = on ? 'on' : '';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    function semana(feed, t) { return Ecra.renderA(feed, t, minimoA, sem); }
    function telSemana(feed, t) { return Ecra.telA(feed, t, sem); }
    function renderMes(feed, t) { return Ecra.renderM(feed, t, mes); }
    function telMes(feed, t) { return Ecra.telM(feed, t, mes, diaSel); }
    function telPessoas(feed, t) { return Ecra.telC(feed, t, pessoaSel); }

    // The month controls are re-rendered with the view: give focus back to one that is enabled.
    function focarMes(ids) {
      for (var i = 0; i < ids.length; i++) {
        var b = el(ids[i]);
        if (b && !b.disabled && b.focus) { b.focus(); return; }
      }
    }

    function mudarMes(n) {
      var lim = Ecra.LIMITES_MES;
      n = Math.max(lim.min, Math.min(lim.max, n));
      if (n === mes) return;
      mes = n;
      diaSel = null;
      render();
    }

    function mudarSemana(n) {
      var lim = Ecra.LIMITES_SEMANA;
      n = Math.max(lim.min, Math.min(lim.max, n));
      if (n === sem) return;
      sem = n;
      render();
    }

    // The month (m-…) and week (s-…) controls.
    function controloMes(id) {
      if (id === 's-prev') mudarSemana(sem - 1);
      else if (id === 's-next') mudarSemana(sem + 1);
      else if (id === 's-hoje') mudarSemana(0);
      else if (id === 'm-prev') mudarMes(mes - 1);
      else if (id === 'm-next') mudarMes(mes + 1);
      else if (id === 'm-hoje') mudarMes(0);
    }

    // Measured layout after every render / resize: header buttons, then the fit lists.
    function medir() {
      if (modoVisto === 'telemovel') {
        // Bottom bar from the CSS: drop the TV placement; the page scrolls, so no fit pass.
        var sh = el('shell');
        if (sh) { sh.style.left = ''; sh.style.width = ''; sh.style.marginLeft = ''; }
        try { ajustarOpcionais(el('vista')); ajustarTempo(el('vista')); } catch (e) { /* stays as rendered */ }
        try { reticencias(el('vista')); } catch (e) { /* titles stay clipped */ }
        return;
      }
      try { alinharBotoes(doc, el('vista')); } catch (e) { /* keep the CSS position */ }
      if (vista === 'A' && !remedir && medirMinimo()) return;
      try { ajustarOpcionais(el('vista')); ajustarTempo(el('vista')); } catch (e) { /* stays as rendered */ }
      ajustar(el('vista'));
      try { reticencias(el('vista')); } catch (e) { /* titles stay clipped */ }
    }

    // Semana: measure the two-line probe against the grid; when the minimum must change (grow, or
    // shrink by more than 1% of the grid), render again with it (once: the guard stops loops).
    function medirMinimo() {
      var m = null;
      try {
        var corpo = porClasse(el('vista'), 'g-body')[0], sonda = porClasse(el('vista'), 'sonda')[0];
        if (corpo && sonda) m = minimoBloco(sonda.offsetHeight, corpo.clientHeight);
      } catch (e) { m = null; }
      if (m === null || (m <= minimoA && m >= minimoA - 0.01)) return false;
      minimoA = m;
      remedir = true;
      try { render(); } finally { remedir = false; }
      return true;
    }

    function select(v) {
      if (v !== 'M') { mes = 0; diaSel = null; }
      if (v !== 'A') sem = 0;
      vista = v;
      storeSet(win, KEY_VISTA, v);
      render();
    }

    function refresh() {
      if (invalido) return;
      var url = (win.CONFIG && win.CONFIG.FEED_URL) || '';
      if (!url) { ok = false; respondido = true; render(); return; }
      var mine = ++seq;
      request(win, url + (url.indexOf('?') < 0 ? '?' : '&') + 'chave=' + encodeURIComponent(s.chave),
        function (text) {
          if (mine < applied) return;
          applied = mine;
          respondido = true;
          var r = text === null ? { estado: 'offline' } : parse(text);
          if (r.estado === 'ok') {
            cache = { feed: r.feed, time: now().getTime() };
            ok = true;
            storeSet(win, KEY_CACHE, JSON.stringify(cache));
          } else if (r.estado === 'chave') {
            invalido = true;
            cache = null;
            storeDel(win, KEY_CACHE);
          } else {
            ok = false;
          }
          render();
        });
    }

    // Re-render just after each minute boundary so the header clock stays right.
    function tick() {
      var t = now();
      win.setTimeout(function () { render(); tick(); }, 60000 - (t.getSeconds() * 1000 + t.getMilliseconds()) + 200);
    }

    function wire(v) {
      el('b-' + v).onclick = function () { select(v); };
    }
    for (var i = 0; i < VISTAS.length; i++) wire(VISTAS[i]);

    // Clicks inside the view: the month / week controls (#m-… / #s-… prev, hoje, next).
    el('vista').onclick = function (e) {
      e = e || win.event;
      var t = e && (e.target || e.srcElement);
      for (; t && t !== el('vista'); t = t.parentNode) {
        if (t.id && /^[ms]-/.test(t.id)) { if (!t.disabled) controloMes(t.id); return; }
        var dia = t.getAttribute ? t.getAttribute('data-dia') : null;
        if (dia) { diaSel = dia; render(); return; }
        var pessoa = t.getAttribute ? t.getAttribute('data-pessoa') : null;
        if (pessoa) { pessoaSel = pessoa; render(); return; }
      }
    };

    function focusedVista() {
      for (var i = 0; i < VISTAS.length; i++) if (doc.activeElement === el('b-' + VISTAS[i])) return VISTAS[i];
      return null;
    }

    // TV remotes: arrows move focus between the view buttons (cycling), Enter / OK selects.
    doc.addEventListener('keydown', function (e) {
      if (invalido) return;
      var k = e.key, c = e.keyCode;
      var a = doc.activeElement, enter = k === 'Enter' || c === 13 || c === 23;
      if (enter && a && a.id && /^[ms]-/.test(a.id)) {
        e.preventDefault();
        if (!a.disabled) controloMes(a.id);
        return;
      }
      // Mês / Semana: Down / Up = next / previous month / week (and the page must not scroll).
      var dm = k === 'ArrowDown' || k === 'Down' || c === 40 ? 1 : k === 'ArrowUp' || k === 'Up' || c === 38 ? -1 : 0;
      if (dm && (vista === 'M' || vista === 'A') && modoVisto === 'tv') {
        e.preventDefault();
        if (vista === 'M') mudarMes(mes + dm);
        else mudarSemana(sem + dm);
        return;
      }
      var delta = k === 'ArrowLeft' || k === 'Left' || c === 37 ? -1 : k === 'ArrowRight' || k === 'Right' || c === 39 ? 1 : 0;
      var f = focusedVista();
      if (delta) {
        e.preventDefault();
        el('b-' + (f ? nextVista(f, delta) : vista)).focus();
      } else if (enter && f) {
        e.preventDefault();
        select(f);
      }
    });

    // Window size changes (late viewport sizing, rotation, zoom): fit the lists again at once
    // (cheap: a few boxes, at most 60 items each).
    function redimensionar() {
      if (modoAgora() !== modoVisto) render();
      else medir();
    }
    if (win.addEventListener) {
      win.addEventListener('resize', redimensionar);
      win.addEventListener('orientationchange', redimensionar);
    }
    // The web font (Figtree) arrives after the first measuring: measure again with it.
    var fontes = doc.fonts;
    if (fontes && fontes.addEventListener) {
      fontes.addEventListener('loadingdone', function () { medir(); });
    }

    render();
    if (invalido) return;
    tick();
    refresh();
    win.setInterval(refresh, REFRESH_MS);
  }

  App.state = state;
  App.statusLine = statusLine;
  App.parse = parse;
  App.nextVista = nextVista;
  App.LARGURA_TELEMOVEL = LARGURA_TELEMOVEL;
  App.MINIMO_BLOCO = MINIMO_BLOCO;
  App.minimoBloco = minimoBloco;
  App.passosTempo = passosTempo;
  App.ajustarTempo = ajustarTempo;
  App.ajustarOpcionais = ajustarOpcionais;
  App.modo = modo;
  App.fitPlan = fitPlan;
  App.ajustar = ajustar;
  App.encurtar = encurtar;
  App.reticencias = reticencias;
  App.start = start;
})();
