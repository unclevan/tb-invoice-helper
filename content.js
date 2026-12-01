(function () {
  const STORAGE_KEY = 'tb_invoice_resume_state';
  const AUTO_FLIP_KEY = 'tb_invoice_auto_flip_enabled';
  let abortFlag = false, isFlipping = false, lastAutoTriggeredAt = 0;

  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;right:20px;bottom:80px;z-index:99999;background:#fff;border:1px solid #ff5000;border-radius:8px;padding:12px 16px;box-shadow:0 4px 12px rgba(0,0,0,0.15);font-size:13px;color:#333;width:286px;line-height:1.5;';
  panel.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
      <span style="font-weight:bold;color:#ff5000;">🧾 发票自动续页助手</span>
      <label style="display:flex;align-items:center;gap:4px;cursor:pointer;font-size:12px;color:#333;user-select:none;">
        <input type="checkbox" id="tb-inv-auto-toggle" style="cursor:pointer;accent-color:#ff5000;">
        <span>自动翻页</span>
      </label>
    </div>
    <div id="tb-inv-status" style="margin-bottom:8px;color:#666;">状态：待命中（点击任意“申请发票”会自动记录位置）</div>
    <div style="display:flex;gap:6px;">
      <button id="tb-inv-resume" style="flex:1;background:#ff5000;color:#fff;border:none;border-radius:4px;padding:5px;cursor:pointer;">自动翻至目标页</button>
      <button id="tb-inv-next1" style="background:#fff3ed;color:#ff5000;border:1px solid #ff5000;border-radius:4px;padding:5px 8px;cursor:pointer;">+1 页</button>
      <button id="tb-inv-clear" style="background:#f5f5f5;color:#666;border:1px solid #ddd;border-radius:4px;padding:5px 8px;cursor:pointer;">停止/清除</button>
    </div>
  `;
  document.body.appendChild(panel);

  const autoToggle = document.getElementById('tb-inv-auto-toggle');
  const statusEl = document.getElementById('tb-inv-status');
  const resumeBtn = document.getElementById('tb-inv-resume');
  const next1Btn = document.getElementById('tb-inv-next1');
  const clearBtn = document.getElementById('tb-inv-clear');

  const isAutoFlipEnabled = () => localStorage.getItem(AUTO_FLIP_KEY) === 'true';
  const setAutoFlipEnabled = (v) => { localStorage.setItem(AUTO_FLIP_KEY, v ? 'true' : 'false'); autoToggle.checked = Boolean(v); };
  const getSavedState = () => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) { return null; } };
  const saveState = (p) => { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...p, updatedAt: Date.now() })); updateStatusUI(); };

  function updateStatusUI(extra = '') {
    const s = getSavedState();
    const mode = isAutoFlipEnabled() ? '自动翻页：开' : '自动翻页：关';
    if (s && (s.targetPage || s.anchorOrderId || s.targetOrderId)) {
      statusEl.innerHTML = `${mode} | 参考：<b>第 ${s.targetPage || '?'} 页</b><br>时间：${s.targetTime || '未知'}<br>锚点单号：${s.anchorOrderId || '无'}<br>原操作单：${s.targetOrderId || '无'}${extra ? `<br><span style="color:#ff5000;">${extra}</span>` : ''}`;
    } else {
      statusEl.innerHTML = `${mode} | 未记录位置${extra ? `<br>${extra}` : ''}`;
    }
  }

  function detectDisplayedPageNum(fallback = 1) {
    const activeEl = Array.from(document.querySelectorAll('.next-pagination-item.next-current,[aria-current="page"]')).find((el) => el.offsetParent !== null && !panel.contains(el));
    if (activeEl) { const n = parseInt((activeEl.innerText ?? '').trim(), 10); if (!Number.isNaN(n) && n >= 1) return n; }
    const nums = Array.from(document.querySelectorAll('button,a,li,span')).filter((el) => {
      if (!el.offsetParent || panel.contains(el)) return false;
      const t = (el.innerText ?? '').trim();
      const cls = ((el.className ?? '') + ' ' + (el.parentElement?.className ?? '')).toLowerCase();
      return /^\d+$/.test(t) && (cls.includes('pagination') || cls.includes('current') || cls.includes('active'));
    });
    const cur = nums.find((el) => { const cls = ((el.className ?? '') + ' ' + (el.parentElement?.className ?? '')).toLowerCase(); return cls.includes('current') || cls.includes('active') || el.getAttribute('aria-current') === 'page'; });
    if (cur) { const n = parseInt((cur.innerText ?? '').trim(), 10); if (!Number.isNaN(n) && n >= 1) return n; }
    return fallback;
  }

  function getOrderCards() {
    return Array.from(document.querySelectorAll('div,tr,li')).filter((el) => {
      if (!el.offsetParent || panel.contains(el)) return false;
      const txt = el.innerText ?? '';
      if (txt.length < 30 || txt.length > 1500) return false;
      const hasSig = txt.includes('申请发票') || txt.includes('已申请') || txt.includes('订单时间');
      return hasSig && Array.from(txt.matchAll(/\b\d{15,22}\b/g)).length === 1;
    });
  }

  function findOrderContainer(el) {
    let cur = el;
    for (let i = 0; i < 12 && cur && cur !== document.body; i++) {
      const txt = cur.innerText ?? '';
      if (Array.from(txt.matchAll(/\b\d{15,22}\b/g)).length === 1 && /\d{4}-\d{2}-\d{2}/.test(txt) && txt.length < 1500) return cur;
      cur = cur.parentElement;
    }
    return el.parentElement;
  }

  function findAnchorOrderId(currentId) {
    const ids = Array.from(new Set(getOrderCards().map((c) => ((c.innerText ?? '').match(/\b(\d{15,22})\b/) || [])[1]).filter(Boolean)));
    const idx = ids.indexOf(currentId);
    return idx > 0 ? ids[idx - 1] : '';
  }

  document.addEventListener('click', (e) => {
    const clicked = e.target;
    if (!clicked || panel.contains(clicked)) return;
    let btnEl = clicked, matched = false;
    for (let i = 0; i < 4 && btnEl; i++) {
      const t = (btnEl.innerText ?? '').trim();
      if (t === '申请发票' || (t.includes('申请发票') && t.length <= 10)) { matched = true; break; }
      btnEl = btnEl.parentElement;
    }
    if (!matched) return;
    const blockText = (findOrderContainer(btnEl)?.innerText) ?? '';
    const orderMatch = blockText.match(/\b(\d{15,22})\b/);
    const timeMatch = blockText.match(/(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}:\d{2})?)/);
    const targetOrderId = orderMatch ? orderMatch[1] : '';
    const targetTime = timeMatch ? timeMatch[1] : '';
    const anchorOrderId = targetOrderId ? findAnchorOrderId(targetOrderId) : '';
    const targetPage = detectDisplayedPageNum(1);
    if (targetOrderId || targetTime || targetPage) saveState({ targetPage, targetOrderId, anchorOrderId, targetTime });
  }, true);

  function getListSignature() {
    const ids = getOrderCards().map((c) => ((c.innerText ?? '').match(/\b\d{15,22}\b/) || [])[1]).filter(Boolean);
    if (ids.length > 0) return ids.slice(0, 8).join(',');
    const bodyText = document.body.innerText ?? '';
    return Array.from(bodyText.matchAll(/\b\d{15,22}\b/g)).map((m) => m[0]).slice(0, 8).join(',') || bodyText.slice(0, 300);
  }

  function findNextPageButton() {
    const fusion = Array.from(document.querySelectorAll('button.next-next,.next-pagination-item.next-next')).find((el) => el.offsetParent !== null && !panel.contains(el));
    if (fusion) return fusion.tagName === 'BUTTON' ? fusion : fusion.querySelector('button') || fusion;
    const leaf = Array.from(document.querySelectorAll('button,a,li,span,div')).find((el) => {
      if (!el.offsetParent || panel.contains(el)) return false;
      const t = (el.innerText ?? '').trim();
      return t === '下一页' || (t.includes('下一页') && t.length <= 8);
    });
    return leaf ? (leaf.closest('button,a,li') || leaf) : null;
  }

  function isButtonTrulyDisabled(btn) {
    if (!btn) return true;
    const cls = ((btn.className ?? '') + ' ' + (btn.parentElement?.className ?? '')).toLowerCase();
    return cls.includes('disabled') || btn.getAttribute('aria-disabled') === 'true' || btn.hasAttribute('disabled');
  }

  function triggerRealClick(el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (typeof el.focus === 'function') el.focus();
    if (typeof el.click === 'function') el.click();
  }

  // 仅在已经到达目标页码或更后页码时才允许匹配单号，避免在第 1 页误命中
  function findOrderCardMatch(state, simulatedPage, goalPage) {
    if (simulatedPage < goalPage) return null;
    for (const card of getOrderCards()) {
      const txt = card.innerText ?? '';
      if (state.anchorOrderId && txt.includes(state.anchorOrderId)) return { type: 'anchor', value: state.anchorOrderId, card };
      if (state.targetOrderId && txt.includes(state.targetOrderId)) return { type: 'target', value: state.targetOrderId, card };
    }
    return null;
  }

  function highlightCard(card) {
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.style.outline = '3px solid #ff5000';
    card.style.backgroundColor = '#fff7f3';
  }

  // 等待列表渲染稳定后再返回
  async function waitForListReady() {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (getOrderCards().length > 0 && findNextPageButton()) return true;
    }
    return getOrderCards().length > 0;
  }

  async function flipOnePage() {
    const beforeSig = getListSignature();
    let nextBtn = findNextPageButton();
    for (let i = 0; i < 4 && !nextBtn; i++) { await new Promise((r) => setTimeout(r, 500)); nextBtn = findNextPageButton(); }
    if (!nextBtn) return { ok: false, reason: 'no_button' };
    triggerRealClick(nextBtn);
    for (let w = 0; w < 16; w++) {
      await new Promise((r) => setTimeout(r, 500));
      if (abortFlag) return { ok: false, reason: 'aborted' };
      const afterSig = getListSignature();
      if (afterSig && afterSig !== beforeSig) { await new Promise((r) => setTimeout(r, 600)); return { ok: true }; }
    }
    return { ok: false, reason: isButtonTrulyDisabled(findNextPageButton()) ? 'reached_end' : 'no_change' };
  }

  async function autoScrollToTarget() {
    if (isFlipping) return;
    abortFlag = false;
    const state = getSavedState();
    if (!state || (!state.targetPage && !state.anchorOrderId && !state.targetOrderId)) { updateStatusUI('暂无记录位置'); return; }

    await waitForListReady();

    const goalPage = Math.max(1, parseInt(state.targetPage, 10) || 1);
    let simulatedPage = detectDisplayedPageNum(1);
    isFlipping = true;
    resumeBtn.disabled = true;
    resumeBtn.textContent = '翻页中...';
    let retryNoChange = 0;

    try {
      for (let step = 0; step < 100; step++) {
        if (abortFlag) { updateStatusUI('已手动停止翻页'); break; }

        if (simulatedPage >= goalPage) {
          const cardMatch = findOrderCardMatch(state, simulatedPage, goalPage);
          if (cardMatch) {
            highlightCard(cardMatch.card);
            statusEl.innerHTML = `<span style="color:#00a854;font-weight:bold;">✅ 已翻到约第 ${simulatedPage} 页并找到锚点！</span><br>单号：${cardMatch.value}`;
          } else {
            statusEl.innerHTML = `<span style="color:#00a854;font-weight:bold;">✅ 已翻到参考页码（约第 ${simulatedPage} 页）</span><br>请在附近继续查找`;
          }
          return;
        }

        statusEl.innerHTML = `正在向后翻页：约第 ${simulatedPage} 页 → 参考第 ${goalPage} 页<br>锚点单号：${state.anchorOrderId || '无'}`;
        const res = await flipOnePage();
        if (res.ok) { retryNoChange = 0; simulatedPage = detectDisplayedPageNum(simulatedPage + 1); continue; }
        if (res.reason === 'aborted') { updateStatusUI('已手动停止翻页'); break; }
        if (res.reason === 'reached_end') { statusEl.innerHTML = `已到达列表末页（约第 ${simulatedPage} 页）<br>原参考页码：第 ${goalPage} 页`; break; }
        retryNoChange += 1;
        if (retryNoChange < 3) { statusEl.innerHTML = `第 ${simulatedPage} 页加载稍慢，正在重试（${retryNoChange}/3）...`; await new Promise((r) => setTimeout(r, 1000)); continue; }
        statusEl.innerHTML = `⚠️ 连续多次未检测到列表变化，已暂停（约第 ${simulatedPage} 页）`;
        break;
      }
    } finally {
      isFlipping = false;
      resumeBtn.disabled = false;
      resumeBtn.textContent = '自动翻至目标页';
    }
  }

  let prevPageNum = detectDisplayedPageNum(1);
  function checkAndTriggerOnPageResetToFirst() {
    if (!isAutoFlipEnabled() || isFlipping) return;
    const currentPage = detectDisplayedPageNum(1);
    const state = getSavedState();
    const hasTask = Boolean(state && (state.targetPage || state.anchorOrderId || state.targetOrderId));
    const isFreshTask = state && Date.now() - state.updatedAt < 15 * 60 * 1000;
    const targetGoal = state ? Math.max(1, parseInt(state.targetPage, 10) || 1) : 1;
    const now = Date.now();
    // 只有当前处于第 1 页、目标页大于 1 且订单列表已渲染出来时才触发自动续翻
    if (currentPage === 1 && targetGoal > 1 && prevPageNum > 1 && hasTask && isFreshTask && getOrderCards().length > 0 && now - lastAutoTriggeredAt > 5000) {
      lastAutoTriggeredAt = now;
      setTimeout(() => { if (isAutoFlipEnabled() && !isFlipping && detectDisplayedPageNum(1) === 1 && getOrderCards().length > 0) autoScrollToTarget(); }, 1800);
    }
    prevPageNum = currentPage;
  }

  autoToggle.addEventListener('change', (e) => {
    setAutoFlipEnabled(e.target.checked);
    updateStatusUI(e.target.checked ? '已开启自动续翻' : '已关闭自动续翻');
    if (e.target.checked && detectDisplayedPageNum(1) === 1) {
      const state = getSavedState();
      if (state && (state.targetPage > 1 || state.anchorOrderId || state.targetOrderId)) autoScrollToTarget();
    }
  });
  resumeBtn.addEventListener('click', autoScrollToTarget);
  next1Btn.addEventListener('click', async () => { abortFlag = false; next1Btn.disabled = true; const res = await flipOnePage(); next1Btn.disabled = false; updateStatusUI(res.ok ? '已向后翻 1 页' : '翻页未变化或已到末页'); });
  clearBtn.addEventListener('click', () => { abortFlag = true; localStorage.removeItem(STORAGE_KEY); updateStatusUI('已清除记录'); });

  setAutoFlipEnabled(isAutoFlipEnabled());
  updateStatusUI();
  setInterval(checkAndTriggerOnPageResetToFirst, 1200);

  const initialState = getSavedState();
  if (isAutoFlipEnabled() && initialState && (initialState.targetPage || initialState.anchorOrderId || initialState.targetOrderId) && Date.now() - initialState.updatedAt < 15 * 60 * 1000 && detectDisplayedPageNum(1) === 1) {
    lastAutoTriggeredAt = Date.now();
    setTimeout(() => { if (isAutoFlipEnabled() && !isFlipping) autoScrollToTarget(); }, 2200);
  }
})();