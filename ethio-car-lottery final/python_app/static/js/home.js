(function () {
  var languageStorageKey = 'ethio_car_lottery_lang';
  var allowedLanguages = ['en', 'am', 'om'];

  document.querySelectorAll('[data-toggle-lang]').forEach(function (button) {
    button.addEventListener('click', function () {
      var selectedLanguage = button.getAttribute('data-toggle-lang');
      if (allowedLanguages.indexOf(selectedLanguage) === -1) return;

      try {
        window.localStorage.setItem(languageStorageKey, selectedLanguage);
      } catch (error) {
        console.warn('Could not save the selected language.', error);
      }
      document.cookie = languageStorageKey + '=' + selectedLanguage + '; Path=/; Max-Age=31536000; SameSite=Lax';

      var target = new URL(window.location.href);
      target.searchParams.set('lang', selectedLanguage);
      window.location.assign(target.toString());
    });

    document.querySelectorAll('[data-app-back]').forEach(function (button) {
      button.addEventListener('click', function () {
        if (window.history.length > 1) window.history.back();
        else window.location.assign('/?lang=' + encodeURIComponent(new URL(window.location.href).searchParams.get('lang') || 'en'));
      });
    });
  });

  var menuButton = document.querySelector('[data-home-menu]');
  var drawer = document.getElementById('home-mobile-drawer');
  if (!menuButton || !drawer) return;

  function setMenuOpen(open) {
    menuButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    menuButton.setAttribute('aria-label', open ? menuButton.getAttribute('data-close-label') : menuButton.getAttribute('data-open-label'));
    drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
    drawer.classList.toggle('is-open', open);
  }

  menuButton.addEventListener('click', function () {
    setMenuOpen(menuButton.getAttribute('aria-expanded') !== 'true');
  });

  drawer.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      setMenuOpen(false);
    });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') setMenuOpen(false);
  });
})();
