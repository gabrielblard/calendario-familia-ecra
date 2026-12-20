// Core: people/colours, event tipos and date rules shared by Apps Script and the TV page.
// Must stay old-browser-safe (ES5 only). See CLAUDE.md.
var Core = Core || {};

(function () {
  var TESTE_WORDS = ['teste', 'ficha', 'exame', 'prova'];
  var CONSULTA_WORDS = ['consulta', 'medic', 'dentista', 'pediatra', 'analises', 'fisiatr', 'fisioterap',
    'tratamento', 'vacina', 'hospital', 'clinica', 'cuf'];
  var DAY_MS = 24 * 60 * 60 * 1000;
  var ROLLOVER_DAYS = 60;

  var ACCENTS = [
    [/[áàâãä]/g, 'a'], [/[éèêë]/g, 'e'], [/[íìîï]/g, 'i'],
    [/[óòôõö]/g, 'o'], [/[úùûü]/g, 'u'], [/ç/g, 'c'], [/ñ/g, 'n']
  ];

  function fold(s) {
    s = String(s == null ? '' : s).toLowerCase();
    if (typeof s.normalize === 'function') return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (var i = 0; i < ACCENTS.length; i++) s = s.replace(ACCENTS[i][0], ACCENTS[i][1]);
    return s;
  }

  // keyword must start a word: "prova" matches "Prova", not "aprovação"
  function hasWordStart(text, words) {
    for (var i = 0; i < words.length; i++) {
      if (new RegExp('(^|[^a-z0-9])' + words[i]).test(text)) return true;
    }
    return false;
  }

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  Core.PESSOAS = [
    { nome: 'Luís', cor: '#2f6fd6', calendario: 'Luís' },
    { nome: 'Júlia', cor: '#e08a12', calendario: 'Júlia' },
    { nome: 'Beatriz', cor: '#c2408a', calendario: 'Beatriz' },
    { nome: 'Família', cor: '#3d9a6a', calendario: 'Família' }
  ];

  Core.TIPOS = ['teste', 'consulta', 'atividade', 'escola', 'evento'];

  Core.classifyType = function (titulo) {
    var t = fold(titulo);
    if (hasWordStart(t, TESTE_WORDS)) return 'teste';
    if (hasWordStart(t, CONSULTA_WORDS)) return 'consulta';
    return 'evento';
  };

  Core.formatTipo = function (tipo) {
    return 'tipo: ' + tipo;
  };

  Core.parseTipo = function (descricao) {
    var lines = String(descricao == null ? '' : descricao).split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var m = /^\s*tipo:\s*(\S+)\s*$/i.exec(lines[i]);
      if (m) {
        var tipo = m[1].toLowerCase();
        if (Core.TIPOS.indexOf(tipo) !== -1) return tipo;
      }
    }
    return null;
  };

  // Day/month without a year -> date in ref's year, unless that is more than 60 days
  // before ref (local calendar days), then next year.
  Core.resolveDayMonth = function (dd, mm, ref) {
    var year = ref.getFullYear();
    var refDay = new Date(year, ref.getMonth(), ref.getDate());
    var cand = new Date(year, mm - 1, dd);
    if (Math.round((refDay - cand) / DAY_MS) > ROLLOVER_DAYS) {
      year += 1;
      cand = new Date(year, mm - 1, dd);
    }
    return cand.getFullYear() + '-' + pad(cand.getMonth() + 1) + '-' + pad(cand.getDate());
  };
})();
