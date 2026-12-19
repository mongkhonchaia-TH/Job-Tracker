// Run any test in WebKit (the engine of Safari on iPhone/iPad) instead of Chromium, without changing the test:
//   JT_ENGINE=webkit bash run-tests.sh      (or: node -r ./webkit-shim.js test.js)
// chromium.launch() starts WebKit; options WebKit doesn't have are dropped (Chromium flags, isMobile,
// clipboard permissions). Every launch still goes through the trap proxy in mock.js.
// Service workers are blocked unless a test asks for them: in WebKit, Playwright does not pass a service worker's
// requests through the mock, so they would head for the network, be refused by the trap proxy, and the page then
// stops answering the test. (Chromium tests keep the service worker; test5/test6 cover it there.)
const pw = require('playwright');
if (!pw.chromium.__jtWebkit) {
  pw.chromium.launch = async (opts = {}) => {
    const o = { ...opts };
    delete o.args; delete o.channel; delete o.executablePath; delete o.chromiumSandbox;
    const browser = await pw.webkit.launch(o);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (co = {}) => {
      const c = { ...co };
      delete c.isMobile; // WebKit in Playwright has no "isMobile"; the size, touch and iPhone user agent stay
      if (!c.serviceWorkers) c.serviceWorkers = 'block';
      if (Array.isArray(c.permissions)) c.permissions = c.permissions.filter(p => !/^clipboard-/.test(p));
      const ctx = await newContext(c);
      const grant = ctx.grantPermissions.bind(ctx);
      ctx.grantPermissions = async (perms, po) => {
        const keep = (perms || []).filter(p => !/^clipboard-/.test(p));
        if (keep.length) { try { await grant(keep, po); } catch (e) {} }
      };
      return ctx;
    };
    browser.newPage = async (co = {}) => (await browser.newContext(co)).newPage();
    return browser;
  };
  pw.chromium.__jtWebkit = true;
  console.log('(running in WebKit, the iPhone/iPad Safari engine)');
}
