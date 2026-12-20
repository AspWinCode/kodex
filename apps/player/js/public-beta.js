'use strict';
// Approximate browser milestones for the opted-in public beta, without email or code.
const kodexBeta = (() => {
  const sources = ['vk','telegram','max','instagram','youtube','tiktok','dzen','direct'];
  const sourceKey = 'kodex-beta-source-v1';
  const recorded = new Set();
  function source() {
    try {
      const current = new URLSearchParams(location.search).get('utm_source');
      const canonical = current === 'tg' ? 'telegram' : current;
      if (sources.includes(canonical)) {
        if (!localStorage.getItem(sourceKey)) localStorage.setItem(sourceKey, canonical);
      }
      const saved = localStorage.getItem(sourceKey);
      return sources.includes(saved) ? saved : 'direct';
    } catch { return 'direct'; }
  }
  function mark(stage) {
    if (!publicAccountUI.beta()) return;
    const key = 'kodex-beta-stage-v1:' + stage;
    if (recorded.has(stage)) return;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch {}
    recorded.add(stage);
    fetch('/api/events', { method:'POST', headers:{ 'Content-Type':'application/json' },
      keepalive:true, body:JSON.stringify({ type:'beta.' + stage, payload:{ source:source() } }) }).catch(() => {});
  }
  function link(place) {
    if (!publicAccountUI.beta()) return '';
    const path = 'https://tirskix-academy.com/besplatnyj-probnyj-urok?utm_source=kodex&amp;utm_medium=trainer&amp;utm_campaign=kodex_beta';
    return '<aside class="card public-beta-next"><p>Хотите увереннее решать задачи на Python? На пробном уроке наставник поможет подобрать следующий шаг.</p><a class="btn btn-ghost btn-s" data-beta-trial="' + place + '" href="' + path + '" target="_blank" rel="noopener">Бесплатный пробный урок</a></aside>';
  }
  function bind(root) {
    root.querySelectorAll('[data-beta-trial]').forEach(a => {
      a.addEventListener('click', () => mark(a.dataset.betaTrial === 'final' ? 'trial_final' : 'trial_chapter'));
    });
  }
  return { mark, link, bind };
})();
