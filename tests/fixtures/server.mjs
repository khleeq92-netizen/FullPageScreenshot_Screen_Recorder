// Static + dynamic fixture server for end-to-end tests.
import http from 'node:http';
import zlib from 'node:zlib';

// Band colour for index i – shared with the checks (bandColor in harness).
export function bandColor(i) { return [(i * 37 + 40) % 256, (i * 91 + 20) % 256, (i * 53 + 90) % 256]; }

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function png(w, h, rgb) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function bandsPage(q) {
  const n = Number(q.get('n') || 40); const bh = Number(q.get('bh') || 100);
  const sticky = q.get('sticky'); const fixed = q.get('fixed'); const footer = q.get('footer');
  let bands = '';
  for (let i = 0; i < n; i++) { const [r, g, b] = bandColor(i); bands += `<div class="b" style="background:rgb(${r},${g},${b})">band ${i}</div>`; }
  return `<!doctype html><html><head><title>Bands ${n}</title><style>
    html,body{margin:0;padding:0} .b{height:${bh}px;font:14px monospace;color:#fff;padding-left:${q.get('wide') ? 0 : 8}px;box-sizing:border-box}
    ${q.get('wide') ? `.b{width:${q.get('wide')}px}` : ''}
    .hdr{height:60px;background:#000;color:#fff;font:20px sans-serif;display:flex;align-items:center;padding:0 12px;z-index:10}
    .sticky{position:sticky;top:0} .fixed{position:fixed;top:0;left:0;right:0} .foot{position:fixed;bottom:0;left:0;right:0;height:40px;background:#f0f;z-index:10}
    .fab{position:fixed;right:20px;bottom:60px;width:50px;height:50px;border-radius:50%;background:#0ff;z-index:11}
  </style></head><body>
  ${sticky ? '<div class="hdr sticky" id="hdr">STICKY HEADER</div>' : ''}${fixed ? '<div class="hdr fixed" id="hdr">FIXED HEADER</div>' : ''}
  ${bands}
  ${footer ? '<div class="foot"></div><div class="fab"></div>' : ''}
  </body></html>`;
}

function lazyPage() {
  let imgs = '';
  for (let i = 0; i < 30; i++) imgs += `<div style="height:300px;background:#eee"><img loading="lazy" src="/img/${i}.png" width="600" height="250" style="display:block"></div>`;
  return `<!doctype html><html><head><title>Lazy images</title><style>body{margin:0}</style></head><body>
  <h1 style="margin:0;height:100px">Lazy loading test</h1>${imgs}
  <div id="more"></div>
  <script>
    // IntersectionObserver driven content that appears only after scrolling
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.style.background = 'rgb(10, 200, 30)'; e.target.textContent = 'loaded'; io.unobserve(e.target); } });
    for (let i = 0; i < 5; i++) { const d = document.createElement('div'); d.className = 'late'; d.style.cssText = 'height:200px;background:#ccc'; document.getElementById('more').append(d); io.observe(d); }
  </script></body></html>`;
}

function infinitePage() {
  return `<!doctype html><html><head><title>Infinite</title><style>body{margin:0}.it{height:150px;border-bottom:1px solid #999;font:16px sans-serif}</style></head><body><div id="list"></div>
  <script>let n=0;function add(k){for(let i=0;i<k;i++){const d=document.createElement('div');d.className='it';d.textContent='item '+(n++);d.style.background='hsl('+(n*13%360)+',60%,80%)';list.append(d);}}
  add(30); addEventListener('scroll',()=>{ if (scrollY + innerHeight > document.body.scrollHeight - 800) add(20); });</script></body></html>`;
}

function innerScrollPage() {
  let bands = '';
  for (let i = 0; i < 50; i++) { const [r, g, b] = bandColor(i); bands += `<div style="height:100px;background:rgb(${r},${g},${b});color:#fff">row ${i}</div>`; }
  return `<!doctype html><html><head><title>App layout</title><style>html,body{margin:0;height:100%;overflow:hidden}
  .app{display:grid;grid-template-rows:50px 1fr;height:100%} header{background:#222;color:#fff} main{overflow:auto}</style></head>
  <body><div class="app"><header>App header</header><main id="scroller">${bands}</main></div></body></html>`;
}

function tablePage() {
  let rows = '';
  for (let i = 0; i < 400; i++) rows += `<tr><td>${i}</td><td>Product ${i}</td><td>${(i * 7.31).toFixed(2)}</td><td>${'★'.repeat(i % 5 + 1)}</td></tr>`;
  return `<!doctype html><html><head><title>Table</title><style>table{border-collapse:collapse;width:100%}td{border:1px solid #ccc;padding:6px;font:14px sans-serif}thead th{position:sticky;top:0;background:#333;color:#fff;padding:8px}</style></head><body><h1>Big table</h1><table><thead><tr><th>#</th><th>Name</th><th>Price</th><th>Rating</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}

function articlePage() {
  const p = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer posuere erat a ante venenatis dapibus posuere velit aliquet. Donec ullamcorper nulla non metus auctor fringilla. ';
  let body = '';
  for (let i = 0; i < 60; i++) body += `<h2>Section ${i}</h2><p>${p.repeat(4)}</p>${i % 6 === 0 ? `<img src="/img/${i}.png" width="700" height="300">` : ''}`;
  return `<!doctype html><html><head><title>News article</title><style>body{max-width:760px;margin:0 auto;font:18px/1.6 Georgia,serif;padding:0 16px}nav{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:10px;font:16px sans-serif}</style></head><body><nav>THE DAILY FIXTURE · World · Tech · Sport</nav><h1>Headline of the test article</h1>${body}<footer style="height:200px;background:#222;color:#fff">Footer</footer></body></html>`;
}

function mediaPage() {
  return `<!doctype html><html><head><title>Media test</title><style>body{margin:0;background:#123}canvas{display:block}</style></head><body>
  <canvas id="c" width="1280" height="720" style="width:100vw;height:100vh"></canvas>
  <script>
    const c=document.getElementById('c'),x=c.getContext('2d');let f=0;
    function draw(){f++;x.fillStyle='hsl('+(f%360)+',70%,45%)';x.fillRect(0,0,1280,720);x.fillStyle='#fff';x.font='bold 120px sans-serif';x.fillText('Frame '+f,80,400);requestAnimationFrame(draw);}draw();
    // audible tone for tab-audio tests (starts on first click)
    let ac; addEventListener('click',()=>{ if(ac) return; ac=new AudioContext(); const o=ac.createOscillator(); o.frequency.value=440; o.connect(ac.destination); o.start(); });
  </script></body></html>`;
}

function sensitivePage() {
  const filler = (n) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i}: ordinary text, price $1,299.00 on 2026-11-27, order 12345678, version 1.66.5.</p>`).join('');
  return `<!doctype html><html><head><title>Account details</title><style>body{margin:0;padding:20px;font:18px/1.6 sans-serif;width:900px} .big{font-size:22px}</style></head><body>
  <h1>Account</h1>
  <p class="big">Contact: <span id="email1">alice@example.com</span></p>
  <p class="big">Phone: <span id="phone1">+44 20 7946 0958</span></p>
  <p class="big">Card: <span id="card1">4111 1111 1111 1111</span> (invalid one: 4111 1111 1111 1112)</p>
  <p class="big">IBAN: <span id="iban1">GB82 WEST 1234 5698 7654 32</span></p>
  <p><label>Billing email <input id="input1" value="carol@example.org" style="font-size:18px;width:320px"></label></p>
  ${filler(40)}
  <p class="big">Manager: <span id="email2">bob.smith@corp.example</span></p>
  ${filler(10)}
  </body></html>`;
}

function elementPage() {
  let bands = '';
  for (let i = 0; i < 20; i++) { const [r, g, b] = bandColor(i); bands += `<div style="height:150px;background:rgb(${r},${g},${b})"></div>`; }
  return `<!doctype html><html><head><title>Element page</title><style>body{margin:0;font:16px sans-serif} header{position:fixed;top:0;left:0;right:0;height:60px;background:#000;color:#fff;z-index:5}
  .pad{height:500px;background:#eee} #target{width:600px;margin-left:100px} #card{width:300px;height:200px;margin:40px 0 0 120px;background:rgb(10,120,200)}</style></head><body>
  <header>FIXED HEADER</header><div class="pad"><div id="card"></div></div><div id="target">${bands}</div><div class="pad"></div><div class="pad"></div></body></html>`;
}

function demoPage() {
  // A realistic long page (fictional content) used for the sample screenshot in the overview PDF.
  const trails = [['Ridge Loop', 'Moderate', 12.4, 640, '4 h 30'], ['Lakeside Path', 'Easy', 6.1, 120, '1 h 50'], ['Cedar Falls', 'Moderate', 9.8, 410, '3 h 40'], ['Summit Trail', 'Hard', 15.2, 1180, '7 h 10'], ['Meadow Walk', 'Easy', 4.3, 60, '1 h 20'], ['Eagle Crag', 'Hard', 11.7, 960, '6 h 05'], ['Pine Hollow', 'Easy', 5.6, 140, '1 h 45'], ['Glacier View', 'Moderate', 10.9, 720, '4 h 55']];
  const month = [42, 55, 71, 88, 120, 164, 188, 176, 131, 94, 58, 46];
  const mx = 200;
  const bars = month.map((v, i) => `<rect x="${40 + i * 52}" y="${220 - v}" width="34" height="${v}" rx="4" fill="${i === 6 ? '#e8590c' : '#2f9e44'}"/><text x="${57 + i * 52}" y="240" text-anchor="middle" font-size="12" fill="#495057">${'JFMAMJJASOND'[i]}</text><text x="${57 + i * 52}" y="${214 - v}" text-anchor="middle" font-size="11" fill="#212529">${v}</text>`).join('');
  const scene = (sky1, sky2, m1, m2, sun) => `<svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%;display:block">
    <defs><linearGradient id="s${sun}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky1}"/><stop offset="1" stop-color="${sky2}"/></linearGradient></defs>
    <rect width="1200" height="420" fill="url(#s${sun})"/><circle cx="${sun}" cy="110" r="46" fill="#fff3bf" opacity=".9"/>
    <path d="M0 300 L180 150 L300 240 L470 90 L640 260 L800 140 L980 250 L1200 120 V420 H0Z" fill="${m1}"/>
    <path d="M0 350 L220 240 L420 330 L620 220 L860 330 L1050 250 L1200 300 V420 H0Z" fill="${m2}"/>
    ${Array.from({ length: 40 }, (_, i) => `<path d="M${i * 31 + 8} 420 l10 -46 l10 46z" fill="#1b4332" opacity=".85"/>`).join('')}</svg>`;
  const para = (t) => `<p>${t}</p>`;
  const lorem = 'The trail climbs steadily through mixed forest before opening onto a granite shoulder with views across the valley. Water is available at the halfway hut from May to October; outside those months, carry at least two litres per person. Dogs are welcome on a lead, and the upper section is exposed to wind, so pack a warm layer even in summer.';
  return `<!doctype html><html><head><title>Highland Trails Guide (sample)</title><style>
  body{margin:0;font:17px/1.65 Georgia,serif;color:#212529;background:#fff}
  header{position:sticky;top:0;background:#1b4332;color:#fff;display:flex;gap:24px;align-items:center;padding:12px 32px;font:600 15px system-ui,sans-serif;z-index:3}
  header b{font-size:18px;margin-right:auto}
  .hero{height:420px;position:relative}.hero h1{position:absolute;left:48px;bottom:36px;margin:0;color:#fff;font:700 54px system-ui,sans-serif;text-shadow:0 2px 12px rgba(0,0,0,.35)}
  main{max-width:860px;margin:0 auto;padding:24px 32px}
  h2{font:700 30px system-ui,sans-serif;margin:42px 0 10px;color:#1b4332}
  table{border-collapse:collapse;width:100%;font:15px system-ui,sans-serif}th,td{padding:9px 10px;border-bottom:1px solid #dee2e6;text-align:left}th{background:#f1f3f5}
  .tag{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;color:#fff}.Easy{background:#2f9e44}.Moderate{background:#f08c00}.Hard{background:#c92a2a}
  .note{font:13px system-ui,sans-serif;color:#868e96}
  .photo{height:300px;border-radius:12px;overflow:hidden;margin:18px 0}
  .tips{display:grid;grid-template-columns:1fr 1fr;gap:16px}.tips div{background:#ebfbee;border-left:4px solid #2f9e44;padding:12px 16px;font:15px/1.5 system-ui,sans-serif}
  footer{background:#212529;color:#adb5bd;padding:40px 32px;font:14px system-ui,sans-serif;margin-top:40px}
  </style></head><body>
  <header><b>Highland Trails</b><span>Routes</span><span>Maps</span><span>Weather</span><span>Shop</span></header>
  <div class="hero">${scene('#74c0fc', '#d0ebff', '#40916c', '#2d6a4f', 950)}<h1>Eight classic day hikes</h1></div>
  <main>
  <p class="note">Sample page created for this demo · Updated 7 December 2026 · 12 min read</p>
  ${para(lorem)}${para(lorem)}
  <h2>At a glance</h2>
  <table><thead><tr><th>Trail</th><th>Level</th><th>Distance</th><th>Ascent</th><th>Time</th></tr></thead><tbody>
  ${trails.map((t) => `<tr><td>${t[0]}</td><td><span class="tag ${t[1]}">${t[1]}</span></td><td>${t[2]} km</td><td>${t[3]} m</td><td>${t[4]}</td></tr>`).join('')}
  </tbody></table>
  <p class="note">Times are for a steady pace without long stops. Ascent is the total height climbed.</p>
  <h2>When to go</h2>
  ${para('Visitors per day, monthly average. July is the busiest month; for quiet trails choose May or September.')}
  <svg viewBox="0 0 680 250" style="width:100%;height:auto">${bars}<line x1="30" x2="670" y1="220" y2="220" stroke="#adb5bd"/></svg>
  ${trails.map((t, i) => `<h2>${i + 1}. ${t[0]}</h2><div class="photo">${scene(['#ffd8a8', '#a5d8ff', '#e599f7', '#b2f2bb'][i % 4], '#f8f9fa', ['#5c940d', '#1864ab', '#862e9c', '#2b8a3e'][i % 4], ['#2b8a3e', '#0b7285', '#5f3dc4', '#087f5b'][i % 4], 200 + i * 110)}</div>${para(lorem)}<div class="tips"><div><b>Start:</b> car park ${String.fromCharCode(65 + i)}, grid ${100 + i * 37}/${400 + i * 23}</div><div><b>Best for:</b> ${['families', 'views', 'waterfalls', 'experienced hikers', 'a short walk', 'scrambling', 'shade on hot days', 'photography'][i]}</div></div>`).join('')}
  </main>
  <footer>Highland Trails Guide is a fictional sample page used to demonstrate full-page capture. Small print stays sharp: 13 px text, thin 1 px lines and colour labels.</footer>
  </body></html>`;
}

const pages = { '/bands': bandsPage, '/lazy': lazyPage, '/infinite': infinitePage, '/inner': innerScrollPage, '/table': tablePage, '/article': articlePage, '/media': mediaPage, '/sensitive': sensitivePage, '/element': elementPage, '/demo': demoPage };

export function startServer(port = 0) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/img\/(\d+)\.png$/);
    if (m) {
      const i = Number(m[1]);
      setTimeout(() => { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); res.end(png(60, 25, [200, (i * 40) % 256, 50])); }, 150);
      return;
    }
    const fn = pages[u.pathname];
    if (u.pathname === '/noclip') { // clipboard writes forbidden by policy -> exercises the editor fallback
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'permissions-policy': 'clipboard-write=()' }); res.end(bandsPage(u.searchParams)); return;
    }
    if (fn) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(fn(u.searchParams)); return; }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Short page</title><h1>Short page</h1><p>Fits in one viewport.</p>'); return; }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}
