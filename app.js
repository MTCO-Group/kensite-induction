/* Kensite Induction app.
   All wording lives in content/: induction.json (settings and screen wording),
   slides/*.json (one per section) and quizzes/*.json (one per section).
   Progress is kept in this browser's localStorage only. Nothing is sent anywhere. */
(function () {
  'use strict';

  var CONTENT = 'content/';
  var cfg = null;          // induction.json
  var T = null;            // cfg.text
  var sections = [];       // [{id, index, title, slides, quiz, coraPractical}]
  var state = null;        // saved progress
  var storageOk = true;
  var app = document.getElementById('app');
  var topbar = document.getElementById('topbar');

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fill(str, vars) {
    return String(str).replace(/\{(\w+)\}/g, function (m, k) { return vars && k in vars ? vars[k] : m; });
  }
  function t(path, vars) {
    var parts = path.split('.'), v = T;
    for (var i = 0; i < parts.length; i++) v = v ? v[parts[i]] : undefined;
    if (v == null) { console.warn('Missing wording in induction.json: text.' + path); return ''; }
    return fill(v, vars);
  }
  function te(path, vars) { return esc(t(path, vars)); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function percent(score, total) { return Math.round((score / total) * 100); }
  function fmtTime(mins) {
    var h = Math.floor(mins / 60), m = mins % 60;
    if (!h) return t('general.timeMinutes', { m: m });
    if (!m) return h === 1 ? t('general.timeOneHour') : t('general.timeHours', { h: h });
    return h === 1 ? t('general.timeOneHourMinutes', { m: m }) : t('general.timeHoursMinutes', { h: h, m: m });
  }
  /* How far through a section someone is: slides seen, the Cora practical, and quiz questions answered. */
  function sectionPercent(s) {
    var p = state.sections[s.id] || {};
    if (p.passed) return 100;
    var n = s.slides.length, q = s.quiz.questions.length;
    var total = n + (s.coraPractical ? 1 : 0) + q;
    var done = (p.slidesDone ? n : Math.max((p.lastSlide || 0) - 1, 0)) +
      (s.coraPractical && p.coraDone ? 1 : 0) + (p.quiz ? p.quiz.i : 0);
    return Math.round(done / total * 100);
  }
  function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

  /* ---------- storage ---------- */
  function blankState() { return { details: null, sections: {}, completedDate: null }; }
  function load() {
    try {
      var raw = localStorage.getItem(cfg.settings.storageKey);
      state = raw ? JSON.parse(raw) : blankState();
      if (!state.sections) state.sections = {};
    } catch (e) { state = blankState(); storageOk = false; }
  }
  function save() {
    try { localStorage.setItem(cfg.settings.storageKey, JSON.stringify(state)); storageOk = true; }
    catch (e) { storageOk = false; }
  }
  function sec(id) {
    if (!state.sections[id]) state.sections[id] = { attempts: [] };
    return state.sections[id];
  }

  /* ---------- section status ---------- */
  function byId(id) { for (var i = 0; i < sections.length; i++) if (sections[i].id === id) return sections[i]; return null; }
  function isPassed(s) { var p = state.sections[s.id]; return !!(p && p.passed); }
  function isUnlocked(s) { return s.index === 0 || isPassed(sections[s.index - 1]); }
  function passedCount() { return sections.filter(isPassed).length; }
  function allPassed() { return passedCount() === sections.length; }

  /* ---------- content loading ---------- */
  function getJSON(file) {
    return fetch(CONTENT + file, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(file + ' could not be loaded (' + r.status + ')');
      return r.text();
    }).then(function (txt) {
      try { return JSON.parse(txt); }
      catch (e) { throw new Error(file + ' has a mistake in it: ' + e.message); }
    });
  }
  function boot() {
    getJSON('induction.json').then(function (c) {
      cfg = c; T = c.text;
      return Promise.all(c.sections.map(function (s, i) {
        return Promise.all([getJSON(s.slides), getJSON(s.quiz)]).then(function (r) {
          return { id: s.id, index: i, title: r[0].section, slides: r[0].slides, quiz: r[1], coraPractical: !!s.coraPractical, minutes: s.minutes || 0 };
        });
      }));
    }).then(function (list) {
      sections = list;
      load();
      window.addEventListener('hashchange', render);
      document.addEventListener('keydown', onKey);
      render();
    }).catch(function (e) {
      console.error(e);
      app.innerHTML = '<div class="page narrow"><div class="panel"><p>' +
        esc(T ? t('general.loadError') : 'Sorry, the induction did not load. Please refresh the page.') +
        '</p><p class="small-print">' + esc(e.message) + '</p></div></div>';
    });
  }

  /* ---------- top bar ---------- */
  function renderTopbar() {
    topbar.hidden = false;
    var name = state.details ? state.details.name : '';
    topbar.innerHTML =
      '<a class="brand" href="#/home"><img src="assets/kensite-logo.jpg" alt="' + te('general.logoAlt') + '"><span>' +
      esc(t('general.appName').replace(/^Kensite\s+/, '')) + '</span></a>' +
      '<div class="topbar-right"><a class="btn outline" href="#/help">' + te('general.askCora') + '</a>' +
      (name ? '<div class="who">' + esc(name) + '</div>' : '') + '</div>';
  }

  /* ---------- router ---------- */
  function render() {
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var route = parts[0] || '';
    if (!state.details && route !== 'details' && route !== 'help') { go('#/details'); return; }
    renderTopbar();
    var html;
    switch (route) {
      case 'details': html = viewDetails(); break;
      case 'help': html = viewHelp(); break;
      case 'slides': html = viewSlides(parts[1], parseInt(parts[2], 10) || 1); break;
      case 'quiz': html = viewQuiz(parts[1]); break;
      case 'result': html = viewResult(parts[1]); break;
      case 'cora': html = viewCora(parts[1]); break;
      case 'complete': html = viewComplete(); break;
      case 'home': html = viewHome(); break;
      default: go('#/home'); return;
    }
    if (html == null) return; // view redirected
    var warn = storageOk ? '' : '<div class="page narrow" style="padding-bottom:0"><div class="notice">' + te('general.storageWarning') + '</div></div>';
    app.innerHTML = warn + html;
    window.scrollTo(0, 0);
    app.focus({ preventScroll: true });
    if (afterRender) { var f = afterRender; afterRender = null; f(); }
  }
  var afterRender = null;

  /* ---------- details ---------- */
  function viewDetails() {
    var d = state.details || {};
    var editing = !!state.details;
    document.title = t('details.title') + ' | ' + t('general.appName');
    afterRender = function () {
      document.getElementById('details-form').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = ev.target;
        var v = {
          name: f.name.value.trim(), jobTitle: f.jobTitle.value.trim(),
          startDate: f.startDate.value, lineManager: f.lineManager.value.trim()
        };
        if (!v.name || !v.jobTitle || !v.startDate || !v.lineManager) {
          var err = document.getElementById('details-error');
          err.hidden = false; err.focus();
          return;
        }
        state.details = v;
        if (!state.startedDate) state.startedDate = todayISO();
        save();
        go('#/home');
      });
    };
    function field(id, labelKey, type, placeholderKey, value) {
      return '<div class="field"><label for="f-' + id + '">' + te(labelKey) + '</label>' +
        '<input id="f-' + id + '" name="' + id + '" type="' + type + '" value="' + esc(value || '') + '"' +
        (placeholderKey ? ' placeholder="' + te(placeholderKey) + '"' : '') +
        (type === 'text' ? ' autocomplete="off"' : '') + ' required></div>';
    }
    return '<form class="page narrow" id="details-form" novalidate>' +
      '<div><p class="eyebrow">' + te('details.eyebrow') + '</p><h1>' + te('details.title') + '</h1><p class="intro">' + te('details.intro') + '</p></div>' +
      '<div class="panel form">' +
        field('name', 'details.nameLabel', 'text', 'details.namePlaceholder', d.name) +
        field('jobTitle', 'details.jobTitleLabel', 'text', 'details.jobTitlePlaceholder', d.jobTitle) +
        field('startDate', 'details.startDateLabel', 'date', null, d.startDate) +
        field('lineManager', 'details.lineManagerLabel', 'text', 'details.lineManagerPlaceholder', d.lineManager) +
        '<p class="error" id="details-error" tabindex="-1" role="alert" hidden>' + te('details.missing') + '</p>' +
      '</div>' +
      '<div class="panel"><strong>' + te('details.deviceNoteBold') + '</strong> ' + te('details.deviceNote') + '</div>' +
      '<div class="actions"><p class="small-print">' + te('details.summary') + '</p>' +
        '<button class="btn" type="submit">' + te(editing ? 'details.saveButton' : 'details.startButton') + '</button></div>' +
      (editing ? '<a href="#/home">' + te('general.backToSections') + '</a>' : '') +
    '</form>';
  }

  /* ---------- home ---------- */
  function rowFor(s) {
    var p = state.sections[s.id] || { attempts: [] };
    var qTotal = s.quiz.questions.length;
    var passed = !!p.passed, unlocked = isUnlocked(s);
    var started = passed || p.lastSlide || p.slidesDone || (p.attempts && p.attempts.length);
    var line, tag, tagCls, numCls = '', goHtml = '';
    if (passed) {
      line = t('home.passedLine', { score: p.passed.score, total: qTotal });
      tag = t('home.statusPassed'); tagCls = 'passed'; numCls = 'passed';
      goHtml = '<a href="#/slides/' + s.id + '/1">' + te('home.review') + '</a>';
    } else if (!unlocked) {
      line = s.index === passedCount() + 1 ? t('home.lockedFirst', { n: s.index }) : t('home.locked');
      tag = t('home.statusNotStarted'); tagCls = '';
    } else {
      var target = nextStepFor(s);
      if (p.quiz) line = t('home.quizInProgressLine', { n: p.quiz.i + 1, total: qTotal });
      else if (p.attempts && p.attempts.length) line = t('home.notPassedLine', { score: p.attempts[p.attempts.length - 1].score, total: qTotal });
      else if (p.slidesDone && s.coraPractical && !p.coraDone) line = t('home.coraNextLine');
      else if (p.slidesDone) line = t('home.quizReadyLine');
      else if (p.lastSlide) line = t('home.slideLine', { n: p.lastSlide, total: s.slides.length });
      else line = t('home.readyLine');
      tag = started ? t('home.statusInProgress') : t('home.statusNotStarted');
      tagCls = started ? 'current' : '';
      numCls = 'current';
      goHtml = '<a class="btn small" href="' + target + '">' + te(started ? 'home.continue' : 'home.start') + '</a>';
    }
    var pc = sectionPercent(s);
    var barHtml = unlocked && started && !passed
      ? '<div class="mini-progress"><div class="bar" role="progressbar" aria-label="' + te('home.sectionProgress', { percent: pc }) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pc + '"><div style="width:' + pc + '%"></div></div>' +
        '<span>' + te('home.sectionProgress', { percent: pc }) + '</span></div>'
      : '';
    return '<li class="panel section-row' + (unlocked ? '' : ' locked') + '">' +
      '<div class="num ' + numCls + '" aria-hidden="true">' + (s.index + 1) + '</div>' +
      '<div class="info"><div class="name">' + esc(s.title) + '</div><div class="line">' + esc(line) + '</div>' +
        (s.minutes && !passed ? '<div class="line time">' + te('home.sectionTime', { minutes: s.minutes }) + '</div>' : '') +
        barHtml + '</div>' +
      '<div class="tag ' + tagCls + '">' + esc(tag) + '</div>' +
      '<div class="go">' + goHtml + '</div></li>';
  }
  function nextStepFor(s) {
    var p = state.sections[s.id] || {};
    if (p.slidesDone && s.coraPractical && !p.coraDone) return '#/cora/' + s.id;
    if (p.quiz || p.slidesDone) return '#/quiz/' + s.id;
    return '#/slides/' + s.id + '/' + (p.lastSlide || 1);
  }
  function viewHome() {
    document.title = t('general.appName');
    var done = passedCount(), total = sections.length;
    var totalMins = sections.reduce(function (a, s) { return a + (s.minutes || 0); }, 0);
    return '<div class="page wide">' +
      '<div class="home-head"><div><p class="eyebrow">' + te('home.eyebrow') + '</p><h1>' + te('home.title') + '</h1><p class="intro">' + te('home.intro') + '</p>' +
        (totalMins ? '<p class="time-total">' + te('home.totalTime', { time: fmtTime(totalMins) }) + '</p>' : '') + '</div>' +
        '<div class="panel progress-card"><div class="small-print"><strong>' + te('home.progressLabel') + '</strong></div>' +
        '<div class="count">' + te('home.progressCount', { done: done, total: total }) + '</div>' +
        '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '"><div style="width:' + Math.round(done / total * 100) + '%"></div></div></div></div>' +
      (allPassed() ? '<div class="panel topline help-banner"><div><h2>' + te('home.allDoneTitle') + '</h2><p>' + te('home.allDoneText') + '</p></div>' +
        '<a class="btn" href="#/complete">' + te('home.allDoneButton') + '</a></div>' : '') +
      '<ol class="section-list">' + sections.map(rowFor).join('') + '</ol>' +
      '<div class="panel green help-banner"><div><h2>' + te('home.helpTitle') + '</h2><p>' + te('home.helpText') + '</p></div>' +
        '<a class="btn on-green" href="#/help">' + te('general.askCora') + '</a></div>' +
      '<a href="#/details">' + te('home.changeDetails') + '</a>' +
    '</div>';
  }

  /* ---------- slides ---------- */
  function viewSlides(id, n) {
    var s = byId(id);
    if (!s || !isUnlocked(s)) { go('#/home'); return null; }
    var total = s.slides.length;
    if (n < 1 || n > total) { go('#/slides/' + id + '/' + Math.min(Math.max(n, 1), total)); return null; }
    var p = sec(id), passed = !!p.passed;
    if (!passed) { p.lastSlide = n; save(); }
    var slide = s.slides[n - 1];
    document.title = s.title + ' | ' + t('general.appName');

    var nextHref, nextLabel;
    if (n < total) { nextHref = '#/slides/' + id + '/' + (n + 1); nextLabel = t('slides.next'); }
    else if (passed) { nextHref = '#/home'; nextLabel = t('slides.finishReview'); }
    else if (s.coraPractical && !p.coraDone) { nextHref = '#/cora/' + id; nextLabel = t('slides.tryCora'); }
    else { nextHref = '#/quiz/' + id; nextLabel = t('slides.startQuiz'); }

    afterRender = function () {
      var btn = document.getElementById('slide-next');
      if (n === total && !passed) btn.addEventListener('click', function () { sec(id).slidesDone = true; save(); });
    };

    return '<div class="page wide">' +
      '<a href="#/home">' + te('general.backToSections') + '</a>' +
      '<div class="slide-progress">' +
        '<div class="slide-progress-top"><span class="sec">' + te('slides.sectionLabel', { n: s.index + 1, total: sections.length, section: s.title }) + '</span>' +
        '<span class="count">' + te('slides.progress', { n: n, total: total }) + '</span></div>' +
        '<div class="bar thick" role="progressbar" aria-label="' + te('slides.progress', { n: n, total: total }) + '" aria-valuemin="1" aria-valuemax="' + total + '" aria-valuenow="' + n + '"><div style="width:' + Math.round(n / total * 100) + '%"></div></div>' +
        (n === 1 && !passed && s.minutes ? '<div class="slide-time">' + te('slides.timeNote', { minutes: s.minutes }) + '</div>' : '') +
      '</div>' +
      '<article class="slide ' + esc(slide.look || 'plain') + '" aria-label="' + te('slides.progress', { n: n, total: total }) + '">' +
        renderBlocks(slide.blocks, { h1: true }) + '</article>' +
      '<div class="actions">' +
        (n > 1 ? '<a class="btn secondary" href="#/slides/' + id + '/' + (n - 1) + '">' + te('slides.back') + '</a>' : '<span></span>') +
        '<div class="group">' + (n < total && !passed ? '<p class="small-print">' + te('slides.quizOpensAfter', { total: total }) + '</p>' : '') +
        '<a class="btn" id="slide-next" href="' + nextHref + '">' + esc(nextLabel) + '</a></div>' +
      '</div></div>';
  }
  function onKey(ev) {
    if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (!/^#\/slides\//.test(location.hash)) return;
    if (ev.key === 'ArrowRight') { var nx = document.getElementById('slide-next'); if (nx && /\/slides\//.test(nx.getAttribute('href'))) nx.click(); }
    if (ev.key === 'ArrowLeft') { var bk = document.querySelector('.actions a.secondary'); if (bk) bk.click(); }
  }

  /* Slide content blocks. Each block type matches one kind of layout in the slide files. */
  function renderBlocks(blocks, opts) {
    var headingUsed = false;
    return (blocks || []).map(function (b) {
      switch (b.type) {
        case 'eyebrow': return '<p class="eyebrow">' + esc(b.text) + '</p>';
        case 'heading':
          var tag = opts && opts.h1 && !headingUsed ? 'h1' : 'h2';
          headingUsed = true;
          return '<' + tag + (b.size === 'large' ? ' class="xl"' : '') + '>' + esc(b.text) + '</' + tag + '>';
        case 'text': return '<p class="t-' + esc(b.style || 'body') + '">' + esc(b.text) + '</p>';
        case 'highlight': return '<p class="highlight">' + esc(b.text) + '</p>';
        case 'cards': return renderCards(b);
        case 'steps': return '<ol class="steps">' + b.steps.map(function (s) {
            return '<li class="step"><div class="label">' + esc(s.label) + '</div><h3>' + esc(s.title) + '</h3><p>' + esc(s.text) + '</p></li>';
          }).join('') + '</ol>';
        case 'figures': return '<div class="figures">' + b.figures.map(function (f) {
            return '<div><p class="fig">' + esc(f.figure) + '</p><p class="t-body">' + esc(f.text) + '</p></div>';
          }).join('') + '</div>';
        case 'list': return '<ul class="values">' + b.items.map(function (i) {
            return '<li><span class="vnum">' + esc(i.number) + '</span><span class="vname">' + esc(i.name) + '</span><span class="vtext">' + esc(i.text) + '</span></li>';
          }).join('') + '</ul>';
        case 'table': return renderTable(b);
        case 'video': return renderVideo(b);
        case 'wheel': return renderWheel(b);
        case 'columns': return '<div class="columns" style="--cols:' + b.columns.length + '">' + b.columns.map(function (c) {
            return '<div>' + renderBlocks(c) + '</div>';
          }).join('') + '</div>';
        default:
          console.warn('Unknown slide block type: ' + b.type);
          return '';
      }
    }).join('');
  }
  function paras(text, cls) {
    return String(text).split('\n').map(function (x) { return '<p' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(x) + '</p>'; }).join('');
  }
  function renderCards(b) {
    return '<div class="cards ' + (b.layout === 'grid' ? 'grid' : '') + '">' + b.cards.map(function (c) {
      return '<div class="card' + (c.grey ? ' grey' : '') + '">' +
        (c.title ? '<h3>' + esc(c.title) + '</h3>' : '') +
        (c.figure ? '<p class="figure">' + esc(c.figure) + '</p>' : '') +
        (c.text ? paras(c.text) : '') +
        (c.points ? '<ul>' + c.points.map(function (pt) { return '<li>' + esc(pt) + '</li>'; }).join('') + '</ul>' : '') +
      '</div>';
    }).join('') + '</div>';
  }
  function renderTable(b) {
    var head = b.header || [];
    return '<div class="table-wrap"><table><thead><tr>' + head.map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + b.rows.map(function (r) {
        return '<tr>' + r.map(function (c, i) {
          var cls = i === 0 && b.firstColumn ? (b.firstColumn === 'mark' ? 'mark' : 'bold') : '';
          return '<td' + (cls ? ' class="' + cls + '"' : '') + (head[i] ? ' data-label="' + esc(head[i]) + '"' : '') + '>' + esc(c) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function renderVideo(b) {
    return '<div class="video"><p class="vlabel">' + esc(b.label) + '</p><p class="vtitle">' + esc(b.title) + '</p>' +
      '<p class="vby">' + esc(b.by) + '</p>' +
      '<a class="btn play" href="' + esc(b.link) + '" target="_blank" rel="noopener noreferrer">' + esc(b.linkText) + '</a>' +
      '<p class="note">' + te('slides.videoNote') + '</p>' +
      '<p class="vprompt">' + esc(b.prompt) + '</p></div>';
  }
  function twoLines(text) {
    var words = String(text).split(' ');
    if (words.length < 2) return [text];
    var best = 1, bestDiff = Infinity;
    for (var i = 1; i < words.length; i++) {
      var diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }
  function svgText(lines, x, y, size, weight, fill) {
    var gap = size * 1.25, top = y - (lines.length - 1) * gap / 2 + size * 0.35;
    return lines.map(function (l, i) {
      return '<text x="' + x + '" y="' + (top + i * gap).toFixed(1) + '" text-anchor="middle" font-family="Figtree, Arial, sans-serif" font-size="' + size + '" font-weight="' + weight + '" fill="' + fill + '">' + esc(l) + '</text>';
    }).join('');
  }
  function renderWheel(b) {
    var cx = 380, cy = 340, R = 250, n = b.spokes.length, out = '';
    out += '<circle class="ring" cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="#0d823b" stroke-width="8" stroke-dasharray="26 18"/>';
    b.spokes.forEach(function (s, i) {
      var a = (-90 + i * 360 / n) * Math.PI / 180;
      var x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
      out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="84" fill="#ffffff" stroke="#0d823b" stroke-width="5"/>';
      out += svgText(twoLines(s), x.toFixed(1), y, 24, 800, '#40424a');
    });
    out += '<circle cx="' + cx + '" cy="' + cy + '" r="118" fill="#0d823b"/>';
    out += svgText(twoLines(b.centre), cx, cy, 32, 800, '#ffffff');
    return '<svg class="wheel" viewBox="0 0 760 680" role="img" aria-label="' + esc(b.description || '') + '">' + out + '</svg>';
  }

  /* ---------- quiz ---------- */
  function viewQuiz(id) {
    var s = byId(id);
    if (!s || !isUnlocked(s)) { go('#/home'); return null; }
    var p = sec(id);
    if (p.passed) { go('#/result/' + id); return null; }
    if (!p.slidesDone) { go('#/slides/' + id + '/' + (p.lastSlide || 1)); return null; }
    if (s.coraPractical && !p.coraDone) { go('#/cora/' + id); return null; }
    if (!p.quiz) { p.quiz = { i: 0, answers: {} }; save(); }
    var qs = s.quiz.questions, total = qs.length;
    var i = Math.min(p.quiz.i, total - 1), q = qs[i];
    var need = q.pick || 1;
    var chosen = p.quiz.answers[q.number] || [];
    document.title = t('quiz.eyebrow', { section: s.title }) + ' | ' + t('general.appName');

    afterRender = function () {
      Array.prototype.forEach.call(document.querySelectorAll('.option'), function (btn) {
        btn.addEventListener('click', function () {
          var letter = btn.getAttribute('data-letter');
          var cur = (p.quiz.answers[q.number] || []).slice();
          var at = cur.indexOf(letter);
          if (need === 1) cur = [letter];
          else if (at >= 0) cur.splice(at, 1);
          else { cur.push(letter); if (cur.length > need) cur.shift(); }
          p.quiz.answers[q.number] = cur;
          save();
          Array.prototype.forEach.call(document.querySelectorAll('.option'), function (b) {
            var on = cur.indexOf(b.getAttribute('data-letter')) >= 0;
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.querySelector('.sel').textContent = on ? t('quiz.selected') : '';
          });
          document.getElementById('quiz-next').disabled = cur.length !== need;
        });
      });
      document.getElementById('quiz-next').addEventListener('click', function () {
        var cur = p.quiz.answers[q.number] || [];
        if (cur.length !== need) return;
        if (i < total - 1) { p.quiz.i = i + 1; save(); render(); }
        else finishQuiz(s);
      });
      var back = document.getElementById('quiz-back');
      if (back) back.addEventListener('click', function () { p.quiz.i = Math.max(0, i - 1); save(); render(); });
    };

    var opts = q.options.map(function (o) {
      var on = chosen.indexOf(o.letter) >= 0;
      return '<li><button type="button" class="option" data-letter="' + esc(o.letter) + '" aria-pressed="' + on + '">' +
        '<span class="letter" aria-hidden="true">' + esc(o.letter) + '</span><span class="otext">' + esc(o.text) + '</span>' +
        '<span class="sel">' + (on ? te('quiz.selected') : '') + '</span></button></li>';
    }).join('');

    return '<div class="page">' +
      '<div class="progress-row"><p class="eyebrow">' + te('quiz.eyebrow', { section: s.title }) + '</p>' +
        '<div class="progress"><div class="bar" aria-hidden="true"><div style="width:' + Math.round((i + 1) / total * 100) + '%"></div></div>' +
        '<div class="label">' + te('quiz.progress', { n: i + 1, total: total }) + '</div></div></div>' +
      '<div class="panel question">' +
        (q.askCora ? '<div class="badge">' + te('quiz.askCoraBadge') + '</div>' : '') +
        '<h1 id="q-text">' + esc(q.question) + '</h1>' +
        (q.askCora ? '<p>' + te('quiz.askCoraHint') + '</p>' : '') +
        (need > 1 ? '<p><strong>' + te('quiz.pickTwo') + '</strong></p>' : '') +
        '<ul class="options" aria-labelledby="q-text">' + opts + '</ul>' +
      '</div>' +
      (q.askCora && qs[i + 1] && qs[i + 1].askCora ? '<div class="panel"><h2 style="font-size:16px">' + te('quiz.nextIs', { n: i + 2 }) + '</h2><p>' +
        esc(qs[i + 1].question) + ' ' + te('quiz.nextIsOptions', { count: qs[i + 1].options.length }) + '</p></div>' : '') +
      (q.askCora ? findCora() : '') +
      '<div class="actions">' +
        (i > 0 ? '<button type="button" class="btn secondary" id="quiz-back">' + te('quiz.back') + '</button>' : '<span></span>') +
        '<div class="group"><p class="small-print">' + te('quiz.footnote') + '</p>' +
        '<button type="button" class="btn" id="quiz-next"' + (chosen.length === need ? '' : ' disabled') + '>' +
          te(i < total - 1 ? 'quiz.next' : 'quiz.finish') + '</button></div>' +
      '</div></div>';
  }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var x = a.slice().sort().join('|'), y = b.slice().sort().join('|');
    return x === y;
  }
  function finishQuiz(s) {
    var p = sec(s.id), qs = s.quiz.questions;
    var score = 0, missed = [], coraScore = 0, coraTotal = 0;
    qs.forEach(function (q) {
      var ok = sameSet(p.quiz.answers[q.number] || [], q.answer);
      if (ok) score++; else missed.push(q.number);
      if (q.askCora) { coraTotal++; if (ok) coraScore++; }
    });
    var attempt = { date: todayISO(), score: score, total: qs.length, version: String(s.quiz.version), missed: missed };
    if (coraTotal) { attempt.askCoraScore = coraScore; attempt.askCoraTotal = coraTotal; }
    p.attempts = p.attempts || [];
    p.attempts.push(attempt);
    if (score >= s.quiz.passMark) {
      p.passed = { date: attempt.date, score: score, total: qs.length, attemptsToPass: p.attempts.length, version: attempt.version };
      if (coraTotal) { p.passed.askCoraScore = coraScore; p.passed.askCoraTotal = coraTotal; }
      if (allPassed() && !state.completedDate) state.completedDate = attempt.date;
    }
    delete p.quiz;
    save();
    go('#/result/' + s.id);
  }

  /* ---------- result ---------- */
  function viewResult(id) {
    var s = byId(id);
    var p = s && state.sections[id];
    if (!p || !p.attempts || !p.attempts.length) { go('#/home'); return null; }
    var a = p.attempts[p.attempts.length - 1];
    var passed = a.score >= s.quiz.passMark;
    var pc = percent(a.score, a.total);
    var showAnswers = passed || cfg.settings.showAnswersOnFail;
    var vars = { score: a.score, total: a.total, percent: pc };
    document.title = t(passed ? 'result.passTitle' : 'result.failTitle', vars) + ' | ' + t('general.appName');

    var missedHtml = '';
    if (a.missed && a.missed.length) {
      missedHtml = '<div class="panel missed"><h2>' + te(a.missed.length === 1 ? 'result.missedOne' : 'result.missedMany') + '</h2>' +
        a.missed.map(function (num) {
          var q = s.quiz.questions.filter(function (x) { return x.number === num; })[0];
          if (!q) return '';
          var ans = '';
          if (showAnswers) {
            ans = '<p><strong>' + te('result.answerLabel') + '</strong> ' + q.answer.map(function (l) {
              var o = q.options.filter(function (x) { return x.letter === l; })[0];
              return esc(l + '. ' + (o ? o.text : ''));
            }).join('; ') + '</p>';
          }
          return '<div><p class="q">' + te('result.questionLabel', { n: num }) + ' ' + esc(q.question) + '</p>' + ans + '</div>';
        }).join('') + '</div>';
    }

    var actions;
    if (passed) {
      var next = sections[s.index + 1];
      actions = '<a class="btn secondary" href="#/home">' + te('general.backToSections') + '</a>' +
        (next ? '<a class="btn" href="#/slides/' + next.id + '/1">' + te('result.nextSection', { n: next.index + 1, section: next.title }) + '</a>'
              : '<a class="btn" href="#/complete">' + te('result.allPassed') + '</a>');
    } else {
      afterRender = function () {
        document.getElementById('retake').addEventListener('click', function () {
          var pp = sec(id); pp.quiz = { i: 0, answers: {} }; save(); go('#/quiz/' + id);
        });
      };
      actions = '<a class="btn secondary" href="#/slides/' + id + '/1">' + te('result.reviewSlides') + '</a>' +
        '<button type="button" class="btn" id="retake">' + te('result.retake') + '</button>';
    }

    return '<div class="page">' +
      '<div class="panel result-head">' +
        '<p class="eyebrow">' + te('result.eyebrow', { n: s.index + 1, total: sections.length, section: s.title }) + '</p>' +
        '<h1>' + te(passed ? 'result.passTitle' : 'result.failTitle', vars) + '</h1>' +
        '<p class="intro">' + te(passed ? 'result.passText' : 'result.failText', vars) + '</p>' +
        '<div class="bar thick" aria-hidden="true"><div style="width:' + pc + '%"></div></div>' +
      '</div>' + missedHtml +
      '<div class="actions">' + actions + '</div></div>';
  }

  /* "How to find" directions, used instead of links to Teams and SharePoint. */
  function howTo(titleHtml, textHtml) {
    return '<div class="howto"><strong>' + titleHtml + '</strong><p>' + textHtml + '</p></div>';
  }
  function findCora() {
    return howTo(te('general.findCoraTitle'), te('general.findCora'));
  }

  /* ---------- help ---------- */
  function viewHelp() {
    document.title = t('help.eyebrow') + ' | ' + t('general.appName');
    afterRender = function () {
      var r = document.getElementById('reset');
      if (r) r.addEventListener('click', function () {
        if (!window.confirm(t('help.resetConfirm'))) return;
        try { localStorage.removeItem(cfg.settings.storageKey); } catch (e) { /* ignore */ }
        state = blankState();
        go('#/details');
      });
    };
    return '<div class="page">' +
      '<a href="' + (state.details ? '#/home' : '#/details') + '">' + te('general.backToSections') + '</a>' +
      '<div><p class="eyebrow">' + te('help.eyebrow') + '</p><h1>' + te('help.title') + '</h1><p class="intro">' + te('help.intro') + '</p></div>' +
      '<div class="two-up">' +
        '<div class="panel topline"><h2 class="green-text">' + te('help.coraTitle') + '</h2><p>' + te('help.coraText') + '</p>' +
          '<p class="small-print pre-line">' + te('help.coraWhere') + '</p>' +
          howTo(te('general.findCoraTitle'), te('general.findCora')) + '</div>' +
        '<div class="panel topline-grey"><h2>' + te('help.imsTitle') + '</h2><p>' + te('help.imsText') + '</p>' +
          howTo(te('help.imsWhereTitle'), te('help.imsWhere')) + '</div>' +
      '</div>' +
      '<div class="panel"><strong>' + te('help.stuckBold') + '</strong> ' + te('help.stuck') + '</div>' +
      (state.details ? '<div class="panel"><h2>' + te('help.resetTitle') + '</h2><p>' + te('help.resetText') + '</p>' +
        '<button type="button" class="link-btn" id="reset">' + te('help.resetButton') + '</button></div>' : '') +
    '</div>';
  }

  /* ---------- Try Cora practical ---------- */
  function viewCora(id) {
    var s = byId(id);
    if (!s || !s.coraPractical || !isUnlocked(s)) { go('#/home'); return null; }
    var p = sec(id);
    if (!p.slidesDone) { go('#/slides/' + id + '/' + (p.lastSlide || 1)); return null; }
    var C = T.cora, done = !!p.coraDone;
    document.title = t('cora.title') + ' | ' + t('general.appName');
    afterRender = function () {
      var boxes = document.querySelectorAll('.cora-tick');
      var btn = document.getElementById('cora-start');
      function update() {
        var all = Array.prototype.every.call(boxes, function (b) { return b.checked; });
        btn.disabled = !done && !all;
      }
      Array.prototype.forEach.call(boxes, function (b) { b.addEventListener('change', update); });
      update();
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        if (!p.coraDone) { p.coraDone = todayISO(); save(); }
        go('#/quiz/' + id);
      });
    };
    var steps = (C.steps || []).map(function (st, i) {
      return '<div class="panel step-row"><div class="num passed" aria-hidden="true">' + (i + 1) + '</div>' +
        '<div class="step-body"><h2>' + esc(st.title) + '</h2><p>' + esc(st.text) + '</p>' +
        (st.example ? '<p class="example">' + esc(st.example) + '</p>' : '') +
        '<label class="tick"><input type="checkbox" class="cora-tick"' + (done ? ' checked' : '') + '> ' + te('cora.tickLabel') + '</label></div></div>';
    }).join('');
    return '<div class="page">' +
      '<a href="#/slides/' + id + '/' + s.slides.length + '">' + te('cora.back') + '</a>' +
      '<div><p class="eyebrow">' + te('cora.eyebrow', { n: s.index + 1, total: sections.length, section: s.title }) + '</p>' +
        '<h1>' + te('cora.title') + '</h1><p class="intro">' + te('cora.intro') + '</p></div>' +
      findCora() +
      steps +
      '<div class="panel topline-grey"><p class="eyebrow">' + te('cora.targetEyebrow') + '</p><h2>' + te('cora.targetTitle') + '</h2>' +
        (C.targetLines || []).map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') +
        '<p class="small-print">' + te('cora.targetNote') + '</p></div>' +
      '<div class="panel green"><strong>' + te('cora.notWorkingBold') + '</strong> ' + te('cora.notWorking') + '</div>' +
      '<div class="actions"><p class="small-print">' + (done ? te('cora.doneNote', { date: fmtDate(p.coraDone) }) : te('cora.tickHint')) + '</p>' +
        '<button type="button" class="btn" id="cora-start">' + te(done ? 'cora.continueQuiz' : 'cora.startQuiz') + '</button></div>' +
    '</div>';
  }

  /* ---------- induction complete ---------- */
  function completionDate() {
    if (state.completedDate) return state.completedDate;
    var last = '';
    sections.forEach(function (s) { var d = state.sections[s.id].passed.date; if (d > last) last = d; });
    return last;
  }
  function mailtoLink() {
    var d = state.details, date = fmtDate(completionDate());
    var subject = t('email.subject', { name: d.name, date: date });
    var body = t('email.body', { name: d.name, lineManager: d.lineManager, date: date }).replace(/\r?\n/g, '\r\n');
    return 'mailto:' + cfg.settings.hrEmail + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }
  function viewComplete() {
    if (!allPassed()) { go('#/home'); return null; }
    if (!state.completedDate) { state.completedDate = completionDate(); save(); }
    document.title = t('complete.eyebrow') + ' | ' + t('general.appName');
    afterRender = function () {
      var b = document.getElementById('download');
      b.addEventListener('click', function () {
        var err = document.getElementById('pdf-error');
        err.hidden = true; b.disabled = true;
        downloadRecord().catch(function (e) { console.error(e); err.hidden = false; })
          .then(function () { b.disabled = false; });
      });
    };
    function step(n, titleKey, textKey, button) {
      return '<div class="panel step-row"><div class="num passed" aria-hidden="true">' + n + '</div>' +
        '<div class="step-body"><h2>' + te(titleKey) + '</h2><p>' + te(textKey) + '</p>' + (button || '') + '</div></div>';
    }
    return '<div class="page">' +
      '<div><p class="eyebrow">' + te('complete.eyebrow') + '</p><h1>' + te('complete.title') + '</h1><p class="intro">' + te('complete.intro') + '</p></div>' +
      step(1, 'complete.step1Title', 'complete.step1Text', '<button type="button" class="btn" id="download">' + te('complete.step1Button') + '</button>' +
        '<p class="error" id="pdf-error" role="alert" hidden>' + te('complete.pdfError') + '</p>') +
      step(2, 'complete.step2Title', 'complete.step2Text', '<a class="btn secondary dark-border" href="' + esc(mailtoLink()) + '">' + te('complete.step2Button') + '</a>') +
      step(3, 'complete.step3Title', 'complete.step3Text') +
      '<div class="panel green"><h2>' + te('complete.targetsTitle') + '</h2><p>' + te('complete.targetsText') + '</p></div>' +
      '<a href="#/home">' + te('general.backToSections') + '</a>' +
    '</div>';
  }

  /* ---------- the PDF record ---------- */
  var logoCache = null;
  function getLogo() {
    if (logoCache) return Promise.resolve(logoCache);
    return fetch('assets/kensite-logo.jpg').then(function (r) {
      if (!r.ok) throw new Error('logo');
      return r.arrayBuffer();
    }).then(function (buf) { logoCache = window.KensiteRecord.readJpeg(new Uint8Array(buf)); return logoCache; })
      .catch(function () { return null; });
  }
  function shortDate(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function recordData() {
    var d = state.details, totalAttempts = 0, cora = null;
    var rows = sections.map(function (s) {
      var p = state.sections[s.id], ps = p.passed;
      totalAttempts += (p.attempts || []).length;
      if (s.coraPractical) cora = { date: p.coraDone, score: ps.askCoraScore || 0, total: ps.askCoraTotal || 0 };
      return [(s.index + 1) + '. ' + s.title, t('record.scoreCell', { score: ps.score, total: ps.total }),
        percent(ps.score, ps.total) + '%', String(ps.attemptsToPass), shortDate(ps.date), String(ps.version), t('record.passed')];
    });
    var boxes = [];
    if (cora) boxes.push({ title: t('record.coraTitle'), text: t('record.coraText', { date: fmtDate(cora.date), score: cora.score, total: cora.total }) });
    boxes.push({ title: t('record.attemptsTitle'), text: t('record.attemptsText', { n: totalAttempts }) });
    return {
      company: t('record.company'), title: t('record.title'),
      produced: [t('record.produced'), fmtDate(todayISO())],
      fields: [
        { label: t('record.nameLabel'), value: d.name }, { label: t('record.jobTitleLabel'), value: d.jobTitle },
        { label: t('record.startDateLabel'), value: fmtDate(d.startDate) }, { label: t('record.lineManagerLabel'), value: d.lineManager }
      ],
      statement: t('record.statement', { date: fmtDate(completionDate()) }),
      headers: T.record.headers, rows: rows, boxes: boxes,
      declaration: t('record.declaration'),
      signatures: [t('record.signStarter'), t('record.signManager')],
      footer: t('record.footer'),
      docTitle: t('record.title') + ': ' + d.name
    };
  }
  function downloadRecord() {
    return getLogo().then(function (logo) {
      var bytes = window.KensiteRecord.build(recordData(), logo);
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = t('record.fileName', { name: state.details.name }).replace(/[\\/:*?"<>|]+/g, '');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    });
  }

  boot();
})();
