var Ecra = Ecra || {};

(function () {
  var DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
    'setembro', 'outubro', 'novembro', 'dezembro'];
  var MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var FLAGS = { teste: 'TESTE', consulta: 'CONSULTA' };
  // Visible items per B Hoje/Amanhã panel, A all-day row, M day cell, B next-2-weeks panel.
  var MAX_COLUNA = 7, MAX_DIA_INTEIRO = 3, MAX_MES = 3;
  // Fit lists (B "Próximas 2 semanas", C columns) emit up to MAX_FIT items; the page's fit pass
  // (App.ajustar) then hides what does not fit the box. C lists events up to today+MAX_DIAS_C, so
  // far-future items never push out near ones.
  var MAX_FIT = 60, MAX_DIAS_C = 35;
  // M: month offsets the view can show (0 = the 5 weeks from this Monday). The feed covers about
  // today−70 … today+400 days.
  var LIMITES_MES = { min: -2, max: 12 };
  // Semana week offsets (the feed covers today−70 … today+400 days).
  var LIMITES_SEMANA = { min: -8, max: 52 };
  // The day index files an event under at most this many days.
  var MAX_DIAS_EVENTO = 800;
  // A time grid: default hours, minimum drawn duration, default duration, overlap lanes.
  var H_INI = 8, H_FIM = 21, SPAN_MIN = 8, DURACAO = 60, LANES = 3, LANE_PCT = 24;
  // A blocks are drawn at least "minimo" of the grid tall (renderA's 3rd argument, measured by the
  // page to fit two title lines; default MINIMO); from ALTO (and 1.5 × the minimum) they also have
  // room for the flag on its own line.
  var MINIMO = 0.095, ALTO = 0.15;
  // End times are shown only for events lasting at least this many minutes.
  var COM_FIM = 15;
  var ACENTOS = { 'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'é': 'e', 'ê': 'e', 'í': 'i', 'ó': 'o',
    'ô': 'o', 'õ': 'o', 'ú': 'u', 'ç': 'c' };

  function escape(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function parseDay(k) { return new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)); }

  function slug(nome) {
    return String(nome).toLowerCase().replace(/[áàâãéêíóôõúç]/g, function (c) { return ACENTOS[c]; });
  }

  // Person class from Core.PESSOAS only (never from raw feed text); unknown → família.
  function personClass(pessoa) {
    for (var i = 0; i < Core.PESSOAS.length; i++) {
      if (Core.PESSOAS[i].nome === pessoa) return 'p-' + slug(pessoa);
    }
    return 'p-familia';
  }

  function eventos(feed) {
    return feed && feed.eventos && feed.eventos.length ? feed.eventos : [];
  }

  function startDay(e) { return String(e.inicio).slice(0, 10); }

  // Last day an event covers: all-day fim is inclusive; a timed event ending at 00:00 ends the day before.
  function endDay(e) {
    var s = startDay(e);
    if (!e.fim) return s;
    var f = String(e.fim);
    var k = f.slice(0, 10);
    if (f.length > 10 && f.slice(11, 16) === '00:00' && k > s) k = dayKey(addDays(parseDay(k), -1));
    return k < s ? s : k;
  }

  function overlaps(e, from, to) { return startDay(e) <= to && endDay(e) >= from; }

  function sorted(list) {
    var tagged = [];
    for (var i = 0; i < list.length; i++) tagged.push({ e: list[i], i: i });
    tagged.sort(function (a, b) {
      var ka = String(a.e.inicio), kb = String(b.e.inicio);
      if (ka !== kb) return ka < kb ? -1 : 1;
      return a.i - b.i;
    });
    var out = [];
    for (var j = 0; j < tagged.length; j++) out.push(tagged[j].e);
    return out;
  }

  // Events by the days they cover, built once per render, so per-day work only looks at that day's
  // events. Within a day, feed order is kept (onDay sorts as before).
  function indice(list) {
    var map = {};
    for (var i = 0; i < list.length; i++) {
      var e = list[i], s = startDay(e);
      if (!/^\d{4}-\d\d-\d\d$/.test(s)) continue;
      var f = endDay(e), d = parseDay(s), k = s;
      for (var n = 0; n < MAX_DIAS_EVENTO && k <= f; n++) {
        (map[k] = map[k] || []).push(e);
        d = addDays(d, 1);
        k = dayKey(d);
      }
    }
    return { de: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : []; } };
  }

  // Events covering day k: all-day (and ones carried over from earlier days) first — teste/consulta,
  // then ordinary, routine (escola) last — then the timed ones by time.
  function onDay(list, k) {
    var allDay = [], timed = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!overlaps(e, k, k)) continue;
      if (e.diaInteiro || startDay(e) < k) allDay.push(e); else timed.push(e);
    }
    return porNivel(sorted(allDay)).concat(sorted(timed));
  }

  // 0 teste/consulta, 1 ordinary, 2 routine (escola): what a cap keeps first.
  function nivel(e) { return FLAGS.hasOwnProperty(e.tipo) ? 0 : e.tipo === 'escola' ? 2 : 1; }
  // Stable: by nivel, order kept within each.
  function porNivel(list) {
    var out = [], n, i;
    for (n = 0; n < 3; n++) for (i = 0; i < list.length; i++) if (nivel(list[i]) === n) out.push(list[i]);
    return out;
  }

  function hora(e) {
    if (e.diaInteiro || String(e.inicio).length <= 10) return '';
    var s = String(e.inicio).slice(11, 16);
    var f = e.fim ? String(e.fim) : '';
    if (f.length > 10 && instante(f) - instante(e.inicio) >= COM_FIM * 6e4) s += '–' + f.slice(11, 16);
    return s;
  }

  function alertas(feed, now) {
    var from = dayKey(now), to = dayKey(addDays(now, 14));
    var list = eventos(feed), out = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if ((e.tipo === 'teste' || e.tipo === 'consulta') && overlaps(e, from, to)) out.push(e);
    }
    return sorted(out);
  }

  // The school routine (from the feed): drawn as an outline only, lower emphasis.
  function rot(e) { return e.tipo === 'escola' ? ' rot' : ''; }

  function flagOf(e) { return Object.prototype.hasOwnProperty.call(FLAGS, e.tipo) ? FLAGS[e.tipo] : ''; }
  function prioritario(e) { return !!flagOf(e); }

  // Keep at most max items: teste/consulta first, then ordinary ones, routine (escola) last — each
  // level in order; the shown items keep their order. eOf maps an item to its FeedEvent.
  // Returns {shown, resto}.
  function cap(items, max, eOf) {
    if (items.length <= max) return { shown: items, resto: 0 };
    var fica = [], livres = max, n, i, shown = [];
    for (n = 0; n < 3; n++) {
      for (i = 0; i < items.length; i++) {
        if (livres > 0 && nivel(eOf(items[i])) === n) { fica[i] = true; livres--; }
      }
    }
    for (i = 0; i < items.length; i++) if (fica[i]) shown.push(items[i]);
    return { shown: shown, resto: items.length - shown.length };
  }
  function proprio(e) { return e; }

  // Fit-list markup: items .fit-i in day groups .fit-g inside a box .fit, ending with this "+N"
  // (the count beyond MAX_FIT; the fit pass adds what it hides and shows/hides it).
  // Chronological lists (B "Próximas 2 semanas", C columns): the first MAX_FIT, the rest counted.
  function capFit(items) { return { shown: items.slice(0, MAX_FIT), resto: Math.max(0, items.length - MAX_FIT) }; }
  function fitMais(n) {
    return '<div class="mais fit-m" data-n="' + n + '"' + (n ? '' : ' style="display:none"') + '>+' + n + '</div>';
  }
  function maisHtml(n) { return n ? '<div class="mais">+' + n + '</div>' : ''; }

  // A title box of at most two lines (.cl) holding the title text (.cl-t) that the page shortens
  // with "…" when it does not fit.
  function titulo2(e) { return '<span class="ev-t cl cl-t">' + escape(e.titulo) + '</span>'; }

  // One B card: title (up to two lines), then "HH:MM[–HH:MM] · local".
  function evHtml(e) {
    var flag = flagOf(e);
    var html = '<div class="ev ' + personClass(e.pessoa) + (flag ? ' big' : '') + rot(e) + ' fit-i">';
    if (flag) html += '<span class="flag">' + flag + '</span>';
    html += titulo2(e);
    var info = [];
    var h = hora(e);
    if (h) info.push(h);
    if (e.local) info.push(escape(e.local));
    if (info.length) html += '<small>' + info.join(' · ') + '</small>';
    return html + '</div>';
  }

  function vazio(texto) { return '<div class="ev vazio">' + texto + '</div>'; }

  function legenda() {
    var html = '<div class="legend">';
    for (var i = 0; i < Core.PESSOAS.length; i++) {
      var nome = Core.PESSOAS[i].nome;
      html += '<span class="' + personClass(nome) + '">' + escape(nome) + '</span>';
    }
    return html + '</div>';
  }

  // Header: clock + date | empty centred .slot (the fixed #shell buttons sit over it) | legend.
  function topo(now) {
    var data = DIAS[now.getDay()] + ', ' + now.getDate() + ' de ' + MESES[now.getMonth()];
    return '<div class="top"><div class="when"><span class="clock">' + pad(now.getHours()) + ':' +
      pad(now.getMinutes()) + '</span> <span class="date">' + data + '</span></div><div class="slot"></div>' +
      legenda() + '</div>';
  }

  function vista(nome, now, corpo, extra) {
    return '<div class="vista vista-' + nome + '">' + topo(now) + (extra || '') + corpo + '</div>';
  }

  // "A seguir": the next timed event that has not started, from now to the end of today+6, school
  // routine left out. {evento, hora: 'HH:MM', quando: 'daqui a 48 min' | 'daqui a 2 h 05' |
  // 'amanhã' | weekday name} or null.
  function aSeguir(feed, now) {
    var list = eventos(feed), agora = now.getTime(), hoje = dayKey(now), ultimo = dayKey(addDays(now, 6));
    var melhor = null, t0 = 0;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || !isTimed(e) || e.tipo === 'escola' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(String(e.inicio))) continue;
      var k = startDay(e), t = instante(e.inicio);
      if (t <= agora || k > ultimo || (melhor && t >= t0)) continue;
      melhor = e;
      t0 = t;
    }
    if (!melhor) return null;
    var k0 = startDay(melhor), quando;
    if (k0 === hoje) {
      var m = minutos(melhor.inicio) - (now.getHours() * 60 + now.getMinutes());
      quando = m < 60 ? 'daqui a ' + m + ' min' : 'daqui a ' + Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + pad(m % 60) : '');
    } else if (k0 === dayKey(addDays(now, 1))) {
      quando = 'amanhã';
    } else {
      quando = DIAS[parseDay(k0).getDay()];
    }
    return { evento: melhor, hora: String(melhor.inicio).slice(11, 16), quando: quando };
  }

  // TV line under the header (Semana, Próximo): "A seguir ● título · HH:MM, quando · local".
  function linhaSeguir(feed, now) {
    var s = aSeguir(feed, now);
    if (!s) return '';
    var e = s.evento;
    return '<div class="seg ' + personClass(e.pessoa) + '"><span class="seg-k">A seguir</span><i></i><b>' +
      escape(e.titulo) + '</b> · ' + s.hora + ', ' + s.quando + (e.local ? ' · ' + escape(e.local) : '') + '</div>';
  }

  function isTimed(e) { return !e.diaInteiro && String(e.inicio).length > 10; }

  // Minutes since midnight of a 'YYYY-MM-DDTHH:MM' value (0 when malformed).
  function minutos(s) {
    var n = +String(s).slice(11, 13) * 60 + +String(s).slice(14, 16);
    return isNaN(n) ? 0 : Math.max(0, Math.min(1440, n));
  }

  function instante(s) {
    s = String(s);
    return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13) || 0,
      +s.slice(14, 16) || 0).getTime();
  }

  // A timed event lasting 24 h or more is shown like an all-day one (Google does the same).
  function longo(e) {
    return isTimed(e) && !!e.fim && String(e.fim).length > 10 && instante(e.fim) - instante(e.inicio) >= 864e5;
  }

  // Timed events drawn as blocks on day k: {e, a, b (real end, clipped to 24:00), va, vb (drawn)},
  // ordered by start, longer first.
  function blocosDia(list, k, minimo) {
    var out = [], i;
    for (i = 0; i < list.length; i++) {
      var e = list[i];
      if (!isTimed(e) || longo(e) || startDay(e) !== k) continue;
      var a = minutos(e.inicio), f = e.fim ? String(e.fim) : '', b = a + DURACAO;
      if (f.length > 10 && f.slice(0, 10) > k) b = 1440;
      else if (f.length > 10 && f.slice(0, 10) === k && minutos(f) >= a) b = minutos(f);
      b = Math.min(b, 1440);
      var vis = Math.max(b - a, minimo), va = Math.min(a, 1440 - vis);
      out.push({ e: e, a: a, b: b, va: va, vb: va + vis, i: i });
    }
    out.sort(function (x, y) { return x.a - y.a || y.b - x.b || x.i - y.i; });
    // The minimum height gives way to the next event starting after this one's real end, unless
    // that would leave less than ~1 line (half the minimum).
    for (i = 0; i < out.length; i++) {
      for (var j = i + 1; j < out.length; j++) {
        var y = out[j];
        if (y.a < out[i].b) continue;
        if (y.a < out[i].vb && y.a - out[i].va >= minimo / 2) out[i].vb = y.a;
        break;
      }
    }
    return out;
  }

  // Google-style lanes: first lane free at the block's start, at most LANES (the last one shared).
  // A later block covers everything right of its left edge, so one starting less than ~1 line (half
  // the minimum height) after an earlier overlapping block hides that block's title: it counts it
  // (and what that one hid) as "+N".
  function lanes(bl, linha) {
    var fim = [];
    for (var i = 0; i < bl.length; i++) {
      var x = bl[i], l = 0;
      while (l < LANES - 1 && fim[l] !== undefined && fim[l] > x.va) l++;
      x.lane = l;
      x.tapa = 0;
      for (var j = 0; j < i; j++) {
        var y = bl[j];
        if (!y.tapado && y.vb > x.va && x.va - y.va < linha) { x.tapa += 1 + y.tapa; y.tapado = true; }
      }
      fim[l] = Math.max(fim[l] || 0, x.vb);
    }
  }

  // The tone of a day: the person of its all-day events (all-day, or timed lasting 24 h or more;
  // not the school routine). evs = the events covering the day, in display order. One person →
  // that person; several → Família when one is Família, else the first. Core name or null.
  function tomDoDia(evs) {
    var primeiro = null;
    for (var i = 0; evs && i < evs.length; i++) {
      var e = evs[i];
      if (!e || e.tipo === 'escola' || (isTimed(e) && !longo(e))) continue;
      var nome = nomePessoa(e.pessoa);
      if (nome === 'Família') return nome;
      if (primeiro === null) primeiro = nome;
    }
    return primeiro;
  }
  function nomePessoa(p) {
    for (var i = 0; i < Core.PESSOAS.length; i++) if (Core.PESSOAS[i].nome === p) return p;
    return 'Família';
  }
  // ' tom-<pessoa>' for the day's events, or ''.
  function tom(evs) {
    var p = tomDoDia(evs);
    return p ? ' tom-' + slug(p) : '';
  }

  // ---- weather forecast (Feed.tempo: [{dia, min, max, tipo (IPMA idWeatherType), chuva}]) ----

  // IPMA descriptions (api.ipma.pt/open-data/weather-type-classe.json) and the icon for each type.
  var TEMPO_TIPOS = [
    ['desconhecido', 'Sem informação'], ['sol', 'Céu limpo'], ['sol-nuvens', 'Céu pouco nublado'],
    ['sol-nuvens', 'Céu parcialmente nublado'], ['nuvens', 'Céu muito nublado ou encoberto'],
    ['nuvens', 'Céu nublado por nuvens altas'], ['aguaceiros', 'Aguaceiros/chuva'],
    ['aguaceiros', 'Aguaceiros/chuva fracos'], ['aguaceiros', 'Aguaceiros/chuva fortes'],
    ['chuva', 'Chuva/aguaceiros'], ['chuva', 'Chuva fraca ou chuvisco'], ['chuva', 'Chuva/aguaceiros forte'],
    ['chuva', 'Períodos de chuva'], ['chuva', 'Períodos de chuva fraca'], ['chuva', 'Períodos de chuva forte'],
    ['chuva', 'Chuvisco'], ['nevoeiro', 'Neblina'], ['nevoeiro', 'Nevoeiro ou nuvens baixas'], ['neve', 'Neve'],
    ['trovoada', 'Trovoada'], ['trovoada', 'Aguaceiros e possibilidade de trovoada'], ['chuva', 'Granizo'],
    ['neve', 'Geada'], ['trovoada', 'Chuva e possibilidade de trovoada'], ['nuvens', 'Nebulosidade convectiva'],
    ['nuvens', 'Céu com períodos de muito nublado'], ['nevoeiro', 'Nevoeiro'], ['nuvens', 'Céu nublado'],
    ['neve', 'Aguaceiros de neve'], ['neve', 'Chuva e neve'], ['neve', 'Chuva e neve']
  ];

  // IPMA type → {icone: sol|sol-nuvens|nuvens|chuva|aguaceiros|trovoada|neve|nevoeiro|desconhecido, texto}.
  function tempoIcone(tipo) {
    var n = typeof tipo === 'number' || (typeof tipo === 'string' && /^\d+$/.test(tipo)) ? +tipo : -1;
    var t = n >= 0 && n <= 30 && n === Math.floor(n) ? TEMPO_TIPOS[n] : TEMPO_TIPOS[0];
    return { icone: t[0], texto: t[1] };
  }

  // Icons: 24×24, plain paths/circles/lines, literal colours (sun warm, clouds muted, rain a neutral
  // blue-grey — never a person's colour).
  var COR_SOL = '#f5c451', COR_NUVEM = '#9aa2ae', COR_CHUVA = '#aebdca', COR_NEVE = '#e3e8ee';
  function nuvem(dx, dy) {
    return '<path transform="translate(' + dx + ' ' + dy + ')" fill="' + COR_NUVEM + '" d="M7 19h10.5a3.5 3.5 0 0 0 .3-6.99A5.5 5.5 0 0 0 7.4 10.3 4.35 4.35 0 0 0 7 19z"/>';
  }
  function sol(cx, cy, r, raios) {
    var h = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + COR_SOL + '"/>', a, i;
    for (i = 0; i < 8; i++) {
      a = i * Math.PI / 4;
      h += '<line x1="' + (cx + Math.cos(a) * (r + 1.6)).toFixed(1) + '" y1="' + (cy + Math.sin(a) * (r + 1.6)).toFixed(1) +
        '" x2="' + (cx + Math.cos(a) * (r + raios)).toFixed(1) + '" y2="' + (cy + Math.sin(a) * (r + raios)).toFixed(1) +
        '" stroke="' + COR_SOL + '" stroke-width="1.8" stroke-linecap="round"/>';
    }
    return h;
  }
  function gotas(xs) {
    var h = '';
    for (var i = 0; i < xs.length; i++) {
      h += '<line x1="' + xs[i] + '" y1="17.5" x2="' + (xs[i] - 1.2) + '" y2="21.5" stroke="' + COR_CHUVA + '" stroke-width="1.9" stroke-linecap="round"/>';
    }
    return h;
  }
  var ICONES = {
    sol: function () { return sol(12, 12, 4.6, 8.4); },
    'sol-nuvens': function () { return sol(8.5, 8.5, 3.6, 6.4) + nuvem(1.5, 2); },
    nuvens: function () { return nuvem(0, -1.5); },
    chuva: function () { return nuvem(0, -4.5) + gotas([8.5, 12.5, 16.5]); },
    aguaceiros: function () { return sol(8, 6.5, 3, 5.4) + nuvem(1.5, -3.5) + gotas([10.5, 15]); },
    trovoada: function () {
      return nuvem(0, -4.5) + '<path fill="' + COR_SOL + '" d="M12.8 13.5 9.2 19h2.9l-1.2 4.2 4.4-6.2h-3z"/>';
    },
    neve: function () {
      return nuvem(0, -4.5) + '<circle cx="8" cy="18.5" r="1.3" fill="' + COR_NEVE + '"/><circle cx="12.5" cy="20.5" r="1.3" fill="' +
        COR_NEVE + '"/><circle cx="17" cy="18.5" r="1.3" fill="' + COR_NEVE + '"/>';
    },
    nevoeiro: function () {
      var h = '', ys = [7, 11, 15, 19], xs = [[4, 18], [6, 21], [3, 19], [7, 20]];
      for (var i = 0; i < ys.length; i++) {
        h += '<line x1="' + xs[i][0] + '" y1="' + ys[i] + '" x2="' + xs[i][1] + '" y2="' + ys[i] + '" stroke="' + COR_NUVEM +
          '" stroke-width="2" stroke-linecap="round"/>';
      }
      return h;
    }
  };
  function iconeSvg(nome) {
    if (!Object.prototype.hasOwnProperty.call(ICONES, nome)) return '';
    return '<svg class="ti ti-' + nome + '" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">' + ICONES[nome]() + '</svg>';
  }

  function grau(v) { return typeof v === 'number' && isFinite(v) ? Math.round(v) : null; }

  // Forecast rows by day ('YYYY-MM-DD' → {min, max, tipo, chuva}); junk rows and values left out.
  function indiceTempo(feed) {
    var map = {}, list = feed && feed.tempo, i;
    if (!list || typeof list !== 'object' || !list.length) return { de: function () { return null; } };
    for (i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || typeof r.dia !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(r.dia)) continue;
      var ch = grau(r.chuva);
      map[r.dia] = { min: grau(r.min), max: grau(r.max), tipo: r.tipo, chuva: ch !== null && ch >= 0 && ch <= 100 ? ch : null };
    }
    return { de: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; } };
  }

  // Compact forecast: <span class="tp" title="descrição">[svg][<b class="tp-max">16°</b>][ <span class="tp-min">8°</span>][ <span class="tp-ch">80%</span>]</span>.
  function tempoHtml(r) {
    if (!r) return '';
    var ic = tempoIcone(r.tipo), h = iconeSvg(ic.icone);
    if (r.max !== null) h += '<b class="tp-max">' + r.max + '°</b>';
    if (r.min !== null) h += (r.max !== null ? ' ' : '') + '<span class="tp-min">' + r.min + '°</span>';
    if (r.chuva !== null && r.chuva >= 50 && (r.max !== null || r.min !== null)) h += ' <span class="tp-ch">' + r.chuva + '%</span>';
    return h ? '<span class="tp" title="' + escape(ic.texto) + '">' + h + '</span>' : '';
  }

  function pct(n, span) { return Math.round(n / span * 100000) / 1000 + '%'; }
  function hhmm(min) { return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }

  function flagHtml(e) {
    var flag = flagOf(e);
    return flag ? '<span class="flag">' + flag + '</span>' : '';
  }

  // Events in day k's all-day row: all-day, 24 h+, and ones carried over from an earlier day.
  function diaInteiro(list, k) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (overlaps(e, k, k) && (!isTimed(e) || longo(e) || startDay(e) < k)) out.push(e);
    }
    return porNivel(sorted(out));
  }

  // ---- Semana all-day area: spanning bars, "+N", thin routine lines ----

  // Pack spans [{de, ate (columns 0–6), e}] into at most max rows (default MAX_DIA_INTEIRO): each in
  // the first row where its columns are free, placed teste/consulta first, then ordinary (routine
  // last), longer spans first, then earlier start, then the given order. Rows list their items by
  // column; mais[c] counts the hidden items covering column c. Pure.
  function empacotar(items, max) {
    max = max || MAX_DIA_INTEIRO;
    var ord = [], linhas = [], ocup = [], mais = [0, 0, 0, 0, 0, 0, 0], i, r, c;
    for (i = 0; i < (items || []).length; i++) ord.push({ x: items[i], i: i });
    ord.sort(function (a, b) {
      return nivel(a.x.e) - nivel(b.x.e) || (b.x.ate - b.x.de) - (a.x.ate - a.x.de) || a.x.de - b.x.de || a.i - b.i;
    });
    for (i = 0; i < ord.length; i++) {
      var x = ord[i].x, livre = -1;
      for (r = 0; r < max && livre < 0; r++) {
        var ok = true;
        for (c = x.de; c <= x.ate; c++) if (ocup[r] && ocup[r][c]) ok = false;
        if (ok) livre = r;
      }
      if (livre < 0) {
        for (c = x.de; c <= x.ate; c++) mais[c]++;
        continue;
      }
      if (!ocup[livre]) { ocup[livre] = []; linhas[livre] = []; }
      for (c = x.de; c <= x.ate; c++) ocup[livre][c] = true;
      linhas[livre].push(x);
    }
    for (r = 0; r < linhas.length; r++) linhas[r].sort(function (a, b) { return a.de - b.de; });
    return { linhas: linhas, mais: mais };
  }

  // Columns a..b (b exclusive) as a % of the 7 columns, from rounded edges so a row sums to 100%.
  function pctCols(a, b) {
    var borda = function (c) { return Math.round(c * 100000 / 7) / 1000; };
    return (borda(b) - borda(a)).toFixed(3) + '%';
  }

  // One row of the all-day area: spacers and bars with % widths (no absolute positioning, so the
  // row's height follows its text, minimum font sizes included).
  function linhaAd(itens, desenho) {
    var h = '<div class="adl">', col = 0;
    for (var i = 0; i < itens.length; i++) {
      var x = itens[i];
      if (x.de > col) h += '<div class="ads" style="width:' + pctCols(col, x.de) + '"></div>';
      h += '<div class="adb" style="width:' + pctCols(x.de, x.ate + 1) + '" data-de="' + x.de + '" data-ate="' + x.ate + '">' +
        desenho(x) + '</div>';
      col = x.ate + 1;
    }
    return h + '</div>';
  }

  // The spans of the week's all-day events (all-day, 24 h+, carried over from an earlier day): one
  // per event and run of consecutive days; antes/depois when it continues outside the 7 days.
  function spansSemana(idx, dias) {
    var spans = [], abertos = [], i, j;
    for (i = 0; i < dias.length; i++) {
      var lst = diaInteiro(idx.de(dias[i].k), dias[i].k), novos = [];
      for (j = 0; j < lst.length; j++) {
        var e = lst[j], s = null;
        for (var a = 0; a < abertos.length && !s; a++) if (abertos[a].e === e) s = abertos[a];
        if (s) s.ate = i;
        else {
          s = { de: i, ate: i, e: e };
          spans.push(s);
        }
        novos.push(s);
      }
      abertos = novos;
    }
    var k0 = dias[0].k, k6 = dias[dias.length - 1].k;
    for (i = 0; i < spans.length; i++) {
      var x = spans[i], ini = startDay(x.e), fim = endDay(x.e);
      // a timed event's first day is in the grid, not the all-day area
      if (isTimed(x.e) && !longo(x.e)) ini = dayKey(addDays(parseDay(ini), 1));
      x.antes = x.de === 0 && ini < k0;
      x.depois = x.ate === dias.length - 1 && fim > k6;
    }
    return spans;
  }

  var MAX_ROTINA = 2;
  function areaDiaInteiro(idx, dias, hoje) {
    var spans = spansSemana(idx, dias), barras = [], rotinas = [], i, h = '';
    for (i = 0; i < spans.length; i++) (spans[i].e.tipo === 'escola' ? rotinas : barras).push(spans[i]);
    if (!spans.length) return '';
    var pb = empacotar(barras), pr = empacotar(rotinas, MAX_ROTINA);
    var bordas = function (x) { return (x.antes ? ' ad-a' : '') + (x.depois ? ' ad-d' : ''); };
    for (i = 0; i < pb.linhas.length; i++) {
      h += linhaAd(pb.linhas[i], function (x) {
        return '<div class="ad ' + personClass(x.e.pessoa) + (prioritario(x.e) ? ' prio' : '') + bordas(x) +
          (hoje && dias[x.ate].k < hoje ? ' past' : '') + '">' +
          flagHtml(x.e) + escape(x.e.titulo) + '</div>';
      });
    }
    var algum = false, m = '<div class="adl adm">';
    for (i = 0; i < 7; i++) {
      m += '<div class="adx" style="width:' + pctCols(i, i + 1) + '">' + (pb.mais[i] ? '<span class="mais">+' + pb.mais[i] + '</span>' : '') + '</div>';
      if (pb.mais[i]) algum = true;
    }
    if (algum) h += m + '</div>';
    for (i = 0; i < pr.linhas.length; i++) {
      h += linhaAd(pr.linhas[i], function (x) {
        return '<div class="adr ' + personClass(x.e.pessoa) + bordas(x) + '">' + escape(x.e.titulo) + '</div>';
      });
    }
    return '<div class="g-ad"><div class="gut"></div><div class="ada">' + h + '</div></div>';
  }

  // Hour range of the grid: whole hours from the earliest start to the latest end + 1 h (and past
  // every drawn block), at least SPAN_MIN hours (widened earlier down to H_INI, then later);
  // H_INI–H_FIM when nothing is timed.
  function faixa(dias) {
    var ini = 1440, fim = 0, vfim = 0, i, j;
    for (i = 0; i < dias.length; i++) {
      for (j = 0; j < dias[i].bl.length; j++) {
        var x = dias[i].bl[j];
        ini = Math.min(ini, x.va);
        fim = Math.max(fim, x.b);
        vfim = Math.max(vfim, x.vb);
      }
    }
    if (ini > fim) return { h0: H_INI, h1: H_FIM };
    var h0 = Math.max(0, Math.floor(ini / 60)), h1 = Math.min(24, Math.max(Math.ceil(fim / 60) + 1, Math.ceil(vfim / 60)));
    while (h1 - h0 < SPAN_MIN) {
      if (h0 > H_INI || h1 >= 24) h0--; else h1++;
    }
    return { h0: h0, h1: h1 };
  }

  // offset: 0 = 7 days from today; +n / −n = a calendar week (see semanaDe).
  function renderA(feed, now, fracao, offset) {
    var idx = indice(eventos(feed)), tempo = indiceTempo(feed), hoje = dayKey(now), dias, i, j, k, h0 = H_INI, h1 = H_FIM, span, minimo;
    var sw = semanaDe(now, offset), amanha = dayKey(addDays(now, 1));
    fracao = typeof fracao === 'number' && isFinite(fracao) && fracao > 0 ? Math.min(0.4, Math.max(0.03, fracao)) : MINIMO;
    var alto = Math.max(ALTO, fracao * 1.5);
    // The minimum height is a share of the hour span, and the range covers the drawn blocks:
    // recompute until stable (bounded).
    for (var volta = 0; volta < 25; volta++) {
      span = (h1 - h0) * 60;
      minimo = Math.ceil(span * fracao);
      dias = [];
      for (i = 0; i < 7; i++) {
        k = dayKey(addDays(sw.ini, i));
        dias.push({ d: addDays(sw.ini, i), k: k, bl: blocosDia(idx.de(k), k, minimo) });
      }
      var f = faixa(dias);
      if (f.h0 === h0 && f.h1 === h1) break;
      h0 = f.h0; h1 = f.h1;
    }

    var hd = '<div class="g-hd"><div class="gut"></div>', ad = areaDiaInteiro(idx, dias, hoje);
    // .sonda: an invisible two-line block the page measures to set the minimum (App.minimoBloco).
    var corpo = '<div class="g-body"><div class="sonda" aria-hidden="true"><b>Ag</b><br><b>Ag</b></div><div class="gut">', linhas = '';
    for (j = h0; j <= h1; j++) {
      corpo += '<span style="top:' + pct((j - h0) * 60, span) + '">' + pad(j) + '</span>';
      linhas += '<div class="hl" style="top:' + pct((j - h0) * 60, span) + '"></div>';
    }
    corpo += '</div>';
    var tps = [], comTempo = false;
    for (i = 0; i < 7; i++) {
      tps.push(tempoHtml(tempo.de(dias[i].k)));
      if (tps[i]) comTempo = true;
    }
    for (i = 0; i < 7; i++) {
      // the day's tone washes the header cell only
      var dia = dias[i], cls = dia.k === hoje ? ' today' : dia.k < hoje ? ' past' : '';
      var deixa = dia.k === hoje ? 'Hoje' : dia.k === amanha ? 'Amanhã' : '';
      // the forecast on its own line under the label, on every day when any of the 7 has one
      // number + weekday on every day; "· Hoje"/"· Amanhã" an optional cue (.opc) the page drops first
      hd += '<div class="dh' + cls + tom(onDay(idx.de(dia.k), dia.k)) + '"><b>' + dia.d.getDate() + '</b> ' + DIAS_CURTOS[dia.d.getDay()] +
        (deixa ? '<span class="opc"> · ' + deixa + '</span>' : '') +
        (comTempo ? '<div class="dh-tp">' + tps[i] + '</div>' : '') + '</div>';
      corpo += '<div class="dc' + cls + '">' + linhas;
      lanes(dia.bl, minimo / 2);
      for (j = 0; j < dia.bl.length; j++) {
        var x = dia.bl[j], passado = dia.k < hoje || (dia.k === hoje && x.b <= now.getHours() * 60 + now.getMinutes());
        // Title first, start time after it; the flag only where it has its own line.
        corpo += '<div class="blk ' + personClass(x.e.pessoa) + (prioritario(x.e) ? ' prio' : '') + rot(x.e) +
          (passado ? ' past' : '') + ' cl" style="top:' +
          pct(x.va - h0 * 60, span) + ';height:' + pct(x.vb - x.va, span) + ';left:' + x.lane * LANE_PCT +
          '%;z-index:' + (j + 2) + '">' + (x.tapa ? '<span class="mais">+' + x.tapa + '</span>' : '') +
          ((x.vb - x.va) / span >= alto ? flagHtml(x.e) : '') +
          '<b class="cl-t">' + escape(x.e.titulo) + '</b> <span class="h cl-x">' + hhmm(x.a) +
          (x.e.local ? ' · ' + escape(x.e.local) : '') + '</span></div>';
      }
      var agora = now.getHours() * 60 + now.getMinutes();
      if (dia.k === hoje && agora >= h0 * 60 && agora <= h1 * 60) {
        corpo += '<div class="nowl" style="top:' + pct(agora - h0 * 60, span) + '"></div>';
      }
      corpo += '</div>';
    }
    // the row under the header: "A seguir" (offset 0) or the period title, then ‹ Hoje ›
    var esq = sw.o === 0 ? linhaSeguir(feed, now) : '';
    var linha = '<div class="sr">' + (esq || '<div class="sr-t">' + sw.titulo + '</div>') + controlosSemana(sw) + '</div>';
    return vista('a', now, '<div class="grid">' + hd + '</div>' + ad + corpo + '</div></div>', linha);
  }

  function semanaOffset(o) {
    o = Math.round(+o);
    if (!isFinite(o)) return 0;
    return Math.max(LIMITES_SEMANA.min, Math.min(LIMITES_SEMANA.max, o));
  }

  // The 7 days of a Semana offset: {o, ini (first day), titulo}. 0: from today (titulo ''); +n: the
  // Monday→Sunday week n weeks on from the Monday after today; −n: −1 is the week (Mon→Sun) that
  // holds yesterday, −2 the one before …
  function semanaDe(now, offset) {
    var o = semanaOffset(offset), dow = (now.getDay() + 6) % 7, ini;
    if (o === 0) return { o: 0, ini: now, titulo: '' };
    if (o > 0) ini = addDays(now, 7 - dow + 7 * (o - 1));
    else {
      var ontem = addDays(now, -1);
      ini = addDays(ontem, -((ontem.getDay() + 6) % 7) + 7 * (o + 1));
    }
    return { o: o, ini: ini, titulo: tituloSemana(ini, now) };
  }

  // "16 – 22 nov", "30 nov – 6 dez"; a year only on a date outside the current one
  // ("28 dez – 3 jan 2027").
  function tituloSemana(a, now) {
    var b = addDays(a, 6), ano = now.getFullYear();
    var ya = a.getFullYear() !== ano ? ' ' + a.getFullYear() : '', yb = b.getFullYear() !== ano ? ' ' + b.getFullYear() : '';
    if (a.getMonth() === b.getMonth() && ya === yb) return a.getDate() + ' – ' + b.getDate() + ' ' + MESES_CURTOS[b.getMonth()] + yb;
    return a.getDate() + ' ' + MESES_CURTOS[a.getMonth()] + ya + ' – ' + b.getDate() + ' ' + MESES_CURTOS[b.getMonth()] + yb;
  }

  function controlosSemana(sw) {
    return '<div class="mt-b">' + controlo('s-prev', '\u2039', sw.o <= LIMITES_SEMANA.min) + controlo('s-hoje', 'Hoje', sw.o === 0) +
      controlo('s-next', '\u203a', sw.o >= LIMITES_SEMANA.max) + '</div>';
  }

  function mesOffset(o) {
    o = Math.round(+o);
    if (!isFinite(o)) return 0;
    return Math.max(LIMITES_MES.min, Math.min(LIMITES_MES.max, o));
  }

  function controlo(id, texto, desligado) {
    return '<button type="button" id="' + id + '" class="mb"' + (desligado ? ' disabled' : '') + '>' + texto + '</button>';
  }

  // M: offset 0 = 5 weeks from this Monday; otherwise a calendar month as whole Monday→Sunday weeks
  // (+n: n months after this month; −1: the month of the day before the offset-0 view, −2 the one
  // before …). Days outside that month are "fora" (dimmed).
  // The grid of a month offset: {o, seg (first Monday), semanas, mes (-1 at offset 0), titulo}.
  function grelhaMes(now, offset) {
    var o = mesOffset(offset);
    var g = { o: o, seg: addDays(now, -((now.getDay() + 6) % 7)), semanas: 5, mes: -1, titulo: 'A partir desta semana' };
    if (o !== 0) {
      var ref = o > 0 ? now : addDays(g.seg, -1);
      var base = new Date(ref.getFullYear(), ref.getMonth() + (o > 0 ? o : o + 1), 1);
      var ultimo = new Date(base.getFullYear(), base.getMonth() + 1, 0);
      g.seg = addDays(base, -((base.getDay() + 6) % 7));
      var fim = addDays(ultimo, 6 - (ultimo.getDay() + 6) % 7);
      g.semanas = (Math.round((fim.getTime() - g.seg.getTime()) / 864e5) + 1) / 7;
      g.mes = base.getMonth();
      g.titulo = MESES[g.mes] + ' ' + base.getFullYear();
    }
    return g;
  }

  // Title row: period name + ‹ Hoje › (same ids on TV and phone).
  function controlosMes(g) {
    return '<div class="mt"><div class="mt-n">' + g.titulo + '</div><div class="mt-b">' +
      controlo('m-prev', '\u2039', g.o <= LIMITES_MES.min) + controlo('m-hoje', 'Hoje', g.o === 0) +
      controlo('m-next', '\u203a', g.o >= LIMITES_MES.max) + '</div></div>';
  }

  function renderM(feed, now, offset) {
    var idx = indice(eventos(feed)), hoje = dayKey(now), gm = grelhaMes(now, offset);
    var seg = gm.seg, semanas = gm.semanas, mes = gm.mes;
    var html = controlosMes(gm) + '<div class="mh">';
    for (var s = 1; s <= 7; s++) html += '<div>' + DIAS_CURTOS[s % 7] + '</div>';
    html += '</div><div class="month">';
    for (var w = 0; w < semanas; w++) {
      html += '<div class="wk">';
      for (var g = 0; g < 7; g++) {
        var d = addDays(seg, w * 7 + g), k = dayKey(d), evs = onDay(idx.de(k), k);
        var c = evs.length > MAX_MES ? cap(evs, MAX_MES - 1, proprio) : { shown: evs, resto: 0 };
        html += '<div class="cell' + (mes >= 0 && d.getMonth() !== mes ? ' fora' : '') +
          (k < hoje ? ' past' : k === hoje ? ' today' : '') + (evs.length ? ' fit' : '') + tom(evs) +
          '"><div class="n"><b>' +
          d.getDate() + '</b>' + (d.getDate() === 1 ? ' ' + MESES_CURTOS[d.getMonth()] : '') + '</div>';
        for (var i = 0; i < c.shown.length; i++) {
          var e = c.shown[i];
          html += '<div class="mc ' + personClass(e.pessoa) + (prioritario(e) ? ' prio' : '') + rot(e) + ' fit-i cl">' +
            (isTimed(e) && startDay(e) === k ? '<span class="h">' + escape(String(e.inicio).slice(11, 16)) + '</span> ' : '') +
            '<span class="cl-t">' + escape(e.titulo) + '</span></div>';
        }
        // A fit box too: the caps above already fit; the page only hides more if a cell overflows
        // (e.g. a browser minimum font size).
        if (evs.length) {
          html += '<div class="more fit-m" data-n="' + c.resto + '" data-s=" mais"' +
            (c.resto ? '' : ' style="display:none"') + '>+' + c.resto + ' mais</div>';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    return vista('m', now, html + '</div>');
  }

  function panel(cls, titulo, corpo, tp) {
    return '<div class="panel' + (cls ? ' ' + cls : '') + '"><h3>' + (tp || '') + titulo + '</h3>' + corpo + '</div>';
  }

  // A "Hoje"/"Amanhã" panel: up to MAX_COLUNA cards, a fit box (two-line titles may need fewer).
  function lista(titulo, evs, vazioTexto, tp) {
    if (!evs.length) return panel('', titulo, vazio(vazioTexto), tp);
    var c = cap(evs, MAX_COLUNA, proprio), html = '';
    for (var i = 0; i < c.shown.length; i++) html += evHtml(c.shown[i]);
    return panel('fit', titulo, html + fitMais(c.resto), tp);
  }

  // B's third panel: every event from today+2 to today+14 but the school routine (a multi-day one once, on its first day
  // in range), one .pd group per day: label + one-line chips "HH:MM título".
  function itensProximos(idx, now) {
    var de = dayKey(addDays(now, 2)), items = [], n, i;
    for (n = 2; n <= 14; n++) {
      var d = addDays(now, n), k = dayKey(d), evs = onDay(idx.de(k), k);
      for (i = 0; i < evs.length; i++) {
        var desde = startDay(evs[i]) > de ? startDay(evs[i]) : de;
        if (desde === k && evs[i].tipo !== 'escola') items.push({ e: evs[i], k: k, d: d });
      }
    }
    return items;
  }

  function proximos(idx, now) {
    var items = itensProximos(idx, now), i;
    if (!items.length) return vazio('Nada marcado');
    var c = capFit(items), html = '';
    for (i = 0; i < c.shown.length; i++) {
      var it = c.shown[i], e = it.e;
      if (!i || c.shown[i - 1].k !== it.k) {
        if (i) html += '</div></div>';
        html += '<div class="pd fit-g"><div class="pd-l">' + DIAS_CURTOS[it.d.getDay()] + ' ' + it.d.getDate() +
          (it.d.getMonth() !== now.getMonth() ? ' ' + MESES_CURTOS[it.d.getMonth()] : '') + '</div><div class="pd-e">';
      }
      html += '<div class="ev ' + personClass(e.pessoa) + (flagOf(e) ? ' big' : '') + rot(e) + ' ch fit-i cl">' + flagHtml(e) +
        '<span class="ev-t">' + (isTimed(e) && startDay(e) === it.k ? '<span class="h">' +
        escape(String(e.inicio).slice(11, 16)) + '</span> ' : '') + '<b class="cl-t">' + escape(e.titulo) + '</b></span></div>';
    }
    return html + '</div></div>' + fitMais(c.resto);
  }

  // Muted date after a Próximo panel title ("Hoje quarta 11"); the page drops it first when short.
  function dataOpc(d) { return '<small class="opc"> ' + DIAS[d.getDay()] + ' ' + d.getDate() + '</small>'; }

  function renderB(feed, now) {
    var idx = indice(eventos(feed)), k0 = dayKey(now), k1 = dayKey(addDays(now, 1));
    var hoje = onDay(idx.de(k0), k0), amanha = onDay(idx.de(k1), k1), tempo = indiceTempo(feed);
    var up = proximos(idx, now);
    var html = '<div class="cols">' +
      lista('Hoje' + dataOpc(now), hoje, 'Sem eventos hoje', tempoHtml(tempo.de(k0))) +
      lista('Amanhã' + dataOpc(addDays(now, 1)), amanha, 'Sem eventos amanhã', tempoHtml(tempo.de(k1))) +
      panel('up fit fit-cron', 'Próximas 2 semanas', up) +
      '</div>';
    return vista('b', now, html, linhaSeguir(feed, now));
  }

  function rotuloDia(d, now) {
    var k = dayKey(d);
    if (k === dayKey(now)) return 'Hoje';
    if (k === dayKey(addDays(now, 1))) return 'Amanhã';
    return DIAS_CURTOS[d.getDay()] + ' ' + d.getDate() +
      (d.getMonth() !== now.getMonth() ? ' ' + MESES_CURTOS[d.getMonth()] : '');
  }


  // C: one column per person with all their events from today to the end of the feed (school
  // routine left out; a multi-day event once, on its first day from today), grouped by day.
  // Per person class: [{e, k, d}] from today to today+MAX_DIAS_C, school routine left out.
  function itensPessoas(feed, now) {
    var list = eventos(feed), idx = indice(list), hoje = dayKey(now), ultimo = hoje, porPessoa = {}, i, n;
    for (i = 0; i < list.length; i++) if (list[i].tipo !== 'escola' && endDay(list[i]) > ultimo) ultimo = endDay(list[i]);
    for (n = 0; n <= MAX_DIAS_C; n++) {
      var d = addDays(now, n), k = dayKey(d);
      if (k > ultimo) break;
      var evs = onDay(idx.de(k), k);
      for (i = 0; i < evs.length; i++) {
        var e = evs[i], desde = startDay(e) > hoje ? startDay(e) : hoje;
        if (e.tipo === 'escola' || desde !== k) continue;
        var cls = personClass(e.pessoa);
        (porPessoa[cls] = porPessoa[cls] || []).push({ e: e, k: k, d: d });
      }
    }
    return porPessoa;
  }

  function renderC(feed, now) {
    var porPessoa = itensPessoas(feed, now), i;
    var html = '<div class="people">';
    for (var p = 0; p < Core.PESSOAS.length; p++) {
      var nome = Core.PESSOAS[p].nome, pc = personClass(nome), items = porPessoa[pc] || [], mine = '';
      var c = capFit(items);
      for (i = 0; i < c.shown.length; i++) {
        var it = c.shown[i], ev = it.e, flag = flagOf(ev);
        var h = isTimed(ev) && startDay(ev) === it.k ? hora(ev) : '';
        if (!i || c.shown[i - 1].k !== it.k) {
          mine += (i ? '</div>' : '') + '<div class="dg fit-g"><div class="dl">' + rotuloDia(it.d, now) + '</div>';
        }
        // Stacked: a time line with the flag at its right, then the title (up to two lines).
        mine += '<div class="ev ' + personClass(ev.pessoa) + (flag ? ' big' : '') + ' fit-i">' +
          (h ? '<span class="ct">' + flagHtml(ev) + '<span class="h">' + escape(h) + '</span></span>' : flagHtml(ev)) +
          titulo2(ev) + '</div>';
      }
      mine = items.length ? mine + '</div>' + fitMais(c.resto) : vazio('Nada marcado');
      html += '<div class="person ' + pc + ' fit fit-cron"><h3>' + escape(nome) + '</h3>' + mine + '</div>';
    }
    return vista('c', now, html + '</div>');
  }

  // ---- phone layout ('telemovel', chosen by the shell): scrolling lists, px sizes, no fit pass ----

  var MAX_TEL = 200; // safety cap per list (the page scrolls)

  // Minutes of day k at which an event ends (for "past"): a later day → 24:00.
  function fimNoDia(e, k) {
    var f = e.fim ? String(e.fim) : '';
    if (f.length > 10 && f.slice(0, 10) === k) return minutos(f);
    if (f.length > 10 && f.slice(0, 10) > k) return 1440;
    return startDay(e) === k ? minutos(e.inicio) + DURACAO : 1440;
  }

  // Phone row: time column (start, end below it), person dot, title (up to two lines), then the
  // label pill and the place.
  function cartao(e, k, now) {
    var m;
    if (isTimed(e) && startDay(e) === k) {
      var h = escape(hora(e)).split('–');
      m = h[0] + (h[1] ? '<span class="tf">' + h[1] + '</span>' : '');
    } else if (isTimed(e) && e.fim && String(e.fim).length > 10 && String(e.fim).slice(0, 10) === k) {
      m = 'até ' + escape(String(e.fim).slice(11, 16));
    } else {
      m = 'Dia inteiro';
    }
    var passado = isTimed(e) && k === dayKey(now) && fimNoDia(e, k) <= now.getHours() * 60 + now.getMinutes();
    var flag = flagHtml(e), tl = flag + (flag && e.local ? ' ' : '') + escape(e.local);
    return '<div class="ev tc ' + personClass(e.pessoa) + (flagOf(e) ? ' big' : '') + rot(e) + (passado ? ' past' : '') + '">' +
      '<div class="tm">' + m + '</div><i class="dot"></i><div class="tb"><div class="tt cl cl-t">' + escape(e.titulo) + '</div>' +
      (tl ? '<div class="tl">' + tl + '</div>' : '') + '</div></div>';
  }

  // Phone Semana: the "A seguir" card.
  function cartaoSeguir(feed, now) {
    var s = aSeguir(feed, now);
    if (!s) return '';
    var e = s.evento, pc = personClass(e.pessoa), nome = 'Família';
    for (var i = 0; i < Core.PESSOAS.length; i++) if ('p-' + slug(Core.PESSOAS[i].nome) === pc) nome = Core.PESSOAS[i].nome;
    return '<div class="sig ' + pc + '"><div class="sig-k">A seguir</div><div class="sig-t">' + escape(e.titulo) +
      '</div><div class="sig-w"><b>' + s.hora + '</b> · ' + s.quando + (e.local ? ' · ' + escape(e.local) : '') +
      ' · ' + escape(nome) + '</div></div>';
  }

  function cartoes(evs, k, now, vazioTexto) {
    if (!evs.length) return '<div class="livre">' + vazioTexto + '</div>';
    var html = '';
    for (var i = 0; i < evs.length && i < MAX_TEL; i++) html += cartao(evs[i], k, now);
    return html + (evs.length > MAX_TEL ? '<div class="mais">+' + (evs.length - MAX_TEL) + '</div>' : '');
  }

  // "Hoje <small>quarta 11</small>", "Amanhã <small>quinta 12</small>", else "Sex 13" (+ month);
  // comSemana adds the weekday name to other days too ("Sex 13 <small>sexta</small>").
  function cabecaDia(d, now, comSemana, tons, tp) {
    var r = rotuloDia(d, now), extra = '';
    if (r === 'Hoje' || r === 'Amanhã') extra = DIAS[d.getDay()] + ' ' + d.getDate();
    else if (comSemana) extra = DIAS[d.getDay()];
    return '<h3 class="tdh' + (tons || '') + '">' + (tp || '') + r + (extra ? ' <small>' + extra + '</small>' : '') + '</h3>';
  }

  // tp: today's forecast at the right of the date (the page drops it when the row does not fit).
  function telVista(nome, now, corpo, tp) {
    return '<div class="vista vista-tel tel-' + nome + '"><div class="ttop"><div class="tw' + (tp ? ' tpx tpx-tudo' : '') + '"><span class="clock">' +
      pad(now.getHours()) + ':' + pad(now.getMinutes()) + '</span> <span class="date">' + DIAS[now.getDay()] + ', ' +
      now.getDate() + ' de ' + MESES[now.getMonth()] + '</span>' + (tp || '') + '</div>' + legenda() + '</div>' + corpo + '</div>';
  }

  // Semana: agenda of the 7 days from today (offset 0), or of a calendar week (see semanaDe) with
  // full dates in its headings and no "A seguir" card.
  function telA(feed, now, offset) {
    var idx = indice(eventos(feed)), tempo = indiceTempo(feed), sw = semanaDe(now, offset);
    var html = '<div class="mt"><div class="mt-n">' + (sw.o === 0 ? 'Próximos 7 dias' : sw.titulo) + '</div>' +
      controlosSemana(sw) + '</div>' + (sw.o === 0 ? cartaoSeguir(feed, now) : '');
    for (var n = 0; n < 7; n++) {
      var d = addDays(sw.ini, n), k = dayKey(d);
      var evs = onDay(idx.de(k), k), r = rotuloDia(d, now), tp = tempoHtml(tempo.de(k));
      html += (sw.o === 0 || r === 'Hoje' || r === 'Amanhã' ? cabecaDia(d, now, false, tom(evs), tp) :
        '<h3 class="tdh' + tom(evs) + '">' + tp + DIAS_CURTOS[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()] +
        (d.getFullYear() !== now.getFullYear() ? ' de ' + d.getFullYear() : '') + '</h3>') + cartoes(evs, k, now, 'Livre');
    }
    return telVista('a', now, html, tempoHtml(tempo.de(dayKey(now))));
  }

  // Mês: compact grid with dots, the selected day (dia: 'YYYY-MM-DD'; default today when shown,
  // else the 1st of the month) listed below.
  function telM(feed, now, offset, dia) {
    var idx = indice(eventos(feed)), hoje = dayKey(now), gm = grelhaMes(now, offset), w, g, d, k;
    var primeiro = dayKey(gm.seg), ultimo = dayKey(addDays(gm.seg, gm.semanas * 7 - 1));
    var dentro = function (x) { return typeof x === 'string' && x >= primeiro && x <= ultimo && /^\d{4}-\d\d-\d\d$/.test(x); };
    var sel = dentro(dia) ? dia : dentro(hoje) ? hoje :
      gm.mes >= 0 ? dayKey(new Date(gm.seg.getFullYear(), gm.seg.getMonth() + (gm.seg.getDate() === 1 ? 0 : 1), 1)) : primeiro;
    var html = controlosMes(gm) + '<div class="tmh">';
    var INICIAIS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
    for (g = 0; g < 7; g++) html += '<div>' + INICIAIS[g] + '</div>';
    html += '</div><div class="tgrid">';
    for (w = 0; w < gm.semanas; w++) {
      html += '<div class="twk">';
      for (g = 0; g < 7; g++) {
        d = addDays(gm.seg, w * 7 + g);
        k = dayKey(d);
        var evs = onDay(idx.de(k), k), pontos = '', vis = cap(evs, evs.length > 4 ? 3 : 4, proprio).shown;
        for (var i = 0; i < vis.length; i++) {
          pontos += '<i class="' + personClass(vis[i].pessoa) + (prioritario(vis[i]) ? ' prio' : '') + '"></i>';
        }
        if (evs.length > 4) pontos += '<i class="dmais">+</i>';
        html += '<button type="button" class="tcel' + (gm.mes >= 0 && d.getMonth() !== gm.mes ? ' fora' : '') +
          (k < hoje ? ' past' : k === hoje ? ' today' : '') + (k === sel ? ' sel' : '') + tom(evs) + '" data-dia="' + k + '"><b>' +
          d.getDate() + '</b><span class="dots">' + pontos + '</span></button>';
      }
      html += '</div>';
    }
    var ds = parseDay(sel);
    html += '</div>' + cabecaDia(ds, now, true) + cartoes(onDay(idx.de(sel), sel), sel, now, 'Livre');
    return telVista('m', now, html);
  }

  // Próximo: Hoje, Amanhã, then the next 2 weeks grouped by day (same items as the TV panel).
  function telB(feed, now) {
    var idx = indice(eventos(feed)), tempo = indiceTempo(feed), k0 = dayKey(now), d1 = addDays(now, 1), k1 = dayKey(d1);
    var html = cabecaDia(now, now, false, '', tempoHtml(tempo.de(k0))) + cartoes(onDay(idx.de(k0), k0), k0, now, 'Sem eventos hoje') +
      cabecaDia(d1, now, false, '', tempoHtml(tempo.de(k1))) + cartoes(onDay(idx.de(k1), k1), k1, now, 'Sem eventos amanhã') +
      '<h2 class="tsec">Próximas 2 semanas</h2>';
    var items = itensProximos(idx, now);
    if (!items.length) html += '<div class="livre">Nada marcado</div>';
    for (var i = 0; i < items.length && i < MAX_TEL; i++) {
      if (!i || items[i - 1].k !== items[i].k) html += '<h4 class="tdl">' + tempoHtml(tempo.de(items[i].k)) + rotuloDia(items[i].d, now) + '</h4>';
      html += cartao(items[i].e, items[i].k, now);
    }
    if (items.length > MAX_TEL) html += '<div class="mais">+' + (items.length - MAX_TEL) + '</div>';
    return telVista('b', now, html, tempoHtml(tempo.de(k0)));
  }

  // Pessoas: a selector of the people (Core.PESSOAS order) and the selected one's events.
  function telC(feed, now, pessoa) {
    var p, nome = Core.PESSOAS[0].nome;
    for (p = 0; p < Core.PESSOAS.length; p++) if (Core.PESSOAS[p].nome === pessoa) nome = pessoa;
    var html = '<div class="tps">';
    for (p = 0; p < Core.PESSOAS.length; p++) {
      var n = Core.PESSOAS[p].nome, pc = personClass(n);
      html += '<button type="button" id="t' + pc + '" class="tpb ' + pc + (n === nome ? ' on' : '') +
        '" data-pessoa="' + escape(n) + '">' + escape(n) + '</button>';
    }
    html += '</div>';
    var items = itensPessoas(feed, now)[personClass(nome)] || [];
    if (!items.length) html += '<div class="livre">Nada marcado</div>';
    for (var i = 0; i < items.length && i < MAX_TEL; i++) {
      if (!i || items[i - 1].k !== items[i].k) html += '<h4 class="tdl">' + rotuloDia(items[i].d, now) + '</h4>';
      html += cartao(items[i].e, items[i].k, now);
    }
    if (items.length > MAX_TEL) html += '<div class="mais">+' + (items.length - MAX_TEL) + '</div>';
    return telVista('c', now, html);
  }

  Ecra.LIMITES_MES = LIMITES_MES;
  Ecra.LIMITES_SEMANA = LIMITES_SEMANA;
  Ecra.renderA = renderA;
  Ecra.renderM = renderM;
  Ecra.renderB = renderB;
  Ecra.renderC = renderC;
  Ecra.alertas = alertas;
  Ecra.aSeguir = aSeguir;
  Ecra.tomDoDia = tomDoDia;
  Ecra.tempoIcone = tempoIcone;
  Ecra.empacotar = empacotar;
  Ecra.escape = escape;
  Ecra.telA = telA;
  Ecra.telM = telM;
  Ecra.telB = telB;
  Ecra.telC = telC;
})();
