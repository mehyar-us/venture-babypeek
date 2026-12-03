// BabyPeek frontend — FREE SWEEP (2026-12-02): upload → free portrait →
// email capture (free claim) → everything unlocked free: Deluxe extras,
// Couple Pack variations and the Age Progression Pack. The legacy paid
// checkout/upsell functions below stay in the file for past buyers'
// return links (?token= / ?agepack_token=) but are no longer wired to
// the main flow.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const views = ["view-upload", "view-loading", "view-free", "view-unlocked"];
  const LS_GID = "babypeek_gid";
  const LS_EMAIL = "babypeek_email";
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  let photo1 = null, photo2 = null, gid = localStorage.getItem(LS_GID) || null;

  // Halloween seasonal mode — server-side flag gates the costume-bonus copy
  // family. Fetched from /api/config on load; defaults OFF (safe): if the
  // fetch fails or the flag is off, the page is exactly the pre-pivot page.
  let HALLOWEEN = false;
  let payMode = false; // true once a render completes in pay-mode (FREE_FIRST=false)
  function deluxePitchLede() {
    const base = "Our AI dreamed up your baby from your two photos. Everything is included with this portrait: the full portrait in HD, 2 bonus variations, your baby at 5 & 15, the Couple Pack variations and the full Age Progression timeline — one click while you're signed in unlocks it all.";
    return HALLOWEEN ? base + " PLUS 3 Halloween costume looks 🎃." : base;
  }
  function applyHalloweenCopy() {
    if (!HALLOWEEN) return;
    const li = $("deluxe-halloween");
    if (li) li.hidden = false;
    const ts = $("teaser-halloween");
    if (ts) ts.hidden = false;
    const pl = $("price-halloween");
    if (pl) pl.hidden = false;
    // The pay-mode lede may already have been set at render-ready — re-apply.
    if (payMode) {
      const lede = document.querySelector("#view-free p.lede");
      if (lede) lede.textContent = deluxePitchLede();
    }
  }
  fetch("/api/config", { cache: "no-store" })
    .then((r) => r.json())
    .then((d) => { if (d && d.halloween) { HALLOWEEN = true; applyHalloweenCopy(); } })
    .catch(() => {});

  // Meta Purchase events — fired once per paid unlock (dedupe per generation id).
  const purchaseFired = new Set();

  // Meta Lead events — fired once per completed free render (dedupe per
  // generation id). Closes the mid-funnel gap between PageView and
  // InitiateCheckout: gives the Meta fork a conversion-ready event
  // (Lead objective) and feeds the 10/7 kill-clock adjudication.
  const leadFired = new Set();

  // ---- share-visit tracking: closes the share-loop measurement gap.
  //    A share recipient lands on ?utm_source=babypeek_share&utm_medium=webshare —
  //    this fires once per load so the viral leg is visible in Events Manager
  //    (share k-factor = ShareVisit events / BabyPeekShare events). No PII.
  try {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("utm_source") === "babypeek_share") {
      window.fbq && fbq("trackCustom", "BabyPeekShareVisit", { medium: qs.get("utm_medium") || "webshare" });
    }
  } catch {}

  function show(name) {
    views.forEach((v) => $(v).classList.toggle("active", v === name));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function err(id, msg) {
    const el = $(id);
    el.textContent = msg || "";
    el.hidden = !msg;
  }

  // ---- photo pickers: preview + downscale to max 1024px (saves AI tokens) ----
  function bindPicker(inputId, prevId, upId, set) {
    const input = $(inputId);
    input.addEventListener("change", () => {
      const f = input.files && input.files[0];
      if (!f) return;
      if (!f.type.startsWith("image/")) { err("upload-error", "Please pick an image file."); return; }
      const img = new Image();
      const objUrl = URL.createObjectURL(f);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        const MAX = 1024;
        const scale = Math.min(1, MAX / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((blob) => {
          if (!blob) { err("upload-error", "Could not read that photo — try another."); return; }
          set(blob);
          const prev = $(prevId);
          prev.src = URL.createObjectURL(blob);
          prev.hidden = false;
          $(upId).classList.add("filled");
          $(upId).querySelector(".uplus").style.display = "none";
          $(upId).querySelector(".ulabel").style.display = "none";
          err("upload-error", "");
          $("btn-generate").disabled = !(photo1 && photo2);
        }, "image/jpeg", 0.9);
      };
      img.onerror = () => err("upload-error", "Could not read that photo — try another.");
      img.src = objUrl;
    });
  }
  bindPicker("photo1", "prev1", "up1", (b) => (photo1 = b));
  bindPicker("photo2", "prev2", "up2", (b) => (photo2 = b));

  // ---- FREEMIUM GATE (2026-12-03) ----
  // Sign in with Google gates the working surface. ME mirrors
  // GET /api/auth/me: { signed_in, email, name, covered, uses_used,
  // free_uses, uses_left }. The auth bar, the visible uses-left
  // counter and the quiet paywall all render from it.
  let ME = null;
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  async function refreshMe() {
    try {
      const r = await fetch("/api/auth/me", { credentials: "same-origin" });
      ME = r.ok ? await r.json() : { signed_in: false };
    } catch { ME = { signed_in: false }; }
    renderAuth();
    return ME;
  }
  function renderAuth() {
    const bar = $("auth-bar");
    const strip = $("gate-strip");
    const fd = $("btn-frontdoor");
    const signedIn = !!(ME && ME.signed_in);
    if (bar) {
      if (!signedIn) {
        bar.innerHTML = '<a class="top-cta" id="btn-signin" href="/api/oauth/google?next=/">Sign in with Google — Free</a>';
      } else {
        const who = escapeHtml(ME.name ? String(ME.name).split(" ")[0] : ME.email);
        bar.innerHTML =
          '<span class="auth-chip">👋 Hi, ' + who + "</span>" +
          '<button type="button" class="auth-out" id="btn-signout">Sign out</button>';
        $("btn-signout").addEventListener("click", async () => {
          try { await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" }); } catch {}
          location.reload();
        });
      }
    }
    if (fd) {
      if (signedIn) { fd.textContent = "👶 Make My Baby — Free!"; fd.setAttribute("href", "#app"); }
      else { fd.textContent = "👶 Meet Your Future Baby — Free!"; fd.setAttribute("href", "/api/oauth/google?next=/"); }
    }
    if (strip) {
      strip.hidden = false;
      if (!signedIn) {
        strip.innerHTML = '🔒 <a href="/api/oauth/google?next=/">Sign in with Google</a> to generate — your first 2 portraits are free.';
      } else if (ME.covered) {
        strip.textContent = "💛 Portrait Pack active — unlimited portraits on your account.";
      } else {
        strip.textContent = "✨ " + ME.uses_left + " of " + ME.free_uses + " free portraits left";
      }
    }
    const who2 = $("unlock-who");
    if (who2) {
      if (signedIn) { who2.hidden = false; who2.textContent = "Signed in as " + ME.email + " — one click, that's it."; }
      else { who2.hidden = true; }
    }
  }
  function showPaywall(d) {
    const pw = $("paywall");
    if (!pw) return;
    pw.hidden = false;
    pw.scrollIntoView({ behavior: "smooth", block: "center" });
    if (ME) { ME.uses_left = 0; if (d && d.uses_used != null) ME.uses_used = d.uses_used; }
    renderAuth();
  }
  async function buyPack(plan, btn) {
    const perr = $("paywall-error");
    if (perr) perr.hidden = true;
    if (!ME || !ME.signed_in) { location.href = "/api/oauth/google?next=/"; return; }
    const buyGid = gid || localStorage.getItem(LS_GID);
    btn.disabled = true;
    try {
      let data;
      if (plan === "agepack") {
        const r = await fetch("/api/checkout-agepack", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: buyGid, email: ME.email }),
        });
        data = await r.json().catch(() => ({}));
      } else {
        const r = await fetch("/api/checkout", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: buyGid, email: ME.email, bump: plan === "portrait-bump" }),
        });
        data = await r.json().catch(() => ({}));
      }
      const target = data && (data.checkout_url || data.url);
      if (target) { location.href = target; return; }
      throw new Error((data && data.error) || "checkout_failed");
    } catch (e) {
      btn.disabled = false;
      if (perr) { perr.textContent = "Checkout didn't start — please try again in a moment."; perr.hidden = false; }
    }
  }
  document.querySelectorAll("[data-buy]").forEach((b) => {
    b.addEventListener("click", () => buyPack(b.getAttribute("data-buy"), b));
  });

  // ---- generate ----
  let pollTimer = null;
  $("btn-generate").addEventListener("click", async () => {
    if (!photo1 || !photo2) return;
    if (!ME || !ME.signed_in) { location.href = "/api/oauth/google?next=/"; return; }
    err("upload-error", "");
    show("view-loading");
    const msgs = [
      "Reading tiny faces, mixing smiles — about 30 seconds.",
      "Blending Parent 1's eyes with Parent 2's smile…",
      "Adding a dash of mischief…",
      "Warming up the studio lights…",
    ];
    let mi = 0;
    const msgTimer = setInterval(() => {
      $("loading-sub").textContent = msgs[++mi % msgs.length];
    }, 8000);
    try {
      const fd = new FormData();
      fd.append("photo1", photo1, "parent1.jpg");
      fd.append("photo2", photo2, "parent2.jpg");
      // Render-source attribution (E18 measurement): first-touch utm/src
      // from MSRC capture, else the live page URL. Sanitized, non-identifying.
      // 2026-10-06 (idea 38/50): thread utm_medium + click IDs so paid
      // search renders read "google.paid_search" and organic reads "google"
      // — the E17 clock needs the paid-vs-organic render split. Last-touch
      // (current page URL) wins for the render event; MSRC is the fallback.
      try {
        let src = "";
        const p = new URLSearchParams(window.location.search);
        const qSource = p.get("src") || p.get("utm_source") || "";
        let qMedium = p.get("utm_medium") || "";
        if (!qMedium && (p.get("gclid") || p.get("msclkid"))) qMedium = "paid_search";
        let m = {};
        if (window.MSRC && typeof window.MSRC.get === "function") {
          m = window.MSRC.get() || {};
        }
        let medium = qMedium || m.utm_medium || "";
        if (!medium && (m.gclid || m.msclkid)) medium = "paid_search";
        src = (qSource || m.utm_source || m.src || "");
        if (src && medium) src += "." + medium;
        else if (!src) src = medium;
        src = String(src).replace(/[^a-zA-Z0-9_.\-]/g, "").slice(0, 64);
        if (src) fd.append("src", src);
      } catch (e) { /* best-effort only */ }
      const r = await fetch("/api/generate", { method: "POST", body: fd, credentials: "same-origin" });
      const d = await r.json();
      if (!d.ok) {
        clearInterval(msgTimer);
        show("view-upload");
        if (d.error === "signin_required") { location.href = "/api/oauth/google?next=/"; return; }
        if (d.error === "paywall") { showPaywall(d); return; }
        if (d.error === "account_daily_budget") {
          err("upload-error", "That's a lot of babies for one day 👶 — your free portraits reset tomorrow.");
          return;
        }
        if (d.error === "global_limit") {
          err("upload-error", "BabyPeek is extra popular today — the free studio reopens tomorrow. 💛");
          return;
        }
        if (d.error === "rate_limited") {
          err("upload-error", "Whoa, slow down a touch — give it a minute and try again.");
          return;
        }
        throw new Error(d.error || "generate_failed");
      }
      gid = d.id;
      localStorage.setItem(LS_GID, gid);
      if (ME && d.uses_left != null) { ME.uses_left = d.uses_left; ME.uses_used = (ME.free_uses || 2) - d.uses_left; renderAuth(); }
      // E18 verdict 2026-10-08: FREE_FIRST=false reverted the free-first
      // ladder. d.free===false = pay-mode: show the teaser + paid
      // unlock card (pre-E18 mechanic), not the free full portrait.
      const freeMode = d.free !== false;
      pollTimer = setInterval(async () => {
        try {
          const s = await (await fetch("/api/status/" + gid)).json();
          if (s.status === "ready") {
            clearInterval(pollTimer); clearInterval(msgTimer);
            // Free-first: the full portrait IS the render. Preload before
            // swapping views; a 404 means a legacy teaser-funnel row.
            // Pay-mode: the teaser (tiny hand, no face) is the taste —
            // the full portrait unlocks after payment.
            const imgPath = freeMode ? "/api/free/" : "/api/teaser/";
            const probe = new Image();
            probe.onload = () => {
              $("free-img").src = imgPath + gid + "?t=" + Date.now();
              $("free-img").alt = freeMode
                ? "Your future baby portrait — free AI render"
                : "Sneak peek of your AI baby — unlock the Deluxe Pack to reveal the full portrait";
              payMode = !freeMode;
              if (!freeMode) {
                // Pay-mode copy: no free portrait promised, no share row.
                const pill = document.querySelector("#view-free .pill");
                if (pill) pill.textContent = "🔒 Your sneak peek is ready";
                const h2 = document.querySelector("#view-free h2");
                if (h2) h2.innerHTML = "One tiny hand. <em>One big reveal.</em>";
                const lede = document.querySelector("#view-free p.lede");
                if (lede) lede.textContent = deluxePitchLede();
                const shareRow = document.querySelector("#view-free .share-row");
                if (shareRow) shareRow.hidden = true;
              }
              renderAuth();
              show("view-free");
              // Lead attribution (E16): free render completed = mid-funnel
              // conversion signal. Fires once per generation id.
              if (gid && !leadFired.has(gid)) {
                leadFired.add(gid);
                try { window.fbq && fbq("track", "Lead"); } catch {}
              }
              // Deluxe teaser (E18 close fix): the worker pre-generates the
              // age-progression extras at free-render time. Reveal the blurred
              // teaser block as soon as extras_status flips to ready.
              if (teaserTimer) { clearInterval(teaserTimer); teaserTimer = null; }
              $("teaser-block").hidden = true;
              teaserTimer = setInterval(async () => {
                try {
                  const t = await (await fetch("/api/status/" + gid)).json();
                  if (t.extras_status === "ready") {
                    clearInterval(teaserTimer); teaserTimer = null;
                    $("teaser-age5").src = "/api/teaser-img/" + gid + "/age5?t=" + Date.now();
                    $("teaser-age15").src = "/api/teaser-img/" + gid + "/age15?t=" + Date.now();
                    $("teaser-block").hidden = false;
                  } else if (t.extras_status === "error") {
                    if (!teaserRetried) {
                      teaserRetried = true;
                      // E18 fairness fix: one retry while the user is still here; keep polling
                      fetch("/api/extras-retry", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        keepalive: true,
                        body: JSON.stringify({ id: gid }),
                      }).catch(() => {});
                      retryPolls = 15; // 15 × 4s = 60s grace for the retry to land
                    } else if (retryPolls > 0) {
                      retryPolls--;
                    } else {
                      clearInterval(teaserTimer); teaserTimer = null;
                      // graceful: teaser stays hidden, the unlock card still stands
                    }
                  }
                } catch { /* keep polling */ }
              }, 4000);
            };
            probe.onerror = () => {
              show("view-upload");
              err("upload-error", "That preview expired — please generate again.");
            };
            probe.src = "/api/free/" + gid + "?t=" + Date.now();
          } else if (s.status === "error") {
            clearInterval(pollTimer); clearInterval(msgTimer);
            show("view-upload");
            err("upload-error", "Hmm, the AI stumbled (" + (s.error || "unknown") + "). Please try again.");
          }
        } catch { /* keep polling */ }
      }, 3000);
    } catch (e) {
      clearInterval(msgTimer);
      show("view-upload");
      err("upload-error", "Could not start generation — check your connection and try again.");
    }
  });

  // ---- free claim: signed-in session → everything unlocked free ----
  // (2026-12-03 freemium gate: the verified Google identity replaced
  // the typed email + consent form — one click, no fields.)
  // E18 10/8 verdict instrumentation: unlock-intent beacons. Fire-and-forget,
  // must never break the click path (wrapped, best-effort, no PII sent).
  function beaconIntent(kind) {
    try {
      if (!gid || (kind !== "teaser" && kind !== "unlock")) return;
      fetch("/api/intent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({ id: gid, kind }),
      }).catch(() => { /* best-effort */ });
    } catch { /* best-effort */ }
  }
  $("btn-unlock").addEventListener("click", async () => {
    if (!gid) { err("teaser-error", "Something went wrong — please regenerate."); return; }
    if (!ME || !ME.signed_in) { location.href = "/api/oauth/google?next=/"; return; }
    err("teaser-error", "");
    beaconIntent("unlock");
    const btn = $("btn-unlock");
    btn.disabled = true;
    btn.textContent = "Unlocking everything — free…";
    try {
      const r = await fetch("/api/free-claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ id: gid }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 || d.error === "signin_required") { location.href = "/api/oauth/google?next=/"; return; }
      if (!r.ok || !d.ok) throw new Error(d.error || "claim_failed");
      try { window.fbq && fbq("track", "Lead"); } catch (e2) {}
      // Show the unlocked view: full portrait via the free path, extras
      // (incl. Couple Pack + Age Progression) poll in token-free.
      const src = "/api/free/" + gid;
      $("full-img").src = src + "?t=" + Date.now();
      $("btn-download").href = src + "?download=1";
      show("view-unlocked");
      pollExtras(gid, "");
    } catch (e) {
      err("teaser-error", "That didn't go through — please try again in a moment.");
    } finally {
      btn.disabled = false;
      btn.textContent = "Unlock everything — free 🎁";
    }
  });

  // ---- teaser CTA: scroll to the free unlock card ----
  const teaserBtn = $("btn-teaser-unlock");
  if (teaserBtn) {
    teaserBtn.addEventListener("click", () => {
      beaconIntent("teaser");
      const target = $("btn-unlock");
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  // ---- Age Progression Pack (free under FREE_MODE) ----
  // Offered once per generation, only when the upsell wasn't purchased.
  // "No thanks" is a real decline (remembered per generation) — no dark
  // patterns, no re-prompting.
  const upsellShown = new Set();
  function upsellDeclined(id) {
    try { return localStorage.getItem("babypeek_upsell_no_" + id) === "1"; } catch { return false; }
  }
  function hideUpsell() {
    const b = $("upsell-block");
    if (b) b.hidden = true;
  }
  function maybeShowUpsell(id, token, agepackStatus) {
    const b = $("upsell-block");
    if (!b || upsellShown.has(id)) return;
    if (agepackStatus && agepackStatus !== "none") return; // already bought
    if (upsellDeclined(id)) return;
    upsellShown.add(id);
    b.hidden = false;
  }
  const btnUpsellYes = $("btn-upsell-yes");
  if (btnUpsellYes) {
    btnUpsellYes.addEventListener("click", async () => {
      if (!gid) return;
      err("upsell-error", "");
      btnUpsellYes.disabled = true;
      btnUpsellYes.textContent = "Adding — free…";
      try {
        const r = await fetch("/api/upsell", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: gid }),
        });
        const d = await r.json().catch(() => ({}));
        if (!d.ok) throw new Error(d.error || "agepack_failed");
        $("upsell-status").textContent = "🎬 Age Progression Pack added free — dreaming up your baby at 1, 3, 10 & 20…";
        $("upsell-status").hidden = false;
        btnUpsellYes.hidden = true;
        const noBtn = $("btn-upsell-no");
        if (noBtn) noBtn.hidden = true;
        if (!extrasTimer) pollExtras(gid, "");
      } catch (e) {
        err("upsell-error", "That didn't go through — please try again.");
      } finally {
        btnUpsellYes.disabled = false;
        btnUpsellYes.textContent = "Yes, add it — free 🎁";
      }
    });
  }
  const btnUpsellNo = $("btn-upsell-no");
  if (btnUpsellNo) {
    btnUpsellNo.addEventListener("click", () => {
      hideUpsell();
      if (gid) { try { localStorage.setItem("babypeek_upsell_no_" + gid, "1"); } catch {} }
    });
  }
  // Fallback-checkout return: ?agepack_token= → confirm + show progress.
  let upsellToken = null;
  let deluxeToken = null;
  async function agepackFromUrl() {
    const q = new URLSearchParams(window.location.search);
    const at = q.get("agepack_token");
    if (!at) return false;
    try {
      const r = await fetch("/api/agepack-redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agepack_token: at }),
      });
      const d = await r.json().catch(() => ({}));
      if (!d.ok || !d.gid) return false;
      gid = d.gid;
      localStorage.setItem(LS_GID, gid);
      upsellToken = at;
      show("view-unlocked");
      $("extras-status").textContent = "🎬 Age Progression Pack confirmed — dreaming up your baby at 1, 3, 10 & 20…";
      pollExtras(gid, at);
      history.replaceState(null, "", window.location.pathname);
      return true;
    } catch {
      return false;
    }
  }

  // ---- legacy paid return: ?token= → redeem → deluxe pack ----
  let extrasTimer = null;
  let teaserTimer = null; // E18 close fix: blurred age-progression teaser poll
  let teaserRetried = false, retryPolls = 0; // E18 fairness fix: client-driven single extras retry
  function renderExtras(items) {
    const grid = $("extras-grid");
    grid.innerHTML = "";
    items.forEach((it) => {
      const fig = document.createElement("figure");
      const img = document.createElement("img");
      img.src = it.url;
      img.alt = it.label;
      img.loading = "lazy";
      const cap = document.createElement("figcaption");
      cap.textContent = it.label;
      fig.appendChild(img); fig.appendChild(cap);
      grid.appendChild(fig);
    });
  }
  function pollExtras(id, token) {
    const statusEl = $("extras-status");
    let polls = 0;
    const tick = async () => {
      polls++;
      try {
        const s = await (await fetch("/api/extras/" + id + "?token=" + encodeURIComponent(token || ""))).json();
        if (s.ok && s.items && s.items.length) {
          renderExtras(s.items);
          statusEl.textContent = "Your bonus portraits are here ✨";
        }
        const extrasDone = s.ok && (s.status === "ready" || s.status === "error");
        const ageDone = s.ok && (!s.agepack || s.agepack === "ready" || s.agepack === "error" || s.agepack === "none");
        if ((extrasDone && ageDone && s.items && s.items.length) || polls > 40) {
          clearInterval(extrasTimer); extrasTimer = null;
          if (s.ok && s.status === "error" && !(s.items && s.items.length)) {
            statusEl.textContent = "The bonus portraits stumbled — your portrait + HD download above are yours. Try again in a bit.";
          }
          return;
        }
        if (s.ok) statusEl.textContent = "Dreaming up your bonus portraits…";
      } catch { /* keep polling */ }
    };
    tick();
    extrasTimer = setInterval(tick, 5000);
  }
  async function redeemFromUrl() {
    const q = new URLSearchParams(window.location.search);
    const token = q.get("token");
    if (!token) return false;
    const id = gid || localStorage.getItem(LS_GID);
    if (!id) return false;
    try {
      const rr = await fetch("/api/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, token }),
      });
      const rd = await rr.json().catch(() => ({}));
      if (!rd.ok) return false;
      deluxeToken = token;
      const src = "/api/full/" + id + "?token=" + encodeURIComponent(token);
      $("full-img").src = src;
      $("btn-download").href = src + "&download=1";
      show("view-unlocked");
      pollExtras(id, token);
      // Purchase attribution for the Meta test (E16): redeem success = paid.
      // Pixel-side signal closes the D1-only attribution gap for the 10/7 kill clock.
      if (!purchaseFired.has(id)) {
        purchaseFired.add(id);
        const pv = (function () { try { return localStorage.getItem("babypeek_bump") === "1" ? 26.0 : 17.0; } catch { return 17.0; } })();
        try { window.fbq && fbq("track", "Purchase", { value: pv, currency: "USD" }); } catch {}
      }
      // clean the URL (keep the token out of shared links)
      history.replaceState(null, "", window.location.pathname);
      return true;
    } catch {
      return false;
    }
  }

  $("btn-again").addEventListener("click", () => {
    localStorage.removeItem(LS_GID);
    gid = null; photo1 = photo2 = null;
    window.location.href = "/";
  });

  // ---- share row (free + deluxe views): every baby photo is the ad.
  //    Shares ONLY the clean homepage funnel URL (never the tokenized /api/full
  //    image — recipient replays the free flow themselves). Native sheet on
  //    mobile (→ family group chat), clipboard fallback on desktop.
  function wireShare(btnId, firedFlag) {
    const shareBtn = $(btnId);
    if (!shareBtn) return;
    // Halloween copy family: "AI made my Halloween baby 🎃 — see yours:
    // baby.mehyar.us" when the seasonal flag is on; the evergreen line stays
    // the default. Resolved at click time (config fetch may land late).
    const shareTextFor = () => HALLOWEEN
      ? "AI made my Halloween baby 🎃 — see yours: baby.mehyar.us"
      : "I just tried BabyPeek — my baby's first AI portrait was FREE 👶";
    shareBtn.addEventListener("click", async () => {
      const shareUrl = "https://baby.mehyar.us/?utm_source=babypeek_share&utm_medium=webshare";
      const shareText = shareTextFor();
      let method = "none";
      try {
        if (navigator.share) {
          await navigator.share({ title: "BabyPeek 👶", text: shareText, url: shareUrl });
          method = "native";
        } else {
          await navigator.clipboard.writeText(shareText + " " + shareUrl);
          method = "clipboard";
        }
      } catch (e) {
        // Dismissed sheet (AbortError) or clipboard denied — one quiet retry path.
        if (e && e.name !== "AbortError") {
          try { await navigator.clipboard.writeText(shareText + " " + shareUrl); method = "clipboard"; } catch {}
        } else return;
      }
      if (!firedFlag.done && method !== "none") {
        firedFlag.done = true;
        try { window.fbq && fbq("trackCustom", "BabyPeekShare", { method }); } catch {}
      }
      const prev = shareBtn.textContent;
      shareBtn.textContent = "💬 Link ready — send it! ✅";
      shareBtn.disabled = true;
      setTimeout(() => { shareBtn.textContent = prev; shareBtn.disabled = false; }, 4000);
    });
  }
  wireShare("btn-share", { done: false });
  wireShare("btn-share-free", { done: false });

  // ---- standalone homepage capture → POST /api/subscribe ----
  const notifyBtn = $("btn-notify");
  if (notifyBtn) {
    notifyBtn.addEventListener("click", async () => {
      const input = $("notify-email");
      const msg = $("notify-msg");
      const email = (input.value || "").trim().toLowerCase();
      msg.hidden = true;
      if (!EMAIL_RE.test(email)) {
        msg.textContent = "Please enter a valid email address.";
        msg.hidden = false;
        input.focus();
        return;
      }
      notifyBtn.disabled = true;
      notifyBtn.textContent = "Saving…";
      try {
        const r = await fetch("/api/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.error || "subscribe_failed");
        msg.textContent = "💛 You're on the list — talk soon!";
        msg.hidden = false;
        input.value = "";
        input.disabled = true;
        notifyBtn.textContent = "You're in ✓";
      } catch {
        msg.textContent = "Hmm, that didn't go through — please try again.";
        msg.hidden = false;
        notifyBtn.disabled = false;
        notifyBtn.textContent = "Remind me 💛";
      }
    });
  }

  // Boot the gate: render the auth bar + counter from /api/auth/me, and
  // surface a friendly note if a Google sign-in round-trip failed.
  try {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("signin")) {
      err("upload-error", "Google sign-in didn't finish — tap Sign in and try once more. 💛");
      history.replaceState(null, "", window.location.pathname);
    }
  } catch {}
  refreshMe();
  redeemFromUrl();
  agepackFromUrl();
})();
