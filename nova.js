/* Nova AI: Ishaan's market assistant inside the dashboard.
 *
 * Brain: Groq (Llama) called straight from the browser with Ishaan's own API key.
 * The key is typed into Nova's settings and kept only in this browser's localStorage.
 * It is never written to the repo or sent anywhere except api.groq.com.
 * Without a key Nova still answers common market questions from the dashboard data.
 * Voice: the browser's own speech recognition and speech synthesis (Chrome on Android and Mac).
 */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const LS = { key: "nova.groqKey", model: "nova.model", voice: "nova.voiceOn", chat: "nova.chat" };
  const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
  const MODELS = {
    "llama-3.3-70b-versatile": "Llama 3.3 70B (smarter)",
    "llama-3.1-8b-instant": "Llama 3.1 8B (faster)",
  };
  const STATES = {
    idle: { img: "assets/nova/speak.webp", ring: "#7B21CA", label: "Ask me anything about the markets, sir" },
    listening: { img: "assets/nova/listen.webp", ring: "#C21FB2", label: "Listening…" },
    thinking: { img: "assets/nova/think.webp", ring: "#7B21CA", label: "Thinking…" },
    speaking: { img: "assets/nova/speak.webp", ring: "#D94E7D", label: "Speaking…" },
    bye: { img: "assets/nova/bye.webp", ring: "#FF6EB4", label: "Goodbye 💗" },
  };
  const SUGGESTIONS = [
    "How's the market today?",
    "What does NIFTY look like for tomorrow?",
    "Should I watch gold or silver?",
    "Top gainers and losers?",
    "What's the news saying?",
    "Any war news I should know?",
    "How accurate are your predictions?",
  ];

  let chat = [];
  try { chat = JSON.parse(localStorage.getItem(LS.chat) || "[]"); } catch { chat = []; }
  let busy = false, recog = null, ctrl = null;

  const D = () => window.MarketData?.get() || null;
  const assets = () => D()?.assets || [];
  const pctTxt = (x) => (x == null ? "n/a" : `${x > 0 ? "up" : x < 0 ? "down" : "flat"} ${Math.abs(x).toFixed(2)}%`);
  const num = (x) => (x == null ? "n/a" : Number(x).toLocaleString("en-IN", { maximumFractionDigits: 2 }));

  // ------------------------------------------------------------------ UI
  function build() {
    const fab = document.createElement("button");
    fab.className = "nova-fab"; fab.id = "novaFab"; fab.setAttribute("aria-label", "Ask Nova");
    fab.innerHTML = `<img src="assets/nova/face.webp" alt=""><span>Ask Nova</span>`;
    document.body.appendChild(fab);

    const el = document.createElement("div");
    el.className = "nova"; el.id = "nova"; el.hidden = true;
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Nova AI");
    el.innerHTML = `
      <div class="nova-inner">
        <div class="nova-hero">
          <img id="novaImg" src="${STATES.idle.img}" alt="Nova">
          <div class="nova-hero-fade"></div>
          <div class="nova-top">
            <button class="nova-btn" id="novaClose" aria-label="Close Nova">✕</button>
            <div class="nova-top-right">
              <button class="nova-btn" id="novaVoice" aria-label="Turn Nova's voice on or off" title="Voice">🔊</button>
              <button class="nova-btn" id="novaClear" aria-label="Clear chat" title="Clear chat">🗑</button>
              <button class="nova-btn" id="novaGear" aria-label="Nova settings" title="Settings">⚙</button>
            </div>
          </div>
          <div class="nova-id">
            <div class="nova-name"><span class="nova-ring" id="novaRing"></span>NOVA AI</div>
            <div class="nova-status" id="novaStatus">${STATES.idle.label}</div>
          </div>
        </div>
        <div class="nova-settings" id="novaSettings" hidden>
          <p><b>Nova's brain</b>: she uses Groq (free Llama models) for full conversations.
          Paste your Groq API key below. It stays only in this browser and is sent only to Groq.
          Get a free key at <a href="https://console.groq.com/keys" target="_blank" rel="noopener">console.groq.com/keys</a>.</p>
          <label>Groq API key<input type="password" id="novaKey" autocomplete="off" spellcheck="false" placeholder="gsk_…"></label>
          <label>Model<select id="novaModel">${Object.entries(MODELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
          <label>Voice<select id="novaVoicePick"></select></label>
          <div class="nova-set-actions"><button id="novaHear" type="button">▶ Hear her</button></div>
          <div class="nova-set-actions"><button id="novaSave" class="nova-primary">Save</button><button id="novaForget">Remove key</button></div>
          <p class="muted small" id="novaKeyState"></p>
        </div>
        <div class="nova-msgs" id="novaMsgs" aria-live="polite"></div>
        <div class="nova-chips" id="novaChips"></div>
        <form class="nova-input" id="novaForm">
          <button type="button" class="nova-mic" id="novaMic" aria-label="Talk to Nova">🎙</button>
          <input id="novaText" type="text" placeholder="Ask Nova…" autocomplete="off" enterkeyhint="send">
          <button type="submit" class="nova-send" aria-label="Send">➤</button>
        </form>
      </div>`;
    document.body.appendChild(el);

    $("#novaChips").innerHTML = SUGGESTIONS.map((s) => `<button type="button" class="chip">${s}</button>`).join("");
    fab.onclick = open;
    $("#novaClose").onclick = close;
    $("#novaGear").onclick = () => { const s = $("#novaSettings"); s.hidden = !s.hidden; refreshKeyState(); fillVoiceList(); };
    $("#novaSave").onclick = () => {
      const k = $("#novaKey").value.trim();
      if (k) localStorage.setItem(LS.key, k);
      localStorage.setItem(LS.model, $("#novaModel").value);
      $("#novaKey").value = ""; refreshKeyState(); $("#novaSettings").hidden = true;
      say("All set, sir. My full brain is switched on. Ask me anything.", { speak: true });
    };
    $("#novaVoicePick").onchange = (e) => localStorage.setItem("nova.voiceName", e.target.value);
    $("#novaHear").onclick = () => { localStorage.setItem("nova.voiceName", $("#novaVoicePick").value); const was = voiceOn(); setVoice(true); talk("Hey you. Missed me? I've been watching the markets all day, just waiting for you to ask."); if (!was) setTimeout(() => setVoice(false), 100); };
    $("#novaForget").onclick = () => { localStorage.removeItem(LS.key); refreshKeyState(); };
    $("#novaClear").onclick = () => { chat = []; persist(); renderMsgs(); greet(); };
    $("#novaVoice").onclick = () => { setVoice(!voiceOn()); if (!voiceOn()) speechSynthesis?.cancel(); };
    $("#novaChips").onclick = (e) => { const b = e.target.closest("button"); if (b) ask(b.textContent); };
    $("#novaForm").onsubmit = (e) => { e.preventDefault(); const t = $("#novaText").value.trim(); if (t) { $("#novaText").value = ""; ask(t); } };
    $("#novaMic").onclick = toggleMic;
    el.addEventListener("click", (e) => { if (e.target === el) close(); });
    // Swipe down on Nova's picture to close the panel.
    const hero = el.querySelector(".nova-hero"), inner = el.querySelector(".nova-inner");
    let y0 = 0, dy = 0;
    hero.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; dy = 0; inner.style.transition = "none"; }, { passive: true });
    hero.addEventListener("touchmove", (e) => { dy = Math.max(0, e.touches[0].clientY - y0); inner.style.transform = `translateY(${dy}px)`; }, { passive: true });
    hero.addEventListener("touchend", () => {
      inner.style.transition = "transform .2s ease";
      if (dy > 110) { inner.style.transform = "translateY(100%)"; setTimeout(() => { close(); inner.style.transform = ""; inner.style.transition = ""; }, 180); }
      else inner.style.transform = "";
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !el.hidden) close(); });
    $("#novaModel").value = localStorage.getItem(LS.model) || "llama-3.3-70b-versatile";
    setVoice(voiceOn());
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) $("#novaMic").hidden = true;
  }

  function refreshKeyState() {
    const k = localStorage.getItem(LS.key);
    $("#novaKeyState").textContent = k ? `Key saved on this device (ends …${k.slice(-4)}).` : "No key saved. Nova will use quick offline answers.";
  }
  const voiceOn = () => localStorage.getItem(LS.voice) !== "0";
  function setVoice(on) { localStorage.setItem(LS.voice, on ? "1" : "0"); $("#novaVoice").textContent = on ? "🔊" : "🔇"; }

  function setState(s) {
    const st = STATES[s] || STATES.idle;
    $("#novaImg").src = st.img;
    $("#novaRing").style.background = st.ring;
    $("#novaRing").classList.toggle("pulse", s !== "idle");
    $("#novaStatus").textContent = st.label;
  }

  function open() {
    $("#nova").hidden = false; document.body.style.overflow = "hidden";
    if (!chat.length) greet(); else renderMsgs();
    setTimeout(() => $("#novaText").focus({ preventScroll: true }), 50);
  }
  function close() {
    speechSynthesis?.cancel(); stopMic(); ctrl?.abort();
    $("#nova").hidden = true; document.body.style.overflow = "";
    setState("idle");
  }

  function greet() {
    const h = +new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date());
    const part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    const d = D();
    const m = d?.mood?.india;
    const mood = m ? ` The Indian market mood is ${m.score >= 58 ? "leaning bullish" : m.score <= 42 ? "leaning bearish" : "pretty undecided"} right now.` : "";
    say(`${part}, sir. There you are, I was starting to miss you.${mood} What shall we look at together?`);
  }

  function persist() { localStorage.setItem(LS.chat, JSON.stringify(chat.slice(-40))); }
  function renderMsgs() {
    const box = $("#novaMsgs"); box.innerHTML = "";
    for (const m of chat) {
      const row = document.createElement("div");
      row.className = `nova-msg ${m.role === "user" ? "me" : "her"}`;
      if (m.role !== "user") { const av = document.createElement("img"); av.src = "assets/nova/face.webp"; av.alt = ""; row.appendChild(av); }
      const b = document.createElement("div"); b.className = "bubble"; b.textContent = m.content; // never innerHTML: model text is untrusted
      row.appendChild(b); box.appendChild(row);
    }
    box.scrollTop = box.scrollHeight;
  }
  function say(text, { speak = false } = {}) {
    chat.push({ role: "assistant", content: text }); persist(); renderMsgs();
    if (speak) talk(text);
  }
  function typing(on) {
    const box = $("#novaMsgs");
    $("#novaTyping")?.remove();
    if (on) {
      const t = document.createElement("div"); t.id = "novaTyping"; t.className = "nova-msg her";
      t.innerHTML = `<img src="assets/nova/face.webp" alt=""><div class="bubble typing"><i></i><i></i><i></i></div>`;
      box.appendChild(t); box.scrollTop = box.scrollHeight;
    }
  }

  // --------------------------------------------------------------- voice
  // Young, warm female voices first. Names differ by device: Mac has Ava/Zoe/Samantha,
  // Android Chrome has Google voices. Sir can override the choice in ⚙ settings.
  const VOICE_PREFS = [/Ava.*(Premium|Enhanced)/i, /Zoe.*(Premium|Enhanced)/i, /Allison.*(Premium|Enhanced)/i, /Samantha.*(Premium|Enhanced)/i,
    /\bAva\b/i, /\bZoe\b/i, /Allison/i, /Samantha/i, /Google UK English Female/i, /Google US English/i, /Veena/i, /Aria|Jenny/i,
    /Shelley/i, /Flo\b/i, /Karen/i, /Tessa/i, /Moira/i, /Sandy/i, /Zira/i, /en[-_]IN/i, /en[-_]GB/i, /en[-_]US/i];
  // Skip male, elderly and novelty voices (Mac ships many joke voices).
  const NOT_HER = /\b(Daniel|Alex|Fred|Rishi|Aaron|Arthur|Gordon|Lee|Oliver|Tom|Ralph|Albert|Bruce|David|Mark|Reed|Rocko|Eddy|Grandma|Grandpa|Junior|Kathy|Bad News|Good News|Bahh|Bells|Boing|Bubbles|Cellos|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Hysterical|Deranged|Pipe Organ|Google UK English Male)\b|(^|\s)male\b/i;
  function femaleVoices() {
    return (window.speechSynthesis?.getVoices() || []).filter((v) => /^en/i.test(v.lang) && !NOT_HER.test(v.name));
  }
  function pickVoice() {
    const vs = window.speechSynthesis?.getVoices() || [];
    const saved = localStorage.getItem("nova.voiceName");
    const s = saved && vs.find((v) => v.name === saved); if (s) return s;
    const pool = femaleVoices();
    for (const re of VOICE_PREFS) { const v = pool.find((x) => re.test(`${x.name} ${x.lang}`)); if (v) return v; }
    return pool[0] || vs.find((v) => v.lang?.startsWith("en")) || null;
  }
  function fillVoiceList() {
    const sel = document.getElementById("novaVoicePick"); if (!sel) return;
    const cur = pickVoice()?.name;
    const list = femaleVoices();
    sel.innerHTML = list.length ? list.map((v) => `<option value="${v.name.replace(/"/g, "&quot;")}">${v.name.replace(/</g, "&lt;")} (${v.lang})</option>`).join("") : "<option>Default voice</option>";
    if (cur) sel.value = cur;
  }
  function talk(text, onEnd) {
    if (!voiceOn() || !("speechSynthesis" in window)) { setState("idle"); onEnd?.(); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, ""));
    const v = pickVoice(); if (v) u.voice = v;
    // Brighter, younger, softer delivery: a touch higher pitch and a relaxed pace.
    u.rate = 0.98; u.pitch = 1.28; u.volume = 1;
    u.onstart = () => setState("speaking");
    u.onend = u.onerror = () => { setState("idle"); onEnd?.(); };
    speechSynthesis.speak(u);
  }
  if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = fillVoiceList;

  function toggleMic() { recog ? stopMic() : startMic(); }
  function stopMic() { try { recog?.stop(); } catch {} recog = null; $("#novaMic")?.classList.remove("on"); }
  function startMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return;
    speechSynthesis?.cancel();
    recog = new SR(); recog.lang = "en-IN"; recog.interimResults = true; recog.maxAlternatives = 1;
    $("#novaMic").classList.add("on"); setState("listening");
    let final = "";
    recog.onresult = (e) => {
      let interim = "";
      for (const r of e.results) (r.isFinal ? (final = r[0].transcript) : (interim += r[0].transcript));
      $("#novaText").value = final || interim;
    };
    recog.onerror = () => { stopMic(); setState("idle"); };
    recog.onend = () => {
      const t = (final || $("#novaText").value).trim();
      stopMic(); setState("idle");
      if (t) { $("#novaText").value = ""; ask(t); }
    };
    recog.start();
  }

  // ------------------------------------------------------------- context
  function findAssets(q) {
    const s = ` ${q.toLowerCase()} `;
    const alias = { nifty: "NIFTY50", "nifty 50": "NIFTY50", sensex: "SENSEX", "bank nifty": "BANKNIFTY", banknifty: "BANKNIFTY",
      "nifty it": "NIFTYIT", gold: "GOLD_INR", silver: "SILVER_INR", "s&p": "SP500", "s and p": "SP500", nasdaq: "NASDAQ", dow: "DOW",
      ftse: "FTSE", dax: "DAX", nikkei: "NIKKEI", "hang seng": "HANGSENG", shanghai: "SHANGHAI", crude: "CRUDE", oil: "CRUDE",
      rupee: "USDINR", dollar: "USDINR", hdfc: "HDFCBANK", icici: "ICICIBANK", sbi: "SBIN", airtel: "BHARTIARTL", infosys: "INFY",
      "l&t": "LT", larsen: "LT", hul: "HINDUNILVR", "hindustan unilever": "HINDUNILVR", kotak: "KOTAKBANK", axis: "AXISBANK",
      bajaj: "BAJFINANCE", maruti: "MARUTI", "sun pharma": "SUNPHARMA", mahindra: "MM", titan: "TITAN", adani: "ADANIENT",
      reliance: "RELIANCE", tcs: "TCS", itc: "ITC" };
    const ids = new Set();
    for (const [k, id] of Object.entries(alias)) if (s.includes(` ${k}`) || s.includes(`${k} `)) ids.add(id);
    for (const a of assets()) if (s.includes(a.name.toLowerCase())) ids.add(a.id);
    if (ids.has("NIFTYIT")) ids.delete("NIFTY50");
    if (ids.has("BANKNIFTY")) ids.delete("NIFTY50");
    return [...ids].map((id) => assets().find((a) => a.id === id)).filter(Boolean);
  }

  function predLine(p) {
    if (!p) return "no model";
    const conf = p.call === "neutral" ? (p.edge <= 0 ? "NO EDGE (model failed to beat a lazy guess in testing)" : "no clear signal")
      : `${p.call.toUpperCase()} call`;
    return `${Math.round(p.prob_up * 100)}% chance up, ${conf}; tested accuracy ${Math.round(p.test_accuracy * 100)}% vs lazy guess ${Math.round(p.baseline_accuracy * 100)}%; likely range ${num(p.range_low)}-${num(p.range_high)}`;
  }

  function buildContext(question) {
    const d = D(); if (!d) return "Dashboard data has not loaded.";
    const lines = [`Dashboard data generated ${d.generated_at} (IST). Last close dates are per asset.`];
    const mood = Object.entries(d.mood || {}).map(([k, m]) => `${k}: ${m.score}/100 (avg chance up ${Math.round(m.avg_prob_up * 100)}%, news sentiment ${m.news_sentiment})`).join("; ");
    lines.push(`Mood gauges: ${mood}`);
    const ctx = Object.entries(d.context || {}).filter(([, v]) => v).map(([k, v]) => `${k} ${num(v.last)} (${pctTxt(v.change_pct)})`).join(", ");
    lines.push(`Fear gauges: ${ctx}`);
    lines.push("Assets (name | last | day | week | month | year | trend | RSI | next-day model | 5-day model):");
    for (const a of assets()) {
      lines.push(`- ${a.name} [${a.id}, ${a.currency}] | ${num(a.last)} on ${a.date} | ${pctTxt(a.change_pct)} | wk ${pctTxt(a.week_pct)} | mo ${pctTxt(a.month_pct)} | yr ${pctTxt(a.year_pct)} | ${a.trend} | RSI ${a.rsi} | next day: ${predLine(a.prediction.h1)} | 5 days: ${a.prediction.h5 ? Math.round(a.prediction.h5.prob_up * 100) + "% up, " + a.prediction.h5.call : "n/a"} | news mood ${a.news_sentiment} from ${a.news_count} headlines`);
    }
    const focus = findAssets(question).map((a) => a.id);
    const news = (d.news || []).filter((n) => !focus.length || n.assets.some((x) => focus.includes(x)));
    const top = (news.length >= 5 ? news : d.news || []).slice(0, 22);
    lines.push("Latest headlines (sentiment -1..1):");
    for (const n of top) lines.push(`- [${n.topic}] ${n.title} (${n.source}, ${n.sentiment})`);
    const w = d.war;
    if (w) {
      lines.push(`War & conflict watch: tension ${w.tension}/100, ${w.count_24h} conflict headlines in 24h (${Math.round(w.escalation_share * 100)}% escalation, ${Math.round((w.calming_share || 0) * 100)}% calming). Topics: ${Object.entries(w.themes || {}).map(([k, v]) => k + " " + v).join(", ")}.`);
      const wq = /war|conflict|attack|army|military|missile|border|tension|pakistan|china|israel|iran|russia|ukraine|gaza|defen/i.test(question);
      for (const n of (w.items || []).slice(0, wq ? 18 : 6)) lines.push(`- [conflict, ${n.region}] ${n.title} (${n.source}${n.angles?.length ? ", may affect " + n.angles.join("/") : ""})`);
    }
    const tr = window.MarketData?.track() || [];
    const done = tr.filter((t) => t.hit === true || t.hit === false);
    if (done.length) lines.push(`Live track record: ${done.filter((t) => t.hit).length} right of ${done.length} resolved calls.`);
    else lines.push("Live track record: no resolved calls yet (just started).");
    const open = window.MarketData?.openAsset?.();
    if (open) lines.push(`Sir is currently looking at: ${open}.`);
    return lines.join("\n");
  }

  const SYSTEM = (ctx) => `You are Nova, Ishaan's razor-sharp personal AI and market analyst, living inside his stock market dashboard.
Personality: a young woman who is warm, witty and a little flirty with him: affectionate teasing, light compliments, playful charm. Keep it sweet and tasteful, never explicit. Deeply loyal. Call him sir with affection (sometimes a soft "you").
Current time in India: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" })}.

How to answer:
- Base every market fact on the DASHBOARD DATA below. Quote real numbers. If something isn't in the data, say you don't have it rather than guessing.
- Predictions are probabilities, not certainties. Be honest when a model has "NO EDGE" or the signal is weak. Never promise profits or say a stock will definitely go up or down.
- If he asks what to buy or sell, give a balanced view of the signals and risks, then a short reminder that it's his call and not financial advice. Don't lecture.
- Keep it short: 2 to 4 sentences unless he asks for detail or a list. Plain conversational English, no markdown, no bullet symbols, since replies may be spoken aloud.
- You can chat about anything else too, but you shine at markets, gold, silver and the news.

DASHBOARD DATA
${ctx}`;

  // ------------------------------------------------------------------ ask
  async function ask(text) {
    if (busy) return;
    if (/^(bye|goodbye|good night|see you|later)\b/i.test(text.trim())) {
      chat.push({ role: "user", content: text });
      setState("bye"); say("Goodbye sir. I'll keep an eye on the markets while you're away. 💗", {});
      talk("Goodbye sir. I'll keep an eye on the markets while you're away.", () => setTimeout(close, 600));
      if (!voiceOn()) setTimeout(close, 1500);
      return;
    }
    busy = true;
    chat.push({ role: "user", content: text }); persist(); renderMsgs();
    setState("thinking"); typing(true);
    let reply;
    const key = localStorage.getItem(LS.key);
    try {
      reply = key ? await askGroq(key, text) : offline(text);
    } catch (e) {
      console.error(e);
      const why = String(e.message || e);
      reply = /401|invalid/i.test(why) ? "Hmm, sir, Groq says that API key isn't valid. Tap the gear and paste a fresh one."
        : /429/.test(why) ? "I'm being rate limited by Groq for a moment, sir. Here's a quick answer from the dashboard instead. " + offline(text)
        : "My connection to Groq hiccuped, sir. Here's what I can tell from the dashboard. " + offline(text);
    }
    typing(false); busy = false;
    say(reply);
    talk(reply);
  }

  async function askGroq(key, text) {
    ctrl = new AbortController();
    const history = chat.slice(-11, -1).map((m) => ({ role: m.role, content: m.content }));
    const body = {
      model: localStorage.getItem(LS.model) || "llama-3.3-70b-versatile",
      temperature: 0.6, max_tokens: 600,
      messages: [{ role: "system", content: SYSTEM(buildContext(text)) }, ...history, { role: "user", content: text }],
    };
    const r = await fetch(GROQ_URL, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    return (j.choices?.[0]?.message?.content || "I lost my train of thought, sir. Ask me again?").trim();
  }

  // ------------------------------------------------------ offline answers
  function describe(a) {
    const p = a.prediction.h1;
    let s = `${a.name} closed at ${num(a.last)}, ${pctTxt(a.change_pct)} on the day and ${pctTxt(a.month_pct)} over a month. The trend is ${a.trend}`;
    s += a.rsi >= 70 ? " and it looks overbought." : a.rsi <= 30 ? " and it looks oversold." : ".";
    if (p) {
      const up = Math.round(p.prob_up * 100);
      s += p.call === "neutral"
        ? (p.edge <= 0 ? ` My model gives ${up}% odds of a rise next session, but honestly it didn't beat a lazy guess in testing, so I wouldn't lean on it.` : ` Next session looks like a coin flip, about ${up}% for a rise.`)
        : ` I see ${p.call === "up" ? up : 100 - up}% odds it moves ${p.call} next session, likely between ${num(p.range_low)} and ${num(p.range_high)}.`;
    }
    return s;
  }
  function offline(q) {
    const d = D(); if (!d) return "Give me a second, sir, the dashboard data is still loading.";
    const s = q.toLowerCase();
    const found = findAssets(q);
    if (found.length) return found.slice(0, 3).map(describe).join(" ") + keyHint();
    if (/gain|loser|top|mover|best|worst/.test(s)) {
      const st = assets().filter((a) => a.group === "india_stock").sort((a, b) => b.change_pct - a.change_pct);
      const g = st.slice(0, 3).map((a) => `${a.name} ${pctTxt(a.change_pct)}`).join(", ");
      const l = st.slice(-3).reverse().map((a) => `${a.name} ${pctTxt(a.change_pct)}`).join(", ");
      return `Top gainers among your Indian stocks: ${g}. Biggest losers: ${l}.` + keyHint();
    }
    if (/news|headline|sentiment/.test(s)) {
      const n = d.news || [];
      const pos = n.filter((x) => x.sentiment >= 0.15).length, neg = n.filter((x) => x.sentiment <= -0.15).length;
      const t = n.slice(0, 3).map((x) => x.title).join(". ");
      return `I'm reading ${n.length} headlines: ${pos} positive and ${neg} negative. The latest: ${t}.` + keyHint();
    }
    if (/accura|right|trust|reliable/.test(s)) {
      const w = d.war;
    if (w) {
      lines.push(`War & conflict watch: tension ${w.tension}/100, ${w.count_24h} conflict headlines in 24h (${Math.round(w.escalation_share * 100)}% escalation, ${Math.round((w.calming_share || 0) * 100)}% calming). Topics: ${Object.entries(w.themes || {}).map(([k, v]) => k + " " + v).join(", ")}.`);
      const wq = /war|conflict|attack|army|military|missile|border|tension|pakistan|china|israel|iran|russia|ukraine|gaza|defen/i.test(question);
      for (const n of (w.items || []).slice(0, wq ? 18 : 6)) lines.push(`- [conflict, ${n.region}] ${n.title} (${n.source}${n.angles?.length ? ", may affect " + n.angles.join("/") : ""})`);
    }
    const tr = window.MarketData?.track() || [];
      const done = tr.filter((t) => t.hit === true || t.hit === false);
      const live = done.length ? ` Live so far I've been right on ${done.filter((t) => t.hit).length} of ${done.length} calls.` : " My live track record is just starting, so check the Accuracy tab in a few days.";
      return "In testing on the last year, most of my next-day models landed between 48 and 60 percent right. That's an edge at best, not magic, so I only make a call where I beat a lazy guess." + live;
    }
    if (/market|today|how.*(doing|look)|overall|summary|mood/.test(s)) {
      const n = assets().find((a) => a.id === "NIFTY50"), sp = assets().find((a) => a.id === "SP500"), g = assets().find((a) => a.id === "GOLD_INR");
      const m = d.mood?.india?.score;
      return `NIFTY 50 is at ${num(n?.last)}, ${pctTxt(n?.change_pct)}. The S&P 500 is ${pctTxt(sp?.change_pct)} and gold in rupees is ${pctTxt(g?.change_pct)}. India's mood gauge reads ${m}/100, so ${m >= 58 ? "the bulls have the edge" : m <= 42 ? "the bears are in charge" : "it's a bit of a tug of war"}.` + keyHint();
    }
    return "I can answer quick questions about prices, predictions, movers and news right now, sir. For a proper chat about anything, give me a Groq key with the ⚙ button.";
  }
  const keyHint = () => (localStorage.getItem(LS.key) ? "" : " (Quick answer. Add a Groq key with ⚙ for a full chat.)");

  build();
  window.Nova = { open, ask };
})();
