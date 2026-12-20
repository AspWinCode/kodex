
/* Public profile is deliberately separate from the school SSO and guest cache. */
'use strict';
const publicProfile = (() => {
  let enabled = false, betaEnabled = false, account = null, revision = 0, serverVersionLoaded = false;
  let queued = false, saving = false, conflict = false, timer;
  let message = '';
  let returnRoute = '';
  const ns = '/api/public';
  const skip = () => Boolean(S.lmsExternalRef);
  async function request(endpoint, method = 'GET', body) {
    const response = await fetch(ns + endpoint, {
      method, credentials: 'same-origin', cache: 'no-store',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok) throw Object.assign(new Error('Public API error'), { status: response.status });
    return response.json();
  }
  function status(text) {
    message = text;
    const slot = document.getElementById('public-sync-status');
    if (slot) slot.textContent = text;
  }
  function snapshot() {
    // Entitlements and LMS identity never come from a browser progress record.
    const { lmsExternalRef, ...state } = S;
    return state;
  }
  function useSnapshot(remote) {
    const { lmsExternalRef, ...state } = remote;
    S = Object.assign(defaultState(), state, { loggedIn: true });
  }
  async function load(accountInfo) {
    const { state, revision: latest } = await request('/progress');
    account = accountInfo;
    revision = latest;
    serverVersionLoaded = true;
    conflict = false;
    if (state) {
      useSnapshot(state);
      status('Загружен прогресс из аккаунта. Гостевой черновик остался в этом браузере.');
    } else {
      S = Object.assign(defaultState(), snapshot(), { loggedIn: true });
      status('Сохраняем текущий прогресс в аккаунте…');
      queued = true;
      await drain();
    }
    return Boolean(state);
  }
  async function drain() {
    if (saving || conflict || !account || skip()) return;
    saving = true;
    try {
      while (queued && account && !skip()) {
        queued = false;
        const response = await request('/progress', 'PUT', { revision, state: snapshot() });
        revision = response.revision;
        status('Прогресс сохранён в аккаунте.');
      }
    } catch (error) {
      queued = true;
      if (error.status === 409) {
        conflict = true;
        status('На другом устройстве есть более свежий прогресс. Ваши изменения не перезаписали его.');
      } else {
        status('Не удалось синхронизировать прогресс. Не закрывайте вкладку и повторите сохранение.');
      }
    } finally { saving = false; }
  }
  function sync() {
    if (!account || !serverVersionLoaded || skip()) return;
    queued = true;
    clearTimeout(timer);
    timer = setTimeout(drain, 300);
  }
  async function bootstrap() {
    await window.__LMS_READY__;
    if (skip()) return;
    try {
      const config = await request('/config');
      enabled = config.accountsEnabled === true;
      betaEnabled = config.betaEnabled === true;
      if (!enabled) return;
      const { account: verified } = await request('/auth/me');
      if (verified?.id) await load(verified);
    } catch (error) {
      if (enabled && error.status !== 401) status('Аккаунт пока недоступен. Можно продолжить как гость.');
    }
  }
  function banner(root = document.getElementById('screen')) {
    if (!enabled || skip() || !root) return;
    const card = document.createElement('aside');
    card.className = 'card public-profile';
    card.innerHTML = '<div><strong></strong><p id="public-sync-status" role="status"></p></div><button type="button" class="btn btn-secondary btn-s"></button>';
    card.querySelector('strong').textContent = account ? 'Прогресс аккаунта' : 'Можно продолжить с другого устройства';
    card.querySelector('p').textContent = message || 'Войдите по коду из письма, чтобы сохранить прогресс.';
    const button = card.querySelector('button');
    button.textContent = account ? 'Аккаунт' : 'Сохранить прогресс';
    button.onclick = () => {
      returnRoute = location.hash.slice(1);
      go('/account');
    };
    if (betaEnabled) root.append(card); else root.prepend(card);
  }
  function view(root) {
    root.innerHTML = '<article class="card public-account"><h1 id="public-title">Аккаунт Kodex</h1><p id="public-sync-status" role="status"></p><div id="public-form"></div><button type="button" class="btn btn-ghost" id="public-back">К расследованию</button></article>';
    root.querySelector('#public-back').onclick = () => go(returnRoute || (S.investigationStarted ? '/investigation' : '/investigation/prologue'));
    status(message);
    const panel = root.querySelector('#public-form');
    if (account) {
      panel.innerHTML = '<p>Вы вошли как <strong></strong></p><button type="button" class="btn btn-secondary" id="public-refresh">Загрузить сохранённый прогресс</button> <button type="button" class="btn btn-ghost" id="public-out">Выйти</button>';
      panel.querySelector('strong').textContent = account.email;
      panel.querySelector('#public-refresh').textContent = conflict ? 'Загрузить прогресс с сервера' : 'Повторить сохранение';
      panel.querySelector('#public-refresh').onclick = async () => {
        if (!conflict) { await drain(); view(root); return; }
        if (!window.confirm('Заменить изменения в этой вкладке более свежим прогрессом с сервера?')) return;
        try {
          queued = false;
          await load(account);
          view(root);
        } catch { status('Не удалось загрузить прогресс. Попробуйте ещё раз.'); }
      };
      panel.querySelector('#public-out').onclick = async () => {
        const button = panel.querySelector('#public-out');
        button.disabled = true;
        clearTimeout(timer);
        try {
          if (saving) { status('Дождитесь сохранения прогресса.'); return; }
          if (queued && !conflict) await drain();
          if ((queued || conflict) && !window.confirm('Есть несохранённые изменения. Выйти без них?')) return;
          await request('/auth/logout', 'POST');
          account = null; revision = 0; serverVersionLoaded = false; queued = false; conflict = false; message = '';
          S = loadState();
          go(S.onboarded ? '/hub' : '/onboarding');
        } catch { status('Не удалось выйти. Попробуйте ещё раз.'); }
        finally { button.disabled = false; }
      };
      return;
    }
    const form = document.createElement('form');
    form.innerHTML = '<label>Почта<input name="email" type="email" autocomplete="email" required maxlength="254"></label><label id="public-code-label" hidden>Код из письма<input name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" disabled></label><div class="public-account-actions"><button type="submit" class="btn btn-primary">Получить код</button><button type="button" class="btn btn-ghost" id="public-change" hidden>Другая почта</button></div>';
    panel.append(form);
    const email = form.elements.email, code = form.elements.code, submit = form.querySelector('[type=submit]');
    const change = form.querySelector('#public-change');
    const step = form.querySelector('#public-code-label');
    change.onclick = () => {
      email.readOnly = false; code.value = ''; code.disabled = true; code.required = false;
      step.hidden = true; change.hidden = true; submit.textContent = 'Получить код'; status(''); email.focus();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      submit.disabled = true; change.disabled = true;
      try {
        if (code.disabled) {
          await request('/auth/request-code', 'POST', { email: email.value.trim() });
          email.readOnly = true; code.disabled = false; code.required = true; step.hidden = false; change.hidden = false;
          submit.textContent = 'Войти'; status('Введите шестизначный код из письма.'); code.focus();
        } else {
          const { account: verified } = await request('/auth/verify-code', 'POST', { email: email.value.trim(), code: code.value });
          if (!verified?.id) throw new Error('Missing account');
          const serverHadProgress = await load(verified);
          if (!panel.isConnected) return;
          go((!serverHadProgress && returnRoute) || (S.investigationStarted ? '/investigation' : '/investigation/prologue'));
        }
      } catch (error) {
        status(error.status === 429 ? 'Слишком много попыток. Попробуйте позже.' :
          code.disabled ? 'Не удалось отправить код. Попробуйте ещё раз.' : 'Не удалось войти. Проверьте код или запросите новый.');
      } finally { submit.disabled = false; change.disabled = false; }
    };
  }
  return { bootstrap, banner, view, sync, active: () => Boolean(account) && !skip(), allowed: () => enabled && !skip(), beta: () => betaEnabled && !skip() };
})();
