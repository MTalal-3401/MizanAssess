/* MizanAssess Student Login policy.
 * Keeps the synthetic Supabase Auth identity as an internal implementation detail.
 */
(function () {
  function studentModeActive() {
    return Boolean(document.querySelector('[data-mode="student"].active'));
  }

  function applyPasswordVisibility() {
    const input = document.querySelector('#loginPassword');
    if (!input) return;
    const field = input.closest('.field');
    if (!field) return;
    field.classList.add('password-field');
    let toggle = field.querySelector('.password-visibility-toggle');
    if (!toggle) {
      toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'password-visibility-toggle';
      toggle.textContent = 'Show';
      toggle.setAttribute('aria-label', 'Show password');
      toggle.addEventListener('click', () => {
        const reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        toggle.textContent = reveal ? 'Hide' : 'Show';
        toggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
        input.focus();
      });
      field.appendChild(toggle);
    }
  }

  function applyLoginPolicy() {
    const kicker = document.querySelector('.login-about-brand .login-kicker');
    if (kicker && kicker.textContent !== 'EDUCATIONAL ASSESSMENT') {
      kicker.textContent = 'EDUCATIONAL ASSESSMENT';
    }

    applyPasswordVisibility();

    const input = document.querySelector('#loginId');
    if (!input || !studentModeActive()) return;

    const field = input.closest('.field');
    const label = field?.querySelector('label');
    if (label && label.textContent !== 'Candidate ID') label.textContent = 'Candidate ID';

    if (input.placeholder !== 'Enter your Candidate ID') input.placeholder = 'Enter your Candidate ID';
    if (input.inputMode !== 'text') input.inputMode = 'text';
    if (input.autocomplete !== 'username') input.autocomplete = 'username';
    input.removeAttribute('pattern');
    if (input.getAttribute('aria-label') !== 'Candidate ID') input.setAttribute('aria-label', 'Candidate ID');
  }

  function validCrn(value) {
    return /^[a-z0-9_-]{3,32}$/i.test(String(value || '').trim());
  }

  document.addEventListener('submit', (event) => {
    if (event.target?.id !== 'loginForm' || !studentModeActive()) return;
    const input = document.querySelector('#loginId');
    if (validCrn(input?.value)) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    input?.focus();
    if (typeof toast === 'function') toast('Enter a valid Candidate ID.');
  }, true);

  const service = window.MAM_SUPABASE;
  if (service?.signInStudent && !service.__crnOnlyLoginWrapped) {
    const originalSignInStudent = service.signInStudent.bind(service);
    service.signInStudent = async (crn, password) => {
      if (!validCrn(crn)) throw new Error('Enter a valid Candidate ID.');
      return originalSignInStudent(String(crn).trim(), password);
    };
    Object.defineProperty(service, '__crnOnlyLoginWrapped', {
      value: true,
      enumerable: false,
      configurable: false,
      writable: false,
    });
  }

  const app = document.querySelector('#app');
  if (app && typeof MutationObserver === 'function') {
    let scheduled = false;
    const scheduleApply = () => {
      if (scheduled) return;
      scheduled = true;
      const run = () => {
        scheduled = false;
        applyLoginPolicy();
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
      else setTimeout(run, 0);
    };

    // Observe only top-level app re-renders. Observing the entire subtree would
    // allow this policy's own label/attribute updates to trigger the observer.
    new MutationObserver(scheduleApply).observe(app, { childList: true });
  }

  applyLoginPolicy();
})();
