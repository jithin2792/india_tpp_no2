/* Renders window.SITE (written by web/build_site.py): day view, map, time series. */
(function () {
  "use strict";
  const S = window.SITE;
  if (!S) {
    // web/index.html is only the template; the built page with its data.js is site/index.html
    const e = document.getElementById("load-error");
    e.textContent = "No results data found (data.js). Open the built page site/index.html, "
      + "or run: python -m web.build_site --no-push";
    e.hidden = false;
    return;
  }
  const codes = Object.keys(S.stations);
  const $ = (id) => document.getElementById(id);

  const STATUS_TEXT = {
    ok: "Estimate", no_coverage: "Not in swath", too_cloudy: "Cloudy",
    no_plume: "No plume", no_geometry: "No geometry", no_wind: "No wind",
    wind_rejected: "Wind not aligned", no_estimate: "No flux", error: "Error",
  };
  const badgeClass = (s) => (s === "ok" ? "ok" : s === "wind_rejected" || s === "no_estimate" ? "rej" : "no");
  const fmt = (v, d = 1) => (v == null || Number.isNaN(v) ? "–" : Number(v).toFixed(d));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const day = (o) => o.t.slice(0, 10);
  // Estimate version: preliminary (NRTI + GFS) → ERA5 wind (NRTI + ERA5) → final (OFFL/RPRO + ERA5)
  const VERSION = (o) => o.product === "NRTI"
    ? (o.wind_source === "era5" ? ["ERA5 wind", "v-era5"] : ["Preliminary", "v-prelim"])
    : [o.product === "RPRO" ? "Final (reprocessed)" : "Final", "v-final"];
  const procVer = (p) => p ? `v${+p.slice(0, 2)}.${+p.slice(2, 4)}.${+p.slice(4, 6)}` : "";
  const versionTitle = (o) => `TROPOMI ${o.product} ${procVer(o.processor)} + ${o.wind_source === "era5" ? "ERA5" : "GFS"} wind`;

  // Overpasses by day, and estimates by station
  const byDay = {};
  for (const o of S.overpasses) (byDay[day(o)] ||= []).push(o);
  const days = Object.keys(byDay).sort();
  const estimates = {};
  for (const c of codes) estimates[c] = S.overpasses.filter((o) => o.station === c && o.status === "ok");

  // ── Day selector ──────────────────────────────────────────────────────────
  const sel = $("day-select");
  for (const d of [...days].reverse()) sel.add(new Option(d, d));
  const hashDay = location.hash.slice(1);
  let current = days.includes(hashDay) ? hashDay : days[days.length - 1];

  function setDay(d) {
    current = d;
    sel.value = d;
    history.replaceState(null, "", "#" + d);
    const i = days.indexOf(d);
    $("prev-day").disabled = i <= 0;
    $("next-day").disabled = i >= days.length - 1;
    renderDay();
    renderTimeseries();
  }
  sel.addEventListener("change", () => setDay(sel.value));
  $("prev-day").addEventListener("click", () => setDay(days[days.indexOf(current) - 1]));
  $("next-day").addEventListener("click", () => setDay(days[days.indexOf(current) + 1]));
  $("only-ok").addEventListener("change", renderCards);
  $("search").addEventListener("input", renderCards);
  $("state-filter").addEventListener("change", renderCards);
  for (const st of [...new Set(codes.map((c) => S.stations[c].state).filter(Boolean))].sort())
    $("state-filter").add(new Option(st, st));

  // ── Theme toggle (index.html applies the saved or system theme before the first paint) ──
  const themeBtn = $("theme-toggle");
  function labelThemeButton() {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    themeBtn.title = `Switch to ${next} theme`;
    themeBtn.setAttribute("aria-label", themeBtn.title);
  }
  labelThemeButton();
  themeBtn.addEventListener("click", () => {
    const t = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("theme", t); } catch (e) { /* private mode: not remembered */ }
    labelThemeButton();
    styleBasemap();
    renderMap(byDay[current] || []);      // marker colours come from the theme too
  });

  // ── Map ───────────────────────────────────────────────────────────────────
  // Basemap drawn from web/basemap.js (Natural Earth, India point of view) — no
  // tile server, which also keeps the page working when opened from disk
  // The rest of the page works without the map (e.g. if leaflet.js fails to load)
  const markers = {};
  let styleBasemap = () => {};
  if (window.L) {
    const map = L.map("map", { scrollWheelZoom: false, zoomSnap: 0.1, minZoom: 3.5, maxZoom: 9 })
      .fitBounds([[7.5, 68.0], [33.5, 97.5]]);   // all sites, at any screen width
    const B = window.BASEMAP;
    const layers = [B.neighbours, B.india, B.states].map((g) => L.geoJSON(g, { interactive: false }).addTo(map));
    styleBasemap = () => {       // colours from the CSS theme tokens (again after a theme switch)
      const css = getComputedStyle(document.documentElement);
      const v = (n) => css.getPropertyValue(n).trim();
      layers[0].setStyle({ color: v("--map-border"), weight: 0.6, fillColor: v("--map-other"), fillOpacity: 1 });
      layers[1].setStyle({ color: v("--map-border"), weight: 1.1, fillColor: v("--map-land"), fillOpacity: 1 });
      layers[2].setStyle({ color: v("--map-state"), weight: 0.6 });
    };
    styleBasemap();
    map.attributionControl.setPrefix("").addAttribution("Boundaries: Natural Earth");
    for (const c of codes) {
      const st = S.stations[c];
      markers[c] = L.circleMarker([st.lat, st.lon], { radius: 6, weight: 1.5 })
        .addTo(map)
        .on("click", () => focusCard(c));
    }
  } else {
    $("map").textContent = "Map unavailable (leaflet.js did not load).";
  }

  function bestOf(list) {
    // Prefer an estimate; otherwise the most informative status
    const order = ["ok", "wind_rejected", "no_estimate", "no_geometry", "no_plume", "no_wind", "too_cloudy", "error", "no_coverage"];
    return [...list].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))[0];
  }

  function renderMap(rows) {
    if (!window.L) return;
    const css = getComputedStyle(document.documentElement);
    const okC = css.getPropertyValue("--ok").trim(), noC = css.getPropertyValue("--none").trim();
    for (const c of codes) {
      const list = rows.filter((o) => o.station === c);
      const b = list.length ? bestOf(list) : null;
      const ok = b && b.status === "ok";
      const r = ok ? 5 + 2.2 * Math.sqrt(Math.max(b.nox_kt, 0)) : 5;
      markers[c].setStyle({ radius: r, color: ok ? okC : noC, fillColor: ok ? okC : noC, fillOpacity: ok ? 0.55 : 0.25 });
      const txt = !b ? "no overpass" : ok ? `${fmt(b.nox_kt)} kt/yr NO<sub>x</sub>` : esc(STATUS_TEXT[b.status] || b.status);
      markers[c].bindTooltip(`<b>${esc(c)}</b> ${esc(S.stations[c].name)}<br>${txt}`);
    }
  }

  // ── Day view ──────────────────────────────────────────────────────────────
  function renderDay() {
    const rows = byDay[current] || [];
    $("day-title").textContent = new Date(current + "T00:00:00Z").toLocaleDateString("en-GB",
      { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    const times = [...new Set(rows.filter((o) => o.status !== "no_coverage").map((o) => o.t.slice(11, 16)))].sort();
    $("day-overpass").textContent = times.length ? `TROPOMI overpass ${times[0]}–${times[times.length - 1]} UTC` : "";
    const seen = new Set(rows.filter((o) => o.status !== "no_coverage").map((o) => o.station));
    const ok = new Set(rows.filter((o) => o.status === "ok").map((o) => o.station));
    const cloudy = new Set(rows.filter((o) => o.status === "too_cloudy").map((o) => o.station));
    // Sites that saw the same plume (o.shared) count once: the largest value of each group
    const okRows = rows.filter((o) => o.status === "ok");
    const groupOf = {};
    for (const o of okRows) {
      const g = [o.station, ...(o.shared ? o.shared.split(",") : [])].sort().join(",") + "|" + o.orbit;
      groupOf[g] = Math.max(groupOf[g] || 0, o.nox_kt);
    }
    const total = Object.values(groupOf).reduce((s, v) => s + v, 0);
    $("day-stats").innerHTML = [
      [ok.size + " / " + codes.length, "plants with an estimate"],
      [fmt(total, 0), "kt/yr NO<sub>x</sub> (sum; shared plumes once)"],
      [seen.size, "plants observed"],
      [cloudy.size, "too cloudy"],
    ].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
    renderMap(rows);
    renderCards();
  }

  function overpassHtml(o) {
    const fig = o.figure
      ? `<button class="fig" type="button" data-src="${esc(o.figure)}" aria-label="Enlarge figure"><img loading="lazy" src="${esc(o.figure)}" alt="NO₂ plume and CSF cross-sections, ${esc(o.station)} ${esc(o.t)}"></button>`
      : `<div class="nofig-box"><div class="nofig">${esc(STATUS_TEXT[o.status] || o.status)}${o.reason ? " — " + esc(o.reason) : ""}</div></div>`;
    const m = o.status === "ok"
      ? `<div class="big"><span>NO<sub>x</sub> emission</span><b>${fmt(o.nox_kt)} kt/yr</b></div>
         <div><span>NO<sub>2</sub> flux</span><b>${fmt(o.no2_kg_s, 3)} kg/s</b></div>
         <div><span>Sections used</span><b>${o.n_valid}/${o.n_sections}</b></div>`
      : `<div><span>Status</span><b>${esc(STATUS_TEXT[o.status] || o.status)}</b></div>
         <div><span>Valid pixels</span><b>${o.valid_fraction == null ? "–" : Math.round(o.valid_fraction * 100) + "%"}</b></div>
         <div><span>Plume pixels</span><b>${o.plume_px ?? "–"}</b></div>`;
    const wind = o.wind_speed == null ? "" :
      `<div><span>Wind</span><b>${fmt(o.wind_speed)} m/s</b></div>
       <div><span>Wind level</span><b>${o.wind_level === "925hpa" ? "925 hPa" : "PBLH/2"}</b></div>
       <div><span>Wind–plume angle</span><b>${fmt(o.angle, 0)}°</b></div>`;
    const warn = (o.shared ? `<p class="warnline">⚠ Same plume also assigned to: ${o.shared.split(",").map((c) =>
        esc(S.stations[c] ? `${S.stations[c].name} (${c})` : c)).join(", ")}</p>` : "")
      + (o.neighbours ? `<p class="warnline">⚠ Neighbouring plant in plume: ${esc(o.neighbours)}</p>` : "");
    const [vLabel, vClass] = VERSION(o);
    // Three parts, placed in the card's top / figure / bottom rows (see renderCards)
    return {
      top: `<div class="otime">${esc(o.t.slice(11, 16))} UTC · orbit ${o.orbit}
      · <span class="ver ${vClass}" title="${esc(versionTitle(o))}">${vLabel}</span></div>`,
      fig,
      bot: `<div class="metrics">${m}${wind}</div>${warn}`,
    };
  }

  function renderCards() {
    const rows = byDay[current] || [];
    const onlyOk = $("only-ok").checked;
    const q = $("search").value.trim().toLowerCase();
    const stateSel = $("state-filter").value;
    const html = [];
    for (const c of codes) {
      const st = S.stations[c];
      if (stateSel && st.state !== stateSel) continue;
      if (q && ![c, st.name, st.state, ...st.members.map((m) => `${m.name} ${m.operator || ""}`)]
        .join(" ").toLowerCase().includes(q)) continue;
      const list = rows.filter((o) => o.station === c && o.status !== "no_coverage")
        .sort((a, b) => a.t.localeCompare(b.t));
      if (onlyOk && !list.some((o) => o.status === "ok")) continue;
      const b = list.length ? bestOf(list) : null;
      const badge = b ? `<span class="badge ${badgeClass(b.status)}">${esc(STATUS_TEXT[b.status] || b.status)}</span>`
                      : `<span class="badge no">No overpass</span>`;
      // One overpass at a time (the best first); orbit buttons switch when there are several,
      // so every card keeps the same height
      const shown = list.length ? [b, ...list.filter((o) => o !== b)] : [];
      const tabs = shown.length > 1
        ? `<div class="orbit-tabs" role="tablist">${shown.map((o, i) =>
            `<button type="button" role="tab" class="otab${i ? "" : " on"}" data-i="${i}" aria-selected="${!i}">${esc(o.t.slice(11, 16))} UTC${o.status === "ok" ? " · " + fmt(o.nox_kt) + " kt/yr" : ""}</button>`).join("")}</div>` : "";
      const parts = shown.map(overpassHtml);
      const part = (k) => parts.map((p, i) => `<div class="op" data-i="${i}"${i ? " hidden" : ""}>${p[k]}</div>`).join("");
      const members = st.members.length > 1
        ? `<div class="members" title="${esc(st.members.map((m) => m.name).join(" · "))}">Site of ${st.members.length} plants: ${st.members.map((m) =>
            `${esc(m.name)}${m.capacity_mw ? " (" + m.capacity_mw + " MW)" : ""}`).join(" · ")}</div>` : "";
      // Card = 3 parts (top text / figure / numbers), aligned across a grid row by alignCards()
      html.push(`<article class="card" id="card-${c}"><div class="ctop"><div class="card-head"><div><h3>${esc(st.name)} (${c})</h3>
        <div class="cap">${st.capacity_mw} MW · ${esc(st.state || "")} · ${st.lat.toFixed(3)}°N ${st.lon.toFixed(3)}°E</div></div>${badge}</div>${members}${tabs}${part("top")}</div>
        <div class="cfig">${shown.length ? part("fig") : `<div class="nofig-box"><div class="nofig">Not observed on this day</div></div>`}</div>
        <div class="cbot">${part("bot")}</div></article>`);
    }
    $("cards").innerHTML = html.join("") ||
      `<p class="muted">No plant matches${onlyOk ? " with an estimate on this day — untick “Only with an estimate” to see all" : ""}.</p>`;
    for (const btn of document.querySelectorAll(".fig")) btn.addEventListener("click", () => openViewer(btn.dataset.src));
    for (const tab of document.querySelectorAll(".otab")) tab.addEventListener("click", (e) => {
      e.stopPropagation();
      const card = tab.closest(".card");
      for (const t of card.querySelectorAll(".otab")) { t.classList.toggle("on", t === tab); t.setAttribute("aria-selected", t === tab); }
      for (const o of card.querySelectorAll(".op")) o.hidden = o.dataset.i !== tab.dataset.i;
      alignCards();
    });
    alignCards();
    for (const card of document.querySelectorAll(".card")) card.addEventListener("click", (e) => {
      if (!e.target.closest(".fig")) { tsSel.value = card.id.slice(5); renderTimeseries(); }
    });
  }

  // Same height for the top and bottom parts of all cards in one visual row (works without
  // CSS subgrid, which older browsers lack)
  function alignCards() {
    const cards = [...document.querySelectorAll("#cards .card")];
    for (const c of cards) for (const el of c.querySelectorAll(".ctop, .cbot")) el.style.minHeight = "";
    const rows = new Map();
    for (const c of cards) {
      const y = Math.round(c.offsetTop);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(c);
    }
    for (const row of rows.values()) {
      if (row.length < 2) continue;
      for (const sel of [".ctop", ".cbot"]) {
        const els = row.map((c) => c.querySelector(sel));
        const h = Math.max(...els.map((el) => el.offsetHeight));
        for (const el of els) el.style.minHeight = h + "px";
      }
    }
  }
  let alignTimer;
  window.addEventListener("resize", () => { clearTimeout(alignTimer); alignTimer = setTimeout(alignCards, 100); });

  function focusCard(c) {
    $("only-ok").checked = false;
    $("search").value = "";
    $("state-filter").value = "";
    renderCards();
    const el = $("card-" + c);
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1500);
    tsSel.value = c;
    renderTimeseries();
  }

  function openViewer(src) {
    $("viewer-img").src = src;
    $("viewer").showModal();
  }
  $("viewer").addEventListener("click", (e) => { if (e.target.id === "viewer") $("viewer").close(); });

  // ── Time series (inline SVG) ──────────────────────────────────────────────
  const tsSel = $("ts-station");
  for (const c of [...codes].sort((a, b) => S.stations[a].name.localeCompare(S.stations[b].name)))
    tsSel.add(new Option(`${S.stations[c].name} (${c})`, c));
  tsSel.value = codes.reduce((a, c) => (estimates[c].length > estimates[a].length ? c : a), codes[0]);
  tsSel.addEventListener("change", renderTimeseries);

  function renderTimeseries() {
    const c = tsSel.value;
    const pts = estimates[c];
    const W = 900, H = 260, L0 = 48, R0 = 12, T0 = 10, B0 = 30;
    const t0 = Date.parse(days[0] + "T00:00:00Z"), t1 = Date.parse(days[days.length - 1] + "T23:59:59Z");
    const ymax = Math.max(10, ...pts.map((p) => p.nox_kt)) * 1.1;
    const x = (t) => L0 + (W - L0 - R0) * (t - t0) / Math.max(t1 - t0, 1);
    const y = (v) => H - B0 - (H - T0 - B0) * v / ymax;

    const yt = niceTicks(ymax, 5).map((v) =>
      `<line x1="${L0}" x2="${W - R0}" y1="${y(v)}" y2="${y(v)}"/><text x="${L0 - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
    const nX = Math.min(days.length, 7);
    const xt = Array.from({ length: nX }, (_, i) => {
      const t = t0 + (t1 - t0) * (nX === 1 ? 0.5 : i / (nX - 1));
      return `<text x="${x(t)}" y="${H - 10}" text-anchor="middle">${new Date(t).toISOString().slice(0, 10)}</text>`;
    }).join("");
    const circles = pts.map((p) => {
      const t = Date.parse(p.t + "Z");
      return `<circle class="pt${p.neighbours ? " flag" : ""}" cx="${x(t)}" cy="${y(p.nox_kt)}" r="3"><title>${p.t.slice(0, 16)} UTC: ${fmt(p.nox_kt)} kt/yr${p.neighbours ? " (neighbour in plume)" : ""}</title></circle>`;
    }).join("");
    // Running median and 25–75 % range of the estimates within ±15 days of each day; drawn
    // only where the window holds at least 3 estimates (gaps stay gaps)
    const WIN = 15 * 864e5, MINN = 3;
    const tp = pts.map((p) => Date.parse(p.t + "Z")), vp = pts.map((p) => p.nox_kt);
    const runs = [];
    let run = null;
    for (let t = t0 + 432e5; t <= t1; t += 864e5) {
      const v = vp.filter((_, i) => Math.abs(tp[i] - t) <= WIN);
      if (v.length < MINN) { run = null; continue; }
      if (!run) runs.push(run = []);
      run.push({ t, q1: quantile(v, 0.25), m: quantile(v, 0.5), q3: quantile(v, 0.75) });
    }
    const band = runs.map((r) => `<path class="band" d="${r.map((p, i) => (i ? "L" : "M") + x(p.t) + " " + y(p.q3)).join("")}${
      [...r].reverse().map((p) => "L" + x(p.t) + " " + y(p.q1)).join("")}Z"/>`).join("");
    const medLine = runs.map((r) => `<path class="med" d="${r.map((p, i) => (i ? "L" : "M") + x(p.t) + " " + y(p.m)).join("")}"/>`).join("");
    const med = band + medLine;
    const tc = Date.parse(current + "T12:00:00Z");
    $("ts").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="NOₓ emission time series for ${esc(c)}">
      <g class="axis">${yt}${xt}<text x="12" y="${T0 + (H - B0) / 2}" transform="rotate(-90 12 ${T0 + (H - B0) / 2})" text-anchor="middle">NO<tspan baseline-shift="sub" font-size="75%">x</tspan> (kt/yr)</text></g>
      <line class="today" x1="${x(tc)}" x2="${x(tc)}" y1="${T0}" y2="${H - B0}"/>${band}${circles}${medLine}</svg>
      <div class="legend"><span>● estimate</span><span style="color:var(--warn)">○ neighbouring plant in plume</span>${med ? '<span class="lg-med">━ 30-day running median</span><span class="lg-band">▮ 25–75 % range</span>' : ""}<span>┆ selected day</span><span>${pts.length} estimates</span></div>`;
  }

  function niceTicks(max, n) {
    const step0 = max / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 5, 10].map((f) => f * mag).find((s) => s >= step0);
    const out = [];
    for (let v = 0; v <= max; v += step) out.push(+v.toFixed(6));
    return out;
  }
  function quantile(a, q) {           // linear interpolation (same as numpy / Python "inclusive")
    const s = [...a].sort((p, r) => p - r), h = (s.length - 1) * q, i = Math.floor(h);
    return i + 1 < s.length ? s[i] + (h - i) * (s[i + 1] - s[i]) : s[i];
  }
  function median(a) {
    const s = [...a].sort((p, q) => p - q), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // ── Summary table (sortable) ──────────────────────────────────────────────
  const summary = codes.map((c) => {
    const st = S.stations[c], e = estimates[c], last = e[e.length - 1];
    return { c, name: st.name, state: st.state || "", cap: st.capacity_mw,
      n: S.overpasses.filter((o) => o.station === c && o.status !== "no_coverage").length,
      ne: e.length, med: e.length ? median(e.map((p) => p.nox_kt)) : null,
      last: last ? last.nox_kt : null, date: last ? last.t.slice(0, 10) : "" };
  });
  let sortKey = "ne", sortAsc = false;
  function renderSummary() {
    const rows = [...summary].sort((a, b) => {
      const x = a[sortKey], y = b[sortKey];
      if (x == null || y == null) return (x == null) - (y == null);   // empty values last
      const cmp = typeof x === "string" ? x.localeCompare(y) : x - y;
      return sortAsc ? cmp : -cmp;
    });
    $("summary").querySelector("tbody").innerHTML = rows.map((r) =>
      `<tr data-c="${r.c}"><td>${esc(r.name)} (${r.c})</td><td>${esc(r.state)}</td><td class="num">${r.cap}</td>
       <td class="num">${r.n}</td><td class="num">${r.ne}</td><td class="num">${fmt(r.med)}</td>
       <td class="num">${fmt(r.last)}</td><td>${r.date || "–"}</td></tr>`).join("");
    for (const th of document.querySelectorAll("#summary th[data-k]")) {
      th.classList.toggle("sorted", th.dataset.k === sortKey);
      th.classList.toggle("asc", th.dataset.k === sortKey && sortAsc);
    }
    for (const tr of document.querySelectorAll("#summary tbody tr")) tr.addEventListener("click", () => {
      tsSel.value = tr.dataset.c;
      renderTimeseries();
      $("ts").scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
  for (const th of document.querySelectorAll("#summary th[data-k]")) th.addEventListener("click", () => {
    const k = th.dataset.k;
    sortAsc = k === sortKey ? !sortAsc : ["name", "state"].includes(k);
    sortKey = k;
    renderSummary();
  });
  renderSummary();

  // ── Method + footer ───────────────────────────────────────────────────────
  const M = S.method;
  $("method").innerHTML = `<ul>
    <li><b>Data:</b> TROPOMI/Sentinel-5P L2 tropospheric NO<sub>2</sub>, pixels with qa ≥ ${M.qa_min}, from NASA GES DISC. Downloaded granules are deleted after processing.</li>
    <li><b>Versions:</b> every estimate is first <span class="ver v-prelim">Preliminary</span> (near-real-time NRTI retrieval + GFS wind, same day), is recomputed with <span class="ver v-era5">ERA5 wind</span> about ${M.era5_delay} days later, and becomes <span class="ver v-final">Final</span> with the offline (OFFL) retrieval + ERA5 after about two weeks — again if a reprocessed (RPRO) retrieval appears. The page always shows the best version available; the version history is kept.</li>
    <li><b>Plume detection:</b> statistical core identification (running-median background, Gaussian smoothing, significance threshold) and boundary extension by contours, within ${M.proximity_km} km of the plant.</li>
    <li><b>Emission:</b> cross-sectional flux — ${M.min_sections}–${M.max_sections} sections perpendicular to the plume centreline, flux = Σ column × wind speed × Δx; sections beyond ${M.max_distance_km} km or inconsistent with the running mean are excluded; overpasses with a wind–plume angle above ${M.max_angle}° are rejected.</li>
    <li><b>Wind:</b> ERA5 reanalysis (Copernicus), or ${esc(M.wind_model)} (Open-Meteo) for preliminary estimates, at the overpass time; 925 hPa or half the boundary-layer height, whichever is better aligned with the plume.</li>
    <li><b>NO<sub>x</sub>:</b> NO<sub>x</sub>/NO<sub>2</sub> = ${M.nox_ratio}, chemical loss corrected with a ${M.lifetime_h} h NO<sub>x</sub> lifetime; reported as NO<sub>2</sub> mass (kt/yr).</li>
    <li><b>Caveats:</b> single-overpass estimates are noisy — use the running median. Near-real-time retrievals are less accurate than the offline product. Values flagged with a neighbouring plant may include its emissions. Plant locations: OpenStreetMap, checked against the WRI Global Power Plant Database.</li>
  </ul>`;
  $("footer").innerHTML = `Updated ${esc(S.generated)} UTC · ${S.overpasses.length} overpasses since ${days[0] || "–"}`;

  if (days.length) setDay(current);
})();
