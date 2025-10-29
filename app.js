// Config
const DATA_URL = './data/predictions.json';
const SETTINGS = {};
const PREMIUM = {
  method: 'gumroad',
  demo_token: 'demo-premium-token'
};

// Helpers
const $ = (sel) => document.querySelector(sel);
const fmtPct = (n) => (n>0?'+':'') + (Math.round(n*1000)/10).toFixed(1) + '%';

const state = { all: [], filtered: [] };

async function loadData(){
  try{
    const res = await fetch(DATA_URL, {cache:'no-store'});
    const json = await res.json();
    state.all = json.predictions || [];
    SETTINGS.announcement = json.settings?.announcement || '';
    SETTINGS.telegram = json.settings?.telegram_link || '#';
    SETTINGS.contact = json.settings?.contact_email || '';
    SETTINGS.premium_buy_url = json.settings?.premium_buy_url || '#';
    initUI();
  }catch(e){
    console.error(e);
    $('#todayList').innerHTML = '<div class="empty">Nu s-au putut încărca datele.</div>';
  }
}

function initUI(){
  // Header/meta
  $('#year').textContent = new Date().getFullYear();
  $('#announce').textContent = SETTINGS.announcement;
  $('#tg').href = SETTINGS.telegram;
  $('#contactEmail').textContent = SETTINGS.contact;
  $('#todayDate').textContent = new Date().toISOString().slice(0,10);
  $('#buyBtn').href = SETTINGS.premium_buy_url;

  // Filters
  const leagues = [...new Set(state.all.map(p=>p.league))].sort();
  const lf = $('#leagueFilter');
  lf.innerHTML = '<option value="">Toate ligile</option>';
  leagues.forEach(l=>{ const o=document.createElement('option'); o.value=o.textContent=l; lf.appendChild(o); });

  $('#leagueFilter').addEventListener('change', applyFilters);
  $('#resultFilter').addEventListener('change', applyFilters);
  $('#dateFilter').addEventListener('change', applyFilters);

  applyFilters();
  computeStats();
  drawRoiChart();
  setupInstall();
  checkPremiumFromUrl();
  playLoadedSound();
}

// Render
function applyFilters(){
  const L = $('#leagueFilter').value;
  const R = $('#resultFilter').value;
  const D = $('#dateFilter').value;
  let list = state.all.slice();
  if(L) list = list.filter(p=>p.league===L);
  if(R) list = list.filter(p=>p.result===R);
  if(D) list = list.filter(p=>p.date===D);
  state.filtered = list;
  renderToday(list);
}

function renderToday(list){
  const wrap = $('#todayList');
  wrap.innerHTML = '';
  if(!list.length){ $('#emptyToday').hidden=false; return; } else { $('#emptyToday').hidden=true; }
  list.forEach(p=>{
    const el = document.createElement('div');
    el.className = 'card';
    el.style.cssText = 'background:#0e1710;border:1px solid #173825;border-radius:14px;padding:14px';
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin:6px 0">
        <div style="display:inline-flex;gap:6px;align-items:center;background:#0f2b1c;border:1px solid #1c5236;border-radius:999px;padding:6px 10px;color:#a6eccc;font-size:12px">${p.league}</div>
        <span class="tag ${p.result||''}" style="padding:2px 8px;border-radius:999px;font-size:12px">${p.result||'—'}</span>
      </div>
      <div style="font-size:22px;margin:2px 0 10px;color:#fff">${p.match}</div>
      <div style="display:flex;justify-content:space-between;margin:4px 0"><span style="color:#8da79a">Piață</span><span><strong>${p.market}</strong> · ${p.pick}</span></div>
      <div style="display:flex;justify-content:space-between;margin:4px 0"><span style="color:#8da79a">Cote</span><span>${p.odds}</span></div>
      <div style="display:flex;justify-content:space-between;margin:4px 0"><span style="color:#8da79a">Încredere</span><span>${p.confidence}%</span></div>
      <div style="display:flex;justify-content:space-between;margin:4px 0"><span style="color:#8da79a">Stake</span><span>${p.stake_units||1}u</span></div>
      ${p.notes?`<p style="color:#8da79a">${p.notes}</p>`:''}
    `;
    wrap.appendChild(el);
  });
}

// Stats
function computeStats(){
  if(!state.all.length){ $('#roiCum').textContent='—'; $('#winRate').textContent='—'; return; }
  let profit=0, stake=0, wins30=0, total30=0;
  const last30cut = Date.now() - 1000*60*60*24*30;
  state.all.forEach(p=>{
    const st = Number(p.stake_units||1);
    if(p.result==='W'){ profit += (p.odds-1)*st; }
    if(p.result==='L'){ profit -= st; }
    stake += st;
    const t = new Date(p.date).getTime();
    if(!isNaN(t) && t>=last30cut){ if(p.result) total30++; if(p.result==='W') wins30++; }
  });
  const roi = stake? profit/stake : 0;
  $('#roiCum').textContent = fmtPct(roi);
  $('#winRate').textContent = total30? Math.round((wins30/total30)*100)+'%' : '—';
}

function drawRoiChart(){
  const c = document.getElementById('roiChart');
  if(!c) return;
  const ctx = c.getContext('2d');
  // Build simple ROI time series (mock daily from predictions order)
  const days = 30;
  const values = [];
  let bankroll = 100;
  for(let i=0;i<days;i++){
    // simulate mild noise; use real last picks if available
    const p = state.all[i%state.all.length];
    const st = Number(p?.stake_units||1);
    if(p?.result==='W'){ bankroll += (p.odds-1)*st; }
    if(p?.result==='L'){ bankroll -= st; }
    values.push(bankroll);
  }
  const min = Math.min(...values), max = Math.max(...values);
  const pad = 10;
  ctx.clearRect(0,0,c.width,c.height);
  // grid
  ctx.strokeStyle = '#163524';
  ctx.lineWidth = 1;
  for(let y=0;y<5;y++){
    const yy = pad + (c.height-2*pad)*y/4;
    ctx.beginPath(); ctx.moveTo(pad, yy); ctx.lineTo(c.width-pad, yy); ctx.stroke();
  }
  // line
  ctx.strokeStyle = '#19d16e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((v,i)=>{
    const x = pad + (c.width-2*pad)*i/(values.length-1);
    const y = pad + (c.height-2*pad)*(1 - (v-min)/(max-min+0.0001));
    if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.stroke();
}

// Install prompt
let deferredPrompt;
function setupInstall(){
  const btn = document.getElementById('installBtn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    btn.hidden = false;
  });
  btn.addEventListener('click', async () => {
    if(!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null; btn.hidden = true;
  });
}

// Premium unlock via URL token (?key=...)
function checkPremiumFromUrl(){
  const params = new URLSearchParams(window.location.search);
  const token = params.get('access_token') || params.get('key') || '';
  if(!token) return false;
  if(token === PREMIUM.demo_token){
    document.getElementById('premiumArea').hidden = false;
    return true;
  }
  return false;
}

// Sounds
function playSplash(){
  const a = document.getElementById('splashAudio');
  if(a){ a.currentTime = 0; a.play().catch(()=>{}); }
  setTimeout(()=>{
    const s = document.getElementById('splash');
    if(s){ s.style.opacity='0'; s.style.transition='opacity .5s'; setTimeout(()=> s.remove(), 600); }
  }, 3000);
}
function playLoadedSound(){
  const audio = new Audio('assets/data_loaded.wav');
  audio.volume = 0.5;
  audio.play().catch(()=>{});
}

document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState==='visible'){ loadData(); }
});

// Start
playSplash();
loadData();
