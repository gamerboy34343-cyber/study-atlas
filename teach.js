/* ============================== TEACH IT BACK ==============================
   People learn a topic best when they have to explain it to someone else (the Feynman
   technique). After finishing a lesson, a learner can:
     1. Teach Pip  — explain the lesson in their own words to a curious AI "younger student".
        Pip says what it understood, asks one follow-up, then rates the teaching 1-3 stars.
        If the AI endpoint is unreachable, a simple offline key-idea checker takes over.
     2. Teach a real person — a guided checklist for explaining it to someone at home and
        quizzing them, self-reported (honor system).
   Each game's lesson player calls atlasTeachButton({subject, world, lesson, reward}) inside
   its "lesson complete" screen; reward(xp, coins) pays out through that game's own state. */

(function(){
const STORE = 'atlas-teach-v1';
const PIP_XP = [0, 10, 20, 35], PIP_COINS = [0, 5, 10, 20];
const SUBJECT_NAMES = { no:'Maths', sc:'Science', hi:'Hindi', pv:'English', ph:'Physics', ch:'Chemistry', ss:'Social Science', ai:'AI & Computational Thinking' };

function loadRec(){ try{ return JSON.parse(localStorage.getItem(STORE)) || {}; }catch(e){ return {}; } }
function saveRec(r){ try{ localStorage.setItem(STORE, JSON.stringify(r)); }catch(e){} }
function esc(s){ const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
function plain(s){ return String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(); }
function wordCount(s){ return (String(s).trim().match(/[\p{L}\p{M}\p{N}]+/gu) || []).length; }
function stars(n){ return '★'.repeat(n) + '☆'.repeat(3 - n); }

let CTX = null;      // context from the most recent atlasTeachButton() call
let S = null;        // overlay state
let recog = null;    // active speech recognition

/* ---------- build the teaching context from a lesson ---------- */
function buildCtx(opts){
  const lesson = opts.lesson || {};
  const cards = (lesson.teach || []).map(t => ({ title: plain(t.title), body: plain(t.body) })).filter(c => c.title || c.body);
  const facts = [];
  (lesson.questions || []).forEach(q => { const e = plain(q.explain); if(e && !facts.includes(e)) facts.push(e); });
  const qa = [];
  (lesson.questions || []).forEach(q => {
    const prompt = plain(q.prompt); let ans = null;
    if((q.kind === 'mcq' || q.kind === 'tap') && Array.isArray(q.options)) ans = q.options[q.answer];
    else if(q.kind === 'fill' || q.kind === 'numeric') ans = q.answer;
    else if(q.kind === 'sort' && Array.isArray(q.bins)) ans = plain(q.item) + ' → ' + q.bins[q.answer];
    if(prompt && ans != null && String(ans).trim() !== '') qa.push({ q: prompt, a: plain(ans) });
  });
  const notes = [plain(lesson.story)]
    .concat(cards.map(c => `${c.title}: ${c.body}`))
    .concat(facts.slice(0, 8).map(f => '- ' + f))
    .filter(Boolean).join('\n').slice(0, 5500);
  return {
    subject: opts.subject, reward: opts.reward,
    key: [opts.subject, opts.world && opts.world.id, lesson.id].join('|'),
    title: plain(lesson.title) || 'this lesson', worldName: plain(opts.world && opts.world.name),
    cards, notes, qa: qa.slice(0, 3),
  };
}

window.atlasTeachButton = function(opts){
  try{
    CTX = buildCtx(opts);
    if(!CTX.cards.length && !CTX.notes) return '';
    const best = (loadRec()[CTX.key] || {}).pip || 0;
    const label = best ? `🎓 Teach again · best ${stars(best)}` : '🎓 Teach it back to Pip — earn XP';
    return `<div style="margin-top:18px"><button class="btn" style="background:#ffffff26;color:#fff;border:2px solid #ffffff66;border-radius:14px;padding:12px 20px;font-weight:800;font-size:15px;cursor:pointer" onclick="atlasOpenTeach()">${label}</button>
      <div style="font-size:12px;opacity:.8;margin-top:6px">Explaining it to someone else is the best way to remember it.</div></div>`;
  }catch(e){ console.error('teach button', e); return ''; }
};

/* ---------- overlay shell ---------- */
function injectCss(){
  if(document.getElementById('atlas-teach-css')) return;
  const st = document.createElement('style'); st.id = 'atlas-teach-css';
  st.textContent = `
  #atlas-teach{position:fixed;inset:0;z-index:9999;background:rgba(8,7,15,.9);backdrop-filter:blur(8px);overflow-y:auto;-webkit-overflow-scrolling:touch;color:#f1eefc;font-family:inherit}
  #atlas-teach .at-panel{max-width:600px;margin:0 auto;padding:18px 16px 40px}
  #atlas-teach .at-top{display:flex;align-items:center;gap:10px;margin-bottom:14px}
  #atlas-teach .at-x{border:2px solid #3a3168;border-radius:12px;background:none;color:inherit;padding:6px 12px;font-weight:800;cursor:pointer}
  #atlas-teach .at-tabs{display:flex;gap:6px;flex:1}
  #atlas-teach .at-tab{flex:1;border:2px solid #3a3168;border-radius:14px;background:#1e1938;color:#9a92c2;padding:9px 6px;font-weight:800;font-size:13px;cursor:pointer}
  #atlas-teach .at-tab.on{background:linear-gradient(135deg,#8b7bf0,#22d3ee);color:#08070f;border-color:transparent}
  #atlas-teach .at-card{background:#1e1938;border:2px solid #3a3168;border-radius:20px;padding:16px;margin-bottom:12px}
  #atlas-teach .at-h{font-size:11px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#fbbf24;margin-bottom:8px}
  #atlas-teach .at-pip{display:flex;gap:10px;align-items:flex-start;margin-bottom:12px}
  #atlas-teach .at-av{font-size:34px;line-height:1}
  #atlas-teach .at-bubble{background:#262050;border:2px solid #3a3168;border-radius:6px 18px 18px 18px;padding:11px 14px;font-size:15px;line-height:1.55;flex:1}
  #atlas-teach .at-bubble b{color:#22d3ee}
  #atlas-teach textarea{width:100%;min-height:120px;box-sizing:border-box;background:#120e24;color:#f1eefc;border:2px solid #3a3168;border-radius:14px;padding:12px;font:inherit;font-size:15px;line-height:1.5;resize:vertical}
  #atlas-teach textarea:focus{outline:none;border-color:#8b7bf0}
  #atlas-teach .at-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}
  #atlas-teach .at-btn{border:none;border-radius:14px;padding:12px 18px;font-weight:800;font-size:15px;cursor:pointer;background:linear-gradient(135deg,#8b7bf0,#22d3ee);color:#08070f}
  #atlas-teach .at-btn:disabled{opacity:.4;cursor:not-allowed}
  #atlas-teach .at-ghost{background:#262050;color:#f1eefc;border:2px solid #3a3168}
  #atlas-teach .at-muted{color:#9a92c2;font-size:13px}
  #atlas-teach .at-note{border-left:4px solid #fbbf24;background:#fbbf2418;border-radius:8px;padding:8px 12px;font-size:13px;margin-top:10px}
  #atlas-teach ul{margin:6px 0 0;padding-left:20px;line-height:1.6;font-size:14.5px}
  #atlas-teach .at-stars{font-size:38px;color:#fbbf24;letter-spacing:4px;text-align:center}
  #atlas-teach .at-chip{border:2px solid #3a3168;border-radius:999px;background:#1e1938;color:#f1eefc;padding:7px 12px;font-weight:700;font-size:14px;cursor:pointer}
  #atlas-teach .at-chip.on{background:#8b7bf0;border-color:#8b7bf0;color:#08070f}
  #atlas-teach .at-q{border-top:1px solid #3a3168;padding-top:10px;margin-top:10px}
  #atlas-teach .at-dots span{display:inline-block;width:8px;height:8px;border-radius:50%;background:#8b7bf0;margin:0 2px;animation:atdot 1s infinite}
  #atlas-teach .at-dots span:nth-child(2){animation-delay:.15s}#atlas-teach .at-dots span:nth-child(3){animation-delay:.3s}
  @keyframes atdot{0%,100%{opacity:.25}50%{opacity:1}}`;
  document.head.appendChild(st);
}

window.atlasOpenTeach = function(){
  if(!CTX) return;
  injectCss();
  S = { tab:'pip', phase:'explain', transcript:[], peeked:false, showNotes:false, draft:'', mode:null, verdict:null, reward:null, error:'',
        real:{ who:null, taught:false, marks:{}, shown:{}, mood:null, claimed:false } };
  let el = document.getElementById('atlas-teach');
  if(!el){ el = document.createElement('div'); el.id = 'atlas-teach'; document.body.appendChild(el); }
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', escClose);
  draw();
};
function escClose(e){ if(e.key === 'Escape') atlasCloseTeach(); }
window.atlasCloseTeach = function(){
  stopDictation();
  const el = document.getElementById('atlas-teach'); if(el) el.remove();
  document.body.style.overflow = '';
  document.removeEventListener('keydown', escClose);
  S = null;
};

function draw(){
  const el = document.getElementById('atlas-teach'); if(!el || !S) return;
  const body = S.tab === 'pip' ? drawPip() : drawReal();
  el.innerHTML = `<div class="at-panel">
    <div class="at-top">
      <button class="at-x" onclick="atlasCloseTeach()" aria-label="Close">✕</button>
      <div class="at-tabs">
        <button class="at-tab ${S.tab==='pip'?'on':''}" onclick="atlasTeachTab('pip')">🐣 Teach Pip</button>
        <button class="at-tab ${S.tab==='real'?'on':''}" onclick="atlasTeachTab('real')">🧑‍🤝‍🧑 Teach a person</button>
      </div>
    </div>
    <div class="at-muted" style="margin:0 2px 10px">${esc(SUBJECT_NAMES[CTX.subject] || '')}${CTX.worldName ? ' · ' + esc(CTX.worldName) : ''} · <b style="color:#f1eefc">${esc(CTX.title)}</b></div>
    ${body}</div>`;
  const ta = el.querySelector('textarea');
  if(ta){ ta.value = S.draft; ta.addEventListener('input', () => { S.draft = ta.value; syncSend(); }); syncSend(); }
}
window.atlasTeachTab = function(t){ stopDictation(); S.tab = t; draw(); };

/* ---------- Pip (AI student) ---------- */
function pipBubble(html){ return `<div class="at-pip"><div class="at-av">🐣</div><div class="at-bubble">${html}</div></div>`; }
function syncSend(){
  const b = document.getElementById('at-send'); if(!b || !S) return;
  b.disabled = wordCount(S.draft) < (S.phase === 'explain' ? 8 : 3);
}

function drawPip(){
  if(S.phase === 'thinking'){
    return pipBubble(`<span class="at-dots"><span></span><span></span><span></span></span> <span class="at-muted">Pip is thinking…</span>`);
  }
  if(S.phase === 'verdict') return drawVerdict();
  const explain = S.phase === 'explain';
  const intro = explain
    ? pipBubble(`Hi! I'm <b>Pip</b>, and I've never heard of <b>“${esc(CTX.title)}”</b>. Can you teach me? Pretend I know <b>nothing</b>, use your own words, and give me an example!`)
    : pipBubble(`${esc(S.pipReaction)}<br><br><b>${esc(S.pipQuestion)}</b>`);
  const notes = S.showNotes ? `<div class="at-card" style="margin-top:12px"><div class="at-h">Your notes (peeking caps you at ★★)</div>
      ${CTX.cards.length ? CTX.cards.map(c => `<div style="margin-bottom:8px"><b>${esc(c.title)}</b><div class="at-muted">${esc(c.body)}</div></div>`).join('') : `<div class="at-muted">${esc(CTX.notes)}</div>`}</div>` : '';
  return `${intro}
    ${S.error ? `<div class="at-note">${esc(S.error)}</div>` : ''}
    <textarea placeholder="${explain ? 'Type your explanation… (try: what is it, why does it matter, an example)' : 'Type your answer to Pip…'}"></textarea>
    <div class="at-row">
      <button class="at-btn" id="at-send" onclick="atlasTeachSend()" disabled>${explain ? 'Teach Pip →' : 'Answer Pip →'}</button>
      ${dictationSupported() ? `<button class="at-btn at-ghost" id="at-mic" onclick="atlasTeachMic()">🎤 Speak</button>` : ''}
      <button class="at-btn at-ghost" onclick="atlasTeachPeek()">${S.showNotes ? 'Hide notes' : '👀 Peek at notes'}</button>
    </div>
    <div class="at-muted" style="margin-top:8px">${explain ? 'At least a sentence or two. Teaching from memory (no peeking) can earn ★★★.' : ''}</div>
    ${notes}`;
}
window.atlasTeachPeek = function(){ S.showNotes = !S.showNotes; if(S.showNotes) S.peeked = true; draw(); };

window.atlasTeachSend = async function(){
  if(!S || !CTX) return;
  const text = S.draft.trim();
  if(!text) return;
  stopDictation();
  S.error = '';
  const finalStage = S.phase === 'answer';
  S.transcript.push({ role:'teacher', text });
  S.draft = '';
  S.phase = 'thinking'; draw();
  const stage = finalStage ? 'verdict' : 'followup';
  let out = null, mode = 'ai';
  try{ out = await callAi(stage); }catch(e){ console.warn('Pip AI unavailable, using offline checker:', e.message); }
  if(!S) return;
  if(!out){ out = stage === 'followup' ? localFollowup() : localVerdict(); mode = 'local'; }
  S.mode = S.mode === 'local' ? 'local' : mode;
  if(stage === 'followup'){
    S.pipReaction = out.reaction; S.pipQuestion = out.question;
    S.transcript.push({ role:'pip', text: out.reaction + ' ' + out.question });
    S.phase = 'answer';
  }else{
    finishVerdict(out);
  }
  draw();
};

async function callAi(stage){
  if(location.protocol === 'file:') throw new Error('AI needs the deployed site');
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 25000);
  try{
    const res = await fetch('/api/teach', {
      method:'POST', headers:{ 'Content-Type':'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ stage, lessonTitle: CTX.title, notes: CTX.notes, classId: localStorage.getItem('atlas-class') || '', transcript: S.transcript }),
    });
    if(!res.ok) throw new Error('Server returned ' + res.status);
    const data = await res.json();
    if(stage === 'followup' ? (data.reaction && data.question) : (data.pipSays && data.stars)) return data;
    throw new Error('Malformed reply');
  } finally { clearTimeout(timer); }
}

function finishVerdict(v){
  let n = Math.min(3, Math.max(1, Math.round(+v.stars) || 1));
  if(S.peeked) n = Math.min(n, 2);
  S.verdict = { stars:n, pipSays:v.pipSays, gotRight:v.gotRight || [], missed:v.missed || [], wrong:v.wrong || [] };
  const rec = loadRec(); const cur = rec[CTX.key] || {};
  const prev = cur.pip || 0;
  const dXp = Math.max(0, PIP_XP[n] - PIP_XP[prev]), dCoins = Math.max(0, PIP_COINS[n] - PIP_COINS[prev]);
  if(n > prev){ cur.pip = n; rec[CTX.key] = cur; saveRec(rec); }
  if(dXp || dCoins){ try{ CTX.reward(dXp, dCoins); }catch(e){ console.error('teach reward', e); } }
  S.reward = { xp:dXp, coins:dCoins, improved:n > prev, prev };
  S.phase = 'verdict';
}

function drawVerdict(){
  const v = S.verdict, r = S.reward;
  const list = (title, arr, icon) => arr.length ? `<div class="at-card"><div class="at-h">${title}</div><ul>${arr.map(x => `<li>${icon} ${esc(x)}</li>`).join('')}</ul></div>` : '';
  return `${pipBubble(esc(v.pipSays))}
    <div class="at-card"><div class="at-stars">${stars(v.stars)}</div>
      <div style="text-align:center;margin-top:6px;font-weight:800">${['', 'Good start — keep teaching!', 'Nice teaching!', 'Brilliant teacher!'][v.stars]}</div>
      <div style="text-align:center;margin-top:6px" class="at-muted">${r.xp || r.coins ? `+${r.xp} XP · +${r.coins} 🪙` : (r.prev >= v.stars ? `You already earned ${stars(r.prev)} here — beat it for more XP.` : '')}</div>
      ${S.peeked ? `<div class="at-note">You peeked at your notes, so the top rating is ★★. Try again from memory for ★★★.</div>` : ''}
      ${S.mode === 'local' ? `<div class="at-note">Pip's AI brain is offline right now, so this rating only checks whether your explanation touched the lesson's key ideas. It can't tell if every detail is correct.</div>` : ''}</div>
    ${list('✅ You explained well', v.gotRight, '')}
    ${list('🤔 Pip still wonders about', v.missed, '')}
    ${list('⚠️ Fix this', v.wrong, '')}
    <div class="at-row">
      <button class="at-btn" onclick="atlasTeachRetry()">🔁 Teach again</button>
      <button class="at-btn at-ghost" onclick="atlasTeachTab('real')">Teach a real person →</button>
      <button class="at-btn at-ghost" onclick="atlasCloseTeach()">Done</button>
    </div>`;
}
window.atlasTeachRetry = function(){ S.phase = 'explain'; S.transcript = []; S.peeked = false; S.showNotes = false; S.draft = ''; S.verdict = null; S.mode = null; S.error = ''; draw(); };

/* ---------- offline fallback: key-idea checker ---------- */
const STOP = new Set('about above after again also because been before being between both could does doing down during each from have having here into just like made make many more most much must only other over same should some such than that their them then there these they this those through under very want was were what when where which while will with would your the and are for not you can has had its out use used using one two new'.split(' '));
function terms(text){
  const toks = (String(text).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []);
  const out = new Set();
  toks.forEach(t => {
    const ascii = /^[a-z0-9]+$/.test(t);
    if(ascii && (t.length < 4 || STOP.has(t))) return;
    if(!ascii && t.length < 3) return;
    out.add(ascii ? t.replace(/(ing|ed|es|s)$/, m => (t.length - m.length >= 4 ? '' : m)) : t);
  });
  return out;
}
function coverage(evidence){
  const ev = terms(evidence);
  return CTX.cards.map(c => {
    const keys = [...terms(c.title + ' ' + c.title + ' ' + c.body)].slice(0, 14);
    const hit = keys.filter(k => ev.has(k) || [...ev].some(e => e.length >= 5 && (e.startsWith(k) || k.startsWith(e)))).length;
    return { card:c, hit, total:keys.length, covered: hit >= 2 || (keys.length > 0 && hit / keys.length >= .3) };
  });
}
function teacherText(){ return S.transcript.filter(m => m.role === 'teacher').map(m => m.text).join(' '); }
function isHindi(){ return /[ऀ-ॿ]/.test(teacherText()) || (!teacherText() && /[ऀ-ॿ]/.test(CTX.title)); }
function localFollowup(){
  const cov = coverage(teacherText()), hi = isHindi();
  const got = cov.filter(c => c.covered), miss = cov.filter(c => !c.covered);
  const reaction = got.length ? (hi ? `वाह, मुझे “${got[0].card.title}” समझ आ गया!` : `Ooh, I think I understand “${got[0].card.title}”!`)
                              : (hi ? 'हम्म, मैं थोड़ा उलझ गया… मुख्य बात अभी समझ नहीं आई।' : `Hmm, I'm a little lost… I didn't catch the main idea yet.`);
  const question = miss.length ? (hi ? `लेकिन “${miss[0].card.title}” के बारे में क्या? क्या तुम मुझे वह समझा सकते हो?` : `But what about “${miss[0].card.title}”? Can you explain that part to me?`)
                               : (hi ? 'क्या तुम कोई असली उदाहरण दे सकते हो, ताकि मैं उसे सोच सकूँ?' : `Can you give me a real-life example so I can picture it?`);
  return { reaction, question };
}
function localVerdict(){
  const cov = coverage(teacherText()), wc = wordCount(teacherText()), hi = isHindi();
  const got = cov.filter(c => c.covered), miss = cov.filter(c => !c.covered);
  const ratio = cov.length ? got.length / cov.length : (wc >= 30 ? .6 : .3);
  // Offline we can only see whether key ideas were mentioned, not whether they were right, so ★★★ is reserved for the AI.
  const n = wc < 15 ? 1 : ratio >= .3 ? 2 : 1;
  return {
    stars:n,
    pipSays: n === 2
      ? (hi ? 'मुझे काफ़ी समझ आ गया! तुमने मुख्य बातें छुईं। तीन सितारे तभी मिलते हैं जब Pip का AI दिमाग़ ऑनलाइन हो।' : 'I understand a lot of it now! You touched the big ideas. Pip can only give three stars when its AI brain is online.')
      : (hi ? 'मैं अब भी उलझा हूँ। क्या तुम थोड़ा और विस्तार से फिर समझा सकते हो?' : 'I still feel confused. Can you try explaining it again with more detail?'),
    gotRight: got.slice(0, 3).map(c => c.card.title), missed: miss.slice(0, 3).map(c => c.card.title), wrong: [],
  };
}

/* ---------- voice dictation (optional) ---------- */
function dictationSupported(){ return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
function stopDictation(){ if(recog){ try{ recog.stop(); }catch(e){} recog = null; } const m = document.getElementById('at-mic'); if(m) m.textContent = '🎤 Speak'; }
window.atlasTeachMic = function(){
  if(recog){ stopDictation(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if(!SR) return;
  const r = new SR(); recog = r;
  r.lang = /[ऀ-ॿ]/.test(CTX.title + CTX.notes) ? 'hi-IN' : 'en-IN';
  r.interimResults = false; r.continuous = true;
  const base = S.draft ? S.draft.trim() + ' ' : '';
  r.onresult = ev => {
    const heard = [...ev.results].map(x => x[0].transcript).join(' ');
    S.draft = base + heard; const ta = document.querySelector('#atlas-teach textarea'); if(ta) ta.value = S.draft; syncSend();
  };
  r.onerror = () => stopDictation(); r.onend = () => { if(recog === r){ recog = null; const m = document.getElementById('at-mic'); if(m) m.textContent = '🎤 Speak'; } };
  try{ r.start(); const m = document.getElementById('at-mic'); if(m) m.textContent = '⏹ Stop'; }catch(e){ recog = null; }
};

/* ---------- Teach a real person ---------- */
const WHO = ['👩 Mum', '👨 Dad', '👧 Sibling', '🧑‍🤝‍🧑 Friend', '👵 Grandparent'];
const MOODS = [['😕', 'Tricky'], ['🙂', 'Went OK'], ['😄', 'Nailed it']];
function realReward(){
  const R = S.real, n = CTX.qa.length;
  const right = CTX.qa.filter((_, i) => R.marks[i] === true).length;
  const xp = 15 + (n ? right * 10 : 10) + (R.mood === 2 ? 5 : 0);
  return { xp, coins: Math.round(xp / 2), right };
}
function drawReal(){
  const R = S.real, rec = (loadRec()[CTX.key] || {}).real || 0;
  const answered = CTX.qa.every((_, i) => R.marks[i] !== undefined);
  const ready = R.who && R.taught && answered && R.mood !== null;
  const rw = realReward();
  if(R.claimed){
    return `<div class="at-card" style="text-align:center"><div style="font-size:46px">🏅</div>
      <div class="font-display" style="font-size:22px;font-weight:800;margin:6px 0">Great teaching!</div>
      <div class="at-muted">${R.paid ? `+${R.paid.xp} XP · +${R.paid.coins} 🪙` : 'You already earned this much here — beat your best for more XP.'}</div>
      <div class="at-note" style="text-align:left">Tip: wait a day and ask them to explain it back to you. If they can, it has stuck!</div></div>
      <div class="at-row"><button class="at-btn" onclick="atlasTeachTab('pip')">🐣 Teach Pip too</button><button class="at-btn at-ghost" onclick="atlasCloseTeach()">Done</button></div>`;
  }
  return `<div class="at-card"><div class="at-h">1 · Pick your student</div>
      <div class="at-row" style="margin-top:0">${WHO.map(w => `<button class="at-chip ${R.who===w?'on':''}" onclick="atlasRealWho('${w}')">${w}</button>`).join('')}</div></div>
    <div class="at-card"><div class="at-h">2 · Teach them these ideas — out loud, in your own words</div>
      <ul>${(CTX.cards.length ? CTX.cards.map(c => c.title) : [CTX.title]).map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      <div class="at-note">Do it like a teacher: start with a question, use an everyday example or a quick drawing, then ask them to say it back in their words. No reading from the screen!</div>
      <label style="display:flex;gap:10px;align-items:center;margin-top:12px;font-weight:700;cursor:pointer"><input type="checkbox" ${R.taught?'checked':''} onchange="atlasRealTaught(this.checked)" style="width:20px;height:20px"> I taught it to ${R.who ? esc(R.who.replace(/^\S+\s/, '')) : 'them'}</label></div>
    ${CTX.qa.length ? `<div class="at-card"><div class="at-h">3 · Quiz your student</div><div class="at-muted">Ask these. Did they get it right?</div>
      ${CTX.qa.map((x, i) => `<div class="at-q"><div style="font-weight:700">${i + 1}. ${esc(x.q)}</div>
        ${R.shown[i] ? `<div class="at-muted" style="margin:4px 0">Answer: <b style="color:#22d3ee">${esc(x.a)}</b></div>` : `<button class="at-chip" style="margin-top:6px" onclick="atlasRealShow(${i})">Show answer</button>`}
        <div class="at-row" style="margin-top:6px"><button class="at-chip ${R.marks[i]===true?'on':''}" onclick="atlasRealMark(${i},true)">✅ They got it</button><button class="at-chip ${R.marks[i]===false?'on':''}" onclick="atlasRealMark(${i},false)">🔁 Needs another go</button></div></div>`).join('')}</div>` : ''}
    <div class="at-card"><div class="at-h">${CTX.qa.length ? '4' : '3'} · How did it go?</div>
      <div class="at-row" style="margin-top:0">${MOODS.map((m, i) => `<button class="at-chip ${R.mood===i?'on':''}" onclick="atlasRealMood(${i})">${m[0]} ${m[1]}</button>`).join('')}</div></div>
    <div class="at-row"><button class="at-btn" ${ready?'':'disabled'} onclick="atlasRealClaim()">Claim ${rw.xp} XP${rec ? ' (best so far ' + rec + ')' : ''}</button>
      <span class="at-muted">${ready ? '' : 'Finish each step to claim.'}</span></div>
    <div class="at-muted" style="margin-top:10px">This one runs on trust: be honest, the learning is the reward.</div>`;
}
window.atlasRealWho = w => { S.real.who = w; draw(); };
window.atlasRealTaught = v => { S.real.taught = !!v; draw(); };
window.atlasRealShow = i => { S.real.shown[i] = true; draw(); };
window.atlasRealMark = (i, v) => { S.real.marks[i] = v; draw(); };
window.atlasRealMood = i => { S.real.mood = i; draw(); };
window.atlasRealClaim = function(){
  const rw = realReward(), rec = loadRec(), cur = rec[CTX.key] || {}, prev = cur.real || 0;
  const dXp = Math.max(0, rw.xp - prev), dCoins = Math.max(0, Math.round(rw.xp / 2) - Math.round(prev / 2));
  if(rw.xp > prev){ cur.real = rw.xp; rec[CTX.key] = cur; saveRec(rec); }
  if(dXp || dCoins){ try{ CTX.reward(dXp, dCoins); }catch(e){ console.error('teach reward', e); } }
  S.real.claimed = true; S.real.paid = (dXp || dCoins) ? { xp:dXp, coins:dCoins } : null;
  draw();
};
})();
