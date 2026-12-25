/* ==========================================================================
   Шпора — клиентское приложение (без фреймворков и внешних запросов)
   ========================================================================== */
(function () {
  'use strict';

  var DATA = window.SHPORA_DATA || { subjects: [] };
  var BASE_TITLE = 'Шпора — ответы к экзамену';
  var DISCLAIMER_TEXT = 'Ответы подготовлены с помощью ИИ и могут содержать ошибки — проверяйте их по учебнику. Автор ответственности не несёт.';
  var STORE_VIEWED = 'shpora:viewed';
  var STORE_TEXT = 'shpora:text-size';
  var STORE_TIP = 'shpora:install-tip-dismissed';
  var TEXT_SIZE_LABELS = ['обычный', 'крупный', 'очень крупный'];

  var view = document.getElementById('view');
  var reader = document.getElementById('reader');
  var readerScroll = document.getElementById('readerScroll');
  var readerArticle = document.getElementById('readerArticle');
  var readerBackBtn = document.getElementById('readerBack');
  var readerAaBtn = document.getElementById('readerAa');
  var readerPrevBtn = document.getElementById('readerPrev');
  var readerNextBtn = document.getElementById('readerNext');
  var readerPrevCode = document.getElementById('readerPrevCode');
  var readerNextCode = document.getElementById('readerNextCode');
  var readerPos = document.getElementById('readerPos');
  var readerCode = document.getElementById('readerCode');
  var readerCount = document.getElementById('readerCount');
  var toastEl = document.getElementById('toast');

  var state = {
    baseKey: null,
    baseSubjectId: null,
    readerFromList: false,
    current: null,
    lastFocus: null,
    swStatus: 'preparing',
    searchQuery: ''
  };

  /* ------------------------------ Утилиты -------------------------------- */

  function qsa(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function icon(id, extraClass) {
    return '<svg class="icon' + (extraClass ? ' ' + extraClass : '') + '" aria-hidden="true" focusable="false"><use href="#' + id + '"></use></svg>';
  }

  function plural(n, forms) {
    var n10 = n % 10;
    var n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
    return forms[2];
  }

  function safeGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  function safeSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* приватный режим и т. п. */ }
  }

  function getSubject(id) {
    for (var i = 0; i < DATA.subjects.length; i++) {
      if (DATA.subjects[i].id === id) return DATA.subjects[i];
    }
    return null;
  }

  function subjectHash(id) { return '#/s/' + encodeURIComponent(id); }
  function itemHash(id, kind, n) { return '#/s/' + encodeURIComponent(id) + '/' + kind + '/' + n; }

  function listFor(subject, kind) {
    if (kind === 't') return subject.theory || [];
    if (kind === 'p') return subject.practice || [];
    if (kind === 'b') return subject.tickets || [];
    return [];
  }

  function findItem(list, n) {
    for (var i = 0; i < list.length; i++) if (list[i].n === n) return i;
    return -1;
  }

  // Состав билета: вопрос теории и задачи практики в порядке программы.
  function ticketItems(subject, ticket) {
    var theory = subject.theory || [];
    var practice = subject.practice || [];
    var parts = [];
    var theoryIndex = findItem(theory, ticket.theory);
    if (theoryIndex !== -1) parts.push({ kind: 't', item: theory[theoryIndex], index: 0 });
    (ticket.practice || []).forEach(function (n, index) {
      var practiceIndex = findItem(practice, n);
      if (practiceIndex !== -1) parts.push({ kind: 'p', item: practice[practiceIndex], index: index });
    });
    return parts;
  }

  /* ------------------------------ Прогресс ------------------------------- */

  var viewedStore = (function () {
    try {
      var parsed = JSON.parse(safeGet(STORE_VIEWED) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) { return {}; }
  })();

  // Перечитываем прогресс из localStorage: так он не «застывает», если билеты
  // открывали в другой вкладке или в установленном приложении.
  function syncViewed() {
    try {
      var parsed = JSON.parse(safeGet(STORE_VIEWED) || '{}');
      if (parsed && typeof parsed === 'object') viewedStore = parsed;
    } catch (e) { /* оставляем то, что уже в памяти */ }
    return viewedStore;
  }

  function isViewed(subjectId, kind, n) {
    var arr = syncViewed()[subjectId];
    return !!arr && arr.indexOf(kind + n) !== -1;
  }

  function markViewed(subjectId, kind, n) {
    var store = syncViewed();
    var arr = store[subjectId];
    if (!arr) { arr = store[subjectId] = []; }
    var key = kind + n;
    if (arr.indexOf(key) !== -1) return false;
    arr.push(key);
    safeSet(STORE_VIEWED, JSON.stringify(store));
    return true;
  }

  // Билет считается просмотренным, когда просмотрены все его части:
  // так прогресс не зависит от того, открывали билет целиком или по отдельности.
  function ticketIsViewed(subject, ticket, viewedArr) {
    var parts = ticketItems(subject, ticket);
    if (!parts.length) return false;
    var arr = viewedArr || syncViewed()[subject.id] || [];
    for (var i = 0; i < parts.length; i++) {
      if (arr.indexOf(parts[i].kind + parts[i].item.n) === -1) return false;
    }
    return true;
  }

  function entryIsViewed(subject, kind, n) {
    if (kind === 'b') {
      var list = listFor(subject, 'b');
      var index = findItem(list, n);
      return index !== -1 && ticketIsViewed(subject, list[index]);
    }
    return isViewed(subject, kind, n);
  }

  function getProgress(subject) {
    var theory = subject.theory || [];
    var practice = subject.practice || [];
    var tickets = subject.tickets || [];
    var arr = syncViewed()[subject.id] || [];
    var tv = 0, pv = 0, bv = 0;
    theory.forEach(function (item) { if (arr.indexOf('t' + item.n) !== -1) tv++; });
    practice.forEach(function (item) { if (arr.indexOf('p' + item.n) !== -1) pv++; });
    tickets.forEach(function (ticket) { if (ticketIsViewed(subject, ticket, arr)) bv++; });
    return {
      theoryTotal: theory.length,
      practiceTotal: practice.length,
      ticketTotal: tickets.length,
      theoryViewed: tv,
      practiceViewed: pv,
      ticketViewed: bv
    };
  }

  function progressCount(p) {
    return p.theoryTotal + p.practiceTotal + (p.ticketTotal || 0);
  }

  function progressViewed(p) {
    return p.theoryViewed + p.practiceViewed + (p.ticketViewed || 0);
  }

  function progressLabel(viewed, total) {
    if (total > 0 && viewed >= total) return 'Всё просмотрено';
    return 'Просмотрено ' + viewed + ' из ' + total;
  }

  /* ------------------------------- Иконки -------------------------------- */

  function netPillHtml() {
    var online = navigator.onLine !== false;
    return '<span class="net-pill" data-net-pill data-state="' + (online ? 'online' : 'offline') + '" role="status">' +
      '<span class="net-pill__dot"></span><span data-net-text>' + (online ? 'Онлайн' : 'Офлайн') + '</span></span>';
  }

  function swStatusHtml() {
    return '<div class="footer__status" data-sw-status data-state="' + state.swStatus + '">' +
      '<span class="status-dot"></span><span data-sw-text>' + escapeHtml(swStatusText(state.swStatus)) + '</span></div>';
  }

  function swStatusText(status) {
    switch (status) {
      case 'ready': return 'Офлайн-режим готов';
      case 'unsupported': return 'Офлайн-режим не поддерживается браузером';
      case 'failed': return 'Не удалось включить офлайн-режим';
      default: return 'Готовим офлайн-режим…';
    }
  }

  /* ----------------------------- Установка ------------------------------- */

  function isIosDevice() {
    var ua = navigator.userAgent || '';
    return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isStandalone() {
    var mq = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    return mq || window.navigator.standalone === true;
  }

  function shouldShowInstallTip() {
    if (safeGet(STORE_TIP) === '1') return false;
    return isIosDevice() && !isStandalone();
  }

  function installTipHtml() {
    return '<aside class="install-tip" aria-label="Совет по установке">' +
      '<span class="install-tip__icon" aria-hidden="true">' + icon('i-share') + '</span>' +
      '<div><strong>Установите на экран «Домой»</strong>' +
      '<p>Нажмите «Поделиться» → «На экран „Домой“». «Шпора» откроется как приложение и будет работать без интернета.</p></div>' +
      '<button type="button" class="install-tip__close" data-dismiss-tip aria-label="Скрыть подсказку">' + icon('i-close') + '</button>' +
      '</aside>';
  }

  /* ------------------------------ Главная -------------------------------- */

  function subjectCardHtml(subject) {
    if (subject.status !== 'ready') {
      return '<a class="subject-card subject-card--empty" href="' + subjectHash(subject.id) + '">' +
        '<span class="subject-card__icon">' + icon(subject.icon || 'i-sigma') + '</span>' +
        '<span class="subject-card__body">' +
          '<span class="subject-card__meta"><span class="subject-card__eyebrow">' + escapeHtml(subject.eyebrow || '') + '</span>' +
          '<span class="badge-soon">Скоро</span></span>' +
          '<span class="subject-card__title">' + escapeHtml(subject.title) + '</span>' +
          '<span class="subject-card__subtitle">' + escapeHtml(subject.subtitle || 'Материалы готовятся') + '</span>' +
        '</span>' +
        '<span class="subject-card__chev" aria-hidden="true">' + icon('i-chevron-right') + '</span>' +
        '</a>';
    }

    var p = getProgress(subject);
    var total = progressCount(p);
    var viewed = progressViewed(p);
    var pct = total ? Math.round(viewed / total * 100) : 0;
    var id = escapeHtml(subject.id);
    var ticketTag = p.ticketTotal ? '<span class="tag">' + icon('i-ticket') + 'Билеты · ' + p.ticketTotal + '</span>' : '';

    return '<a class="subject-card subject-card--featured" href="' + subjectHash(subject.id) + '">' +
      icon(subject.icon || 'i-db', 'subject-card__watermark') +
      '<span class="subject-card__top">' +
        '<span class="subject-card__icon">' + icon(subject.icon || 'i-db') + '</span>' +
        '<span class="subject-card__badge">' + total + ' ' + plural(total, ['материал', 'материала', 'материалов']) + '</span>' +
      '</span>' +
      '<span class="subject-card__eyebrow">' + escapeHtml(subject.eyebrow || '') + '</span>' +
      '<span class="subject-card__title">' + escapeHtml(subject.title) + '</span>' +
      '<span class="subject-card__subtitle">' + escapeHtml(subject.subtitle || '') + '</span>' +
      '<span class="subject-card__tags">' +
        '<span class="tag">' + icon('i-book') + 'Теория · ' + p.theoryTotal + '</span>' +
        '<span class="tag">' + icon('i-sparkle') + 'Практика · ' + p.practiceTotal + '</span>' +
        ticketTag +
      '</span>' +
      '<span class="subject-card__foot">' +
        '<span class="mini-progress">' +
          '<span class="mini-progress__row"><span data-progress-label="' + id + '">' + progressLabel(viewed, total) + '</span>' +
          '<strong data-progress-pct="' + id + '">' + pct + '%</strong></span>' +
          '<span class="mini-progress__track"><span data-progress-bar="' + id + '" style="width:' + pct + '%"></span></span>' +
        '</span>' +
        '<span class="subject-card__go" aria-hidden="true">' + icon('i-arrow-right') + '</span>' +
      '</span>' +
      '</a>';
  }

  function renderHome() {
    state.baseKey = 'home';
    state.baseSubjectId = null;
    document.title = BASE_TITLE;

    var cards = DATA.subjects.map(subjectCardHtml).join('');
    view.innerHTML = '<div class="page">' +
      '<header class="topbar">' +
        '<a class="brand" href="#/" aria-label="Шпора — на главную">' +
          '<img class="brand__mark" src="./icons/icon-192.png" alt="" width="36" height="36" decoding="async">' +
          '<span class="brand__name">Шпора</span>' +
        '</a>' + netPillHtml() +
      '</header>' +
      '<section class="hero">' +
        '<p class="eyebrow">Офлайн-шпаргалка</p>' +
        '<h1>Шпора</h1>' +
        '<p class="hero__text">Выберите предмет — внутри вопросы теории, задачи и экзаменационные билеты с решениями. Открывается на весь экран и работает без интернета.</p>' +
      '</section>' +
      '<div class="subjects">' + cards + '</div>' +
      (shouldShowInstallTip() ? installTipHtml() : '') +
      '<footer class="footer">' + swStatusHtml() +
        '<span class="footer__note">Прогресс сохраняется только на этом устройстве</span>' +
        '<span class="footer__note footer__note--disclaimer">' + escapeHtml(DISCLAIMER_TEXT) + '</span>' +
      '</footer>' +
      '</div>';

    updateProgressDOM();
    updateNetDOM();
  }

  /* --------------------------- Страница предмета -------------------------- */

  function subjectPageText(subject) {
    var t = (subject.theory || []).length;
    var p = (subject.practice || []).length;
    var b = (subject.tickets || []).length;
    var text = t + ' ' + plural(t, ['вопрос', 'вопроса', 'вопросов']) + ' теории и ' + p + ' ' + plural(p, ['задача', 'задачи', 'задач']) +
      ' с решениями.';
    if (b) {
      text += ' ' + b + ' ' + plural(b, ['экзаменационный билет', 'экзаменационных билета', 'экзаменационных билетов']) +
        ' — теория и две задачи в каждом.';
    }
    return text + ' Нажмите на карточку — ответ откроется на весь экран.';
  }

  function ticketHtml(subject, kind, item) {
    var viewed = kind === 'b' ? ticketIsViewed(subject, item) : isViewed(subject.id, kind, item.n);
    var label = item.code + '. ' + item.title + (viewed ? ' — просмотрено' : '');
    var partsHtml = '';
    if (kind === 'b') {
      var partCodes = ticketItems(subject, item).map(function (part) { return part.item.code; }).join(' · ');
      partsHtml = '<span class="ticket__parts">' + escapeHtml(partCodes) + '</span>';
    }
    return '<a class="ticket ticket--' + kind + (viewed ? ' is-viewed' : '') + '" href="' + itemHash(subject.id, kind, item.n) + '"' +
      ' data-ticket="' + kind + ':' + item.n + '" title="' + escapeHtml(label) + '" aria-label="' + escapeHtml(label) + '">' +
      '<span class="ticket__code">' + escapeHtml(item.code) + '</span>' +
      partsHtml +
      '<span class="ticket__check" aria-hidden="true">' + icon('i-check') + '</span>' +
      '</a>';
  }

  function renderSubject(subject) {
    state.baseKey = 'subject:' + subject.id;
    state.baseSubjectId = subject.id;
    state.searchQuery = '';
    document.title = subject.title + ' — Шпора';

    var theory = subject.theory || [];
    var practice = subject.practice || [];
    var tickets = subject.tickets || [];
    var p = getProgress(subject);
    var total = progressCount(p);
    var viewed = progressViewed(p);
    var pct = total ? Math.round(viewed / total * 100) : 0;
    var pctT = p.theoryTotal ? Math.round(p.theoryViewed / p.theoryTotal * 100) : 0;
    var pctP = p.practiceTotal ? Math.round(p.practiceViewed / p.practiceTotal * 100) : 0;
    var pctB = p.ticketTotal ? Math.round(p.ticketViewed / p.ticketTotal * 100) : 0;
    var id = escapeHtml(subject.id);
    var iconId = subject.icon || 'i-db';
    var hasTickets = tickets.length > 0;

    var ticketsB = tickets.map(function (item) { return ticketHtml(subject, 'b', item); }).join('');
    var ticketsT = theory.map(function (item) { return ticketHtml(subject, 't', item); }).join('');
    var ticketsP = practice.map(function (item) { return ticketHtml(subject, 'p', item); }).join('');

    var examSection = hasTickets
      ? '<section class="ticket-section ticket-section--exam" id="sec-tickets" aria-labelledby="h-tickets" data-search-normal>' +
          '<div class="section-head">' +
            '<div><p class="eyebrow eyebrow--exam">Раздел 01</p><h2 id="h-tickets">Билеты</h2></div>' +
            '<span class="section-head__count">' + p.ticketTotal + ' ' + plural(p.ticketTotal, ['билет', 'билета', 'билетов']) + '</span>' +
          '</div>' +
          '<div class="ticket-grid ticket-grid--exam">' + ticketsB + '</div>' +
        '</section>'
      : '';

    view.innerHTML = '<div class="page">' +
      '<nav class="subnav" aria-label="Навигация">' +
        '<a class="subnav__back" href="#/" aria-label="Все предметы">' + icon('i-arrow-left') + '<span>Предметы</span></a>' +
        '<span class="subnav__brand">Шпора</span>' +
        netPillHtml() +
      '</nav>' +
      '<header class="subject-head">' +
        '<p class="subject-head__badge">' + icon(iconId) + escapeHtml(subject.eyebrow || '') + '</p>' +
        '<h1>' + escapeHtml(subject.title) + '</h1>' +
        '<p class="subject-head__text">' + escapeHtml(subjectPageText(subject)) + '</p>' +
      '</header>' +
      '<div class="search" role="search">' +
        '<label class="search__box" for="ticketSearch">' +
          '<span class="search__icon" aria-hidden="true">' + icon('i-search') + '</span>' +
          '<input class="search__input" id="ticketSearch" type="search" name="q" placeholder="Поиск по вопросам и билетам…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Поиск по вопросам, условиям задач и билетам" aria-describedby="searchHint" aria-controls="searchResults" data-search-input>' +
        '</label>' +
        '<button type="button" class="search__clear" data-search-clear aria-label="Очистить поиск" title="Очистить поиск" hidden>' + icon('i-close') + '</button>' +
        '<p class="search__hint" id="searchHint">Ищет по формулировкам вопросов, условиям задач и билетам — ответы не учитываются.</p>' +
      '</div>' +
      '<section class="progress-panel" aria-label="Прогресс просмотра" data-search-normal>' +
        '<div class="progress-panel__top">' +
          '<span class="progress-panel__label">Просмотрено</span>' +
          '<span class="progress-panel__value"><span data-progress-count="' + id + '">' + viewed + '</span> <small>из ' + total + '</small></span>' +
        '</div>' +
        '<span class="progress-track"><span data-progress-bar="' + id + '" style="width:' + pct + '%"></span></span>' +
        '<div class="progress-parts' + (hasTickets ? ' progress-parts--three' : '') + '">' +
          '<div class="progress-part">' +
            '<div class="progress-part__row"><span>Теория</span><span><span data-part-viewed="t">' + p.theoryViewed + '</span> / ' + p.theoryTotal + '</span></div>' +
            '<span class="progress-track"><span data-part-bar="t" style="width:' + pctT + '%"></span></span>' +
          '</div>' +
          '<div class="progress-part progress-part--practice">' +
            '<div class="progress-part__row"><span>Практика</span><span><span data-part-viewed="p">' + p.practiceViewed + '</span> / ' + p.practiceTotal + '</span></div>' +
            '<span class="progress-track"><span data-part-bar="p" style="width:' + pctP + '%"></span></span>' +
          '</div>' +
          (hasTickets
            ? '<div class="progress-part progress-part--exam">' +
                '<div class="progress-part__row"><span>Билеты</span><span><span data-part-viewed="b">' + p.ticketViewed + '</span> / ' + p.ticketTotal + '</span></div>' +
                '<span class="progress-track"><span data-part-bar="b" style="width:' + pctB + '%"></span></span>' +
              '</div>'
            : '') +
        '</div>' +
      '</section>' +
      '<div class="' + (hasTickets ? 'jump jump--three' : 'jump') + '" role="group" aria-label="Перейти к разделу" data-search-normal>' +
        (hasTickets ? '<button type="button" class="jump__btn" data-jump="tickets">Билеты <span>' + p.ticketTotal + '</span></button>' : '') +
        '<button type="button" class="jump__btn" data-jump="theory">Теория <span>' + p.theoryTotal + '</span></button>' +
        '<button type="button" class="jump__btn" data-jump="practice">Практика <span>' + p.practiceTotal + '</span></button>' +
      '</div>' +
      '<section class="search-results" id="searchResults" aria-label="Результаты поиска" data-search-results hidden></section>' +
      examSection +
      '<section class="ticket-section" id="sec-theory" aria-labelledby="h-theory" data-search-normal>' +
        '<div class="section-head">' +
          '<div><p class="eyebrow">Раздел ' + (hasTickets ? '02' : '01') + '</p><h2 id="h-theory">Теория</h2></div>' +
          '<span class="section-head__count">' + p.theoryTotal + ' ' + plural(p.theoryTotal, ['вопрос', 'вопроса', 'вопросов']) + '</span>' +
        '</div>' +
        '<div class="ticket-grid">' + ticketsT + '</div>' +
      '</section>' +
      '<section class="ticket-section" id="sec-practice" aria-labelledby="h-practice" data-search-normal>' +
        '<div class="section-head">' +
          '<div><p class="eyebrow eyebrow--practice">Раздел ' + (hasTickets ? '03' : '02') + '</p><h2 id="h-practice">Практика</h2></div>' +
          '<span class="section-head__count">' + p.practiceTotal + ' ' + plural(p.practiceTotal, ['задача', 'задачи', 'задач']) + '</span>' +
        '</div>' +
        '<div class="ticket-grid">' + ticketsP + '</div>' +
      '</section>' +
      '<footer class="footer subject-footer">' + swStatusHtml() +
        '<span class="footer__note">Галочкой отмечаются просмотренные материалы — прогресс хранится на устройстве</span>' +
        '<span class="footer__note footer__note--disclaimer">' + escapeHtml(DISCLAIMER_TEXT) + '</span>' +
      '</footer>' +
      '</div>';

    updateProgressDOM();
    onScrollSpy();
  }

  /* -------------------------- Поиск по вопросам --------------------------- */
  // В поисковый индекс попадают только заголовок и текст вопроса (условие задачи).
  // Ответы и решения не индексируются.

  var searchCache = {};

  // Окончания для простого отсечения: «ключи» → «ключ», «базы» → «баз» и т. п.
  var RU_ENDINGS = [
    'иями', 'ями', 'ами', 'ией', 'иях', 'ых', 'их',
    'ях', 'ах', 'ов', 'ев', 'ей', 'ой', 'ый', 'ий', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие',
    'ым', 'им', 'ом', 'ем', 'ам', 'ям', 'ую', 'юю',
    'у', 'ю', 'а', 'я', 'ы', 'и', 'е', 'о', 'ь'
  ];

  function foldText(text) {
    return String(text || '').toLowerCase().replace(/ё/g, 'е');
  }

  function stripInlineMarkup(text) {
    return String(text || '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\u00a0/g, ' ');
  }

  // Markdown вопроса/условия → обычный текст: без разметки, табличных черт и путей к картинкам.
  function questionToPlain(source) {
    var lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    var parts = [];
    var inCode = false;
    lines.forEach(function (line) {
      if (/^\s*```/.test(line)) { inCode = !inCode; return; }
      if (inCode) { parts.push(line); return; }
      var img = line.match(/^\s*!\[([^\]]*)\]\([^)]*\)\s*$/);
      if (img) { parts.push(img[1]); return; }
      if (isTableSeparator(line)) return;
      if (line.indexOf('|') !== -1) { parts.push(splitTableRow(line).join(' ')); return; }
      parts.push(line
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*>!?\s?/, '')
        .replace(/^\s*[-*]\s+/, '')
        .replace(/^\s*\d+[.)]\s+/, ''));
    });
    return stripInlineMarkup(parts.join('\n')).replace(/\s+/g, ' ').trim();
  }

  function queryTokens(raw) {
    return foldText(raw).split(/[^a-zа-я0-9_]+/).filter(function (token) { return token.length > 0; });
  }

  function tokenVariants(token) {
    var variants = [token];
    if (token.length >= 4) {
      for (var i = 0; i < RU_ENDINGS.length; i++) {
        var ending = RU_ENDINGS[i];
        if (token.length - ending.length >= 3 && token.slice(-ending.length) === ending) {
          variants.push(token.slice(0, -ending.length));
          break;
        }
      }
    }
    return variants;
  }

  function searchEntry(subject, kind, item) {
    var key = subject.id + ':' + kind + ':' + item.n;
    if (searchCache[key]) return searchCache[key];
    var title = stripInlineMarkup(item.title || '').replace(/\s+/g, ' ').trim();
    var question;
    if (kind === 'b') {
      // Билет ищется по своему названию и по всем вопросам/условиям, которые в него входят.
      question = ticketItems(subject, item).map(function (part) {
        var partTitle = stripInlineMarkup(part.item.title || '').replace(/\s+/g, ' ').trim();
        return partTitle + '. ' + questionToPlain(part.item.question || '');
      }).join(' ');
    } else {
      question = questionToPlain(item.question || '');
    }
    var entry = {
      item: item,
      title: title,
      titleFold: foldText(title),
      question: question,
      questionFold: foldText(question)
    };
    entry.words = (entry.titleFold + ' ' + entry.questionFold).match(/[a-zа-я0-9_]+/g) || [];
    searchCache[key] = entry;
    return entry;
  }

  // Слово вопроса подходит, если начинается с запроса или его основы:
  // «ключи» → «ключ» → «ключи», «ключей», «ключевые», но не «включив».
  function entryMatches(entry, variantsList) {
    for (var i = 0; i < variantsList.length; i++) {
      var variants = variantsList[i];
      var found = false;
      for (var w = 0; w < entry.words.length && !found; w++) {
        var word = entry.words[w];
        for (var j = 0; j < variants.length; j++) {
          if (word.indexOf(variants[j]) === 0) { found = true; break; }
        }
      }
      if (!found) return false;
    }
    return true;
  }

  // Диапазоны совпадений в начале слов — для подсветки и выбора фрагмента.
  function findRanges(folded, variants) {
    if (!variants.length) return [];
    var ranges = [];
    var re = /[a-zа-я0-9_]+/g;
    var match;
    while ((match = re.exec(folded))) {
      var word = match[0];
      var best = 0;
      for (var i = 0; i < variants.length; i++) {
        if (variants[i].length > best && word.indexOf(variants[i]) === 0) best = variants[i].length;
      }
      if (best > 0) ranges.push([match.index, match.index + best]);
    }
    return ranges;
  }

  function highlightText(text, folded, variants) {
    var ranges = findRanges(folded, variants);
    if (!ranges.length) return escapeHtml(text);
    var html = '';
    var pos = 0;
    ranges.forEach(function (range) {
      html += escapeHtml(text.slice(pos, range[0]));
      html += '<mark>' + escapeHtml(text.slice(range[0], range[1])) + '</mark>';
      pos = range[1];
    });
    return html + escapeHtml(text.slice(pos));
  }

  function buildSnippet(entry, variants, limit) {
    var text = entry.question;
    if (!text) return '';
    var folded = entry.questionFold;
    var ranges = findRanges(folded, variants);
    var first = ranges.length ? ranges[0][0] : -1;

    var start = 0;
    if (first > limit * 0.5) {
      start = Math.max(0, first - Math.floor(limit * 0.35));
      if (start > 0 && !/\s/.test(text.charAt(start)) && !/\s/.test(text.charAt(start - 1))) {
        var nextSpace = text.indexOf(' ', start);
        if (nextSpace !== -1 && nextSpace < first) start = nextSpace + 1;
      }
    }
    var end = Math.min(text.length, start + limit);
    if (end < text.length) {
      var lastSpace = text.lastIndexOf(' ', end);
      if (lastSpace > start + limit * 0.55) end = lastSpace;
    }
    var html = highlightText(text.slice(start, end), folded.slice(start, end), variants);
    return (start > 0 ? '…' : '') + html + (end < text.length ? '…' : '');
  }

  function searchResultHtml(subject, kind, entry, variants) {
    var viewed = entryIsViewed(subject, kind, entry.item.n);
    var titleHtml = highlightText(entry.title, entry.titleFold, variants);
    var snippet = buildSnippet(entry, variants, 180);
    var action = kind === 'b' ? 'открыть билет' : (kind === 't' ? 'открыть ответ' : 'открыть решение');
    var label = entry.item.code + '. ' + entry.title + ' — ' + action;
    return '<a class="result result--' + kind + (viewed ? ' is-viewed' : '') + '" href="' + itemHash(subject.id, kind, entry.item.n) + '"' +
      ' data-ticket="' + kind + ':' + entry.item.n + '" data-result aria-label="' + escapeHtml(label) + '">' +
      '<span class="result__code">' + escapeHtml(entry.item.code) + '</span>' +
      '<span class="result__body">' +
        '<span class="result__title">' + titleHtml + '</span>' +
        (snippet ? '<span class="result__snippet">' + snippet + '</span>' : '') +
      '</span>' +
      '<span class="result__viewed" aria-hidden="true">' + icon('i-check') + '</span>' +
      '<span class="result__go" aria-hidden="true">' + icon('i-chevron-right') + '</span>' +
      '</a>';
  }

  function resultGroupHtml(subject, kind, entries, variants) {
    if (!entries.length) return '';
    var isTheory = kind === 't';
    var isTicket = kind === 'b';
    var groupLabel = isTicket ? 'Билеты' : (isTheory ? 'Теория' : 'Практика');
    var noun = isTicket
      ? plural(entries.length, ['билет', 'билета', 'билетов'])
      : (isTheory ? plural(entries.length, ['вопрос', 'вопроса', 'вопросов']) : plural(entries.length, ['задача', 'задачи', 'задач']));
    var list = entries.map(function (entry) { return searchResultHtml(subject, kind, entry, variants); }).join('');
    return '<section class="result-group result-group--' + kind + '" aria-label="' + groupLabel + '">' +
      '<div class="result-group__head">' +
        '<span class="eyebrow">' + groupLabel + '</span>' +
        '<span class="result-group__count">' + entries.length + ' ' + noun + '</span>' +
      '</div>' +
      '<div class="result-list">' + list + '</div>' +
      '</section>';
  }

  function setSearch(rawQuery) {
    var subject = state.baseSubjectId ? getSubject(state.baseSubjectId) : null;
    if (!subject) return;
    var input = view.querySelector('[data-search-input]');
    var clearBtn = view.querySelector('.search [data-search-clear]');
    var resultsEl = view.querySelector('[data-search-results]');
    if (!resultsEl) return;

    var raw = input ? input.value : rawQuery;
    if (clearBtn) clearBtn.hidden = !raw;
    if (input) input.classList.toggle('has-value', !!raw);

    var normal = qsa('[data-search-normal]', view);
    var query = String(rawQuery || '').replace(/\s+/g, ' ').trim();
    var tokens = queryTokens(query);

    // Пустой запрос (или запрос из одних знаков) — возвращаем обычный список билетов
    if (!query || !tokens.length) {
      state.searchQuery = '';
      normal.forEach(function (el) { el.hidden = false; });
      resultsEl.hidden = true;
      resultsEl.innerHTML = '';
      onScrollSpy();
      return;
    }

    state.searchQuery = query;
    normal.forEach(function (el) { el.hidden = true; });

    var variantsList = tokens.map(tokenVariants);
    var flatVariants = [];
    variantsList.forEach(function (variants) {
      variants.forEach(function (variant) {
        if (flatVariants.indexOf(variant) === -1) flatVariants.push(variant);
      });
    });

    var tickets = [];
    (subject.tickets || []).forEach(function (item) {
      var entry = searchEntry(subject, 'b', item);
      if (entryMatches(entry, variantsList)) tickets.push(entry);
    });
    var theory = [];
    (subject.theory || []).forEach(function (item) {
      var entry = searchEntry(subject, 't', item);
      if (entryMatches(entry, variantsList)) theory.push(entry);
    });
    var practice = [];
    (subject.practice || []).forEach(function (item) {
      var entry = searchEntry(subject, 'p', item);
      if (entryMatches(entry, variantsList)) practice.push(entry);
    });

    var found = tickets.length + theory.length + practice.length;
    resultsEl.hidden = false;

    if (!found) {
      resultsEl.innerHTML =
        '<div class="search-empty" role="status">' +
          '<div class="search-empty__art" aria-hidden="true">' + icon('i-search') + '</div>' +
          '<h2>Ничего не найдено</h2>' +
          '<p>В вопросах теории, условиях задач и билетах нет подходящих слов. Попробуйте изменить запрос или проверить раскладку клавиатуры.</p>' +
          '<button type="button" class="search-empty__clear" data-search-clear>Очистить поиск</button>' +
        '</div>';
      return;
    }

    resultsEl.innerHTML =
      '<p class="search-summary" role="status" aria-live="polite">' +
        '<strong>Найдено ' + found + ' ' + plural(found, ['билет', 'билета', 'билетов']) + '</strong>' +
        '<span>по запросу «' + escapeHtml(query) + '»</span>' +
      '</p>' +
      resultGroupHtml(subject, 'b', tickets, flatVariants) +
      resultGroupHtml(subject, 't', theory, flatVariants) +
      resultGroupHtml(subject, 'p', practice, flatVariants);
  }

  function clearSearch(options) {
    var input = view.querySelector('[data-search-input]');
    if (input && input.value) input.value = '';
    setSearch('');
    if (options && options.focus && input) {
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    }
  }

  /* ---------------------------- Пустой предмет --------------------------- */

  function renderEmpty(subject) {
    state.baseKey = 'empty:' + subject.id;
    state.baseSubjectId = null;
    document.title = subject.title + ' — Шпора';

    view.innerHTML = '<div class="page page--empty">' +
      '<nav class="subnav" aria-label="Навигация">' +
        '<a class="subnav__back" href="#/" aria-label="Все предметы">' + icon('i-arrow-left') + '<span>Предметы</span></a>' +
        '<span class="subnav__brand">Шпора</span>' +
        netPillHtml() +
      '</nav>' +
      '<section class="empty-state">' +
        '<div class="empty-state__art" aria-hidden="true">' + icon(subject.icon || 'i-sigma') + '</div>' +
        '<p class="eyebrow">' + escapeHtml(subject.title) + '</p>' +
        '<h1>' + escapeHtml(subject.emptyTitle || 'Здесь пока пусто') + '</h1>' +
        '<p class="empty-state__text">' + escapeHtml(subject.emptyText || 'Материалы ещё не добавлены.') + '</p>' +
        '<a class="btn-primary" href="#/">' + icon('i-arrow-left') + '<span>К другим предметам</span></a>' +
      '</section>' +
      '<footer class="footer">' + swStatusHtml() + '</footer>' +
      '</div>';

    updateNetDOM();
  }

  function renderNotFound() {
    state.baseKey = 'notfound';
    state.baseSubjectId = null;
    document.title = 'Страница не найдена — Шпора';

    view.innerHTML = '<div class="page">' +
      '<header class="topbar">' +
        '<a class="brand" href="#/" aria-label="Шпора — на главную">' +
          '<img class="brand__mark" src="./icons/icon-192.png" alt="" width="36" height="36" decoding="async">' +
          '<span class="brand__name">Шпора</span>' +
        '</a>' + netPillHtml() +
      '</header>' +
      '<section class="empty-state">' +
        '<div class="empty-state__art" aria-hidden="true">' + icon('i-folder') + '</div>' +
        '<p class="eyebrow">Ошибка 404</p>' +
        '<h1>Такой страницы нет</h1>' +
        '<p class="empty-state__text">Возможно, ссылка устарела или в адресе опечатка. Вернитесь на главную и выберите предмет.</p>' +
        '<a class="btn-primary" href="#/">' + icon('i-arrow-left') + '<span>На главную</span></a>' +
      '</section>' +
      '</div>';

    updateNetDOM();
  }

  /* ------------------------- Обновление прогресса ------------------------- */

  function updateProgressDOM() {
    DATA.subjects.forEach(function (subject) {
      var p = getProgress(subject);
      var total = progressCount(p);
      var viewed = progressViewed(p);
      var pct = total ? Math.round(viewed / total * 100) : 0;
      var sid = subject.id;

      qsa('[data-progress-bar="' + sid + '"]').forEach(function (el) { el.style.width = pct + '%'; });
      qsa('[data-progress-pct="' + sid + '"]').forEach(function (el) { el.textContent = pct + '%'; });
      qsa('[data-progress-label="' + sid + '"]').forEach(function (el) { el.textContent = progressLabel(viewed, total); });
      qsa('[data-progress-count="' + sid + '"]').forEach(function (el) { el.textContent = String(viewed); });

      var pctT = p.theoryTotal ? Math.round(p.theoryViewed / p.theoryTotal * 100) : 0;
      var pctP = p.practiceTotal ? Math.round(p.practiceViewed / p.practiceTotal * 100) : 0;
      var pctB = p.ticketTotal ? Math.round(p.ticketViewed / p.ticketTotal * 100) : 0;
      qsa('[data-part-viewed="t"]').forEach(function (el) { el.textContent = String(p.theoryViewed); });
      qsa('[data-part-viewed="p"]').forEach(function (el) { el.textContent = String(p.practiceViewed); });
      qsa('[data-part-viewed="b"]').forEach(function (el) { el.textContent = String(p.ticketViewed); });
      qsa('[data-part-bar="t"]').forEach(function (el) { el.style.width = pctT + '%'; });
      qsa('[data-part-bar="p"]').forEach(function (el) { el.style.width = pctP + '%'; });
      qsa('[data-part-bar="b"]').forEach(function (el) { el.style.width = pctB + '%'; });
    });

    var subject = state.baseSubjectId ? getSubject(state.baseSubjectId) : null;
    if (!subject) return;
    qsa('#view .ticket[data-ticket]').forEach(function (el) {
      var parts = el.getAttribute('data-ticket').split(':');
      var kind = parts[0];
      var n = parseInt(parts[1], 10);
      var list = listFor(subject, kind);
      var idx = findItem(list, n);
      if (idx === -1) return;
      var item = list[idx];
      var isSeen = kind === 'b' ? ticketIsViewed(subject, item) : isViewed(subject.id, kind, n);
      el.classList.toggle('is-viewed', isSeen);
      var label = item.code + '. ' + item.title + (isSeen ? ' — просмотрено' : '');
      el.title = label;
      el.setAttribute('aria-label', label);
    });

    qsa('#view .result[data-ticket]').forEach(function (el) {
      var parts = el.getAttribute('data-ticket').split(':');
      el.classList.toggle('is-viewed', entryIsViewed(subject, parts[0], parseInt(parts[1], 10)));
    });
  }

  /* ----------------------------- Сеть и SW ------------------------------- */

  function updateNetDOM() {
    var online = navigator.onLine !== false;
    qsa('[data-net-pill]').forEach(function (el) {
      el.setAttribute('data-state', online ? 'online' : 'offline');
      var text = el.querySelector('[data-net-text]');
      if (text) text.textContent = online ? 'Онлайн' : 'Офлайн';
    });
  }

  function setSwStatus(status) {
    state.swStatus = status;
    qsa('[data-sw-status]').forEach(function (el) {
      el.setAttribute('data-state', status);
      var text = el.querySelector('[data-sw-text]');
      if (text) text.textContent = swStatusText(status);
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(window.location.protocol)) {
      setSwStatus('unsupported');
      return;
    }
    var started = false;
    navigator.serviceWorker.register('./sw.js').then(function () {
      return navigator.serviceWorker.ready;
    }).then(function () {
      setSwStatus('ready');
    }).catch(function () {
      setSwStatus('failed');
    });
    // Если воркер уже управляет страницей с прошлого визита — офлайн-режим готов сразу
    if (navigator.serviceWorker.controller) setSwStatus('ready');
    started = true;
    return started;
  }

  /* ------------------------------ Роутер ---------------------------------- */

  function parseHash() {
    var hash = window.location.hash || '#/';
    var clean = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
    if (!clean) return { name: 'home' };
    var parts;
    try {
      parts = clean.split('/').map(decodeURIComponent);
    } catch (e) {
      return { name: 'notfound' };
    }
    if (parts[0] === 's' && parts[1]) {
      if (parts.length === 2) return { name: 'subject', id: parts[1] };
      if (parts.length === 4 && (parts[2] === 't' || parts[2] === 'p' || parts[2] === 'b') && /^\d+$/.test(parts[3])) {
        return { name: 'item', id: parts[1], kind: parts[2], n: parseInt(parts[3], 10) };
      }
    }
    return { name: 'notfound' };
  }

  function go(hash, options) {
    options = options || {};
    if (window.location.hash === hash) {
      render();
      return;
    }
    if (options.replace) window.history.replaceState(null, '', hash);
    else window.history.pushState(null, '', hash);
    render();
  }

  function render() {
    var route = parseHash();

    if (route.name !== 'item') hideToast();

    if (route.name === 'item') {
      var subject = getSubject(route.id);
      if (subject && subject.status === 'ready') {
        var items = listFor(subject, route.kind);
        var index = findItem(items, route.n);
        if (index !== -1) {
          ensureBaseSubject(subject);
          showReader(subject, route.kind, index);
          return;
        }
        // Несуществующий номер билета — мягко возвращаем на список предмета
        closeReader();
        state.readerFromList = false;
        go(subjectHash(subject.id), { replace: true });
        return;
      }
      closeReader();
      state.readerFromList = false;
      renderNotFound();
      window.scrollTo(0, 0);
      return;
    }

    closeReader();
    state.readerFromList = false;

    if (route.name === 'home') {
      renderHome();
      window.scrollTo(0, 0);
      return;
    }

    if (route.name === 'subject') {
      var wanted = getSubject(route.id);
      if (!wanted) { renderNotFound(); window.scrollTo(0, 0); return; }
      if (wanted.status === 'ready') {
        // Список уже на экране (например, мы вернулись из читалки) —
        // не перерисовываем его, чтобы сохранить позицию прокрутки.
        if (ensureBaseSubject(wanted)) window.scrollTo(0, 0);
      } else {
        renderEmpty(wanted);
        window.scrollTo(0, 0);
      }
      return;
    }

    renderNotFound();
    window.scrollTo(0, 0);
  }

  // Возвращает true, если базовый экран был отрисован заново
  function ensureBaseSubject(subject) {
    var key = 'subject:' + subject.id;
    if (state.baseKey !== key) {
      renderSubject(subject);
      return true;
    }
    state.baseKey = key;
    updateProgressDOM();
    onScrollSpy();
    return false;
  }

  var renderQueued = false;
  function onLocationChange() {
    if (renderQueued) return;
    renderQueued = true;
    window.setTimeout(function () {
      renderQueued = false;
      render();
    }, 0);
  }

  /* ------------------------------- Reader --------------------------------- */

  var textSize = (function () {
    var value = parseInt(safeGet(STORE_TEXT), 10);
    return value >= 0 && value <= 2 ? value : 0;
  })();

  function applyTextSize() {
    reader.setAttribute('data-text-size', String(textSize));
    var label = 'Размер текста: ' + TEXT_SIZE_LABELS[textSize] + '. Нажмите, чтобы изменить';
    readerAaBtn.setAttribute('aria-label', label);
    readerAaBtn.title = label;
  }

  function cycleTextSize() {
    textSize = (textSize + 1) % 3;
    safeSet(STORE_TEXT, String(textSize));
    applyTextSize();
    showToast('Размер текста: ' + TEXT_SIZE_LABELS[textSize]);
  }

  function showReader(subject, kind, index) {
    var items = listFor(subject, kind);
    var item = items[index];
    if (!item) return;

    var current = state.current;
    var isNew = !current || current.subject.id !== subject.id || current.kind !== kind || current.n !== item.n;
    var wasHidden = reader.hidden;

    state.current = { subject: subject, kind: kind, items: items, index: index, n: item.n, item: item };

    if (wasHidden) state.lastFocus = document.activeElement;
    reader.hidden = false;
    reader.setAttribute('data-kind', kind);
    document.documentElement.classList.add('is-reading');

    if (kind === 'b') {
      // Открытый билет засчитывает все свои части — и сам билет становится просмотренным.
      ticketItems(subject, item).forEach(function (part) {
        markViewed(subject.id, part.kind, part.item.n);
      });
    } else {
      markViewed(subject.id, kind, item.n);
    }
    updateProgressDOM();

    // Пейджер
    var prev = items[index - 1];
    var next = items[index + 1];
    readerPrevBtn.disabled = !prev;
    readerNextBtn.disabled = !next;
    if (prev) {
      readerPrevCode.textContent = prev.code;
      readerPrevBtn.setAttribute('aria-label', 'Предыдущий: ' + prev.code + ' — ' + prev.title);
    } else {
      readerPrevCode.textContent = '—';
      readerPrevBtn.setAttribute('aria-label', 'Предыдущего билета нет');
    }
    if (next) {
      readerNextCode.textContent = next.code;
      readerNextBtn.setAttribute('aria-label', 'Следующий: ' + next.code + ' — ' + next.title);
    } else {
      readerNextCode.textContent = '—';
      readerNextBtn.setAttribute('aria-label', 'Следующего билета нет');
    }
    readerPos.textContent = (index + 1) + ' / ' + items.length;

    if (isNew) {
      readerCode.textContent = item.code;
      if (kind === 'b') readerCount.textContent = 'Билет ' + item.n + ' из ' + items.length;
      else readerCount.textContent = (kind === 't' ? 'Теория' : 'Практика') + ' · ' + item.n + ' из ' + items.length;
      fillReader(subject, kind, item, items.length);
      readerScroll.scrollTop = 0;
    }

    if (wasHidden) {
      reader.classList.remove('is-entering');
      // Перезапуск анимации появления
      void reader.offsetWidth;
      reader.classList.add('is-entering');
      try { reader.focus({ preventScroll: true }); } catch (e) { reader.focus(); }
    }

    document.title = item.code + ' · ' + item.title + ' — ' + subject.title;
  }

  function fillReader(subject, kind, item, total) {
    if (kind === 'b') {
      fillTicketReader(subject, item, total);
      return;
    }
    var isTheory = kind === 't';
    var kindLabel = isTheory ? 'Теория' : 'Практика';
    var noun = isTheory ? 'вопрос' : 'задача';

    var questionHtml;
    if (isTheory) {
      questionHtml = '<p class="reader-question">' + renderInline(item.question) + '</p>';
    } else {
      questionHtml = '<details class="condition">' +
        '<summary><span>Условие задачи</span>' + icon('i-chevron-down') + '</summary>' +
        '<div class="prose prose--condition">' + renderMarkdown(item.question) + '</div>' +
        '</details>';
    }

    readerArticle.innerHTML =
      '<div class="reader-kicker">' +
        '<span class="pill' + (isTheory ? '' : ' pill--p') + '">' + icon(isTheory ? 'i-book' : 'i-sparkle') + kindLabel + '</span>' +
        '<span class="reader-kicker__meta">' + escapeHtml(subject.title) + ' · ' + noun + ' ' + item.n + ' из ' + total + '</span>' +
      '</div>' +
      '<h1 class="reader-title" id="readerTitle">' + renderInline(item.title) + '</h1>' +
      questionHtml +
      '<div class="answer-label" role="heading" aria-level="2">' + (isTheory ? 'Ответ' : 'Решение') + '</div>' +
      '<div class="prose">' + renderMarkdown(item.answer) + '</div>' +
      '<div class="reader-end">' +
        '<p class="reader-disclaimer">' + escapeHtml(DISCLAIMER_TEXT) + '</p>' +
        '<button type="button" class="end-btn" data-action="close-reader">' + icon('i-arrow-left') + '<span>К списку билетов</span></button>' +
      '</div>';

    decorateTables();
  }

  // Экзаменационный билет целиком: теория (часть А) и две задачи (часть В).
  function fillTicketReader(subject, ticket, total) {
    var parts = ticketItems(subject, ticket);
    var blocks = parts.map(function (part) {
      var item = part.item;
      var isTheory = part.kind === 't';
      var partLabel = isTheory ? 'Часть А · Теория' : 'Часть В · Задача ' + (part.index + 1);
      var questionHtml = isTheory
        ? '<p class="reader-question">' + renderInline(item.question) + '</p>'
        : '<details class="condition" open>' +
            '<summary><span>Условие задачи</span>' + icon('i-chevron-down') + '</summary>' +
            '<div class="prose prose--condition">' + renderMarkdown(item.question) + '</div>' +
          '</details>';
      return '<section class="ticket-block ticket-block--' + part.kind + '" data-ticket-part="' + part.kind + ':' + item.n + '">' +
        '<div class="ticket-block__head">' +
          '<span class="ticket-block__part">' + partLabel + '</span>' +
          '<span class="ticket-block__code">' + escapeHtml(item.code) + '</span>' +
        '</div>' +
        '<h2 class="ticket-block__title">' + renderInline(item.title) + '</h2>' +
        questionHtml +
        '<div class="answer-label" role="heading" aria-level="3">' + (isTheory ? 'Ответ' : 'Решение') + '</div>' +
        '<div class="prose">' + renderMarkdown(item.answer) + '</div>' +
      '</section>';
    }).join('');

    readerArticle.innerHTML =
      '<div class="reader-kicker">' +
        '<span class="pill pill--b">' + icon('i-ticket') + 'Билет</span>' +
        '<span class="reader-kicker__meta">' + escapeHtml(subject.title) + ' · билет ' + ticket.n + ' из ' + total + '</span>' +
      '</div>' +
      '<h1 class="reader-title" id="readerTitle">' + escapeHtml(ticket.title) + '</h1>' +
      blocks +
      '<div class="reader-end">' +
        '<p class="reader-disclaimer">' + escapeHtml(DISCLAIMER_TEXT) + '</p>' +
        '<button type="button" class="end-btn" data-action="close-reader">' + icon('i-arrow-left') + '<span>К списку билетов</span></button>' +
      '</div>';

    decorateTables();
  }

  // Широкие таблицы прокручиваются по горизонтали — добавляем подсказку-затемнение у правого края
  function updateTableHints() {
    if (reader.hidden) return;
    qsa('.table-shell', readerArticle).forEach(function (shell) {
      var wrap = shell.querySelector('.table-wrap');
      if (!wrap) return;
      var scrollable = wrap.clientWidth > 0 && wrap.scrollWidth > wrap.clientWidth + 2;
      shell.classList.toggle('is-scrollable', scrollable);
      var atEnd = wrap.scrollLeft + wrap.clientWidth >= wrap.scrollWidth - 2;
      shell.classList.toggle('is-end', atEnd);
    });
  }

  function decorateTables() {
    qsa('.table-wrap', readerArticle).forEach(function (wrap) {
      if (wrap.parentNode && wrap.parentNode.classList.contains('table-shell')) return;
      var shell = document.createElement('div');
      shell.className = 'table-shell';
      wrap.parentNode.insertBefore(shell, wrap);
      shell.appendChild(wrap);
      wrap.addEventListener('scroll', updateTableHints, { passive: true });
    });
    qsa('details.condition', readerArticle).forEach(function (condition) {
      condition.addEventListener('toggle', function () {
        window.requestAnimationFrame(updateTableHints);
      });
    });
    window.requestAnimationFrame(updateTableHints);
  }

  function closeReader() {
    if (reader.hidden) {
      document.documentElement.classList.remove('is-reading');
      state.current = null;
      return;
    }
    reader.hidden = true;
    reader.classList.remove('is-entering');
    document.documentElement.classList.remove('is-reading');
    state.current = null;
    var previous = state.lastFocus;
    state.lastFocus = null;
    if (previous && previous.isConnected && typeof previous.focus === 'function') {
      try { previous.focus({ preventScroll: true }); } catch (e) { /* не критично */ }
    }
  }

  function readerBack() {
    var current = state.current;
    if (!current) return;
    if (state.readerFromList) {
      window.history.back();
    } else {
      go(subjectHash(current.subject.id), { replace: true });
    }
  }

  function stepReader(delta) {
    var current = state.current;
    if (!current) return;
    var nextIndex = current.index + delta;
    if (nextIndex < 0 || nextIndex >= current.items.length) return;
    var nextItem = current.items[nextIndex];
    window.history.replaceState(null, '', itemHash(current.subject.id, current.kind, nextItem.n));
    showReader(current.subject, current.kind, nextIndex);
  }

  /* ------------------------------ Markdown -------------------------------- */

  function renderInline(text) {
    var codes = [];
    var s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, function (_, code) {
      codes.push(code);
      return '\u0000' + (codes.length - 1) + '\u0000';
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\u0000(\d+)\u0000/g, function (_, idx) {
      return '<code>' + codes[parseInt(idx, 10)] + '</code>';
    });
    return s;
  }

  var LANG_LABELS = {
    sql: 'SQL', psql: 'psql', postgresql: 'SQL', pgsql: 'SQL', js: 'JavaScript', javascript: 'JavaScript',
    html: 'HTML', css: 'CSS', bash: 'bash', sh: 'shell', json: 'JSON', text: 'текст', md: 'Markdown'
  };

  function codeBlockHtml(lang, code) {
    var key = String(lang || '').toLowerCase();
    var label = LANG_LABELS[key] || (key ? key.toUpperCase() : 'Код');
    return '<div class="code-block">' +
      '<div class="code-head">' +
        '<span class="code-lang">' + escapeHtml(label) + '</span>' +
        '<button type="button" class="copy-btn" data-copy aria-label="Скопировать код">' +
          '<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-copy"></use></svg>' +
          '<span data-copy-label>Копировать</span>' +
        '</button>' +
      '</div>' +
      '<pre tabindex="0"><code>' + escapeHtml(code) + '</code></pre>' +
      '</div>';
  }

  function splitTableRow(line) {
    var s = line.trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    return s.split('|').map(function (cell) { return cell.trim(); });
  }

  function isTableSeparator(line) {
    return /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.indexOf('-') !== -1 && line.indexOf('|') !== -1;
  }

  function isBlockStart(line) {
    return /^\s*(```|>|#{2,4}\s|!\[|[-*]\s+|\d+[.)]\s+|\|)/.test(line);
  }

  function renderMarkdown(source) {
    var lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var i = 0;
    var n = lines.length;

    while (i < n) {
      var line = lines[i];

      if (!line.trim()) { i++; continue; }

      // Блок кода ```
      var fence = line.match(/^```\s*([\w+#.-]*)\s*$/);
      if (fence) {
        var lang = fence[1] || '';
        var code = [];
        i++;
        while (i < n && !/^```\s*$/.test(lines[i])) { code.push(lines[i]); i++; }
        if (i < n) i++;
        out.push(codeBlockHtml(lang, code.join('\n')));
        continue;
      }

      // Изображение отдельной строкой
      var img = line.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/);
      if (img) {
        var url = img[2];
        if (/^(\.\/|img\/)/.test(url) && url.indexOf('..') === -1) {
          out.push('<img src="' + escapeHtml(url) + '" alt="' + escapeHtml(img[1]) + '" loading="lazy" decoding="async">');
        } else {
          out.push('<p>' + escapeHtml(img[1]) + '</p>');
        }
        i++;
        continue;
      }

      // Заголовок ### / ####
      var heading = line.match(/^(#{2,4})\s+(.+?)\s*$/);
      if (heading) {
        var level = heading[1].length >= 4 ? 4 : 3;
        out.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
        i++;
        continue;
      }

      // Врезка > или >!
      if (/^>/.test(line)) {
        var quote = [];
        var warn = false;
        while (i < n && /^>/.test(lines[i])) {
          if (/^>!/.test(lines[i])) warn = true;
          quote.push(lines[i].replace(/^>!?\s?/, ''));
          i++;
        }
        out.push('<div class="callout' + (warn ? ' callout--warn' : '') + '">' +
          '<span class="callout__icon" aria-hidden="true">' + icon(warn ? 'i-alert' : 'i-info') + '</span>' +
          '<div class="callout__body">' + renderInline(quote.join(' ').trim()) + '</div>' +
          '</div>');
        continue;
      }

      // Таблица
      if (line.indexOf('|') !== -1 && i + 1 < n && isTableSeparator(lines[i + 1])) {
        var header = splitTableRow(line);
        i += 2;
        var rows = [];
        while (i < n && lines[i].indexOf('|') !== -1 && lines[i].trim()) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        var tableHtml = '<div class="table-wrap"><table><thead><tr>' +
          header.map(function (cell) { return '<th>' + renderInline(cell) + '</th>'; }).join('') +
          '</tr></thead><tbody>';
        rows.forEach(function (row) {
          tableHtml += '<tr>' + row.map(function (cell) { return '<td>' + renderInline(cell) + '</td>'; }).join('') + '</tr>';
        });
        tableHtml += '</tbody></table></div>';
        out.push(tableHtml);
        continue;
      }

      // Маркированный список
      if (/^\s*[-*]\s+/.test(line)) {
        var ulItems = [];
        while (i < n && /^\s*[-*]\s+/.test(lines[i])) {
          ulItems.push(lines[i].replace(/^\s*[-*]\s+/, ''));
          i++;
        }
        out.push('<ul>' + ulItems.map(function (t) { return '<li>' + renderInline(t) + '</li>'; }).join('') + '</ul>');
        continue;
      }

      // Нумерованный список
      if (/^\s*\d+[.)]\s+/.test(line)) {
        var olItems = [];
        while (i < n && /^\s*\d+[.)]\s+/.test(lines[i])) {
          olItems.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i++;
        }
        out.push('<ol>' + olItems.map(function (t) { return '<li>' + renderInline(t) + '</li>'; }).join('') + '</ol>');
        continue;
      }

      // Абзац
      var para = [line.trim()];
      i++;
      while (i < n && lines[i].trim() && !isBlockStart(lines[i])) {
        para.push(lines[i].trim());
        i++;
      }
      out.push('<p>' + renderInline(para.join(' ')) + '</p>');
    }

    return out.join('\n');
  }

  /* ---------------------------- Копирование ------------------------------- */

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(area);
      if (ok) resolve(); else reject(new Error('copy failed'));
    });
  }

  var toastTimer = null;
  function hideToast() {
    window.clearTimeout(toastTimer);
    toastEl.classList.remove('is-visible');
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 1800);
  }

  function handleCopy(button) {
    var block = button.closest('.code-block');
    if (!block) return;
    var codeEl = block.querySelector('pre code');
    if (!codeEl) return;
    var text = codeEl.textContent;

    function markCopied() {
      button.classList.add('is-copied');
      var use = button.querySelector('use');
      var label = button.querySelector('[data-copy-label]');
      if (use) use.setAttribute('href', '#i-check');
      if (label) label.textContent = 'Скопировано';
      window.setTimeout(function () {
        button.classList.remove('is-copied');
        if (use) use.setAttribute('href', '#i-copy');
        if (label) label.textContent = 'Копировать';
      }, 1800);
    }

    copyText(text).then(function () {
      markCopied();
      showToast('Код скопирован');
    }).catch(function () {
      showToast('Не удалось скопировать');
    });
  }

  /* --------------------------- Прокрутка и меню --------------------------- */

  function setActiveJump(target) {
    qsa('.jump__btn').forEach(function (btn) {
      var active = btn.getAttribute('data-jump') === target;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
  }

  function jumpTo(target) {
    var ids = { tickets: 'sec-tickets', theory: 'sec-theory', practice: 'sec-practice' };
    var section = document.getElementById(ids[target] || 'sec-theory');
    if (!section) return;
    setActiveJump(target);
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  function onScrollSpy() {
    if (!state.baseKey || state.baseKey.indexOf('subject:') !== 0) return;
    if (!reader.hidden) return;
    if (state.searchQuery) return;
    var keys = ['tickets', 'theory', 'practice'].filter(function (key) {
      return !!document.getElementById('sec-' + key);
    });
    if (!keys.length) return;

    var threshold = 170;
    var doc = document.documentElement;
    var atBottom = window.innerHeight + window.scrollY >= doc.scrollHeight - 4;
    var active = keys[0];
    keys.forEach(function (key) {
      var section = document.getElementById('sec-' + key);
      if (section && section.getBoundingClientRect().top <= threshold) active = key;
    });
    if (atBottom) active = keys[keys.length - 1];
    setActiveJump(active);
  }

  /* ------------------------------ События --------------------------------- */

  view.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;

    var dismiss = target.closest('[data-dismiss-tip]');
    if (dismiss) {
      safeSet(STORE_TIP, '1');
      var tip = dismiss.closest('.install-tip');
      if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
      return;
    }

    var clearBtn = target.closest('[data-search-clear]');
    if (clearBtn) {
      clearSearch({ focus: true });
      return;
    }

    var jump = target.closest('[data-jump]');
    if (jump) {
      jumpTo(jump.getAttribute('data-jump'));
      return;
    }

    var ticket = target.closest('[data-ticket]');
    if (ticket) {
      // С Ctrl/Cmd/Shift пусть браузер откроет ссылку как обычно
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      state.readerFromList = true;
      go(ticket.getAttribute('href'));
    }
  });

  view.addEventListener('input', function (event) {
    var target = event.target;
    if (!target || !target.matches || !target.matches('[data-search-input]')) return;
    setSearch(target.value);
  });

  view.addEventListener('keydown', function (event) {
    var target = event.target;
    if (!target || !target.matches || !target.matches('[data-search-input]')) return;
    if (event.key === 'Escape') {
      if (target.value) {
        event.preventDefault();
        clearSearch({ focus: true });
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      var firstResult = view.querySelector('[data-search-results] .result');
      if (firstResult) {
        state.readerFromList = true;
        go(firstResult.getAttribute('href'));
      }
    }
  });

  readerBackBtn.addEventListener('click', readerBack);
  readerAaBtn.addEventListener('click', cycleTextSize);

  readerPrevBtn.addEventListener('click', function () { stepReader(-1); });
  readerNextBtn.addEventListener('click', function () { stepReader(1); });

  readerArticle.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var copyBtn = target.closest('[data-copy]');
    if (copyBtn) { handleCopy(copyBtn); return; }
    var closeBtn = target.closest('[data-action="close-reader"]');
    if (closeBtn) { readerBack(); }
  });

  document.addEventListener('keydown', function (event) {
    if (reader.hidden) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      readerBack();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepReader(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepReader(1);
    }
  });

  window.addEventListener('popstate', onLocationChange);
  window.addEventListener('hashchange', onLocationChange);

  window.addEventListener('online', updateNetDOM);
  window.addEventListener('offline', updateNetDOM);

  // Синхронизация прогресса между вкладками
  window.addEventListener('storage', function (event) {
    if (event.key === STORE_VIEWED) {
      syncViewed();
      updateProgressDOM();
    }
  });

  var scrollTicking = false;
  window.addEventListener('scroll', function () {
    if (scrollTicking) return;
    scrollTicking = true;
    window.requestAnimationFrame(function () {
      scrollTicking = false;
      onScrollSpy();
    });
  }, { passive: true });

  window.addEventListener('resize', function () {
    if (reader.hidden) onScrollSpy();
    else updateTableHints();
  }, { passive: true });

  /* ------------------------------- Запуск --------------------------------- */

  applyTextSize();
  render();
  updateNetDOM();
  registerServiceWorker();
})();
