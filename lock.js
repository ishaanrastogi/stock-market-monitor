/* Simple PIN lock. This is a casual lock for a public site: the page code and data files
   are public, so it keeps out casual visitors, not a determined person. Only a salted
   SHA-256 hash of the PIN is stored here, never the PIN itself. */
(() => {
  "use strict";
  const HASH = "2edff5307929ae4f9cdc7d6268c7ab38fb6d6a05867acf9c807a5c7f4adcb7e8";
  const SALT = "ishaan-dashboard:";
  const KEY = "lock.ok";
  const root = document.documentElement;
  if (localStorage.getItem(KEY) === HASH) return;
  root.classList.add("locked");

  async function sha(t) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  function build() {
    const el = document.createElement("div");
    el.className = "lock"; el.id = "lock";
    el.innerHTML = `
      <form class="lock-box" id="lockForm" autocomplete="off">
        <img src="assets/nova/face.webp" alt="" class="lock-face">
        <h1>Ishaan's Dashboard</h1>
        <p class="muted">Enter your PIN to continue</p>
        <input id="lockPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="current-password" aria-label="PIN" placeholder="••••••">
        <p class="lock-err" id="lockErr" aria-live="assertive"></p>
        <button type="submit">Unlock</button>
      </form>`;
    document.body.appendChild(el);
    const pin = el.querySelector("#lockPin");
    setTimeout(() => pin.focus(), 50);
    let tries = 0;
    el.querySelector("#lockForm").onsubmit = async (e) => {
      e.preventDefault();
      if ((await sha(SALT + pin.value.trim())) === HASH) {
        localStorage.setItem(KEY, HASH);
        root.classList.remove("locked"); el.remove();
      } else {
        tries++;
        el.querySelector("#lockErr").textContent = "Wrong PIN, try again.";
        el.querySelector(".lock-box").classList.remove("shake"); void el.offsetWidth; el.querySelector(".lock-box").classList.add("shake");
        pin.value = ""; pin.focus();
        if (tries >= 5) { pin.disabled = true; setTimeout(() => { pin.disabled = false; tries = 0; pin.focus(); }, 30000); el.querySelector("#lockErr").textContent = "Too many tries. Wait 30 seconds."; }
      }
    };
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", build) : build();
  window.lockDashboard = () => { localStorage.removeItem(KEY); location.reload(); };
})();
