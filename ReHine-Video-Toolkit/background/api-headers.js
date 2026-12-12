// RE:HINE - header untuk API statistik (tikwm.com).
// Menyamakan Referer/Origin request ekstensi dengan request dari situsnya sendiri.
// Header disamakan dengan request dari situsnya (Chrome 137 Android): referer, user-agent, sec-ch-ua*.
(function (g) {
  'use strict';
  const RULE_ID = 9002;
  const SITE = 'https://cutefish.my.id';

  // tikwm dipanggil dari situs lain (cross-site). RULE_ID (aturan cutefish versi lama) hanya dibersihkan.
  const TARGETS = [
    { id: RULE_ID + 1, domain: 'tikwm.com', site: 'cross-site' }
  ];

  function buildRule(t, withOrigin) {
    const headers = [
      { header: 'referer', operation: 'set', value: SITE + '/' },
      { header: 'user-agent', operation: 'set', value: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36' },
      { header: 'sec-ch-ua', operation: 'set', value: '"Chromium";v="137", "Not/A)Brand";v="24"' },
      { header: 'sec-ch-ua-mobile', operation: 'set', value: '?1' },
      { header: 'sec-ch-ua-platform', operation: 'set', value: '"Android"' },
      { header: 'sec-fetch-site', operation: 'set', value: t.site },
      { header: 'sec-fetch-mode', operation: 'set', value: 'cors' },
      { header: 'sec-fetch-dest', operation: 'set', value: 'empty' }
    ];
    if (withOrigin) headers.push({ header: 'origin', operation: 'set', value: SITE });
    return {
      id: t.id,
      priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: headers },
      condition: { requestDomains: [t.domain], resourceTypes: ['xmlhttprequest'] }
    };
  }

  async function ensure() {
    const dnr = g.chrome && chrome.declarativeNetRequest;
    if (!dnr || !dnr.updateDynamicRules) return false;
    const ids = [RULE_ID].concat(TARGETS.map((t) => t.id));
    const attempts = [
      () => TARGETS.map((t) => buildRule(t, true)),
      () => TARGETS.map((t) => { const r = buildRule(t, true); r.action.requestHeaders = r.action.requestHeaders.filter((h) => !/^sec-fetch/.test(h.header)); return r; }),
      () => TARGETS.map((t) => buildRule(t, false))
    ];
    for (const mk of attempts) {
      try { await dnr.updateDynamicRules({ removeRuleIds: ids, addRules: mk() }); return true; }
      catch (e) { console.warn('[RE:HINE] api header rule gagal, coba variasi lain:', e && e.message); }
    }
    return false;
  }

  g.RehineApiHeaders = { ensure };
})(typeof self !== 'undefined' ? self : this);
