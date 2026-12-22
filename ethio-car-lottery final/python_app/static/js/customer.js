(function () {
  var bootEl = document.getElementById('app-boot-data');
  var boot = bootEl ? JSON.parse(bootEl.textContent || '{}') : {};
  var lang = (boot.lang === 'am' || boot.lang === 'om') ? boot.lang : 'en';
  var currency = boot.currency || (lang === 'am' ? 'ብር' : 'ETB');
  var serviceFeePerTicket = 0;
  function speakCustomerGuide(step) {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      showCheckoutError('Audio guidance is not supported by this browser.');
      return;
    }
    var lang = String(boot.lang || document.documentElement.lang || 'en').toLower();
    var locale = lang.indexOf('am') === 0 ? 'am-ET' : lang.indexOf('om') === 0 ? 'om-ET' : 'en-US';
    var guides = {
      en: {
        choose: 'Choose Number: select an available ticket, or use Pick a Lucky Number for Me.',
        pay: 'Pay and Upload Receipt: enter buyer details, pay the exact ticket total, then upload a clear receipt.',
        member: 'Member List: open Members and Ticket History to find confirmed ticket holders.'
      },
      am: {
        choose: 'ቁጥር ይምረጡ፦ ነጻ የሆነ ትኬት ይምረጡ ወይም የዕድል ቁጥር ለእኔ ይምረጡ።',
        pay: 'ይክፈሉ እና ደረሰኝ ያስገቡ፦ የገዢውን መረጃ ይሙሉ፣ ትክክለኛውን ድምር ይክፈሉ፣ ከዚያ ግልጽ ደረሰኝ ይስቀሉ።',
        member: 'የአባላት ዝርዝር፦ የተረጋገጡ ተከፋዮችን ለማግኘት አባላት እና የትኬት ታሪክን ይክፈቱ።'
      },
      om: {
        choose: 'Lakkoofsa Filadhu: tikeetii qophaahee filadhu yookaan Lakkoofsa Eebbafamaa Naaf Filadhu.',
        pay: 'Kaffaliitii fi Ragaa Olkaaʻi: odeeffannoo bitataa guuti, kaffaltii sirrii kaffali, ragaa kaffaltii ifaa olkaaʻi.',
        member: 'Tarreeffama Miseensotaa: miseensa fi seenaa tikeetii banuudhaan tikeetii mirkanaaʼe argadhu.'
      }
    };
    var languageGroup = lang.indexOf('am') === 0 ? 'am' : lang.indexOf('om') === 0 ? 'om' : 'en';
    window.speechSynthesis.cancel();
    var utterance = new SpeechSynthesisUtterance(guides[languageGroup][step]);
    utterance.lang = locale;
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
  }
  var lotteries = Array.isArray(boot.lotteries) ? boot.lotteries : [];
  lotteries = lotteries.filter(function (lottery) {
    return String(lottery.operatorEmail || '').trim().length > 0 &&
      (lottery.status || 'active') === 'active';
  });
  var activeLotteryCounter = document.querySelector('[data-platform-stat="active-lotteries"]');
  if (activeLotteryCounter) {
    activeLotteryCounter.setAttribute('data-counter-target', String(lotteries.length));
    activeLotteryCounter.textContent = String(lotteries.length);
  }
  var visibleLotteryIds = new Set(lotteries.map(function (lottery) { return lottery.id; }));
  var lotteryCardsGrid = document.getElementById('lottery-cards-grid');
  if (lotteryCardsGrid) {
    lotteryCardsGrid.querySelectorAll('.lottery-card').forEach(function (card) {
      if (!visibleLotteryIds.has(card.getAttribute('data-lottery-id'))) card.remove();
    });
  }
  document.querySelectorAll('[data-open-checkout]').forEach(function (button) {
    if (visibleLotteryIds.has(button.getAttribute('data-open-checkout'))) return;
    if (lotteries.length > 0) {
      button.setAttribute('data-open-checkout', lotteries[0].id);
    } else {
      button.remove();
    }
  });
  var checkoutLotterySelect = document.getElementById('checkout-lottery-select');
  if (checkoutLotterySelect) {
    Array.from(checkoutLotterySelect.options).forEach(function (option) {
      if (!visibleLotteryIds.has(option.value)) option.remove();
    });
  }
  var t = boot.t || {};
  var lotteryPageText = t.lotteryPage || {};
  var takenMap = boot.takenCombinations || {};
  var pendingMap = boot.pendingCombinations || {};
  var takenTicketNumsMap = boot.takenTicketNumbers || {};
  var pendingTicketNumsMap = boot.pendingTicketNumbers || {};
  var maxParticipantsCap = Number(boot.maxParticipants || 2000);
  var TICKET_GRID_MAX = 2000;
  var LANG_STORAGE_KEY = 'ethio_car_lottery_lang';
  var THEME_STORAGE_KEY = 'ethio_car_lottery_theme';
  var SAVED_STORAGE_KEY = 'ethio_car_lottery_saved';
  var memberRoundSearchInput = document.querySelector('[data-member-round-search]');
  var memberRoundSearchEmpty = document.querySelector('[data-member-round-search-empty]');

  function applyMemberRoundSearch() {
    var query = memberRoundSearchInput ? memberRoundSearchInput.value.trim().toLowerCase() : '';
    var visibleCount = 0;
    document.querySelectorAll('[data-member-round-card]').forEach(function (card) {
      var haystack = (card.getAttribute('data-member-card-search') || '').toLowerCase();
      var matches = !query || haystack.indexOf(query) !== -1;
      card.classList.toggle('hidden', !matches);
      if (matches) visibleCount += 1;
    });
    if (memberRoundSearchEmpty) {
      memberRoundSearchEmpty.classList.toggle('hidden', !query || visibleCount > 0);
    }
  }

  if (memberRoundSearchInput) {
    memberRoundSearchInput.addEventListener('input', applyMemberRoundSearch);
  }

  document.querySelectorAll('[data-open-member-directory]').forEach(function (button) {
    button.addEventListener('click', function () {
      var lotteryId = button.getAttribute('data-open-member-directory');
      var modal = document.querySelector('[data-member-directory-modal="' + lotteryId + '"]');
      if (!modal) return;
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      var search = modal.querySelector('[data-member-search]');
      if (search) {
        search.value = memberRoundSearchInput ? memberRoundSearchInput.value : '';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        search.focus();
      }
    });
  });

  document.querySelectorAll('[data-member-directory-modal]').forEach(function (modal) {
    var closeButtons = modal.querySelectorAll('[data-close-member-directory]');
    var search = modal.querySelector('[data-member-search]');
    var rows = modal.querySelectorAll('[data-member-directory-row]');
    var empty = modal.querySelector('[data-member-search-empty]');

    function closeDirectory() {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }

    closeButtons.forEach(function (button) {
      button.addEventListener('click', closeDirectory);
    });
    modal.addEventListener('click', function (event) {
      if (event.target === modal) closeDirectory();
    });
    if (search) {
      search.addEventListener('input', function () {
        var query = search.value.trim().toLowerCase();
        var visibleCount = 0;
        rows.forEach(function (row) {
          var matches = !query || (row.getAttribute('data-member-search') || '').indexOf(query) !== -1;
          row.classList.toggle('hidden', !matches);
          if (matches) visibleCount += 1;
        });
        if (empty) empty.classList.toggle('hidden', visibleCount > 0);
      });
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('[data-member-directory-modal]').forEach(function (modal) {
      modal.classList.add('hidden');
    });
    if (numberPickerModal) numberPickerModal.classList.add('hidden');
  });

  function formatCurrency(amount) {
    return Math.round(Number(amount) || 0).toLocaleString('en-US') + ' ' + currency;
  }

  function formatTicketNumber3(index) {
    var n = Math.max(1, Math.floor(Number(index || 1)));
    return String(n).padStart(4, '0');
  }

  function parseTicketNumber001To2000(raw) {
    var trimmed = String(raw || '').trim().replace(/^#/, '');
    if (!/^\d{1,4}$/.test(trimmed)) return '';
    var n = Number(trimmed);
    if (!Number.isInteger(n) || n < 1 || n > TICKET_GRID_MAX) return '';
    return formatTicketNumber3(n);
  }

  function formatComboDisplay(combo) {
    var tNum = parseTicketNumber001To2000(combo);
    if (tNum) return '#' + tNum;
    var cleaned = String(combo || '').replace(/^\[|\]$/g, '').trim();
    var parts = cleaned.split(/[\s,\-]+/).filter(Boolean);
    return parts.length === 4 ? '[' + parts.join(' - ') + ']' : cleaned;
  }

  // Persist language across tabs and sync with cookie
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
    document.cookie = LANG_STORAGE_KEY + '=' + lang + '; path=/; max-age=31536000; SameSite=Lax';
  } catch (_) {}

  window.addEventListener('storage', function (e) {
    if (e.key === LANG_STORAGE_KEY && (e.newValue === 'en' || e.newValue === 'am' || e.newValue === 'om') && e.newValue !== lang) {
      var u = new URL(window.location.href);
      u.searchParams.set('lang', e.newValue);
      window.location.href = u.toString();
    }
  });

  document.querySelectorAll('[data-toggle-lang]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var nextLang = btn.getAttribute('data-toggle-lang') || 'en';
      try {
        localStorage.setItem(LANG_STORAGE_KEY, nextLang);
        document.cookie = LANG_STORAGE_KEY + '=' + nextLang + '; path=/; max-age=31536000; SameSite=Lax';
      } catch (_) {}
      var u = new URL(window.location.href);
      u.searchParams.set('lang', nextLang);
      window.location.href = u.toString();
    });
  });

  // Dismiss unauthorized banner
  var dismissUnauth = document.getElementById('dismiss-unauthorized-btn');
  var unauthBanner = document.getElementById('unauthorized-banner');
  if (dismissUnauth && unauthBanner) {
    dismissUnauth.addEventListener('click', function () {
      unauthBanner.classList.add('hidden');
      try {
        var u = new URL(window.location.href);
        u.searchParams.delete('unauthorized');
        window.history.replaceState({}, '', u.toString());
      } catch (_) {}
    });
  }

  // Mobile Menu Drawer
  var mobileMenuBtn = document.getElementById('mobile-menu-btn');
  var mobileDrawer = document.getElementById('mobile-menu-drawer');
  var mobileIconOpen = document.getElementById('mobile-icon-open');
  var mobileIconClose = document.getElementById('mobile-icon-close');
  if (mobileMenuBtn && mobileDrawer) {
    mobileMenuBtn.addEventListener('click', function () {
      var isHidden = mobileDrawer.classList.toggle('hidden');
      mobileMenuBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
      if (mobileIconOpen) mobileIconOpen.classList.toggle('hidden', !isHidden);
      if (mobileIconClose) mobileIconClose.classList.toggle('hidden', isHidden);
    });
  }

  document.querySelectorAll('[data-app-back]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        window.location.assign('/?lang=' + encodeURIComponent(lang));
      }
    });

    var dashboardTicketCards = Array.prototype.slice.call(document.querySelectorAll('[data-dashboard-ticket-card]'));
    var pendingCountEl = document.getElementById('dashboard-pending-count');
    var soldCountEl = document.getElementById('dashboard-sold-count');
    var dashboardPendingCount = dashboardTicketCards.filter(function (card) { return card.getAttribute('data-ticket-status') === 'pending'; }).length;
    var dashboardSoldCount = dashboardTicketCards.filter(function (card) { return card.getAttribute('data-ticket-status') === 'sold'; }).length;
    if (pendingCountEl) pendingCountEl.textContent = String(dashboardPendingCount);
    if (soldCountEl) soldCountEl.textContent = String(dashboardSoldCount);
    document.querySelectorAll('[data-dashboard-ticket-filter]').forEach(function (button) {
      button.addEventListener('click', function () {
        var filter = button.getAttribute('data-dashboard-ticket-filter') || 'all';
        document.querySelectorAll('[data-dashboard-ticket-filter]').forEach(function (b) {
          b.classList.toggle('bg-emerald-600', b === button);
          b.classList.toggle('text-white', b === button);
        });

        var memberRoundSearch = document.querySelector('[data-dashboard-round-search]');
        var memberRoundCards = Array.prototype.slice.call(document.querySelectorAll('[data-dashboard-member-round]'));
        if (memberRoundSearch) {
          memberRoundSearch.addEventListener('input', function () {
            var query = memberRoundSearch.value.trim().toLowerCase();
            memberRoundCards.forEach(function (card) {
              var searchText = (card.getAttribute('data-member-card-search') || '').toLowerCase();
              card.classList.toggle('hidden', Boolean(query) && searchText.indexOf(query) === -1);
            });
          });
        }

        var memberListenButton = document.querySelector('[data-dashboard-member-listen]');
        if (memberListenButton) {
          memberListenButton.addEventListener('click', function () {
            if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
            var message = lang === 'am'
              ? 'የአባላት እና የትኬት ታሪክ፦ የተረጋገጡ ተከፋዮችን ይፈልጉ።'
              : lang === 'om'
                ? 'Miseensota fi seenaa tikeetii: miseensota mirkanaa’an barbaadi.'
                : 'Members and Ticket History: browse confirmed ticket holders.';
            window.speechSynthesis.cancel();
            var utterance = new SpeechSynthesisUtterance(message);
            utterance.lang = lang === 'am' ? 'am-ET' : lang === 'om' ? 'om-ET' : 'en-US';
            window.speechSynthesis.speak(utterance);
          });
        }
        dashboardTicketCards.forEach(function (card) {
          var status = card.getAttribute('data-ticket-status');
          card.classList.toggle('hidden', filter !== 'all' && status !== filter);
        });
      });
    });
  });

  // Smooth Scroll triggers
  document.querySelectorAll('[data-scroll-to]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var targetId = btn.getAttribute('data-scroll-to');
      var el = targetId ? document.getElementById(targetId) : null;
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    });
  });

  if (boot.activeSection) {
    var focusTargetId = boot.activeSection === 'live-draw' ? 'live-draw-stage' : boot.activeSection;
    var focusEl = document.getElementById(focusTargetId);
    if (focusEl) {
      window.requestAnimationFrame(function () {
        focusEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  // Animated Counters
  var prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('[data-counter-target]').forEach(function (el) {
    var target = Number(el.getAttribute('data-counter-target') || '0');
    var suffix = el.getAttribute('data-counter-suffix') || '';
    if (prefersReduced) {
      el.textContent = target.toLocaleString('en-US') + suffix;
      return;
    }
    var started = false;
    var observer = new IntersectionObserver(
      function (entries) {
        if (entries[0] && entries[0].isIntersecting && !started) {
          started = true;
          observer.disconnect();
          var duration = 1100;
          var start = performance.now();
          function step(now) {
            var progress = Math.min((now - start) / duration, 1);
            var eased = 1 - Math.pow(1 - progress, 3);
            var val = Math.round(target * eased);
            el.textContent = val.toLocaleString('en-US') + suffix;
            if (progress < 1) requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(el);
  });

  // Live Countdowns
  var lt = t.lotteries || {};
  function updateCountdowns() {
    var now = Date.now();
    document.querySelectorAll('[data-countdown]').forEach(function (wrap) {
      var iso = wrap.getAttribute('data-countdown');
      var textEl = wrap.querySelector('.countdown-text');
      var timeParts = wrap.querySelectorAll('[data-countdown-part]');
      if (!iso) return;
      var diff = new Date(iso).getTime() - now;
      if (isNaN(diff) || diff <= 0) {
        document.querySelectorAll('[data-open-checkout][data-draw-date]').forEach(function (button) {
          button.disabled = false;
          button.classList.remove('opacity-50', 'cursor-not-allowed');
        });
        if (timeParts.length) {
          timeParts.forEach(function (part) { part.textContent = '--'; });
          var unitsEl = wrap.querySelector('.customer-countdown-units');
          var closedEl = wrap.querySelector('.customer-countdown-expired');
          if (unitsEl) unitsEl.classList.add('hidden');
          if (closedEl) closedEl.classList.remove('hidden');
        } else if (textEl) {
          textEl.textContent = lt.drawClosed || 'Draw Closed';
          textEl.className = 'countdown-text font-mono-tabular text-xs font-medium text-red-600 dark:text-red-400';
        }
        return;
      }
      var days = Math.floor(diff / (1000 * 60 * 60 * 24));
      var hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      var mins = Math.floor((diff / (1000 * 60)) % 60);
      var secs = Math.floor((diff / 1000) % 60);
      document.querySelectorAll('[data-open-checkout][data-draw-date]').forEach(function (button) {
        button.disabled = false;
        button.classList.remove('opacity-50', 'cursor-not-allowed');
      });
      var pad = function (n) {
        return String(n).padStart(2, '0');
      };
      if (timeParts.length) {
        var countdownUnits = wrap.querySelector('.customer-countdown-units');
        var closedLabel = wrap.querySelector('.customer-countdown-expired');
        if (countdownUnits) countdownUnits.classList.remove('hidden');
        if (closedLabel) closedLabel.classList.add('hidden');
        var values = { days: days, hours: hours, minutes: mins, seconds: secs };
        timeParts.forEach(function (part) {
          var key = part.getAttribute('data-countdown-part');
          if (Object.prototype.hasOwnProperty.call(values, key)) part.textContent = pad(values[key]);
        });
        return;
      }
      if (!textEl) return;
      textEl.textContent =
        pad(days) + (lt.days || 'd') + ' : ' +
        pad(hours) + (lt.hours || 'h') + ' : ' +
        pad(mins) + (lt.mins || 'm') + ' : ' +
        pad(secs) + (lt.secs || 's');
    });
  }
  updateCountdowns();
  setInterval(updateCountdowns, 1000);

  // Dark / Light Theme Toggle
  var themeBtn = document.getElementById('theme-toggle-btn');
  var themeIconLight = document.getElementById('theme-icon-light');
  var themeIconDark = document.getElementById('theme-icon-dark');
  function syncThemeUI() {
    var isDark = document.documentElement.classList.contains('dark');
    if (themeIconLight) themeIconLight.classList.toggle('hidden', !isDark);
    if (themeIconDark) themeIconDark.classList.toggle('hidden', isDark);
  }
  syncThemeUI();
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var isDarkNow = document.documentElement.classList.toggle('dark');
      try {
        localStorage.setItem(THEME_STORAGE_KEY, isDarkNow ? 'dark' : 'light');
      } catch (_) {}
      syncThemeUI();
    });
  }

  // Saved Vehicles Bookmarks
  var savedIds = ['land-cruiser-2024'];
  try {
    var storedSaved = localStorage.getItem(SAVED_STORAGE_KEY);
    if (storedSaved) {
      var parsedSaved = JSON.parse(storedSaved);
      if (Array.isArray(parsedSaved)) savedIds = parsedSaved;
    }
  } catch (_) {}

  function syncSavedUI() {
    document.querySelectorAll('[data-toggle-save]').forEach(function (btn) {
      var id = btn.getAttribute('data-toggle-save');
      var isSaved = savedIds.indexOf(id) !== -1;
      var svg = btn.querySelector('svg');
      if (svg) {
        svg.classList.toggle('fill-amber-400', isSaved);
        svg.classList.toggle('text-amber-400', isSaved);
        svg.classList.toggle('text-white', !isSaved);
      }
    });

    var savedCountEl = document.getElementById('dash-count-saved');
    var savedGrid = document.getElementById('dash-saved-grid');
    var savedEmpty = document.getElementById('dash-saved-empty');
    var savedCars = lotteries.filter(function (c) {
      return savedIds.indexOf(c.id) !== -1;
    });
    if (savedCountEl) savedCountEl.textContent = String(savedCars.length);
    if (savedGrid && savedEmpty) {
      while (savedGrid.firstChild) {
        savedGrid.removeChild(savedGrid.firstChild);
      }
      if (savedCars.length === 0) {
        savedEmpty.classList.remove('hidden');
      } else {
        savedEmpty.classList.add('hidden');
        var dt = t.dashboard || {};
        var removeLabel = dt.remove || 'Remove';
        var joinLabel = lt.joinRaffle || 'Join Raffle';

        savedCars.forEach(function (car) {
          var row = document.createElement('div');
          row.className = 'rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-4 flex items-center justify-between gap-4';

          var info = document.createElement('div');
          var titleEl = document.createElement('h3');
          titleEl.className = 'font-display font-semibold text-slate-900 dark:text-white';
          titleEl.textContent = String(car.name || '');
          var metaEl = document.createElement('p');
          metaEl.className = 'font-mono-tabular text-xs text-emerald-600 dark:text-emerald-400 mt-0.5';
          metaEl.textContent = formatCurrency(car.ticketPriceEtb) + ' · ' + String(car.drawDateDisplay || '');
          info.appendChild(titleEl);
          info.appendChild(metaEl);

          var actions = document.createElement('div');
          actions.className = 'flex items-center gap-2 shrink-0';

          var unsaveBtn = document.createElement('button');
          unsaveBtn.type = 'button';
          unsaveBtn.className = 'rounded-lg border border-slate-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer';
          unsaveBtn.textContent = removeLabel;
          unsaveBtn.addEventListener('click', function () {
            toggleSave(car.id);
          });

          var joinBtn = document.createElement('button');
          joinBtn.type = 'button';
          joinBtn.className = 'rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer';
          joinBtn.textContent = joinLabel;
          joinBtn.addEventListener('click', function () {
            openCheckout(car.id);
          });

          actions.appendChild(unsaveBtn);
          actions.appendChild(joinBtn);
          row.appendChild(info);
          row.appendChild(actions);
          savedGrid.appendChild(row);
        });
      }
    }
  }

  function toggleSave(id) {
    if (!id) return;
    var idx = savedIds.indexOf(id);
    if (idx !== -1) savedIds.splice(idx, 1);
    else savedIds.push(id);
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedIds));
    } catch (_) {}
    syncSavedUI();
  }

  document.querySelectorAll('[data-toggle-save]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      toggleSave(btn.getAttribute('data-toggle-save'));
    });
  });

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  syncSavedUI();

  // Active Lotteries Search, Filter, Sort
  var searchInput = document.getElementById('lottery-search-input');
  var sortSelect = document.getElementById('lottery-sort-select');
  var filterBtns = document.querySelectorAll('[data-lottery-filter]');
  var gridEl = document.getElementById('lottery-cards-grid');
  var emptyStateEl = document.getElementById('lottery-empty-state');
  var resetFiltersBtn = document.getElementById('reset-lottery-filters-btn');
  var activeFilter = 'all';

  function applyLotteryFilterAndSort() {
    if (!gridEl) return;
    var cards = Array.prototype.slice.call(gridEl.querySelectorAll('.lottery-card'));
    var q = searchInput ? searchInput.value.trim().toLowerCase() : '';
    var sortBy = sortSelect ? sortSelect.value : 'draw-soonest';

    var visibleCount = 0;
    cards.forEach(function (card) {
      var name = (card.getAttribute('data-name') || '').toLowerCase();
      var trim = (card.getAttribute('data-trim') || '').toLowerCase();
      var category = card.getAttribute('data-category') || '';
      var price = Number(card.getAttribute('data-price') || '0');
      var ratio = Number(card.getAttribute('data-ratio') || '0');

      var matchesQ = !q || name.indexOf(q) !== -1 || trim.indexOf(q) !== -1 || category.toLowerCase().indexOf(q) !== -1;
      var matchesFilter = true;
      if (activeFilter === 'under-400') matchesFilter = price < 400;
      else if (activeFilter === 'closing-soon') matchesFilter = ratio >= 0.75;
      else if (activeFilter === 'flagship') matchesFilter = category === 'Flagship SUV';

      var show = matchesQ && matchesFilter;
      card.classList.toggle('hidden', !show);
      if (show) visibleCount += 1;
    });

    cards.sort(function (a, b) {
      if (sortBy === 'draw-soonest') {
        return new Date(a.getAttribute('data-draw-iso')).getTime() - new Date(b.getAttribute('data-draw-iso')).getTime();
      }
      if (sortBy === 'progress-high') {
        return Number(b.getAttribute('data-ratio')) - Number(a.getAttribute('data-ratio'));
      }
      return Number(a.getAttribute('data-price')) - Number(b.getAttribute('data-price'));
    });
    cards.forEach(function (c) {
      gridEl.appendChild(c);
    });

    if (emptyStateEl) emptyStateEl.classList.toggle('hidden', visibleCount > 0);
    gridEl.classList.toggle('hidden', visibleCount === 0);
  }

  if (searchInput) searchInput.addEventListener('input', applyLotteryFilterAndSort);
  if (sortSelect) sortSelect.addEventListener('change', applyLotteryFilterAndSort);
  filterBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeFilter = btn.getAttribute('data-lottery-filter') || 'all';
      filterBtns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('bg-white', on);
        b.classList.toggle('dark:bg-zinc-800', on);
        b.classList.toggle('text-slate-900', on);
        b.classList.toggle('dark:text-white', on);
        b.classList.toggle('shadow-sm', on);
        b.classList.toggle('text-slate-600', !on);
        b.classList.toggle('dark:text-zinc-400', !on);
      });
      applyLotteryFilterAndSort();
    });
  });
  if (resetFiltersBtn) {
    resetFiltersBtn.addEventListener('click', function () {
      if (searchInput) searchInput.value = '';
      var allBtn = document.querySelector('[data-lottery-filter="all"]');
      if (allBtn) allBtn.click();
    });
  }

  // Transparent Rules Audit Log Toggle
  var toggleAuditBtn = document.getElementById('toggle-audit-btn');
  var auditPanel = document.getElementById('audit-log-panel');
  var auditLabel = document.getElementById('toggle-audit-label');
  var chevDown = document.getElementById('toggle-audit-chev-down');
  var chevUp = document.getElementById('toggle-audit-chev-up');
  if (toggleAuditBtn && auditPanel) {
    toggleAuditBtn.addEventListener('click', function () {
      var isHidden = auditPanel.classList.toggle('hidden');
      if (auditLabel) {
        auditLabel.textContent = isHidden
          ? auditLabel.getAttribute('data-show-text')
          : auditLabel.getAttribute('data-hide-text');
      }
      if (chevDown) chevDown.classList.toggle('hidden', !isHidden);
      if (chevUp) chevUp.classList.toggle('hidden', isHidden);
    });
  }

  // Dashboard Tabs
  var dashTabBtns = document.querySelectorAll('[data-dash-tab]');
  var dashPanels = {
    tickets: document.getElementById('dash-panel-tickets'),
    payments: document.getElementById('dash-panel-payments'),
    saved: document.getElementById('dash-panel-saved'),
  };
  dashTabBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-dash-tab');
      dashTabBtns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('bg-emerald-600', on);
        b.classList.toggle('text-white', on);
        b.classList.toggle('text-slate-600', !on);
        b.classList.toggle('dark:text-zinc-400', !on);
      });
      Object.keys(dashPanels).forEach(function (k) {
        if (dashPanels[k]) dashPanels[k].classList.toggle('hidden', k !== target);
      });
    });
  });

  // FAQ Accordion
  document.querySelectorAll('[data-faq-btn]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-faq-btn');
      var body = document.querySelector('[data-faq-body="' + id + '"]');
      var wasOpen = btn.getAttribute('aria-expanded') === 'true';

      document.querySelectorAll('[data-faq-btn]').forEach(function (other) {
        var oid = other.getAttribute('data-faq-btn');
        var obody = document.querySelector('[data-faq-body="' + oid + '"]');
        var ochev = other.querySelector('.faq-chevron');
        other.setAttribute('aria-expanded', 'false');
        if (obody) obody.classList.add('hidden');
        if (ochev) {
          ochev.classList.remove('rotate-180', 'text-emerald-600', 'dark:text-emerald-400');
          ochev.classList.add('text-slate-500', 'dark:text-zinc-400');
        }
      });

      if (!wasOpen && body) {
        btn.setAttribute('aria-expanded', 'true');
        body.classList.remove('hidden');
        var chev = btn.querySelector('.faq-chevron');
        if (chev) {
          chev.classList.add('rotate-180', 'text-emerald-600', 'dark:text-emerald-400');
          chev.classList.remove('text-slate-500', 'dark:text-zinc-400');
        }
      }
    });
  });

  // Contact Form -> POST /api/contact
  var contactForm = document.getElementById('contact-form');
  var contactErrBox = document.getElementById('contact-error-box');
  var contactSuccessBox = document.getElementById('contact-success-box');
  var contactSuccessMeta = document.getElementById('contact-success-meta');
  var contactResetBtn = document.getElementById('contact-reset-btn');
  var contactSubmitBtn = document.getElementById('contact-submit-btn');
  var contactSubmitLabel = document.getElementById('contact-submit-label');
  var ct = t.contact || {};

  if (contactForm) {
    contactForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var fullName = document.getElementById('contact-name').value.trim();
      var phone = document.getElementById('contact-phone').value.trim();
      var email = document.getElementById('contact-email').value.trim();
      var message = document.getElementById('contact-message').value.trim();

      function showContactErr(msg) {
        if (!contactErrBox) return;
        contactErrBox.textContent = msg;
        contactErrBox.classList.remove('hidden');
      }

      if (fullName.length < 2 || phone.length < 6 || !email || message.length < 2) {
        showContactErr(ct.validationErr || 'Please complete all required fields.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showContactErr(ct.emailErr || 'Please enter a valid email address.');
        return;
      }

      if (contactErrBox) contactErrBox.classList.add('hidden');
      if (contactSubmitBtn) contactSubmitBtn.disabled = true;
      if (contactSubmitLabel) contactSubmitLabel.textContent = ct.sending || 'Sending...';

      try {
        var res = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: fullName, phone: phone, email: email, message: message }),
        });
        if (!res.ok) {
          var errData = await res.json().catch(function () { return {}; });
          throw new Error(errData.detail || 'Submission failed.');
        }
        contactForm.classList.add('hidden');
        if (contactSuccessMeta) contactSuccessMeta.textContent = fullName + ' (' + email + ' · ' + phone + ')';
        if (contactSuccessBox) contactSuccessBox.classList.remove('hidden');
      } catch (err) {
        showContactErr(err.message);
      } finally {
        if (contactSubmitBtn) contactSubmitBtn.disabled = false;
        if (contactSubmitLabel) contactSubmitLabel.textContent = ct.sendMessage || 'Send Message';
      }
    });
  }

  if (contactResetBtn && contactForm && contactSuccessBox) {
    contactResetBtn.addEventListener('click', function () {
      contactForm.reset();
      contactSuccessBox.classList.add('hidden');
      contactForm.classList.remove('hidden');
    });
  }

  // -------------------------------------------------------------------------
  // 3-Step "Complete Your Purchase" Checkout Modal
  // -------------------------------------------------------------------------
  var modal = document.getElementById('checkout-modal');
  var closeCheckoutBtn = document.getElementById('close-checkout-btn');
  var lotterySelect = document.getElementById('checkout-lottery-select');
  var errorBox = document.getElementById('checkout-error-box');
  var vehicleBar = document.getElementById('checkout-vehicle-bar');
  var stepCounterEl = document.getElementById('checkout-step-counter');
  var ticketPickerPanel = document.getElementById('ticket-picker-panel');
  var togglePickerBtn = document.getElementById('toggle-ticket-picker-btn');
  var numberPickerModal = document.getElementById('number-picker-modal');
  var numberPickerContent = document.getElementById('number-picker-content');
  var numberPickerCount = document.getElementById('number-picker-selection-count');
  var pickerDoneBtn = document.getElementById('picker-done-btn');
  var pickerShuffleBtn = document.getElementById('picker-shuffle-btn');
  var closePickerBtn = document.getElementById('close-number-picker-btn');
  var pickerReturnToLanding = false;
  var pickerContinueToCheckout = false;

  if (ticketPickerPanel && numberPickerContent) {
    numberPickerContent.appendChild(ticketPickerPanel);
  }

  var stepPanels = {
    details: document.getElementById('buyer-details-form'),
    payment: document.getElementById('payment-proof-form'),
    confirmed: document.getElementById('checkout-step-confirmed'),
  };

  var GRID_PAGE_SIZE = 40;
  var MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

  function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function hashString32(input) {
    var str = String(input || 'ethio-car');
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }

  function createGridStatusSvg(status) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'h-3 w-3 shrink-0');

    if (status === 'selected') {
      var path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M20 6 9 17l-5-5');
      svg.appendChild(path);
      return svg;
    }
    if (status === 'pending') {
      var circleP = document.createElementNS(ns, 'circle');
      circleP.setAttribute('cx', '12');
      circleP.setAttribute('cy', '12');
      circleP.setAttribute('r', '10');
      var polyP = document.createElementNS(ns, 'polyline');
      polyP.setAttribute('points', '12 6 12 12 16 14');
      svg.appendChild(circleP);
      svg.appendChild(polyP);
      return svg;
    }
    if (status === 'sold') {
      var circleS = document.createElementNS(ns, 'circle');
      circleS.setAttribute('cx', '12');
      circleS.setAttribute('cy', '12');
      circleS.setAttribute('r', '10');
      var pathS = document.createElementNS(ns, 'path');
      pathS.setAttribute('d', 'm4.9 4.9 14.2 14.2');
      svg.appendChild(circleS);
      svg.appendChild(pathS);
      return svg;
    }
    return null;
  }

  function getLotteryFeePerTicket(lottery) {
    if (lottery && lottery.serviceFeeEtb !== undefined && lottery.serviceFeeEtb !== null && !isNaN(Number(lottery.serviceFeeEtb))) {
      return Math.max(0, Number(lottery.serviceFeeEtb));
    }
    return Math.max(0, serviceFeePerTicket);
  }

  var initialAgentCode = '';
  try {
    var urlParams = new URLSearchParams(window.location.search);
    var urlRef = (urlParams.get('ref') || urlParams.get('agent') || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
    if (urlRef) {
      sessionStorage.setItem('tsegaye_ref_code', urlRef);
      initialAgentCode = urlRef;
    } else {
      initialAgentCode = (sessionStorage.getItem('tsegaye_ref_code') || '').trim();
    }
  } catch (_) {}

  var checkoutState = {
    lottery: lotteries[0] || null,
    step: 'details',
    selectedTickets: [],
    targetQty: 0,
    gridFilter: 'all',
    exactSearch: '',
    digitSuffix: 'all',
    gridPage: 1,
    showTicketPicker: true,
    holdSeconds: 600,
    holdInterval: null,
    participantName: '',
    phone: '+251 911 482 910',
    region: 'Addis Ababa',
    registrationToken: '',
    receiptFile: null,
    receiptPreviewUrl: '',
    senderAccountNumber: '',
    paymentChannel: 'Telebirr',
    transactionRef: '',
    agentCode: initialAgentCode,
    receivingAccounts: boot.receivingAccounts || {
      telebirr: { phone: '+251 911 204 800', recipientName: 'Tsegaye Car Lottery' },
      cbe: { accountNumber: '1000482910457', recipientName: 'Tsegaye Car Lottery' },
    },
  };

  var co = t.checkout || {};
  var step1NameInput = document.getElementById('checkout-participant-name');
  var step1PhoneInput = document.getElementById('ethio-phone');
  var step1CountryInput = document.getElementById('checkout-country');
  var step1RegionInput = document.getElementById('checkout-region');
  var senderAccountInput = document.getElementById('sender-account-input');
  var txRefInput = document.getElementById('checkout-tx-ref');
  var agentCodeInput = document.getElementById('checkout-agent-code');
  var channelButtons = document.querySelectorAll('[data-payment-channel]');

  function syncPaymentChannelUI() {
    channelButtons.forEach(function (btn) {
      var ch = btn.getAttribute('data-payment-channel');
      var active = ch === checkoutState.paymentChannel;
      btn.classList.toggle('border-emerald-500', active);
      btn.classList.toggle('bg-emerald-600', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('border-slate-300', !active);
      btn.classList.toggle('dark:border-zinc-700', !active);
      btn.classList.toggle('bg-white', !active);
      btn.classList.toggle('dark:bg-[#090B0E]', !active);
      btn.classList.toggle('text-slate-700', !active);
      btn.classList.toggle('dark:text-zinc-300', !active);
    });
  }
  channelButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      checkoutState.paymentChannel = btn.getAttribute('data-payment-channel') === 'CBE' ? 'CBE' : 'Telebirr';
      syncPaymentChannelUI();
    });
  });

  if (step1NameInput) {
    step1NameInput.addEventListener('input', function () {
      checkoutState.participantName = step1NameInput.value.trim();
      showCheckoutError('');
    });
  }
  if (step1PhoneInput) {
    step1PhoneInput.addEventListener('input', function () {
      checkoutState.phone = step1PhoneInput.value.trim();
      showCheckoutError('');
    });
  }
  if (step1RegionInput) {
    step1RegionInput.addEventListener('change', function () {
      checkoutState.region = step1RegionInput.value;
      showCheckoutError('');
    });
  }
  if (senderAccountInput) {
    senderAccountInput.addEventListener('input', function () {
      checkoutState.senderAccountNumber = senderAccountInput.value.trim();
    });
  }
  if (txRefInput) {
    txRefInput.addEventListener('input', function () {
      var normalized = txRefInput.value.toUpperCase().replace(/\s+/g, '');
      if (txRefInput.value !== normalized) txRefInput.value = normalized;
      checkoutState.transactionRef = normalized;
      showCheckoutError('');
    });
  }
  if (agentCodeInput) {
    agentCodeInput.addEventListener('input', function () {
      var normalized = agentCodeInput.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (agentCodeInput.value !== normalized) agentCodeInput.value = normalized;
      checkoutState.agentCode = normalized;
    });
  }

  function getTakenTicketNumberSet(lotteryId) {
    var list = (takenTicketNumsMap && takenTicketNumsMap[lotteryId]) || [];
    var set = {};
    for (var i = 0; i < list.length; i++) {
      var k = parseTicketNumber001To2000(list[i]);
      if (k) set[k] = true;
    }
    return set;
  }

  function getPendingTicketNumberSet(lotteryId) {
    var list = (pendingTicketNumsMap && pendingTicketNumsMap[lotteryId]) || [];
    var set = {};
    for (var i = 0; i < list.length; i++) {
      var k = parseTicketNumber001To2000(list[i]);
      if (k) set[k] = true;
    }
    return set;
  }

  function getLotteryRemainingSlots(lottery) {
    if (!lottery) return 0;
    var cap = Math.min(Number(lottery.totalTickets || maxParticipantsCap), maxParticipantsCap);
    var sold = Number(lottery.ticketsSold || 0);
    return Math.max(0, cap - sold);
  }

  function getMaxAllowedQty(lottery) {
    return Math.max(1, getLotteryRemainingSlots(lottery));
  }

  function computeGridSoldTicketNumbers(lottery, realPaidSet, pendingSet) {
    var cap = Math.min(Math.max(1, Number(lottery.totalTickets || maxParticipantsCap)), maxParticipantsCap);
    var gridTotal = Math.min(cap, TICKET_GRID_MAX);
    var ticketsSold = Math.min(cap, Math.max(0, Number(lottery.ticketsSold || 0)));
    var remainingCap = Math.max(0, cap - ticketsSold);
    var maxSoldInGrid = Math.max(0, gridTotal - Math.min(gridTotal, remainingCap));
    var scaledTarget = Math.min(maxSoldInGrid, Math.round((ticketsSold / cap) * gridTotal));
    var realPaidKeys = Object.keys(realPaidSet);
    var preSoldNeeded = Math.max(0, scaledTarget - realPaidKeys.length);

    var soldSet = {};
    realPaidKeys.forEach(function (k) { soldSet[k] = true; });
    if (preSoldNeeded <= 0) return soldSet;

    var openPool = [];
    for (var i = 1; i <= gridTotal; i++) {
      var label = formatTicketNumber3(i);
      if (!realPaidSet[label] && !pendingSet[label]) {
        openPool.push(label);
      }
    }
    var remLen = openPool.length;
    if (remLen === 0) return soldSet;

    var count = Math.min(remLen, preSoldNeeded);
    var seed = hashString32(lottery.id || 'ethio-car') % remLen;
    for (var j = 0; j < remLen; j++) {
      if (Math.floor(((j + 1) * count) / remLen) > Math.floor((j * count) / remLen)) {
        soldSet[openPool[(seed + j) % remLen]] = true;
      }
    }
    return soldSet;
  }

  function buildTicketGridCatalog() {
    var lottery = checkoutState.lottery;
    if (!lottery) return [];

    var cap = Math.min(Math.max(1, Number(lottery.totalTickets || maxParticipantsCap)), maxParticipantsCap);
    var gridTotal = Math.min(cap, TICKET_GRID_MAX);
    var realPaidSet = getTakenTicketNumberSet(lottery.id);
    var pendingSet = getPendingTicketNumberSet(lottery.id);
    var soldSet = computeGridSoldTicketNumbers(lottery, realPaidSet, pendingSet);

    var selectedSet = {};
    checkoutState.selectedTickets.forEach(function (num) {
      var k = parseTicketNumber001To2000(num);
      if (k) selectedSet[k] = true;
    });

    var catalog = [];
    for (var idx = 1; idx <= gridTotal; idx++) {
      var label = formatTicketNumber3(idx);
      var status = 'available';
      if (pendingSet[label]) {
        status = 'pending';
      } else if (soldSet[label]) {
        status = 'sold';
      } else if (selectedSet[label]) {
        status = 'selected';
      }
      catalog.push({
        index: idx,
        ticketNumber: label,
        combination: label,
        display: label,
        status: status,
      });
    }
    return catalog;
  }

  function renderPoolCapacity() {
    var capEl = document.getElementById('checkout-pool-capacity');
    if (!capEl || !checkoutState.lottery) return;
    var cap = Math.min(Number(checkoutState.lottery.totalTickets || maxParticipantsCap), maxParticipantsCap);
    var sold = Number(checkoutState.lottery.ticketsSold || 0);
    capEl.textContent = sold.toLocaleString('en-US') + ' / ' + cap.toLocaleString('en-US');
  }

  function syncStepperAndFilterUI() {
    var maxQty = getMaxAllowedQty(checkoutState.lottery);
    if (checkoutState.targetQty > maxQty) checkoutState.targetQty = maxQty;
    if (checkoutState.targetQty < 0) checkoutState.targetQty = 0;
    checkoutState.targetQty = checkoutState.selectedTickets.length;

    var qtyValEl = document.getElementById('qty-value');
    var minusBtn = document.getElementById('qty-minus-btn');
    var plusBtn = document.getElementById('qty-plus-btn');
    var desktopQtyValEl = document.getElementById('desktop-qty-value');
    var desktopMinusBtn = document.getElementById('desktop-qty-minus-btn');
    var desktopPlusBtn = document.getElementById('desktop-qty-plus-btn');
    var quickPickLabel = document.getElementById('quick-pick-label');
    var modalQtyVal = document.getElementById('modal-qty-value');
    var modalMinus = document.getElementById('modal-qty-minus-btn');
    var modalPlus = document.getElementById('modal-qty-plus-btn');

    if (qtyValEl) qtyValEl.textContent = String(checkoutState.targetQty);
    if (minusBtn) minusBtn.disabled = checkoutState.targetQty <= 0;
    if (plusBtn) plusBtn.disabled = checkoutState.targetQty >= maxQty;
    if (desktopQtyValEl) desktopQtyValEl.textContent = String(checkoutState.targetQty);
    if (desktopMinusBtn) desktopMinusBtn.disabled = checkoutState.targetQty <= 0;
    if (desktopPlusBtn) desktopPlusBtn.disabled = checkoutState.targetQty >= maxQty;
    if (modalQtyVal) modalQtyVal.textContent = String(checkoutState.targetQty);
    if (modalMinus) modalMinus.disabled = checkoutState.targetQty <= 0;
    if (modalPlus) modalPlus.disabled = checkoutState.targetQty >= maxQty;
    var step1ContinueBtn = document.getElementById('step1-continue-btn');
    if (step1ContinueBtn) step1ContinueBtn.disabled = checkoutState.selectedTickets.length === 0;
    if (quickPickLabel) {
      quickPickLabel.textContent = co.quickPickBtn || 'Quick Pick';
    }

    var allFilterBtn = document.getElementById('grid-filter-all');
    var availFilterBtn = document.getElementById('grid-filter-avail');
    if (allFilterBtn) {
      var isAll = checkoutState.gridFilter === 'all';
      allFilterBtn.className =
        'rounded-md px-2.5 py-2 font-medium transition-colors cursor-pointer ' +
        (isAll
          ? 'bg-slate-900 text-white dark:bg-zinc-800 dark:text-white'
          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white');
    }
    if (availFilterBtn) {
      var isAvail = checkoutState.gridFilter === 'available';
      availFilterBtn.className =
        'rounded-md px-2.5 py-2 font-medium transition-colors cursor-pointer ' +
        (isAvail
          ? 'bg-emerald-600 text-white'
          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white');
    }

    if (togglePickerBtn) {
      togglePickerBtn.classList.remove('hidden');
      togglePickerBtn.textContent = 'Change numbers';
    }
  }

  function handleToggleGridTicket(item) {
    if (!item || !checkoutState.lottery) return;
    if (item.status === 'pending') {
      showCheckoutError(co.pendingTicketErr || 'This ticket is currently pending payment and cannot be selected.');
      return;
    }
    if (item.status === 'sold') {
      showCheckoutError(co.soldTicketErr || 'This ticket is already sold and cannot be selected.');
      return;
    }
    showCheckoutError('');
    var idx = checkoutState.selectedTickets.indexOf(item.combination);
    if (idx !== -1) {
      checkoutState.selectedTickets.splice(idx, 1);
      checkoutState.targetQty = checkoutState.selectedTickets.length;
      renderTicketGridAndSummary();
      return;
    }
    var remaining = getLotteryRemainingSlots(checkoutState.lottery);
    if (checkoutState.selectedTickets.length + 1 > remaining) {
      showCheckoutError(co.capReachedErr || 'Maximum participant capacity (2,000) reached for this lottery.');
      return;
    }
    checkoutState.selectedTickets.push(item.combination);
    checkoutState.targetQty = checkoutState.selectedTickets.length;
    renderTicketGridAndSummary();
  }

  function renderTicketGrid(catalog) {
    var gridContainer = document.getElementById('ticket-grid-container');
    var gridEmptyEl = document.getElementById('ticket-grid-empty');
    var rangeBarEl = document.getElementById('ticket-range-bar');
    var pageInfoEl = document.getElementById('grid-page-info');
    var prevBtn = document.getElementById('grid-prev-btn');
    var nextBtn = document.getElementById('grid-next-btn');
    if (!gridContainer) return [];

    var exactClean = String(checkoutState.exactSearch || '').trim().replace(/^#/, '');
    var exactDigits = exactClean.replace(/^0+/, '') || (exactClean === '0' ? '0' : '');
    var filtered = catalog.filter(function (item) {
      if (checkoutState.gridFilter === 'available' && item.status !== 'available' && item.status !== 'selected') {
        return false;
      }
      if (checkoutState.digitSuffix !== 'all') {
        if (String(item.index).slice(-1) !== checkoutState.digitSuffix) return false;
      }
      if (exactClean) {
        var idxStr = String(item.index);
        if (item.ticketNumber.indexOf(exactClean) === -1 && idxStr.indexOf(exactDigits) === -1) {
          return false;
        }
      }
      return true;
    });

    if (gridEmptyEl) {
      gridEmptyEl.classList.toggle('hidden', filtered.length > 0);
    }

    var totalPages = Math.max(1, Math.ceil(filtered.length / GRID_PAGE_SIZE));
    if (checkoutState.gridPage > totalPages) checkoutState.gridPage = totalPages;
    if (checkoutState.gridPage < 1) checkoutState.gridPage = 1;

    var start = (checkoutState.gridPage - 1) * GRID_PAGE_SIZE;
    var paged = filtered.slice(start, start + GRID_PAGE_SIZE);

    if (rangeBarEl) {
      while (rangeBarEl.firstChild) {
        rangeBarEl.removeChild(rangeBarEl.firstChild);
      }
      if (catalog.length > GRID_PAGE_SIZE) {
        rangeBarEl.classList.remove('hidden');
        var rangeLabel = document.createElement('span');
        rangeLabel.className = 'text-[11px] font-medium text-slate-500 dark:text-zinc-400 mr-1';
        rangeLabel.textContent = (co.ticketRangeLabel || 'Range') + ':';
        rangeBarEl.appendChild(rangeLabel);

        var numChunks = Math.ceil(Math.min(catalog.length, TICKET_GRID_MAX) / 400);
        var firstShownIdx = paged.length > 0 ? paged[0].index : 1;
        for (var r = 0; r < numChunks; r++) {
          (function (chunkIdx) {
            var rStart = chunkIdx * 400 + 1;
            var rEnd = Math.min(catalog.length, (chunkIdx + 1) * 400);
            var isActive = firstShownIdx >= rStart && firstShownIdx <= rEnd;
            var rBtn = document.createElement('button');
            rBtn.type = 'button';
            rBtn.className =
              'rounded-md border px-2 py-1 font-mono-tabular text-[11px] font-semibold transition-colors cursor-pointer ' +
              (isActive
                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] text-slate-600 dark:text-zinc-400 hover:border-emerald-500 hover:text-slate-900 dark:hover:text-white');
            rBtn.textContent = formatTicketNumber3(rStart) + '–' + formatTicketNumber3(rEnd);
            rBtn.addEventListener('click', function () {
              var targetIdx = -1;
              for (var k = 0; k < filtered.length; k++) {
                if (filtered[k].index >= rStart) {
                  targetIdx = k;
                  break;
                }
              }
              if (targetIdx >= 0) {
                checkoutState.gridPage = Math.floor(targetIdx / GRID_PAGE_SIZE) + 1;
              } else {
                checkoutState.gridFilter = 'all';
                checkoutState.gridPage = Math.floor((rStart - 1) / GRID_PAGE_SIZE) + 1;
              }
              renderTicketGridAndSummary();
            });
            rangeBarEl.appendChild(rBtn);
          })(r);
        }
      } else {
        rangeBarEl.classList.add('hidden');
      }
    }

    while (gridContainer.firstChild) {
      gridContainer.removeChild(gridContainer.firstChild);
    }

    paged.forEach(function (item) {
      var isSelected = item.status === 'selected';
      var isPending = item.status === 'pending';
      var isSold = item.status === 'sold';
      var isBlocked = isPending || isSold;

      var tileClasses = isSelected
        ? 'border-emerald-500 bg-emerald-600 text-white shadow-sm cursor-pointer'
        : isPending
        ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 opacity-85 cursor-not-allowed'
        : isSold
        ? 'border-red-600/60 bg-red-600/10 text-red-700 dark:text-red-300 opacity-75 cursor-not-allowed'
        : 'border-zinc-600 bg-zinc-800/80 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800 cursor-pointer';

      var statusTag = isSelected
        ? co.statusSelectedTag || 'Selected'
        : isPending
        ? co.statusPendingTag || 'Pending'
        : isSold
        ? co.statusSoldTag || 'Sold'
        : co.statusAvailableTag || 'Available';

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = isBlocked;
      btn.setAttribute('aria-disabled', isBlocked ? 'true' : 'false');
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      btn.title = isPending
        ? co.pendingTicketErr || 'Pending payment'
        : isSold
        ? co.soldTicketErr || 'Already sold'
        : '#' + item.ticketNumber;
      btn.setAttribute('data-ticket-number', item.ticketNumber);
      btn.setAttribute('data-status', item.status);
      btn.className =
        'min-h-[52px] rounded-lg border px-2.5 py-2 text-left transition-colors flex items-center justify-between gap-1.5 ' +
        tileClasses;

      var numSpan = document.createElement('span');
      numSpan.className = 'font-mono-tabular text-sm font-bold' + (isSold ? ' line-through' : '');
      numSpan.textContent = item.ticketNumber;
      btn.appendChild(numSpan);

      var badgeSpan = document.createElement('span');
      badgeSpan.className = 'inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide shrink-0';
      var iconEl = createGridStatusSvg(item.status);
      if (iconEl) badgeSpan.appendChild(iconEl);
      var tagText = document.createElement('span');
      tagText.textContent = statusTag;
      badgeSpan.appendChild(tagText);
      btn.appendChild(badgeSpan);

      btn.addEventListener('click', function () {
        handleToggleGridTicket(item);
      });
      gridContainer.appendChild(btn);
    });

    if (pageInfoEl) {
      var sliceSuffix =
        paged.length > 0
          ? ' · ' + paged[0].ticketNumber + '–' + paged[paged.length - 1].ticketNumber
          : '';
      pageInfoEl.textContent =
        (co.pageLabel || 'Page') +
        ' ' +
        checkoutState.gridPage +
        ' ' +
        (co.ofLabel || 'of') +
        ' ' +
        totalPages +
        sliceSuffix;
    }
    if (prevBtn) prevBtn.disabled = checkoutState.gridPage <= 1;
    if (nextBtn) nextBtn.disabled = checkoutState.gridPage >= totalPages;

    return filtered;
  }

  function renderTicketGridAndSummary() {
    syncStepperAndFilterUI();
    var catalog = buildTicketGridCatalog();
    renderTicketGrid(catalog);
    renderSelectionSummary(catalog);
  }

  function getDesktopSpecValue(lottery, property, pattern, fallback) {
    if (lottery && lottery[property] !== undefined && lottery[property] !== null && String(lottery[property]).trim()) {
      return String(lottery[property]).trim();
    }
    var specs = String((lottery && lottery.specs) || '');
    if (pattern) {
      var match = specs.match(pattern);
      if (match) return String(match[1] || match[0]).trim();
    }
    return fallback || lotteryPageText.notListed || 'Not listed';
  }

  function syncDesktopDrawStats(lottery) {
    if (!lottery) return;
    var sold = Math.max(0, Number(lottery.ticketsSold) || 0);
    var total = Math.max(0, Number(lottery.totalTickets) || maxParticipantsCap);
    var percent = total > 0 ? Math.min(100, Math.round((sold / total) * 100)) : 0;
    var soldEl = document.getElementById('desktop-tickets-sold');
    var percentEl = document.getElementById('desktop-tickets-percent');
    var progressEl = document.getElementById('desktop-tickets-progress');
    if (soldEl) soldEl.textContent = sold.toLocaleString('en-US') + ' / ' + total.toLocaleString('en-US');
    if (percentEl) percentEl.textContent = percent + '%';
    if (progressEl) progressEl.style.width = percent + '%';
  }

  function renderDesktopQuickTiles(catalog) {
    var tilesEl = document.getElementById('desktop-number-tiles');
    if (!tilesEl) return;
    var items = Array.isArray(catalog) ? catalog : buildTicketGridCatalog();
    var selectedItems = items.filter(function (item) { return item.status === 'selected'; });
    var availableItems = items.filter(function (item) { return item.status === 'available'; });
    var quickItems = selectedItems.concat(availableItems.slice(0, Math.max(0, 8 - selectedItems.length))).slice(0, 8);
    while (tilesEl.firstChild) tilesEl.removeChild(tilesEl.firstChild);
    if (quickItems.length === 0) {
      var empty = document.createElement('span');
      empty.className = 'desktop-card-note';
      empty.textContent = lotteryPageText.noAvailable || 'No available numbers remain for this draw.';
      tilesEl.appendChild(empty);
      return;
    }
    quickItems.forEach(function (item) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'desktop-number-tile' + (item.status === 'selected' ? ' is-selected' : '');
      button.setAttribute('data-status', item.status);
      button.textContent = item.ticketNumber;
      button.setAttribute(
        'aria-label',
        (item.status === 'selected'
          ? (lotteryPageText.deselectTicket || 'Deselect ticket')
          : (lotteryPageText.selectTicket || 'Select ticket')) + ' ' + item.ticketNumber
      );
      button.setAttribute('aria-pressed', item.status === 'selected' ? 'true' : 'false');
      button.addEventListener('click', function () {
        handleToggleGridTicket(item);
      });
      tilesEl.appendChild(button);
    });
  }

  function renderDesktopEntrySummary(catalog) {
    var countEl = document.getElementById('desktop-entry-count');
    var unitEl = document.getElementById('desktop-entry-unit-price');
    var totalEl = document.getElementById('desktop-entry-total');
    var pillsEl = document.getElementById('desktop-selected-numbers');
    var proceedBtn = document.getElementById('desktop-proceed-btn');
    var qtyEl = document.getElementById('desktop-qty-value');
    if (!checkoutState.lottery) return;

    var qty = checkoutState.selectedTickets.length;
    var unitPrice = Number(checkoutState.lottery.ticketPriceEtb) || 0;
    var fee = getLotteryFeePerTicket(checkoutState.lottery);
    if (countEl) countEl.textContent = String(qty);
    if (unitEl) unitEl.textContent = formatCurrency(unitPrice);
    if (totalEl) totalEl.textContent = formatCurrency(qty * (unitPrice + fee));
    if (qtyEl) qtyEl.textContent = String(checkoutState.targetQty);
    if (proceedBtn) proceedBtn.setAttribute('data-open-checkout', checkoutState.lottery.id);

    if (pillsEl) {
      while (pillsEl.firstChild) pillsEl.removeChild(pillsEl.firstChild);
      if (qty === 0) {
        var empty = document.createElement('span');
        empty.textContent = lotteryPageText.chooseLuckyPlaceholder || 'Choose your lucky numbers';
        pillsEl.appendChild(empty);
      } else {
        var ticketNumbers = {};
        (Array.isArray(catalog) ? catalog : buildTicketGridCatalog()).forEach(function (item) {
          ticketNumbers[item.combination] = item.ticketNumber;
        });
        checkoutState.selectedTickets.forEach(function (number) {
          var pill = document.createElement('span');
          pill.textContent = '#' + (ticketNumbers[number] || number);
          pillsEl.appendChild(pill);
        });
      }
    }
    renderDesktopQuickTiles(catalog);
  }

  var desktopCarouselIndex = 0;

  function updateDesktopShowcase(index, preserveSelection) {
    if (lotteries.length === 0 || !document.querySelector('.desktop-lottery-experience')) return;
    desktopCarouselIndex = (index + lotteries.length) % lotteries.length;
    var lottery = lotteries[desktopCarouselIndex];
    if (!lottery) return;
    var changed = !checkoutState.lottery || checkoutState.lottery.id !== lottery.id;
    checkoutState.lottery = lottery;
    if (changed && !preserveSelection) {
      checkoutState.selectedTickets = [];
      checkoutState.targetQty = 0;
      checkoutState.gridPage = 1;
      showCheckoutError('');
      if (lotterySelect) lotterySelect.value = lottery.id;
    }

    var title = String(lottery.name || '');
    var subtitle = [lottery.trim || lottery.category || '', lottery.carModelYear || ''].filter(Boolean).join(' · ');
    var image = document.getElementById('desktop-vehicle-image');
    var titleEl = document.getElementById('desktop-featured-name');
    var subtitleEl = document.getElementById('desktop-featured-subtitle');
    var drawNameEl = document.getElementById('desktop-draw-vehicle');
    var drawSubtitleEl = document.getElementById('desktop-draw-subtitle');
    var countdown = document.getElementById('desktop-countdown');
    if (image) {
      image.src = lottery.image || '';
      image.alt = title + (subtitle ? ' ' + subtitle : '');
    }
    if (titleEl) titleEl.textContent = title;
    if (subtitleEl) subtitleEl.textContent = subtitle;
    if (drawNameEl) drawNameEl.textContent = title;
    if (drawSubtitleEl) drawSubtitleEl.textContent = subtitle;
    if (countdown) {
      countdown.setAttribute('data-countdown', lottery.drawDateIso || '');
      updateCountdowns();
    }

    var specsText = String(lottery.specs || '');
    var enginePattern = /\b(?:\d+(?:\.\d+)?\s?L(?:\s+\w+){0,3}|V\d(?:\s+\w+){0,3})\b/i;
    var engine = getDesktopSpecValue(lottery, 'engine', enginePattern);
    var yearMatch = String(lottery.carModelYear || title).match(/\b(?:19|20)\d{2}\b/);
    var year = String((yearMatch && yearMatch[0]) || lotteryPageText.notListed || 'Not listed');
    var transmission = getDesktopSpecValue(lottery, 'transmission', /\b(automatic|manual|CVT|DCT|AMT)\b/i);
    var fuel = getDesktopSpecValue(lottery, 'fuelType', /\b(hybrid|electric|diesel|petrol|gasoline)\b/i);
    var speed = getDesktopSpecValue(lottery, 'maxSpeed', /\b(\d{2,3}\s?(?:km\/h|mph))\b/i);
    var seats = getDesktopSpecValue(lottery, 'seats', /\b(\d+\s?seats?)\b/i);
    [
      ['desktop-spec-engine', engine],
      ['desktop-spec-year', year],
      ['desktop-spec-transmission', transmission],
      ['desktop-spec-fuel', fuel],
      ['desktop-spec-speed', speed],
      ['desktop-spec-seats', seats],
    ].forEach(function (entry) {
      var el = document.getElementById(entry[0]);
      if (el) el.textContent = entry[1] || lotteryPageText.notListed || 'Not listed';
    });

    document.querySelectorAll('[data-desktop-carousel-dot]').forEach(function (dot) {
      var active = Number(dot.getAttribute('data-desktop-carousel-dot')) === desktopCarouselIndex;
      dot.classList.toggle('is-active', active);
      dot.setAttribute('aria-current', active ? 'true' : 'false');
    });
    syncDesktopDrawStats(lottery);
    renderPoolCapacity();
    renderTicketGridAndSummary();
    updateHeaderSubtitle();
    if (changed && !preserveSelection) refreshLotteryAvailability(lottery.id);
  }

  var desktopCarouselPrev = document.getElementById('desktop-carousel-prev');
  var desktopCarouselNext = document.getElementById('desktop-carousel-next');
  if (desktopCarouselPrev) {
    desktopCarouselPrev.addEventListener('click', function () {
      updateDesktopShowcase(desktopCarouselIndex - 1, false);
    });
  }
  if (desktopCarouselNext) {
    desktopCarouselNext.addEventListener('click', function () {
      updateDesktopShowcase(desktopCarouselIndex + 1, false);
    });
  }
  document.querySelectorAll('[data-desktop-carousel-dot]').forEach(function (dot) {
    dot.addEventListener('click', function () {
      updateDesktopShowcase(Number(dot.getAttribute('data-desktop-carousel-dot')), false);
    });
  });
  ['desktop-get-tickets-btn', 'desktop-open-picker-btn'].forEach(function (id) {
    var button = document.getElementById(id);
    if (button) button.addEventListener('click', function () {
      if (checkoutState.lottery) openNumberPicker(checkoutState.lottery.id, true);
    });
  });
  var desktopProceedBtn = document.getElementById('desktop-proceed-btn');
  if (desktopProceedBtn) {
    desktopProceedBtn.addEventListener('click', function () {
      if (checkoutState.lottery) openCheckout(checkoutState.lottery.id);
    });
  }
  var desktopQuickPickBtn = document.getElementById('desktop-quick-pick-btn');
  if (desktopQuickPickBtn) {
    desktopQuickPickBtn.addEventListener('click', function () {
      runQuickPick(true);
    });
  }

  async function refreshReceivingAccounts() {
    try {
      var res = await fetch('/api/telebirr/config');
      if (!res.ok) return;
      var data = await res.json();
      if (data && data.receivingAccounts) {
        checkoutState.receivingAccounts = data.receivingAccounts;
        var tbPhoneEl = document.getElementById('receive-telebirr-phone');
        var tbNameEl = document.getElementById('receive-telebirr-name');
        var cbeAcctEl = document.getElementById('receive-cbe-account');
        var cbeNameEl = document.getElementById('receive-cbe-name');
        if (tbPhoneEl && data.receivingAccounts.telebirr) {
          tbPhoneEl.textContent = data.receivingAccounts.telebirr.phone || '';
        }
        if (tbNameEl && data.receivingAccounts.telebirr) {
          tbNameEl.textContent = data.receivingAccounts.telebirr.recipientName || '';
        }
        if (cbeAcctEl && data.receivingAccounts.cbe) {
          cbeAcctEl.textContent = data.receivingAccounts.cbe.accountNumber || '';
        }
        if (cbeNameEl && data.receivingAccounts.cbe) {
          cbeNameEl.textContent = data.receivingAccounts.cbe.recipientName || '';
        }
      }
    } catch (_) {}
  }

  async function refreshLotteryAvailability(lotteryId) {
    if (!lotteryId) return;
    try {
      var res = await fetch('/api/lotteries/' + encodeURIComponent(lotteryId) + '/availability');
      if (!res.ok) return;
      var data = await res.json();
      takenMap[lotteryId] = Array.isArray(data.takenCombinations) ? data.takenCombinations : [];
      pendingMap[lotteryId] = Array.isArray(data.pendingCombinations) ? data.pendingCombinations : [];
      takenTicketNumsMap[lotteryId] = Array.isArray(data.takenTicketNumbers) ? data.takenTicketNumbers : [];
      pendingTicketNumsMap[lotteryId] = Array.isArray(data.pendingTicketNumbers) ? data.pendingTicketNumbers : [];
      if (checkoutState.lottery && checkoutState.lottery.id === lotteryId) {
        checkoutState.lottery.ticketsSold = Number(data.ticketsSold || checkoutState.lottery.ticketsSold);
        checkoutState.lottery.totalTickets = Number(data.totalTickets || checkoutState.lottery.totalTickets);
        syncDesktopDrawStats(checkoutState.lottery);
        var realPaidSet = getTakenTicketNumberSet(lotteryId);
        var pendingSet = getPendingTicketNumberSet(lotteryId);
        var soldSet = computeGridSoldTicketNumbers(checkoutState.lottery, realPaidSet, pendingSet);
        checkoutState.selectedTickets = checkoutState.selectedTickets.filter(function (c) {
          var k = parseTicketNumber001To2000(c);
          return k && !soldSet[k] && !pendingSet[k];
        });
        renderPoolCapacity();
        renderTicketGridAndSummary();
      }
    } catch (_) {}
  }

  function showCheckoutError(msg) {
    var storefrontError = document.getElementById('storefront-action-error');
    var pickerError = document.getElementById('number-picker-error');
    if (!msg) {
      if (errorBox) {
        errorBox.classList.add('hidden');
        errorBox.textContent = '';
      }
      if (storefrontError) {
        storefrontError.classList.add('hidden');
        storefrontError.textContent = '';
      }
      if (pickerError) {
        pickerError.classList.add('hidden');
        pickerError.textContent = '';
      }
    } else {
      if (errorBox) {
        errorBox.textContent = msg;
        errorBox.classList.remove('hidden');
      }
      if (storefrontError) {
        storefrontError.textContent = msg;
        storefrontError.classList.remove('hidden');
      }
      if (pickerError && numberPickerModal && !numberPickerModal.classList.contains('hidden')) {
        pickerError.textContent = msg;
        pickerError.classList.remove('hidden');
      }
    }
  }

  function updateHeaderSubtitle() {
    var sub = document.getElementById('checkout-subtitle');
    var nameEl = document.getElementById('step1-lottery-name');
    if (!checkoutState.lottery) return;
    if (sub) {
      sub.textContent =
        checkoutState.lottery.name +
        ' · ' +
        formatCurrency(checkoutState.lottery.ticketPriceEtb) +
        ' ' +
        (co.perTicket || 'per ticket');
    }
    if (nameEl) {
      nameEl.textContent = checkoutState.lottery.name;
    }
  }

  function clearAttachedReceipt() {
    if (checkoutState.receiptPreviewUrl) {
      try { URL.revokeObjectURL(checkoutState.receiptPreviewUrl); } catch (_) {}
    }
    checkoutState.receiptFile = null;
    checkoutState.receiptPreviewUrl = '';
    var dropzone = document.getElementById('receipt-dropzone');
    var previewCard = document.getElementById('receipt-preview-card');
    var previewImg = document.getElementById('receipt-preview-img');
    if (dropzone) dropzone.classList.remove('hidden');
    if (previewCard) previewCard.classList.add('hidden');
    if (previewImg) previewImg.src = '';
  }

  function attachReceiptFile(file) {
    if (!file) return;
    var nameLower = (file.name || '').toLowerCase();
    var validMime =
      file.type === 'image/png' ||
      file.type === 'image/jpeg' ||
      nameLower.endsWith('.png') ||
      nameLower.endsWith('.jpg') ||
      nameLower.endsWith('.jpeg');
    if (!validMime) {
      showCheckoutError(co.receiptInvalidTypeErr || 'Only PNG or JPG/JPEG receipt images are accepted.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_RECEIPT_BYTES) {
      showCheckoutError(co.receiptTooLargeErr || 'Receipt image must be 10MB or smaller.');
      return;
    }
    showCheckoutError('');
    if (checkoutState.receiptPreviewUrl) {
      try { URL.revokeObjectURL(checkoutState.receiptPreviewUrl); } catch (_) {}
    }
    checkoutState.receiptFile = file;
    checkoutState.receiptPreviewUrl = URL.createObjectURL(file);

    var dropzone = document.getElementById('receipt-dropzone');
    var previewCard = document.getElementById('receipt-preview-card');
    var previewImg = document.getElementById('receipt-preview-img');
    var nameEl = document.getElementById('receipt-file-name');
    var sizeEl = document.getElementById('receipt-file-size');

    if (previewImg) previewImg.src = checkoutState.receiptPreviewUrl;
    if (nameEl) nameEl.textContent = file.name;
    if (sizeEl) sizeEl.textContent = formatFileSize(file.size);
    if (dropzone) dropzone.classList.add('hidden');
    if (previewCard) previewCard.classList.remove('hidden');
  }

  function renderStep2Brief() {
    if (!checkoutState.lottery) return;
    var catalog = buildTicketGridCatalog();
    var ticketNumByCombo = {};
    catalog.forEach(function (item) {
      ticketNumByCombo[item.combination] = item.ticketNumber;
    });
    var chosenNums = checkoutState.selectedTickets.map(function (c) {
      return ticketNumByCombo[c] || formatComboDisplay(c);
    });
    var qty = checkoutState.selectedTickets.length;
    var feeRate = getLotteryFeePerTicket(checkoutState.lottery);
    var subtotal = qty * checkoutState.lottery.ticketPriceEtb;
    var fee = qty * feeRate;
    var total = subtotal + fee;

    var briefEl = document.getElementById('step2-order-brief');
    var subEl = document.getElementById('step2-base-subtotal');
    var feeEl = document.getElementById('step2-service-fee');
    var totalEl = document.getElementById('step2-total-payable');
    if (briefEl) {
      briefEl.textContent =
        checkoutState.lottery.name +
        ' · ' +
        qty +
        ' ' +
        (co.summaryTicketsCount || 'Selected Tickets').toLowerCase() +
        ' (' +
        chosenNums.join(', ') +
        ')';
    }
    if (subEl) subEl.textContent = formatCurrency(subtotal);
    if (feeEl) feeEl.textContent = formatCurrency(fee);
    if (totalEl) {
      totalEl.textContent = formatCurrency(total);
    }
  }

  function setStep(nextStep) {
    checkoutState.step = nextStep;
    showCheckoutError('');
    Object.keys(stepPanels).forEach(function (k) {
      if (stepPanels[k]) stepPanels[k].classList.toggle('hidden', k !== nextStep);
    });
    if (vehicleBar) vehicleBar.classList.toggle('hidden', nextStep !== 'details');

    var order = ['details', 'payment', 'confirmed'];
    var activeIdx = order.indexOf(nextStep);
    if (stepCounterEl) {
      var tpl = co.stepOfLabel || 'Step {step} of 3';
      stepCounterEl.textContent = tpl.replace('{step}', String(activeIdx + 1));
    }

    document.querySelectorAll('.step-pill').forEach(function (pill) {
      var pName = pill.getAttribute('data-step-pill');
      var idx = order.indexOf(pName);
      var isCurrent = pName === nextStep;
      var isDone = idx < activeIdx || nextStep === 'confirmed';
      pill.className =
        'step-pill py-2 px-2 rounded-md text-center font-medium whitespace-nowrap truncate ' +
        (isCurrent
          ? 'bg-emerald-600 text-white'
          : isDone
          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
          : 'text-slate-500 dark:text-zinc-500');
    });

    if (checkoutState.holdInterval) {
      clearInterval(checkoutState.holdInterval);
      checkoutState.holdInterval = null;
    }
    if (nextStep !== 'confirmed') {
      if (nextStep === 'details') {
        renderPoolCapacity();
        renderTicketGridAndSummary();
        if (checkoutState.lottery) refreshLotteryAvailability(checkoutState.lottery.id);
      }
      if (nextStep === 'payment') {
        renderStep2Brief();
      }
      checkoutState.holdInterval = setInterval(function () {
        if (checkoutState.holdSeconds > 0) checkoutState.holdSeconds -= 1;
        var el = document.getElementById('checkout-hold-timer');
        if (el) {
          var m = Math.floor(checkoutState.holdSeconds / 60);
          var s = checkoutState.holdSeconds % 60;
          el.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
        }
      }, 1000);
    }
  }

  function renderSelectionSummary(catalog) {
    if (!checkoutState.lottery) return;
    var itemsCatalog = Array.isArray(catalog) ? catalog : buildTicketGridCatalog();
    var ticketNumByCombo = {};
    itemsCatalog.forEach(function (item) {
      ticketNumByCombo[item.combination] = item.ticketNumber;
    });

    var qty = checkoutState.selectedTickets.length;
    var feeRate = getLotteryFeePerTicket(checkoutState.lottery);
    var subtotal = qty * checkoutState.lottery.ticketPriceEtb;
    var fee = qty * feeRate;
    var total = subtotal + fee;

    var countEl = document.getElementById('reserved-count');
    if (countEl) countEl.textContent = String(qty);

    var pillsEl = document.getElementById('reserved-list-pills');
    if (pillsEl) {
      while (pillsEl.firstChild) {
        pillsEl.removeChild(pillsEl.firstChild);
      }
      if (qty === 0) {
        var emptySpan = document.createElement('span');
        emptySpan.className = 'text-slate-500 dark:text-zinc-400 font-normal';
        emptySpan.textContent = co.noneSelected || 'None selected';
        pillsEl.appendChild(emptySpan);
      } else {
        checkoutState.selectedTickets.forEach(function (ticketNum) {
          var pill = document.createElement('span');
          pill.className =
            'inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300';
          var labelSpan = document.createElement('span');
          labelSpan.textContent = '#' + ticketNum;
          var removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.setAttribute('aria-label', 'Remove ' + ticketNum);
          removeBtn.className = 'hover:text-red-500 cursor-pointer leading-none ml-0.5';
          removeBtn.textContent = '×';
          removeBtn.addEventListener('click', function () {
            checkoutState.selectedTickets = checkoutState.selectedTickets.filter(function (c) {
              return c !== ticketNum;
            });
            showCheckoutError('');
            renderTicketGridAndSummary();
          });
          pill.appendChild(labelSpan);
          pill.appendChild(removeBtn);
          pillsEl.appendChild(pill);
        });
      }
    }
    var step1SubEl = document.getElementById('step1-base-subtotal');
    if (step1SubEl) step1SubEl.textContent = formatCurrency(subtotal);
    var modalSummaryEl = document.getElementById('modal-ticket-summary');
    if (modalSummaryEl) {
      modalSummaryEl.textContent =
        qty + (qty === 1 ? ' Ticket • ' : ' Tickets • ') +
        formatCurrency(subtotal);
    }
    var priceBreakdownEl = document.getElementById('step1-ticket-price-breakdown');
    if (priceBreakdownEl) {
      priceBreakdownEl.textContent =
        qty + (qty === 1 ? ' Ticket × ' : ' Tickets × ') +
        formatCurrency(checkoutState.lottery.ticketPriceEtb);
    }
    var step1FeeEl = document.getElementById('step1-service-fee');
    if (step1FeeEl) step1FeeEl.textContent = formatCurrency(fee);
    var step1RateNote = document.getElementById('step1-fee-rate-note');
    if (step1RateNote) step1RateNote.textContent = formatCurrency(feeRate);
    var step1TotalEl = document.getElementById('step1-total-price');
    if (step1TotalEl) step1TotalEl.textContent = formatCurrency(total);
    var feeNoteEl = document.getElementById('reserved-fee-note');
    if (feeNoteEl) {
      feeNoteEl.textContent = qty > 0 ? formatCurrency(subtotal) + ' + ' + formatCurrency(fee) : '';
    }
    var mainPillsEl = document.getElementById('main-selected-numbers');
    if (mainPillsEl) {
      while (mainPillsEl.firstChild) mainPillsEl.removeChild(mainPillsEl.firstChild);
      if (qty === 0) {
        var emptySelection = document.createElement('span');
        emptySelection.className = 'customer-empty-selection';
        emptySelection.textContent = lotteryPageText.chooseNumbers || 'Choose numbers';
        mainPillsEl.appendChild(emptySelection);
      } else {
        checkoutState.selectedTickets.forEach(function (ticketNum) {
          var mainPill = document.createElement('span');
          mainPill.className = 'customer-selected-pill';
          mainPill.textContent = ticketNum;
          mainPillsEl.appendChild(mainPill);
        });
      }
    }
    var mainPriceEl = document.getElementById('featured-ticket-price');
    if (mainPriceEl) mainPriceEl.textContent = formatCurrency(checkoutState.lottery.ticketPriceEtb);
    var mainNameEl = document.getElementById('featured-car-name');
    if (mainNameEl) mainNameEl.textContent = checkoutState.lottery.name || '';
    var mainColorEl = document.getElementById('featured-car-color');
    if (mainColorEl) {
      mainColorEl.textContent = checkoutState.lottery.trim || checkoutState.lottery.category || '';
    }
    renderDesktopEntrySummary(itemsCatalog);
    if (numberPickerCount) {
      var targetQty = Math.max(1, Number(checkoutState.targetQty || 1));
      numberPickerCount.textContent =
        'Select ' + targetQty + (targetQty === 1 ? ' number' : ' numbers') +
        ' (' + qty + '/' + targetQty + ' selected)';
    }
    if (qty === checkoutState.targetQty) {
      var pickerError = document.getElementById('number-picker-error');
      if (pickerError) pickerError.classList.add('hidden');
    }
  }

  function setupTelegramContactHelper() {
    var shareBtn = document.getElementById('telegram-share-phone-btn');
    var noticeEl = document.getElementById('telegram-phone-notice');
    if (step1PhoneInput && step1PhoneInput.readOnly) {
      if (shareBtn) shareBtn.classList.add('hidden');
      return;
    }
    var tg = window.Telegram && window.Telegram.WebApp;
    if (!shareBtn || !tg || typeof tg.requestContact !== 'function') return;
    shareBtn.classList.remove('hidden');

    if (shareBtn.getAttribute('data-bound') === '1') return;
    shareBtn.setAttribute('data-bound', '1');
    shareBtn.addEventListener('click', function () {
      var extractPhone = function (payload) {
        if (!payload || typeof payload !== 'object') return '';
        var raw =
          (payload.contact && payload.contact.phone_number) ||
          (payload.responseUnsafe && payload.responseUnsafe.contact && payload.responseUnsafe.contact.phone_number) ||
          payload.phone_number ||
          '';
        return typeof raw === 'string' ? raw.trim() : '';
      };
      var applySharedPhone = function (phone) {
        if (!phone) return;
        var norm = phone.charAt(0) === '+' ? phone : '+' + phone;
        checkoutState.phone = norm;
        if (step1PhoneInput) step1PhoneInput.value = norm;
        if (noticeEl) {
          noticeEl.textContent = co.telegramSharedOk || 'Phone number filled from Telegram.';
          noticeEl.classList.remove('hidden');
        }
      };
      var onEv = function (ev) {
        applySharedPhone(extractPhone(ev));
        if (typeof tg.offEvent === 'function') tg.offEvent('contactRequested', onEv);
      };
      if (typeof tg.onEvent === 'function') tg.onEvent('contactRequested', onEv);
      try {
        tg.requestContact(function (ok, ev) {
          if (ok) applySharedPhone(extractPhone(ev));
        });
      } catch (_) {}
    });
  }

  var pendingCheckoutLotteryId = null;
  var pendingCheckoutStorageKey = 'customer-pending-checkout-lottery';

  function openNumberPicker(lotteryId, returnToLanding, continueToCheckout) {
    if (!numberPickerModal || lotteries.length === 0) return;
    var found = lotteries.find(function (lottery) {
      return lottery.id === lotteryId;
    }) || lotteries[0];
    var changedLottery = !checkoutState.lottery || checkoutState.lottery.id !== found.id;
    checkoutState.lottery = found;
    if (changedLottery) {
      checkoutState.selectedTickets = [];
      checkoutState.targetQty = 0;
      checkoutState.gridPage = 1;
      try {
        var pendingLotteryId = window.sessionStorage.getItem(pendingCheckoutStorageKey);
        var pendingTicketsRaw = window.sessionStorage.getItem('tsegaye_pending_tickets');
        var pendingTickets = pendingTicketsRaw ? JSON.parse(pendingTicketsRaw) : [];
        if (
          pendingLotteryId === found.id &&
          Array.isArray(pendingTickets) &&
          pendingTickets.length > 0
        ) {
          checkoutState.selectedTickets = pendingTickets;
          checkoutState.targetQty = pendingTickets.length;
        }
      } catch (_) {}
    }
    pickerReturnToLanding = Boolean(returnToLanding);
    pickerContinueToCheckout = Boolean(continueToCheckout);
    checkoutState.showTicketPicker = true;
    if (lotterySelect) lotterySelect.value = found.id;
    var pickerError = document.getElementById('number-picker-error');
    if (pickerError) {
      pickerError.textContent = '';
      pickerError.classList.add('hidden');
    }
    numberPickerModal.classList.remove('hidden');
    renderPoolCapacity();
    renderTicketGridAndSummary();
    refreshLotteryAvailability(found.id);
  }

  function closeNumberPicker() {
    if (numberPickerModal) numberPickerModal.classList.add('hidden');
    pickerReturnToLanding = false;
    pickerContinueToCheckout = false;
  }

  var openPickerButton = document.getElementById('open-number-picker-btn');
  if (openPickerButton) {
    openPickerButton.addEventListener('click', function () {
      var featuredId = openPickerButton.closest('[data-featured-lottery]');
      openNumberPicker(featuredId ? featuredId.getAttribute('data-featured-lottery') : null, true);
    });
  }
  if (closePickerBtn) closePickerBtn.addEventListener('click', closeNumberPicker);
  if (pickerDoneBtn) {
    pickerDoneBtn.addEventListener('click', function () {
      var pickerError = document.getElementById('number-picker-error');
      if (checkoutState.selectedTickets.length === 0) {
        if (pickerError) {
          pickerError.textContent = co.selectTicketFirstErr || 'Please select at least 1 ticket.';
          pickerError.classList.remove('hidden');
        }
        return;
      }
      if (checkoutState.selectedTickets.length !== checkoutState.targetQty) {
        if (pickerError) {
          pickerError.textContent = 'Select exactly ' + checkoutState.targetQty +
            (checkoutState.targetQty === 1 ? ' ticket to continue.' : ' tickets to continue.');
          pickerError.classList.remove('hidden');
        }
        return;
      }
      if (pickerError) pickerError.classList.add('hidden');
      var isLandingPicker = pickerReturnToLanding;
      var continueToCheckout = pickerContinueToCheckout;
      closeNumberPicker();
      if (isLandingPicker) {
        if (checkoutState.holdInterval) {
          clearInterval(checkoutState.holdInterval);
          checkoutState.holdInterval = null;
        }
      }
      if (continueToCheckout) {
        try {
          window.sessionStorage.setItem(
            'tsegaye_pending_tickets',
            JSON.stringify(checkoutState.selectedTickets)
          );
        } catch (_) {}
        openCheckout(checkoutState.lottery && checkoutState.lottery.id);
      }
    });
  }
  if (pickerShuffleBtn) {
    pickerShuffleBtn.addEventListener('click', function () {
      runQuickPick(true);
    });
  }
  if (numberPickerModal) {
    numberPickerModal.addEventListener('click', function (event) {
      if (event.target === numberPickerModal) closeNumberPicker();
    });
  }

  function openCheckout(lotteryId) {
    if (!modal || lotteries.length === 0) return;
    var found =
      lotteries.find(function (l) {
        return l.id === lotteryId;
      }) || lotteries[0];
    var cust = customerSessionState && customerSessionState.authenticated ? customerSessionState.customer : null;
    if (!cust) {
      if (
        checkoutState.lottery &&
        checkoutState.lottery.id === found.id &&
        checkoutState.selectedTickets.length > 0
      ) {
        pendingCheckoutLotteryId = found.id;
        openAuthModal('login', (ca && ca.authRequiredNotice) || 'Please login or register to select and buy tickets.');
      } else {
        openNumberPicker(found.id, true, true);
      }
      try {
        window.sessionStorage.setItem(pendingCheckoutStorageKey, found.id);
      } catch (_) {}
      return;
    }
    var keepSelection = checkoutState.lottery && checkoutState.lottery.id === found.id;
    checkoutState.lottery = found;
    if (!keepSelection) {
      checkoutState.selectedTickets = [];
      checkoutState.targetQty = 0;
    }
    checkoutState.gridFilter = 'all';
    checkoutState.exactSearch = '';
    checkoutState.digitSuffix = 'all';
    checkoutState.gridPage = 1;
    checkoutState.showTicketPicker = true;
    checkoutState.holdSeconds = 600;
    checkoutState.registrationToken = '';
    checkoutState.paymentChannel = 'Telebirr';
    checkoutState.transactionRef = '';
    var exactSearchEl = document.getElementById('ticket-exact-search');
    if (exactSearchEl) exactSearchEl.value = '';
    var suffixFilterEl = document.getElementById('ticket-suffix-filter');
    if (suffixFilterEl) suffixFilterEl.value = 'all';
    checkoutState.participantName = cust.participantName || '';
    checkoutState.phone = cust.phoneNumber || '';
    if (step1CountryInput) step1CountryInput.value = cust.country || 'Ethiopia';
    checkoutState.region = cust.region || checkoutState.region || 'Addis Ababa';
    if (step1RegionInput) step1RegionInput.value = checkoutState.region;
    checkoutState.senderAccountNumber = '';
    clearAttachedReceipt();
    if (step1NameInput) step1NameInput.value = checkoutState.participantName;
    if (step1PhoneInput) {
      step1PhoneInput.value = checkoutState.phone;
      step1PhoneInput.readOnly = true;
      step1PhoneInput.classList.add('opacity-80', 'cursor-not-allowed', 'bg-slate-100', 'dark:bg-zinc-900');
    }
    var lockedHint = document.getElementById('checkout-phone-locked-hint');
    if (lockedHint) lockedHint.classList.remove('hidden');
    if (txRefInput) txRefInput.value = '';
    if (agentCodeInput) agentCodeInput.value = checkoutState.agentCode || '';
    syncPaymentChannelUI();
    var autoFillBadge = document.getElementById('checkout-autofill-badge');
    if (autoFillBadge) {
      autoFillBadge.classList.remove('hidden');
    }
    if (senderAccountInput) senderAccountInput.value = '';
    if (lotterySelect) lotterySelect.value = found.id;
    refreshReceivingAccounts();
    refreshLotteryAvailability(found.id);
    setupTelegramContactHelper();

    updateHeaderSubtitle();
    setStep('details');
    closeNumberPicker();
    modal.classList.remove('hidden');
  }

  function closeCheckout() {
    if (!modal) return;
    modal.classList.add('hidden');
    clearAttachedReceipt();
    if (checkoutState.holdInterval) {
      clearInterval(checkoutState.holdInterval);
      checkoutState.holdInterval = null;
    }
  }

  document.querySelectorAll('[data-open-checkout]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-open-checkout');
      openCheckout(id);
      if (mobileDrawer && !mobileDrawer.classList.contains('hidden') && mobileMenuBtn) {
        mobileMenuBtn.click();
      }
    });
  });

  var referralModal = document.getElementById('referral-modal');
  var referralCodeInput = document.getElementById('referral-code-share-input');
  var referralLinkOutput = document.getElementById('referral-link-output');
  var referralModalStatus = document.getElementById('referral-modal-status');
  var referralLabels = t.referrals || {};

  function getReferralCode() {
    return referralCodeInput
      ? referralCodeInput.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32)
      : '';
  }

  function updateReferralLink() {
    if (!referralLinkOutput) return;
    var code = getReferralCode();
    if (!code) {
      referralLinkOutput.value = '';
      return;
    }
    var link = new URL('/', window.location.origin);
    link.searchParams.set('lang', lang);
    link.searchParams.set('ref', code);
    referralLinkOutput.value = link.toString();
  }

  function closeReferralModal() {
    if (referralModal) referralModal.classList.add('hidden');
  }

  document.querySelectorAll('[data-open-referral-modal]').forEach(function (button) {
    button.addEventListener('click', function () {
      if (!referralModal) return;
      if (referralCodeInput) {
        referralCodeInput.value = initialAgentCode || (agentCodeInput ? agentCodeInput.value : '');
      }
      if (referralModalStatus) referralModalStatus.textContent = '';
      updateReferralLink();
      referralModal.classList.remove('hidden');
      if (referralCodeInput) referralCodeInput.focus();
    });
  });

  document.querySelectorAll('[data-close-referral-modal]').forEach(function (button) {
    button.addEventListener('click', closeReferralModal);
  });

  if (referralCodeInput) {
    referralCodeInput.addEventListener('input', function () {
      referralCodeInput.value = referralCodeInput.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
      updateReferralLink();
      if (referralModalStatus) referralModalStatus.textContent = '';
    });
  }

  var copyReferralLinkButton = document.getElementById('copy-referral-link-btn');
  if (copyReferralLinkButton) {
    copyReferralLinkButton.addEventListener('click', function () {
      updateReferralLink();
      if (!referralLinkOutput || !referralLinkOutput.value) {
        if (referralModalStatus) referralModalStatus.textContent = referralLabels.codeRequired || 'Enter a referral or agent code first.';
        return;
      }
      function copied() {
        if (referralModalStatus) referralModalStatus.textContent = referralLabels.linkCopied || 'Referral link copied.';
      }
      function copyFailed() {
        if (referralModalStatus) referralModalStatus.textContent = referralLabels.copyFailed || 'Could not copy the referral link. Please copy it manually.';
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(referralLinkOutput.value).then(copied).catch(copyFailed);
      } else {
        referralLinkOutput.focus();
        referralLinkOutput.select();
        if (document.execCommand('copy')) copied();
        else copyFailed();
      }
    });
  }

  var joinWithReferralButton = document.getElementById('join-with-referral-btn');
  if (joinWithReferralButton) {
    joinWithReferralButton.addEventListener('click', function () {
      var code = getReferralCode();
      if (!code) {
        if (referralModalStatus) referralModalStatus.textContent = referralLabels.codeRequired || 'Enter a referral or agent code first.';
        return;
      }
      initialAgentCode = code;
      checkoutState.agentCode = code;
      try {
        sessionStorage.setItem('tsegaye_ref_code', code);
      } catch (_) {}
      if (agentCodeInput) agentCodeInput.value = code;
      closeReferralModal();
      openCheckout(lotteries[0] && lotteries[0].id);
    });
  }

  if (closeCheckoutBtn) closeCheckoutBtn.addEventListener('click', closeCheckout);
  if (togglePickerBtn) {
    togglePickerBtn.addEventListener('click', function () {
      openNumberPicker(checkoutState.lottery && checkoutState.lottery.id, false);
    });
  }
  if (lotterySelect) {
    lotterySelect.addEventListener('change', function () {
      var found = lotteries.find(function (l) {
        return l.id === lotterySelect.value;
      });
      if (found) {
        checkoutState.lottery = found;
        checkoutState.selectedTickets = [];
        checkoutState.targetQty = 0;
        checkoutState.gridPage = 1;
        checkoutState.showTicketPicker = true;
        updateHeaderSubtitle();
        refreshLotteryAvailability(found.id);
        if (checkoutState.step === 'details') {
          renderPoolCapacity();
          renderTicketGridAndSummary();
        }
        if (checkoutState.step === 'payment') renderStep2Brief();
      }
    });
  }

  // Step 1 Ticket Controls (Quantity Stepper, Quick Pick, Filter & Pagination)
  var qtyMinusBtn = document.getElementById('qty-minus-btn');
  var qtyPlusBtn = document.getElementById('qty-plus-btn');
  var quickPickBtn = document.getElementById('quick-pick-btn');
  var gridFilterAllBtn = document.getElementById('grid-filter-all');
  var gridFilterAvailBtn = document.getElementById('grid-filter-avail');
  var gridPrevBtn = document.getElementById('grid-prev-btn');
  var gridNextBtn = document.getElementById('grid-next-btn');

  function adjustTicketQty(delta) {
    if (!checkoutState.lottery) return;
    showCheckoutError('');
    if (delta < 0) {
      if (checkoutState.selectedTickets.length === 0) {
        checkoutState.targetQty = 0;
      } else {
        checkoutState.selectedTickets = checkoutState.selectedTickets.slice(0, -1);
        checkoutState.targetQty = checkoutState.selectedTickets.length;
      }
      renderTicketGridAndSummary();
      return;
    }
    var catalog = buildTicketGridCatalog();
    var available = catalog.filter(function (item) { return item.status === 'available'; });
    if (available.length === 0) {
      showCheckoutError(co.notEnoughAvailableErr || 'Not enough available tickets remain.');
      return;
    }
    var chosen = available[Math.floor(Math.random() * available.length)];
    if (!checkoutState.selectedTickets.includes(chosen.combination)) {
      checkoutState.selectedTickets.push(chosen.combination);
    }
    checkoutState.targetQty = checkoutState.selectedTickets.length;
    renderTicketGridAndSummary();
  }

  var modalQtyMinusBtn = document.getElementById('modal-qty-minus-btn');
  var modalQtyPlusBtn = document.getElementById('modal-qty-plus-btn');
  var modalQuickPickBtn = document.getElementById('modal-quick-pick-btn');
  if (modalQtyMinusBtn) modalQtyMinusBtn.addEventListener('click', function () { adjustTicketQty(-1); });
  if (modalQtyPlusBtn) modalQtyPlusBtn.addEventListener('click', function () { adjustTicketQty(1); });
  if (modalQuickPickBtn) modalQuickPickBtn.addEventListener('click', function () { runQuickPick(false); });

  if (qtyMinusBtn) qtyMinusBtn.addEventListener('click', function () { adjustTicketQty(-1); });
  if (qtyPlusBtn) qtyPlusBtn.addEventListener('click', function () { adjustTicketQty(1); });
  var desktopQtyMinusBtn = document.getElementById('desktop-qty-minus-btn');
  var desktopQtyPlusBtn = document.getElementById('desktop-qty-plus-btn');
  if (desktopQtyMinusBtn) desktopQtyMinusBtn.addEventListener('click', function () { adjustTicketQty(-1); });
  if (desktopQtyPlusBtn) desktopQtyPlusBtn.addEventListener('click', function () { adjustTicketQty(1); });

  document.querySelectorAll('[data-voice-guide]').forEach(function (button) {
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      speakCustomerGuide(button.getAttribute('data-voice-guide') || 'choose');
    });
  });

  function runQuickPick(replaceCurrent) {
    if (!checkoutState.lottery) return;
    showCheckoutError('');
    var remaining = getLotteryRemainingSlots(checkoutState.lottery);
    if (remaining <= 0) {
      showCheckoutError(co.capReachedErr || 'Maximum participant capacity (2,000) reached for this lottery.');
      return;
    }
    var catalog = buildTicketGridCatalog();
    var maxQty = getMaxAllowedQty(checkoutState.lottery);
    var desiredQty = checkoutState.selectedTickets.length > 0
      ? Math.max(1, Math.min(checkoutState.targetQty, maxQty))
      : 1;
    var baseSelection = replaceCurrent ? [] : checkoutState.selectedTickets.slice(0, desiredQty);
    var needed = desiredQty - baseSelection.length;
    var candidatePool = catalog.filter(function (item) {
      return replaceCurrent
        ? item.status === 'available' || item.status === 'selected'
        : item.status === 'available';
    });

    if (candidatePool.length < needed) {
      showCheckoutError(co.notEnoughAvailableErr || 'Not enough available tickets remain for that quantity.');
      return;
    }

    var poolCopy = candidatePool.slice();
    for (var i = poolCopy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = poolCopy[i];
      poolCopy[i] = poolCopy[j];
      poolCopy[j] = tmp;
    }

    var chosen = poolCopy.slice(0, needed).map(function (item) {
      return item.combination;
    });
    checkoutState.selectedTickets = baseSelection.concat(chosen);
    var firstChosen = chosen[0] || checkoutState.selectedTickets[0];
    if (firstChosen) {
      var foundIdx = catalog.findIndex(function (item) {
        return item.combination === firstChosen;
      });
      if (foundIdx >= 0) checkoutState.gridPage = Math.floor(foundIdx / GRID_PAGE_SIZE) + 1;
    }
    renderTicketGridAndSummary();
    if (firstChosen && numberPickerModal && !numberPickerModal.classList.contains('hidden')) {
      window.setTimeout(function () {
        var gridContainerEl = document.getElementById('ticket-grid-container');
        var luckyBtn = gridContainerEl && gridContainerEl.querySelector(
          '[data-ticket-number="' + String(firstChosen).replace(/^#/, '') + '"]'
        );
        if (luckyBtn) {
          luckyBtn.classList.add('ring-4', 'ring-amber-400');
          luckyBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 80);
    }
  }

  if (quickPickBtn) {
    quickPickBtn.addEventListener('click', function () {
      runQuickPick(true);
    });
  }

  if (gridFilterAllBtn) {
    gridFilterAllBtn.addEventListener('click', function () {
      checkoutState.gridFilter = 'all';
      checkoutState.gridPage = 1;
      renderTicketGridAndSummary();
    });
  }
  if (gridFilterAvailBtn) {
    gridFilterAvailBtn.addEventListener('click', function () {
      checkoutState.gridFilter = 'available';
      checkoutState.gridPage = 1;
      renderTicketGridAndSummary();
    });
  }
  if (gridPrevBtn) {
    gridPrevBtn.addEventListener('click', function () {
      checkoutState.gridPage = Math.max(1, checkoutState.gridPage - 1);
      renderTicketGridAndSummary();
    });
  }
  if (gridNextBtn) {
    gridNextBtn.addEventListener('click', function () {
      checkoutState.gridPage += 1;
      renderTicketGridAndSummary();
    });
  }

  var exactSearchInput = document.getElementById('ticket-exact-search');
  var suffixFilterSelect = document.getElementById('ticket-suffix-filter');
  if (exactSearchInput) {
    exactSearchInput.addEventListener('input', function () {
      checkoutState.exactSearch = exactSearchInput.value.trim();
      checkoutState.gridPage = 1;
      renderTicketGridAndSummary();
    });
  }
  if (suffixFilterSelect) {
    suffixFilterSelect.addEventListener('change', function () {
      checkoutState.digitSuffix = suffixFilterSelect.value || 'all';
      checkoutState.gridPage = 1;
      renderTicketGridAndSummary();
    });
  }
  document.querySelectorAll('[data-quick-bundle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!checkoutState.lottery) return;
      var bundleQty = Math.max(1, Math.min(10, Number(btn.getAttribute('data-quick-bundle') || '1')));
      checkoutState.targetQty = Math.min(bundleQty, getMaxAllowedQty(checkoutState.lottery));
      checkoutState.selectedTickets = [];
      if (quickPickBtn) quickPickBtn.click();
    });
  });

  // Step 1 Submit -> /api/register-phone -> Step 2
  var buyerDetailsForm = document.getElementById('buyer-details-form');
  var step1ContinueBtn = document.getElementById('step1-continue-btn');
  var step1ContinueLabel = document.getElementById('step1-continue-label');

  if (buyerDetailsForm) {
    buyerDetailsForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (checkoutState.selectedTickets.length !== checkoutState.targetQty) {
        showCheckoutError(
          checkoutState.selectedTickets.length === 0
            ? co.selectTicketFirstErr || 'Please select at least 1 ticket before continuing.'
            : 'Select exactly ' + checkoutState.targetQty + ' tickets before continuing.'
        );
        openNumberPicker(checkoutState.lottery && checkoutState.lottery.id, false);
        return;
      }
      var cleanName = (step1NameInput ? step1NameInput.value : checkoutState.participantName || '').trim();
      if (cleanName.length < 2) {
        showCheckoutError(co.nameErr || "Please enter the participant's full name (at least 2 characters).");
        if (step1NameInput) step1NameInput.focus();
        return;
      }
      var cleanCountry = (step1CountryInput ? step1CountryInput.value : '').trim();
      if (cleanCountry.length < 2) {
        showCheckoutError((ca && ca.invalidCountryErr) || 'Please enter your Country / Region.');
        if (step1CountryInput) step1CountryInput.focus();
        return;
      }
      var cleanRegion = (step1RegionInput ? step1RegionInput.value : checkoutState.region || '').trim();
      if (!cleanRegion) {
        showCheckoutError(co.regionRequiredErr || 'Please select your region.');
        if (step1RegionInput) step1RegionInput.focus();
        return;
      }
      var rawPhone = (step1PhoneInput ? step1PhoneInput.value : checkoutState.phone || '').trim();
      var cleanedPhone = rawPhone.replace(/\s+/g, '');
      if (!/^(\+251|0)[79]\d{8}$/.test(cleanedPhone)) {
        showCheckoutError(
          co.invalidPhoneErr || 'Enter a valid Ethiopian mobile number (e.g. +251 911 482 910, 0911482910, or 0711482910).'
        );
        if (step1PhoneInput) step1PhoneInput.focus();
        return;
      }

      showCheckoutError('');
      checkoutState.participantName = cleanName;
      checkoutState.phone = rawPhone;
      checkoutState.region = cleanRegion;
      if (step1ContinueBtn) step1ContinueBtn.disabled = true;
      if (step1ContinueLabel) step1ContinueLabel.textContent = co.registering || 'Registering Phone...';

      try {
        var res = await fetch('/api/register-phone', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumber: rawPhone,
            participantName: cleanName,
            country: cleanCountry,
            region: cleanRegion,
          }),
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          throw new Error(data.detail || 'Unable to register Ethiopian mobile number.');
        }
        checkoutState.registrationToken = String(data.registrationToken || '');
        if (data.phoneNumber) {
          checkoutState.phone = String(data.phoneNumber);
          if (step1PhoneInput) step1PhoneInput.value = checkoutState.phone;
        }
        if (data.participantName) {
          checkoutState.participantName = String(data.participantName);
          if (step1NameInput) step1NameInput.value = checkoutState.participantName;
        }
        if (data.region) {
          checkoutState.region = String(data.region);
          if (step1RegionInput) step1RegionInput.value = checkoutState.region;
        }
        setStep('payment');
      } catch (err) {
        showCheckoutError(err.message || 'Unable to register Ethiopian mobile number.');
      } finally {
        if (step1ContinueBtn) step1ContinueBtn.disabled = checkoutState.selectedTickets.length === 0;
        if (step1ContinueLabel) step1ContinueLabel.textContent = co.continueNextBtn || 'Continue';
      }
    });
  }

  // Step 2 Copy Buttons, File Picker & Drag/Drop
  var copyTelebirrBtn = document.getElementById('copy-telebirr-btn');
  var copyCbeBtn = document.getElementById('copy-cbe-btn');
  function bindCopyAction(btn, labelId, getter) {
    if (!btn) return;
    btn.addEventListener('click', async function () {
      var val = getter();
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        var labelEl = document.getElementById(labelId);
        if (labelEl) {
          labelEl.textContent = co.copiedBtn || 'Copied';
          setTimeout(function () {
            labelEl.textContent = co.copyBtn || 'Copy';
          }, 1800);
        }
      } catch (_) {}
    });
  }
  bindCopyAction(copyTelebirrBtn, 'copy-telebirr-label', function () {
    return (checkoutState.receivingAccounts.telebirr && checkoutState.receivingAccounts.telebirr.phone) || '';
  });
  bindCopyAction(copyCbeBtn, 'copy-cbe-label', function () {
    return (checkoutState.receivingAccounts.cbe && checkoutState.receivingAccounts.cbe.accountNumber) || '';
  });

  var receiptFileInput = document.getElementById('receipt-file-input');
  var receiptDropzone = document.getElementById('receipt-dropzone');
  var changeReceiptBtn = document.getElementById('change-receipt-btn');
  var clearReceiptBtn = document.getElementById('clear-receipt-btn');

  if (receiptFileInput) {
    receiptFileInput.addEventListener('change', function () {
      var file = receiptFileInput.files && receiptFileInput.files[0];
      if (file) attachReceiptFile(file);
      receiptFileInput.value = '';
    });
  }
  if (receiptDropzone) {
    receiptDropzone.addEventListener('click', function () {
      if (receiptFileInput) receiptFileInput.click();
    });
    receiptDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (receiptFileInput) receiptFileInput.click();
      }
    });
    receiptDropzone.addEventListener('dragover', function (e) {
      e.preventDefault();
      receiptDropzone.classList.add('border-emerald-500', 'bg-emerald-500/10');
    });
    receiptDropzone.addEventListener('dragleave', function () {
      receiptDropzone.classList.remove('border-emerald-500', 'bg-emerald-500/10');
    });
    receiptDropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      receiptDropzone.classList.remove('border-emerald-500', 'bg-emerald-500/10');
      var dropped = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (dropped) attachReceiptFile(dropped);
    });
  }
  if (changeReceiptBtn) {
    changeReceiptBtn.addEventListener('click', function () {
      if (receiptFileInput) receiptFileInput.click();
    });
  }
  if (clearReceiptBtn) {
    clearReceiptBtn.addEventListener('click', clearAttachedReceipt);
  }

  var step2BackBtn = document.getElementById('step2-back-btn');
  if (step2BackBtn) {
    step2BackBtn.addEventListener('click', function () {
      setStep('details');
    });
  }

  function updateDomAfterPurchase(record) {
    // Update pending ticket numbers locally for grid
    if (record && record.lotteryId && Array.isArray(record.ticketNumbers)) {
      if (!pendingMap[record.lotteryId]) pendingMap[record.lotteryId] = [];
      if (!pendingTicketNumsMap[record.lotteryId]) pendingTicketNumsMap[record.lotteryId] = [];
      record.ticketNumbers.forEach(function (c) {
        if (pendingMap[record.lotteryId].indexOf(c) === -1) {
          pendingMap[record.lotteryId].push(c);
        }
        var tNum = parseTicketNumber001To2000(c);
        if (tNum && pendingTicketNumsMap[record.lotteryId].indexOf(tNum) === -1) {
          pendingTicketNumsMap[record.lotteryId].push(tNum);
        }
      });
    }

    var ticketsPanel = document.getElementById('dash-panel-tickets');
    var paymentsBody = document.getElementById('dash-payments-tbody');
    var countPaymentsEl = document.getElementById('dash-count-payments');

    if (ticketsPanel) {
      var card = document.createElement('div');
      card.className = 'rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4';

      var left = document.createElement('div');
      var meta = document.createElement('div');
      meta.className = 'flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400';

      if (record.participantName) {
        var nameSpan = document.createElement('span');
        nameSpan.className = 'font-semibold text-emerald-700 dark:text-emerald-400';
        nameSpan.textContent = record.participantName;
        meta.appendChild(nameSpan);
        var dot1 = document.createElement('span');
        dot1.setAttribute('aria-hidden', 'true');
        dot1.textContent = '·';
        meta.appendChild(dot1);
      }

      var idSpan = document.createElement('span');
      idSpan.className = 'font-mono-tabular font-semibold text-slate-700 dark:text-zinc-300';
      idSpan.textContent = record.id;
      meta.appendChild(idSpan);

      var dot2 = document.createElement('span');
      dot2.setAttribute('aria-hidden', 'true');
      dot2.textContent = '·';
      meta.appendChild(dot2);

      var dateSpan = document.createElement('span');
      dateSpan.textContent = record.drawDateDisplay || '';
      meta.appendChild(dateSpan);

      var title = document.createElement('h3');
      title.className = 'font-display text-lg font-semibold text-slate-900 dark:text-white mt-1';
      title.textContent = record.carName || '';

      var pillsWrap = document.createElement('div');
      pillsWrap.className = 'mt-2 flex flex-wrap items-center gap-2';
      (record.ticketNumbers || []).forEach(function (num, idx) {
        var pill = document.createElement('span');
        pill.className = 'font-mono-tabular text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 rounded-md px-2.5 py-1';
        var tidx = record.ticketIndexNumbers && record.ticketIndexNumbers[idx];
        var showIdx = tidx && String(tidx).replace(/^#/, '') !== String(num || '').replace(/^#/, '');
        pill.textContent = (showIdx ? tidx + ' · ' : '') + formatComboDisplay(num);
        pillsWrap.appendChild(pill);
      });

      left.appendChild(meta);
      left.appendChild(title);
      left.appendChild(pillsWrap);

      if (record.senderAccountNumber || record.receiptUrl) {
        var extra = document.createElement('div');
        extra.className = 'mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-zinc-400';
        if (record.senderAccountNumber) {
          var senderSpan = document.createElement('span');
          senderSpan.className = 'font-mono-tabular';
          senderSpan.textContent = (co.senderAccountSummaryLabel || 'Sender Account') + ': ' + record.senderAccountNumber;
          extra.appendChild(senderSpan);
        }
        if (record.receiptUrl) {
          var rLink = document.createElement('a');
          rLink.href = record.receiptUrl;
          rLink.target = '_blank';
          rLink.rel = 'noopener noreferrer';
          rLink.className = 'font-semibold text-emerald-600 dark:text-emerald-400 hover:underline';
          rLink.textContent = ((t.portal && t.portal.viewReceipt) || 'View Receipt') + ' (' + (record.receiptFilename || 'receipt') + ')';
          extra.appendChild(rLink);
        }
        left.appendChild(extra);
      }

      var right = document.createElement('div');
      right.className = 'sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-2';
      var badge = document.createElement('span');
      badge.className = 'inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400';
      badge.textContent = record.receiptUrl
        ? co.pendingApprovalBadge || 'PENDING · Awaiting Admin Approval'
        : record.status || 'PENDING';
      var totalSpan = document.createElement('span');
      totalSpan.className = 'font-mono-tabular text-sm font-semibold text-slate-900 dark:text-white';
      totalSpan.textContent = formatCurrency(record.totalPaidEtb);
      right.appendChild(badge);
      right.appendChild(totalSpan);

      card.appendChild(left);
      card.appendChild(right);
      ticketsPanel.insertBefore(card, ticketsPanel.firstChild);
    }

    if (paymentsBody) {
      var tr = document.createElement('tr');
      var statusLabel = record.status === 'FAILED'
        ? ((t.customerAuth && t.customerAuth.declinedBadge) || 'Declined')
        : (record.status === 'PAID' ? ((t.customerAuth && t.customerAuth.soldBadge) || 'Sold') : (record.status || 'PENDING'));
      var cells = [
        { cls: 'py-3.5 pr-4 font-mono-tabular text-xs font-semibold text-amber-600 dark:text-amber-400', txt: record.telebirrRef + ' (' + statusLabel + ')' },
        { cls: 'py-3.5 px-4 font-medium text-slate-900 dark:text-white', txt: record.carName || '' },
        { cls: 'py-3.5 px-4 font-mono-tabular text-xs', txt: String((record.ticketNumbers || []).length) },
        { cls: 'py-3.5 px-4 font-mono-tabular text-xs', txt: formatCurrency(record.serviceFeeEtb) },
        { cls: 'py-3.5 px-4 font-mono-tabular font-semibold text-slate-900 dark:text-white', txt: formatCurrency(record.totalPaidEtb) },
        { cls: 'py-3.5 pl-4 text-xs text-slate-500 dark:text-zinc-400 text-right', txt: record.purchasedAt || '' },
      ];
      cells.forEach(function (c) {
        var td = document.createElement('td');
        td.className = c.cls;
        td.textContent = c.txt;
        tr.appendChild(td);
      });
      paymentsBody.insertBefore(tr, paymentsBody.firstChild);
    }

    if (countPaymentsEl) {
      countPaymentsEl.textContent = String(Number(countPaymentsEl.textContent || '0') + 1);
    }
  }

  function renderStep3Confirmation(record) {
    var setElText = function (id, txt) {
      var el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setElText('confirmed-participant', record.participantName || checkoutState.participantName || '');
    setElText('confirmed-order-id', record.id || '');
    setElText('confirmed-car-name', record.carName || '');
    var hasDistinctIdx =
      Array.isArray(record.ticketIndexNumbers) &&
      record.ticketIndexNumbers.length > 0 &&
      record.ticketIndexNumbers.some(function (tidx, i) {
        return String(tidx || '').replace(/^#/, '') !== String((record.ticketNumbers || [])[i] || '').replace(/^#/, '');
      });
    var idxPrefix = hasDistinctIdx
      ? record.ticketIndexNumbers.map(function (num) {
          return parseTicketNumber001To2000(num) || String(num);
        }).join(', ') + ' · '
      : '';
    setElText(
      'confirmed-tickets',
      idxPrefix + (record.ticketNumbers || []).map(formatComboDisplay).join(', ')
    );
    setElText('confirmed-total-paid', formatCurrency(record.totalPaidEtb));

    var senderRow = document.getElementById('confirmed-sender-row');
    var senderVal = document.getElementById('confirmed-sender-val');
    if (senderRow && senderVal) {
      if (record.senderAccountNumber) {
        senderVal.textContent = record.senderAccountNumber;
        senderRow.classList.remove('hidden');
      } else {
        senderRow.classList.add('hidden');
      }
    }

    var receiptRow = document.getElementById('confirmed-receipt-row');
    var receiptLink = document.getElementById('confirmed-receipt-link');
    var receiptThumb = document.getElementById('confirmed-receipt-thumb');
    var receiptName = document.getElementById('confirmed-receipt-name');
    if (receiptRow && receiptLink && receiptThumb && receiptName) {
      if (record.receiptUrl) {
        receiptLink.href = record.receiptUrl;
        receiptThumb.src = record.receiptUrl;
        receiptName.textContent = record.receiptFilename || co.uploadedReceiptLabel || 'Receipt';
        receiptRow.classList.remove('hidden');
      } else {
        receiptRow.classList.add('hidden');
      }
    }
  }

  // Step 2 Submit -> POST /api/orders (multipart/form-data) -> Step 3 Confirmation
  var paymentProofForm = document.getElementById('payment-proof-form');
  var step2SubmitBtn = document.getElementById('step2-submit-btn');
  var step2SubmitLabel = document.getElementById('step2-submit-label');

  if (paymentProofForm) {
    paymentProofForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!checkoutState.lottery || checkoutState.selectedTickets.length === 0) return;

      var txRefClean = (txRefInput ? txRefInput.value : checkoutState.transactionRef || '').trim().toUpperCase().replace(/\s+/g, '');
      if (txRefClean.length < 3 || !/^[A-Z0-9_-]{3,64}$/.test(txRefClean)) {
        showCheckoutError(co.transactionRefRequiredErr || 'Please enter your Telebirr or CBE Transaction Reference / FT ID.');
        if (txRefInput) txRefInput.focus();
        return;
      }

      if (!checkoutState.receiptFile) {
        showCheckoutError(co.receiptRequiredErr || 'Please upload a PNG or JPG screenshot of your payment receipt.');
        return;
      }

      var catalog = buildTicketGridCatalog();
      var ticketNumByCombo = {};
      catalog.forEach(function (item) {
        ticketNumByCombo[item.combination] = item.ticketNumber;
      });
      var ticketIndices = checkoutState.selectedTickets.map(function (c) {
        return ticketNumByCombo[c] || '';
      }).filter(Boolean);

      var fd = new FormData();
      fd.append('lotteryId', checkoutState.lottery.id);
      fd.append('participantName', checkoutState.participantName);
      fd.append('phoneNumber', checkoutState.phone);
      fd.append('region', checkoutState.region || 'Addis Ababa');
      fd.append('ticketNumbers', JSON.stringify(checkoutState.selectedTickets));
      fd.append('ticketIndexNumbers', JSON.stringify(ticketIndices));
      fd.append('senderAccountNumber', (senderAccountInput ? senderAccountInput.value : checkoutState.senderAccountNumber || '').trim());
      fd.append('paymentChannel', checkoutState.paymentChannel || 'Telebirr');
      fd.append('transactionRef', txRefClean);
      fd.append('agentCode', (agentCodeInput ? agentCodeInput.value : checkoutState.agentCode || '').trim().toUpperCase());
      fd.append('registrationToken', checkoutState.registrationToken || '');
      fd.append('lang', lang);
      fd.append('paymentReceipt', checkoutState.receiptFile, checkoutState.receiptFile.name);

      if (step2SubmitBtn) step2SubmitBtn.disabled = true;
      if (step2SubmitLabel) step2SubmitLabel.textContent = co.submittingOrderReceipt || 'Submitting Receipt...';
      showCheckoutError('');

      try {
        var res = await fetch('/api/orders', {
          method: 'POST',
          credentials: 'same-origin',
          body: fd,
        });
        var record = await res.json().catch(function () { return {}; });
        if (res.status === 401) {
          var retryLotteryId = checkoutState.lottery ? checkoutState.lottery.id : null;
          closeCheckout();
          pendingCheckoutLotteryId = retryLotteryId;
          openAuthModal('login', record.detail || (ca && ca.authRequiredNotice) || 'Please login or register to select and buy tickets.');
          return;
        }
        if (!res.ok) throw new Error(record.detail || 'Order submission failed.');

        updateDomAfterPurchase(record);
        renderStep3Confirmation(record);
        setStep('confirmed');
        if (typeof refreshCustomerSession === 'function') {
          refreshCustomerSession();
        }
      } catch (err) {
        showCheckoutError(err.message || 'Unable to submit payment proof.');
      } finally {
        if (step2SubmitBtn) step2SubmitBtn.disabled = false;
        if (step2SubmitLabel) step2SubmitLabel.textContent = co.continueNextBtn || 'Continue';
      }
    });
  }

  var confirmedDashBtn = document.getElementById('confirmed-view-dash-btn');
  var confirmedBackBtn = document.getElementById('confirmed-back-btn');
  if (confirmedDashBtn) {
    confirmedDashBtn.addEventListener('click', function () {
      closeCheckout();
      if (boot.activeSection && boot.activeSection !== 'dashboard') {
        window.location.href = '/?section=dashboard&lang=' + lang;
      } else {
        var dash = document.getElementById('dashboard');
        if (dash) dash.scrollIntoView({ behavior: 'smooth' });
      }
    });
  }
  if (confirmedBackBtn) {
    confirmedBackBtn.addEventListener('click', closeCheckout);
  }

  // -------------------------------------------------------------------------
  // 3-Round Live Suspense Draw Spectator Mode (Read-Only Customer View)
  // -------------------------------------------------------------------------
  var ldLabels = t.liveDraw || {};
  var customerStageEl = document.getElementById('live-draw-stage');

  function renderLiveMatchedWinnerCard(doneData) {
    var existingLive = document.getElementById('live-matched-winner-card');
    if (existingLive) existingLive.remove();

    var grid = document.getElementById('winners-grid');
    if (
      !grid ||
      !doneData ||
      doneData.officialDrawAvailable === false ||
      !doneData.drawId ||
      !Array.isArray(doneData.round3Sequence) ||
      doneData.round3Sequence.length !== 4
    ) {
      return;
    }

    var prizeWinners = Array.isArray(doneData.prizeWinners) ? doneData.prizeWinners : [];
    var primary = prizeWinners[0] || doneData;
    var wName = primary.participantName || doneData.participantName || 'Verified Participant';
    var wDisplayName = wName;
    if (wDisplayName.indexOf('*') === -1) {
      var nameParts = wDisplayName.trim().split(/\s+/).filter(Boolean);
      if (nameParts.length > 1) {
        wDisplayName = nameParts[0].charAt(0).toUpperCase() + '***** ' +
          nameParts[nameParts.length - 1].charAt(0).toUpperCase() + '.';
      } else if (nameParts.length === 1) {
        wDisplayName = nameParts[0].charAt(0).toUpperCase() + '*****';
      }
    }
    var phoneDigits = String(primary.maskedPhone || doneData.maskedPhone || '').replace(/\D/g, '');
    var localPhone =
      phoneDigits.indexOf('251') === 0
        ? phoneDigits.slice(3)
        : phoneDigits.charAt(0) === '0'
          ? phoneDigits.slice(1)
          : phoneDigits;
    var wPhone = localPhone.length >= 4 ? '+251 ' + localPhone.charAt(0) + '** *** ' + localPhone.slice(-3) : '+251 9** *** ***';
    var wCountry = primary.country || doneData.country || '';
    var wLocation = primary.location || doneData.location || '';
    var wRegion = primary.region || doneData.region || 'Addis Ababa';
    var wPrize = primary.prizeTierAm || primary.prizeTier || 'Winner';
    var wTicket = primary.ticketNumber || doneData.winningCombination || '';
    var wTicketId = primary.winningTicketId || doneData.winningTicketId || '';
    var wPrizeValue = primary.prizeValueEtb || doneData.prizeValueEtb || '';
    if (!wPrizeValue && grid) {
      var previousCard = Array.prototype.find.call(
        grid.querySelectorAll('[data-winner-inspect]'),
        function (winnerCard) {
          return (
            (wTicketId && winnerCard.getAttribute('data-winner-ticket-id') === wTicketId) ||
            (winnerCard.getAttribute('data-winner-draw-id') === doneData.drawId &&
              winnerCard.getAttribute('data-winner-ticket') === wTicket)
          );
        }
      );
      if (previousCard) wPrizeValue = previousCard.getAttribute('data-winner-prize') || '';
    }
    var matchedBadge = ldLabels.matchedHeadline || 'REGISTERED TICKET MATCHED!';
    var initials =
      wName
        .split(/\s+/)
        .map(function (p) {
          return p ? p[0].toUpperCase() : '';
        })
        .join('')
        .slice(0, 2) || 'EW';

    var card = document.createElement('article');
    card.id = 'live-matched-winner-card';
    card.setAttribute('data-winner-inspect', '');
    card.setAttribute('data-winner-vehicle', doneData.vehicle || '');
    card.setAttribute('data-winner-draw-id', doneData.drawId || '');
    card.setAttribute('data-winner-ticket', wTicket);
    card.setAttribute('data-winner-ticket-id', wTicketId);
    card.setAttribute('data-winner-name', wDisplayName);
    card.setAttribute('data-winner-phone', primary.maskedPhone || doneData.maskedPhone || '');
    card.setAttribute('data-winner-region', wRegion);
    card.setAttribute('data-winner-prize', wPrizeValue);
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-haspopup', 'dialog');
    card.setAttribute('aria-label', (doneData.vehicle || 'Vehicle') + ' — ' + (wTicket || '') + ' — ' + matchedBadge);
    card.className =
      'cursor-pointer rounded-xl border-2 border-amber-400/70 bg-gradient-to-b from-amber-500/10 via-white to-white dark:via-[#11151B] dark:to-[#11151B] p-6 flex flex-col justify-between shadow-lg focus:outline-none focus:ring-2 focus:ring-amber-400';

    var topWrap = document.createElement('div');

    var badgeRow = document.createElement('div');
    badgeRow.className = 'mb-3';
    var badgeSpan = document.createElement('span');
    badgeSpan.className =
      'inline-flex items-center rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300';
    badgeSpan.textContent = matchedBadge;
    badgeRow.appendChild(badgeSpan);
    topWrap.appendChild(badgeRow);

    var headerRow = document.createElement('div');
    headerRow.className = 'flex items-center gap-4 mb-4';
    var avatar = document.createElement('div');
    avatar.className =
      'relative flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-sm shrink-0';
    avatar.textContent = initials;
    var personInfo = document.createElement('div');
    var nameHeading = document.createElement('h3');
    nameHeading.className = 'font-display text-lg font-bold text-slate-900 dark:text-white';
    nameHeading.textContent = wDisplayName;
    var phoneP = document.createElement('p');
    phoneP.className = 'font-mono-tabular text-xs text-slate-500 dark:text-zinc-400 mt-0.5';
    phoneP.textContent = wPhone;
    personInfo.appendChild(nameHeading);
    personInfo.appendChild(phoneP);
    headerRow.appendChild(avatar);
    headerRow.appendChild(personInfo);
    topWrap.appendChild(headerRow);

    var detailsBox = document.createElement('div');
    detailsBox.className = 'space-y-3 border-t border-slate-100 dark:border-zinc-800/80 pt-4';

    var prize = document.createElement('p');
    prize.className = 'font-semibold text-amber-700 dark:text-amber-300';
    prize.textContent = wPrize;
    detailsBox.appendChild(prize);

    var countryLocation = document.createElement('p');
    countryLocation.className = 'text-sm text-slate-600 dark:text-zinc-300';
    countryLocation.textContent = [wCountry, wLocation].filter(Boolean).join(' · ') || 'Country / location not provided';
    detailsBox.appendChild(countryLocation);
    var regionLine = document.createElement('p');
    regionLine.className = 'text-sm text-slate-600 dark:text-zinc-300';
    regionLine.textContent = (co.regionLabel || 'Region') + ': ' + wRegion;
    detailsBox.appendChild(regionLine);
    topWrap.appendChild(detailsBox);
    card.appendChild(topWrap);

    grid.insertBefore(card, grid.firstChild);
  }

  async function syncCustomerSpectatorDraw() {
    if (!customerStageEl || customerStageEl.getAttribute('data-stage-mode') !== 'customer') return;
    try {
      var res = await fetch('/api/live-draw/showcase');
      if (!res.ok) return;
      var drawData = await res.json();
      if (window.EthioLiveDraw && typeof window.EthioLiveDraw.renderSpectatorState === 'function') {
        window.EthioLiveDraw.renderSpectatorState(drawData, ldLabels);
      }
      renderLiveMatchedWinnerCard(drawData);
    } catch (_) {}
  }

  if (customerStageEl && customerStageEl.getAttribute('data-stage-mode') === 'customer') {
    var initialShowcase = boot.liveDrawShowcase || { officialDrawAvailable: false };
    if (window.EthioLiveDraw && typeof window.EthioLiveDraw.renderSpectatorState === 'function') {
      window.EthioLiveDraw.renderSpectatorState(initialShowcase, ldLabels);
    }
    renderLiveMatchedWinnerCard(initialShowcase);
    syncCustomerSpectatorDraw();
    setInterval(syncCustomerSpectatorDraw, 10000);
  }

  // Previous Draws & Results History Filter Tabs (Customer View)
  var customerResultBtns = document.querySelectorAll('[data-customer-result-filter]');
  customerResultBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-customer-result-filter') || 'all';
      customerResultBtns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('bg-emerald-600', on);
        b.classList.toggle('text-white', on);
        b.classList.toggle('text-slate-600', !on);
        b.classList.toggle('dark:text-zinc-400', !on);
      });
      document.querySelectorAll('.customer-result-row').forEach(function (row) {
        var outcome = row.getAttribute('data-outcome') || '';
        row.classList.toggle('hidden', target !== 'all' && outcome !== target);
      });
    });
  });

  // Verified Participants Ledger Live Search
  var vpSearchInput = document.getElementById('verified-participants-search');
  var vpEmptyEl = document.getElementById('verified-participants-empty');
  var vpGridEl = document.getElementById('verified-participants-grid');
  if (vpSearchInput) {
    vpSearchInput.addEventListener('input', function () {
      var q = vpSearchInput.value.trim().toLowerCase();
      var visible = 0;
      document.querySelectorAll('.verified-participant-row').forEach(function (row) {
        var hay = row.getAttribute('data-vp-search') || '';
        var show = !q || hay.indexOf(q) !== -1;
        row.classList.toggle('hidden', !show);
        if (show) visible += 1;
      });
      if (vpEmptyEl) vpEmptyEl.classList.toggle('hidden', visible > 0);
      if (vpGridEl) vpGridEl.classList.toggle('hidden', visible === 0);
    });
  }

  // -------------------------------------------------------------------------
  // Customer Login / Registration & "My Tickets" State
  // -------------------------------------------------------------------------
  var ca = t.customerAuth || {};
  var customerSessionState = boot.customerSession || {
    authenticated: false,
    customer: null,
    orders: [],
    pendingTickets: [],
    soldTickets: [],
    rejectedOrders: [],
    messages: [],
    unreadMessageCount: 0,
  };
  var customerMessagesObserver = null;
  var customerMessagesReadInFlight = new Set();
  var myTicketsFilter = 'all';
  var authModal = document.getElementById('customer-auth-modal');
  var authPromptBox = document.getElementById('cust-auth-prompt');
  var authPromptText = document.getElementById('cust-auth-prompt-text');
  var authTab = 'login';
  var authTabLoginBtn = document.getElementById('auth-tab-login');
  var authTabRegisterBtn = document.getElementById('auth-tab-register');
  var authTabListEl = document.getElementById('auth-tab-list');
  var authSubtitleEl = document.getElementById('auth-subtitle');
  var authErrorBox = document.getElementById('auth-error-box');
  var authErrorText = document.getElementById('auth-error-text');
  var authSwitchCta = document.getElementById('auth-switch-cta');
  var authFullNameWrap = document.getElementById('auth-fullname-wrap');
  var authFullNameInput = document.getElementById('customer-auth-fullname');
  var authCountryWrap = document.getElementById('auth-country-wrap');
  var authCountryInput = document.getElementById('customer-auth-country');
  var authLocationWrap = document.getElementById('auth-location-wrap');
  var authLocationInput = document.getElementById('customer-auth-location');
  var authPhoneInput = document.getElementById('customer-auth-phone');
  var authPinInput = document.getElementById('customer-auth-pin');
  var authPinHint = document.getElementById('auth-pin-hint');
  var authSubmitBtn = document.getElementById('auth-submit-btn');
  var authSubmitLabel = document.getElementById('auth-submit-label');
  var authForm = document.getElementById('customer-auth-form');
  var closeAuthBtn = document.getElementById('close-customer-auth-btn');

  function isValidEthioMobile(raw) {
    var digits = String(raw || '').replace(/\D/g, '');
    if (digits.indexOf('251') === 0 && digits.length === 12) {
      return digits[3] === '7' || digits[3] === '9';
    }
    if (digits.indexOf('0') === 0 && digits.length === 10) {
      return digits[1] === '7' || digits[1] === '9';
    }
    if (digits.length === 9) {
      return digits[0] === '7' || digits[0] === '9';
    }
    return false;
  }

  function normalizeEthioMobile(raw) {
    var digits = String(raw || '').replace(/\D/g, '');
    var localNumber = '';
    if (digits.indexOf('251') === 0 && digits.length === 12) {
      localNumber = digits.slice(3);
    } else if (digits.indexOf('0') === 0 && digits.length === 10 && (digits[1] === '7' || digits[1] === '9')) {
      localNumber = digits.slice(1);
    } else if (digits.length === 9 && (digits[0] === '7' || digits[0] === '9')) {
      localNumber = digits;
    }
    return localNumber
      ? '+251 ' + localNumber.slice(0, 3) + ' ' + localNumber.slice(3, 6) + ' ' + localNumber.slice(6)
      : String(raw || '').trim();
  }

  function showAuthError(msg, switchTarget) {
    if (!authErrorBox || !authErrorText) return;
    if (!msg) {
      authErrorBox.classList.add('hidden');
      authErrorText.textContent = '';
      if (authSwitchCta) authSwitchCta.classList.add('hidden');
      return;
    }
    authErrorText.textContent = msg;
    authErrorBox.classList.remove('hidden');
    if (authSwitchCta) {
      if (switchTarget === 'register') {
        authSwitchCta.textContent = ca.switchToRegister || 'Switch to Register';
        authSwitchCta.setAttribute('data-switch-target', 'register');
        authSwitchCta.classList.remove('hidden');
      } else if (switchTarget === 'login') {
        authSwitchCta.textContent = ca.switchToLogin || 'Switch to Login';
        authSwitchCta.setAttribute('data-switch-target', 'login');
        authSwitchCta.classList.remove('hidden');
      } else {
        authSwitchCta.classList.add('hidden');
      }
    }
  }

  function setAuthTab(nextTab) {
    authTab = nextTab === 'register' ? 'register' : 'login';
    var isReg = authTab === 'register';
    if (authTabLoginBtn) {
      authTabLoginBtn.classList.toggle('bg-emerald-600', !isReg);
      authTabLoginBtn.classList.toggle('text-white', !isReg);
      authTabLoginBtn.classList.toggle('text-slate-600', isReg);
      authTabLoginBtn.classList.toggle('dark:text-zinc-400', isReg);
    }
    if (authTabRegisterBtn) {
      authTabRegisterBtn.classList.toggle('bg-emerald-600', isReg);
      authTabRegisterBtn.classList.toggle('text-white', isReg);
      authTabRegisterBtn.classList.toggle('text-slate-600', !isReg);
      authTabRegisterBtn.classList.toggle('dark:text-zinc-400', !isReg);
    }
    if (authFullNameWrap) authFullNameWrap.classList.toggle('hidden', !isReg);
    if (authFullNameInput) authFullNameInput.required = isReg;
    if (authCountryWrap) authCountryWrap.classList.toggle('hidden', !isReg);
    if (authCountryInput) authCountryInput.required = isReg;
    if (authLocationWrap) authLocationWrap.classList.toggle('hidden', !isReg);
    if (authPinInput) authPinInput.required = true;
    if (authPinHint) authPinHint.classList.toggle('hidden', !isReg);
    if (authPinInput) {
      authPinInput.placeholder = isReg ? '••••' : (ca.pinLoginPlaceholder || '4-digit PIN');
    }
    if (authSubtitleEl) {
      authSubtitleEl.textContent = isReg
        ? (ca.registerSubtitle || 'Create an account in seconds without OTP.')
        : (ca.loginSubtitle || 'Sign in with your registered Ethiopian phone number.');
    }
    if (authSubmitLabel) {
      authSubmitLabel.textContent = isReg
        ? (ca.registerBtn || 'Create Account & Login')
        : (ca.loginBtn || 'Login');
    }
    showAuthError('', null);
  }

  function openAuthModal(tab, promptNotice) {
    if (!authModal) return;
    setAuthTab(tab || 'login');
    if (authPinInput) authPinInput.value = '';
    if (authPromptBox && authPromptText) {
      if (promptNotice) {
        authPromptText.textContent = promptNotice;
        authPromptBox.classList.remove('hidden');
      } else {
        authPromptBox.classList.add('hidden');
      }
    }
    authModal.classList.remove('hidden');
  }

  function closeAuthModal(clearPendingCheckout) {
    if (!authModal) return;
    authModal.classList.add('hidden');
    if (authPromptBox) authPromptBox.classList.add('hidden');
    if (clearPendingCheckout) pendingCheckoutLotteryId = null;
    showAuthError('', null);
  }

  function formatHoldCountdownText(expiresAtIso, purchasedAtMs) {
    var targetMs = expiresAtIso ? new Date(expiresAtIso).getTime() : (purchasedAtMs ? Number(purchasedAtMs) + 24 * 60 * 60 * 1000 : NaN);
    if (!Number.isFinite(targetMs)) return '';
    var rem = targetMs - Date.now();
    if (rem <= 0) return ca.expiredBadge || 'Expired';
    var hrs = Math.floor(rem / 3600000);
    var mins = Math.floor((rem % 3600000) / 60000);
    return (ca.expiresInLabel || 'Expires in') + ' ' + hrs + 'h ' + String(mins).padStart(2, '0') + 'm';
  }

  async function markCustomerMessageRead(messageId, markAll) {
    if (!markAll && customerMessagesReadInFlight.has(messageId)) return;
    if (!markAll) customerMessagesReadInFlight.add(messageId);
    try {
      var res = await fetch('/api/customer/messages/read', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(markAll ? { all: true } : { messageId: messageId }),
      });
      if (!res.ok) return;
      var data = await res.json().catch(function () { return {}; });
      customerSessionState.messages = Array.isArray(data.messages) ? data.messages : customerSessionState.messages;
      customerSessionState.unreadMessageCount = typeof data.unreadMessageCount === 'number'
        ? data.unreadMessageCount
        : customerSessionState.messages.filter(function (m) { return !m.read; }).length;
      syncCustomerAuthUI();
    } catch (error) {
      console.warn('Could not mark the customer notification as read.', error);
    } finally {
      if (!markAll) customerMessagesReadInFlight.delete(messageId);
    }
  }

  function renderCustomerMessages() {
    var listEl = document.getElementById('cust-messages-list');
    var emptyEl = document.getElementById('cust-messages-empty');
    var unreadBadge = document.getElementById('cust-messages-unread-badge');
    var markAllBtn = document.getElementById('cust-mark-all-read-btn');
    var msgs = Array.isArray(customerSessionState.messages) ? customerSessionState.messages : [];
    if (customerMessagesObserver) {
      customerMessagesObserver.disconnect();
      customerMessagesObserver = null;
    }
    if (listEl && 'IntersectionObserver' in window) {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var messageId = entry.target.getAttribute('data-message-id');
          if (messageId) {
            observer.unobserve(entry.target);
            markCustomerMessageRead(messageId, false);
          }
        });
      }, { threshold: 0.5 });
      customerMessagesObserver = observer;
    }
    var unread = typeof customerSessionState.unreadMessageCount === 'number'
      ? customerSessionState.unreadMessageCount
      : msgs.filter(function (m) { return !m.read; }).length;

    if (unreadBadge) {
      unreadBadge.textContent = unread + ' ' + (ca.unreadMessagesLabel || 'unread');
      unreadBadge.classList.toggle('hidden', unread <= 0);
    }
    if (markAllBtn) {
      markAllBtn.classList.toggle('hidden', unread <= 0);
    }
    if (!listEl || !emptyEl) return;
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

    if (msgs.length === 0) {
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    msgs.forEach(function (msg) {
      var isDeclined = msg.kind === 'ORDER_DECLINED';
      var isAdminBroadcast = msg.kind === 'ADMIN_BROADCAST';
      var card = document.createElement('div');
      card.className = 'rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ' +
        (isDeclined
          ? 'border-red-500/35 bg-red-50/70 dark:bg-red-950/20'
          : 'border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-950/20');
      if (msg.id) card.setAttribute('data-message-id', String(msg.id));

      var left = document.createElement('div');
      left.className = 'space-y-1 min-w-0 flex-1';

      var top = document.createElement('div');
      top.className = 'flex flex-wrap items-center gap-2 text-[11px]';

      var kindBadge = document.createElement('span');
      kindBadge.className = 'rounded px-1.5 py-0.5 font-bold ' +
        (isDeclined
          ? 'border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
          : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300');
      kindBadge.textContent = isDeclined
        ? (ca.declinedBadge || 'Declined')
        : isAdminBroadcast
          ? (ca.notificationBadge || 'Notification')
          : (ca.approvedStatusLabel || 'Confirmed Paid');
      top.appendChild(kindBadge);

      if (msg.orderId) {
        var oidSpan = document.createElement('span');
        oidSpan.className = 'font-mono-tabular font-semibold text-slate-700 dark:text-zinc-300';
        oidSpan.textContent = String(msg.orderId);
        top.appendChild(oidSpan);
      }
      if (!msg.read) {
        var newDot = document.createElement('span');
        newDot.className = 'inline-block h-2 w-2 rounded-full bg-amber-500';
        top.appendChild(newDot);
      }

      var titleP = document.createElement('p');
      titleP.className = 'text-xs sm:text-sm font-bold text-slate-900 dark:text-white';
      titleP.textContent = String(msg.title || '');

      var bodyP = document.createElement('p');
      bodyP.className = 'text-xs text-slate-700 dark:text-zinc-300';
      bodyP.textContent = String(msg.body || '');

      var timeP = document.createElement('p');
      timeP.className = 'text-[11px] text-slate-500 dark:text-zinc-400';
      timeP.textContent = String(msg.createdAtDisplay || '');

      left.appendChild(top);
      left.appendChild(titleP);
      left.appendChild(bodyP);
      left.appendChild(timeP);
      card.appendChild(left);

      if (!msg.read) {
        var readBtn = document.createElement('button');
        readBtn.type = 'button';
        readBtn.className = 'shrink-0 self-start rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] hover:border-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer';
        readBtn.textContent = ca.markReadBtn || 'Mark read';
        readBtn.addEventListener('click', function () {
          markCustomerMessageRead(msg.id, false);
        });
        card.appendChild(readBtn);
      }

      listEl.appendChild(card);
      if (msg.kind === 'ADMIN_BROADCAST' && !msg.read && customerMessagesObserver) {
        customerMessagesObserver.observe(card);
      }
    });
  }

  function renderMyTicketsGrid() {
    var pendingCountEl = document.getElementById('my-tickets-pending-count');
    var soldCountEl = document.getElementById('my-tickets-sold-count');
    var pendingSectionEl = document.getElementById('my-tickets-pending-section');
    var pendingGridEl = document.getElementById('my-tickets-pending-grid');
    var confirmedSectionEl = document.getElementById('my-tickets-confirmed-section');
    var confirmedGridEl = document.getElementById('my-tickets-confirmed-grid');
    var emptyEl = document.getElementById('my-tickets-empty');
    var rejBox = document.getElementById('my-rejected-orders-box');
    var rejList = document.getElementById('my-rejected-orders-list');
    var pendingList = Array.isArray(customerSessionState.pendingTickets) ? customerSessionState.pendingTickets : [];
    var soldList = Array.isArray(customerSessionState.soldTickets) ? customerSessionState.soldTickets : [];
    var rejectedOrders = Array.isArray(customerSessionState.rejectedOrders) ? customerSessionState.rejectedOrders : [];

    if (pendingCountEl) pendingCountEl.textContent = String(pendingList.length);
    if (soldCountEl) soldCountEl.textContent = String(soldList.length);

    if (rejBox && rejList) {
      while (rejList.firstChild) rejList.removeChild(rejList.firstChild);
      if (rejectedOrders.length === 0) {
        rejBox.classList.add('hidden');
      } else {
        rejBox.classList.remove('hidden');
        rejectedOrders.forEach(function (ro) {
          var rCard = document.createElement('div');
          rCard.className = 'rounded-xl border border-red-500/30 bg-red-50/70 dark:bg-red-950/20 p-3.5 space-y-1.5';
          var rHead = document.createElement('div');
          rHead.className = 'flex items-center justify-between gap-2 text-xs';
          var rId = document.createElement('span');
          rId.className = 'font-mono-tabular font-bold text-red-700 dark:text-red-300';
          rId.textContent = String(ro.id || '') + ' · ' + (Array.isArray(ro.ticketNumbers) ? ro.ticketNumbers.map(function (n) { return '#' + formatComboDisplay(n).replace(/^#/, ''); }).join(', ') : '');
          var rStatus = document.createElement('span');
          rStatus.className = 'rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300';
          rStatus.textContent = ro.status === 'FAILED' ? (ca.declinedBadge || 'Declined') : String(ro.status || (ca.declinedBadge || 'Declined'));
          rHead.appendChild(rId);
          rHead.appendChild(rStatus);

          var rCar = document.createElement('p');
          rCar.className = 'text-xs font-semibold text-slate-900 dark:text-white';
          rCar.textContent = String(ro.carName || '');

          var rReason = document.createElement('p');
          rReason.className = 'text-xs text-red-700 dark:text-red-300';
          rReason.textContent = (ca.rejectionReasonLabel || 'Reason') + ': ' + String(ro.rejectionReason || 'Payment rejected or hold expired.');

          rCard.appendChild(rHead);
          rCard.appendChild(rCar);
          rCard.appendChild(rReason);
          rejList.appendChild(rCard);
        });
      }
    }

    if (!pendingGridEl || !confirmedGridEl || !emptyEl) return;
    while (pendingGridEl.firstChild) pendingGridEl.removeChild(pendingGridEl.firstChild);
    while (confirmedGridEl.firstChild) confirmedGridEl.removeChild(confirmedGridEl.firstChild);

    var showPending = myTicketsFilter !== 'sold' ? pendingList : [];
    var showSold = myTicketsFilter !== 'pending' ? soldList : [];

    if (pendingSectionEl) pendingSectionEl.classList.toggle('hidden', showPending.length === 0);
    if (confirmedSectionEl) confirmedSectionEl.classList.toggle('hidden', showSold.length === 0);
    emptyEl.classList.toggle('hidden', (showPending.length + showSold.length) > 0);

    var custName = (customerSessionState.customer && customerSessionState.customer.participantName) || '';
    var custPhone = (customerSessionState.customer && customerSessionState.customer.phoneNumber) || '';

    showPending.forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'rounded-xl border border-amber-500/40 bg-white dark:bg-[#090B0E] p-4 flex items-center justify-between gap-3';

      var left = document.createElement('div');
      left.className = 'min-w-0';

      var topRow = document.createElement('div');
      topRow.className = 'flex items-center gap-2';
      var numSpan = document.createElement('span');
      numSpan.className = 'font-mono-tabular text-base font-bold text-amber-600 dark:text-amber-400';
      numSpan.setAttribute('data-status', 'pending');
      numSpan.textContent = String(item.displayTicket || ('#' + (item.ticketNumber || '')));
      var orderSpan = document.createElement('span');
      orderSpan.className = 'font-mono-tabular text-[11px] text-slate-500 dark:text-zinc-400';
      orderSpan.textContent = String(item.orderId || '');
      topRow.appendChild(numSpan);
      topRow.appendChild(orderSpan);

      var carP = document.createElement('p');
      carP.className = 'text-xs font-semibold text-slate-900 dark:text-white truncate mt-1';
      carP.textContent = String(item.carName || '');

      var dateP = document.createElement('p');
      dateP.className = 'text-[11px] text-slate-500 dark:text-zinc-400 truncate';
      dateP.textContent = String(item.drawDateDisplay || '');

      var holdText = formatHoldCountdownText(item.expiresAtIso, item.purchasedAtMs);
      left.appendChild(topRow);
      left.appendChild(carP);
      left.appendChild(dateP);
      if (holdText) {
        var holdP = document.createElement('p');
        holdP.className = 'font-mono-tabular text-[11px] font-semibold text-amber-600 dark:text-amber-400 mt-1';
        holdP.textContent = holdText;
        left.appendChild(holdP);
      }

      var right = document.createElement('div');
      right.className = 'text-right shrink-0 flex flex-col items-end gap-1';
      var badge = document.createElement('span');
      badge.className = 'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400';
      badge.textContent = ca.pendingBadge || 'Pending';

      var refSpan = document.createElement('span');
      refSpan.className = 'font-mono-tabular text-[11px] text-slate-500 dark:text-zinc-400';
      refSpan.textContent = (item.paymentChannel ? String(item.paymentChannel) + ' · ' : '') + String(item.transactionRef || item.telebirrRef || '');

      right.appendChild(badge);
      right.appendChild(refSpan);
      card.appendChild(left);
      card.appendChild(right);
      pendingGridEl.appendChild(card);
    });

    showSold.forEach(function (item) {
      var dCard = document.createElement('div');
      dCard.className = 'rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-[#0B1218] via-[#090D12] to-[#0D1A15] text-white p-4 shadow-md flex flex-col justify-between gap-3';

      var dHdr = document.createElement('div');
      dHdr.className = 'flex items-start justify-between gap-2 border-b border-emerald-500/20 pb-2.5';
      var dBrandWrap = document.createElement('div');
      var dTitle = document.createElement('p');
      dTitle.className = 'text-[11px] font-bold tracking-wide text-emerald-400';
      dTitle.textContent = ca.digitalTicketTitle || 'ጸጋዬ የመኪና ዕጣ ሎተሪ';
      var dSub = document.createElement('p');
      dSub.className = 'text-xs font-semibold text-white truncate mt-0.5';
      dSub.textContent = String(item.carName || '');
      dBrandWrap.appendChild(dTitle);
      dBrandWrap.appendChild(dSub);

      var dBadge = document.createElement('span');
      dBadge.className = 'rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300 shrink-0';
      dBadge.textContent = ca.soldBadge || 'Sold';
      dHdr.appendChild(dBrandWrap);
      dHdr.appendChild(dBadge);

      var dBody = document.createElement('div');
      dBody.className = 'flex items-center justify-between gap-3';

      var dMeta = document.createElement('div');
      dMeta.className = 'min-w-0 space-y-1 text-xs';
      var dTicketNum = document.createElement('div');
      dTicketNum.className = 'font-mono-tabular text-2xl font-extrabold text-amber-400 tracking-tight';
      dTicketNum.setAttribute('data-status', 'sold');
      dTicketNum.textContent = String(item.displayTicket || ('#' + (item.ticketNumber || '')));

      var dOwner = document.createElement('p');
      dOwner.className = 'text-xs font-medium text-zinc-200 truncate';
      dOwner.textContent = custName + (custPhone ? ' · ' + custPhone : '');

      var dRef = document.createElement('p');
      dRef.className = 'font-mono-tabular text-[11px] text-zinc-400 truncate';
      dRef.textContent = (ca.refLabel || 'Ref') + ': ' + String(item.transactionRef || item.telebirrRef || item.orderId || '');

      var dDraw = document.createElement('p');
      dDraw.className = 'text-[11px] text-zinc-400 truncate';
      dDraw.textContent = String(item.drawDateDisplay || '');

      dMeta.appendChild(dTicketNum);
      dMeta.appendChild(dOwner);
      dMeta.appendChild(dRef);
      dMeta.appendChild(dDraw);

      var qrPayload = 'YONI-EKUB|' + String(item.orderId || '') + '|' + String(item.ticketNumber || '') + '|' + String(item.transactionRef || item.telebirrRef || '');
      var qrBox = document.createElement('div');
      qrBox.className = 'rounded-lg bg-white p-1.5 shrink-0';
      if (window.TsegayeTicketCard && typeof window.TsegayeTicketCard.createQrSvgElement === 'function') {
        qrBox.appendChild(window.TsegayeTicketCard.createQrSvgElement(qrPayload, 72));
      }

      dBody.appendChild(dMeta);
      dBody.appendChild(qrBox);

      var dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer';
      dlBtn.textContent = ca.downloadTicketPng || 'Download Ticket Image';
      dlBtn.addEventListener('click', function () {
        if (window.TsegayeTicketCard && typeof window.TsegayeTicketCard.downloadDigitalTicketPng === 'function') {
          window.TsegayeTicketCard.downloadDigitalTicketPng({
            ticketNumber: String(item.ticketNumber || ''),
            carName: String(item.carName || ''),
            drawDateDisplay: String(item.drawDateDisplay || ''),
            participantName: custName,
            phoneNumber: custPhone,
            orderId: String(item.orderId || ''),
            paymentChannel: String(item.paymentChannel || 'Telebirr'),
            transactionRef: String(item.transactionRef || item.telebirrRef || ''),
            status: String(item.status || 'PAID'),
            brandTitle: ca.digitalTicketTitle || 'ጸጋዬ የመኪና ዕጣ ሎተሪ',
          });
        }
      });

      dCard.appendChild(dHdr);
      dCard.appendChild(dBody);
      dCard.appendChild(dlBtn);
      var shareRow = document.createElement('div');
      shareRow.className = 'mt-2 grid grid-cols-2 gap-2';
      [
        { label: 'Telegram', url: 'https://t.me/share/url?text=' },
        { label: 'WhatsApp', url: 'https://wa.me/?text=' }
      ].forEach(function (platform) {
        var shareLink = document.createElement('a');
        shareLink.target = '_blank';
        shareLink.rel = 'noopener noreferrer';
        shareLink.className = 'inline-flex items-center justify-center rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300';
        shareLink.textContent = 'Share via ' + platform.label;
        var shareText = 'Official Tsegaye Car Lottery ticket #' + String(item.ticketNumber || '').padStart(4, '0') +
          ' · ' + String(item.carName || '') + ' · ' + String(item.status || 'Confirmed') +
          ' · Verification: ' + String(item.orderId || '');
        shareLink.href = platform.url + encodeURIComponent(shareText);
        shareRow.appendChild(shareLink);
      });
      dCard.appendChild(shareRow);
      confirmedGridEl.appendChild(dCard);
    });
  }

  function syncCustomerAuthUI() {
    var authed = Boolean(customerSessionState && customerSessionState.authenticated && customerSessionState.customer);
    var cust = authed ? customerSessionState.customer : null;
    var msgs = Array.isArray(customerSessionState.messages) ? customerSessionState.messages : [];
    var unreadCount = typeof customerSessionState.unreadMessageCount === 'number'
      ? customerSessionState.unreadMessageCount
      : msgs.filter(function (m) { return !m.read; }).length;

    var navOut = document.getElementById('nav-auth-logged-out');
    var navIn = document.getElementById('nav-auth-logged-in');
    var navName = document.getElementById('nav-auth-user-name');
    var navPhone = document.getElementById('nav-auth-user-phone');
    var navMsgBadge = document.getElementById('nav-messages-badge');
    if (navOut) {
      navOut.classList.toggle('hidden', authed);
      navOut.classList.toggle('sm:inline-flex', !authed);
    }
    if (navIn) {
      navIn.classList.toggle('hidden', !authed);
      navIn.classList.toggle('inline-flex', authed);
    }
    if (navName) navName.textContent = cust ? String(cust.participantName || '') : '';
    if (navPhone) navPhone.textContent = cust ? ('(' + String(cust.maskedPhone || '') + ')') : '';
    if (navMsgBadge) {
      navMsgBadge.textContent = String(unreadCount);
      navMsgBadge.classList.toggle('hidden', !authed || unreadCount <= 0);
    }

    var mobOut = document.getElementById('mobile-auth-logged-out');
    var mobIn = document.getElementById('mobile-auth-logged-in');
    var mobName = document.getElementById('mobile-auth-user-name');
    var mobPhone = document.getElementById('mobile-auth-user-phone');
    var mobMsgBadge = document.getElementById('mobile-messages-badge');
    if (mobOut) {
      mobOut.classList.toggle('hidden', authed);
      mobOut.classList.toggle('w-full', !authed);
      mobOut.classList.toggle('inline-flex', !authed);
    }
    if (mobIn) mobIn.classList.toggle('hidden', !authed);
    if (mobName) mobName.textContent = cust ? String(cust.participantName || '') : '';
    if (mobPhone) mobPhone.textContent = cust ? String(cust.phoneNumber || '') : '';
    if (mobMsgBadge) {
      mobMsgBadge.textContent = String(unreadCount);
      mobMsgBadge.classList.toggle('hidden', !authed || unreadCount <= 0);
    }

    var hdrAuthed = document.getElementById('my-tickets-header-authed');
    var hdrGuest = document.getElementById('my-tickets-header-guest');
    var guestBox = document.getElementById('my-tickets-guest-box');
    var authedBox = document.getElementById('my-tickets-authed-box');
    var uName = document.getElementById('my-tickets-user-name');
    var uPhone = document.getElementById('my-tickets-user-phone');
    var acctLabel = document.getElementById('dashboard-account-label');
    var privateDashboard = document.getElementById('dashboard');

    if (privateDashboard) privateDashboard.classList.toggle('hidden', !authed);
    if (hdrAuthed) {
      hdrAuthed.classList.toggle('hidden', !authed);
      hdrAuthed.classList.toggle('flex', authed);
    }
    if (hdrGuest) {
      hdrGuest.classList.toggle('hidden', authed);
      hdrGuest.classList.toggle('flex', !authed);
    }
    if (guestBox) guestBox.classList.toggle('hidden', authed);
    if (authedBox) authedBox.classList.toggle('hidden', !authed);
    if (uName) uName.textContent = cust ? String(cust.participantName || '') : '';
    if (uPhone) uPhone.textContent = cust ? ('(' + String(cust.phoneNumber || '') + ')') : '';
    if (acctLabel) {
      acctLabel.textContent = cust
        ? (String(cust.participantName || '') + ' · ' + String(cust.phoneNumber || ''))
        : '+251 911 482 910';
    }

    renderMyTicketsGrid();
    renderCustomerMessages();
  }

  async function refreshCustomerSession() {
    try {
      var res = await fetch('/api/customer/me', { credentials: 'same-origin' });
      if (!res.ok) return;
      var data = await res.json();
      customerSessionState = {
        authenticated: Boolean(data.authenticated && data.customer),
        customer: data.customer || null,
        orders: Array.isArray(data.orders) ? data.orders : [],
        pendingTickets: Array.isArray(data.pendingTickets) ? data.pendingTickets : [],
        soldTickets: Array.isArray(data.soldTickets) ? data.soldTickets : [],
        rejectedOrders: Array.isArray(data.rejectedOrders) ? data.rejectedOrders : [],
        messages: Array.isArray(data.messages) ? data.messages : [],
        unreadMessageCount: typeof data.unreadMessageCount === 'number' ? data.unreadMessageCount : 0,
      };
      syncCustomerAuthUI();
    } catch (_) {}
  }

  document.querySelectorAll('[data-open-auth]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tab = btn.getAttribute('data-open-auth') || 'login';
      pendingCheckoutLotteryId = null;
      openAuthModal(tab, '');
      if (mobileDrawer && !mobileDrawer.classList.contains('hidden') && mobileMenuBtn) {
        mobileMenuBtn.click();
      }
    });
  });

  document.querySelectorAll('[data-open-my-tickets]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (mobileDrawer && !mobileDrawer.classList.contains('hidden') && mobileMenuBtn) {
        mobileMenuBtn.click();
      }
      var el = document.getElementById('my-tickets') || document.getElementById('dashboard');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.location.href = '/?section=dashboard&lang=' + lang;
      }
    });
  });

  document.querySelectorAll('[data-open-messages]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (mobileDrawer && !mobileDrawer.classList.contains('hidden') && mobileMenuBtn) {
        mobileMenuBtn.click();
      }
      var el = document.getElementById('customer-messages') || document.getElementById('my-tickets') || document.getElementById('dashboard');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.location.href = '/?section=dashboard&lang=' + lang;
      }
    });
  });

  var markAllMsgsBtn = document.getElementById('cust-mark-all-read-btn');
  if (markAllMsgsBtn) {
    markAllMsgsBtn.addEventListener('click', function () {
      markCustomerMessageRead(null, true);
    });
  }

  document.querySelectorAll('[data-customer-logout]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      try {
        await fetch('/api/customer/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
      } catch (_) {}
      customerSessionState = {
        authenticated: false,
        customer: null,
        orders: [],
        pendingTickets: [],
        soldTickets: [],
        rejectedOrders: [],
        messages: [],
        unreadMessageCount: 0,
      };
      pendingCheckoutLotteryId = null;
      syncCustomerAuthUI();
      if (mobileDrawer && !mobileDrawer.classList.contains('hidden') && mobileMenuBtn) {
        mobileMenuBtn.click();
      }
    });
  });

  if (authTabLoginBtn) authTabLoginBtn.addEventListener('click', function () { setAuthTab('login'); });
  if (authTabRegisterBtn) authTabRegisterBtn.addEventListener('click', function () { setAuthTab('register'); });
  if (closeAuthBtn) closeAuthBtn.addEventListener('click', function () { closeAuthModal(true); });
  if (authModal) {
    authModal.addEventListener('click', function (e) {
      if (e.target === authModal) closeAuthModal(true);
    });
  }
  if (authSwitchCta) {
    authSwitchCta.addEventListener('click', function () {
      var next = authSwitchCta.getAttribute('data-switch-target') || 'register';
      setAuthTab(next);
    });
  }
  document.querySelectorAll('[data-my-tickets-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      myTicketsFilter = btn.getAttribute('data-my-tickets-filter') || 'all';
      document.querySelectorAll('[data-my-tickets-filter]').forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('bg-emerald-600', on);
        b.classList.toggle('text-white', on);
        b.classList.toggle('text-slate-600', !on);
        b.classList.toggle('dark:text-zinc-400', !on);
      });
      renderMyTicketsGrid();
    });
  });

  if (authForm) {
    authForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      showAuthError('', null);
      var nameVal = (authFullNameInput ? authFullNameInput.value : '').trim();
      var countryVal = (authCountryInput ? authCountryInput.value : '').trim();
      var phoneVal = (authPhoneInput ? authPhoneInput.value : '').trim();
      var pinVal = (authPinInput ? authPinInput.value : '').trim();

      if (authTab === 'register' && nameVal.length < 2) {
        showAuthError(ca.invalidNameErr || 'Please enter your full name (at least 2 characters).', null);
        return;
      }
      if (authTab === 'register' && countryVal.length < 2) {
        showAuthError(ca.invalidCountryErr || 'Please enter your Country / Region.', null);
        if (authCountryInput) authCountryInput.focus();
        return;
      }
      if (!isValidEthioMobile(phoneVal)) {
        showAuthError(ca.invalidPhoneErr || 'Enter a valid Ethiopian phone number (+251..., 09..., or 07...).', null);
        return;
      }
      if (!/^\d{4}$/.test(pinVal)) {
        showAuthError(ca.invalidPinErr || 'PIN must be exactly 4 digits.', null);
        return;
      }

      var normalizedPhone = normalizeEthioMobile(phoneVal);
      if (authSubmitBtn) authSubmitBtn.disabled = true;
      if (authSubmitLabel) {
        authSubmitLabel.textContent = authTab === 'register'
          ? (ca.registering || 'Creating Account...')
          : (ca.loggingIn || 'Logging in...');
      }

      try {
        var endpoint = authTab === 'register' ? '/api/customer/register' : '/api/customer/login';
        var payload = authTab === 'register'
          ? {
              fullName: nameVal,
              location: authLocationInput ? authLocationInput.value.trim() : '',
              country: countryVal,
              phoneNumber: normalizedPhone,
              pin: pinVal,
            }
          : { phoneNumber: normalizedPhone, pin: pinVal };

        var res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify(payload),
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          var sw = data.code === 'NOT_REGISTERED'
            ? 'register'
            : (data.code === 'ALREADY_REGISTERED' ? 'login' : null);
          showAuthError(data.detail || 'Authentication failed.', sw);
          return;
        }

        var resumeLotteryId = pendingCheckoutLotteryId;
        pendingCheckoutLotteryId = null;
        if (resumeLotteryId) {
          try {
            window.sessionStorage.setItem(pendingCheckoutStorageKey, resumeLotteryId);
          } catch (error) {
            console.warn('Could not preserve the pending checkout after login.', error);
            customerSessionState = {
              authenticated: Boolean(data.authenticated && data.customer),
              customer: data.customer || null,
              orders: Array.isArray(data.orders) ? data.orders : [],
              pendingTickets: Array.isArray(data.pendingTickets) ? data.pendingTickets : [],
              soldTickets: Array.isArray(data.soldTickets) ? data.soldTickets : [],
              rejectedOrders: Array.isArray(data.rejectedOrders) ? data.rejectedOrders : [],
              messages: Array.isArray(data.messages) ? data.messages : [],
              unreadMessageCount: typeof data.unreadMessageCount === 'number' ? data.unreadMessageCount : 0,
            };
            syncCustomerAuthUI();
            closeAuthModal(false);
            openCheckout(resumeLotteryId);
            return;
          }
        }
        window.location.reload();
      } catch (_) {
        showAuthError('Network error. Please try again.', null);
      } finally {
        if (authSubmitBtn) authSubmitBtn.disabled = false;
        if (authSubmitLabel) {
          authSubmitLabel.textContent = authTab === 'register'
            ? (ca.registerBtn || 'Create Account & Login')
            : (ca.loginBtn || 'Login');
        }
      }
    });
  }

  setInterval(function () {
    if (customerSessionState && customerSessionState.authenticated) {
      refreshCustomerSession();
    }
  }, 25000);

  if (document.getElementById('desktop-number-tiles') && checkoutState.lottery) {
    updateDesktopShowcase(0, true);
    refreshLotteryAvailability(checkoutState.lottery.id);
  }
  syncCustomerAuthUI();
  try {
    var resumeLotteryId = window.sessionStorage.getItem(pendingCheckoutStorageKey);
    if (resumeLotteryId) {
      window.sessionStorage.removeItem(pendingCheckoutStorageKey);
      if (customerSessionState.authenticated) {
        window.setTimeout(function () {
          openCheckout(resumeLotteryId);
        }, 0);
      }
    }
  } catch (error) {
    console.warn('Could not restore the pending checkout after login.', error);
  }
})();
