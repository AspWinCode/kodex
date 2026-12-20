/* Studio uses a separately configured bearer token. Keep it in this tab only. */
(() => {
  const key = 'kodex-studio-token';
  const originalFetch = window.fetch.bind(window);
  let token = sessionStorage.getItem(key) || '';

  function signIn() {
    const entered = window.prompt('Введите ключ доступа Studio');
    if (entered === null) return false;
    token = entered.trim();
    if (token) sessionStorage.setItem(key, token);
    else sessionStorage.removeItem(key);
    return !!token;
  }

  window.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const protectedRoute = url.origin === location.origin && (
      url.pathname.startsWith('/api/content/') ||
      (url.pathname === '/api/content' && url.searchParams.get('all') === '1') ||
      url.pathname === '/api/generate-draft' || url.pathname === '/api/analytics'
    );
    if (!protectedRoute) return originalFetch(input, options);
    if (!token && !signIn()) return new Response('{"error":"Требуется ключ Studio"}', { status: 401 });
    const request = () => {
      const headers = new Headers(options.headers || (input instanceof Request ? input.headers : undefined));
      headers.set('Authorization', 'Bearer ' + token);
      return originalFetch(input, { ...options, headers });
    };
    const response = await request();
    if (response.status !== 401) return response;
    token = '';
    sessionStorage.removeItem(key);
    return response;
  };

  window.addEventListener('DOMContentLoaded', () => {
    const button = document.createElement('button');
    button.textContent = 'Сменить ключ Studio';
    button.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:10000';
    button.onclick = () => { if (signIn()) location.reload(); };
    document.body.appendChild(button);
  });
})();
