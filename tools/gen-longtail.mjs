// Generates long-tail pages: home loan EMI by loan amount (emicalc) and SIP by monthly amount (sipcalc).
// Formulas match the live calculators: emicalc/js/calc.js (EMI) and sipcalc/index.html calcSIP (SIP, paid at start of month).
// Run: node emicalc/tools/gen-longtail.mjs   (then run the section-bar build to add the Finance bar + breadcrumb)
import fs from 'fs'; import path from 'path';
const ROOT = process.env.HOME + '/vscode-code';
const SITE = 'https://nxtcraft.github.io';

const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const amtLabel = n => n >= 1e7 ? `${+(n / 1e7).toFixed(2)} Crore` : n >= 1e5 ? `${+(n / 1e5).toFixed(2)} Lakh` : Math.round(n).toLocaleString('en-IN');
const short = n => n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(1)} L` : inr(n);

// ---- formulas (same as the calculators) ----
const emi = (P, annual, months) => { const r = annual / 12 / 100; return P * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1); };
const sipFV = (P, annual, years) => { const r = annual / 12 / 100, n = years * 12; return P * ((Math.pow(1 + r, n) - 1) / r) * (1 + r); };
const stepUpFV = (P, annual, years, step) => { // monthly SIP rises by `step` each year; same as calcStepUp
  const r = annual / 12 / 100; let fv = 0;
  for (let y = 0; y < years; y++) { const m = P * Math.pow(1 + step, y); for (let k = 0; k < 12; k++) fv = (fv + m) * (1 + r); }
  return fv;
};
const ltcg = gain => Math.max(0, gain - 125000) * 0.125; // same simplification as the SIP calculator

const CSS = `*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{--bg:#f8fafc;--card:#fff;--text:#1e293b;--muted:#64748b;--body:#374151;--line:#e2e8f0;--soft:#f1f5f9;--accent:#d97706;--hl:#fef3c7;--good:#16a34a;--blue:#1d4ed8}
[data-theme="dark"]{--bg:#0f172a;--card:#1e293b;--text:#e2e8f0;--muted:#94a3b8;--body:#cbd5e1;--line:#334155;--soft:#1e293b;--hl:#422006;--good:#4ade80;--blue:#93c5fd}
body{background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.7}
.top{background:var(--accent);color:#fff;padding:.75rem 1.25rem;display:flex;align-items:center;gap:1rem;flex-wrap:wrap}.brand{font-weight:800;text-decoration:none;color:#fff}.nav-links a{color:rgba(255,255,255,.88);font-size:.85rem;text-decoration:none;margin-left:1rem}
main{max-width:820px;margin:0 auto;padding:1.5rem 16px 2rem}.breadcrumb{font-size:.8rem;color:var(--muted);margin-bottom:1.25rem}.breadcrumb a{color:var(--muted);text-decoration:none}
h1{font-size:1.65rem;font-weight:800;margin-bottom:.5rem;line-height:1.3}.sub{color:var(--muted);margin-bottom:1.5rem}h2{font-size:1.2rem;font-weight:700;margin:2rem 0 .75rem}
p{margin-bottom:1rem;color:var(--body)}ul,ol{padding-left:1.4rem;margin-bottom:1rem}li{margin-bottom:.35rem;color:var(--body)}a{color:var(--accent)}
.answer{background:var(--card);border:2px solid var(--accent);border-radius:14px;padding:1.1rem 1.25rem;margin:1rem 0 1.5rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:.9rem}
.answer div{min-width:0}.answer .k{font-size:.78rem;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}.answer .v{font-size:1.45rem;font-weight:800;font-variant-numeric:tabular-nums}
.tw{overflow-x:auto;margin-bottom:1.25rem}table{width:100%;border-collapse:collapse;font-size:.9rem;background:var(--card)}th,td{padding:.55rem .7rem;border:1px solid var(--line);text-align:left}th{background:var(--soft);font-weight:700}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
tr.me td{background:var(--hl);font-weight:700}.highlight{background:var(--hl);border-left:3px solid var(--accent);padding:.75rem 1rem;border-radius:0 8px 8px 0;margin-bottom:1rem}
.cta{background:var(--accent);border-radius:12px;padding:1.25rem;text-align:center;margin:1.75rem 0}.cta p{color:#fff;margin-bottom:.6rem}.btn{display:inline-block;background:#fff;color:#b45309;padding:.6rem 1.4rem;border-radius:8px;font-weight:700;text-decoration:none}
.faq-item{border-bottom:1px solid var(--line);padding:.9rem 0}.faq-q{font-weight:700;margin-bottom:.3rem}.note{font-size:.85rem;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:.45rem;margin-bottom:1rem}.chips a{padding:.3rem .8rem;border-radius:20px;background:var(--card);border:1px solid var(--line);color:var(--body);font-size:.84rem;font-weight:600;text-decoration:none}.chips a.cur{background:var(--accent);color:#fff;border-color:var(--accent)}
footer{text-align:center;padding:2rem 16px;color:var(--muted);font-size:.8rem;border-top:1px solid var(--line);margin-top:2.5rem}`;

function page({ url, title, desc, h1, sub, body, faqs, crumbs, brand, brandUrl, tool }) {
  const ld = [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + u })) },
    faqs.length && { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ].filter(Boolean).map(o => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
<script>!function(){try{var t=localStorage.getItem('nc_theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme',t)}catch(e){}}()</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-R9EW10BJGW"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-R9EW10BJGW');</script>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}${url}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="article"><meta property="og:url" content="${SITE}${url}"><meta property="og:image" content="${SITE}/og-image.png">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@nxtcraft">
${ld}
<style>${CSS}</style>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9027849237070207" crossorigin="anonymous"></script>
</head>
<body>
<div class="top"><a class="brand" href="${brandUrl}">${brand}</a><div class="nav-links"><a href="${SITE}/finance/">Finance tools</a><a href="${brandUrl}">${tool}</a></div></div>
<main>
<div class="breadcrumb">${crumbs.map(([n, u], i) => i < crumbs.length - 1 ? `<a href="${u}">${esc(n)}</a>` : esc(n)).join(' › ')}</div>
<h1>${h1}</h1>
<p class="sub">${sub}</p>
${body}
${faqs.length ? '<h2>Frequently Asked Questions</h2>\n' + faqs.map(([q, a]) => `<div class="faq-item"><div class="faq-q">${esc(q)}</div><p>${esc(a)}</p></div>`).join('\n') : ''}
</main>
<footer><p>© 2026 <a href="${SITE}/">NxtCraft</a> — Free Online Tools. Estimates for guidance only; not financial advice. <a href="${SITE}/about/">About</a> · <a href="${SITE}/privacy/">Privacy</a> · <a href="${SITE}/terms/">Terms</a> · <a href="${SITE}/contact/">Contact</a></p></footer>
<script src="/assets/nc-theme.js" defer></script>
</body></html>
`;
}
const table = (head, rows, numCols = []) => `<div class="tw"><table><tr>${head.map((h, i) => `<th${numCols.includes(i) ? ' class="n"' : ''}>${h}</th>`).join('')}</tr>\n${rows.map(r => `<tr${r.cls ? ` class="${r.cls}"` : ''}>${r.cells.map((c, i) => `<td${numCols.includes(i) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('\n')}</table></div>`;
const write = (rel, html) => { const f = path.join(ROOT, rel, 'index.html'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); return f; };
const out = [];

// ================= Home loan EMI by amount =================
const LOANS = [1000000, 1500000, 2000000, 2500000, 3000000, 3500000, 4000000, 4500000, 5000000, 6000000, 7000000, 7500000, 8000000, 10000000];
const RATE = 8.5, YRS = 20;
const lslug = a => a >= 1e7 ? `${a / 1e7}-crore` : `${a / 1e5}-lakh`;
const HUB_E = '/emicalc/home-loan/by-amount/';

function amort(P, annual, months, extraPerYear = 0) {
  const r = annual / 12 / 100, e = emi(P, annual, months); let bal = P, m = 0, interest = 0; const years = [];
  let yi = 0, yp = 0;
  while (bal > 0.5 && m < 600) {
    const int = bal * r; let prin = Math.min(e - int, bal); bal -= prin; interest += int; yi += int; yp += prin; m++;
    if (m % 12 === 0) { if (extraPerYear && bal > 0) { const x = Math.min(extraPerYear, bal); bal -= x; yp += x; } years.push({ i: yi, p: yp, bal: Math.max(0, bal) }); yi = 0; yp = 0; }
  }
  if (yi || yp) years.push({ i: yi, p: yp, bal: 0 });
  return { e, months: m, interest, years };
}

LOANS.forEach((A, idx) => {
  const L = amtLabel(A), url = `/emicalc/home-loan/${lslug(A)}/`;
  const base = amort(A, RATE, YRS * 12), e = base.e;
  const pre = amort(A, RATE, YRS * 12, e); // one extra EMI a year
  const saveInt = base.interest - pre.interest, saveMonths = base.months - pre.months;
  const tenRows = [10, 15, 20, 25, 30].map(y => { const x = emi(A, RATE, y * 12); return { cls: y === YRS ? 'me' : '', cells: [`${y} years`, inr(x), inr(x * y * 12 - A), inr(x * y * 12)] }; });
  const rateRows = [7.5, 8, 8.5, 9, 9.5, 10].map(r => { const x = emi(A, r, YRS * 12); return { cls: r === RATE ? 'me' : '', cells: [r + '%', inr(x), inr(x * YRS * 12 - A)] }; });
  const yrRows = base.years.slice(0, 5).map((y, i) => ({ cells: [`Year ${i + 1}`, inr(y.p), inr(y.i), Math.round(y.i / (y.i + y.p) * 100) + '%', inr(y.bal)] }));
  const minIncome = e / 0.5, comfy = e / 0.4;
  const near = LOANS.slice(Math.max(0, idx - 3), idx + 4);
  const body = `
<div class="answer"><div><div class="k">EMI (${RATE}%, ${YRS} yrs)</div><div class="v">${inr(e)}</div></div><div><div class="k">Total interest</div><div class="v">${short(base.interest)}</div></div><div><div class="k">Total repayment</div><div class="v">${short(base.interest + A)}</div></div><div><div class="k">Income needed*</div><div class="v">${inr(comfy)}/mo</div></div></div>
<p class="note">* Net monthly income at which this EMI is 40% of take-home, a level most lenders are comfortable with. Interest rates vary by lender and borrower; ${RATE}% is an example rate, not an offer.</p>
<div class="cta"><p>Have a different rate or tenure? Get your exact EMI and full schedule.</p><a class="btn" href="/emicalc/home-loan/?amount=${A}&rate=${RATE}&years=${YRS}">Calculate EMI for ${inr(A)} →</a></div>

<h2>EMI on ₹${L} Home Loan by Tenure (at ${RATE}%)</h2>
${table(['Tenure', 'Monthly EMI', 'Total interest', 'Total repayment'], tenRows, [1, 2, 3])}
<p>A longer tenure lowers the EMI but raises the total interest sharply: on ₹${L}, going from 20 to 30 years cuts the EMI by ${inr(e - emi(A, RATE, 360))} a month but adds ${inr(emi(A, RATE, 360) * 360 - e * 240)} of interest.</p>

<h2>EMI on ₹${L} by Interest Rate (${YRS}-year loan)</h2>
${table(['Interest rate', 'Monthly EMI', 'Total interest'], rateRows, [1, 2])}
<p>Every 0.5% change in the rate moves the EMI on ₹${L} by roughly ${inr((emi(A, 9, 240) - emi(A, 8.5, 240)))} a month. That is why a <a href="/emicalc/balance-transfer/">balance transfer</a> to a cheaper lender can pay off.</p>

<h2>Where Your First 5 Years of EMIs Go</h2>
${table(['Year', 'Principal repaid', 'Interest paid', 'Interest share', 'Balance left'], yrRows, [1, 2, 3, 4])}
<p>In the early years most of each EMI is interest. After 5 years of payments on ₹${L} you still owe ${inr(base.years[4].bal)}.</p>

<h2>Pay One Extra EMI a Year</h2>
<div class="highlight">Paying one extra EMI (${inr(e)}) towards principal every year closes a ${YRS}-year ₹${L} loan in about <strong>${Math.floor(pre.months / 12)} years ${pre.months % 12} months</strong>, saving <strong>${inr(saveInt)}</strong> of interest and ${Math.floor(saveMonths / 12)} years ${saveMonths % 12} months of payments. Most lenders charge no prepayment penalty on floating-rate home loans to individuals. <a href="/emicalc/prepayment/">Prepayment calculator →</a></div>

<h2>Salary Needed for a ₹${L} Home Loan</h2>
<p>Lenders check how much of your income goes to EMIs. At ${RATE}% over ${YRS} years the EMI is ${inr(e)}, so you need a net monthly income of about <strong>${inr(minIncome)}</strong> if the lender allows 50% of income for EMIs, or <strong>${inr(comfy)}</strong> at a safer 40%. Existing EMIs (car, personal loan, credit card) reduce how much you can borrow. <a href="/emicalc/eligibility/">Loan eligibility calculator →</a></p>

<h2>Tax Benefits on a ₹${L} Home Loan</h2>
<ul>
<li><strong>Interest, Section 24(b):</strong> up to ₹2 lakh a year on a self-occupied home, only under the old tax regime. In year 1 you pay ${inr(base.years[0].i)} of interest, so ${base.years[0].i > 200000 ? 'you can claim the full ₹2 lakh' : 'all of it is deductible'}.</li>
<li><strong>Principal, Section 80C:</strong> up to ₹1.5 lakh a year (shared with PF, PPF, ELSS and others), old regime only.</li>
<li>The new regime gives no deduction for a self-occupied home. Check which regime suits you with the <a href="/taxcalc/regime/">old vs new regime calculator</a>.</li>
</ul>

<h2>EMI for Other Loan Amounts</h2>
${table(['Loan amount', `EMI (${RATE}%, ${YRS} yrs)`, 'Total interest'], near.map(a => { const x = emi(a, RATE, YRS * 12); return { cls: a === A ? 'me' : '', cells: [a === A ? inr(a) : `<a href="/emicalc/home-loan/${lslug(a)}/">${inr(a)}</a>`, inr(x), inr(x * YRS * 12 - a)] }; }), [1, 2])}
<p><a href="${HUB_E}">EMI for every amount from ₹10 lakh to ₹1 crore →</a> · <a href="/emicalc/guide/">How EMI is calculated →</a></p>`;
  const faqs = [
    [`What is the EMI on a ₹${L} home loan?`, `At ${RATE}% for ${YRS} years, the EMI on a ₹${L} home loan is ${inr(e)} a month. You repay ${inr(base.interest + A)} in total, of which ${inr(base.interest)} is interest. Over 15 years the EMI is ${inr(emi(A, RATE, 180))}; over 30 years it is ${inr(emi(A, RATE, 360))}.`],
    [`What salary do I need for a ₹${L} home loan?`, `About ${inr(minIncome)} of net monthly income if the lender allows 50% of income for EMIs, or ${inr(comfy)} at 40%, assuming ${RATE}% for ${YRS} years and no other loans.`],
    [`How much interest will I pay on a ₹${L} home loan?`, `${inr(base.interest)} over ${YRS} years at ${RATE}%. Paying one extra EMI each year cuts that by about ${inr(saveInt)}.`],
    [`Is it better to choose a shorter tenure for a ₹${L} loan?`, `A 15-year tenure raises the EMI to ${inr(emi(A, RATE, 180))} but cuts total interest to ${inr(emi(A, RATE, 180) * 180 - A)}, versus ${inr(base.interest)} over 20 years. Choose the shortest tenure whose EMI you can comfortably afford.`],
  ];
  out.push(write(`emicalc/home-loan/${lslug(A)}`, page({ url, title: `₹${L} Home Loan EMI — ${inr(e)}/month at ${RATE}% | EMICalc`.replace(' | EMICalc', ''),
    desc: `EMI on a ₹${L} home loan is ${inr(e)}/month at ${RATE}% for ${YRS} years. Tables by tenure and rate, total interest, salary needed and prepayment savings.`,
    h1: `₹${L} Home Loan EMI`, sub: `Monthly EMI, total interest and salary needed for a ₹${L} home loan, with tables for every tenure and interest rate.`,
    body, faqs, crumbs: [['Home', '/'], ['EMICalc', '/emicalc/'], ['Home Loan EMI by Amount', HUB_E], [`₹${L}`, url]], brand: 'EMI<span style="font-weight:300">Calc</span>', brandUrl: '/emicalc/', tool: 'EMI Calculator' })));
});
{
  const rows = LOANS.map(a => { const x = emi(a, RATE, YRS * 12); return { cells: [`<a href="/emicalc/home-loan/${lslug(a)}/">${inr(a)}</a>`, inr(emi(a, RATE, 180)), inr(x), inr(emi(a, RATE, 360)), inr(x * YRS * 12 - a)] }; });
  out.push(write('emicalc/home-loan/by-amount', page({ url: HUB_E, title: `Home Loan EMI for ₹10 Lakh to ₹1 Crore — EMI Table ${new Date().getFullYear()}`,
    desc: `Home loan EMI table for every amount from ₹10 lakh to ₹1 crore at ${RATE}% for 15, 20 and 30 years, with total interest. Click any amount for full details.`,
    h1: 'Home Loan EMI by Loan Amount', sub: `EMI at ${RATE}% for 15, 20 and 30 years, for loans from ₹10 lakh to ₹1 crore. Click an amount for rate tables, salary needed and prepayment savings.`,
    body: `<div class="cta"><p>Need a different amount or rate?</p><a class="btn" href="/emicalc/home-loan/">Open the EMI calculator →</a></div>
${table(['Loan amount', 'EMI · 15 yrs', 'EMI · 20 yrs', 'EMI · 30 yrs', 'Interest · 20 yrs'], rows, [1, 2, 3, 4])}
<p class="note">${RATE}% is an example rate; your lender's rate depends on your credit score, income and loan size. EMI = P × r × (1+r)^n ÷ ((1+r)^n − 1), where r is the monthly rate and n the number of months.</p>`,
    faqs: [['How is home loan EMI calculated?', 'EMI = P × r × (1+r)^n ÷ ((1+r)^n − 1), where P is the loan amount, r the monthly interest rate (annual rate ÷ 12 ÷ 100) and n the number of monthly instalments.'],
      [`What is the EMI on a ₹50 lakh home loan?`, `At ${RATE}% for 20 years it is ${inr(emi(5000000, RATE, 240))} a month.`]],
    crumbs: [['Home', '/'], ['EMICalc', '/emicalc/'], ['Home Loan EMI by Amount', HUB_E]], brand: 'EMI<span style="font-weight:300">Calc</span>', brandUrl: '/emicalc/', tool: 'EMI Calculator' })));
}

// ================= SIP by monthly amount =================
const SIPS = [500, 1000, 2000, 2500, 3000, 5000, 7500, 10000, 15000, 20000, 25000, 50000];
const R = 12;
const sslug = p => `${p}-per-month`;
const HUB_S = '/sipcalc/by-amount/';
const yearsTo = (P, target, annual) => { for (let y = 1; y <= 50; y++) if (sipFV(P, annual, y) >= target) return y; return null; };

SIPS.forEach((P, idx) => {
  const lab = P.toLocaleString('en-IN'), url = `/sipcalc/${sslug(P)}/`;
  const f10 = sipFV(P, R, 10), f20 = sipFV(P, R, 20);
  const yrs = [5, 10, 15, 20, 25, 30];
  const grid = yrs.map(y => ({ cls: y === 20 ? 'me' : '', cells: [`${y} years`, inr(P * 12 * y), inr(sipFV(P, 10, y)), inr(sipFV(P, R, y)), inr(sipFV(P, 15, y))] }));
  const su = stepUpFV(P, R, 20, 0.10);
  const toCr = yearsTo(P, 1e7, R), toCrSU = (() => { for (let y = 1; y <= 50; y++) if (stepUpFV(P, R, y, 0.10) >= 1e7) return y; return null; })();
  const real20 = f20 / Math.pow(1.06, 20);
  const g20 = f20 - P * 240;
  const near = SIPS.slice(Math.max(0, idx - 3), idx + 4);
  const body = `
<div class="answer"><div><div class="k">After 10 years</div><div class="v">${short(f10)}</div></div><div><div class="k">After 20 years</div><div class="v">${short(f20)}</div></div><div><div class="k">You invest (20 yrs)</div><div class="v">${short(P * 240)}</div></div><div><div class="k">₹1 crore in</div><div class="v">${toCr ? toCr + ' yrs' : '50+ yrs'}</div></div></div>
<p class="note">At an assumed ${R}% a year. Mutual fund returns are not guaranteed: equity funds have returned more in some periods and less, even negative, in others.</p>
<div class="cta"><p>Try your own return and period.</p><a class="btn" href="/sipcalc/?amt=${P}&rate=${R}&years=20">Calculate SIP of ₹${lab} →</a></div>

<h2>₹${lab} SIP Returns by Years and Return Rate</h2>
${table(['Period', 'Invested', 'At 10%', `At ${R}%`, 'At 15%'], grid, [1, 2, 3, 4])}
<p>Compounding does most of the work late: in the last 5 of 20 years, a ₹${lab} SIP at ${R}% grows by ${inr(f20 - sipFV(P, R, 15))}, more than the ${inr(sipFV(P, R, 5))} it reaches in the first 5 years.</p>

<h2>Step-Up SIP: Raise ₹${lab} by 10% Every Year</h2>
<div class="highlight">If you start at ₹${lab} a month and increase it by 10% each year (₹${Math.round(P * 1.1).toLocaleString('en-IN')} in year 2, and so on), after 20 years at ${R}% you would have about <strong>${inr(su)}</strong>, versus ${inr(f20)} with a flat SIP. ${toCrSU ? `With the step-up you reach ₹1 crore in about <strong>${toCrSU} years</strong>${toCr ? ` instead of ${toCr}` : ''}.` : ''} <a href="/sipcalc/">Step-up SIP calculator →</a></div>

<h2>What ₹${inr(f20).slice(1)} in 20 Years Is Really Worth</h2>
<p>At 6% inflation, ${inr(f20)} in 20 years buys what about <strong>${inr(real20)}</strong> buys today. Plan goals in today's money, then step up your SIP as your income grows.</p>

<h2>Tax on ₹${lab} SIP Returns</h2>
<p>For equity mutual funds held over a year, long-term gains above ₹1.25 lakh in a financial year are taxed at 12.5%. If you withdrew the whole 20-year gain of ${inr(g20)} in one year, the tax would be about <strong>${inr(ltcg(g20))}</strong>. Spreading withdrawals across years uses the ₹1.25 lakh exemption each year and lowers this. Units held under a year are taxed at 20%.</p>

<h2>Other SIP Amounts</h2>
${table(['Monthly SIP', 'After 10 yrs', 'After 20 yrs'], near.map(p => ({ cls: p === P ? 'me' : '', cells: [p === P ? '₹' + p.toLocaleString('en-IN') : `<a href="/sipcalc/${sslug(p)}/">₹${p.toLocaleString('en-IN')}</a>`, inr(sipFV(p, R, 10)), inr(sipFV(p, R, 20))] })), [1, 2])}
<p><a href="${HUB_S}">SIP returns for every amount from ₹500 to ₹50,000 →</a></p>`;
  const faqs = [
    [`What will a ₹${lab} SIP become in 10 years?`, `About ${inr(f10)} at ${R}% a year, from ${inr(P * 120)} invested. At 10% it would be ${inr(sipFV(P, 10, 10))}; at 15%, ${inr(sipFV(P, 15, 10))}.`],
    [`What will a ₹${lab} SIP become in 20 years?`, `About ${inr(f20)} at ${R}% a year, from ${inr(P * 240)} invested. With a 10% yearly step-up it would be about ${inr(su)}.`],
    [`How long does a ₹${lab} SIP take to reach ₹1 crore?`, toCr ? `About ${toCr} years at ${R}% a year${toCrSU ? `, or ${toCrSU} years if you raise the SIP by 10% every year` : ''}.` : `More than 50 years at ${R}% with a flat SIP${toCrSU ? `; about ${toCrSU} years if you raise it by 10% every year` : ''}.`],
    [`Are SIP returns guaranteed?`, `No. ${R}% is an assumption for planning. Equity mutual fund returns vary from year to year and can be negative over short periods.`],
  ];
  out.push(write(`sipcalc/${sslug(P)}`, page({ url, title: `₹${lab} SIP for 10, 20 Years — Returns Table (${R}%)`,
    desc: `₹${lab} monthly SIP grows to about ${short(f10)} in 10 years and ${short(f20)} in 20 years at ${R}%. Tables for 5–30 years at 10%, ${R}% and 15%, step-up and tax.`,
    h1: `₹${lab} per Month SIP: Returns After 5 to 30 Years`, sub: `How much a ₹${lab} monthly SIP grows to, at 10%, ${R}% and 15% a year, with a 10% step-up and tax on the gains.`,
    body, faqs, crumbs: [['Home', '/'], ['SIPCalc', '/sipcalc/'], ['SIP by Amount', HUB_S], [`₹${lab} per month`, url]], brand: 'SIP<span style="font-weight:300">Calc</span>', brandUrl: '/sipcalc/', tool: 'SIP Calculator' })));
});
{
  const rows = SIPS.map(p => ({ cells: [`<a href="/sipcalc/${sslug(p)}/">₹${p.toLocaleString('en-IN')}</a>`, inr(sipFV(p, R, 10)), inr(sipFV(p, R, 15)), inr(sipFV(p, R, 20)), inr(sipFV(p, R, 30))] }));
  out.push(write('sipcalc/by-amount', page({ url: HUB_S, title: `SIP Returns Table — ₹500 to ₹50,000 per Month (${R}%)`,
    desc: `What a monthly SIP of ₹500 to ₹50,000 grows to after 10, 15, 20 and 30 years at ${R}%. Click any amount for return tables, step-up and tax.`,
    h1: 'SIP Returns by Monthly Amount', sub: `Value of a monthly SIP after 10, 15, 20 and 30 years at an assumed ${R}% a year. Click an amount for tables at 10% and 15%, step-up and tax.`,
    body: `<div class="cta"><p>Try any amount, return or period.</p><a class="btn" href="/sipcalc/">Open the SIP calculator →</a></div>
${table(['Monthly SIP', '10 years', '15 years', '20 years', '30 years'], rows, [1, 2, 3, 4])}
<p class="note">Assumes ${R}% a year, compounded monthly, with each instalment invested at the start of the month. Returns are not guaranteed.</p>`,
    faqs: [['How is SIP maturity calculated?', 'Future value = P × ((1+r)^n − 1) ÷ r × (1+r), where P is the monthly amount, r the monthly return (annual ÷ 12 ÷ 100) and n the number of months.'],
      ['How much SIP is needed for ₹1 crore in 20 years?', `At ${R}% a year, about ₹${Math.ceil(1e7 / sipFV(1, R, 20) / 100) * 100} a month.`]],
    crumbs: [['Home', '/'], ['SIPCalc', '/sipcalc/'], ['SIP by Amount', HUB_S]], brand: 'SIP<span style="font-weight:300">Calc</span>', brandUrl: '/sipcalc/', tool: 'SIP Calculator' })));
}
console.log('pages written', out.length);
