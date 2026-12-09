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
    wind_rejected: "Wind not aligned", low_wind: "Wind too weak", no_estimate: "No flux", error: "Error",
  };
  const badgeClass = (s) => (s === "ok" ? "ok" : s === "wind_rejected" || s === "low_wind" || s === "no_estimate" ? "rej" : "no");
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

  // ── Day selector: calendar ────────────────────────────────────────────────
  // Days with at least one estimate are plain; days without one carry a cross. Observed days
  // without an estimate can still be opened (clouds, wind rejections); days without any data
  // cannot. Arrows step through the observed days.
  const hasEstimate = new Set(days.filter((d) => byDay[d].some((o) => o.status === "ok")));
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
                  "September", "October", "November", "December"];
  const dayLabel = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1].slice(0, 3)} ${d.slice(0, 4)}`;
  const ymd = (y, m, dd) => `${y}-${String(m + 1).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  const cal = $("calendar"), dayBtn = $("day-button");
  const hashDay = location.hash.slice(1);
  let current = days.includes(hashDay) ? hashDay : days[days.length - 1];
  let calMonth;                         // [year, month 0–11] shown in the calendar

  function drawCalendar() {
    const [y, m] = calMonth;
    const first = days[0], last = days[days.length - 1];
    const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;      // weeks start on Monday
    const nDays = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    let cells = "";
    for (let i = 0; i < lead; i++) cells += "<span></span>";
    for (let dd = 1; dd <= nDays; dd++) {
      const d = ymd(y, m, dd);
      if (d < first || d > last) { cells += `<span class="out">${dd}</span>`; continue; }
      const est = hasEstimate.has(d), seen = d in byDay;
      const cls = [est ? "est" : "none", d === current ? "sel" : ""].join(" ");
      const title = est ? `${dayLabel(d)}: ${byDay[d].filter((o) => o.status === "ok").length} estimates`
        : seen ? `${dayLabel(d)}: observed, no estimate` : `${dayLabel(d)}: no data`;
      cells += `<button type="button" class="${cls}" data-day="${d}" title="${title}" aria-label="${title}"`
        + `${seen ? "" : " disabled"}${d === current ? ' aria-current="date"' : ""}>${dd}</button>`;
    }
    const prevOk = ymd(y, m, 1) > first, nextOk = ymd(y, m, nDays) < last;
    cal.innerHTML = `<div class="cal-head">
        <button type="button" class="cal-step" data-step="-1" aria-label="Previous month"${prevOk ? "" : " disabled"}>&#8249;</button>
        <span>${MONTHS[m]} ${y}</span>
        <button type="button" class="cal-step" data-step="1" aria-label="Next month"${nextOk ? "" : " disabled"}>&#8250;</button>
      </div>
      <div class="cal-grid"><b>Mo</b><b>Tu</b><b>We</b><b>Th</b><b>Fr</b><b>Sa</b><b>Su</b>${cells}</div>
      <p class="cal-key"><span class="x">&#215;</span> no emission estimate on that day</p>`;
  }
  function openCalendar(open) {
    cal.hidden = !open;
    dayBtn.setAttribute("aria-expanded", open);
    if (open) {
      calMonth = [+current.slice(0, 4), +current.slice(5, 7) - 1];
      drawCalendar();
      (cal.querySelector(".sel") || cal.querySelector("button")).focus();
    }
  }
  dayBtn.addEventListener("click", () => openCalendar(cal.hidden));
  cal.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.step) {
      let [y, m] = calMonth;
      m += +b.dataset.step;
      if (m < 0) { m = 11; y--; } else if (m > 11) { m = 0; y++; }
      calMonth = [y, m];
      drawCalendar();
    } else if (b.dataset.day) {
      openCalendar(false);
      setDay(b.dataset.day);
      dayBtn.focus();
    }
  });
  // close on a click outside; composedPath() still holds the clicked element after a month step
  // has redrawn the calendar (cal.contains(e.target) is then false and closed it)
  document.addEventListener("click", (e) => {
    const path = e.composedPath();
    if (!cal.hidden && !path.includes(cal) && !path.includes(dayBtn)) openCalendar(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !cal.hidden) { openCalendar(false); dayBtn.focus(); }
  });

  function setDay(d) {
    current = d;
    dayBtn.innerHTML = `${dayLabel(d)}${hasEstimate.has(d) ? "" : ' <span class="x" title="No emission estimate">&#215;</span>'} <span class="caret">&#9662;</span>`;
    history.replaceState(null, "", "#" + d);
    const i = days.indexOf(d);
    $("prev-day").disabled = i <= 0;
    $("next-day").disabled = i >= days.length - 1;
    renderDay();
    renderTimeseries();
  }
  $("prev-day").addEventListener("click", () => setDay(days[days.indexOf(current) - 1]));
  $("next-day").addEventListener("click", () => setDay(days[days.indexOf(current) + 1]));
  // Default view: only plants with an estimate, no search or state filter (also after a reload,
  // when browsers would otherwise restore the last state of the form fields)
  $("only-ok").checked = true;
  $("search").value = "";
  $("only-ok").addEventListener("change", renderCards);
  $("search").addEventListener("input", renderCards);
  $("state-filter").addEventListener("change", renderCards);
  for (const st of [...new Set(codes.map((c) => S.stations[c].state).filter(Boolean))].sort())
    $("state-filter").add(new Option(st, st));

  // ── Map ───────────────────────────────────────────────────────────────────
  // Basemap drawn from web/basemap.js (Natural Earth, India point of view) — no
  // tile server, which also keeps the page working when opened from disk
  // The rest of the page works without the map (e.g. if leaflet.js fails to load)
  const markers = {};
  let markerScale = () => 1;
  if (window.L) {
    // India's full extent (Natural Earth outline in basemap.js, incl. Ladakh and the Andaman and
    // Nicobar Islands). The map opens fitted to it; zooming out and panning stop at it.
    const INDIA = L.latLngBounds([[6.45, 67.85], [37.35, 97.65]]);
    const map = L.map("map", { scrollWheelZoom: false, zoomSnap: 0.05, zoomDelta: 0.5, maxZoom: 9,
                               maxBounds: INDIA, maxBoundsViscosity: 1.0 });
    const fitIndia = () => {
      const z = map.getBoundsZoom(INDIA, false);     // largest zoom that still shows all of India
      map.setMinZoom(z);
      if (map.getZoom() === undefined || map.getZoom() <= z + 1e-6) map.fitBounds(INDIA, { animate: false });
    };
    fitIndia();
    // Circle sizes are set for a ~580 px wide map; smaller on narrow (phone) maps
    markerScale = () => Math.min(1, Math.max(0.6, map.getSize().x / 580));
    map.on("resize", () => { fitIndia(); renderMap(byDay[current] || []); });
    // Touch screens: while the map shows all of India a one-finger swipe scrolls the page (the
    // map is as wide as the screen); after zooming in (pinch or +) the map can be dragged
    if (L.Browser.mobile) {
      const setDrag = () => (map.getZoom() > map.getMinZoom() + 0.01 ? map.dragging.enable() : map.dragging.disable());
      map.on("zoomend", setDrag);
      setDrag();
    }
    const css0 = getComputedStyle(document.documentElement);
    const v = (n) => css0.getPropertyValue(n).trim();
    const B = window.BASEMAP;
    L.geoJSON(B.neighbours, { interactive: false,
      style: { color: v("--map-border"), weight: 0.6, fillColor: v("--map-other"), fillOpacity: 1 } }).addTo(map);
    L.geoJSON(B.india, { interactive: false,
      style: { color: v("--map-border"), weight: 1.1, fillColor: v("--map-land"), fillOpacity: 1 } }).addTo(map);
    L.geoJSON(B.states, { interactive: false,
      style: { color: v("--map-state"), weight: 0.6 } }).addTo(map);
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
    const order = ["ok", "wind_rejected", "low_wind", "no_estimate", "no_geometry", "no_plume", "no_wind", "too_cloudy", "error", "no_coverage"];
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
      const k = markerScale();
      const r = ok ? (5 + 2.2 * Math.sqrt(Math.max(b.nox_kt, 0))) * k : Math.max(3.5, 5 * k);
      markers[c].setStyle({ radius: r, weight: ok ? 1 : 1.3, color: ok ? okC : noC, fillColor: okC,
        fillOpacity: ok ? 0.45 : 0, opacity: b ? 1 : 0.45 });
      const txt = !b ? "Not observed" : ok ? `${fmt(b.nox_kt)} kt/yr NO<sub>x</sub>` : esc(STATUS_TEXT[b.status] || b.status);
      markers[c].bindTooltip(`<b>${esc(c)}</b> ${esc(S.stations[c].name)}<br>${txt}`);
    }
  }

  // ── Day view ──────────────────────────────────────────────────────────────
  function renderDay() {
    const rows = byDay[current] || [];
    $("day-title").textContent = new Date(current + "T00:00:00Z").toLocaleDateString("en-GB",
      { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    const times = [...new Set(rows.filter((o) => o.status !== "no_coverage").map((o) => o.t.slice(11, 16)))].sort();
    $("day-overpass").textContent = times.length
      ? `TROPOMI overpass ${times[0]}${times.length > 1 ? " to " + times[times.length - 1] : ""} UTC` : "No TROPOMI overpass";
    const seen = new Set(rows.filter((o) => o.status !== "no_coverage").map((o) => o.station));
    const ok = new Set(rows.filter((o) => o.status === "ok").map((o) => o.station));
    const cloudy = new Set(rows.filter((o) => o.status === "too_cloudy").map((o) => o.station));
    $("day-stats").innerHTML = [
      [`${ok.size}<small>/${codes.length}</small>`, "Number of sites with emission estimate"],
      [seen.size, "Sites within TROPOMI swath"],
      [cloudy.size, "Sites covered by clouds"],
    ].map(([v, l]) => `<div><dt>${v}</dt><dd>${l}</dd></div>`).join("");
    renderMap(rows);
    renderCards();
  }

  function overpassHtml(o) {
    const fig = o.figure
      ? `<button class="fig" type="button" data-src="${esc(o.figure)}" aria-label="Enlarge figure"><img loading="lazy" src="${esc(o.figure)}" alt="NO₂ plume and CSF cross-sections, ${esc(o.station)} ${esc(o.t)}"></button>`
      : `<div class="nofig-box"><div class="nofig">${esc(STATUS_TEXT[o.status] || o.status)}${o.reason ? ": " + esc(o.reason) : ""}</div></div>`;
    const m = o.status === "ok"
      ? `<div class="big"><span>NO<sub>x</sub> emission</span><b>${fmt(o.nox_kt)} <small>kt/yr</small></b></div>
         <div><span>NO<sub>2</sub> flux</span><b>${fmt(o.no2_kg_s, 3)} <small>kg/s</small></b></div>
         <div><span>Sections used</span><b>${o.n_valid}/${o.n_sections}</b></div>`
      : `<div><span>Status</span><b>${esc(STATUS_TEXT[o.status] || o.status)}</b></div>
         <div><span>Valid pixels</span><b>${o.valid_fraction == null ? "–" : Math.round(o.valid_fraction * 100) + "%"}</b></div>
         <div><span>Plume pixels</span><b>${o.plume_px ?? "–"}</b></div>`;
    const wind = o.wind_speed == null ? "" :
      `<div><span>Wind</span><b>${fmt(o.wind_speed)} <small>m/s</small></b></div>
       <div><span>Wind level</span><b>${o.wind_level === "925hpa" ? "925 hPa" : "PBLH/2"}</b></div>
       <div><span>Wind to plume angle</span><b>${fmt(o.angle, 0)}°</b></div>`;
    const warn = (o.shared ? `<p class="note"><b>Shared plume</b>also assigned to ${o.shared.split(",").map((c) =>
        esc(S.stations[c] ? `${S.stations[c].name} (${c})` : c)).join(", ")}</p>` : "")
      + (o.neighbours ? `<p class="note"><b>Neighbour</b>${esc(o.neighbours)} lies inside the plume</p>` : "");
    const [vLabel, vClass] = VERSION(o);
    // Three parts, placed in the card's top / figure / bottom rows (see renderCards)
    return {
      top: `<div class="otime">${esc(o.t.slice(11, 16))} UTC, orbit ${o.orbit}<span class="ver ${vClass}" title="${esc(versionTitle(o))}">${vLabel}</span></div>`,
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
      const cls = b ? badgeClass(b.status) : "no";
      const badge = `<span class="status ${cls}">${b ? esc(STATUS_TEXT[b.status] || b.status) : "Not observed"}</span>`;
      // One overpass at a time (the best first); orbit buttons switch when there are several,
      // so every card keeps the same height
      const shown = list.length ? [b, ...list.filter((o) => o !== b)] : [];
      const tabs = shown.length > 1
        ? `<div class="orbit-tabs" role="tablist">${shown.map((o, i) =>
            `<button type="button" role="tab" class="otab${i ? "" : " on"}" data-i="${i}" aria-selected="${!i}">${esc(o.t.slice(11, 16))} UTC${o.status === "ok" ? ", " + fmt(o.nox_kt) + " kt/yr" : ""}</button>`).join("")}</div>` : "";
      const parts = shown.map(overpassHtml);
      const part = (k) => parts.map((p, i) => `<div class="op" data-i="${i}"${i ? " hidden" : ""}>${p[k]}</div>`).join("");
      const members = st.members.length > 1
        ? `<div class="members">${st.members.length} plants: ${st.members.map((m) =>
            `${esc(m.name)}${m.capacity_mw ? " (" + m.capacity_mw + " MW)" : ""}`).join(", ")}</div>` : "";
      // Card = 3 parts (top text / figure / numbers), aligned across a grid row by alignCards()
      html.push(`<article class="card s-${cls}" id="card-${c}"><div class="ctop"><div class="card-head"><span class="code">${c}</span><div>
        <h3>${esc(st.name)}</h3><div class="cap">${st.capacity_mw} MW, ${esc(st.state || "")}, ${st.lat.toFixed(3)}°N ${st.lon.toFixed(3)}°E</div>${badge}${members}</div></div>
        ${tabs}${part("top")}</div>
        <div class="cfig">${shown.length ? part("fig") : `<div class="nofig-box"><div class="nofig">Not observed on this day</div></div>`}</div>
        <div class="cbot">${part("bot")}</div></article>`);
    }
    $("cards").innerHTML = html.join("") ||
      `<p class="empty">No plant matches${onlyOk ? " with an estimate on this day. Clear “With estimate only” to see all plants" : ""}.</p>`;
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
  window.addEventListener("resize", () => {
    clearTimeout(alignTimer);
    alignTimer = setTimeout(() => { alignCards(); renderTimeseries(); }, 100);
  });

  function focusCard(c) {
    // Show the clicked plant: clear the filters that hide it. "With estimate only" is turned
    // off only if this plant has no estimate on the day.
    $("search").value = "";
    $("state-filter").value = "";
    if (!(byDay[current] || []).some((o) => o.station === c && o.status === "ok")) $("only-ok").checked = false;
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
    // Drawn at the box's own width (1 SVG unit = 1 px), so the labels keep their size
    const W = Math.max(280, Math.round($("ts").clientWidth || 560)), H = W < 480 ? 230 : 270, L0 = 44, R0 = 6, T0 = 10, B0 = 28;
    const t0 = Date.parse(days[0] + "T00:00:00Z"), t1 = Date.parse(days[days.length - 1] + "T23:59:59Z");
    const ymax = Math.max(10, ...pts.map((p) => p.nox_kt)) * 1.1;
    const x = (t) => L0 + (W - L0 - R0) * (t - t0) / Math.max(t1 - t0, 1);
    const y = (v) => H - B0 - (H - T0 - B0) * v / ymax;

    const yt = niceTicks(ymax, 5).map((v) =>
      `<line x1="${L0}" x2="${W - R0}" y1="${y(v)}" y2="${y(v)}"/><text x="${L0 - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
    const nX = Math.max(2, Math.min(days.length, Math.floor((W - L0) / 105)));
    const xt = Array.from({ length: nX }, (_, i) => {
      const t = t0 + (t1 - t0) * (nX === 1 ? 0.5 : i / (nX - 1));
      const anchor = i === 0 ? "start" : i === nX - 1 ? "end" : "middle";   // end labels stay inside
      return `<text x="${x(t)}" y="${H - 8}" text-anchor="${anchor}">${new Date(t).toISOString().slice(0, 10)}</text>`;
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
      <div class="legend"><span><i class="k-pt"></i>Single overpass</span><span><i class="k-flag"></i>Neighbouring plant in plume</span>${med ? '<span><i class="k-med"></i>Running median, 30 days</span><span><i class="k-band"></i>25 to 75 % range</span>' : ""}<span><i class="k-day"></i>Selected day</span><span class="count">n = ${pts.length}</span></div>`;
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
  const nSites = codes.length;
  const nPlants = codes.reduce((n, c) => n + (S.stations[c].members.length || 1), 0);
  const totalGW = codes.reduce((t, c) => t + S.stations[c].capacity_mw, 0) / 1000;
  $("method").innerHTML = `<p>The plume detection and cross-sectional flux method used here is adapted from
    Sukumaran et al. (2026).</p>
  <p class="ref">Sukumaran, J., Pillai, D., Kuhlmann, G., Thilakan, V., and Dhiman, A.: Monitoring Indian CO<sub>2</sub>
    emissions: An integrated satellite-based dual-species approach using TROPOMI and CO2M retrievals,
    <i>Atmos. Meas. Tech.</i>, 19, 8229–8251,
    <a href="https://doi.org/10.5194/amt-19-8229-2026" target="_blank" rel="noopener">https://doi.org/10.5194/amt-19-8229-2026</a>, 2026.</p>
  <dl>
    <div><dt>Data</dt><dd>TROPOMI/Sentinel-5P L2 tropospheric NO<sub>2</sub>, pixels with qa ≥ ${M.qa_min}, from NASA GES DISC. Downloaded granules are deleted after processing.</dd></div>
    <div><dt>Plants</dt><dd>All coal and lignite power plants in India with a capacity of at least 1000 MW, plus the plants studied in Sukumaran et al. (2026). Large plants are selected because their NO<sub>2</sub> plumes are usually strong enough to stand out from the background at TROPOMI's resolution (about 3.5 × 5.5 km); plumes of smaller plants are rarely detectable. Plants less than 4 km apart cannot be separated by TROPOMI and are monitored as one site, which also includes smaller plants (≥ 100 MW) within that distance. The Singrauli plants (Vindhyachal, Singrauli, Anpara, Sasan and Rihand), whose plumes merge, form one site (VDL). In total ${nSites} sites with ${nPlants} plants and ${fmt(totalGW, 0)} GW. Locations and capacities: OpenStreetMap, checked against the WRI Global Power Plant Database.</dd></div>
    <div><dt>Versions</dt><dd>Every estimate is first <span class="ver v-prelim">Preliminary</span> (near-real-time NRTI retrieval and GFS wind, same day). It is recomputed with <span class="ver v-era5">ERA5 wind</span> about ${M.era5_delay} days later and becomes <span class="ver v-final">Final</span> with the offline (OFFL) retrieval and ERA5 after about two weeks, and again if a reprocessed (RPRO) retrieval appears. The page shows the best version available; the version history is kept.</dd></div>
    <div><dt>Wind</dt><dd>ERA5 reanalysis (Copernicus), or ${esc(M.wind_model)} (Open-Meteo) for preliminary estimates, at the overpass time; 925 hPa or half the boundary-layer height, whichever is better aligned with the plume. No estimate is made when the wind speed is below ${M.min_wind} m/s: in near-calm air the NO<sub>2</sub> is not carried away from the plant, so the cross-sectional flux method does not apply (shown as "Wind too weak").</dd></div>
    <div><dt>NO<sub>x</sub></dt><dd>NO<sub>x</sub>/NO<sub>2</sub> = ${M.nox_ratio}, chemical loss corrected with a ${M.lifetime_h} h NO<sub>x</sub> lifetime; reported as NO<sub>2</sub> mass (kt/yr).</dd></div>
    <div><dt>Caveats</dt><dd>Single-overpass estimates are noisy, so use the running median. Near-real-time retrievals are less accurate than the offline product. Values flagged with a neighbouring plant may include its emissions.</dd></div>
  </dl>`;
  $("footer").innerHTML = `Updated ${esc(S.generated)} UTC. ${S.overpasses.length} overpasses since ${days[0] || "–"}.`;

  if (days.length) setDay(current);
})();
