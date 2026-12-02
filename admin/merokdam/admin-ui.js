// Display-only enhancement. Reads existing cache; never fetches or writes data.
(() => {
  const root = document.getElementById('overviewSummary');
  function card(label, value, detail, planned = false) {
    const el = document.createElement('div');
    el.className = 'summary-card' + (planned ? ' planned' : '');
    for (const [tag, text, cls] of [['span', label, 'label'], ['strong', value, ''], ['small', detail, '']]) {
      const child = document.createElement(tag); child.textContent = text; child.className = cls; el.append(child);
    }
    return el;
  }
  function render() {
    const o = cache.overview;
    const n = v => typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('ko-KR') : '—';
    const policy = (key, fallback) => {
      if (!cache.policiesReady) return null;
      const entry = cache.policies.find(p => p.key === key);
      const value = entry ? Number(entry.value) : fallback;
      return Number.isFinite(value) ? value : null;
    };
    const tiers = o?.users?.tiers;
    const priceP = policy('price.purple_month_krw', 9900), priceG = policy('price.gold_month_krw', 19800);
    const revenue = tiers && priceP !== null && priceG !== null ? (tiers.purple ?? 0) * priceP + (tiers.gold ?? 0) * priceG : null;
    const costs = [policy('cost.per_diary_krw', 30), policy('cost.per_image_krw', 80), policy('cost.per_autobio_krw', 200)];
    const cost = o && costs.every(v => v !== null) ? (o.diaries.d30-o.diaries.manual)*costs[0]+o.diaries.with_image*costs[1]+o.autobiographies_30d*costs[2] : null;
    root.replaceChildren(
      card('전체 회원', n(o?.users?.total), o ? '오늘 활성 '+n(o.active.d1)+'명 · 최근 7일 '+n(o.active.d7)+'명' : '기존 통계를 불러오면 표시됩니다.'),
      card('신규 회원 · 오늘', n(o?.users?.new_1d), '최근 7일 '+n(o?.users?.new_7d)+'명'),
      card('작성된 일기 · 오늘', n(o?.diaries?.d1), '최근 7일 '+n(o?.diaries?.d7)+'편'),
      card('가정 월매출', revenue === null ? '—' : '₩'+n(revenue), '등급별 인원 × 월가격. 무료 체험 포함 · 실제 결제 매출 아님'),
      card('추정 AI 비용 · 최근 30일', cost === null ? '—' : '₩'+n(cost), '기존 설정 단가 기준 · 서버 비용 및 실제 청구액 미포함'),
      card('마케팅', '연동 예정', '유입·전환·획득 비용을 연결할 자리입니다.', true)
    );
  }
  function title() {
    const active = document.querySelector('#tabs .tab.on');
    let group = active;
    while (group && !group.classList.contains('nav-group')) group = group.previousElementSibling;
    document.getElementById('pageGroup').textContent = group?.textContent || '운영 메뉴';
    document.getElementById('pageTitle').textContent = active?.childNodes[0]?.textContent || '종합 현황';
    document.querySelectorAll('#tabs .tab').forEach(el => el.setAttribute('aria-current', el.classList.contains('on') ? 'page' : 'false'));
  }
  new MutationObserver(render).observe(document.getElementById('todayStats'), {childList:true,subtree:true});
  document.addEventListener('adminpagechange', title);
  document.addEventListener('policiesloaded', render);
  render(); title();
})();

// All navigation enhancements operate on the canonical links and the original form nodes.
(() => {
  const byId = id => document.getElementById(id);
  const app = byId('app');
  const nav = byId('tabs');
  const opener = byId('menuOpen');
  const closer = byId('menuClose');
  const shade = byId('menuShade');
  const narrow = window.matchMedia('(max-width: 800px)');
  let menuOpen = false;
  function drawer(open, restoreFocus = true) {
    menuOpen = open && narrow.matches;
    document.body.classList.toggle('menu-open', menuOpen);
    opener.setAttribute('aria-expanded', String(menuOpen));
    shade.hidden = !menuOpen;
    for (const node of app.children) {
      if (node !== nav && node !== shade) node.inert = menuOpen;
    }
    document.querySelector('body > header').inert = menuOpen;
    if (menuOpen) {
      nav.setAttribute('role', 'dialog');
      nav.setAttribute('aria-modal', 'true');
      (nav.querySelector('[aria-current="page"]') || closer).focus();
    } else {
      nav.removeAttribute('role');
      nav.removeAttribute('aria-modal');
      if (restoreFocus && narrow.matches) opener.focus();
    }
  }
  opener.addEventListener('click', () => drawer(true));
  closer.addEventListener('click', () => drawer(false));
  shade.addEventListener('click', () => drawer(false));
  nav.addEventListener('click', e => {
    if (menuOpen && e.target.closest('a.tab') && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) drawer(false);
  });
  narrow.addEventListener('change', () => drawer(false, false));
  document.addEventListener('keydown', event => {
    if (!menuOpen) return;
    if (event.key === 'Escape') { event.preventDefault(); drawer(false); }
    if (event.key !== 'Tab') return;
    const links = [closer, ...nav.querySelectorAll('a.tab')];
    if (event.shiftKey && document.activeElement === links[0]) { event.preventDefault(); links.at(-1).focus(); }
    if (!event.shiftKey && document.activeElement === links.at(-1)) { event.preventDefault(); links[0].focus(); }
  });
  byId('workspaceEnv').textContent = new URL(FN).hostname === 'dlqaknfgeaesqnfduwjw.supabase.co'
    ? '서울 · 운영' : '환경 미확인';

  const adNav = document.querySelector('.ad-navigation');
  function adView(view) {
    for (const button of adNav.querySelectorAll('button')) {
      const active = button.dataset.adView === view;
      button.setAttribute('aria-pressed', String(active));
      byId(button.getAttribute('aria-controls')).hidden = !active;
    }
  }
  adNav.addEventListener('click', e => {
    const button = e.target.closest('[data-ad-view]');
    if (button) adView(button.dataset.adView);
  });
  function showLinkedAdFilters() {
    if (window.adminRoute.current() !== 'ads') return;
    const filters = new URLSearchParams(location.search);
    if (['log_hours','filter','limit'].some(key => filters.has(key))) adView('logs');
    else if (filters.has('hours')) adView('performance');
  }
  showLinkedAdFilters();
  window.addEventListener('popstate', () => { if (menuOpen) drawer(false); showLinkedAdFilters(); });

  // Use the measured footer height at large text sizes and with longer failure messages.
  const saveBar = document.querySelector('.placement-savebar');
  if (window.ResizeObserver) new ResizeObserver(() => {
    if (saveBar.offsetHeight) app.style.setProperty('--savebar-height', saveBar.offsetHeight + 'px');
  }).observe(saveBar);

  // Move the original table into a local scrolling region; IDs and event listeners stay intact.
  function enhanceTables(container) {
    for (const table of container.querySelectorAll('table')) {
      let scroll = table.parentElement;
      if (!scroll.classList.contains('table-scroll')) {
        if (!scroll.style.overflowX?.includes('auto')) {
          scroll = document.createElement('div');
          table.before(scroll);
          scroll.append(table);
        }
        scroll.classList.add('table-scroll');
        scroll.tabIndex = 0;
        scroll.setAttribute('role', 'region');
        const heading = scroll.closest('.card')?.querySelector('h2,h3');
        scroll.setAttribute('aria-label', (heading?.firstChild?.textContent.trim() || '자료') + ' 표');
      }
    }
  }
  enhanceTables(app);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches('table') && !node.parentElement?.classList.contains('table-scroll')) {
          if (node.parentElement) enhanceTables(node.parentElement);
        } else if (node.querySelector('table')) enhanceTables(node);
      }
    }
  }).observe(app, {childList: true, subtree: true});

  let helpButton = null;
  const helpText = document.createElement('div');
  helpText.id = 'activeHelp';
  helpText.className = 'help-text';
  helpText.hidden = true;
  document.body.append(helpText);
  function closeHelp() {
    if (!helpButton) return;
    helpButton.setAttribute('aria-expanded', 'false');
    helpButton.removeAttribute('aria-describedby');
    helpText.hidden = true;
    helpButton = null;
  }
  function positionHelp() {
    if (!helpButton) return;
    if (!helpButton.isConnected || !helpButton.getClientRects().length) return closeHelp();
    const box = helpButton.getBoundingClientRect();
    const left = Math.min(Math.max(8, box.left), window.innerWidth - helpText.offsetWidth - 8);
    const top = box.bottom + 8 + helpText.offsetHeight <= window.innerHeight
      ? box.bottom + 8 : Math.max(8, box.top - helpText.offsetHeight - 8);
    helpText.style.left = left + 'px';
    helpText.style.top = top + 'px';
  }
  document.addEventListener('click', event => {
    const target = event.target.closest('button.help');
    if (helpText.contains(event.target)) return;
    const wasOpen = target && target === helpButton;
    closeHelp();
    if (!target || wasOpen) return;
    helpButton = target;
    helpText.textContent = target.dataset.h;
    helpText.hidden = false;
    target.setAttribute('aria-expanded','true');
    target.setAttribute('aria-describedby', helpText.id);
    positionHelp();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeHelp(); });
  document.addEventListener('focusin', e => { if (helpButton && e.target !== helpButton && !helpText.contains(e.target)) closeHelp(); });
  window.addEventListener('resize', positionHelp);
  window.addEventListener('scroll', positionHelp, true);
})();

// Retain whole-row pointer activation alongside the native detail buttons.
document.getElementById('app').addEventListener('click', event => {
  const row = event.target.closest('tr[data-detail-row]');
  if (row && !event.target.closest('button,a,input,label,textarea,select,summary')) row.querySelector('.row-link')?.click();
});

// Long workspaces can jump to existing operations without changing the route or replacing forms.
for (const id of ['usage', 'money', 'diaryprompts', 'jev', 'safety', 'story', 'ops', 'notice']) {
  const page = document.getElementById('t-' + id);
  const jump = document.createElement('div');
  jump.className = 'section-jump';
  const label = document.createElement('label');
  label.textContent = '화면 내 이동';
  const select = document.createElement('select');
  const addOption = (name, value) => {
    const option = document.createElement('option');
    option.textContent = name; option.value = value; select.append(option);
  };
  addOption('항목 선택', '');
  const headings = [...page.querySelectorAll('.card > h3, .card > h2')].filter(h => !h.closest('.hidden:not([id^="t-"])'));
  if (headings.length < 3) continue;
  headings.forEach((h, index) => {
    const text = [...h.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
    if (text) addOption(text, String(index));
  });
  select.addEventListener('change', () => {
    if (select.value === '') return;
    const target = headings[Number(select.value)];
    target.setAttribute('tabindex','-1');
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
    select.selectedIndex = 0;
  });
  label.append(select);
  jump.append(label);
  page.prepend(jump);
}
