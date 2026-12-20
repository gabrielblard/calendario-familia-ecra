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
    var invalido = !s.chave;
    var seq = 0, applied = 0;

    function now() { return new win.Date(); }

    function render() {
      if (invalido) {
        el('vista').innerHTML = '<div class="msg">Link inválido</div>';
        el('estado').innerHTML = '';
        el('nav').style.display = 'none';
        return;
      }
      var renderers = { A: Ecra.renderA, M: Ecra.renderM, B: Ecra.renderB, C: Ecra.renderC };
      var t = now();
      el('vista').innerHTML = renderers[vista](cache ? cache.feed : null, t);
      el('estado').innerHTML = Ecra.escape(statusLine(cache ? new win.Date(cache.time) : null, ok, t));
      for (var i = 0; i < VISTAS.length; i++) {
        var b = el('b-' + VISTAS[i]), on = VISTAS[i] === vista;
        b.className = on ? 'on' : '';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    function select(v) {
      vista = v;
      storeSet(win, KEY_VISTA, v);
      render();
    }

    function refresh() {
      if (invalido) return;
      var url = (win.CONFIG && win.CONFIG.FEED_URL) || '';
      if (!url) { ok = false; render(); return; }
      var mine = ++seq;
      request(win, url + (url.indexOf('?') < 0 ? '?' : '&') + 'chave=' + encodeURIComponent(s.chave),
        function (text) {
          if (mine < applied) return;
          applied = mine;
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

    function focusedVista() {
      for (var i = 0; i < VISTAS.length; i++) if (doc.activeElement === el('b-' + VISTAS[i])) return VISTAS[i];
      return null;
    }

    // TV remotes: arrows move focus between the view buttons (cycling), Enter / OK selects.
    doc.addEventListener('keydown', function (e) {
      if (invalido) return;
      var k = e.key, c = e.keyCode;
      var delta = k === 'ArrowLeft' || k === 'Left' || c === 37 ? -1 : k === 'ArrowRight' || k === 'Right' || c === 39 ? 1 : 0;
      var f = focusedVista();
      if (delta) {
        e.preventDefault();
        el('b-' + (f ? nextVista(f, delta) : vista)).focus();
      } else if ((k === 'Enter' || c === 13 || c === 23) && f) {
        e.preventDefault();
        select(f);
      }
    });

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
  App.start = start;
})();
