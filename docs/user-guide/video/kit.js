// Drawn on top of the real page while recording: a hand that points and taps, a ring around the button being explained,
// and small picture cards for things outside the page (LINE, the phone's own questions). Added with addInitScript.
window.GK = window.GK || (() => {
  let host, root, hand, ring, card, target = null, tick = 0; const $ = (s) => root.querySelector(s);
  function mk() {
    if (host && host.isConnected) return; host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none'; document.documentElement.appendChild(host); root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
    *{box-sizing:border-box} .r{position:absolute;border:3.5px solid #FFD23F;border-radius:18px;opacity:0;transition:opacity .22s;box-shadow:0 0 0 5px rgba(255,210,63,.25),0 0 0 2000px rgba(3,7,18,.36)}
    .r.on{opacity:1;animation:p 1.15s ease-in-out infinite} @keyframes p{50%{border-color:#FFE88F}} .r.lite{box-shadow:0 0 0 5px rgba(255,210,63,.25)}
    .h{position:absolute;left:0;top:0;width:58px;height:58px;opacity:0;transition:transform .5s cubic-bezier(.3,.7,.2,1),opacity .25s;filter:drop-shadow(0 5px 9px rgba(0,0,0,.6))} .h.on{opacity:1} .h.now{transition:opacity .25s} .h svg{width:58px;height:58px;transform-origin:18px 8px;transition:transform .13s} .h.dn svg{transform:scale(.84)}
    .w{position:absolute;left:0;top:0;width:64px;height:64px;margin:-32px;border-radius:50%;border:4px solid #FFD23F;opacity:0} .w.go{animation:w .55s ease-out} @keyframes w{0%{opacity:.95;scale:.25}100%{opacity:0;scale:1.35}}
    .c{position:absolute;left:16px;right:16px;top:50%;transform:translateY(-46%) scale(.97);opacity:0;transition:opacity .28s,transform .28s;background:#fff;color:#141B2A;border-radius:22px;padding:16px 18px 18px;font:600 17px/1.55 "IBM Plex Sans Thai",sans-serif;box-shadow:0 0 0 2000px rgba(3,7,18,.62),0 24px 60px rgba(0,0,0,.6)} .c.on{opacity:1;transform:translateY(-50%)}
    .c small{display:block;font:500 12.5px/1.5 "IBM Plex Sans Thai",sans-serif;color:#667085;margin-bottom:8px} .t{position:absolute;left:50%;top:12px;transform:translateX(-50%);opacity:0;transition:opacity .25s;background:#FFD23F;color:#141B2A;border-radius:999px;padding:7px 18px;font:600 16px/1.5 "IBM Plex Sans Thai",sans-serif;white-space:nowrap} .t.on{opacity:1} .c .b{display:flex;gap:8px;margin-top:14px} .c .b span{flex:1;text-align:center;padding:12px 8px;border-radius:14px;background:#EEF2F8;font-size:16px} .c .b.bar{gap:4px} .c .b.bar span{font-size:12.5px;line-height:1.5;padding:9px 2px;white-space:nowrap} .c .b .g{background:#1D5FE0;color:#fff} .c .b .gr{background:#06A64A;color:#fff}
    .c .q{background:#E9F9DE;border-radius:16px 16px 16px 4px;padding:12px 14px;font-weight:500} .c .st{display:flex;gap:14px;align-items:center;padding:11px 12px;border-radius:16px;border:2.5px solid transparent;opacity:.45;transition:all .25s} .c .st+.st{margin-top:6px} .c .st.on{opacity:1;background:#FFF8E0;border-color:#FFC21A} .c .st i{flex:none;width:50px;height:50px;border-radius:14px;background:#EEF4FF;display:grid;place-items:center} .c .st i svg,.c .st i img{width:32px;height:32px} .c .st b{display:block;font-size:17px;line-height:1.45} .c .st u{text-decoration:none;font:500 14px/1.45 "IBM Plex Sans Thai",sans-serif;color:#536079}
    </style><div class="r"></div><div class="t"></div><div class="c"></div><div class="w"></div><div class="h"><svg viewBox="0 0 24 24" fill="#fff" stroke="#0B1220" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.4 2a2 2 0 0 0-2 2v10.2l-1.6-1.5a2 2 0 0 0-2.8 2.8l3.6 3.7C6.1 21 7.8 22 10.6 22h2.4a7.5 7.5 0 0 0 7.5-7.5V11a1.9 1.9 0 0 0-3.700-.6V10a1.9 1.9 0 0 0-3.700-.8V9a1.9 1.9 0 0 0-3.700-.7V4a2 2 0 0 0-2-2z"/></svg></div>`;
    hand = $('.h'); ring = $('.r'); card = $('.c');
    const loop = () => { if (target && target.el && target.el.isConnected) place(target.el.getBoundingClientRect(), target.pad); requestAnimationFrame(loop); }; loop();
  }
  const place = (r, pad) => { const l = Math.max(3, r.left - pad), t = Math.max(3, r.top - pad), R = Math.min(innerWidth - 3, r.right + pad), B = Math.min(innerHeight - 3, r.bottom + pad); Object.assign(ring.style, { left: l + 'px', top: t + 'px', width: R - l + 'px', height: B - t + 'px' }); };
  return {
    spot(el, o = {}) { mk(); target = { el, pad: o.pad ?? 6 }; place(el.getBoundingClientRect(), target.pad); ring.style.borderRadius = (o.radius ?? 18) + 'px'; ring.className = 'r on' + (o.lite ? ' lite' : ''); },
    spotRect(r, o = {}) { mk(); target = null; place({ left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height }, o.pad ?? 6); ring.className = 'r on' + (o.lite ? ' lite' : ''); },
    unspot() { mk(); ring.className = 'r'; target = null; },
    hand(x, y, now) { mk(); if (!hand.classList.contains('on')) { hand.classList.add('now'); hand.style.transform = `translate(${Math.min(innerWidth - 60, x + 70)}px,${Math.min(innerHeight - 40, y + 130)}px)`; hand.getBoundingClientRect(); } hand.classList.toggle('now', !!now); hand.classList.add('on'); hand.style.transform = `translate(${x - 18}px,${y - 7}px)`; },
    press(x, y) { mk(); hand.classList.add('dn'); const w = $('.w'); w.style.left = x + 'px'; w.style.top = y + 'px'; w.classList.remove('go'); w.getBoundingClientRect(); w.classList.add('go'); setTimeout(() => hand.classList.remove('dn'), 190); },
    hold(on) { mk(); hand.classList.toggle('dn', on); },
    unhand() { mk(); hand.classList.remove('on'); },
    card(html) { mk(); card.innerHTML = html; card.getBoundingClientRect(); card.classList.add('on'); },
    step(n) { root.querySelectorAll('.st').forEach((e, i) => e.classList.toggle('on', i === n)); },
    cardRect(sel) { const r = root.querySelector('.c ' + sel).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; },
    tag(s) { mk(); const e = $('.t'); if (s) e.textContent = s; e.classList.toggle('on', !!s); },
    uncard() { mk(); card.classList.remove('on'); },
    clear() { this.unspot(); this.unhand(); this.uncard(); this.tag(''); }, poke() { mk(); host.style.opacity = (tick ^= 1) ? '.999' : '1'; }
  };
})();
