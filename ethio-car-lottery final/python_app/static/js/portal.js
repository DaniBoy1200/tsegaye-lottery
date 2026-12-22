(function () {
  var bootEl = document.getElementById('portal-boot-data');
  var boot = bootEl ? JSON.parse(bootEl.textContent || '{}') : {};
  var LANG_STORAGE_KEY = 'ethio_car_lottery_lang';

  if (boot.lang) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, boot.lang);
      document.cookie = LANG_STORAGE_KEY + '=' + boot.lang + '; path=/; max-age=31536000; SameSite=Lax';
    } catch (_) {}
  }

  window.addEventListener('storage', function (e) {
    if (e.key === LANG_STORAGE_KEY && (e.newValue === 'en' || e.newValue === 'am' || e.newValue === 'om') && e.newValue !== boot.lang) {
      var u = new URL(window.location.href);
      u.searchParams.set('lang', e.newValue);
      window.location.href = u.toString();
    }
  });

  // Language toggle across portal views
  document.querySelectorAll('[data-toggle-lang]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var nextLang = btn.getAttribute('data-toggle-lang') || 'en';
      try {
        localStorage.setItem(LANG_STORAGE_KEY, nextLang);
        document.cookie = LANG_STORAGE_KEY + '=' + nextLang + '; path=/; max-age=31536000; SameSite=Lax';
      } catch (_) {}
      var url = new URL(window.location.href);
      url.searchParams.set('lang', nextLang);
      window.location.href = url.toString();
    });
  });

  // Status banner helpers
  var banner = document.getElementById('portal-status-banner');
  var bannerText = document.getElementById('portal-status-text');
  var dismissBannerBtn = document.getElementById('dismiss-portal-banner-btn');
  function showBanner(msg) {
    if (!banner || !bannerText) return;
    bannerText.textContent = msg;
    banner.classList.remove('hidden');
  }
  if (dismissBannerBtn && banner) {
    dismissBannerBtn.addEventListener('click', function () {
      banner.classList.add('hidden');
    });
  }

  // Restore last active portal tab after API reload
  var activePortalView = new URLSearchParams(window.location.search).get('view') || 'admin';
  var tabStorageKey = 'ethio_portal_active_tab_' + window.location.pathname + '_' + activePortalView;
  var tabButtons = document.querySelectorAll('[data-portal-tab]');
  var sections = document.querySelectorAll('[data-portal-section]');
  var crumbEl = document.getElementById('admin-active-crumb');

  function setActiveTab(tabId) {
    tabButtons.forEach(function (btn) {
      var isMatch = btn.getAttribute('data-portal-tab') === tabId;
      btn.classList.toggle('bg-emerald-600', isMatch);
      btn.classList.toggle('text-white', isMatch);
      btn.classList.toggle('text-slate-600', !isMatch);
      btn.classList.toggle('dark:text-zinc-400', !isMatch);
      if (isMatch && crumbEl) {
        crumbEl.textContent = btn.getAttribute('data-tab-label') || tabId;
      }
    });
    sections.forEach(function (sec) {
      sec.classList.toggle('hidden', sec.getAttribute('data-portal-section') !== tabId);
    });
    try {
      sessionStorage.setItem(tabStorageKey, tabId);
    } catch (_) {}
  }

  tabButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setActiveTab(btn.getAttribute('data-portal-tab'));
    });
  });

  var memberRoundSearchInput = document.querySelector('[data-member-round-search]');
  var memberRoundSearchEmpty = document.querySelector('[data-member-round-search-empty]');
  var testMemberPreviewCard = document.getElementById('test-member-preview-card');
  var testMemberPreviewToggle = document.getElementById('toggle-test-member-preview');

  function applyMemberRoundSearch() {
    var query = memberRoundSearchInput ? memberRoundSearchInput.value.trim().toLowerCase() : '';
    var visibleCount = 0;
    document.querySelectorAll('[data-member-round-card]').forEach(function (card) {
      if (card.hasAttribute('data-member-demo-card') && card.classList.contains('hidden')) return;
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
  if (testMemberPreviewToggle && testMemberPreviewCard) {
    testMemberPreviewToggle.addEventListener('click', function () {
      var showPreview = testMemberPreviewCard.classList.contains('hidden');
      testMemberPreviewCard.classList.toggle('hidden', !showPreview);
      testMemberPreviewToggle.setAttribute('aria-pressed', showPreview ? 'true' : 'false');
      testMemberPreviewToggle.textContent = showPreview ? 'Hide test members' : 'Show test members';
      applyMemberRoundSearch();
    });
  }

  document.querySelectorAll('[data-open-member-directory]').forEach(function (button) {
    button.addEventListener('click', function () {
      var lotteryId = button.getAttribute('data-open-member-directory');
      var modal = document.querySelector('[data-member-directory-modal="' + lotteryId + '"]');
      if (!modal) return;
      modal.classList.remove('hidden');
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
  });

  try {
    var savedTab = sessionStorage.getItem(tabStorageKey);
    if (savedTab && document.querySelector('[data-portal-tab="' + savedTab + '"]')) {
      setActiveTab(savedTab);
    }
    var flashMsg = sessionStorage.getItem('ethio_portal_flash');
    if (flashMsg) {
      sessionStorage.removeItem('ethio_portal_flash');
      showBanner(flashMsg);
    }
  } catch (_) {}

  function reloadWithFlash(msg) {
    try {
      sessionStorage.setItem('ethio_portal_flash', msg);
    } catch (_) {}
    window.location.reload();
  }

  async function apiRequest(url, method, body) {
    var isFormData = body instanceof FormData;
    var headers = { 'X-Requested-With': 'XMLHttpRequest' };
    if (!isFormData) headers['Content-Type'] = 'application/json';
    var res = await fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: headers,
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
    var data = null;
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      var detail = (data && (data.detail || data.message)) || 'Request failed';
      throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    }
    return data;
  }

  // Modal helpers
  function openModal(id) {
    var m = document.getElementById(id);
    if (m) m.classList.remove('hidden');
  }
  function closeModal(id) {
    var m = document.getElementById(id);
    if (m) m.classList.add('hidden');
  }
  document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      closeModal(btn.getAttribute('data-close-modal'));
    });
  });

  var openCreateBtn = document.getElementById('open-create-lottery-btn');
  if (openCreateBtn) {
    openCreateBtn.addEventListener('click', function () {
      setActiveTab('lotteries');
      var createErr = document.getElementById('create-lottery-error');
      if (createErr) {
        createErr.textContent = '';
        createErr.classList.add('hidden');
      }
      var createFormEl = document.getElementById('create-lottery-form');
      if (createFormEl) createFormEl.reset();
      var clonedIdEl = document.getElementById('new-cloned-from-id');
      if (clonedIdEl) clonedIdEl.value = '';
      var feeEl = document.getElementById('new-service-fee');
      if (feeEl) feeEl.value = '0';
      var fullSoldEl = document.getElementById('new-require-full-sold');
      if (fullSoldEl) fullSoldEl.checked = false;
      openModal('create-lottery-modal');
    });
  }

  // Copy private portal URLs (Admin Overview)
  document.querySelectorAll('[data-copy-portal]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var p = btn.getAttribute('data-copy-portal');
      var url = p === 'company'
        ? window.location.origin + '/portal/login?portal=company&lang=en'
        : window.location.origin + '/admin?lang=en';
      try {
        await navigator.clipboard.writeText(url);
        showBanner('Copied private ' + p + ' portal URL: ' + url);
      } catch (_) {
        showBanner('Private ' + p + ' portal URL: ' + url);
      }
    });
  });

  // Admin Lotteries Search + Status Filter
  var adminSearchInput = document.getElementById('admin-lottery-search');
  var adminFilterBtns = document.querySelectorAll('[data-admin-lottery-filter]');
  var activeAdminFilter = 'all';

  function applyAdminLotteryFilter() {
    var q = adminSearchInput ? adminSearchInput.value.trim().toLowerCase() : '';
    document.querySelectorAll('.admin-lottery-row').forEach(function (row) {
      var st = row.getAttribute('data-status') || 'active';
      var hay = row.getAttribute('data-search') || '';
      var matchesFilter = activeAdminFilter === 'all' || st === activeAdminFilter;
      var matchesSearch = !q || hay.indexOf(q) !== -1;
      row.classList.toggle('hidden', !(matchesFilter && matchesSearch));
    });
  }

  if (adminSearchInput) {
    adminSearchInput.addEventListener('input', applyAdminLotteryFilter);
  }
  adminFilterBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeAdminFilter = btn.getAttribute('data-admin-lottery-filter') || 'all';
      adminFilterBtns.forEach(function (b) {
        var active = b === btn;
        b.classList.toggle('bg-emerald-600', active);
        b.classList.toggle('text-white', active);
        b.classList.toggle('text-slate-600', !active);
        b.classList.toggle('dark:text-zinc-400', !active);
      });
      applyAdminLotteryFilter();
    });
  });

  // Orders Sub-Tabs & Search (Admin & Company)
  var orderSearchInput = document.getElementById('portal-order-search');
  var orderTabButtons = document.querySelectorAll('[data-portal-order-tab]');
  var activeOrderTab = 'all';

  function applyPortalOrderFilter() {
    var q = orderSearchInput ? orderSearchInput.value.trim().toLowerCase() : '';
    document.querySelectorAll('.portal-order-row').forEach(function (row) {
      var hay = row.getAttribute('data-order-search') || '';
      var st = row.getAttribute('data-order-status') || '';
      var matchesTab =
        activeOrderTab === 'all' ||
        (activeOrderTab === 'pending' && st === 'PENDING') ||
        (activeOrderTab === 'confirmed' && (st === 'PAID' || st === 'CONFIRMED_PAID')) ||
        (activeOrderTab === 'declined' && st === 'FAILED') ||
        (activeOrderTab === 'cancelled' && st === 'CANCELLED');
      var matchesSearch = !q || hay.indexOf(q) !== -1;
      row.classList.toggle('hidden', !(matchesTab && matchesSearch));
    });
  }

  function setPortalOrderTab(nextTab) {
    activeOrderTab = nextTab || 'all';
    orderTabButtons.forEach(function (btn) {
      var on = btn.getAttribute('data-portal-order-tab') === activeOrderTab;
      btn.classList.toggle('bg-emerald-600', on);
      btn.classList.toggle('text-white', on);
      btn.classList.toggle('text-slate-600', !on);
      btn.classList.toggle('dark:text-zinc-400', !on);
    });
    applyPortalOrderFilter();
  }

  orderTabButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setPortalOrderTab(btn.getAttribute('data-portal-order-tab') || 'all');
    });
  });

  if (orderSearchInput) {
    orderSearchInput.addEventListener('input', applyPortalOrderFilter);
  }

  // Operator Notification Bell Dropdown & 12s Polling
  var portalLabels = boot.portal || {};
  var notificationForm = document.getElementById('admin-notification-form');
  var notificationHistoryBody = document.getElementById('notification-history-body');
  var notificationHistoryEmpty = document.getElementById('notification-history-empty');
  var notificationHistorySearch = document.getElementById('notification-history-search');
  var notificationHistoryStatus = document.getElementById('notification-history-status');
  var notificationLoadError = document.getElementById('notification-load-error');
  var notificationLoadErrorText = document.getElementById('notification-load-error-text');
  var notificationBody = document.getElementById('notification-body');
  var notificationBodyCount = document.getElementById('notification-body-count');
  var notificationCampaigns = [];

  function updateNotificationBodyCount() {
    if (notificationBody && notificationBodyCount) {
      notificationBodyCount.textContent = notificationBody.value.length.toLocaleString() + ' / 1,000';
    }
  }

  function getNotificationErrorMessage(err) {
    if (err instanceof TypeError && /fetch|network/i.test(err.message || '')) {
      return portalLabels.notificationConnectionError || 'Could not reach the application server. Check your connection and try again.';
    }
    return err && err.message ? err.message : 'Unable to complete the notification request.';
  }

  if (notificationBody) notificationBody.addEventListener('input', updateNotificationBodyCount);
  updateNotificationBodyCount();

  function setNotificationAudienceVisibility() {
    var selected = document.querySelector('input[name="notification-audience"]:checked');
    var picker = document.getElementById('notification-member-picker');
    if (picker) picker.classList.toggle('hidden', !selected || selected.value !== 'SELECTED');
  }

  function updateNotificationSelectedCount() {
    var countEl = document.getElementById('notification-selected-count');
    if (!countEl) return;
    countEl.textContent = String(document.querySelectorAll('[data-notification-member]:checked').length);
  }

  function setNotificationScheduleVisibility() {
    var selected = document.querySelector('input[name="notification-send-mode"]:checked');
    var wrap = document.getElementById('notification-schedule-wrap');
    var dateInput = document.getElementById('notification-scheduled-at');
    var schedule = Boolean(selected && selected.value === 'SCHEDULED');
    if (wrap) wrap.classList.toggle('hidden', !schedule);
    if (dateInput) {
      dateInput.required = schedule;
      dateInput.min = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
    }
  }

  function applyNotificationMemberSearch() {
    var input = document.getElementById('notification-member-search');
    var query = input ? input.value.trim().toLowerCase() : '';
    document.querySelectorAll('[data-notification-member-row]').forEach(function (row) {
      var haystack = (row.getAttribute('data-search') || '').toLowerCase();
      row.classList.toggle('hidden', Boolean(query) && haystack.indexOf(query) === -1);
    });
  }

  document.querySelectorAll('input[name="notification-audience"]').forEach(function (input) {
    input.addEventListener('change', setNotificationAudienceVisibility);
  });
  document.querySelectorAll('input[name="notification-send-mode"]').forEach(function (input) {
    input.addEventListener('change', setNotificationScheduleVisibility);
  });
  var notificationMemberSearch = document.getElementById('notification-member-search');
  if (notificationMemberSearch) notificationMemberSearch.addEventListener('input', applyNotificationMemberSearch);
  document.querySelectorAll('[data-notification-member]').forEach(function (input) {
    input.addEventListener('change', updateNotificationSelectedCount);
  });
  setNotificationAudienceVisibility();
  setNotificationScheduleVisibility();
  updateNotificationSelectedCount();

  function formatNotificationDate(raw) {
    if (!raw) return '—';
    var date = new Date(raw);
    if (Number.isNaN(date.getTime())) return String(raw);
    return date.toLocaleString();
  }

  function appendNotificationCell(row, value, className) {
    var cell = document.createElement('td');
    cell.className = className || 'px-4 py-3 align-top';
    cell.textContent = value == null ? '' : String(value);
    row.appendChild(cell);
    return cell;
  }

  function applyNotificationHistoryFilter() {
    if (!notificationHistoryBody) return;
    var query = notificationHistorySearch ? notificationHistorySearch.value.trim().toLowerCase() : '';
    var status = notificationHistoryStatus ? notificationHistoryStatus.value : 'ALL';
    var visible = 0;
    notificationHistoryBody.querySelectorAll('[data-notification-history-row]').forEach(function (row) {
      var text = (row.getAttribute('data-search') || '').toLowerCase();
      var rowStatus = row.getAttribute('data-status') || '';
      var matches = (!query || text.indexOf(query) !== -1) && (status === 'ALL' || status === rowStatus);
      row.classList.toggle('hidden', !matches);
      if (matches) visible += 1;
    });
    if (notificationHistoryEmpty) {
      notificationHistoryEmpty.classList.toggle('hidden', notificationCampaigns.length > 0 && visible > 0);
    }
  }

  async function cancelScheduledNotification(notificationId, button) {
    var confirmText = portalLabels.notificationCancelConfirm || 'Cancel this scheduled notification?';
    if (!window.confirm(confirmText)) return;
    if (button) button.disabled = true;
    try {
      await apiRequest('/api/admin/notifications/' + encodeURIComponent(notificationId), 'DELETE');
      showBanner(portalLabels.notificationCancelSchedule || 'Scheduled notification cancelled.');
      await loadAdminNotificationHistory();
    } catch (err) {
      showBanner(err.message);
      if (button) button.disabled = false;
    }
  }

  function renderAdminNotificationHistory(data) {
    if (!notificationHistoryBody) return;
    if (notificationLoadError) notificationLoadError.classList.add('hidden');
    notificationCampaigns = Array.isArray(data.notifications) ? data.notifications : [];
    var summary = data.summary || {};
    [
      ['campaigns', summary.campaigns],
      ['scheduled', summary.scheduled],
      ['targeted', summary.targeted],
      ['delivered', summary.delivered],
      ['failed', summary.failedRecipients],
      ['read', summary.read],
    ].forEach(function (entry) {
      var el = document.getElementById('notification-kpi-' + entry[0]);
      if (el) el.textContent = Number(entry[1] || 0).toLocaleString();
    });

    while (notificationHistoryBody.firstChild) notificationHistoryBody.removeChild(notificationHistoryBody.firstChild);
    notificationCampaigns.forEach(function (campaign) {
      var metrics = campaign.metrics || {};
      var row = document.createElement('tr');
      row.setAttribute('data-notification-history-row', '');
      row.setAttribute('data-status', String(campaign.status || ''));
      row.setAttribute('data-search', [campaign.title, campaign.targetDescription, campaign.channel].join(' '));
      var titleCell = appendNotificationCell(row, campaign.title || '', 'px-4 py-3 align-top font-semibold');
      if (campaign.failureReason) {
        var failure = document.createElement('span');
        failure.className = 'mt-1 block max-w-xs text-[10px] font-normal text-red-600 dark:text-red-300';
        failure.textContent = String(campaign.failureReason);
        titleCell.appendChild(failure);
      }
      appendNotificationCell(row, campaign.targetDescription || '—');
      appendNotificationCell(row, campaign.channel || '—');
      appendNotificationCell(
        row,
        formatNotificationDate(campaign.status === 'SENT' || campaign.status === 'FAILED'
          ? campaign.completedAt
          : campaign.scheduledAt),
        'px-4 py-3 align-top whitespace-nowrap'
      );
      var statusCell = appendNotificationCell(row, String(campaign.status || '').toLowerCase(), 'px-4 py-3 align-top');
      var statusBadge = document.createElement('span');
      statusBadge.className = 'inline-flex rounded-full px-2 py-1 text-[10px] font-bold uppercase ' +
        (campaign.status === 'SENT'
          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : campaign.status === 'SCHEDULED' || campaign.status === 'QUEUED' || campaign.status === 'DISPATCHING'
            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
            : 'bg-red-500/10 text-red-700 dark:text-red-300');
      statusBadge.textContent = String(campaign.status || '').replace('_', ' ');
      statusCell.textContent = '';
      statusCell.appendChild(statusBadge);
      appendNotificationCell(row, Number(metrics.totalTargeted || 0).toLocaleString());
      appendNotificationCell(row, Number(metrics.delivered || 0).toLocaleString());
      var failedCell = appendNotificationCell(row, Number(metrics.failed || 0).toLocaleString());
      if (Number(metrics.smsFailed || 0) > 0) {
        var smsFailure = document.createElement('span');
        smsFailure.className = 'mt-1 block text-[10px] text-amber-700 dark:text-amber-300';
        smsFailure.textContent = 'SMS failed: ' + Number(metrics.smsFailed).toLocaleString();
        failedCell.appendChild(smsFailure);
      }
      appendNotificationCell(
        row,
        Number(metrics.read || 0).toLocaleString() + ' (' + Number(metrics.readPercent || 0).toFixed(1) + '%)',
        'px-4 py-3 align-top whitespace-nowrap'
      );
      var actionCell = document.createElement('td');
      actionCell.className = 'px-4 py-3 text-right align-top';
      if (campaign.status === 'SCHEDULED') {
        var cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.className = 'rounded-md border border-red-300 dark:border-red-900/60 px-2.5 py-1.5 text-[10px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer whitespace-nowrap';
        cancelButton.textContent = portalLabels.notificationCancelSchedule || 'Cancel schedule';
        cancelButton.addEventListener('click', function () {
          cancelScheduledNotification(campaign.id, cancelButton);
        });
        actionCell.appendChild(cancelButton);
      } else {
        actionCell.textContent = '—';
      }
      row.appendChild(actionCell);
      notificationHistoryBody.appendChild(row);
    });
    if (notificationHistoryEmpty) {
      notificationHistoryEmpty.classList.toggle('hidden', notificationCampaigns.length > 0);
    }
    applyNotificationHistoryFilter();
  }

  async function loadAdminNotificationHistory() {
    if (!notificationHistoryBody) return;
    try {
      var result = await apiRequest('/api/admin/notifications', 'GET');
      renderAdminNotificationHistory(result);
    } catch (err) {
      if (notificationLoadErrorText) {
        var isConnectionError = err instanceof TypeError && /fetch|network/i.test(err.message || '');
        notificationLoadErrorText.textContent = isConnectionError
          ? getNotificationErrorMessage(err)
          : (portalLabels.notificationLoadError || 'Could not load notification history.') + ' ' + getNotificationErrorMessage(err);
      }
      if (notificationLoadError) notificationLoadError.classList.remove('hidden');
    }
  }

  var notificationRetryLoad = document.getElementById('notification-retry-load');
  if (notificationRetryLoad) notificationRetryLoad.addEventListener('click', loadAdminNotificationHistory);
  if (notificationHistorySearch) notificationHistorySearch.addEventListener('input', applyNotificationHistoryFilter);
  if (notificationHistoryStatus) notificationHistoryStatus.addEventListener('change', applyNotificationHistoryFilter);
  if (notificationHistoryBody) {
    loadAdminNotificationHistory();
    window.setInterval(function () {
      if (!document.hidden) loadAdminNotificationHistory();
    }, 15000);
  }

  if (notificationForm) {
    notificationForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      var errorEl = document.getElementById('notification-form-error');
      var statusEl = document.getElementById('notification-form-status');
      var sendBtn = document.getElementById('notification-send-btn');
      var title = document.getElementById('notification-title').value.trim();
      var body = document.getElementById('notification-body').value.trim();
      var audience = document.querySelector('input[name="notification-audience"]:checked');
      var sendMode = document.querySelector('input[name="notification-send-mode"]:checked');
      var channel = document.getElementById('notification-channel').value;
      var scheduledAt = document.getElementById('notification-scheduled-at').value;
      var participantIds = Array.prototype.map.call(
        document.querySelectorAll('[data-notification-member]:checked'),
        function (checkbox) { return checkbox.value; }
      );
      if (errorEl) {
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
      }
      if (!audience || !sendMode || !title || !body) {
        if (errorEl) {
          errorEl.textContent = 'Enter a title and message body.';
          errorEl.classList.remove('hidden');
        }
        return;
      }
      if (audience.value === 'SELECTED' && participantIds.length === 0) {
        if (errorEl) {
          errorEl.textContent = portalLabels.notificationSelectMembersHint || 'Select at least one member.';
          errorEl.classList.remove('hidden');
        }
        return;
      }
      if (sendMode.value === 'SCHEDULED' && !scheduledAt) {
        if (errorEl) {
          errorEl.textContent = portalLabels.notificationScheduleLabel || 'Choose a scheduled date and time.';
          errorEl.classList.remove('hidden');
        }
        return;
      }
      if (sendBtn) sendBtn.disabled = true;
      if (statusEl) statusEl.textContent = '';
      try {
        await apiRequest('/api/admin/notifications', 'POST', {
          title: title,
          body: body,
          channel: channel,
          audienceType: audience.value,
          participantIds: participantIds,
          sendMode: sendMode.value,
          scheduledAt: sendMode.value === 'SCHEDULED' ? scheduledAt : null,
        });
        notificationForm.reset();
        updateNotificationBodyCount();
        setNotificationAudienceVisibility();
        setNotificationScheduleVisibility();
        updateNotificationSelectedCount();
        if (statusEl) statusEl.textContent = portalLabels.notificationSendSuccess || 'Notification campaign saved.';
        await loadAdminNotificationHistory();
      } catch (err) {
        if (errorEl) {
          errorEl.textContent = getNotificationErrorMessage(err);
          errorEl.classList.remove('hidden');
        }
      } finally {
        if (sendBtn) sendBtn.disabled = false;
      }
    });
  }

  document.querySelectorAll('[data-cancel-order]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var orderId = btn.getAttribute('data-cancel-order');
      if (!orderId || !window.confirm(portalLabels.confirmCancelOrder || 'Cancel this order and release its tickets? This does not process a refund.')) return;
      btn.disabled = true;
      try {
        await apiRequest('/api/admin/orders/' + encodeURIComponent(orderId) + '/cancel', 'POST');
        reloadWithFlash((portalLabels.orderCancelledNotice || 'Order cancelled; tickets released and history retained.') + ' (' + orderId + ')');
      } catch (err) {
        showBanner(err.message);
        btn.disabled = false;
      }
    });
  });

  document.querySelectorAll('[data-disable-customer]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var phoneNumber = btn.getAttribute('data-customer-phone');
      if (!phoneNumber || !window.confirm(portalLabels.confirmDisableAccount || 'Disable this account? Existing ticket orders and payment history will be preserved.')) return;
      btn.disabled = true;
      try {
        await apiRequest('/api/admin/customer/deactivate', 'POST', { phoneNumber: phoneNumber });
        reloadWithFlash(portalLabels.customerAccountDisabledNotice || 'Customer account disabled; existing orders preserved.');
      } catch (err) {
        showBanner(err.message);
        btn.disabled = false;
      }
    });
  });

  document.querySelectorAll('[data-reset-customer]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var phoneNumber = btn.getAttribute('data-reset-customer');
      var resetTab = document.querySelector('[data-portal-tab="pin-reset"]');
      if (resetTab) resetTab.click();
      var phoneInput = document.getElementById('admin-customer-pin-reset-phone');
      if (phoneInput) {
        phoneInput.value = phoneNumber || '';
        phoneInput.focus();
      }
    });
  });

  var notifWrap = document.getElementById('portal-notif-wrap');
  var notifBtn = document.getElementById('portal-notif-btn');
  var notifBadge = document.getElementById('portal-notif-badge');
  var notifDropdown = document.getElementById('portal-notif-dropdown');
  var notifListEl = document.getElementById('portal-notif-list');
  var notifMarkAllBtn = document.getElementById('portal-notif-mark-all');
  var portalNotifications = Array.isArray(boot.notifications) ? boot.notifications : [];
  var portalUnreadNotifs = Number(boot.unreadNotificationsCount || 0);

  function jumpToPortalOrder(orderId) {
    if (!orderId) return;
    if (notifDropdown) notifDropdown.classList.add('hidden');
    if (notifBtn) notifBtn.setAttribute('aria-expanded', 'false');
    setActiveTab('orders');
    setPortalOrderTab('all');
    if (orderSearchInput) orderSearchInput.value = orderId;
    applyPortalOrderFilter();
    var previewBtn = document.querySelector('[data-preview-receipt="' + orderId + '"]');
    if (previewBtn) {
      previewBtn.click();
    } else {
      try {
        sessionStorage.setItem('ethio_portal_jump_order', orderId);
      } catch (_) {}
      window.location.reload();
    }
  }

  async function markOperatorNotificationRead(notifId, markAll) {
    try {
      var res = await apiRequest('/api/operator/notifications/read', 'POST', markAll ? { all: true } : { notificationId: notifId });
      if (res && Array.isArray(res.notifications)) {
        portalNotifications = res.notifications;
        portalUnreadNotifs = typeof res.unreadCount === 'number'
          ? res.unreadCount
          : portalNotifications.filter(function (n) { return !n.read; }).length;
      } else {
        portalNotifications = portalNotifications.map(function (n) {
          if (markAll || n.id === notifId) return Object.assign({}, n, { read: true });
          return n;
        });
        portalUnreadNotifs = portalNotifications.filter(function (n) { return !n.read; }).length;
      }
      renderOperatorNotifications();
    } catch (_) {}
  }

  function renderOperatorNotifications() {
    if (notifBadge) {
      notifBadge.textContent = String(portalUnreadNotifs);
      notifBadge.classList.toggle('hidden', portalUnreadNotifs <= 0);
    }
    if (notifMarkAllBtn) {
      notifMarkAllBtn.classList.toggle('hidden', portalUnreadNotifs <= 0);
    }
    if (!notifListEl) return;
    while (notifListEl.firstChild) notifListEl.removeChild(notifListEl.firstChild);

    if (portalNotifications.length === 0) {
      var emptyDiv = document.createElement('div');
      emptyDiv.className = 'p-6 text-center text-xs text-slate-500 dark:text-zinc-400';
      emptyDiv.textContent = portalLabels.notificationsEmpty || 'No notifications yet.';
      notifListEl.appendChild(emptyDiv);
      return;
    }

    portalNotifications.slice(0, 40).forEach(function (n) {
      var row = document.createElement('div');
      row.className = 'p-3.5 space-y-1.5 ' + (n.read ? 'bg-white dark:bg-[#11151B]' : 'bg-amber-50/70 dark:bg-amber-950/15');

      var top = document.createElement('div');
      top.className = 'flex items-center justify-between gap-2 text-[11px]';

      var tag = document.createElement('span');
      var isReceipt = n.kind === 'RECEIPT_SUBMITTED';
      tag.className = 'rounded px-1.5 py-0.5 font-semibold ' +
        (isReceipt
          ? 'border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
          : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300');
      tag.textContent = isReceipt
        ? (portalLabels.notifReceiptTag || 'Receipt Submitted')
        : (portalLabels.notifRegisteredTag || 'New Member');
      top.appendChild(tag);

      var timeSpan = document.createElement('span');
      timeSpan.className = 'text-[10px] text-slate-500 dark:text-zinc-400';
      timeSpan.textContent = String(n.createdAtDisplay || '');
      top.appendChild(timeSpan);

      var titleP = document.createElement('p');
      titleP.className = 'text-xs font-bold text-slate-900 dark:text-white';
      titleP.textContent = String(n.title || '');

      var msgP = document.createElement('p');
      msgP.className = 'text-xs text-slate-600 dark:text-zinc-300';
      msgP.textContent = String(n.message || '');

      row.appendChild(top);
      row.appendChild(titleP);
      row.appendChild(msgP);

      var actions = document.createElement('div');
      actions.className = 'flex items-center justify-between gap-2 pt-1';

      if (n.orderId) {
        var jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer';
        jumpBtn.textContent = (portalLabels.jumpToOrderBtn || 'Open in Orders') + ' →';
        jumpBtn.addEventListener('click', function () {
          if (!n.read) markOperatorNotificationRead(n.id, false);
          jumpToPortalOrder(n.orderId);
        });
        actions.appendChild(jumpBtn);
      } else {
        actions.appendChild(document.createElement('span'));
      }

      if (!n.read) {
        var markOneBtn = document.createElement('button');
        markOneBtn.type = 'button';
        markOneBtn.className = 'text-[11px] font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer';
        markOneBtn.textContent = '✓';
        markOneBtn.title = portalLabels.markAllReadBtn || 'Mark read';
        markOneBtn.addEventListener('click', function () {
          markOperatorNotificationRead(n.id, false);
        });
        actions.appendChild(markOneBtn);
      }
      row.appendChild(actions);
      notifListEl.appendChild(row);
    });
  }

  async function refreshOperatorNotifications() {
    if (!notifWrap) return;
    try {
      var res = await fetch('/api/operator/notifications', { credentials: 'same-origin' });
      if (!res.ok) return;
      var data = await res.json().catch(function () { return null; });
      if (!data) return;
      portalNotifications = Array.isArray(data.notifications) ? data.notifications : [];
      portalUnreadNotifs = typeof data.unreadCount === 'number'
        ? data.unreadCount
        : portalNotifications.filter(function (n) { return !n.read; }).length;
      renderOperatorNotifications();
    } catch (_) {}
  }

  if (notifBtn && notifDropdown) {
    renderOperatorNotifications();
    notifBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var nowHidden = notifDropdown.classList.toggle('hidden');
      notifBtn.setAttribute('aria-expanded', nowHidden ? 'false' : 'true');
      if (!nowHidden) refreshOperatorNotifications();
    });
    document.addEventListener('click', function (e) {
      if (notifWrap && !notifWrap.contains(e.target)) {
        notifDropdown.classList.add('hidden');
        notifBtn.setAttribute('aria-expanded', 'false');
      }
    });
    setInterval(refreshOperatorNotifications, 12000);
  }
  if (notifMarkAllBtn) {
    notifMarkAllBtn.addEventListener('click', function () {
      markOperatorNotificationRead(null, true);
    });
  }

  try {
    var pendingJumpId = sessionStorage.getItem('ethio_portal_jump_order');
    if (pendingJumpId) {
      sessionStorage.removeItem('ethio_portal_jump_order');
      setActiveTab('orders');
      setPortalOrderTab('all');
      if (orderSearchInput) orderSearchInput.value = pendingJumpId;
      applyPortalOrderFilter();
    }
  } catch (_) {}

  // Order Receipt Preview, External Verify Links, 24h Hold Countdowns & Approve/Decline Verification
  var activePreviewOrderId = null;
  var activeRejectOrderId = null;
  var TX_REF_SAFE_RE = /^[A-Za-z0-9_-]{3,64}$/;

  function buildTxVerifyUrl(channel, txRef) {
    var cleanRef = String(txRef || '').trim();
    if (!TX_REF_SAFE_RE.test(cleanRef)) return null;
    if (channel === 'CBE') {
      return 'https://apps.cbe.com.et:100/?id=' + encodeURIComponent(cleanRef);
    }
    if (channel === 'Telebirr') {
      return 'https://transactioninfo.ethiotelecom.et/receipt/' + encodeURIComponent(cleanRef);
    }
    return null;
  }

  document.querySelectorAll('[data-tx-verify-link]').forEach(function (linkEl) {
    var ch = linkEl.getAttribute('data-tx-channel') || '';
    var ref = linkEl.getAttribute('data-tx-ref') || '';
    var safeUrl = buildTxVerifyUrl(ch, ref);
    if (safeUrl) {
      linkEl.href = safeUrl;
      linkEl.classList.remove('hidden');
    } else {
      linkEl.href = '#';
      linkEl.classList.add('hidden');
    }
  });

  function updateHoldCountdowns() {
    var prefix = (portalLabels.expiryCol || 'Hold Expiry') + ': ';
    var expiredLabel = portalLabels.holdExpiredLabel || 'Expired';
    document.querySelectorAll('[data-hold-countdown]').forEach(function (el) {
      var iso = el.getAttribute('data-hold-countdown') || '';
      var targetMs = Date.parse(iso);
      if (!Number.isFinite(targetMs)) {
        el.textContent = prefix + '—';
        return;
      }
      var diffMs = targetMs - Date.now();
      if (diffMs <= 0) {
        el.textContent = prefix + expiredLabel;
        return;
      }
      var hrs = Math.floor(diffMs / 3600000);
      var mins = Math.floor((diffMs % 3600000) / 60000);
      el.textContent = prefix + hrs + 'h ' + mins + 'm';
    });
  }
  updateHoldCountdowns();
  setInterval(updateHoldCountdowns, 60000);

  async function approveOrder(orderId) {
    if (!orderId) return;
    try {
      await apiRequest('/api/orders/' + encodeURIComponent(orderId) + '/approve', 'POST');
      var msg = portalLabels.orderApprovedNotice || 'Order approved and tickets confirmed.';
      reloadWithFlash(msg + ' (' + orderId + ')');
    } catch (err) {
      showBanner(err.message);
    }
  }

  function openRejectModal(orderId) {
    if (!orderId) return;
    activeRejectOrderId = orderId;
    closeModal('portal-receipt-modal');
    var idLabel = document.getElementById('portal-reject-order-id');
    var reasonInput = document.getElementById('reject-reason-input');
    if (idLabel) idLabel.textContent = orderId;
    if (reasonInput) reasonInput.value = portalLabels.declinePresetUnpaid || '';
    openModal('portal-reject-modal');
  }

  document.querySelectorAll('[data-approve-order]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-approve-order');
      btn.disabled = true;
      approveOrder(id).finally(function () {
        btn.disabled = false;
      });
    });
  });

  document.querySelectorAll('[data-reject-order]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-reject-order');
      openRejectModal(id);
    });
  });

  document.querySelectorAll('[data-reject-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var preset = btn.getAttribute('data-reject-preset') || btn.textContent.trim();
      var reasonInput = document.getElementById('reject-reason-input');
      if (reasonInput) {
        reasonInput.value = preset;
        reasonInput.focus();
      }
    });
  });

  var rejectForm = document.getElementById('portal-reject-form');
  if (rejectForm) {
    rejectForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!activeRejectOrderId) return;
      var reasonInput = document.getElementById('reject-reason-input');
      var reason = reasonInput ? reasonInput.value.trim() : '';
      if (!reason) return;
      var submitBtn = document.getElementById('confirm-reject-btn');
      if (submitBtn) submitBtn.disabled = true;
      try {
        await apiRequest('/api/orders/' + encodeURIComponent(activeRejectOrderId) + '/reject', 'POST', {
          rejectionReason: reason,
        });
        var msg = portalLabels.orderDeclinedNotice || 'Order declined and buyer notified in-system.';
        reloadWithFlash(msg + ' (' + activeRejectOrderId + ')');
      } catch (err) {
        showBanner(err.message);
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  document.querySelectorAll('[data-preview-receipt]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var orderId = btn.getAttribute('data-preview-receipt');
      var url = btn.getAttribute('data-receipt-url') || '';
      var filename = btn.getAttribute('data-receipt-filename') || '';
      var sender = btn.getAttribute('data-sender-account') || '';
      var txChannel = btn.getAttribute('data-tx-channel') || '';
      var txRef = btn.getAttribute('data-tx-ref') || '';
      var isDuplicate = btn.getAttribute('data-duplicate-image') === '1';
      var summary = btn.getAttribute('data-order-summary') || '';
      var status = btn.getAttribute('data-order-status') || '';
      activePreviewOrderId = orderId;

      var titleEl = document.getElementById('portal-receipt-title');
      var subEl = document.getElementById('portal-receipt-sub');
      var imgEl = document.getElementById('portal-receipt-img');
      var fnEl = document.getElementById('portal-receipt-filename');
      var senderEl = document.getElementById('portal-receipt-sender');
      var dupBanner = document.getElementById('portal-receipt-dup-banner');
      var txEl = document.getElementById('portal-receipt-tx');
      var verifyLink = document.getElementById('portal-receipt-verify-link');
      var verifyLabel = document.getElementById('portal-receipt-verify-label');
      var actionsEl = document.getElementById('portal-receipt-actions');

      if (titleEl) titleEl.textContent = (portalLabels.receiptCol || 'Receipt') + ' · ' + orderId;
      if (subEl) subEl.textContent = summary;
      if (imgEl) imgEl.src = url;
      if (fnEl) fnEl.textContent = filename;
      if (senderEl) {
        senderEl.textContent = sender ? (portalLabels.senderCol || 'Sender Account') + ': ' + sender : '';
      }
      if (dupBanner) {
        dupBanner.classList.toggle('hidden', !isDuplicate);
      }
      if (txEl) {
        txEl.textContent = txRef ? (txChannel ? txChannel + ' · ' : '') + txRef : '';
      }
      if (verifyLink) {
        var safeUrl = buildTxVerifyUrl(txChannel, txRef);
        if (safeUrl) {
          verifyLink.href = safeUrl;
          verifyLink.classList.remove('hidden');
          if (verifyLabel) {
            verifyLabel.textContent =
              txChannel === 'CBE'
                ? (portalLabels.verifyCbeBtn || 'Verify on CBE')
                : (portalLabels.verifyTelebirrBtn || 'Verify on Telebirr');
          }
        } else {
          verifyLink.href = '#';
          verifyLink.classList.add('hidden');
        }
      }
      if (actionsEl) {
        actionsEl.classList.toggle('hidden', status !== 'PENDING');
      }
      openModal('portal-receipt-modal');
    });
  });

  var modalApproveBtn = document.getElementById('modal-approve-order-btn');
  var modalRejectBtn = document.getElementById('modal-reject-order-btn');
  if (modalApproveBtn) {
    modalApproveBtn.addEventListener('click', function () {
      approveOrder(activePreviewOrderId);
    });
  }
  if (modalRejectBtn) {
    modalRejectBtn.addEventListener('click', function () {
      openRejectModal(activePreviewOrderId);
    });
  }

  // Create Lottery Form
  var maxCap = Number(boot.maxParticipants || 2000);
  var createForm = document.getElementById('create-lottery-form');
  var createErrorBox = document.getElementById('create-lottery-error');

  function parseMarketValueText(raw) {
    var text = String(raw || '').trim();
    if (!text) return 0;
    var matches = text.match(/[\d,]+(?:\.\d+)?/g) || [];
    var best = 0;
    for (var i = 0; i < matches.length; i++) {
      var num = Number(matches[i].replace(/,/g, ''));
      if (Number.isFinite(num) && num > best) best = num;
    }
    return best > 0 ? Math.round(best) : 0;
  }

  function showCreateError(msg) {
    if (createErrorBox) {
      createErrorBox.textContent = msg;
      createErrorBox.classList.remove('hidden');
    } else {
      showBanner(msg);
    }
  }

  function formatLocalDatetimePlusDays(baseStr, days) {
    var d = baseStr ? new Date(baseStr) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    d.setDate(d.getDate() + (days || 7));
    var pad2 = function (n) { return String(n).padStart(2, '0'); };
    return (
      d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    );
  }

  document.querySelectorAll('[data-clone-lottery]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      setActiveTab('lotteries');
      if (createErrorBox) {
        createErrorBox.textContent = '';
        createErrorBox.classList.add('hidden');
      }
      var setVal = function (id, val) {
        var el = document.getElementById(id);
        if (el) el.value = val;
      };
      setVal('new-cloned-from-id', btn.getAttribute('data-clone-lottery') || '');
      setVal('new-image', '');
      setVal('new-name', btn.getAttribute('data-name') || '');
      setVal('new-trim', btn.getAttribute('data-trim') || '');
      setVal('new-category', btn.getAttribute('data-category') || '');
      setVal('new-model-year', btn.getAttribute('data-model-year') || '');
      setVal('new-starting-ticket', '0001');
      setVal('new-market-value', btn.getAttribute('data-market-value') || '');
      setVal('new-ticket-price', btn.getAttribute('data-ticket-price') || '');
      setVal('new-service-fee', btn.getAttribute('data-service-fee') || '0');
      setVal('new-total-tickets', String(Math.min(Number(btn.getAttribute('data-total-tickets') || maxCap), maxCap)));
      setVal('new-permit-number', btn.getAttribute('data-permit-number') || '');
      setVal('new-inspection-location', btn.getAttribute('data-inspection-location') || '');
      setVal('new-location', btn.getAttribute('data-location') || '');
      setVal('new-operator-email', btn.getAttribute('data-operator-email') || '');
      setVal('new-specs', btn.getAttribute('data-specs') || '');
      setVal('new-draw-date', formatLocalDatetimePlusDays(btn.getAttribute('data-draw-input'), 7));
      var fullSoldEl = document.getElementById('new-require-full-sold');
      if (fullSoldEl) fullSoldEl.checked = btn.getAttribute('data-require-full-sold') === '1';
      openModal('create-lottery-modal');
    });
  });

  if (createForm) {
    createForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (createErrorBox) {
        createErrorBox.textContent = '';
        createErrorBox.classList.add('hidden');
      }

      var nameVal = document.getElementById('new-name').value.trim();
      var trimVal = document.getElementById('new-trim').value.trim();
      var categoryVal = document.getElementById('new-category').value.trim();
      var modelYearEl = document.getElementById('new-model-year');
      var carModelYearVal = modelYearEl ? modelYearEl.value.trim() : '';
      var startTktEl = document.getElementById('new-starting-ticket');
      var startTktVal = startTktEl ? startTktEl.value.trim() : '';
      var rawMarketDisplay = document.getElementById('new-market-value').value.trim();
      var parsedMarketEtb = parseMarketValueText(rawMarketDisplay);
      var ticketPriceVal = Number(document.getElementById('new-ticket-price').value);
      var serviceFeeEl = document.getElementById('new-service-fee');
      var serviceFeeVal = serviceFeeEl
        ? (serviceFeeEl.value !== '' ? Number(serviceFeeEl.value) : 0)
        : null;
      var totalTktVal = Number(document.getElementById('new-total-tickets').value);
      var drawDateVal = document.getElementById('new-draw-date').value.trim();
      var permitEl = document.getElementById('new-permit-number');
      var permitVal = permitEl ? permitEl.value.trim() : '';
      var inspectionEl = document.getElementById('new-inspection-location');
      var inspectionVal = inspectionEl ? inspectionEl.value.trim() : '';
      var locationEl = document.getElementById('new-location');
      var locationVal = locationEl ? locationEl.value.trim() : '';
      var specsEl = document.getElementById('new-specs');
      var specsVal = specsEl ? specsEl.value.trim() : '';
      var clonedFromEl = document.getElementById('new-cloned-from-id');
      var clonedFromVal = clonedFromEl ? clonedFromEl.value.trim() : '';
      var fullSoldEl = document.getElementById('new-require-full-sold');
      var fullSoldVal = Boolean(fullSoldEl && fullSoldEl.checked);

      if (nameVal.length < 2 || trimVal.length < 2 || categoryVal.length < 2 || carModelYearVal.length < 2) {
        showCreateError('Please fill in Vehicle Name, Trim / Edition, Category, and Car Model & Year.');
        return;
      }
      if (!startTktVal) {
        showCreateError('Enter a starting ticket number or code (e.g. 001).');
        return;
      }
      if (!Number.isFinite(parsedMarketEtb) || parsedMarketEtb <= 0) {
        showCreateError('Enter a valid estimated market value (e.g. 3,500,000 ETB · Code 2).');
        return;
      }
      if (!Number.isFinite(ticketPriceVal) || ticketPriceVal < 1) {
        showCreateError('Ticket price must be at least 1 ETB.');
        return;
      }
      if (serviceFeeEl && (!Number.isFinite(serviceFeeVal) || serviceFeeVal < 0)) {
        showCreateError('Service fee must be 0 ETB or greater.');
        return;
      }
      if (!Number.isFinite(totalTktVal) || totalTktVal < 1 || totalTktVal > maxCap) {
        showCreateError('Total ticket limit must be between 1 and ' + maxCap.toLocaleString('en-US') + ' participants.');
        return;
      }
      if (!drawDateVal) {
        showCreateError('Please choose a scheduled draw date and time.');
        return;
      }
      var payload = {
        name: nameVal,
        trim: trimVal,
        category: categoryVal,
        carModelYear: carModelYearVal,
        startingTicketNumber: startTktVal,
        marketValueDisplay: rawMarketDisplay,
        marketValueEtb: parsedMarketEtb,
        ticketPriceEtb: Math.round(ticketPriceVal),
        totalTickets: Math.round(totalTktVal),
        drawDateLocal: drawDateVal,
        requireFullSoldBeforeDraw: fullSoldVal,
      };
      if (permitVal) payload.permitNumber = permitVal;
      if (inspectionVal) payload.inspectionLocation = inspectionVal;
      if (locationVal) payload.location = locationVal;
      if (specsVal) payload.specs = specsVal;
      if (serviceFeeEl) payload.serviceFeeEtb = Math.round(serviceFeeVal);
      if (clonedFromVal) payload.clonedFromLotteryId = clonedFromVal;
      var opEl = document.getElementById('new-operator-email');
      if (opEl) payload.operatorEmail = opEl.value.trim();
      try {
        var imageInput = document.getElementById('new-image');
        var imageFile = imageInput && imageInput.files ? imageInput.files[0] : null;
        if (imageFile) {
          var formData = new FormData();
          Object.keys(payload).forEach(function (key) {
            formData.append(key, String(payload[key]));
          });
          formData.append('image', imageFile);
          await apiRequest('/api/lotteries/with-image', 'POST', formData);
        } else {
          await apiRequest('/api/lotteries', 'POST', payload);
        }
        reloadWithFlash('Created new vehicle lottery "' + payload.name + '".');
      } catch (err) {
        showCreateError(err.message);
      }
    });
  }

  // Edit Lottery Modal Open + Save
  var editErrorBox = document.getElementById('edit-lottery-error');
  var editForm = document.getElementById('edit-lottery-form');
  var saveEditBtn = document.getElementById('save-edit-lottery-btn');

  document.querySelectorAll('[data-edit-lottery]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-edit-lottery');
      var name = btn.getAttribute('data-name') || '';
      var drawInput = btn.getAttribute('data-draw-input') || '2026-12-25T18:00';
      var opEmail = btn.getAttribute('data-operator-email') || '';
      var ticketPrice = btn.getAttribute('data-ticket-price') || '100';
      var serviceFee = btn.getAttribute('data-service-fee') || '0';
      var permitNumber = btn.getAttribute('data-permit-number') || '';
      var inspectionLocation = btn.getAttribute('data-inspection-location') || '';
      var requireFullSold = btn.getAttribute('data-require-full-sold') === '1';
      var totalTickets = Math.min(Number(btn.getAttribute('data-total-tickets') || maxCap), maxCap);
      var ticketsSold = Number(btn.getAttribute('data-tickets-sold') || '0');
      var status = btn.getAttribute('data-status') || 'active';

      document.getElementById('edit-lottery-id').value = id;
      document.getElementById('edit-lottery-id-label').textContent = id;
      document.getElementById('edit-tickets-sold').value = String(ticketsSold);
      document.getElementById('edit-name').value = name;
      document.getElementById('edit-draw-date').value = drawInput;
      document.getElementById('edit-operator-email').value = opEmail;
      document.getElementById('edit-ticket-price').value = ticketPrice;
      var editFeeEl = document.getElementById('edit-service-fee');
      if (editFeeEl) editFeeEl.value = serviceFee;
      var editPermitEl = document.getElementById('edit-permit-number');
      if (editPermitEl) editPermitEl.value = permitNumber;
      var editInspEl = document.getElementById('edit-inspection-location');
      if (editInspEl) editInspEl.value = inspectionLocation;
      var editImageEl = document.getElementById('edit-image');
      if (editImageEl) editImageEl.value = '';
      var editLockEl = document.getElementById('edit-require-full-sold');
      if (editLockEl) editLockEl.checked = requireFullSold;
      var totalEl = document.getElementById('edit-total-tickets');
      totalEl.value = String(totalTickets);
      totalEl.min = String(Math.min(Math.max(1, ticketsSold), maxCap));
      document.getElementById('edit-sold-hint-value').textContent = ticketsSold.toLocaleString('en-US');
      document.getElementById('edit-status').value = status;

      if (editErrorBox) {
        editErrorBox.textContent = '';
        editErrorBox.classList.add('hidden');
      }
      openModal('edit-lottery-modal');
    });
  });

  if (editForm) {
    editForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var id = document.getElementById('edit-lottery-id').value;
      var ticketsSold = Number(document.getElementById('edit-tickets-sold').value || '0');
      var cleanName = document.getElementById('edit-name').value.trim();
      var drawDateLocal = document.getElementById('edit-draw-date').value;
      var operatorEmail = document.getElementById('edit-operator-email').value.trim();
      var ticketPriceEtb = Number(document.getElementById('edit-ticket-price').value);
      var editFeeEl = document.getElementById('edit-service-fee');
      var serviceFeeEtb = editFeeEl && editFeeEl.value !== '' ? Number(editFeeEl.value) : 0;
      var editPermitEl = document.getElementById('edit-permit-number');
      var permitNumber = editPermitEl ? editPermitEl.value.trim() : '';
      var editInspEl = document.getElementById('edit-inspection-location');
      var inspectionLocation = editInspEl ? editInspEl.value.trim() : '';
      var editLockEl = document.getElementById('edit-require-full-sold');
      var requireFullSoldBeforeDraw = Boolean(editLockEl && editLockEl.checked);
      var totalTickets = Number(document.getElementById('edit-total-tickets').value);
      var status = document.getElementById('edit-status').value;

      function showEditError(msg) {
        if (!editErrorBox) return;
        editErrorBox.textContent = msg;
        editErrorBox.classList.remove('hidden');
      }

      if (cleanName.length < 2 || cleanName.length > 120) {
        showEditError('Vehicle name must be between 2 and 120 characters.');
        return;
      }
      if (operatorEmail.indexOf('@') === -1 || operatorEmail.length < 5) {
        showEditError('Please enter a valid operator email address.');
        return;
      }
      if (!Number.isFinite(ticketPriceEtb) || ticketPriceEtb < 1) {
        showEditError('Ticket price must be greater than 0 ETB.');
        return;
      }
      if (editFeeEl && (!Number.isFinite(serviceFeeEtb) || serviceFeeEtb < 0)) {
        showEditError('Service fee must be 0 ETB or greater.');
        return;
      }
      if (!Number.isFinite(totalTickets) || totalTickets < Math.min(Math.max(1, ticketsSold), maxCap)) {
        showEditError((boot.limitTooLowErr || 'Total ticket limit cannot be lower than already sold tickets') + ' (' + ticketsSold.toLocaleString('en-US') + ').');
        return;
      }
      if (totalTickets > maxCap) {
        showEditError('Total participant limit cannot exceed ' + maxCap.toLocaleString('en-US') + '.');
        return;
      }

      if (editErrorBox) editErrorBox.classList.add('hidden');
      if (saveEditBtn) {
        saveEditBtn.disabled = true;
        saveEditBtn.textContent = boot.saving || 'Saving...';
      }

      var editImageInput = document.getElementById('edit-image');
      var editImageFile = editImageInput && editImageInput.files ? editImageInput.files[0] : null;
      var vehicleDetailsSaved = false;
      try {
        var updatePayload = {
          name: cleanName,
          drawDateLocal: drawDateLocal,
          operatorEmail: operatorEmail,
          ticketPriceEtb: Math.round(ticketPriceEtb),
          requireFullSoldBeforeDraw: requireFullSoldBeforeDraw,
          totalTickets: Math.round(totalTickets),
          status: status,
        };
        if (editPermitEl) updatePayload.permitNumber = permitNumber;
        if (editInspEl) updatePayload.inspectionLocation = inspectionLocation;
        if (editFeeEl) updatePayload.serviceFeeEtb = Math.round(serviceFeeEtb);
        await apiRequest('/api/lotteries/' + encodeURIComponent(id), 'PUT', updatePayload);
        vehicleDetailsSaved = true;
        if (editImageFile) {
          var imageFormData = new FormData();
          imageFormData.append('image', editImageFile);
          await apiRequest('/api/lotteries/' + encodeURIComponent(id) + '/image', 'POST', imageFormData);
        }
        reloadWithFlash('Updated "' + cleanName + '".');
      } catch (err) {
        showEditError((vehicleDetailsSaved ? 'Vehicle details saved, but image upload failed: ' : '') + err.message);
        if (saveEditBtn) {
          saveEditBtn.disabled = false;
          saveEditBtn.textContent = boot.saveChanges || 'Save Changes';
        }
      }
    });
  }

  // Toggle Pause / Resume
  document.querySelectorAll('[data-toggle-lottery]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var id = btn.getAttribute('data-toggle-lottery');
      try {
        var res = await apiRequest('/api/lotteries/' + encodeURIComponent(id) + '/toggle', 'POST');
        reloadWithFlash('Lottery status updated to ' + res.status + '.');
      } catch (err) {
        showBanner(err.message);
      }
    });
  });

  // Delete Lottery (Admin)
  document.querySelectorAll('[data-delete-lottery]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var id = btn.getAttribute('data-delete-lottery');
      var name = btn.getAttribute('data-lottery-name') || id;
      try {
        await apiRequest('/api/lotteries/' + encodeURIComponent(id), 'DELETE');
        reloadWithFlash('Removed ' + name + ' from active catalog.');
      } catch (err) {
        showBanner(err.message);
      }
    });
  });

  // Lock the eligible paid-ticket snapshot, then let the guest trigger the single spin.
  var drawForm = document.getElementById('execute-draw-form');
  var drawErrorBox = document.getElementById('portal-draw-error');
  var lockPoolBtn = document.getElementById('draw-lock-pool-btn');
  var guestSpinBtn = document.getElementById('guest-spin-btn');
  var participantBoard = document.getElementById('locked-participant-board');
  var participantRows = document.getElementById('locked-participant-rows');
  var drawLotterySelect = document.getElementById('draw-lottery-id');
  var lockedDrawPool = null;
  var lockedDrawResult = null;
  var drawReloadBtn = document.getElementById('portal-draw-reload-btn');
  var ld = boot.liveDraw || {};

  function showDrawError(message) {
    if (!drawErrorBox) return;
    drawErrorBox.textContent = message;
    drawErrorBox.classList.remove('hidden');
  }

  function renderLockedParticipants(pool) {
    if (!participantRows || !participantBoard) return;
    participantRows.textContent = '';
    pool.participants.forEach(function (person) {
      var row = document.createElement('tr');
      row.className = 'border-t border-zinc-800 text-zinc-200';
      [person.ticketId, person.participantName, person.maskedPhone, person.combination].forEach(function (value) {
        var cell = document.createElement('td');
        cell.className = 'p-2';
        cell.textContent = String(value || '');
        row.appendChild(cell);
      });
      participantRows.appendChild(row);
    });
    document.getElementById('locked-ticket-count').textContent =
      Number(pool.lockedParticipantCount).toLocaleString('en-US') + ' Confirmed Tickets';
    document.getElementById('locked-ticket-time').textContent =
      'Pool locked at ' + pool.lockedAt + ' · New entries are excluded from this draw.';
    participantBoard.classList.remove('hidden');
    if (guestSpinBtn) guestSpinBtn.disabled = false;
  }

  if (lockPoolBtn) {
    lockPoolBtn.addEventListener('click', async function () {
      var lotteryId = drawLotterySelect ? drawLotterySelect.value : '';
      if (!lotteryId) return;
      if (drawErrorBox) drawErrorBox.classList.add('hidden');
      lockPoolBtn.disabled = true;
      var label = lockPoolBtn.querySelector('span');
      if (label) label.textContent = 'Locking confirmed paid tickets…';
      try {
        lockedDrawPool = await apiRequest('/api/draws/lock', 'POST', { lotteryId: lotteryId });
        if (!lockedDrawPool || !lockedDrawPool.lockId || !Array.isArray(lockedDrawPool.participants)) {
          throw new Error('The server returned an invalid locked participant list.');
        }
        renderLockedParticipants(lockedDrawPool);
        if (drawLotterySelect) drawLotterySelect.disabled = true;
        if (label) label.textContent = 'Ticket Pool Locked';
        lockPoolBtn.classList.remove('bg-emerald-600', 'hover:bg-emerald-500');
        lockPoolBtn.classList.add('bg-zinc-700');
        showBanner(lockedDrawPool.lockedParticipantCount.toLocaleString('en-US') + ' confirmed paid tickets locked for ' + lockedDrawPool.vehicle + '.');
      } catch (err) {
        lockPoolBtn.disabled = false;
        if (label) label.textContent = 'Step 1: Lock Ticket Pool & Show Participant Board';
        showDrawError(err.message || 'Unable to lock the ticket pool.');
      }
    });
  }

  var exportParticipantsBtn = document.getElementById('export-locked-participants');
  if (exportParticipantsBtn) {
    exportParticipantsBtn.addEventListener('click', function () {
      if (!lockedDrawPool) return;
      var rows = [['Ticket ID', 'Participant', 'Phone', 'Ticket Number']].concat(
        lockedDrawPool.participants.map(function (person) {
          return [person.ticketId, person.participantName, person.maskedPhone, person.combination];
        })
      );
      var csv = rows.map(function (row) {
        return row.map(function (value) {
          return '"' + String(value || '').replace(/"/g, '""') + '"';
        }).join(',');
      }).join('\r\n');
      var blobUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      var anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = 'locked-participants-' + lockedDrawPool.lotteryId + '.csv';
      anchor.click();
      URL.revokeObjectURL(blobUrl);
    });
  }

  if (drawReloadBtn) {
    drawReloadBtn.addEventListener('click', function () {
      window.location.reload();
    });
  }

  if (drawForm) {
    drawForm.addEventListener('submit', function (event) {
      event.preventDefault();
    });
  }
  if (guestSpinBtn) {
    guestSpinBtn.addEventListener('click', async function () {
      if (!lockedDrawPool || !drawLotterySelect) return;
      guestSpinBtn.disabled = true;
      guestSpinBtn.textContent = 'LIVE DRAW IN PROGRESS…';
      if (drawErrorBox) drawErrorBox.classList.add('hidden');
      try {
        var res = await apiRequest('/api/draws', 'POST', {
          lotteryId: lockedDrawPool.lotteryId,
          lockId: lockedDrawPool.lockId,
          winnerCity: document.getElementById('draw-winner-city').value.trim(),
          observer: document.getElementById('draw-observer').value.trim(),
        });
        lockedDrawResult = res;
        var stageEl = document.getElementById('live-draw-stage');
        if (stageEl) stageEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (!window.EthioLiveDraw) throw new Error('Live draw stage failed to load.');
        await window.EthioLiveDraw.runDigitByDigitDraw(res, ld, function (result) {
          showBanner(
            'Official Draw ' + result.drawId + ' · ' + result.lockedParticipantCount.toLocaleString('en-US') +
            ' locked tickets · ' + result.prizeWinners.length + ' prize winners · ' +
            result.drawAttempts.length.toLocaleString('en-US') + ' recorded attempts'
          );
        });
        var backupBtn = document.getElementById('draw-backup-winner-btn');
        if (backupBtn) backupBtn.disabled = false;
      } catch (err) {
        guestSpinBtn.disabled = false;
        guestSpinBtn.textContent = 'Guest / Witness: Press to Spin';
        showDrawError(err.message || 'Unable to execute the official draw.');
      }
    });
  }

  var backupWinnerBtn = document.getElementById('draw-backup-winner-btn');
  if (backupWinnerBtn) {
    backupWinnerBtn.disabled = true;
    backupWinnerBtn.addEventListener('click', async function () {
      if (!lockedDrawPool || !lockedDrawResult || !window.confirm('Select one unused ticket from the original locked pool as the backup winner?')) return;
      backupWinnerBtn.disabled = true;
      try {
        var backup = await apiRequest('/api/draws/backup', 'POST', {
          lotteryId: lockedDrawPool.lotteryId,
          lockId: lockedDrawPool.lockId,
        });
        lockedDrawResult = backup;
        await window.EthioLiveDraw.runSingleSpinDraw(backup, ld);
        showBanner('Backup winner selected from the locked pool: ' + backup.participantName + ' · ' + backup.winningTicketId);
      } catch (err) {
        backupWinnerBtn.disabled = false;
        showDrawError(err.message || 'Unable to select a backup winner.');
      }
    });
  }

  var winnerSmsBtn = document.getElementById('live-draw-sms-winner');
  if (winnerSmsBtn) {
    winnerSmsBtn.addEventListener('click', async function () {
      if (!lockedDrawPool || !lockedDrawResult || winnerSmsBtn.disabled) return;
      winnerSmsBtn.disabled = true;
      winnerSmsBtn.textContent = 'Sending winner SMS…';
      try {
        await apiRequest('/api/draws/winner-sms', 'POST', {
          lotteryId: lockedDrawPool.lotteryId,
          lockId: lockedDrawPool.lockId,
          ticketId: lockedDrawResult.winningTicketId,
        });
        winnerSmsBtn.textContent = 'Winner SMS Sent';
        showBanner('Winner SMS sent for ticket ' + lockedDrawResult.winningTicketId + '.');
      } catch (err) {
        winnerSmsBtn.disabled = false;
        winnerSmsBtn.textContent = 'Send Winner SMS';
        showDrawError(err.message || 'Unable to send winner SMS.');
      }
    });
  }

  if (drawLotterySelect) {
    drawLotterySelect.addEventListener('change', function () {
      lockedDrawPool = null;
      lockedDrawResult = null;
      if (participantBoard) participantBoard.classList.add('hidden');
      if (guestSpinBtn) {
        guestSpinBtn.disabled = true;
        guestSpinBtn.textContent = 'Guest / Witness: Press to Spin';
      }
      if (lockPoolBtn) {
        lockPoolBtn.disabled = false;
        var buttonLabel = lockPoolBtn.querySelector('span');
        if (buttonLabel) buttonLabel.textContent = 'Step 1: Lock Ticket Pool & Show Participant Board';
        lockPoolBtn.classList.remove('bg-zinc-700');
        lockPoolBtn.classList.add('bg-emerald-600', 'hover:bg-emerald-500');
      }
      drawLotterySelect.disabled = false;
    });
  }

  // Inquiry status update
  document.querySelectorAll('[data-inquiry-status]').forEach(function (sel) {
    sel.addEventListener('change', async function () {
      var id = sel.getAttribute('data-inquiry-status');
      try {
        var res = await apiRequest('/api/inquiries/' + encodeURIComponent(id), 'PATCH', {
          status: sel.value,
        });
        showBanner('Inquiry from ' + res.fullName + ' marked as ' + res.status + '.');
      } catch (err) {
        showBanner(err.message);
      }
    });
  });

  // Add / Revoke Company Operators
  var addOpForm = document.getElementById('add-operator-form');
  if (addOpForm) {
    addOpForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        var res = await apiRequest('/api/operators', 'POST', {
          uid: document.getElementById('op-uid').value.trim(),
          email: document.getElementById('op-email').value.trim(),
          label: document.getElementById('op-label').value.trim(),
        });
        reloadWithFlash('Authorized Company Operator ' + res.email + '.');
      } catch (err) {
        showBanner(err.message);
      }
    });
  }
  document.querySelectorAll('[data-revoke-operator]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var uid = btn.getAttribute('data-revoke-operator');
      try {
        await apiRequest('/api/operators/' + encodeURIComponent(uid), 'DELETE');
        reloadWithFlash('Revoked Company Operator access for UID ' + uid + '.');
      } catch (err) {
        showBanner(err.message);
      }
    });
  });

  // Add / Revoke Admins
  var addAdmForm = document.getElementById('add-admin-form');
  if (addAdmForm) {
    addAdmForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        var res = await apiRequest('/api/admins', 'POST', {
          uid: document.getElementById('adm-uid').value.trim(),
          email: document.getElementById('adm-email').value.trim(),
          label: document.getElementById('adm-label').value.trim(),
        });
        reloadWithFlash('Granted Admin access to ' + res.email + '.');
      } catch (err) {
        showBanner(err.message);
      }
    });
  }
  document.querySelectorAll('[data-revoke-admin]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var uid = btn.getAttribute('data-revoke-admin');
      try {
        await apiRequest('/api/admins/' + encodeURIComponent(uid), 'DELETE');
        reloadWithFlash('Revoked delegated admin access for UID ' + uid + '.');
      } catch (err) {
        showBanner(err.message);
      }
    });
  });

  var customerPinResetForm = document.getElementById('admin-customer-pin-reset-form');
  if (customerPinResetForm) {
    customerPinResetForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var phoneNumber = document.getElementById('admin-customer-pin-reset-phone').value.trim();
      var newPin = document.getElementById('admin-customer-pin-reset-new-pin').value.trim();
      var identityVerified = document.getElementById('admin-customer-pin-reset-identity-confirm').checked;
      var submitBtn = document.getElementById('admin-customer-pin-reset-submit');
      var submitLabel = document.getElementById('admin-customer-pin-reset-submit-label');

      if (!/^\d{4}$/.test(newPin)) {
        showBanner((boot.portal && boot.portal.customerPinResetInvalidPin) || 'Enter a new PIN containing exactly 4 digits.');
        return;
      }
      if (!identityVerified) {
        showBanner((boot.portal && boot.portal.customerPinResetIdentityRequired) || 'Confirm that the customer was verified outside the app.');
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      if (submitLabel) {
        submitLabel.textContent = (boot.portal && boot.portal.customerPinResetWorking) || 'Resetting PIN...';
      }
      try {
        var result = await apiRequest('/api/admin/customer/reset-pin', 'POST', {
          phoneNumber: phoneNumber,
          newPin: newPin,
          identityVerified: identityVerified,
        });
        var success = (boot.portal && boot.portal.customerPinResetSuccess) || 'Customer PIN reset for {phone}. Existing sessions were revoked.';
        reloadWithFlash(success.replace('{phone}', result.maskedPhone || ''));
      } catch (err) {
        showBanner(err.message);
      } finally {
        if (submitBtn) submitBtn.disabled = false;
        if (submitLabel) {
          submitLabel.textContent = (boot.portal && boot.portal.customerPinResetSubmit) || 'Reset PIN';
        }
      }
    });
  }

  // Prize Claim Status update
  document.querySelectorAll('[data-prize-claim-select]').forEach(function (sel) {
    sel.addEventListener('change', async function () {
      var prizeId = sel.getAttribute('data-prize-claim-select');
      if (!prizeId) return;
      try {
        var res = await apiRequest('/api/prizes/' + encodeURIComponent(prizeId), 'PATCH', {
          claimStatus: sel.value,
        });
        var nextStatus = (res && res.prize && res.prize.claimStatus) || sel.value;
        showBanner('Prize ' + prizeId + ' updated to "' + nextStatus + '".');
      } catch (err) {
        showBanner(err.message);
      }
    });
  });

  // Portal Results History Filter
  var portalResultBtns = document.querySelectorAll('[data-portal-result-filter]');
  var portalResultsCountEl = document.getElementById('portal-results-count');
  portalResultBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-portal-result-filter') || 'all';
      portalResultBtns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('bg-emerald-600', on);
        b.classList.toggle('text-white', on);
        b.classList.toggle('text-slate-600', !on);
        b.classList.toggle('dark:text-zinc-400', !on);
      });
      var visible = 0;
      document.querySelectorAll('.portal-result-row').forEach(function (row) {
        var outcome = row.getAttribute('data-outcome') || '';
        var show = target === 'all' || outcome === target;
        row.classList.toggle('hidden', !show);
        if (show) visible += 1;
      });
      if (portalResultsCountEl) portalResultsCountEl.textContent = String(visible);
    });
  });

  // Draw Lock Governance Toggle (100% Sold Required vs Any Sold Eligible)
  var drawLotterySelect = document.getElementById('draw-lottery-id');
  var drawLockToggleBtn = document.getElementById('draw-lock-toggle-btn');

  function findBootLottery(id) {
    var list = boot.lotteries || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function syncDrawLockToggle() {
    if (!drawLotterySelect || !drawLockToggleBtn) return;
    var car = findBootLottery(drawLotterySelect.value);
    if (!car) {
      drawLockToggleBtn.disabled = true;
      drawLockToggleBtn.textContent = '—';
      return;
    }
    drawLockToggleBtn.disabled = false;
    var locked = Boolean(car.requireFullSoldBeforeDraw);
    drawLockToggleBtn.textContent = locked
      ? (portalLabels.drawLockOn || 'ON · 100% Sold Required')
      : (portalLabels.drawLockOff || 'OFF · Any Sold Eligible');
    drawLockToggleBtn.classList.toggle('border-amber-500', locked);
    drawLockToggleBtn.classList.toggle('text-amber-600', locked);
    drawLockToggleBtn.classList.toggle('dark:text-amber-300', locked);
    drawLockToggleBtn.classList.toggle('border-emerald-500', !locked);
    drawLockToggleBtn.classList.toggle('text-emerald-700', !locked);
    drawLockToggleBtn.classList.toggle('dark:text-emerald-300', !locked);
  }

  if (drawLotterySelect && drawLockToggleBtn) {
    syncDrawLockToggle();
    drawLotterySelect.addEventListener('change', syncDrawLockToggle);
    drawLockToggleBtn.addEventListener('click', async function () {
      var car = findBootLottery(drawLotterySelect.value);
      if (!car) return;
      var nextVal = !Boolean(car.requireFullSoldBeforeDraw);
      drawLockToggleBtn.disabled = true;
      try {
        await apiRequest('/api/lotteries/' + encodeURIComponent(car.id) + '/rules', 'PATCH', {
          requireFullSoldBeforeDraw: nextVal,
        });
        car.requireFullSoldBeforeDraw = nextVal;
        document.querySelectorAll('[data-edit-lottery="' + car.id + '"], [data-clone-lottery="' + car.id + '"]').forEach(function (el) {
          el.setAttribute('data-require-full-sold', nextVal ? '1' : '0');
        });
        syncDrawLockToggle();
        showBanner(
          (nextVal ? (portalLabels.drawLockOn || 'ON · 100% Sold Required') : (portalLabels.drawLockOff || 'OFF · Any Sold Eligible')) +
          ' — ' + car.name
        );
      } catch (err) {
        showBanner(err.message);
        drawLockToggleBtn.disabled = false;
      }
    });
  }

  // Offline / Walk-In Cash Ticket Booking Modal
  var offlineLotterySelect = document.getElementById('offline-lottery-select');
  var offlineTicketSearch = document.getElementById('offline-ticket-search');
  var offlineSelectedPills = document.getElementById('offline-selected-pills');
  var offlineTicketGrid = document.getElementById('offline-ticket-grid');
  var offlineForm = document.getElementById('portal-offline-form');
  var offlineErrorBox = document.getElementById('offline-booking-error');
  var offlineSubmitBtn = document.getElementById('offline-submit-btn');
  var offlineSelectedTickets = [];

  function padTicket3(num) {
    return String(num).padStart(4, '0');
  }

  function showOfflineError(msg) {
    if (!offlineErrorBox) return;
    if (!msg) {
      offlineErrorBox.textContent = '';
      offlineErrorBox.classList.add('hidden');
      return;
    }
    offlineErrorBox.textContent = msg;
    offlineErrorBox.classList.remove('hidden');
  }

  function renderOfflineSelectedPills() {
    if (!offlineSelectedPills) return;
    offlineSelectedPills.textContent = '';
    if (offlineSelectedTickets.length === 0) {
      var emptySpan = document.createElement('span');
      emptySpan.className = 'text-slate-400 dark:text-zinc-500 font-sans';
      emptySpan.textContent = portalLabels.noTicketsSelectedHint || 'Tap available ticket numbers below (1–10).';
      offlineSelectedPills.appendChild(emptySpan);
      return;
    }
    offlineSelectedTickets.forEach(function (tNum) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'inline-flex items-center gap-1 rounded bg-emerald-600 text-white px-2 py-0.5 text-[11px] font-semibold cursor-pointer';
      chip.textContent = '#' + tNum + ' ×';
      chip.addEventListener('click', function () {
        offlineSelectedTickets = offlineSelectedTickets.filter(function (x) { return x !== tNum; });
        renderOfflineTicketPicker();
      });
      offlineSelectedPills.appendChild(chip);
    });
  }

  function renderOfflineTicketPicker() {
    if (!offlineTicketGrid || !offlineLotterySelect) return;
    renderOfflineSelectedPills();
    offlineTicketGrid.textContent = '';

    var lotteryId = offlineLotterySelect.value;
    var car = findBootLottery(lotteryId);
    if (!car) return;

    var cap = Math.min(Number(car.totalTickets || 2000), 2000);
    var takenSet = new Set((boot.takenTicketNumbers && boot.takenTicketNumbers[lotteryId]) || []);
    var pendingSet = new Set((boot.pendingTicketNumbers && boot.pendingTicketNumbers[lotteryId]) || []);
    var q = offlineTicketSearch ? offlineTicketSearch.value.trim() : '';
    var frag = document.createDocumentFragment();
    var rendered = 0;
    var maxUnfiltered = 240;

    for (var i = 1; i <= cap; i++) {
      var numStr = padTicket3(i);
      var isSelected = offlineSelectedTickets.indexOf(numStr) !== -1;
      if (q) {
        if (numStr.indexOf(q) === -1 && String(i).indexOf(q) === -1) continue;
      } else if (!isSelected && rendered >= maxUnfiltered) {
        continue;
      }

      var isTaken = takenSet.has(numStr);
      var isPending = pendingSet.has(numStr);
      var tile = document.createElement('button');
      tile.type = 'button';
      tile.textContent = '#' + numStr;
      var canonicalStatus = isPending ? 'pending' : isTaken ? 'sold' : isSelected ? 'selected' : 'available';
      tile.setAttribute('data-status', canonicalStatus);
      if (isTaken || isPending) {
        tile.disabled = true;
        tile.className = 'rounded border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 py-1 font-mono-tabular text-[11px] text-slate-400 dark:text-zinc-600 line-through cursor-not-allowed';
      } else if (isSelected) {
        tile.className = 'rounded border border-emerald-500 bg-emerald-600 py-1 font-mono-tabular text-[11px] font-bold text-white cursor-pointer';
      } else {
        tile.className = 'rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] hover:border-emerald-500 py-1 font-mono-tabular text-[11px] font-medium text-slate-700 dark:text-zinc-200 cursor-pointer';
      }

      if (!isTaken && !isPending) {
        (function (ticketCode) {
          tile.addEventListener('click', function () {
            var idx = offlineSelectedTickets.indexOf(ticketCode);
            if (idx !== -1) {
              offlineSelectedTickets.splice(idx, 1);
            } else {
              offlineSelectedTickets.push(ticketCode);
            }
            showOfflineError('');
            renderOfflineTicketPicker();
          });
        })(numStr);
      }

      frag.appendChild(tile);
      rendered += 1;
    }
    offlineTicketGrid.appendChild(frag);
  }

  function openOfflineBookingModal() {
    offlineSelectedTickets = [];
    if (offlineForm) offlineForm.reset();
    if (offlineTicketSearch) offlineTicketSearch.value = '';
    showOfflineError('');
    renderOfflineTicketPicker();
    openModal('portal-offline-modal');
  }

  var openOfflineBtn = document.getElementById('open-offline-booking-btn');
  if (openOfflineBtn) {
    openOfflineBtn.addEventListener('click', openOfflineBookingModal);
  }
  document.querySelectorAll('[data-open-offline-booking]').forEach(function (btn) {
    btn.addEventListener('click', openOfflineBookingModal);
  });
  if (offlineLotterySelect) {
    offlineLotterySelect.addEventListener('change', function () {
      offlineSelectedTickets = [];
      showOfflineError('');
      renderOfflineTicketPicker();
    });
  }
  if (offlineTicketSearch) {
    offlineTicketSearch.addEventListener('input', renderOfflineTicketPicker);
  }
  if (offlineForm) {
    offlineForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      showOfflineError('');
      var lotteryId = offlineLotterySelect ? offlineLotterySelect.value : '';
      var buyerName = (document.getElementById('offline-buyer-name').value || '').trim();
      var buyerPhone = (document.getElementById('offline-buyer-phone').value || '').trim();
      var buyerRegion = (document.getElementById('offline-buyer-region').value || '').trim();
      var agentCode = (document.getElementById('offline-agent-code').value || '').trim().toUpperCase();
      var cashRef = (document.getElementById('offline-cash-ref').value || '').trim().toUpperCase();

      if (!lotteryId) {
        showOfflineError('Select an active lottery first.');
        return;
      }
      if (buyerName.length < 2) {
        showOfflineError('Enter buyer full name (at least 2 characters).');
        return;
      }
      if (!buyerPhone) {
        showOfflineError('Enter buyer Ethiopian mobile number.');
        return;
      }
      if (!buyerRegion) {
        showOfflineError('Select the buyer region.');
        return;
      }
      if (offlineSelectedTickets.length === 0) {
        showOfflineError('Select at least 1 available ticket number.');
        return;
      }

      if (offlineSubmitBtn) offlineSubmitBtn.disabled = true;
      try {
        var res = await apiRequest('/api/operator/offline-bookings', 'POST', {
          lotteryId: lotteryId,
          participantName: buyerName,
          phoneNumber: buyerPhone,
          region: buyerRegion,
          ticketNumbers: offlineSelectedTickets,
          agentCode: agentCode,
          cashReceiptRef: cashRef,
        });
        var ordId = (res && res.order && res.order.id) || '';
        var confirmation = document.getElementById('offline-ticket-confirmation');
        var lottery = offlineLotterySelect ? offlineLotterySelect.options[offlineLotterySelect.selectedIndex].text : 'Vehicle Lottery';
        if (confirmation) {
          confirmation.classList.remove('hidden');
          confirmation.innerHTML =
            '<div class="overflow-hidden rounded-xl border border-emerald-500/40 bg-[#0B1210] text-white">' +
            '<div class="border-b border-emerald-500/20 px-4 py-3"><p class="text-[11px] font-bold text-emerald-300">Tsegaye Car Lottery · Official Ticket</p><p class="mt-1 text-lg font-bold">' + lottery + '</p></div>' +
            '<div class="p-4"><p class="text-xs text-zinc-300">' + buyerName + '</p>' +
            '<div class="mt-2 flex flex-wrap gap-2">' + offlineSelectedTickets.map(function (n) {
              return '<span class="rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-1 font-mono-tabular text-lg font-black text-amber-300">#' + String(n).replace(/^#/, '').padStart(4, '0') + '</span>';
            }).join('') + '</div><p class="mt-3 text-[11px] text-emerald-300 break-all">Verification: ' + ordId + '</p>' +
            '<div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3"><button type="button" id="offline-ticket-download" class="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">Download Ticket Image</button><a target="_blank" rel="noopener noreferrer" href="https://t.me/share/url?text=' + encodeURIComponent('Official Tsegaye Car Lottery cash booking ' + ordId) + '" class="rounded-lg border border-sky-500/40 px-3 py-2 text-center text-xs font-semibold text-sky-300">Share via Telegram</a><a target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=' + encodeURIComponent('Official Tsegaye Car Lottery cash booking ' + ordId) + '" class="rounded-lg border border-green-500/40 px-3 py-2 text-center text-xs font-semibold text-green-300">Share via WhatsApp</a></div></div></div>';
          var downloadButton = document.getElementById('offline-ticket-download');
          if (downloadButton) {
            downloadButton.addEventListener('click', function () {
              if (window.TsegayeTicketCard && typeof window.TsegayeTicketCard.downloadDigitalTicketPng === 'function') {
                window.TsegayeTicketCard.downloadDigitalTicketPng({
                  ticketNumber: String(offlineSelectedTickets[0] || ''),
                  carName: lottery,
                  drawDateDisplay: '',
                  participantName: buyerName,
                  phoneNumber: buyerPhone,
                  orderId: ordId,
                  paymentChannel: 'Cash / In-Person',
                  transactionRef: cashRef,
                  status: 'Confirmed',
                  brandTitle: 'ጸጋዬ የመኪና ዕጣ ሎተሪ'
                });
              }
            });
          }
        }
      } catch (err) {
        showOfflineError(err.message);
        if (offlineSubmitBtn) offlineSubmitBtn.disabled = false;
      }
    });
  }

  // Staff-Authenticated CSV Export
  document.querySelectorAll('[data-export-csv]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      var lotteryId = btn.getAttribute('data-export-csv');
      if (!lotteryId) return;
      btn.disabled = true;
      try {
        var res = await fetch('/api/operator/lotteries/' + encodeURIComponent(lotteryId) + '/export.csv', {
          credentials: 'same-origin',
        });
        if (!res.ok) {
          var errText = 'CSV export failed.';
          try {
            var errJson = await res.json();
            if (errJson && errJson.detail) errText = String(errJson.detail);
          } catch (_) {}
          throw new Error(errText);
        }
        var blob = await res.blob();
        var disp = res.headers.get('content-disposition') || '';
        var match = disp.match(/filename="?([^"]+)"?/i);
        var filename = match ? match[1] : 'tsegaye-car-lottery-' + lotteryId + '-participants.csv';
        var objUrl = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = objUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objUrl);
      } catch (err) {
        showBanner(err.message);
      } finally {
        btn.disabled = false;
      }
    });
  });
})();
