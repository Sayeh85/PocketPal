/* Shared page interactions. Firebase authentication is handled in auth.js. */
document.addEventListener('DOMContentLoaded', () => {
  const tabs = [...document.querySelectorAll('[data-auth-tab]')];
  const panels = { login: document.querySelector('#login-panel'), signup: document.querySelector('#signup-panel') };

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const next = tab.dataset.authTab;
      tabs.forEach((item) => {
        const active = item.classList.contains('auth-tab') && item.dataset.authTab === next;
        item.classList.toggle('is-active', active);
        if (item.hasAttribute('aria-selected')) item.setAttribute('aria-selected', String(active));
      });
      Object.entries(panels).forEach(([name, panel]) => {
        if (panel) panel.hidden = name !== next;
      });
      const heading = document.querySelector('#auth-title');
      const subtitle = document.querySelector('.auth-subtitle');
      const switchCopy = document.querySelector('#switch-copy');
      const switchLink = document.querySelector('#switch-link');
      if (heading) heading.textContent = next === 'login' ? 'Welcome Back' : 'Create Account';
      if (subtitle) subtitle.textContent = next === 'login' ? 'Log in to your account' : 'Create your PocketPal account';
      if (switchCopy) switchCopy.textContent = next === 'login' ? 'Don’t have an account?' : 'Already have an account?';
      if (switchLink) {
        switchLink.dataset.authTab = next === 'login' ? 'signup' : 'login';
        switchLink.textContent = next === 'login' ? 'Sign Up' : 'Log In';
      }
    });
  });

  document.querySelectorAll('[data-inert-link]').forEach((link) => {
    link.addEventListener('click', (event) => event.preventDefault());
  });

  document.querySelectorAll('.contact-form:not([data-contact-firestore])').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const feedback = form.querySelector('.form-feedback');
      if (feedback) feedback.textContent = 'Thanks for reaching out. This demo form is not connected yet.';
    });
  });

  const menuButton = document.querySelector('.menu-toggle');
  const sidebar = document.querySelector('#app-sidebar');
  if (menuButton && sidebar) {
    menuButton.addEventListener('click', () => {
      const open = menuButton.getAttribute('aria-expanded') !== 'true';
      menuButton.setAttribute('aria-expanded', String(open));
      menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
      sidebar.classList.toggle('is-open', open);
    });

    sidebar.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        sidebar.classList.remove('is-open');
        menuButton.setAttribute('aria-expanded', 'false');
        menuButton.setAttribute('aria-label', 'Open navigation');
      });
    });
  }

});
