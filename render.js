var Ecra = Ecra || {};

(function () {
  var DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
    'setembro', 'outubro', 'novembro', 'dezembro'];
  var MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var FLAGS = { teste: 'TESTE', consulta: 'CONSULTA' };
  // Visible items per B Hoje/Amanhã panel, A all-day row, M day cell, B next-2-weeks panel.
  var MAX_COLUNA = 7, MAX_DIA_INTEIRO = 2, MAX_MES = 3;
  // B "Próximas 2 semanas" height budget in chip rows, worst case one chip per row: day group 0.4,
  // "+N" 0.9 (measured at 16:9 and 16:10).
  var ORCAMENTO_B = 15, PD_CUSTO = 0.4, MAIS_B_CUSTO = 0.9;
  // C column height budget, in one-line cards (measured at 16:9 and 16:10; see styles.css .vista-c).
  var ORCAMENTO_C = 13.5, DL_CUSTO = 0.6, MAIS_CUSTO = 0.8, MAX_DIAS_C = 60;
  // A time grid: default hours, minimum drawn duration, default duration, overlap lanes.
  var H_INI = 8, H_FIM = 21, MIN_VISIVEL = 45, DURACAO = 60, LANES = 3, LANE_PCT = 24;
  // A block shorter than this share of the hour span has room for ~1 line: no wrapping ("curto").
  var CURTO = 0.095;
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

  // cap() for day-grouped lists ({e, k, …} in day order): the most items whose height fits the
  // budget, counting 1 per item, porDia per day shown and porMais for the "+N".
  function capOrcamento(items, orcamento, porDia, porMais) {
    var c = { shown: items, resto: 0 };
    for (var max = items.length; max >= 0; max--) {
      c = cap(items, max, function (it) { return it.e; });
      var dias = 0;
      for (var i = 0; i < c.shown.length; i++) if (!i || c.shown[i - 1].k !== c.shown[i].k) dias++;
      if (c.shown.length + dias * porDia + (c.resto ? porMais : 0) <= orcamento) break;
    }
    return c;
  }
  function maisHtml(n) { return n ? '<div class="mais">+' + n + '</div>' : ''; }

  // One B card: title, then "HH:MM[–HH:MM] · local".
  function evHtml(e) {
    var flag = flagOf(e);
    var html = '<div class="ev ' + personClass(e.pessoa) + (flag ? ' big' : '') + '">';
    if (flag) html += '<span class="flag">' + flag + '</span>';
    html += '<span class="ev-t">' + escape(e.titulo) + '</span>';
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

  function vista(nome, now, corpo) {
    return '<div class="vista vista-' + nome + '">' + topo(now) + corpo + '</div>';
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
  function blocosDia(list, k) {
    var out = [], i;
    for (i = 0; i < list.length; i++) {
      var e = list[i];
      if (!isTimed(e) || longo(e) || startDay(e) !== k) continue;
      var a = minutos(e.inicio), f = e.fim ? String(e.fim) : '', b = a + DURACAO;
      if (f.length > 10 && f.slice(0, 10) > k) b = 1440;
      else if (f.length > 10 && f.slice(0, 10) === k && minutos(f) >= a) b = minutos(f);
      b = Math.min(b, 1440);
      var vis = Math.max(b - a, MIN_VISIVEL), va = Math.min(a, 1440 - vis);
      out.push({ e: e, a: a, b: b, va: va, vb: va + vis, i: i });
    }
    out.sort(function (x, y) { return x.a - y.a || y.b - x.b || x.i - y.i; });
    return out;
  }

  // Google-style lanes: first lane free at the block's start, at most LANES (the last one shared).
  // A later block covers everything right of its left edge, so one starting < MIN_VISIVEL after an
  // earlier overlapping block hides that block's title: it counts it (and what that one hid) as "+N".
  function lanes(bl) {
    var fim = [];
    for (var i = 0; i < bl.length; i++) {
      var x = bl[i], l = 0;
      while (l < LANES - 1 && fim[l] !== undefined && fim[l] > x.va) l++;
      x.lane = l;
      x.tapa = 0;
      for (var j = 0; j < i; j++) {
        var y = bl[j];
        if (!y.tapado && y.vb > x.va && x.va - y.va < MIN_VISIVEL) { x.tapa += 1 + y.tapa; y.tapado = true; }
      }
      fim[l] = Math.max(fim[l] || 0, x.vb);
    }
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
    return sorted(out);
  }

  function renderA(feed, now) {
    var list = eventos(feed), hoje = dayKey(now), dias = [], i, j, k;
    var ini = H_INI * 60, fim = H_FIM * 60;
    for (i = 0; i < 7; i++) {
      k = dayKey(addDays(now, i));
      var bl = blocosDia(list, k);
      for (j = 0; j < bl.length; j++) { ini = Math.min(ini, bl[j].va); fim = Math.max(fim, bl[j].vb); }
      dias.push({ d: addDays(now, i), k: k, bl: bl });
    }
    var h0 = Math.max(0, Math.floor(ini / 60)), h1 = Math.min(24, Math.ceil(fim / 60)), span = (h1 - h0) * 60;

    var hd = '<div class="g-hd"><div class="gut"></div>', ad = '<div class="g-ad"><div class="gut"></div>';
    var corpo = '<div class="g-body"><div class="gut">', linhas = '';
    for (j = h0; j <= h1; j++) {
      corpo += '<span style="top:' + pct((j - h0) * 60, span) + '">' + pad(j) + ':00</span>';
      linhas += '<div class="hl" style="top:' + pct((j - h0) * 60, span) + '"></div>';
    }
    corpo += '</div>';
    for (i = 0; i < 7; i++) {
      var dia = dias[i], cls = i === 0 ? ' today' : '';
      hd += '<div class="dh' + cls + '">' + (i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : DIAS_CURTOS[dia.d.getDay()]) +
        ' <b>' + dia.d.getDate() + '</b></div>';
      var c = cap(diaInteiro(list, dia.k), MAX_DIA_INTEIRO, proprio);
      ad += '<div class="adc">';
      for (j = 0; j < c.shown.length; j++) {
        var e = c.shown[j];
        ad += '<div class="ad ' + personClass(e.pessoa) + '">' + flagHtml(e) + escape(e.titulo) + '</div>';
      }
      ad += maisHtml(c.resto) + '</div>';
      corpo += '<div class="dc' + cls + '">' + linhas;
      lanes(dia.bl);
      for (j = 0; j < dia.bl.length; j++) {
        var x = dia.bl[j], passado = dia.k === hoje && x.b <= now.getHours() * 60 + now.getMinutes();
        corpo += '<div class="blk ' + personClass(x.e.pessoa) + ((x.vb - x.va) / span < CURTO ? ' curto' : '') +
          (prioritario(x.e) ? ' prio' : '') + (passado ? ' past' : '') + '" style="top:' +
          pct(x.va - h0 * 60, span) + ';height:' + pct(x.vb - x.va, span) + ';left:' + x.lane * LANE_PCT +
          '%;z-index:' + (j + 2) + '">' + (x.tapa ? '<span class="mais">+' + x.tapa + '</span>' : '') + flagHtml(x.e) +
          '<span class="h">' + hhmm(x.a) + '</span> <b>' + escape(x.e.titulo) + '</b></div>';
      }
      var agora = now.getHours() * 60 + now.getMinutes();
      if (i === 0 && agora >= h0 * 60 && agora <= h1 * 60) {
        corpo += '<div class="nowl" style="top:' + pct(agora - h0 * 60, span) + '"></div>';
      }
      corpo += '</div>';
    }
    return vista('a', now, '<div class="grid">' + hd + '</div>' + ad + '</div>' + corpo + '</div></div>');
  }

  function renderM(feed, now) {
    var list = eventos(feed), hoje = dayKey(now), seg = addDays(now, -((now.getDay() + 6) % 7));
    var html = '<div class="mh">';
    for (var s = 1; s <= 7; s++) html += '<div>' + DIAS_CURTOS[s % 7] + '</div>';
    html += '</div><div class="month">';
    for (var w = 0; w < 5; w++) {
      html += '<div class="wk">';
      for (var g = 0; g < 7; g++) {
        var d = addDays(seg, w * 7 + g), k = dayKey(d), evs = onDay(list, k);
        var c = evs.length > MAX_MES ? cap(evs, MAX_MES - 1, proprio) : { shown: evs, resto: 0 };
        html += '<div class="cell' + (k < hoje ? ' past' : k === hoje ? ' today' : '') + '"><div class="n"><b>' +
          d.getDate() + '</b>' + (d.getDate() === 1 ? ' ' + MESES_CURTOS[d.getMonth()] : '') + '</div>';
        for (var i = 0; i < c.shown.length; i++) {
          var e = c.shown[i];
          html += '<div class="mc ' + personClass(e.pessoa) + (prioritario(e) ? ' prio' : '') + '">' +
            (isTimed(e) && startDay(e) === k ? '<span class="h">' + escape(String(e.inicio).slice(11, 16)) + '</span> ' : '') +
            escape(e.titulo) + '</div>';
        }
        html += (c.resto ? '<div class="more">+' + c.resto + ' mais</div>' : '') + '</div>';
      }
      html += '</div>';
    }
    return vista('m', now, html + '</div>');
  }

  function panel(cls, titulo, corpo) {
    return '<div class="panel' + (cls ? ' ' + cls : '') + '"><h3>' + titulo + '</h3>' + corpo + '</div>';
  }

  function lista(evs, vazioTexto) {
    if (!evs.length) return vazio(vazioTexto);
    var c = cap(evs, MAX_COLUNA, proprio), html = '';
    for (var i = 0; i < c.shown.length; i++) html += evHtml(c.shown[i]);
    return html + maisHtml(c.resto);
  }

  // B's third panel: every event from today+2 to today+14 (a multi-day one once, on its first day
  // in range), one .pd group per day: label + one-line chips "HH:MM título".
  function proximos(list, now) {
    var de = dayKey(addDays(now, 2)), items = [], n, i;
    for (n = 2; n <= 14; n++) {
      var d = addDays(now, n), k = dayKey(d), evs = onDay(list, k);
      for (i = 0; i < evs.length; i++) {
        var desde = startDay(evs[i]) > de ? startDay(evs[i]) : de;
        if (desde === k) items.push({ e: evs[i], k: k, d: d });
      }
    }
    if (!items.length) return vazio('Nada marcado');
    var c = capOrcamento(items, ORCAMENTO_B, PD_CUSTO, MAIS_B_CUSTO), html = '';
    for (i = 0; i < c.shown.length; i++) {
      var it = c.shown[i], e = it.e;
      if (!i || c.shown[i - 1].k !== it.k) {
        if (i) html += '</div></div>';
        html += '<div class="pd"><div class="pd-l">' + DIAS_CURTOS[it.d.getDay()] + ' ' + it.d.getDate() +
          (it.d.getMonth() !== now.getMonth() ? ' ' + MESES_CURTOS[it.d.getMonth()] : '') + '</div><div class="pd-e">';
      }
      html += '<div class="ev ' + personClass(e.pessoa) + (flagOf(e) ? ' big' : '') + ' ch">' + flagHtml(e) +
        '<span class="ev-t">' + (isTimed(e) && startDay(e) === it.k ? '<span class="h">' +
        escape(String(e.inicio).slice(11, 16)) + '</span> ' : '') + '<b>' + escape(e.titulo) + '</b></span></div>';
    }
    return html + '</div></div>' + maisHtml(c.resto);
  }

  function renderB(feed, now) {
    var list = eventos(feed);
    var hoje = onDay(list, dayKey(now)), amanha = onDay(list, dayKey(addDays(now, 1)));
    var up = proximos(list, now);
    var html = '<div class="cols">' +
      panel('', 'Hoje', lista(hoje, 'Sem eventos hoje')) +
      panel('', 'Amanhã', lista(amanha, 'Sem eventos amanhã')) +
      panel('up', 'Próximas 2 semanas', up) +
      '</div>';
    return vista('b', now, html);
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
  function renderC(feed, now) {
    var list = eventos(feed), hoje = dayKey(now), ultimo = hoje, porPessoa = {}, i, n;
    for (i = 0; i < list.length; i++) if (list[i].tipo !== 'escola' && endDay(list[i]) > ultimo) ultimo = endDay(list[i]);
    for (n = 0; n <= MAX_DIAS_C; n++) {
      var d = addDays(now, n), k = dayKey(d);
      if (k > ultimo) break;
      var evs = onDay(list, k);
      for (i = 0; i < evs.length; i++) {
        var e = evs[i], desde = startDay(e) > hoje ? startDay(e) : hoje;
        if (e.tipo === 'escola' || desde !== k) continue;
        var cls = personClass(e.pessoa);
        (porPessoa[cls] = porPessoa[cls] || []).push({ e: e, k: k, d: d });
      }
    }
    var html = '<div class="people">';
    for (var p = 0; p < Core.PESSOAS.length; p++) {
      var nome = Core.PESSOAS[p].nome, pc = personClass(nome), items = porPessoa[pc] || [], mine = '';
      var c = capOrcamento(items, ORCAMENTO_C, DL_CUSTO, MAIS_CUSTO);
      for (i = 0; i < c.shown.length; i++) {
        var it = c.shown[i], ev = it.e, flag = flagOf(ev);
        var h = isTimed(ev) && startDay(ev) === it.k ? hora(ev) : '';
        if (!i || c.shown[i - 1].k !== it.k) mine += '<div class="dl">' + rotuloDia(it.d, now) + '</div>';
        mine += '<div class="ev ' + personClass(ev.pessoa) + (flag ? ' big' : '') + '">' + flagHtml(ev) +
          '<span class="ev-t">' + (h ? '<span class="h">' + escape(h) + '</span> ' : '') + escape(ev.titulo) +
          '</span></div>';
      }
      if (!items.length) mine = vazio('Nada marcado');
      html += '<div class="person ' + pc + '"><h3>' + escape(nome) + '</h3>' + mine + maisHtml(c.resto) + '</div>';
    }
    return vista('c', now, html + '</div>');
  }

  Ecra.renderA = renderA;
  Ecra.renderM = renderM;
  Ecra.renderB = renderB;
  Ecra.renderC = renderC;
  Ecra.alertas = alertas;
  Ecra.escape = escape;
})();
