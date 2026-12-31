// Shared behaviour for every page: sticky header, mobile drawer, back-to-top.
(function () {
  const bar = document.querySelector('.site-header__bar');
  const drawer = document.querySelector('.drawer');
  const overlay = document.querySelector('.drawer-overlay');
  const toggle = document.querySelector('.menu-toggle');
  const closeButton = document.querySelector('.drawer__close');
  const backToTop = document.querySelector('.back-to-top');

  // Sticky header: pin the bar once the page scrolls past its height.
  // The pinned style only applies on desktop (see layout.css).
  if (bar) {
    const threshold = bar.clientHeight;
    const update = () => bar.classList.toggle('is-sticky', window.scrollY > threshold);
    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  // Mobile drawer
  function setDrawer(open) {
    if (!drawer) return;
    drawer.classList.toggle('is-open', open);
    overlay.classList.toggle('is-open', open);
    document.body.classList.toggle('drawer-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    drawer.inert = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  if (toggle) toggle.addEventListener('click', () => setDrawer(true));
  if (closeButton) closeButton.addEventListener('click', () => setDrawer(false));
  if (overlay) overlay.addEventListener('click', () => setDrawer(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setDrawer(false);
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 1240) setDrawer(false);
  });

  // Back to the top: the footer's button, and the same one in the corner of the screen.
  const toTop = document.querySelector('.to-top');
  [backToTop, toTop].filter(Boolean).forEach((button) => button.addEventListener('click', (event) => {
    event.preventDefault();
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  }));
  if (toTop) {
    // Shown once the page has scrolled a screen down, and never next to the footer's button.
    const update = () => {
      const footerShows = backToTop && backToTop.getBoundingClientRect().top < window.innerHeight;
      toTop.classList.toggle('is-shown', window.scrollY > window.innerHeight && !footerShows);
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }
})();
