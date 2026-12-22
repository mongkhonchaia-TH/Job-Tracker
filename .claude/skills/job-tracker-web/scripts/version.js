// The app version: a short hash of index.html (without its own stamp) and everything in hall/.
//   node version.js            print the version the files should have
//   node version.js --write    write it into <meta name="jt-build"> and version.txt (used by stamp-version.sh)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const STAMP = /<meta name="jt-build" content="([^"]*)"/;
function appVersion(indexPath) {
  const html = fs.readFileSync(indexPath, 'utf8');
  const m = STAMP.exec(html);
  if (!m) throw new Error('index.html has no <meta name="jt-build">');
  const h = crypto.createHash('sha256').update(html.replace(STAMP, '<meta name="jt-build" content=""'));
  const hall = path.join(path.dirname(indexPath), 'hall');
  const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []).sort((a, b) => (a.name < b.name ? -1 : 1))
    .forEach((e) => { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else h.update('\0' + path.relative(hall, f).split(path.sep).join('/') + '\0').update(fs.readFileSync(f)); });
  walk(hall);
  return { stamp: m[1], want: h.digest('hex').slice(0, 12) };
}
module.exports = { appVersion };
if (require.main === module) {
  const index = path.join(__dirname, '../../../../index.html'), { want } = appVersion(index);
  if (process.argv.includes('--write')) {
    fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(STAMP, `<meta name="jt-build" content="${want}"`));
    fs.writeFileSync(path.join(path.dirname(index), 'version.txt'), want + '\n');
  }
  console.log('version ' + want);
}
