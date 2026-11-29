// Lijstje bestel-hulp voor AH.be en Delhaize.be.
// __ljAdd(store, wantedId, qty, query) zoekt op de zoekpagina het juiste product, zet het in het mandje
// en meldt of er een promo is die goedkoper uitkomt.
// Keuze: altijd het goedkoopste (per kg/l/stuk) van de passende zoekresultaten. Staat er een merk
// in de naam (bv. nutella), dan komen alleen producten met dat woord in aanmerking.
(function () {
  if (window.__ljAdd) return;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(200); }
    return null;
  }
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const num = s => { const m = String(s || '').replace(/\s/g, '').match(/(\d+)[.,]?(\d*)/); return m ? parseFloat(m[1] + '.' + (m[2] || '0')) : NaN; };
  const txt = (c, sel) => { const e = c.querySelector(sel); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; };
  const eur = v => '€' + v.toFixed(2).replace('.', ',');
  const UNIT = { kg: 'kg', l: 'l', st: 'stuk' };

  // "185 g", "1,5 l", "6 x 1 l", "8 stuks", "per stuk" -> {amt in kg/l/st, base}
  function sizeOf(s) {
    s = norm(s).replace(/(\d),(\d)/g, '$1.$2');
    let mult = 1; const mm = s.match(/(\d+)\s*x\s*/); if (mm) { mult = +mm[1]; s = s.replace(mm[0], ''); }
    const m = s.match(/(\d+(?:\.\d+)?)\s*(kg|gr|g|ml|cl|dl|l|stuks?|st|rollen|tabletten|zakjes|capsules|pads)\b/);
    if (m) {
      const v = +m[1] * mult, u = m[2];
      if (u === 'kg') return { amt: v, base: 'kg' };
      if (u === 'g' || u === 'gr') return { amt: v / 1000, base: 'kg' };
      if (u === 'l') return { amt: v, base: 'l' };
      if (u === 'dl') return { amt: v / 10, base: 'l' };
      if (u === 'cl') return { amt: v / 100, base: 'l' };
      if (u === 'ml') return { amt: v / 1000, base: 'l' };
      return { amt: v, base: 'st' };
    }
    if (/per stuk|^stuk/.test(s)) return { amt: mult, base: 'st' };
    return null;
  }
  // Wat kost het echt als je de promo benut?
  function promoFactor(label) {
    const l = norm(label);
    let m;
    if ((m = l.match(/(\d+)\s*\+\s*(\d+)\s*gratis/))) return { f: +m[1] / (+m[1] + +m[2]), buy: +m[1] + +m[2] };
    if (/2e\s*(halve prijs|aan\s*-?\s*50)/.test(l)) return { f: 0.75, buy: 2 };
    if ((m = l.match(/(\d+)e\s*gratis/))) return { f: (+m[1] - 1) / +m[1], buy: +m[1] };
    if ((m = l.match(/2e\s*(?:aan\s*)?-?\s*(\d+)\s*%/))) return { f: 1 - +m[1] / 200, buy: 2 };
    if ((m = l.match(/-?\s*(\d+)\s*%/))) return { f: 1 - +m[1] / 100, buy: 1 };
    return { f: 1, buy: 1 }; // "voor 1.49": de getoonde prijs is al de promoprijs
  }

  const S = {
    ah: {
      cards: () => [...document.querySelectorAll('[class*="productCard"]')].filter(c => c.querySelector('a[href*="/producten/product/"]')),
      idOf: c => ((c.querySelector('a[href*="/producten/product/"]').getAttribute('href').match(/\/(wi\d+)/) || [])[1]),
      info(c) {
        const lines = c.innerText.split('\n').map(t => t.trim()).filter(Boolean);
        const promo = txt(c, '[class*="promotionLabel"]'), period = txt(c, '[class*="discountPeriod"]');
        const title = lines.find(t => t !== promo && t !== period && !/^combineer/i.test(t) && /[a-z]{2}/i.test(t)) || '';
        const price = num(txt(c, '[class*="currentPrice"]'));
        const was = num(txt(c, '[class*="originalPrice"]'));
        const size = sizeOf(txt(c, '[class*="priceDescription"]') || lines.slice(-2).join(' '));
        return { title, price, was: was > price ? was : null, size, unit: null, promo, period, house: /^(ah|perla)\b/i.test(title), sponsored: /gesponsord/i.test(c.innerText) };
      },
      add: c => c.querySelector('button[aria-label="Verhoog"]'),
      less: c => c.querySelector('button[aria-label="Verminder"]')
    },
    dl: {
      cards: () => [...document.querySelectorAll('[data-testid="product-block-add"],[data-testid="product-block-quantity-increase"]')].map(b => {
        let c = b; while (c && !c.querySelector('a[href*="/p/"]')) c = c.parentElement; return c;
      }).filter((c, i, a) => c && a.indexOf(c) === i),
      idOf: c => ((c.querySelector('a[href*="/p/"]').getAttribute('href').match(/\/p\/([A-Z0-9]+)/) || [])[1]),
      info(c) {
        const brand = txt(c, '[data-testid="product-brand"]'), name = txt(c, '[data-testid="product-name"]');
        const title = ((brand + ' ' + name).trim() || txt(c, '[data-testid="product-block-product-name"]')).replace(/\s*\|\s*/g, ' ');
        const pe = c.querySelector('[data-testid="product-block-price"]');
        const pd = pe ? pe.innerText.replace(/[^\d\n,.]/g, ' ').trim().split(/\s+/).filter(Boolean) : [];
        const price = pd.length >= 2 && !/[.,]/.test(pd[0]) ? parseFloat(pd[0] + '.' + pd[1]) : num(pd.join(''));
        const pu = txt(c, '[data-testid="product-block-price-per-unit"]');
        const um = norm(pu).match(/([\d.,]+)\s*€?\s*\/\s*(kg|l|st|stuk)/);
        const unit = um ? { v: num(um[1]), base: um[2] === 'stuk' ? 'st' : um[2] } : null;
        const nums = pe ? (pe.innerText.match(/\d+[.,]\d{2}/g) || []).map(num) : [];
        const was = nums.length > 1 && Math.max(...nums) > price ? Math.max(...nums) : null;
        return { title, price, was, size: sizeOf(txt(c, '[data-testid="product-block-attributes"]')), unit, promo: txt(c, '[data-testid="tag-promo-label"]'), period: '', house: /^(delhaize|365)\b/i.test(brand || title), sponsored: /gesponsord/i.test(c.innerText) };
      },
      add: c => c.querySelector('[data-testid="product-block-add"]') || c.querySelector('[data-testid="product-block-quantity-increase"]'),
      less: c => c.querySelector('[data-testid="product-block-quantity-decrease"]')
    }
  };

  function enrich(s, c) {
    const i = s.info(c);
    i.id = s.idOf(c); i.card = c;
    if (!i.unit && i.size && i.size.amt > 0 && i.price > 0) i.unit = { v: i.price / i.size.amt, base: i.size.base };
    let pf = promoFactor(i.promo);
    const nv = norm(i.promo).match(/(\d+)\s*voor\s*€?\s*(\d+[.,]?\d*)/);
    if (nv && i.price > 0) pf = { f: Math.min(1, (num(nv[2]) / +nv[1]) / i.price), buy: +nv[1] };
    if (i.was) pf = { f: 1, buy: 1 }; // de getoonde prijs is al de promoprijs
    i.eff = i.unit ? i.unit.v * (i.promo ? pf.f : 1) : NaN;
    i.buy = pf.buy;
    return i;
  }

  function choose(list, wanted, query, qty) {
    const words = norm(query).split(/[^a-z0-9]+/).filter(w => w.length >= 3);
    const pool = list.filter(x => !x.sponsored).slice(0, 16);
    const match = list.filter(x => !x.sponsored && words.every(w => norm(x.title).includes(w)));
    let rel = match.slice(0, 8);
    if (!rel.length) rel = pool.slice(0, 6);
    if (!rel.length) rel = list.slice(0, 1);
    // Alleen producten in de meest voorkomende eenheid (kg, l of stuk): zo valt bij "chips"
    // een worstje per stuk af, en vergelijken we prijzen per kg/l/stuk eerlijk.
    const cnt = {}; for (const x of rel) if (x.unit) cnt[x.unit.base] = (cnt[x.unit.base] || 0) + 1;
    const base = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    if (base) rel = rel.filter(x => x.unit && x.unit.base === base);
    // Goedkoopste per kg/l/stuk. Een promo telt mee als je genoeg neemt om ze te benutten
    // (bv. 2e halve prijs en je neemt er 2).
    const key = x => {
      if (!base) return x.price || Infinity;
      if (!x.unit || x.unit.base !== base) return Infinity;
      return x.promo && (qty || 1) >= x.buy ? x.eff : x.unit.v;
    };
    const best = [...rel].sort((a, b) => key(a) - key(b))[0];
    // Voor de promo-melding kijken we naar álle passende resultaten op de pagina.
    best._promoPool = (match.length ? match : rel).filter(x => !base || (x.unit && x.unit.base === base));
    return best;
  }

  // Alle promo's bij dit product: de 3 voordeligste, met wat ze per kg/l/stuk kosten.
  function promoTip(chosen, all) {
    const pool = (chosen._promoPool || all).filter(x => x !== chosen && x.promo);
    if (!pool.length) return '';
    const base = chosen.unit ? chosen.unit.base : null;
    const ref = chosen.unit ? chosen.unit.v : null;
    const sorted = pool.sort((a, b) => (isNaN(a.eff) ? 1e9 : a.eff) - (isNaN(b.eff) ? 1e9 : b.eff)).slice(0, 3);
    return sorted.map(p => {
      let t = p.title + ': ' + p.promo + (p.period ? ' (' + p.period.toLowerCase() + ')' : '');
      if (p.unit && base && p.unit.base === base && !isNaN(p.eff)) {
        t += ', ' + eur(p.eff) + '/' + UNIT[base] + (p.buy > 1 ? ' bij ' + p.buy + ' stuks' : '');
        if (ref && p.eff < ref * 0.97) t += ' — goedkoper dan wat er nu in je mandje zit (' + eur(ref) + '/' + UNIT[base] + ')';
      } else if (p.price) t += ', ' + eur(p.price);
      return t;
    }).join('\n');
  }

  window.__ljAdd = async function (store, wanted, qty, query) {
    const s = S[store];
    if (!s) return { ok: false, reason: 'winkel' };
    qty = Math.max(1, Math.min(20, qty | 0));
    const cards = await waitFor(() => { const c = s.cards(); return c.length ? c : null; }, 15000);
    if (!cards) return { ok: false, reason: 'niet gevonden' };
    // Wachten tot de site bedienbaar is: te vroege klikken voert ze later alsnog (dubbel) uit.
    await waitFor(() => document.readyState === 'complete', 15000);
    await sleep(1500);
    const list = s.cards().map(c => { try { return enrich(s, c); } catch (e) { return null; } }).filter(Boolean);
    if (!list.length) return { ok: false, reason: 'niet gevonden' };
    let pick = wanted ? list.find(x => x.id === wanted) : null;
    if (wanted && !pick) return { ok: false, reason: 'product niet meer gevonden' };
    if (!pick) pick = choose(list, wanted, query || '', qty);
    const id = pick.id, title = pick.title;
    const tip = promoTip(pick, list);
    const own = pick.promo ? 'In promo: ' + pick.promo + (pick.period ? ' (' + pick.period.toLowerCase() + ')' : '') + '.' : '';
    const qtyIn = c => {
      const i = c.querySelector('input[type=number]');
      if (i && i.value !== '') return +i.value || 0;
      const m = c.innerText.match(/Productaantal\s*(\d+)/i);
      return m ? +m[1] : 0;
    };
    const cur = () => s.cards().find(c => s.idOf(c) === id) || pick.card;
    const start = qtyIn(cur()), target = start + qty;
    for (let tries = 0; qtyIn(cur()) < target && tries < qty + 4; tries++) {
      const before = qtyIn(cur());
      const b = s.add(cur());
      if (!b) { await sleep(600); continue; }
      b.click();
      await waitFor(() => qtyIn(cur()) > before, 4000);
      await sleep(300);
    }
    await sleep(1500);
    for (let t = 0; qtyIn(cur()) > target && t < 10; t++) {
      const before = qtyIn(cur());
      const l = s.less(cur()); if (!l) break;
      l.click(); await waitFor(() => qtyIn(cur()) < before, 4000);
    }
    const got = qtyIn(cur()) - start;
    const info = { id, title, price: pick.price || null, own, tip, house: !!pick.house };
    return got > 0 ? Object.assign({ ok: true, qty: got }, info) : Object.assign({ ok: false, reason: 'niet toegevoegd' }, info);
  };
  const pub = x => ({ id: x.id, title: x.title, price: x.price || null, was: x.was || null, unit: x.unit ? { v: +x.unit.v.toFixed(3), base: x.unit.base } : null,
    promo: x.promo || '', period: x.period || '', eff: isNaN(x.eff) ? null : +x.eff.toFixed(3), buy: x.buy || 1 });
  // Alleen lezen, niets toevoegen. phase 'normal': goedkoopste + passende producten; 'promo': alle passende promo's.
  window.__ljScan = async function (store, query, qty, phase) {
    const s = S[store];
    if (!s) return { ok: false };
    const cards = await waitFor(() => { const c = s.cards(); return c.length ? c : null; }, phase === 'promo' ? 9000 : 15000);
    if (!cards) return { ok: true, items: [], url: location.href };
    await waitFor(() => document.readyState === 'complete', 10000);
    await sleep(800);
    const list = s.cards().map(c => { try { return enrich(s, c); } catch (e) { return null; } }).filter(Boolean);
    const words = norm(query).split(/[^a-z0-9]+/).filter(w => w.length >= 3);
    const match = list.filter(x => !x.sponsored && words.every(w => norm(x.title).includes(w)));
    if (phase === 'promo') {
      const pr = match.filter(x => x.promo).sort((a, b) => (a.eff == null || isNaN(a.eff) ? 1e9 : a.eff) - (b.eff == null || isNaN(b.eff) ? 1e9 : b.eff));
      return { ok: true, url: location.href, items: pr.slice(0, 8).map(pub) };
    }
    if (!list.length) return { ok: true, items: [], url: location.href };
    const best = choose(list, '', query, qty);
    const extra = (best._promoPool || []).filter(x => x.promo && x !== best).slice(0, 8);
    return { ok: true, url: location.href, best: pub(best), items: extra.map(pub) };
  };
  window.__ljTest = { choose, promoTip, promoFactor, sizeOf };
  // Alleen kiezen, niets toevoegen (om te testen).
  window.__ljPick = function (store, wanted, query) {
    const s = S[store];
    const list = s.cards().map(c => enrich(s, c));
    const p = choose(list, wanted, query || '', 1);
    return { title: p.title, price: p.price, unit: p.unit, house: p.house, promo: p.promo, tip: promoTip(p, list) };
  };
})();
