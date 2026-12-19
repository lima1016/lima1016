import { readFileSync, writeFileSync } from 'node:fs';
import Parser from 'rss-parser';

/* =========================================================
 *  RPG 게임 화면 스타일 GitHub 프로필
 *  - 매시간 GitHub Actions 가 실행 → game.svg + README.md 재생성
 *  - 레벨(LV) = 실경력 연차, EXP = 이번 연차에서 지난 개월 수
 *  - QUEST LOG = tistory RSS 최근 글
 *  - 애니메이션은 SVG 안의 CSS @keyframes (README <img> 에서도 동작)
 *  - 폰트는 assets/fonts 의 woff2 를 base64 로 SVG 에 내장
 *    (<img> 로 넣은 SVG 는 외부 폰트를 불러오지 못하기 때문)
 * ========================================================= */

// 실제 시작은 2020.03 이지만 공백기를 제외한 "실경력" 기준 시작점.
const CAREER_START = { year: 2020, month: 12 };
const BLOG_URL = 'https://lima1016.tistory.com';
const RSS_URL = `${BLOG_URL}/rss`;
const POST_COUNT = 5;

// GitHub dark palette
const C = {
  bg: '#0d1117', bar: '#161b22', line: '#21262d', border: '#30363d',
  fg: '#e6edf3', muted: '#7d8590',
  red: '#ff7b72', orange: '#ffa657', yellow: '#e3b341', green: '#3fb950',
  blue: '#58a6ff', purple: '#d2a8ff', cyan: '#56d4dd',
};

// 이름 위에 3초마다 번갈아 표시되는 칭호
const TITLES = ['〈이벤트 드리븐 소환사〉', '〈EDR 출신 보안 기사〉', '〈MSA 쪼개기 장인〉'];

const STACK = [
  { key: 'language',  color: C.red,    items: ['Java', 'Python'] },
  { key: 'framework', color: C.green,  items: ['Spring Boot', 'Spring Cloud', 'MyBatis'] },
  { key: 'messaging', color: C.yellow, items: ['Kafka', 'RSocket'] },
  { key: 'database',  color: C.blue,   items: ['PostgreSQL', 'Redis', 'MongoDB', 'OpenSearch'] },
  { key: 'devops',    color: C.purple, items: ['Docker', 'GitLab CI/CD', 'Jenkins', 'Nginx'] },
  { key: 'tools',     color: C.orange, items: ['IntelliJ', 'Postman', 'Jira'] },
];

// 위가 최신. current: true 는 "진행 중", 나머지는 CLEAR
const STAGES = [
  { at: 'GIT',      role: 'Backend Engineer',  current: true },
  { at: 'AhnLab',   role: 'EDR Backend' },
  { at: 'Gaeasoft', role: 'Backend Developer' },
];

const QUESTS = [
  { name: 'cosmos',      status: 'Up',       desc: 'NASA data platform · MSA' },
  { name: 'bull-talk',   status: 'Up',       desc: 'Real-time stock chat' },
  { name: 'eat-burn',    status: 'Up',       desc: 'Food vision + LLM' },
  { name: 'study_alone', status: 'Learning', desc: 'Always studying' },
];

// 하단 전투: 3초마다 한 마리씩, 9초에 세 마리
const MONSTERS = [
  { name: 'NPE BUG',    color: C.red,    dark: '#b8453d',
    msg: [['NPE BUG 등장! LIMA의 ', C.fg], ['Optional', C.yellow], [' 베기! 효과는 굉장했다!', C.fg]] },
  { name: 'KAFKA LAG',  color: C.orange, dark: '#b5652a',
    msg: [['KAFKA LAG 등장! ', C.fg], ['컨슈머 스케일 아웃!', C.yellow], [' 랙이 사라졌다!', C.fg]] },
  { name: 'OOM KILLER', color: C.purple, dark: '#8957e5',
    msg: [['OOM KILLER 등장! ', C.fg], ['힙 덤프', C.yellow], [' 분석! 레벨이 올랐다!', C.fg]] },
];

/* ---------- 픽셀 스프라이트 ---------- */

const HERO = [
  '....hhhhhh....',
  '...hhhhhhhh...',
  '..hhhhhhhhhh..',
  '..hhssssssh...',
  '..hseessees...',
  '..hssssssss...',
  '...sssrrsss...',
  '....ssssss....',
  '...PppppppP...',
  '..PppwppwppP..',
  '..sPpppppppPs.',
  '..s.dddddd..s.',
  '....bbbbbb....',
  '....bb..bb....',
  '....kk..kk....',
];
const HERO_PAL = { k: C.bg, h: '#3b2a20', s: '#f2c9a0', e: C.bg, p: C.purple, P: '#9a6fd6', w: C.fg, d: C.border, b: C.blue, r: C.red };

const BUG = [
  '..m......m..',
  '...m....m...',
  '....MMMM....',
  '...MmmmmM...',
  '.m.MwkmwkM.m',
  '..mMmmmmmMm.',
  '.m.MMmmMMM.m',
  '..mMmmmmmMm.',
  '.m.MMMMMMM.m',
  '....M..M....',
];

// 같은 색이 가로로 이어지면 rect 하나로 합쳐서 파일 크기를 줄인다.
function sprite(rows, pal) {
  const out = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      let n = 1;
      while (row[x + n] === c) n++;
      if (c !== '.') out.push(`<rect x="${x}" y="${y}" width="${n}" height="1" fill="${pal[c]}"/>`);
      x += n;
    }
  });
  return out.join('');
}

/* ---------- helpers ---------- */

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// RSS 제목에 &amp; 같은 엔티티가 그대로 들어오는 경우가 있어 먼저 풀어 준다.
const unescapeHtml = (s) => String(s)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

const truncate = (s, n) => ([...s].length > n ? [...s].slice(0, n - 1).join('') + '…' : s);

const kstNow = (now = new Date()) => new Date(now.getTime() + 9 * 3600 * 1000);

function career(now = new Date()) {
  const kst = kstNow(now);
  const months = (kst.getUTCFullYear() - CAREER_START.year) * 12 + (kst.getUTCMonth() + 1 - CAREER_START.month);
  return { level: Math.floor(months / 12), rest: months % 12 };
}

function fmtDate(d) {
  const kst = kstNow(new Date(d));
  return `${String(kst.getUTCMonth() + 1).padStart(2, '0')}.${String(kst.getUTCDate()).padStart(2, '0')}`;
}

/* ---------- 폰트 & 글자 폭 ---------- */

const fontB64 = (f) => readFileSync(new URL(`./assets/fonts/${f}`, import.meta.url)).toString('base64');
const KR = `'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif`;

// Press Start 2P 는 글자당 1em, VT323 은 0.4em (헤드리스 크롬으로 측정).
// 한글은 대체 폰트로 그려지므로 1em 으로 넉넉하게 잡는다.
const isWide = (ch) => /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch);
const textW = (s, size, em) => [...s].reduce((w, ch) => w + size * (isWide(ch) ? 1 : em), 0);
const vtW = (s, size) => textW(s, size, 0.4);

// 항목을 " · " 로 이어 붙이다가 폭을 넘으면 줄바꿈
function wrapItems(items, size, maxW) {
  const lines = [];
  let cur = '';
  for (const it of items) {
    const next = cur ? `${cur} · ${it}` : it;
    if (cur && vtW(next, size) > maxW) { lines.push(cur); cur = it; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

/* ---------- SVG builder ---------- */

const W = 860, PAD = 28, GAP = 28;

// VT323 은 글자가 작게 보여서, 섞여 있는 한글은 크기를 줄여야 높이가 맞는다.
const KR_SCALE = 0.8;
const fitKr = (s, size) => esc(s).replace(/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]+(?:\s+[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]+)*/g,
  (m) => `<tspan font-size="${Math.round(size * KR_SCALE)}">${m}</tspan>`);

// segs = [[text, color], ...] 또는 문자열
function text(x, y, cls, size, fill, segs, attrs = '') {
  const fmt = cls.split(' ')[0] === 'v' ? (t) => fitKr(t, size) : esc;
  const body = typeof segs === 'string'
    ? fmt(segs)
    : segs.map(([t, c]) => `<tspan fill="${c}">${fmt(t)}</tspan>`).join('');
  return `<text x="${x}" y="${y}" class="${cls}" font-size="${size}" fill="${fill}"${attrs ? ' ' + attrs : ''}>${body}</text>`;
}

// RPG 창: 밝은 테두리 + 바깥 회색 링
const win = (x, y, w, h) =>
  `<rect x="${x - 4.5}" y="${y - 4.5}" width="${w + 9}" height="${h + 9}" rx="6" fill="none" stroke="${C.border}" stroke-width="3"/>` +
  `<rect x="${x + 1.5}" y="${y + 1.5}" width="${w - 3}" height="${h - 3}" rx="4" fill="${C.bar}" stroke="${C.fg}" stroke-width="3"/>`;

// 게이지 바. frac: 0~1, cls: 안쪽 막대에 붙일 애니메이션 class
const gauge = (x, y, w, h, color, frac, cls) =>
  `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" fill="${C.bg}" stroke="${C.border}" stroke-width="2"/>` +
  `<rect x="${x + 2}" y="${y + 2}" width="${((w - 4) * frac).toFixed(1)}" height="${h - 4}" fill="${color}" class="${cls}"/>`;

const CYC = ['cyc', 'cyc d2', 'cyc d3'];

function buildSvg(posts, now = new Date()) {
  const { level, rest } = career(now);
  const levelUp = rest === 0;
  const out = [];
  const push = (s) => out.push(s);

  // ---- 상단 바
  push(text(PAD, 40, 'p', 11, C.muted, 'SAVE 01 · lima@github'));
  push(text(W - PAD, 40, 'p', 11, C.yellow, `PLAY TIME ${level}y ${rest}m`, 'text-anchor="end"'));

  // ---- 캐릭터 창
  const hy = 62, hh = 240;
  push(win(PAD, hy, W - PAD * 2, hh));
  const ay = hy + (hh - 150) / 2;
  push(`<rect x="51" y="${ay + 1}" width="148" height="148" fill="${C.bg}" stroke="${C.border}" stroke-width="2"/>`);
  push(`<g class="bob"><g transform="translate(69 ${ay + 15}) scale(8)">${sprite(HERO, HERO_PAL)}</g></g>`);

  const cx = 226;
  TITLES.forEach((t, i) => push(text(cx, hy + 38, `k ${CYC[i]}`, 15, C.orange, t)));
  push(text(cx, hy + 76, 'p', 30, C.purple, 'LIMA', 'letter-spacing="2"'));
  const lvX = cx + 4 * 32 + 14;
  push(text(lvX, hy + 76, 'p', 14, C.yellow, `LV.${level}`));
  if (levelUp) push(text(lvX + textW(`LV.${level}`, 14, 1) + 14, hy + 76, 'p blink', 10, C.green, 'LEVEL UP!'));
  push(text(cx, hy + 108, 'v', 24, C.fg, [['직업: ', C.fg], ['Backend Knight', C.cyan], [' · 길드 ', C.fg], ['GIT', C.orange]]));
  push(text(cx, hy + 136, 'v', 21, C.fg, [['수련장 ', C.yellow], ['Georgia Tech ', C.fg], ['(수련 중)', C.green]]));

  const bars = [
    ['HP', C.green, 0.92, '커피 충전 92%'],
    ['MP', C.blue, 0.78, '집중력 78%'],
    ['EXP', C.yellow, Math.max(0.04, rest / 12), `${rest} / 12 개월`],
  ];
  bars.forEach(([label, color, frac, cap], i) => {
    const my = hy + 162 + i * 26;
    push(text(cx, my + 5, 'p', 10, color, label));
    push(gauge(278, my - 7, 400, 14, color, frac, 'bar'));
    push(text(690, my + 6, 'v', 20, C.muted, cap));
  });

  // ---- SKILLS | STAGES + ACTIVE QUESTS
  const gy = hy + hh + GAP;
  const cw = (W - PAD * 2 - GAP) / 2;
  const lx = PAD, rx = PAD + cw + GAP;
  const grid = [];

  let ly = gy + 34;
  grid.push(text(lx + 18, ly, 'p', 12, C.yellow, '▶ SKILLS'));
  ly += 12;
  const valX = lx + 18 + 92;
  STACK.forEach(({ key, color, items }) => {
    ly += 24;
    grid.push(text(lx + 18, ly, 'v', 20, color, key));
    wrapItems(items, 20, lx + cw - 18 - valX).forEach((l, i) => {
      if (i) ly += 20;
      grid.push(text(valX, ly, 'v', 20, C.fg, l));
    });
  });

  let ry = gy + 34;
  grid.push(text(rx + 18, ry, 'p', 12, C.yellow, '▶ STAGES'));
  ry += 6;
  STAGES.forEach(({ at, role, current }, i) => {
    ry += 28;
    const n = STAGES.length - i;
    grid.push(current
      ? text(rx + 18, ry, 'p blink', 10, C.green, '▶')
      : text(rx + 16, ry, 'v', 21, C.yellow, '★'));
    grid.push(text(rx + 40, ry, 'v', 21, C.fg, `STAGE ${n} · ${at}`));
    grid.push(text(rx + cw - 18, ry, 'v', 21, current ? C.green : C.yellow, current ? '진행 중' : 'CLEAR', 'text-anchor="end"'));
    ry += 20;
    grid.push(text(rx + 40, ry, 'v', 20, C.muted, role));
  });
  ry += 40;
  grid.push(text(rx + 18, ry, 'p', 12, C.yellow, '▶ ACTIVE QUESTS'));
  ry += 4;
  QUESTS.forEach(({ name, status, desc }) => {
    ry += 26;
    const up = status === 'Up';
    grid.push(text(rx + 18, ry, 'v', 20, up ? C.green : C.yellow, up ? '●' : '◐'));
    grid.push(text(rx + 40, ry, 'v', 20, C.blue, name));
    grid.push(text(rx + 40 + 110, ry, 'v', 20, C.fg, desc));
  });

  const gh = Math.max(ly, ry) - gy + 22;
  push(win(lx, gy, cw, gh));
  push(win(rx, gy, cw, gh));
  out.push(...grid);

  // ---- QUEST LOG (블로그)
  const qy = gy + gh + GAP;
  const qh = 66 + (posts.length - 1) * 28 + 22;
  push(win(PAD, qy, W - PAD * 2, qh));
  push(text(PAD + 18, qy + 34, 'p', 12, C.yellow, '▶ QUEST LOG'));
  push(text(W - PAD - 18, qy + 34, 'v', 18, C.muted, '블로그 새 글 = 새 퀘스트 (매시간 갱신)', 'text-anchor="end"'));
  posts.forEach(({ date, title }, i) => {
    const y = qy + 66 + i * 28;
    push(text(PAD + 18, y, 'v', 20, C.green, '✔'));
    push(text(PAD + 42, y, 'v', 20, C.muted, date));
    push(text(PAD + 96, y, 'k', 15, C.fg, truncate(title, 38)));
    push(text(W - PAD - 18, y, 'v', 20, C.yellow, `+${i < 2 ? 120 : 80} EXP`, 'text-anchor="end"'));
  });

  // ---- 전투 장면 (9초 루프)
  const by = qy + qh + GAP;
  const stripH = 190, bh = stripH + 58;
  push(win(PAD, by, W - PAD * 2, bh));
  const sx = PAD + 3, sy = by + 3, sw = W - PAD * 2 - 6, sh = stripH - 3;
  push(`<clipPath id="strip"><rect x="${sx}" y="${sy}" width="${sw}" height="${sh}"/></clipPath>`);
  push(`<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="${C.bg}"/>`);
  const s = [];
  // 별
  [[240, 54, C.fg, 0], [470, 38, C.fg, -0.4], [600, 70, C.purple, -0.7], [700, 96, C.fg, -0.2]]
    .forEach(([x, y, c, d]) => s.push(`<rect x="${x}" y="${y}" width="3" height="3" fill="${c}" class="blink" style="animation-delay:${d}s"/>`));
  // 흘러가는 바닥
  s.push(`<g class="ground"><rect x="0" y="157" width="${sw + 40}" height="30" fill="url(#tile)"/></g>`);
  s.push(`<line x1="0" x2="${sw}" y1="157" y2="157" stroke="${C.border}" stroke-width="2"/>`);
  // 왼쪽 HUD: 내 레벨 + 루프 EXP
  s.push(text(18, 26, 'p', 10, C.purple, 'LIMA'));
  s.push(text(68, 26, 'p', 10, C.yellow, `LV.${level}`));
  s.push(text(68 + textW(`LV.${level}`, 10, 1) + 10, 26, 'p lvl', 10, C.green, 'LEVEL UP!'));
  s.push(text(18, 46, 'p', 8, C.yellow, 'EXP'));
  s.push(gauge(50, 38, 140, 10, C.yellow, 1, 'exp9'));
  // 오른쪽 HUD: 몬스터 이름 + HP
  MONSTERS.forEach((m, i) => s.push(text(sw - 18, 26, `p ${CYC[i]}`, 10, m.color, m.name, 'text-anchor="end"')));
  s.push(text(sw - 18 - 148, 46, 'p', 8, C.red, 'HP', 'text-anchor="end"'));
  s.push(gauge(sw - 18 - 140, 38, 140, 10, C.red, 1, 'hp'));
  // 주인공 (클래스는 바깥 g 에만: CSS transform 이 transform 속성을 덮어쓰기 때문)
  s.push(`<g class="hero"><g transform="translate(110 97) scale(4)">${sprite(HERO, HERO_PAL)}</g></g>`);
  // 몬스터 3종 (색만 다름)
  MONSTERS.forEach((m, i) => {
    const pal = { m: m.color, M: m.dark, w: C.fg, k: C.bg };
    s.push(`<g class="${CYC[i]}"><g class="mon"><g transform="translate(340 97) scale(6)">${sprite(BUG, pal)}</g></g></g>`);
  });
  // 베기 이펙트 + 데미지 + 획득 EXP
  s.push(`<g class="flash"><rect x="372" y="85" width="6" height="70" fill="${C.yellow}" stroke="${C.bg}" stroke-width="2" transform="rotate(35 375 120)"/>` +
    `<rect x="373" y="85" width="4" height="70" fill="${C.fg}" transform="rotate(-35 375 120)"/></g>`);
  s.push(text(336, 72, 'p dmg', 14, C.red, '-9999'));
  s.push(text(92, 80, 'p expp', 10, C.green, '+120 EXP'));
  push(`<g clip-path="url(#strip)"><g transform="translate(${sx} ${sy})">${s.join('')}</g></g>`);
  push(`<line x1="${sx}" x2="${sx + sw}" y1="${by + stripH}" y2="${by + stripH}" stroke="${C.border}" stroke-width="3"/>`);
  // 대사창
  MONSTERS.forEach((m, i) => push(text(PAD + 20, by + stripH + 37, `v ${CYC[i]}`, 22, C.fg, m.msg)));
  push(text(W - PAD - 20, by + stripH + 35, 'p blink', 11, C.green, 'PRESS START ▶', 'text-anchor="end"'));

  const H = by + bh + PAD;

  const css = `
@font-face{font-family:'PS2P';src:url(data:font/woff2;base64,${fontB64('PressStart2P-latin.woff2')}) format('woff2')}
@font-face{font-family:'VT';src:url(data:font/woff2;base64,${fontB64('VT323-latin.woff2')}) format('woff2')}
.p{font-family:'PS2P',${KR}}.v{font-family:'VT',${KR}}.k{font-family:${KR};font-weight:700}
.bar,.hp,.exp9{transform-box:fill-box;transform-origin:left center}
@keyframes fill{from{transform:scaleX(0)}}
@keyframes bob{50%{transform:translateY(-4px)}}
@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}
@keyframes hero{0%,20%,40%,62%,82%,100%{transform:translate(0,0)}10%,30%,72%,92%{transform:translate(0,-4px)}45%,55%{transform:translate(150px,-6px)}}
@keyframes mon{0%{transform:translateX(440px);opacity:1}38%,54%{transform:translateX(0);opacity:1}46%{transform:translateX(12px)}50%{transform:translateX(-8px)}58%,66%{opacity:0}62%,70%{opacity:1}74%,100%{opacity:0;transform:translateX(0)}}
@keyframes flash{0%,44%{opacity:0}45%,56%{opacity:1}57%,100%{opacity:0}}
@keyframes pop{0%,47%{opacity:0;transform:translateY(0)}52%{opacity:1}85%,100%{opacity:0;transform:translateY(-30px)}}
@keyframes pop2{0%,55%{opacity:0;transform:translateY(0)}60%{opacity:1}90%,100%{opacity:0;transform:translateY(-24px)}}
@keyframes hp{0%,48%{transform:scaleX(1)}50%,100%{transform:scaleX(0)}}
@keyframes exp9{0%{transform:scaleX(.08)}17%{transform:scaleX(.38)}50%{transform:scaleX(.7)}83%,100%{transform:scaleX(1)}}
@keyframes cyc{0%,33%{opacity:1}33.4%,100%{opacity:0}}
@keyframes lvl{0%,82%{opacity:0}83%,96%{opacity:1}97%,100%{opacity:0}}
@keyframes ground{to{transform:translateX(-40px)}}
.bar{animation:fill 1.4s steps(20) both}.bob{animation:bob 1.2s steps(2) infinite}.blink{animation:blink 1s steps(1) infinite}
.hero{animation:hero 3s step-end infinite}.mon{animation:mon 3s linear infinite}.flash{animation:flash 3s infinite}
.dmg{animation:pop 3s infinite}.expp{animation:pop2 3s infinite}.hp{animation:hp 3s step-end infinite}.exp9{animation:exp9 9s step-end infinite}
.cyc{animation:cyc 9s infinite}.d2{animation-delay:-6s;opacity:0}.d3{animation-delay:-3s;opacity:0}.lvl{animation:lvl 9s infinite}.ground{animation:ground .5s linear infinite}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.lvl{display:none}}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="LIMA LV.${level} Backend Knight - RPG profile" shape-rendering="crispEdges">
<style>${css}</style>
<defs>
<clipPath id="r"><rect width="${W}" height="${H}" rx="12"/></clipPath>
<pattern id="tile" width="40" height="30" patternUnits="userSpaceOnUse"><rect width="20" height="30" fill="${C.line}"/><rect x="20" width="20" height="30" fill="${C.bar}"/></pattern>
</defs>
<g clip-path="url(#r)">
<rect width="${W}" height="${H}" fill="${C.bg}"/>
${out.join('\n')}
</g>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="none" stroke="${C.border}"/>
</svg>
`;
}

/* ---------- README ---------- */

const README = `<div align="center">

<a href="${BLOG_URL}">
  <img src="./game.svg" alt="LIMA - Backend Knight RPG profile" width="100%"/>
</a>

<br/><br/>

<a href="${BLOG_URL}"><img src="https://img.shields.io/badge/Blog-tistory-0d1117?style=flat-square&logo=tistory&logoColor=e3b341&labelColor=161b22"/></a>
<a href="https://github.com/lima1016/study_alone"><img src="https://img.shields.io/badge/study__alone-repo-0d1117?style=flat-square&logo=github&labelColor=161b22"/></a>
<a href="https://github.com/f-lab-edu/bull-talk"><img src="https://img.shields.io/badge/bull--talk-repo-0d1117?style=flat-square&logo=github&labelColor=161b22"/></a>
<a href="https://github.com/lima1016/Eat-Burn"><img src="https://img.shields.io/badge/Eat--Burn-repo-0d1117?style=flat-square&logo=github&labelColor=161b22"/></a>

</div>
`;

/* ---------- main ---------- */

async function fetchPosts() {
  const parser = new Parser({ headers: { Accept: 'application/rss+xml, application/xml, text/xml; q=0.1' } });
  const feed = await parser.parseURL(RSS_URL);
  return feed.items.slice(0, POST_COUNT).map((it) => ({ date: fmtDate(it.pubDate || it.isoDate), title: unescapeHtml(it.title) }));
}

(async () => {
  let posts;
  try {
    posts = await fetchPosts();
  } catch (e) {
    console.error('RSS fetch failed:', e.message);
    if (!process.env.PREVIEW) process.exit(1); // Actions 에서는 실패 시 기존 파일 유지
    posts = JSON.parse(process.env.PREVIEW);
  }
  writeFileSync('game.svg', buildSvg(posts), 'utf8');
  writeFileSync('README.md', README, 'utf8');
  console.log('업데이트 완료');
})();
