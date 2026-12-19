var Ecra = Ecra || {};

(function () {
  var DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
    'setembro', 'outubro', 'novembro', 'dezembro'];
  var MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var FLAGS = { teste: 'TESTE', consulta: 'CONSULTA' };
  // Visible items per day column (A), panel (B), person column (C), alert strip / footer line pair.
  var MAX_DIA = 6, MAX_COLUNA = 7, MAX_FAIXA = 6;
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

  // Events covering day k: all-day (and ones carried over from earlier days) first, then by time.
  function onDay(list, k) {
    var allDay = [], timed = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!overlaps(e, k, k)) continue;
      if (e.diaInteiro || startDay(e) < k) allDay.push(e); else timed.push(e);
    }
    return sorted(allDay).concat(sorted(timed));
  }

  function hora(e) {
    if (e.diaInteiro || String(e.inicio).length <= 10) return '';
    var s = String(e.inicio).slice(11, 16);
    var f = e.fim ? String(e.fim) : '';
    if (f.length > 10 && f !== e.inicio) s += '–' + f.slice(11, 16);
    return s;
  }

  function dataCurta(k, hoje) {
    if (k <= dayKey(hoje)) return 'Hoje';
    if (k === dayKey(addDays(hoje, 1))) return 'Amanhã';
    var d = parseDay(k);
    return d.getDate() + ' ' + MESES_CURTOS[d.getMonth()];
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

  function flagOf(e) { return Object.prototype.hasOwnProperty.call(FLAGS, e.tipo) ? FLAGS[e.tipo] : ''; }
  function prioritario(e) { return !!flagOf(e); }
  function quem(e) { return e.pessoa ? ' (' + escape(e.pessoa) + ')' : ''; }

  // Keep at most max items, never dropping a teste/consulta for a routine one; order kept.
  // eOf maps an item to its FeedEvent. Returns {shown, resto}.
  function cap(items, max, eOf) {
    if (items.length <= max) return { shown: items, resto: 0 };
    var nPri = 0, i;
    for (i = 0; i < items.length; i++) if (prioritario(eOf(items[i]))) nPri++;
    var livres = Math.max(0, max - nPri), pri = 0, outros = 0, shown = [];
    for (i = 0; i < items.length; i++) {
      if (prioritario(eOf(items[i]))) {
        if (pri < max) { shown.push(items[i]); pri++; }
      } else if (outros < livres) {
        shown.push(items[i]); outros++;
      }
    }
    return { shown: shown, resto: items.length - shown.length };
  }
  function proprio(e) { return e; }
  function maisHtml(n) { return n ? '<div class="mais">+' + n + '</div>' : ''; }

  // One event card. opts: {prefix, semHora, semLocal}.
  function evHtml(e, opts) {
    opts = opts || {};
    var flag = flagOf(e);
    var html = '<div class="ev ' + personClass(e.pessoa) + (flag ? ' big' : '') + '">';
    if (flag) html += '<span class="flag">' + flag + '</span>';
    html += '<span class="ev-t">' + escape(opts.prefix) + escape(e.titulo) + '</span>';
    var info = [];
    var h = opts.semHora ? '' : hora(e);
    if (h) info.push(h);
    if (e.local && !opts.semLocal) info.push(escape(e.local));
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

  function topo(now) {
    var data = DIAS[now.getDay()] + ', ' + now.getDate() + ' de ' + MESES[now.getMonth()];
    return '<div class="top"><div class="when"><span class="clock">' + pad(now.getHours()) + ':' +
      pad(now.getMinutes()) + '</span> <span class="date">' + data + '</span></div>' + legenda() + '</div>';
  }

  function vista(nome, now, corpo) {
    return '<div class="vista vista-' + nome + '">' + topo(now) + corpo + '</div>';
  }

  function renderA(feed, now) {
    var list = eventos(feed), hoje = dayKey(now);
    var seg = addDays(now, -((now.getDay() + 6) % 7));
    var html = '<div class="week">';
    for (var i = 0; i < 7; i++) {
      var d = addDays(seg, i), k = dayKey(d), isHoje = k === hoje;
      html += '<div class="day' + (isHoje ? ' today' : '') + '"><h4>' + DIAS_CURTOS[d.getDay()] + ' ' +
        d.getDate() + (isHoje ? ' · hoje' : '') + '</h4>';
      var evs = onDay(list, k), c = cap(evs, MAX_DIA, proprio);
      if (!evs.length) html += vazio('Sem eventos');
      for (var j = 0; j < c.shown.length; j++) html += evHtml(c.shown[j]);
      html += maisHtml(c.resto) + '</div>';
    }
    html += '</div><div class="strip"><b>⚠ Próximos</b><div class="strip-in">';
    var al = cap(alertas(feed, now), MAX_FAIXA, proprio);
    if (!al.shown.length) html += '<span class="nada">Sem testes nem consultas</span>';
    for (var a = 0; a < al.shown.length; a++) {
      var e = al.shown[a];
      html += '<span class="alerta ' + personClass(e.pessoa) + '">' + dataCurta(startDay(e), now) + ': ' +
        escape(e.titulo) + quem(e) + '</span>';
    }
    return vista('a', now, html + '</div>' + maisHtml(al.resto) + '</div>');
  }

  function panel(cls, titulo, corpo) {
    return '<div class="panel' + (cls ? ' ' + cls : '') + '"><h3>' + titulo + '</h3>' + corpo + '</div>';
  }

  function lista(evs, vazioTexto, opts) {
    if (!evs.length) return vazio(vazioTexto);
    var c = cap(evs, MAX_COLUNA, proprio), html = '';
    for (var i = 0; i < c.shown.length; i++) {
      var o = opts ? opts(c.shown[i]) : null;
      html += evHtml(c.shown[i], o);
    }
    return html + maisHtml(c.resto);
  }

  function renderB(feed, now) {
    var list = eventos(feed);
    var hoje = onDay(list, dayKey(now)), amanha = onDay(list, dayKey(addDays(now, 1)));
    var up = lista(alertas(feed, now), 'Sem testes nem consultas', function (e) {
      return { prefix: dataCurta(startDay(e), now) + ' · ', semLocal: true };
    });
    var html = '<div class="cols">' +
      panel('', 'Hoje', lista(hoje, 'Sem eventos hoje')) +
      panel('', 'Amanhã', lista(amanha, 'Sem eventos amanhã')) +
      panel('up', 'Próximas 2 semanas', up) +
      '</div>';
    return vista('b', now, html);
  }

  function renderC(feed, now) {
    var list = eventos(feed), hoje = dayKey(now), amanha = dayKey(addDays(now, 1));
    var todayEvs = onDay(list, hoje), al = alertas(feed, now);
    var html = '<div class="people">';
    for (var p = 0; p < Core.PESSOAS.length; p++) {
      var nome = Core.PESSOAS[p].nome, cls = personClass(nome), items = [], nHoje = 0, mine = '';
      for (var i = 0; i < todayEvs.length; i++) {
        if (personClass(todayEvs[i].pessoa) === cls) { items.push({ e: todayEvs[i] }); nHoje++; }
      }
      for (var j = 0; j < al.length; j++) {
        if (personClass(al[j].pessoa) === cls && startDay(al[j]) === amanha) {
          items.push({ e: al[j], opts: { prefix: 'Amanhã: ' } });
        }
      }
      if (!nHoje) mine = vazio('Sem eventos hoje');
      var c = cap(items, MAX_COLUNA, function (it) { return it.e; });
      for (var s = 0; s < c.shown.length; s++) mine += evHtml(c.shown[s].e, c.shown[s].opts);
      html += '<div class="person ' + cls + '"><h3>' + escape(nome) + '</h3>' + mine + maisHtml(c.resto) + '</div>';
    }
    html += '</div>';

    // Footer: the next 6 days (school routine left out; multi-day events once), then later
    // tests/consultas; capped so it fits two lines, with "+N" for the rest.
    var entradas = [], primeiro = dayKey(addDays(now, 1)), ultimo = dayKey(addDays(now, 6));
    for (var n = 1; n <= 6; n++) {
      var d = addDays(now, n), k = dayKey(d), evs = onDay(list, k);
      for (var m = 0; m < evs.length; m++) {
        var desde = startDay(evs[m]) > primeiro ? startDay(evs[m]) : primeiro;
        if (evs[m].tipo !== 'escola' && desde === k) {
          entradas.push({ e: evs[m], quando: DIAS_CURTOS[d.getDay()] + ' ' + d.getDate() });
        }
      }
    }
    for (var q = 0; q < al.length; q++) {
      if (startDay(al[q]) > ultimo) entradas.push({ e: al[q], quando: dataCurta(startDay(al[q]), now) });
    }
    var f = cap(entradas, MAX_FAIXA, function (it) { return it.e; }), partes = [];
    for (var t = 0; t < f.shown.length; t++) {
      partes.push('<span class="item"><b>' + f.shown[t].quando + ':</b> ' + escape(f.shown[t].e.titulo) +
        quem(f.shown[t].e) + '</span>');
    }
    html += '<div class="ftr"><div class="ftr-in">' +
      (partes.length ? partes.join('') : '<span class="nada">Nada marcado nos próximos dias</span>') +
      '</div>' + maisHtml(f.resto) + '</div>';
    return vista('c', now, html);
  }

  Ecra.renderA = renderA;
  Ecra.renderB = renderB;
  Ecra.renderC = renderC;
  Ecra.alertas = alertas;
  Ecra.escape = escape;
})();
