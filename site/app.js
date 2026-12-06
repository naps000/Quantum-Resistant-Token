// Fill these in at launch. Empty values show "Announced at launch".
const CONFIG = {
  ticker: "Qubit Cat ($QC)",
  mint: "6Von6Y1qKPPZArAvghADiW95vfZ2SvVZtbp3utWJ1qse",          // token mint (contract address)
  vault: "ymzEyPyVjnA6noAQVhjk4GhfSUsdE7mEcqvrLeY1viC",  // the creator vault: Vector Falcon-512 PDA set as the coin's creator
  fingerprint: "aa938491d944ee80",   // first 16 hex characters of sha256(falcon.pub), from `qrt inspect`
  programId: "EuyAVczcqD22LQyUHXjrz4jGehsccHUARTTSWfj1oz8m",  // your deployed Vector program ID
  rpc: "https://api.mainnet-beta.solana.com",
  links: {
    "Pump.fun": "https://pump.fun/coin/6Von6Y1qKPPZArAvghADiW95vfZ2SvVZtbp3utWJ1qse",  // https://pump.fun/coin/<mint>
    X: "https://x.com/naps000",
    Telegram: "",
    GitHub: "https://github.com/naps000/Quantum-Resistant-Token",
  },
};

const $$ = (sel) => document.querySelectorAll(sel);

// Text values
for (const el of $$("[data-config]")) {
  const value = CONFIG[el.dataset.config];
  if (value) el.textContent = value;
}
if (CONFIG.ticker) document.title = `${CONFIG.ticker}: a token no one can control`;

// Explorer links
for (const el of $$("[data-explorer]")) {
  const value = CONFIG[el.dataset.explorer];
  if (!value) continue;
  el.href = `https://solscan.io/account/${value}`;
  el.rel = "noopener";
  el.hidden = false;
}

// Copy buttons (labels follow the language picked in i18n.js)
const t = (s) => (window.qcT ? window.qcT(s) : s);
for (const btn of $$("[data-copy]")) {
  const value = CONFIG[btn.dataset.copy];
  if (!value) continue;
  btn.hidden = false;
  btn.setAttribute("aria-label", `Copy ${btn.dataset.copy === "mint" ? "contract address" : "vault address"}`);
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value);
      btn.textContent = t("Copied");
      btn.dataset.done = "";
      setTimeout(() => { btn.textContent = t("Copy"); delete btn.dataset.done; }, 1600);
    } catch {
      btn.textContent = t("Select and copy");
    }
  });
}

// Footer links
const linkRow = document.querySelector("[data-links]");
for (const [label, href] of Object.entries(CONFIG.links)) {
  if (!href) continue;
  const a = document.createElement("a");
  a.href = href;
  a.rel = "noopener";
  a.textContent = label;
  linkRow.append(a);
}

// Live SOL balance of the creator vault, read straight from Solana
(async () => {
  const out = document.getElementById("vault-balance");
  if (!out) return;
  if (!CONFIG.vault) { out.dataset.state = "pending"; return; }
  out.textContent = t("Reading from Solana\u2026");
  out.dataset.state = "pending";
  try {
    const res = await fetch(CONFIG.rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [CONFIG.vault] }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error.message);
    const sol = json.result.value / 1e9;
    out.textContent = `${sol.toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`;
    delete out.dataset.state;
  } catch (err) {
    out.textContent = t("Couldn't reach Solana right now. Check the vault address on Solscan instead.");
  }
})();

// Live proof: decode the mint's own account facts straight from Solana
(async () => {
  const live = document.getElementById("proof-live");
  const supply = document.getElementById("proof-supply");
  if (!live && !supply) return;
  if (live) live.textContent = t("Reading the mint's facts live from Solana\u2026");
  const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  let supplyShown = false;
  try {
    const res = await fetch(CONFIG.rpc, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [CONFIG.mint, { encoding: "base64" }] }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error.message);
    const value = json.result && json.result.value;
    if (!value || !value.data || value.data[0] === "") throw new Error("mint account not found");
    if (value.owner !== TOKEN_2022) throw new Error("unexpected token program");

    const bytes = Uint8Array.from(atob(value.data[0]), (c) => c.charCodeAt(0));
    const u32 = (o) => bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | ((bytes[o + 3] << 24) >>> 0);
    // Token-2022 mint layout: [0..4) COption mint-authority tag, [36..44) supply, [44] decimals, [46..50) COption freeze-authority tag
    if (u32(0) !== 0) throw new Error("mint authority still set");
    if (u32(46) !== 0) throw new Error("freeze authority still set");
    if (bytes[44] !== 6) throw new Error("unexpected decimals");

    if (supply) {
      let raw = 0n;
      for (let i = 43; i >= 36; i--) raw = (raw << 8n) | BigInt(bytes[i]);
      supply.textContent = (Number(raw) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 });
      delete supply.dataset.pending;
      supplyShown = true;
    }
    if (live) live.textContent = t("Verified live from Solana: mint authority revoked, freeze authority revoked.");
  } catch (err) {
    if (supply && !supplyShown) {
      const a = document.createElement("a");
      a.href = "https://solscan.io/account/" + CONFIG.mint;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = t("See Solscan");
      supply.textContent = "";
      supply.appendChild(a);
      delete supply.dataset.pending;
    }
    if (live) live.textContent = t("Couldn't reach Solana right now. Check the mint under 'Details' on Solscan instead.");
  }
})();

// Hero lattice: one sweep on load, then still
(() => {
  const canvas = document.querySelector(".lattice");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ink = "#15202E", rule = "#C9D3DC", indigo = "#3A3ACF";
  let w = 0, h = 0, points = [], start = 0;

  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    w = rect.width; h = rect.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // A skewed 2D lattice: basis b1 and b2
    const s = Math.max(34, Math.min(w, h) / 9);
    const b1 = [s, -s * 0.18], b2 = [s * 0.42, s * 0.92];
    points = [];
    for (let i = -14; i <= 14; i++) {
      for (let j = -14; j <= 14; j++) {
        const x = w / 2 + i * b1[0] + j * b2[0];
        const y = h / 2 + i * b1[1] + j * b2[1];
        if (x > -s && x < w + s && y > -s && y < h + s) points.push({ i, j, x, y, n1: null, n2: null });
      }
    }
    const key = (i, j) => `${i},${j}`;
    const map = new Map(points.map((p) => [key(p.i, p.j), p]));
    for (const p of points) { p.n1 = map.get(key(p.i + 1, p.j)); p.n2 = map.get(key(p.i, p.j + 1)); }
    p0 = map.get("0,0"); p1 = map.get("1,0"); p2 = map.get("0,1"); p3 = map.get("1,1");
  }
  let p0, p1, p2, p3;

  function draw(progress) {
    ctx.clearRect(0, 0, w, h);
    const front = -0.2 * w + progress * 1.6 * w; // diagonal sweep position
    const lit = (p) => p.x + p.y * 0.5 < front;

    ctx.lineWidth = 1;
    for (const p of points) {
      for (const q of [p.n1, p.n2]) {
        if (!q) continue;
        ctx.strokeStyle = lit(p) && lit(q) ? "rgba(58,58,207,0.28)" : rule;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
    }
    // The fundamental cell: one "short vector" pair, the thing that's hard to find
    if (progress >= 1 && p0 && p1 && p2 && p3) {
      ctx.fillStyle = "rgba(58,58,207,0.14)";
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p2.x, p2.y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = indigo; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
    for (const p of points) {
      const on = lit(p);
      ctx.fillStyle = on ? indigo : ink;
      ctx.globalAlpha = on ? 1 : 0.35;
      ctx.beginPath(); ctx.arc(p.x, p.y, on ? 3.2 : 2.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function frame(t) {
    if (!start) start = t;
    const progress = Math.min(1, (t - start) / 1800);
    const eased = 1 - Math.pow(1 - progress, 3);
    draw(eased);
    if (progress < 1) requestAnimationFrame(frame);
  }

  layout();
  if (reduced) draw(1); else requestAnimationFrame(frame);
  let raf;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { layout(); draw(1); });
  });
})();
