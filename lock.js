/* PIN lock. Locks on every open, when the lock button is tapped, and whenever the app
   is left (switching apps, tabs, or the screen turning off).
   This is a casual lock for a public site: the page code and data files are public, so it
   keeps out casual visitors, not a determined person. Only a salted SHA-256 hash of the
   PIN is stored here, never the PIN itself. */
(() => {
  "use strict";
  const HASH = "2edff5307929ae4f9cdc7d6268c7ab38fb6d6a05867acf9c807a5c7f4adcb7e8";
  const SALT = "ishaan-dashboard:";
  const root = document.documentElement;
  let el = null, tries = 0, waitUntil = 0, clock = null;
  function tick() {
    if (!el) return;
    const now = new Date();
    el.querySelector("#lockClock").textContent = now.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
    el.querySelector("#lockDate").textContent = now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  }
  function dots() {
    if (!el) return;
    const n = el.querySelector("#lockPin").value.length;
    el.querySelector("#lockDots").innerHTML = Array.from({ length: Math.max(6, n) }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");
  }
  root.classList.add("locked");                       // locked from the very first paint
  localStorage.removeItem("lock.ok");                 // forget the old "remember this device" flag

  async function sha(t) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  function lock() {
    root.classList.add("locked");
    try { window.speechSynthesis?.cancel(); } catch {}
    document.querySelector("#novaClose")?.click();   // close Nova so she stops listening/talking
    if (el) { focusPin(); return; }
    el = document.createElement("div");
    el.className = "lock"; el.id = "lock";
    el.innerHTML = `
      <form class="lock-box" autocomplete="off">
        <div class="lock-clock" id="lockClock"></div>
        <div class="lock-date" id="lockDate"></div>
        <img src="assets/icon.svg" alt="" class="lock-logo">
        <h1>Ishaan's Dashboard</h1>
        <p class="muted">Enter PIN</p>
        <div class="lock-dots" id="lockDots" aria-hidden="true"></div>
        <input id="lockPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="off" aria-label="PIN">
        <p class="lock-err" id="lockErr" aria-live="assertive"></p>
        <div class="lock-pad">${[1,2,3,4,5,6,7,8,9,"",0,"⌫"].map((k) => k === "" ? "<span></span>" : `<button type="button" data-k="${k}" aria-label="${k === "⌫" ? "Delete" : k}">${k}</button>`).join("")}</div>
      </form>`;
    document.body.appendChild(el);
    el.querySelector("form").onsubmit = submit;
    const pinEl = el.querySelector("#lockPin");
    pinEl.addEventListener("input", () => { pinEl.value = pinEl.value.replace(/\D/g, ""); dots(); if (pinEl.value.length === 6) submit(); });
    el.querySelector(".lock-pad").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      pinEl.value = b.dataset.k === "⌫" ? pinEl.value.slice(0, -1) : (pinEl.value + b.dataset.k).slice(0, 12);
      dots(); if (pinEl.value.length === 6) submit();
    });
    tick(); clearInterval(clock); clock = setInterval(tick, 1000); dots();
    focusPin();
  }
  // Only pop the phone keyboard on devices without touch; phones use the on-screen keypad.
  function focusPin() { if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => el?.querySelector("#lockPin")?.focus(), 60); }

  async function submit(e) {
    e?.preventDefault();
    const pin = el.querySelector("#lockPin"), err = el.querySelector("#lockErr");
    if (Date.now() < waitUntil) { err.textContent = "Too many tries. Wait a few seconds."; return; }
    if ((await sha(SALT + pin.value.trim())) === HASH) {
      tries = 0; clearInterval(clock); el.remove(); el = null; root.classList.remove("locked");
      return;
    }
    tries++;
    pin.value = ""; dots();
    err.textContent = "Wrong PIN, try again.";
    const box = el.querySelector(".lock-box"); box.classList.remove("shake"); void box.offsetWidth; box.classList.add("shake");
    if (tries >= 5) { waitUntil = Date.now() + 30000; tries = 0; err.textContent = "Too many tries. Wait 30 seconds."; }
    focusPin();
  }

  // Lock whenever the app is left: app switch, tab switch, screen off, or page closed.
  document.addEventListener("visibilitychange", () => { if (document.hidden) lock(); });
  window.addEventListener("pagehide", lock);
  window.addEventListener("pageshow", (e) => { if (e.persisted) lock(); }); // back/forward cache

  window.lockDashboard = lock;
  // Wire the 🔒 button in the header (works on touch and mouse).
  const wire = () => {
    const b = document.getElementById("lockBtn");
    if (b && !b.dataset.wired) { b.dataset.wired = "1"; b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); lock(); }); }
  };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", wire) : wire();
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", lock) : lock();
})();
