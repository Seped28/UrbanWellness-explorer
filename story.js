// 1) Play/pause videos as they enter view; hero video plays once and holds its last frame.
const io = new IntersectionObserver(es => es.forEach(e => {
  const v = e.target; if (e.isIntersecting) v.play().catch(()=>{}); else v.pause();
}), { threshold: 0.35 });
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;  // respect the visitor's motion setting
document.querySelectorAll('video[data-autoplay]').forEach(v => { if (REDUCED) v.setAttribute('controls', ''); else io.observe(v); });
const hero = document.getElementById('heroVideo');
if (hero) { if (REDUCED) hero.setAttribute('controls', ''); else hero.play().catch(()=>{}); }

// 2) Decoder. Two sources, both real:
//  First study (2015, 2016, 2017): one national OLS per year over all ~17,900 tracts. Replicates the paper's Tables 4-6.
//  Second study (2023): one OLS per county (Atlanta = Fulton, Miami = Miami-Dade, Los Angeles = LA County), from paper2a_ols_results_per_city.json.
// Significance: ordinary regression t-value for every study.
let DEC = null, tab = '2015', factorKey = 'GreenEx';
const CITYN = { atlanta: 'Atlanta (Fulton County)', miami: 'Miami (Miami-Dade County)', la: 'Los Angeles County' };
const LAB1 = { GreenEx: 'green space', BluespExp: 'blue space', Smoke: 'smoking', Drink: 'binge drinking', MedIn: 'median income', EduAt: 'college education' };
const LAB2 = Object.assign({}, LAB1, { EduAt: "bachelor's degrees or higher" });
const OPT = { GreenEx: 'Green space', BluespExp: 'Blue space', Smoke: 'Smoking', Drink: 'Binge drinking', MedIn: 'Income', EduAt: 'Education' };
const is23 = () => !!CITYN[tab];
fetch('assets/decoder_p1.json?v=22').then(r => r.json()).then(j => { DEC = j; buildFactorSelect(); draw(); });
function buildFactorSelect() {
  document.getElementById('factorSelect').innerHTML = Object.keys(OPT).map(k => `<option value="${k}" ${k === factorKey ? 'selected' : ''}>${OPT[k]}</option>`).join('');
}
function draw() {
  if (!DEC) return;
  const src = is23() ? DEC.cities[tab] : DEC.years[tab];
  const f = src[factorKey], steps = +document.getElementById('factorSlider').value, LAB = is23() ? LAB2 : LAB1, money = factorKey === 'MedIn';
  const eff = (k, n) => src[k].per_unit * src[k].sd * n;
  const effect = eff(factorKey, steps), dir = effect < 0 ? 'fewer' : 'more';
  const tTract = f.t_tract, tCity = f.t_cluster;
  const clearTract = Math.abs(tTract) > 1.96, zSem = f.z_sem;
  // 2023: second reading = spatial-error model (allows for similar neighbouring tracts). First study: second reading = each city counted once.
  const zLag = f.z_lag, zSac = f.z_sac;
  const clearCity = is23() ? (Math.abs(zSem) > 1.96 && Math.abs(zLag) > 1.96 && Math.abs(zSac) > 1.96) : Math.abs(tCity) > 1.96;   // 2023: the stricter reading holds only if ALL THREE spatial models agree
  const where = is23() ? `In ${CITYN[tab]}, 2023` : `In ${tab}, across U.S. cities`;
  document.getElementById('factorOut').textContent = `+${steps} typical step${steps === 1 ? '' : 's'}`;
  const sd = f.sd, blue23 = is23() && factorKey === 'BluespExp';
  const stepTxt = money ? `$${(sd * steps).toFixed(0)},000 more` : `${(sd * steps).toFixed(1)} more points of`;
  const weaker = clearTract && !clearCity;   // clear in the standard test but not in the stricter second reading
  const col = weaker ? '#e8a33d' : (effect < 0 ? '#7fb94a' : '#d85a30');
  document.getElementById('decoderResult').innerHTML = clearTract
    ? `<b style="color:${col}; font-size:22px;">${Math.abs(effect).toFixed(2)} ${dir}</b> people per 100`
    : `<b style="color:#8a897e; font-size:22px;">No clear link either way</b>`;
  const s = document.getElementById('decoderSentence');
  if (clearTract) s.textContent = `${where}, a tract with ${stepTxt} ${LAB[factorKey]} tends to have about ${Math.abs(effect).toFixed(2)} ${dir} people per 100 reporting frequent distress, once the other factors are accounted for.`;
  else s.textContent = `${where}, ${stepTxt} ${LAB[factorKey]} goes with about ${Math.abs(effect).toFixed(2)} ${dir} people per 100, but that cannot be told apart from zero (t = ${tTract.toFixed(1)}).`;
  if (blue23) s.textContent += ' Blue space is open water within 500 m; it is zero in 49% of Atlanta, 32% of Miami and 89% of Los Angeles tracts, so read it with care.';
  const bd = document.getElementById('decoderBadge');
  if (is23()) {
    const yes = v => Math.abs(v) > 1.96, words = v => (yes(v) ? 'clear' : 'not clear');
    const nClear = [tTract, zSem, zLag, zSac].filter(yes).length;
    const zs = `error z = ${zSem.toFixed(1)}, lag z = ${zLag.toFixed(1)}, combined z = ${zSac.toFixed(1)}`;
    bd.textContent = nClear === 4 ? `Clear in all four tests: standard (t = ${tTract.toFixed(1)}) and the three spatial models (${zs}).`
      : nClear === 0 ? `Not clear in any of the four tests: standard (t = ${tTract.toFixed(1)}) and the three spatial models (${zs}).`
      : `Mixed (${nClear} of 4 tests clear), so treat it as weaker: standard t = ${tTract.toFixed(1)} (${words(tTract)}), spatial-error z = ${zSem.toFixed(1)} (${words(zSem)}), spatial-lag z = ${zLag.toFixed(1)} (${words(zLag)}), combined lag-and-error z = ${zSac.toFixed(1)} (${words(zSac)}).`;
  }
  else if (!clearTract) bd.textContent = 'Not clear in the standard test.';
  else if (weaker) bd.textContent = `Clear across tracts, but not when each city is counted once (city-level t = ${tCity.toFixed(1)}). In this study the tracts of a city share one nature value, so the city-level reading is the stricter one.`;
  else bd.textContent = `Statistically clear, also when each city is counted once (city-level t = ${tCity.toFixed(1)}).`;
  if (is23()) {   // caveats the three tests cannot show (checked on the 2023 panel; see CHANGES_v19.md)
    const CAV = {
      'miami:GreenEx': ' Caution: a more flexible local model (the Detailed map) averages slightly negative for green in Miami, so the sign is not settled.',
      'atlanta:GreenEx': ' Caution: in the Detailed local model the green estimate is about 2.8 times smaller (\u22120.22 against \u22120.62 per step).',
      'la:BluespExp': ' Caution: this link rests on about 25 tracts with the most water; without them it is not clear.',
      'atlanta:BluespExp': ' Blue space is not clear county-wide in Atlanta under either water measure.'
    };    const cv = CAV[tab + ':' + factorKey]; if (cv) bd.textContent += cv;
  }
  const ctx = document.getElementById('decoderContext');
  const smoke = eff('Smoke', steps);
  ctx.textContent = factorKey === 'Smoke' || !clearTract ? '' : `For scale: the same ${steps === 1 ? 'step' : steps + ' steps'} of smoking goes with ${Math.abs(smoke).toFixed(2)} ${smoke < 0 ? 'fewer' : 'more'} people per 100. This factor is about ${Math.round(Math.abs(effect) / Math.abs(smoke) * 100)}% as large.`;
  document.getElementById('decoderFine').textContent = is23()
    ? `"People per 100" means: out of 100 adults, how many more (or fewer) report frequent mental distress. A "typical step" is one standard deviation of that factor across the county's tracts. These numbers come from one regression on all ${DEC.cities[tab].n.toLocaleString()} census tracts of the county (R\u00b2 ${DEC.cities[tab].r2}), with no sampling and no averaging. Distress, smoking and binge drinking are tract-level estimates, not counts, and CDC builds its distress estimates partly from education and poverty. The standard test treats tracts as independent, but neighboring tracts are similar (Moran's I of the model residuals = ${DEC.cities[tab].spatial.resid_moran_I}), so three spatial models (error, lag, and both together) are shown alongside it (z). A pattern, not a cause.`
    : `"People per 100" means: out of 100 adults, how many more (or fewer) report frequent mental distress. A "typical step" is one standard deviation of that factor across the first study's tracts. These numbers come from one regression per year over all ~17,900 census tracts, with no sampling and no averaging. It reproduces the paper's OLS tables. Distress, smoking and binge drinking are tract-level estimates, not counts. The comparison is between places with different levels, not within one neighborhood over time. A pattern, not a cause.`;
}
function pickTab(b) {
  document.querySelectorAll('#dTabs button, #dTabs2 button').forEach(x => x.classList.remove('on')); b.classList.add('on'); tab = b.dataset.c; draw();
}
document.querySelectorAll('#dTabs button, #dTabs2 button').forEach(b => b.onclick = () => pickTab(b));
document.getElementById('factorSelect').addEventListener('change', e => { factorKey = e.target.value; draw(); });
document.getElementById('factorSlider').addEventListener('input', draw);

// 3) Optional photos: a slot only appears if you drop the file into assets/photos/ (credits go in data-credit)
const credits = [];
document.querySelectorAll('.photo-band').forEach(band => {
  const im = new Image(); im.onload = () => { band.querySelector('img').src = im.src; band.classList.add('show'); if (band.dataset.credit) credits.push(band.dataset.credit); addCredits(); };
  im.src = band.dataset.src;
});
const trio = document.getElementById('trio'); let trioOk = 0;
trio.querySelectorAll('figure').forEach(f => {
  const im = new Image(); im.onload = () => { f.querySelector('img').src = im.src; trioOk++; trio.classList.add('show'); if (f.dataset.credit) credits.push(f.dataset.credit); addCredits(); };
  im.onerror = () => f.style.display = 'none'; im.src = f.dataset.src;
});
function addCredits(){ const c = document.getElementById('credits'); c.dataset.base = c.dataset.base || c.textContent; c.textContent = c.dataset.base + (credits.length ? ' Photos: ' + credits.join('; ') + '.' : ''); }
