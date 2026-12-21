(function (global) {
  var activeRunToken = 0;
  var currentWinnerDrawData = null;
  var winnerModalReturnFocus = null;

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function formatComboDisplay(digits) {
    if (!Array.isArray(digits)) return '';
    return digits.join(' - ');
  }

  function setReelStyle(idx, mode) {
    var box = document.getElementById('live-draw-reel-' + idx);
    var val = document.getElementById('live-draw-val-' + idx);
    var st = document.getElementById('live-draw-state-' + idx);
    if (!box || !val || !st) return;

    var baseBox = 'rounded-2xl border p-5 flex flex-col items-center justify-center text-center transition-all duration-300 min-h-[144px] ';
    if (mode === 'gold') {
      box.className = baseBox + 'border-amber-400 bg-gradient-to-b from-amber-400/25 via-amber-500/15 to-amber-600/20 ring-2 ring-amber-400/50 shadow-[0_0_30px_rgba(251,191,36,0.35)]';
      val.className = 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-amber-300 transition-colors duration-300';
      st.className = 'mt-2.5 text-[11px] font-bold uppercase tracking-wider text-amber-300';
    } else if (mode === 'spinning') {
      box.className = baseBox + 'border-emerald-500 bg-emerald-950/30 shadow-[0_0_20px_rgba(16,185,129,0.2)]';
      val.className = 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-emerald-300 transition-colors duration-150';
      st.className = 'mt-2.5 text-[11px] font-semibold text-emerald-400';
    } else if (mode === 'locked') {
      box.className = baseBox + 'border-emerald-600/80 bg-[#11151B]';
      val.className = 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-white transition-colors duration-300';
      st.className = 'mt-2.5 text-[11px] font-semibold text-emerald-400';
    } else {
      box.className = baseBox + 'border-zinc-800 bg-[#090B0E]';
      val.className = 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-zinc-500 transition-colors duration-300';
      st.className = 'mt-2.5 text-[11px] font-medium text-zinc-500';
    }
  }

  function resetReels(waitingText) {
    for (var i = 0; i < 4; i++) {
      var val = document.getElementById('live-draw-val-' + i);
      var st = document.getElementById('live-draw-state-' + i);
      if (val) val.textContent = '--';
      if (st) st.textContent = waitingText || 'Waiting';
      setReelStyle(i, 'idle');
    }
  }

  function formatComboBracket(digits) {
    if (!Array.isArray(digits)) return '';
    return '[' + digits.join(' - ') + ']';
  }

  function formatWinnerPhone(phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    var local = digits.indexOf('251') === 0 ? digits.slice(3) : digits.charAt(0) === '0' ? digits.slice(1) : digits;
    if (local.length < 4) return '+251 9** *** ***';
    return '+251 ' + local.charAt(0) + '** *** ' + local.slice(-3);
  }

  function maskWinnerName(name) {
    var clean = String(name || '').trim();
    if (!clean || clean.indexOf('*') !== -1) return clean;
    var parts = clean.split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase() + '*****';
    return parts[0].charAt(0).toUpperCase() + '***** ' + parts[parts.length - 1].charAt(0).toUpperCase() + '.';
  }

  function setWinnerModalDetails(winner) {
    var modal = document.getElementById('live-draw-winner-card');
    if (!modal) return;
    var drawData = currentWinnerDrawData || {};
    var primary = winner || (Array.isArray(drawData.prizeWinners) ? drawData.prizeWinners[0] : null) || drawData;
    var ticketId = primary.winningTicketId || drawData.winningTicketId || '';
    var ticketNumber = String(primary.ticketNumber || primary.winningCombination || drawData.winningCombination || '').replace(/^#+/, '');
    var drawId = primary.drawId || drawData.drawId || '';
    var matchingCard = null;
    var grid = document.getElementById('winners-grid');
    if (grid && !winner) {
      var currentTicketDigits = ticketNumber.replace(/\D/g, '');
      matchingCard = Array.prototype.find.call(
        grid.querySelectorAll('[data-winner-inspect]'),
        function (card) {
          var cardTicketDigits = String(card.getAttribute('data-winner-ticket') || '').replace(/\D/g, '');
          return (
            (ticketId && card.getAttribute('data-winner-ticket-id') === ticketId) ||
            (drawId && card.getAttribute('data-winner-draw-id') === drawId && currentTicketDigits && cardTicketDigits === currentTicketDigits)
          );
        }
      );
    }
    var cardValue = function (key) {
      return matchingCard ? matchingCard.getAttribute(key) || '' : '';
    };
    var phone = String(primary.maskedPhone || drawData.maskedPhone || cardValue('data-winner-phone'));
    if (phone && phone.indexOf('*') === -1) phone = formatWinnerPhone(phone);
    var prizeAmount = primary.prizeValueEtb;
    if (prizeAmount === undefined || prizeAmount === null || prizeAmount === '') {
      prizeAmount = drawData.prizeValueEtb || cardValue('data-winner-prize');
    }
    if (typeof prizeAmount === 'number' || (typeof prizeAmount === 'string' && /^\d+(\.\d+)?$/.test(prizeAmount))) {
      var currency = modal.getAttribute('data-modal-currency') || 'ETB';
      prizeAmount = Number(prizeAmount).toLocaleString('en-US') + ' ' + currency;
    }
    var values = {
      'live-draw-winner-vehicle': primary.vehicle || drawData.vehicle || drawData.carName || cardValue('data-winner-vehicle') || '—',
      'live-draw-winner-draw-id': drawId || cardValue('data-winner-draw-id') || '—',
      'live-draw-winner-ticket': (ticketNumber ? '#' + ticketNumber : '—') + (ticketId ? ' · ' + ticketId : ''),
      'live-draw-winner-name': maskWinnerName(primary.maskedName || primary.participantName || drawData.maskedName || drawData.participantName || drawData.winnerFullName || cardValue('data-winner-name') || 'Verified Participant') || 'Verified Participant',
      'live-draw-winner-phone': phone || '—',
      'live-draw-winner-region': primary.region || drawData.region || cardValue('data-winner-region') || 'Addis Ababa',
      'live-draw-winner-prize': prizeAmount || primary.prizeTitle || primary.prizeTier || drawData.prizeTitle || '—',
    };
    Object.keys(values).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = String(values[id]);
    });
    var openButton = document.getElementById('live-draw-winner-open');
    if (openButton) openButton.classList.remove('hidden');
  }

  function openWinnerModal(winner) {
    var modal = document.getElementById('live-draw-winner-card');
    if (!modal) return;
    setWinnerModalDetails(winner);
    winnerModalReturnFocus = document.activeElement;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('overflow-hidden');
    var closeButton = document.getElementById('live-draw-winner-close');
    if (closeButton) closeButton.focus();
  }

  function closeWinnerModal() {
    var modal = document.getElementById('live-draw-winner-card');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('overflow-hidden');
    if (winnerModalReturnFocus && document.contains(winnerModalReturnFocus) && typeof winnerModalReturnFocus.focus === 'function') {
      winnerModalReturnFocus.focus();
    }
    winnerModalReturnFocus = null;
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('#live-draw-winner-close')) {
      closeWinnerModal();
      return;
    }
    if (target.closest('#live-draw-winner-open')) {
      openWinnerModal();
      return;
    }
    var modal = document.getElementById('live-draw-winner-card');
    if (modal && target === modal) {
      closeWinnerModal();
      return;
    }
    var card = target.closest('[data-winner-inspect]');
    if (!card) return;
    var winner = {
      vehicle: card.getAttribute('data-winner-vehicle') || '',
      drawId: card.getAttribute('data-winner-draw-id') || '',
      ticketNumber: card.getAttribute('data-winner-ticket') || '',
      winningTicketId: card.getAttribute('data-winner-ticket-id') || '',
      participantName: card.getAttribute('data-winner-name') || '',
      maskedPhone: card.getAttribute('data-winner-phone') || '',
      region: card.getAttribute('data-winner-region') || 'Addis Ababa',
      prizeValueEtb: card.getAttribute('data-winner-prize') || '',
    };
    openWinnerModal(winner);
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      closeWinnerModal();
      return;
    }
    if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element) {
      var card = event.target.closest('[data-winner-inspect]');
      if (card) {
        event.preventDefault();
        card.click();
      }
    }
  });

  function renderPrizeWinners(prizeWinners) {
    var container = document.getElementById('live-draw-prize-winners');
    if (!container) return;
    container.textContent = '';
    (Array.isArray(prizeWinners) ? prizeWinners : []).forEach(function (winner) {
      var card = document.createElement('article');
      card.className = 'rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 space-y-3';
      var rank = document.createElement('p');
      rank.className = 'font-bold text-amber-200';
      rank.textContent = winner.prizeTierAm || winner.prizeTier || '';
      var name = document.createElement('p');
      name.className = 'font-display text-lg font-bold text-white';
      name.textContent = winner.participantName || 'Verified Participant';
      var phone = document.createElement('p');
      phone.className = 'font-mono-tabular text-sm text-zinc-200';
      phone.textContent = formatWinnerPhone(winner.maskedPhone);
      var location = document.createElement('p');
      location.className = 'text-sm text-zinc-300';
      location.textContent = [winner.country, winner.location].filter(Boolean).join(' · ') || 'Country / location not provided';
      card.appendChild(rank);
      card.appendChild(name);
      card.appendChild(phone);
      card.appendChild(location);
      container.appendChild(card);
    });
  }

  function setStatusAlert(message, tone) {
    var el = document.getElementById('live-draw-status-alert');
    if (!el) return;
    if (!message) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = message;
    el.classList.remove('hidden');
    if (tone === 'redraw') {
      el.className = 'rounded-xl border border-amber-500/70 bg-amber-500/15 px-5 py-3.5 text-sm font-semibold text-amber-300 text-center transition-all duration-300';
    } else if (tone === 'matched') {
      el.className = 'rounded-xl border border-emerald-400/70 bg-emerald-500/20 px-5 py-3.5 text-sm sm:text-base font-extrabold tracking-wide text-emerald-300 text-center transition-all duration-300';
    } else {
      el.className = 'rounded-xl border border-zinc-700 bg-[#11151B] px-5 py-3.5 text-sm font-medium text-zinc-300 text-center transition-all duration-300';
    }
  }

  function setRoundBanner(badgeText, labelText, hintText, tone) {
    var banner = document.getElementById('live-draw-round-banner');
    var badge = document.getElementById('live-draw-round-badge');
    var label = document.getElementById('live-draw-round-label');
    var hint = document.getElementById('live-draw-phase-hint');
    if (badge) badge.textContent = badgeText;
    if (label) label.textContent = labelText;
    if (hint) hint.textContent = hintText || '';

    if (!banner || !badge || !label) return;
    if (tone === 'official') {
      banner.className = 'rounded-xl border border-amber-400/70 bg-gradient-to-r from-amber-500/20 via-[#11151B] to-emerald-950/30 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300';
      badge.className = 'inline-flex items-center rounded-md border border-amber-400/60 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-300 shrink-0';
      label.className = 'font-display text-base sm:text-lg font-extrabold text-amber-300';
    } else if (tone === 'redraw') {
      banner.className = 'rounded-xl border border-amber-500/60 bg-amber-950/20 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300';
      badge.className = 'inline-flex items-center rounded-md border border-amber-500/60 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-amber-300 shrink-0';
      label.className = 'font-display text-base sm:text-lg font-bold text-amber-200';
    } else if (tone === 'live') {
      banner.className = 'rounded-xl border border-emerald-500/40 bg-[#11151B] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300';
      badge.className = 'inline-flex items-center rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-300 shrink-0';
      label.className = 'font-display text-base sm:text-lg font-bold text-white';
    } else {
      banner.className = 'rounded-xl border border-zinc-800 bg-[#11151B] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300';
      badge.className = 'inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-300 shrink-0';
      label.className = 'font-display text-base sm:text-lg font-bold text-white';
    }
  }

  var currentLockedDigits = [null, null, null, null];

  function updatePoolStrip(spinningDigit, isMatched, labels) {
    var baseChip = 'rounded-lg border px-2 py-2 flex flex-col items-center justify-center text-center transition-all duration-150 ';
    for (var d = 0; d < 10; d++) {
      var chip = document.getElementById('pool-ball-chip-' + d);
      var st = document.getElementById('pool-ball-state-' + d);
      if (!chip || !st) continue;
      var isDrawn = currentLockedDigits.indexOf(d) !== -1;
      var isDrawing = !isDrawn && spinningDigit === d;
      if (isDrawn && isMatched) {
        chip.className = baseChip + 'border-amber-400 bg-amber-500/20 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.3)]';
        st.textContent = (labels && labels.ballDrawn) || 'Drawn';
      } else if (isDrawn) {
        chip.className = baseChip + 'border-emerald-500/80 bg-emerald-500/20 text-emerald-200';
        st.textContent = (labels && labels.ballDrawn) || 'Drawn';
      } else if (isDrawing) {
        chip.className = baseChip + 'border-emerald-400 bg-emerald-950/60 text-white ring-1 ring-emerald-400/60';
        st.textContent = (labels && labels.ballDrawing) || 'Drawing';
      } else {
        chip.className = baseChip + 'border-zinc-800 bg-[#11151B] text-zinc-400';
        st.textContent = (labels && labels.ballInDrum) || 'In Drum';
      }
    }
  }

  function sync3dMachine(patch) {
    if (global.EthioBallMachine3D && typeof global.EthioBallMachine3D.setState === 'function') {
      global.EthioBallMachine3D.setState(patch);
    }
  }

  async function spinSingleReel(idx, targetDigit, runToken, labels) {
    var valEl = document.getElementById('live-draw-val-' + idx);
    var stEl = document.getElementById('live-draw-state-' + idx);
    if (!valEl || !stEl) return false;

    setReelStyle(idx, 'spinning');
    stEl.textContent = labels.spinning || 'Spinning 0–9...';
    sync3dMachine({ phase: 'spinning', activeSlot: idx });

    var spinMs = 2200;
    var tickMs = 65;
    var elapsed = 0;
    var counter = Math.floor(Math.random() * 10);

    while (elapsed < spinMs) {
      if (runToken !== activeRunToken) return false;
      counter = (counter + 1) % 10;
      valEl.textContent = String(counter);
      sync3dMachine({ spinningDigit: counter });
      updatePoolStrip(counter, false, labels);
      await sleep(tickMs);
      elapsed += tickMs;
    }

    if (runToken !== activeRunToken) return false;
    valEl.textContent = String(targetDigit);
    setReelStyle(idx, 'locked');
    stEl.textContent = labels.locked || 'Locked In';
    currentLockedDigits[idx] = targetDigit;
    sync3dMachine({ spinningDigit: targetDigit, lockedDigits: currentLockedDigits });
    updatePoolStrip(null, false, labels);
    return true;
  }

  async function runSingleRound(roundNumber, digits, roundConfig, runToken, labels) {
    currentLockedDigits = [null, null, null, null];
    resetReels(labels.waiting);
    updatePoolStrip(null, false, labels);
    setStatusAlert('', 'idle');
    setRoundBanner(roundConfig.badge, roundConfig.label, labels.spinning, roundConfig.tone);
    sync3dMachine({
      phase: 'spinning',
      roundNumber: roundNumber,
      activeSlot: 0,
      spinningDigit: null,
      lockedDigits: currentLockedDigits,
      isMatched: false,
    });

    for (var i = 0; i < 4; i++) {
      if (runToken !== activeRunToken) return false;
      var ok = await spinSingleReel(i, digits[i], runToken, labels);
      if (!ok) return false;

      if (i < 3) {
        sync3dMachine({ phase: 'paused' });
        updatePoolStrip(null, false, labels);
        setRoundBanner(roundConfig.badge, roundConfig.label, labels.suspensePause || 'Suspense pause before next ball...', roundConfig.tone);
        await sleep(1200);
      }
    }
    sync3dMachine({ activeSlot: -1 });
    return runToken === activeRunToken;
  }

  function formatUnregisteredMsg(template, digits) {
    var tpl = template || 'Number {combo} is not among the 2,000 registered entries — drawing again...';
    return tpl.replace('{combo}', formatComboBracket(digits));
  }

  async function runThreeRoundDraw(drawData, labels, onComplete) {
    var runToken = ++activeRunToken;
    currentWinnerDrawData = drawData;
    var winnerCard = document.getElementById('live-draw-winner-card');
    closeWinnerModal();
    var winnerOpenButton = document.getElementById('live-draw-winner-open');
    if (winnerOpenButton) winnerOpenButton.classList.add('hidden');
    if (winnerCard) {
      winnerCard.classList.add('hidden');
      winnerCard.setAttribute('aria-hidden', 'true');
    }
    setStatusAlert('', 'idle');

    var stageVehicleBadge = document.getElementById('portal-draw-stage-vehicle');
    if (stageVehicleBadge && drawData.vehicle) {
      stageVehicleBadge.textContent = drawData.vehicle;
    }

    var r1 = Array.isArray(drawData.round1Sequence) && drawData.round1Sequence.length === 4
      ? drawData.round1Sequence
      : [2, 9, 4, 7];
    var r2 = Array.isArray(drawData.round2Sequence) && drawData.round2Sequence.length === 4
      ? drawData.round2Sequence
      : [0, 1, 6, 3];
    var r3 = Array.isArray(drawData.round3Sequence) && drawData.round3Sequence.length === 4
      ? drawData.round3Sequence
      : [3, 7, 1, 0];

    var liveBadge = labels.liveRoundBadge || 'Live Draw';
    var redrawBadge = labels.redrawBadge || 'Unregistered · Redraw';
    var round1Title = labels.round1Label || 'Round 1 — Official Live Draw';
    var round2Title = labels.round2Label || 'Round 2 — Official Live Redraw';
    var round3Title = labels.round3Label || 'Round 3 — Official Live Draw (Final Match)';

    // Round 1 — Live Draw (Unregistered Number -> Automatic Redraw)
    var ok1 = await runSingleRound(
      1,
      r1,
      {
        badge: liveBadge,
        label: round1Title,
        tone: 'live',
      },
      runToken,
      labels
    );
    if (!ok1) return;
    var msg1 = formatUnregisteredMsg(labels.unregisteredStatus, r1);
    sync3dMachine({ phase: 'paused' });
    setRoundBanner(redrawBadge, round1Title, msg1, 'redraw');
    setStatusAlert(msg1, 'redraw');
    await sleep(2400);
    if (runToken !== activeRunToken) return;

    // Round 2 — Live Redraw (Unregistered Number -> Automatic Redraw)
    var ok2 = await runSingleRound(
      2,
      r2,
      {
        badge: liveBadge,
        label: round2Title,
        tone: 'live',
      },
      runToken,
      labels
    );
    if (!ok2) return;
    var msg2 = formatUnregisteredMsg(labels.unregisteredStatus, r2);
    sync3dMachine({ phase: 'paused' });
    setRoundBanner(redrawBadge, round2Title, msg2, 'redraw');
    setStatusAlert(msg2, 'redraw');
    await sleep(2400);
    if (runToken !== activeRunToken) return;

    // Round 3 — Official Verified Registered Participant Match
    var ok3 = await runSingleRound(
      3,
      r3,
      {
        badge: liveBadge,
        label: round3Title,
        tone: 'live',
      },
      runToken,
      labels
    );
    if (!ok3) return;

    sync3dMachine({ phase: 'matched', isMatched: true, lockedDigits: r3 });
    updatePoolStrip(null, true, labels);

    var matchedHeadline = labels.matchedHeadline || labels.officialBadge || 'REGISTERED TICKET MATCHED!';
    for (var g = 0; g < 4; g++) {
      setReelStyle(g, 'gold');
      var stEl = document.getElementById('live-draw-state-' + g);
      if (stEl) stEl.textContent = matchedHeadline;
    }
    var winnerName = drawData.participantName || drawData.winnerFullName || 'Verified Participant';
    setRoundBanner(
      matchedHeadline,
      matchedHeadline,
      winnerName + ' · ' + formatWinnerPhone(drawData.maskedPhone),
      'official'
    );
    setStatusAlert(matchedHeadline, 'matched');

    renderPrizeWinners(drawData.prizeWinners || [{
      participantName: winnerName,
      maskedPhone: drawData.maskedPhone,
      country: drawData.country,
      location: drawData.location,
      prizeTier: drawData.prizeTier,
      prizeTierAm: drawData.prizeTierAm,
    }]);
    setWinnerModalDetails();

    if (typeof onComplete === 'function') onComplete(drawData);
  }

  async function runSingleSpinDraw(drawData, labels, onComplete) {
    var runToken = ++activeRunToken;
    currentWinnerDrawData = drawData;
    var digits = Array.isArray(drawData.round3Sequence) ? drawData.round3Sequence : [];
    if (digits.length !== 4 || digits.some(function (digit) { return !Number.isInteger(digit) || digit < 0 || digit > 9; })) {
      throw new Error('The server returned an invalid four-digit winner number.');
    }

    var winnerCard = document.getElementById('live-draw-winner-card');
    closeWinnerModal();
    var winnerOpenButton = document.getElementById('live-draw-winner-open');
    if (winnerOpenButton) winnerOpenButton.classList.add('hidden');
    if (winnerCard) {
      winnerCard.classList.add('hidden');
      winnerCard.setAttribute('aria-hidden', 'true');
    }
    setStatusAlert('', 'idle');
    resetReels('Ready');
    currentLockedDigits = [];
    var stageVehicleBadge = document.getElementById('portal-draw-stage-vehicle');
    if (stageVehicleBadge) stageVehicleBadge.textContent = drawData.vehicle || 'Live 1-Spin Draw';
    setRoundBanner('ONE-SPIN GRAND DRAW', 'Guest / Witness Spin', 'Four reels · one locked paid ticket · five-second live reveal', 'live');
    sync3dMachine({ phase: 'spinning', roundNumber: 1, activeSlot: 0, isMatched: false });

    var rollingToggle = document.getElementById('draw-rolling-sound');
    var chimeToggle = document.getElementById('draw-celebration-sound');
    var AudioContextType = window.AudioContext || window.webkitAudioContext;
    var audioContext = AudioContextType ? new AudioContextType() : null;
    var oscillator = null;
    var gain = null;
    if (audioContext && rollingToggle && rollingToggle.checked) {
      if (audioContext.state === 'suspended') await audioContext.resume();
      oscillator = audioContext.createOscillator();
      gain = audioContext.createGain();
      oscillator.type = 'sawtooth';
      oscillator.frequency.value = 58;
      gain.gain.value = 0.025;
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
    }

    var spinning = true;
    var tick = 0;
    var timer = window.setInterval(function () {
      if (!spinning || runToken !== activeRunToken) return;
      tick = (tick + 1) % 10;
      for (var idx = 0; idx < 4; idx++) {
        var valEl = document.getElementById('live-draw-val-' + idx);
        if (valEl) valEl.textContent = String((tick + idx * 3) % 10);
        setReelStyle(idx, 'spinning');
      }
    }, 55);

    for (var reel = 0; reel < 4; reel++) {
      await sleep(1250);
      if (runToken !== activeRunToken) {
        spinning = false;
        window.clearInterval(timer);
        if (oscillator) oscillator.stop();
        if (audioContext) audioContext.close();
        return;
      }
      var digitEl = document.getElementById('live-draw-val-' + reel);
      var stateEl = document.getElementById('live-draw-state-' + reel);
      if (digitEl) digitEl.textContent = String(digits[reel]);
      if (stateEl) stateEl.textContent = 'LOCKED · ' + (reel + 1) + 'st digit';
      setReelStyle(reel, 'locked');
      currentLockedDigits.push(digits[reel]);
      sync3dMachine({
        phase: reel === 3 ? 'matched' : 'paused',
        roundNumber: 1,
        activeSlot: reel + 1,
        lockedDigits: currentLockedDigits.slice(),
        isMatched: reel === 3,
      });
    }
    spinning = false;
    window.clearInterval(timer);
    if (oscillator) oscillator.stop();
    if (audioContext && chimeToggle && chimeToggle.checked) {
      [660, 880, 1100].forEach(function (frequency, index) {
        var tone = audioContext.createOscillator();
        var volume = audioContext.createGain();
        tone.frequency.value = frequency;
        volume.gain.setValueAtTime(0.0001, audioContext.currentTime + index * 0.12);
        volume.gain.exponentialRampToValueAtTime(0.12, audioContext.currentTime + index * 0.12 + 0.03);
        volume.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + index * 0.12 + 0.3);
        tone.connect(volume);
        volume.connect(audioContext.destination);
        tone.start(audioContext.currentTime + index * 0.12);
        tone.stop(audioContext.currentTime + index * 0.12 + 0.32);
      });
    }
    if (audioContext) window.setTimeout(function () { audioContext.close(); }, 600);

    for (var gold = 0; gold < 4; gold++) {
      setReelStyle(gold, 'gold');
      var goldState = document.getElementById('live-draw-state-' + gold);
      if (goldState) goldState.textContent = 'OFFICIAL WINNING DIGIT';
    }
    updatePoolStrip(null, true, labels || {});
    setRoundBanner('OFFICIAL WINNER', 'ኦፊሴላዊ አሸናፊ', drawData.participantName, 'official');
    setStatusAlert('CONFIRMED PAID TICKET · VERIFIED WINNER', 'matched');

    renderPrizeWinners(drawData.prizeWinners || [{
      participantName: drawData.participantName,
      maskedPhone: drawData.maskedPhone,
      country: drawData.country,
      location: drawData.location,
      prizeTier: drawData.prizeTier,
      prizeTierAm: drawData.prizeTierAm,
    }]);
    text(
      'live-draw-audit-meta',
      'Locked pool: ' + Number(drawData.lockedParticipantCount).toLocaleString('en-US') +
        ' · Drawn: ' + (drawData.drawTimestamp || '') + ' · Operator: ' + (drawData.actorEmail || '')
    );
    var image = document.getElementById('live-draw-win-image');
    if (image && drawData.winnerImage) {
      image.src = drawData.winnerImage;
      image.alt = drawData.vehicle || 'Prize vehicle';
      image.classList.remove('hidden');
    }
    setWinnerModalDetails();
    if (typeof onComplete === 'function') onComplete(drawData);
  }

  async function runDigitByDigitDraw(drawData, labels, onComplete) {
    var runToken = ++activeRunToken;
    currentWinnerDrawData = drawData;
    var attempts = Array.isArray(drawData.drawAttempts) ? drawData.drawAttempts : [];
    var prizeWinners = Array.isArray(drawData.prizeWinners) ? drawData.prizeWinners : [];
    if (prizeWinners.length !== 3 || attempts.length === 0) {
      throw new Error('The server returned an incomplete three-prize digit draw.');
    }

    var winnerCard = document.getElementById('live-draw-winner-card');
    closeWinnerModal();
    var winnerOpenButton = document.getElementById('live-draw-winner-open');
    if (winnerOpenButton) winnerOpenButton.classList.add('hidden');
    if (winnerCard) {
      winnerCard.classList.add('hidden');
      winnerCard.setAttribute('aria-hidden', 'true');
    }
    currentLockedDigits = [null, null, null, null];
    resetReels('Waiting');
    updatePoolStrip(null, false, labels);
    setStatusAlert('', 'idle');

    var attemptDetails = document.getElementById('live-draw-attempt-details');
    var attemptCount = document.getElementById('live-draw-attempt-count');
    var attemptLog = document.getElementById('live-draw-attempt-log');
    if (attemptDetails) attemptDetails.classList.remove('hidden');
    if (attemptCount) attemptCount.textContent = attempts.length.toLocaleString('en-US');
    if (attemptLog) {
      attemptLog.textContent = attempts.map(function (attempt) {
        var outcome = attempt.outcomeStatus === 'REGISTERED_MATCH'
          ? 'WINNER · ' + (attempt.participantName || 'SOLD TICKET')
          : (attempt.redrawReason === 'already_won' ? 'ALREADY WON · REDRAW' : 'NOT SOLD · REDRAW');
        return '#' + attempt.attemptNumber + ' · ' + attempt.prizeTier + ' · ' +
          attempt.ticketNumber + ' · ' + outcome;
      }).join('\n');
    }

    var placeNames = ['Thousands / የሺህ ቤት', 'Hundreds / የመቶ ቤት', 'Tens / የአስር ቤት', 'Units / የአንድ ቤት'];
    function showTicket(ticketNumber, locked) {
      var value = String(ticketNumber || '0000').padStart(4, '0');
      for (var index = 0; index < 4; index++) {
        var valEl = document.getElementById('live-draw-val-' + index);
        var stateEl = document.getElementById('live-draw-state-' + index);
        if (valEl) valEl.textContent = value.charAt(index);
        if (stateEl) stateEl.textContent = locked ? 'LOCKED' : 'ROLLING';
        setReelStyle(index, locked ? 'locked' : 'spinning');
      }
      currentLockedDigits = value.split('').map(Number);
      updatePoolStrip(null, locked, labels);
      sync3dMachine({ lockedDigits: currentLockedDigits, phase: locked ? 'matched' : 'spinning' });
    }

    async function animateWinningTicket(ticketNumber) {
      var value = String(ticketNumber).padStart(4, '0');
      var revealOrder = [3, 2, 1, 0];
      for (var position = 0; position < revealOrder.length; position++) {
        if (runToken !== activeRunToken) return false;
        var idx = revealOrder[position];
        setReelStyle(idx, 'spinning');
        var valEl = document.getElementById('live-draw-val-' + idx);
        var stateEl = document.getElementById('live-draw-state-' + idx);
        if (stateEl) stateEl.textContent = placeNames[idx] + ' · spinning';
        for (var tick = 0; tick < 4; tick++) {
          if (valEl) valEl.textContent = String(Math.floor(Math.random() * 10));
          await sleep(35);
        }
        if (valEl) valEl.textContent = value.charAt(idx);
        if (stateEl) stateEl.textContent = placeNames[idx] + ' · locked';
        setReelStyle(idx, 'locked');
      }
      return true;
    }

    renderPrizeWinners(prizeWinners);
    for (var p = 0; p < prizeWinners.length; p++) {
      var winner = prizeWinners[p];
      var tierAttempts = attempts.filter(function (attempt) {
        return attempt.place === winner.place;
      });
      var rejected = tierAttempts.filter(function (attempt) {
        return attempt.outcomeStatus !== 'REGISTERED_MATCH';
      });
      setRoundBanner(
        winner.prizeTier + ' · ' + winner.prizeTierAm,
        winner.prizeTitle + ' · ' + winner.prizeTitleAm,
        rejected.length + ' unsold / already-won number(s) automatically redrawn',
        'live'
      );

      for (var start = 0; start < rejected.length; start += 25) {
        if (runToken !== activeRunToken) return;
        var rejectedAttempt = rejected[Math.min(start + 24, rejected.length - 1)];
        showTicket(rejectedAttempt.ticketNumber, false);
        setStatusAlert(
          'ቁጥሩ አልተቆረጠም (Number not sold) — እንደገና እየተሽከረከረ ነው... · ' +
            'ይህ ቁጥር አልተቆረጠም — ሌላ ዕድል እንደ አዲስ ይወጣል · #' +
            rejectedAttempt.ticketNumber,
          'redraw'
        );
        await sleep(20);
      }

      var winnerAttempt = tierAttempts[tierAttempts.length - 1];
      if (!winnerAttempt || winnerAttempt.outcomeStatus !== 'REGISTERED_MATCH') {
        throw new Error('The draw log is missing a winning roll for ' + winner.prizeTier + '.');
      }
      setRoundBanner(
        winner.prizeTier + ' · ' + winner.prizeTierAm,
        winner.prizeTitle + ' · ' + winner.prizeTitleAm,
        winner.participantName,
        'official'
      );
      if (!(await animateWinningTicket(winner.ticketNumber))) return;
      setStatusAlert(
        winner.prizeTier + ' / ' + winner.prizeTierAm + ' · ' +
          winner.prizeTitle + ' / ' + winner.prizeTitleAm + ' · ' +
          winner.participantName,
        'matched'
      );
    }

    var primary = prizeWinners[0];
    setRoundBanner(
      'OFFICIAL DIGIT-BY-DIGIT DRAW',
      '3 Prize Winners · 3 distinct tickets',
      attempts.length.toLocaleString('en-US') + ' recorded attempts',
      'official'
    );
    setStatusAlert('All three prize tiers have confirmed sold-ticket winners.', 'matched');
    setWinnerModalDetails();
    sync3dMachine({ phase: 'matched', activeSlot: -1, isMatched: true });
    if (typeof onComplete === 'function') onComplete(drawData);
  }

  function renderSpectatorState(drawData, labels) {
    var l = labels || {};
    currentWinnerDrawData = drawData || null;
    var winnerCard = document.getElementById('live-draw-winner-card');
    var hasOfficial = Boolean(
      drawData &&
        drawData.officialDrawAvailable !== false &&
        Array.isArray(drawData.round3Sequence) &&
        drawData.round3Sequence.length === 4
    );

    if (!hasOfficial) {
      currentLockedDigits = [null, null, null, null];
      resetReels(l.waiting || 'Waiting');
      updatePoolStrip(null, false, l);
      sync3dMachine({
        phase: 'idle',
        roundNumber: 0,
        activeSlot: -1,
        spinningDigit: null,
        lockedDigits: [null, null, null, null],
        isMatched: false,
      });
      setRoundBanner(
        '0–9 × 4',
        l.waitingOperatorTitle || 'Waiting for Operator to Start Draw',
        l.waitingOperatorDesc || 'Only an authenticated Lottery Operator or Admin can start the official 3-round draw. Official verified results appear here automatically.',
        'idle'
      );
      setStatusAlert('', 'idle');
      closeWinnerModal();
      var openButton = document.getElementById('live-draw-winner-open');
      if (openButton) openButton.classList.add('hidden');
      if (winnerCard) {
        winnerCard.classList.add('hidden');
        winnerCard.setAttribute('aria-hidden', 'true');
      }
      return;
    }

    var r3 = drawData.round3Sequence;
    var prizeWinners = Array.isArray(drawData.prizeWinners) ? drawData.prizeWinners : [];
    var primary = prizeWinners[0] || {};
    currentLockedDigits = r3.slice();
    var matchedHeadline = l.matchedHeadline || l.officialBadge || 'REGISTERED TICKET MATCHED!';
    var officialBadge = l.officialResultBadge || 'Official Operator Draw Result';
    var winnerName = primary.participantName || drawData.participantName || drawData.winnerFullName || 'Verified Participant';

    for (var i = 0; i < 4; i++) {
      var valEl = document.getElementById('live-draw-val-' + i);
      var stEl = document.getElementById('live-draw-state-' + i);
      if (valEl) valEl.textContent = String(r3[i]);
      if (stEl) stEl.textContent = matchedHeadline;
      setReelStyle(i, 'gold');
    }

    updatePoolStrip(null, true, l);
    sync3dMachine({
      phase: 'matched',
      roundNumber: 3,
      activeSlot: -1,
      spinningDigit: null,
      lockedDigits: r3,
      isMatched: true,
    });
    setRoundBanner(
      officialBadge,
      l.round3Label || matchedHeadline,
      winnerName + ' · ' + (primary.prizeTierAm || primary.prizeTier || ''),
      'official'
    );
    setStatusAlert(
      matchedHeadline + ' — ' + winnerName,
      'matched'
    );

    renderPrizeWinners(prizeWinners);
    setWinnerModalDetails();
    var attemptDetails = document.getElementById('live-draw-attempt-details');
    var attemptCount = document.getElementById('live-draw-attempt-count');
    var attemptLog = document.getElementById('live-draw-attempt-log');
    if (Array.isArray(drawData.drawAttempts) && attemptLog) {
      if (attemptDetails) attemptDetails.classList.remove('hidden');
      if (attemptCount) attemptCount.textContent = drawData.drawAttempts.length.toLocaleString('en-US');
      attemptLog.textContent = drawData.drawAttempts.map(function (attempt) {
        return '#' + attempt.attemptNumber + ' · ' + attempt.prizeTier + ' · ' +
          attempt.ticketNumber + ' · ' +
          (attempt.outcomeStatus === 'REGISTERED_MATCH' ? 'WINNER · ' + (attempt.participantName || 'SOLD TICKET') : 'NOT SOLD / ALREADY WON · REDRAW');
      }).join('\n');
    }
  }

  global.EthioLiveDraw = {
    runThreeRoundDraw: runThreeRoundDraw,
    runSingleSpinDraw: runSingleSpinDraw,
    runDigitByDigitDraw: runDigitByDigitDraw,
    resetReels: resetReels,
    renderSpectatorState: renderSpectatorState,
    showWinnerDetails: openWinnerModal,
    closeWinnerDetails: closeWinnerModal,
  };
})(window);
