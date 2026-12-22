// Compare how the page looks before and after a change: computed styles of every element,
// on the login screen, the app with jobs and chat, and with each popup open.
// "Before" = index.html + tailwind.css from a git ref (default HEAD); "after" = the working copy.
// Usage: node desktop-diff.js [git-ref] [--width=1280]
// Prints every element/property that changed. Exit code 0 always: you decide whether a change is intended.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMock } = require('./mock');

const repo = path.resolve(__dirname, '../../../..');
const ref = process.argv.slice(2).find(a => !a.startsWith('--')) || 'HEAD';
const width = Number((process.argv.find(a => a.startsWith('--width=')) || '--width=1280').split('=')[1]);
// --ignore=<css selector>: leave out elements the change adds on purpose (elements are matched by position, so one new
// element would otherwise make everything after it look changed)
const ignore = (process.argv.find(a => a.startsWith('--ignore=')) || '').slice(9);
const PROPS = ['display', 'position', 'color', 'background-color', 'background-image', 'font-size', 'font-weight', 'line-height',
  'padding-top', 'padding-left', 'margin-top', 'margin-left', 'border-top-width', 'border-top-color', 'border-radius', 'width',
  'height', 'opacity', 'box-shadow', 'gap', 'flex-direction', 'justify-content', 'align-items', 'text-align', 'overflow-y',
  'z-index', 'backdrop-filter', 'transform', 'visibility', 'grid-template-columns', 'max-width', 'top', 'left', 'white-space'];

// A full copy of the site, so the page's own files (vendor/supabase.js, fonts, icons…) load as they would live.
// "before": the files of the git ref; "after": the working copy (linked, not copied).
function stage(label, ref) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `jt-${label}-`));
  if (ref) {
    execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', repo, 'archive', ref], { maxBuffer: 1 << 30 }) });
  } else {
    for (const f of fs.readdirSync(repo)) if (f !== '.git' && f !== '.claude') fs.symlinkSync(path.join(repo, f), path.join(dir, f));
  }
  return path.join(dir, 'index.html');
}

async function snapshot(indexPath) {
  const mock = createMock({ indexPath });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  await mock.attach(ctx, 'X');
  const page = await ctx.newPage();
  await page.goto(mock.APP_ORIGIN + '/');
  // off-screen job cards get an estimated height (content-visibility); measure real sizes instead
  await page.addStyleTag({ content: '.glass-ticket-card{content-visibility:visible!important}' });
  // let the login intro animations (vendor/motion.js, about 2 s) finish, so both sides are measured at rest
  await page.waitForTimeout(2500);
  const grab = (tag) => page.evaluate(({ PROPS, tag, ignore }) => {
    const out = {};
    // script/style text isn't something anyone sees; a code change would show up as a meaningless "text" line
    [...document.querySelectorAll('body *:not(script):not(style):not(noscript):not(template)')].filter(el => !ignore || !el.matches(ignore)).forEach((el, i) => {
      const cs = getComputedStyle(el);
      // job ids are random; normalise so the same card matches between runs
      // own text (not children's) — when it differs (clock, timers), size changes are content, not style
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ');
      out[`${tag} #${i} <${el.tagName.toLowerCase()}${el.id ? ' id=' + el.id.replace(/job_\d+_[0-9a-f]+/, 'JOB') : ''}>`] = [...PROPS.map(p => cs.getPropertyValue(p)), text, el.textContent.trim()];
    });
    return out;
  }, { PROPS, tag, ignore });
  const res = {};
  Object.assign(res, await grab('login'));
  await page.fill('#loginName', 'ปอน');
  await page.locator('button.jt-go').first().evaluate(el => el.click());
  await page.waitForSelector('#appScreen:not(.hidden)');
  await page.evaluate(() => { for (let i = 0; i < 3; i++) { setJobMode('text'); document.getElementById('jobDetails').value = 'งาน ' + i; isSubmittingJob = false; submitNewJob(); } });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { acceptJob(jobs[0].id); document.getElementById('chatInput').value = 'สวัสดี'; lastChatSentAt = 0; sendChatMessage(); document.getElementById('toastContainer').innerHTML = ''; });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.getElementById('toastContainer').innerHTML = ''; });
  Object.assign(res, await grab('app'));
  for (const m of ['summaryModal', 'settingsModal', 'resetModal', 'editJobModal', 'closeJobModal', 'cancelJobModal', 'lineShareModal', 'lightboxModal', 'persistentAlertModal']) {
    await page.evaluate((m) => { document.querySelectorAll('[id$="Modal"]').forEach(x => x.classList.add('hidden')); document.getElementById(m)?.classList.remove('hidden'); }, m);
    Object.assign(res, await grab(m));
  }
  await browser.close();
  return res;
}

(async () => {
  const before = stage('before', ref);
  const after = stage('after');
  const [a, b] = [await snapshot(before), await snapshot(after)];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const lines = [];
  for (const k of keys) {
    if (!a[k] || !b[k]) { lines.push(`${k}: ${a[k] ? 'removed' : 'added'}`); continue; }
    const n = PROPS.length;
    const textChanged = a[k][n + 1] !== b[k][n + 1];
    // text that differs only in its numbers (clock times, counters, timers) is content, not a design change
    const numbersOnly = (x, y) => x.replace(/\d+/g, '#') === y.replace(/\d+/g, '#');
    const changed = PROPS.map((p, i) => (a[k][i] !== b[k][i] ? `${p}: ${a[k][i]} -> ${b[k][i]}` : null)).filter(Boolean);
    // size changes caused only by different text (times, counters) or tiny rounding are not style changes
    const real = changed.filter(c => {
      if (!/^(width|height|left|top): [\d.]+px -> [\d.]+px$/.test(c)) return true;
      if (textChanged) return false;
      return Math.abs(parseFloat(c.split(': ')[1]) - parseFloat(c.split('-> ')[1])) > 1;
    });
    const liveText = /id=(hzBadge|liveBadge)/.test(k); // live measurements, differ every run
    if (a[k][n] !== b[k][n] && !liveText && !numbersOnly(a[k][n], b[k][n])) real.push(`text: "${a[k][n].slice(0, 40)}" -> "${b[k][n].slice(0, 40)}"`);
    if (real.length) lines.push(`${k}  ${real.join('; ')}`);
  }
  console.log(`Compared ${keys.size} elements at ${width}px wide: ${ref} vs working copy`);
  console.log(lines.length ? `${lines.length} element(s) changed:\n` + lines.slice(0, 60).join('\n') + (lines.length > 60 ? `\n... and ${lines.length - 60} more` : '') : 'No visible style changes.');
})().catch(e => { console.error(e); process.exit(1); });
