/* PariApp v2 — lit data/offre.json, value.json, summary.json du relais GitHub, affiche les tickets du jour composés
   côté serveur (data/tickets.json, optionnel) et génère en secours des tickets combinés Parions Sport point de vente
   avec les liens adj.st. Aucun framework, aucun build. Port de la v1 (artefact sql.js). */
"use strict";

// ---------- source de données ----------
const REPO = { owner: "RoStat", name: "pariApp", branch: "main" };
const qs = new URLSearchParams(location.search);
if (qs.get("branch")) REPO.branch = qs.get("branch");
const DATA_BASE = qs.get("data") || `https://raw.githubusercontent.com/${REPO.owner}/${REPO.name}/${REPO.branch}/data/`;
const RAW = (f) => DATA_BASE + f + (DATA_BASE.startsWith("http") ? "?t=" + Date.now() : "");
const ADJ = "&adj_t=1toqzbnl&pr=0";
const MARGE_SCAN_MIN = 45;        // un match dont la validation ferme dans moins de 45 min est exclu (temps d'aller scanner)
const OFFRE_VIEILLE_MIN = 60;     // au-delà, bandeau d'alerte
const MAX_LEGS = 12;

// TRJ (taux de retour joueur) mesuré ou prudent par marché, offre point de vente — un seul objet, à ajuster ici.
// 1N2/DC/OU25/BTTS : mesurés sur l'offre du 05/11/2026 ; buteur/doublé/décisif : estimations prudentes (marchés joueurs plus chargés).
const TRJ = { "1N2": 0.843, DC: 0.901, OU25: 0.832, BTTS: 0.824, team_total: 0.83, buteur: 0.75, double: 0.70, decisif: 0.75, double_match: 0.80 };
const TRJ_KEY = { fav: "1N2", outsider: "1N2", nul: "1N2", dc: "DC", total: "OU25", btts: "BTTS", buts_eq: "team_total", buteur: "buteur", double: "double", decisif: "decisif", double_match: "double_match" };
const TYPES = { fav: "1N2", outsider: "Outsider", nul: "Nul", dc: "Dbl chance", buts_eq: "Buts équipe", total: "+/- 2,5", buteur: "Buteur", double: "Doublé", decisif: "Décisif", double_match: "Doublé match", btts: "2 marquent", mene2: "Gagne ou +2" };
TRJ_KEY.mene2 = "1N2";
// Libellé de marché tel qu'attendu par journal/tickets.csv et clv.py
const MARKET_LIB = { fav: "1/N/2", outsider: "1/N/2", nul: "1/N/2", dc: "Double chance", total: "Plus/Moins 2,5", btts: "Les 2 équipes marquent", buts_eq: "Plus/Moins équipe", buteur: "Buteur", double: "Buteur 2 fois ou plus", decisif: "Joueur décisif", double_match: "Un doublé sera-t-il marqué ?" };

const STEPS = ["Accueil", "Périmètre", "Compétitions", "Réglages", "Matchs", "Tickets"];
const STEP_SUIVI = 7;             // tableau de bord « Suivi » (journal, résultats, stats), hors stepbar
const STEP_CLAUDE = 6;            // écran « Tickets du jour (Claude) », hors stepbar
const VALUE_BADGE_MIN = 3;        // value_pct d'une jambe Claude à partir duquel on affiche le badge value
// claude = contenu brut de data/tickets.json (null si absent) ; claudeTickets = ses tickets convertis au format local (finishTicket)
const S = {
  step: 0, offre: null, summary: null, value: null, events: [], byId: {}, legsByEvent: {}, valueByKey: {},
  scope: "soir", compsOn: new Set(), evOff: new Set(), tickets: [], loadError: null, claude: null, claudeTickets: [],
  prefs: { nb: 5, mise: 3, gmin: 200, gmax: 2000, style: "melange", favComps: [], budgetHebdo: 30 }
};
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };
Object.assign(S.prefs, ls.get("pariapp.prefs", {}));
S.scope = ls.get("pariapp.scope", "soir");
// tickets validés : {key, name, date, validated_at, mise, cote, legs:[{event_id, match, market, pick, market_id, pos, cote}]}
let validated = ls.get("pariapp.validated.v2", []);
const saveValidated = () => ls.set("pariapp.validated.v2", validated);

const $ = (s, r = document) => r.querySelector(s);
const el = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n, d = 2) => Number(n).toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: d });
const pct = (x) => Math.round(x * 100) + " %";
const hm = (ts) => new Date(ts * 1000).toLocaleString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dm = (iso) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const toast = (m) => { const t = $("#toast"); t.textContent = m; t.style.display = "block"; setTimeout(() => t.style.display = "none", 2400); };
const savePrefs = () => ls.set("pariapp.prefs", S.prefs);
const nowS = () => Date.now() / 1000;
const copy = (txt, okMsg) => navigator.clipboard.writeText(txt).then(() => toast(okMsg)).catch(() => toast("Copie refusée par le navigateur"));

// ---------- chargement ----------
async function fetchJson(name, optional) {
  try {
    const r = await fetch(RAW(name), { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    ls.set("pariapp.cache." + name, j);
    return j;
  } catch (e) {
    const cached = ls.get("pariapp.cache." + name, null);
    if (cached) { S.loadError = S.loadError || `${name} : ${e.message} (copie locale utilisée)`; return cached; }
    if (optional) return null;
    throw new Error(`${name} : ${e.message}`);
  }
}
// tickets.json est optionnel (404 = pas de tickets aujourd'hui) : ni cache local ni bandeau d'erreur.
async function fetchTickets() {
  try { const r = await fetch(RAW("tickets.json"), { cache: "no-store" }); if (!r.ok) return null; const j = await r.json(); return Array.isArray(j?.tickets) ? j : null; }
  catch (e) { return null; }
}
async function load() {
  render(0, "Chargement des données…");
  try {
    const [offre, summary, value, claude] = await Promise.all([fetchJson("offre.json"), fetchJson("summary.json", true), fetchJson("value.json", true), fetchTickets()]);
    S.offre = offre; S.summary = summary || {}; S.value = value || { rows: [], picks: [], min_value_pct: 3 }; S.claude = claude;
    prepare();
    S.claudeTickets = (claude?.tickets || []).filter(t => Array.isArray(t.legs) && t.legs.length).map(claudeTicket);
    appliquerRemplacements();
    render(0);
  } catch (e) { S.loadError = e.message; render(0, "Impossible de lire l'offre relayée : " + e.message); }
}
function offreAgeMin() { return S.offre?.offer_created_at ? (Date.now() - Date.parse(S.offre.offer_created_at)) / 60000 : null; }
const ageMin = (iso) => iso ? Math.round((Date.now() - Date.parse(iso)) / 60000) : null;

// ---------- préparation du pool de jambes ----------
function prepare() {
  const limit = nowS() + MARGE_SCAN_MIN * 60;
  S.events = S.offre.events.filter(e => e.fin_ts > limit && e.markets["1N2"]).sort((a, b) => a.start_ts - b.start_ts || a.match.localeCompare(b.match));
  S.byId = {}; S.events.forEach(e => S.byId[e.event_id] = e);
  S.valueByKey = {};
  (S.value.rows || []).forEach(r => { S.valueByKey[r.market_id + ":" + r.pos] = r; });
  const minV = S.value.min_value_pct ?? 3;
  const L = {};
  const add = (e, type, label, mk, o, player, pickLib) => {
    const v = S.valueByKey[mk.market_id + ":" + o.pos];
    (L[e.event_id] ||= []).push({ ev: e.event_id, type, label, cote: o.cote, mid: mk.market_id, pos: o.pos, player: player || null,
      market: MARKET_LIB[type], pick: pickLib || o.lib, value: v ? v.value_pct : null, isValue: !!(v && v.value_pct >= minV) });
  };
  S.events.forEach(e => {
    const m = e.markets; const home = e.home, away = e.away;
    const o1n2 = m["1N2"].outcomes;
    const h = o1n2.find(o => o.lib === "1"), n = o1n2.find(o => o.lib === "N"), a = o1n2.find(o => o.lib === "2");
    if (h && n && a) {
      const fav = h.cote <= a.cote ? h : a, dog = fav === h ? a : h;
      if (fav.cote >= 1.12 && fav.cote <= 1.8) add(e, "fav", (fav === h ? home : away) + " gagne", m["1N2"], fav);
      if (dog.cote >= 2.0 && dog.cote <= MAX_LEG) add(e, "outsider", (dog === h ? home : away) + " gagne", m["1N2"], dog);
      // Règle de risque (25/11/2026) : plus de « Match nul » ni de doublé joueur, aucune jambe au-dessus de MAX_LEG.
    }
    if (m.DC) m.DC.outcomes.forEach(o => { if (o.cote >= 1.15 && o.cote <= 1.65) add(e, "dc", { "1/N": home + " ou nul", "N/2": away + " ou nul", "1/2": "Pas de nul" }[o.lib] || o.lib, m.DC, o); });
    if (m.OU25) m.OU25.outcomes.forEach(o => { const plus = /^Plus/.test(o.lib); if (o.cote <= 1.75) add(e, "total", plus ? "+2,5 buts dans le match" : "−2,5 buts dans le match", m.OU25, o); });
    if (m.BTTS) m.BTTS.outcomes.forEach(o => { if (o.cote <= 1.8) add(e, "btts", o.lib === "Oui" ? "Les 2 équipes marquent" : "Une équipe ne marque pas", m.BTTS, o); });
    (m.team_totals || []).forEach(tt => { const p = tt.outcomes.find(o => /^Plus/.test(o.lib)); if (p && p.cote >= 1.12 && p.cote <= MAX_LEG) add(e, "buts_eq", tt.team + " +" + tt.line + " buts", { market_id: tt.market_id }, p); });
    if (m.buteur) m.buteur.outcomes.slice().sort((x, y) => x.cote - y.cote).slice(0, 2).filter(o => o.cote <= 2.3).forEach(o => add(e, "buteur", o.lib + " buteur", m.buteur, o, o.lib));
    if (m.decisif) m.decisif.outcomes.slice().sort((x, y) => x.cote - y.cote).slice(0, 2).filter(o => o.cote <= 1.85).forEach(o => add(e, "decisif", o.lib + " décisif (but ou passe)", m.decisif, o, o.lib));
    if (m.double_match) { const o = m.double_match.outcomes.find(o => o.lib === "Oui"); if (o && o.cote <= 1.85) add(e, "double_match", "Un doublé dans le match", m.double_match, o); }
  });
  S.legsByEvent = L;
  const created = S.offre.offer_created_at ? dm(S.offre.offer_created_at) : "?";
  $("#offreInfo").textContent = "offre du " + created;
}

// ---------- périmètre ----------
function scopeBounds() {
  const d = new Date(); const end = new Date(d); end.setHours(5, 0, 0, 0); if (end <= d) end.setDate(end.getDate() + 1);
  const days = { soir: 0, demain: 1, trois: 2, tout: 60 }[S.scope] ?? 0; end.setDate(end.getDate() + days);
  return [nowS(), end.getTime() / 1000];
}
const eventsInScope = () => { const [a, b] = scopeBounds(); return S.events.filter(e => e.start_ts >= a - 3600 && e.start_ts <= b); };
const compsInScope = () => { const c = {}; eventsInScope().forEach(e => { c[e.comp_id] ||= { id: e.comp_id, comp: e.comp, n: 0, first: e.start_ts, followed: e.followed }; c[e.comp_id].n++; }); return Object.values(c).sort((x, y) => (y.followed - x.followed) || y.n - x.n); };
const selectedEvents = () => eventsInScope().filter(e => S.compsOn.has(e.comp_id) && !S.evOff.has(e.event_id));

// ---------- générateur ----------
// w = poids de tirage par type ; maxLeg = cote max d'une jambe ; minTypes = diversité minimale ; legs = [min, max] ;
// coteRange (Discipliné) remplace la fourchette de gains ; only = types autorisés.
const MAX_LEG = 2.5;  // cote maximale d'une jambe (même valeur que config.json > tickets > cote_max_jambe)
const STYLES = {
  melange:    { w: { fav: 3, outsider: 0.8, dc: 1, buts_eq: 2, total: 1, buteur: 2, decisif: 2, double_match: 1, btts: 1 }, maxLeg: MAX_LEG, minTypes: 4, legs: [4, 10] },
  safe:       { w: { fav: 4, dc: 2, buts_eq: 3, total: 2, decisif: 3, buteur: 1, btts: 1, double_match: 1 }, maxLeg: 1.8, minTypes: 3, legs: [6, 12] },
  risque:     { w: { outsider: 3, buteur: 2, buts_eq: 2, fav: 1, total: 0.5, btts: 0.5 }, maxLeg: MAX_LEG, minTypes: 3, legs: [3, 7] },
  discipline: { w: { fav: 3, dc: 3, total: 2, btts: 2, outsider: 0.4 }, maxLeg: MAX_LEG, minTypes: 1, legs: [2, 3], coteRange: [3, 8] }
};
const STYLE_LABELS = { melange: "Mélange", safe: "Safe", risque: "Risqué", discipline: "Discipliné" };
// Couvertures : deux tickets qui portent des sélections incompatibles sur le même match (ex. « Lyon gagne » et « Match nul »).
// Jamais dans un même ticket (une sélection par match, garanti par genTicket) ; entre tickets c'est une couverture, affichée pour être choisie en connaissance de cause.
function winSet(l) {
  if (l.type === "fav" || l.type === "outsider") return new Set([l.pick]);
  if (l.type === "nul") return new Set(["N"]);
  if (l.type === "dc") return new Set(l.pick.split("/"));
  return null;
}
function opposed(a, b) {
  if (a.ev !== b.ev) return false;
  if (a.mid === b.mid) return a.pos !== b.pos;
  const wa = winSet(a), wb = winSet(b);
  return !!(wa && wb && ![...wa].some(x => wb.has(x)));
}
function pickWeighted(items, wf) { let tot = 0; const ws = items.map(i => { const w = wf(i); tot += w; return w; }); let r = Math.random() * tot; for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; } return items[items.length - 1]; }
function legWeight(cfg, l, legs, usedEv) {
  let w = cfg.w[l.type] || 0;
  if (!w) return 0;
  if (l.isValue) w *= 2.5;                       // préférence pour les jambes à valeur positive (Pinnacle)
  else if (l.value != null && l.value < -8) w *= 0.5; // jambe nettement surcotée par FDJ
  if (usedEv[l.ev]) w *= 0.25;                   // match déjà utilisé par un autre ticket
  if (legs.some(x => x.type === l.type)) w *= 0.5; // diversité des types
  return w;
}
function genTicket(pool, cfg, cmin, cmax, usedEv, usedPl, usedLegs = []) {
  let best = null;
  const maxLegs = Math.min(cfg.legs[1], MAX_LEGS);
  for (let attempt = 0; attempt < 400; attempt++) {
    const legs = []; const evs = new Set(); let cote = 1;
    for (let i = 0; i < maxLegs; i++) {
      const cands = pool.filter(l => !evs.has(l.ev) && cfg.w[l.type] && l.cote <= cfg.maxLeg && (!l.player || (usedPl[l.player] || 0) < 2) && cote * l.cote <= cmax * 1.02
        && !usedLegs.some(u => opposed(u, l)));  // règle dure : pas de couverture entre tickets, un même match ne porte que des choix compatibles
      if (!cands.length) break;
      const leg = pickWeighted(cands, l => legWeight(cfg, l, legs, usedEv));
      legs.push(leg); evs.add(leg.ev); cote *= leg.cote;
      if (cote >= cmin && legs.length >= cfg.legs[0]) break;
    }
    if (cote < cmin || cote > cmax || legs.length < cfg.legs[0]) continue;
    const types = new Set(legs.map(l => l.type)).size; if (types < Math.min(cfg.minTypes, legs.length)) continue;
    const overlap = legs.filter(l => usedEv[l.ev]).length;
    const nValue = legs.filter(l => l.isValue).length;
    const score = types - 0.12 * legs.length - 0.8 * overlap + 0.5 * nValue + Math.random() * 0.3;
    if (!best || score > best.score) best = { legs, cote, score };
  }
  return best;
}
function nameTicket(legs, taken, style) {
  const c = {}; legs.forEach(l => c[l.type] = (c[l.type] || 0) + 1);
  const goals = (c.buts_eq || 0) + (c.total || 0) + (c.double_match || 0) + (c.btts || 0);
  let n = "Le classique";
  if (style === "discipline") n = "Le discipliné";
  else if (legs.length <= 4) n = "Court et piquant";
  else if ((c.outsider || 0) + (c.nul || 0) >= 2) n = "Les outsiders ont des dents";
  else if (goals >= legs.length / 2) n = "Pluie de buts";
  else if ((c.double || 0) + (c.buteur || 0) >= 3) n = "Les stars";
  const alt = ["Le funambule", "La tournée des stades", "Le métronome", "L'audacieux", "Le fil du rasoir", "La belle équipe", "Le coup de poker", "Le grand huit", "Le sobre", "Le posé"];
  let k = n, i = 0; while (taken.has(k)) { k = alt[i % alt.length] + (i >= alt.length ? " " + (Math.floor(i / alt.length) + 1) : ""); i++; } taken.add(k); return k;
}
function targetRange(cfg) { return cfg.coteRange ? cfg.coteRange : [S.prefs.gmin / S.prefs.mise, S.prefs.gmax / S.prefs.mise]; }
function buildPool() { const pool = []; selectedEvents().forEach(e => (S.legsByEvent[e.event_id] || []).forEach(l => pool.push(l))); return pool; }
function generateAll() {
  const pool = buildPool(); const cfg = STYLES[S.prefs.style] || STYLES.melange; const [cmin, cmax] = targetRange(cfg);
  const usedEv = {}, usedPl = {}, taken = new Set(), usedLegs = []; S.tickets = [];
  for (let k = 0; k < S.prefs.nb; k++) {
    const t = genTicket(pool, cfg, cmin, cmax, usedEv, usedPl, usedLegs); if (!t) break;
    t.legs.forEach(l => { usedEv[l.ev] = (usedEv[l.ev] || 0) + 1; if (l.player) usedPl[l.player] = (usedPl[l.player] || 0) + 1; usedLegs.push(l); });
    S.tickets.push(finishTicket(t.legs, nameTicket(t.legs, taken, S.prefs.style)));
  }
}
// Combi Boosté (grille de l'offre) : bonus sur le gain net si n >= 4 sélections et chaque cote >= min_cote ; plafond du bonus.
function boostFor(legs) {
  const b = S.offre.boost || {}; if (!b.enabled || !b.grid_pct) return 0;
  if (legs.length < 4 || legs.some(l => l.cote < (b.min_cote || 1.2))) return 0;
  return (b.grid_pct[String(legs.length)] || 0) / 100;
}
function finishTicket(legs, name) {
  legs = legs.slice().sort((a, b) => S.byId[a.ev].start_ts - S.byId[b.ev].start_ts);
  const cote = legs.reduce((p, l) => p * l.cote, 1);
  const boost = boostFor(legs); const mise = S.prefs.mise; const b = S.offre.boost || {};
  const bonus = Math.min(mise * (cote - 1) * boost, b.additional_winning_limit ?? Infinity);
  const gain = Math.min(mise * cote + bonus, b.max_win ?? Infinity);
  // TRJ effectif = produit des TRJ des marchés × multiplicateur du bonus (le bonus porte sur le gain net : 1 + boost × (1 − 1/cote))
  const trj = legs.reduce((p, l) => p * (TRJ[TRJ_KEY[l.type]] || 0.8), 1) * (1 + boost * (1 - 1 / cote));
  return { name, legs, cote, boost, gain, trj, mise, deadline: Math.min(...legs.map(l => S.byId[l.ev].fin_ts)), link: linkFor(legs), key: keyFor(legs) };
}
const linkFor = (legs) => "https://33xb.adj.st/betslip?bet_type=1&" + legs.map(l => "market_id=" + l.mid + "," + l.pos).join("&") + ADJ;
const keyFor = (legs) => legs.map(l => l.mid + ":" + l.pos).sort().join("|");
// Un match d'une jambe Claude peut avoir disparu de l'offre rafraîchie : on retombe sur les champs portés par le ticket.
const legMatch = (l) => S.byId[l.ev]?.match ?? l.match ?? "";
const legStart = (l) => S.byId[l.ev]?.start_ts ?? l.start_ts ?? 0;

// ---------- tickets du jour (data/tickets.json, composés et vérifiés côté serveur) ----------
// Conversion au format des tickets locaux pour réutiliser validé / journal / récap. cote, gain, boost, trj sont ceux du fichier.
function claudeTicket(t) {
  const legs = t.legs.map(l => ({ ev: l.event_id, match: l.match, start_ts: l.start_ts, comp: l.comp, type: l.type, label: l.label, cote: +l.cote, mid: l.market_id, pos: l.pos,
    player: l.player || null, market: l.market || MARKET_LIB[l.type] || l.mk || "", pick: l.pick, value: l.value_pct ?? null, isValue: l.value_pct != null && l.value_pct >= VALUE_BADGE_MIN, why: l.why || "" }))
    .sort((a, b) => legStart(a) - legStart(b));
  const cote = t.cote ?? legs.reduce((p, l) => p * l.cote, 1);
  return { id: t.id, name: t.name || "Ticket", story: t.story || "", style: t.style, legs, cote, boost: t.boost || 0, gain: t.gain ?? 0, trj: t.trj ?? 0, rembourse: t.rembourse || 0, mise: t.mise ?? S.prefs.mise,
    deadline: t.deadline_ts ?? (t.deadline ? Date.parse(t.deadline) / 1000 : Math.min(...legs.map(l => S.byId[l.ev]?.fin_ts ?? legStart(l)))), link: t.link || linkFor(legs), key: keyFor(legs), checks: t.checks || {} };
}
// ---------- remplacement d'une sélection par l'utilisateur ----------
// Toutes les sélections jouables d'un match (hors nul et paris joueur), lues dans l'offre relayée, sans les filtres du générateur.
function optionsDuMatch(e) {
  const out = []; const m = e.markets; const home = e.home, away = e.away;
  const add = (type, label, mk, o, market) => { if (o && o.cote > 1) out.push({ ev: e.event_id, match: e.match, start_ts: e.start_ts, comp: e.comp, type, label, cote: +o.cote, mid: mk.market_id, pos: o.pos, player: null, market, pick: o.lib, value: null, isValue: false, why: "Choisi par toi" }); };
  if (m["1N2"]) { const os = m["1N2"].outcomes; const h = os.find(o => o.lib === "1"), a = os.find(o => o.lib === "2");
    if (h && a) { add(h.cote <= a.cote ? "fav" : "outsider", home + " gagne", m["1N2"], h, "1/N/2"); add(a.cote < h.cote ? "fav" : "outsider", away + " gagne", m["1N2"], a, "1/N/2"); } }
  if (m.mene2) m.mene2.outcomes.forEach(o => add("mene2", o.lib + " gagne ou mène de 2 buts", m.mene2, o, "Equipe mène de 2 buts ou gagne"));
  if (m.DC) m.DC.outcomes.forEach(o => add("dc", { "1/N": home + " ou nul", "N/2": away + " ou nul", "1/2": "Pas de nul" }[o.lib] || o.lib, m.DC, o, "Double chance"));
  if (m.OU25) m.OU25.outcomes.forEach(o => add("total", /^Plus/.test(o.lib) ? "+2,5 buts dans le match" : "−2,5 buts dans le match", m.OU25, o, "Plus/Moins 2,5"));
  if (m.BTTS) m.BTTS.outcomes.forEach(o => add("btts", o.lib === "Oui" ? "Les 2 équipes marquent" : "Une équipe ne marque pas", m.BTTS, o, "Les 2 équipes marquent"));
  (m.team_totals || []).forEach(tt => { const p = tt.outcomes.find(o => /^Plus/.test(o.lib)); add("buts_eq", tt.team + " +" + tt.line + " buts", { market_id: tt.market_id }, p, "Plus/Moins " + tt.team); });
  return out;
}
// 3 sélections du même match (marchés différents, cotes les plus proches) + 2 sur d'autres matchs absents du ticket.
function remplacants(t, l) {
  const now = nowS(); const proche = (a, b) => Math.abs(Math.log(a.cote / l.cote)) - Math.abs(Math.log(b.cote / l.cote));
  const evs = (S.offre?.events || []).filter(e => e.fin_ts > now);
  const e0 = evs.find(e => e.event_id === l.ev);
  const meme = (e0 ? optionsDuMatch(e0) : []).filter(o => !(o.mid === l.mid && o.pos === l.pos)).sort(proche);
  const pris = new Set(), a = [];
  meme.forEach(o => { if (a.length < 3 && !pris.has(o.mid)) { pris.add(o.mid); a.push(o); } });
  const dans = new Set(t.legs.map(x => x.ev));
  const autres = evs.filter(e => !dans.has(e.event_id) && e.fin_ts > now + 15 * 60).flatMap(e => optionsDuMatch(e).filter(o => o.type === l.type).sort(proche).slice(0, 1)).sort(proche).slice(0, 2);
  return { meme: a, autres };
}
// Recalcule cote, bonus, gain, TRJ, fermeture et lien d'un ticket après un remplacement (mise inchangée).
function recalcule(t) {
  t.legs.sort((x, y) => legStart(x) - legStart(y));
  const cote = t.legs.reduce((p, l) => p * l.cote, 1); const boost = boostFor(t.legs); const b = S.offre.boost || {};
  const bonus = Math.min(t.mise * (cote - 1) * boost, b.additional_winning_limit ?? Infinity);
  t.cote = cote; t.boost = boost; t.gain = Math.min(t.mise * cote + bonus, b.max_win ?? Infinity);
  t.trj = t.legs.reduce((p, l) => p * (TRJ[TRJ_KEY[l.type]] || 0.8), 1) * (1 + boost * (1 - 1 / cote));
  const fin = (l) => (S.offre.events.find(e => e.event_id === l.ev) || {}).fin_ts ?? (legStart(l) - 300);
  t.deadline = Math.min(...t.legs.map(fin)); t.link = linkFor(t.legs); t.key = keyFor(t.legs); t.rembourse = 0; t.modifie = true;
}
// Les remplacements restent sur ce téléphone, rangés par ticket d'origine, et sont rejoués au rechargement tant que le ticket existe.
const rempl = () => ls.get("pariapp.remplacements", {});
function remplacer(t, i, o) {
  const r = rempl(); const k = t.key0 || t.key; (r[k] ||= {})[t.legs[i].mid0 || (t.legs[i].mid + ":" + t.legs[i].pos)] = o; ls.set("pariapp.remplacements", r);
  o.mid0 = t.legs[i].mid0 || (t.legs[i].mid + ":" + t.legs[i].pos); t.key0 = k; t.legs[i] = o; recalcule(t);
}
function appliquerRemplacements() {
  const r = rempl(); const now = nowS(); let garde = {};
  S.claudeTickets.forEach(t => { const mine = r[t.key]; if (!mine) return; garde[t.key] = mine; t.key0 = t.key; let touche = false;
    t.legs.forEach((l, i) => { const o = mine[l.mid + ":" + l.pos]; if (o && legStart(o) > now) { o.mid0 = l.mid + ":" + l.pos; t.legs[i] = o; touche = true; } });
    if (touche) recalcule(t); });
  ls.set("pariapp.remplacements", garde);
}
function annulerRemplacements(t) { const r = rempl(); delete r[t.key0 || t.key]; ls.set("pariapp.remplacements", r); const k = t.key0 || t.key; load().then(() => { if (S.claudeTickets.length) { S.focus = { k }; render(STEP_CLAUDE); } }); }
function ouvrirRemplacement(t, i) {
  const l = t.legs[i]; const { meme, autres } = remplacants(t, l);
  const ligne = (o, j) => `<div class="ropt" data-j="${j}"><span class="m"><b>${esc(o.label)}</b><br><span class="mut small">${esc(o.match)} · ${hm(o.start_ts)}</span></span><span class="c">${fmt(o.cote)}</span></div>`;
  const tous = [...meme, ...autres];
  const box = el(`<div class="modal"><div class="mbox"><h2 style="margin:0 0 6px">Remplacer une sélection</h2>
    <p class="small" style="margin:0 0 8px">Sélection actuelle : <b>${esc(l.label)}</b> (${fmt(l.cote)})<br><span class="mut">${esc(legMatch(l))}</span></p>
    ${meme.length ? `<p class="mut small" style="margin:6px 0 2px">Sur le même match</p>` + meme.map((o, j) => ligne(o, j)).join("") : `<p class="mut small">Ce match n'est plus dans l'offre.</p>`}
    ${autres.length ? `<p class="mut small" style="margin:8px 0 2px">Sur un autre match</p>` + autres.map((o, j) => ligne(o, meme.length + j)).join("") : ""}
    <p class="mut small" style="margin:8px 0 0">La cote, le gain et le lien du ticket sont recalculés. Ton choix n'est pas vérifié contre les autres tickets, et le ticket modifié n'entre pas dans le suivi.</p>
    <div class="row" style="margin-top:10px;justify-content:flex-end"><button class="sm" id="rclose">Garder la sélection actuelle</button></div></div></div>`);
  document.body.appendChild(box);
  const fermer = () => box.remove();
  box.onclick = (e) => { if (e.target === box) fermer(); }; box.querySelector("#rclose").onclick = fermer;
  box.querySelectorAll(".ropt").forEach(r => r.onclick = () => { const o = tous[+r.dataset.j]; remplacer(t, i, o); fermer(); S.focus = { k: t.key0, sel: o.mid + ":" + o.pos }; render(STEP_CLAUDE); toast("Sélection remplacée"); });
}
const claudePlayable = () => S.claudeTickets.filter(t => t.deadline > nowS());   // jouable jusqu'à la fermeture réelle FDJ
function regenTicket(i) {
  const pool = buildPool(); const cfg = STYLES[S.prefs.style] || STYLES.melange; const usedEv = {}, usedPl = {}, taken = new Set(), usedLegs = [];
  S.tickets.forEach((t, j) => { if (j === i) return; taken.add(t.name); t.legs.forEach(l => { usedEv[l.ev] = (usedEv[l.ev] || 0) + 1; if (l.player) usedPl[l.player] = (usedPl[l.player] || 0) + 1; usedLegs.push(l); }); });
  const [cmin, cmax] = targetRange(cfg);
  const t = genTicket(pool, cfg, cmin, cmax, usedEv, usedPl, usedLegs);
  if (!t) { toast("Pas d'autre combinaison possible avec ces matchs"); return; }
  S.tickets[i] = finishTicket(t.legs, nameTicket(t.legs, taken, S.prefs.style)); render(5);
}
function dropLeg(i, j) {
  const t = S.tickets[i]; if (t.legs.length <= 2) { toast("Ticket trop court : régénère plutôt"); return; }
  S.tickets[i] = finishTicket(t.legs.filter((_, k) => k !== j), t.name); render(5);
}

// ---------- tickets validés, budget hebdo, export ----------
function weekStart() { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); d.setHours(0, 0, 0, 0); return d.getTime(); }
const validatedThisWeek = () => validated.filter(v => Date.parse(v.validated_at) >= weekStart());
const spentThisWeek = () => validatedThisWeek().reduce((s, v) => s + (v.mise || 0), 0);
const isValidated = (key) => validated.some(v => v.key === key);
function setValidated(t, on) {
  validated = validated.filter(v => v.key !== t.key);
  if (on) {
    const now = new Date();
    validated.push({ key: t.key, name: t.name, date: now.toISOString().slice(0, 10), validated_at: now.toISOString(), mise: t.mise, cote: t.cote,
      legs: t.legs.map(l => ({ event_id: l.ev, match: legMatch(l), market: l.market, pick: l.pick, market_id: l.mid, pos: l.pos, cote: l.cote })) });
  }
  saveValidated();
}
function csvJournal(items) {
  const esc = (s) => String(s ?? "").replace(/[;\n\r]/g, " ");
  const lines = ["date;ticket;event_id;match;market;pick;market_id;pos;cote_prise;mise;resultat"];
  items.forEach(v => v.legs.forEach(l => lines.push([v.date, v.name, l.event_id, l.match, l.market, l.pick, l.market_id, l.pos, String(l.cote).replace(".", ","), String(v.mise).replace(".", ","), ""].map(esc).join(";"))));
  return lines.join("\n") + "\n";
}
function exportJournal() {
  const items = validated.slice().sort((a, b) => a.validated_at.localeCompare(b.validated_at));
  if (!items.length) { toast("Aucun ticket validé à exporter"); return; }
  const csv = csvJournal(items);
  copy(csv, `Journal copié (${items.length} ticket(s)) — à coller dans journal/tickets.csv`);
  try {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" }); const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "tickets_" + new Date().toISOString().slice(0, 10) + ".csv"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { }
}
function hedges() {
  const out = [];
  S.tickets.forEach((t, i) => t.legs.forEach(a => S.tickets.slice(i + 1).forEach(u => u.legs.forEach(b => { if (opposed(a, b)) out.push({ match: S.byId[a.ev].match, a: a.label, ta: t.name, b: b.label, tb: u.name }); }))));
  return out;
}
// ---------- envoi d'un ticket par WhatsApp ----------
// Le nom et le numéro du contact restent sur ce téléphone (localStorage) : l'appli et le dépôt sont publics, on n'y écrit aucun numéro.
// WhatsApp ouvre la conversation avec le message prêt ; il reste à appuyer sur « envoyer » (aucune appli web ne peut envoyer à ta place).
const contact = () => ls.get("pariapp.contact", { nom: "Ahmed", tel: "" });
function reglerContact() {
  const c = contact();
  const nom = prompt("Prénom du contact", c.nom || "Ahmed"); if (nom === null) return null;
  const tel = prompt(`Numéro WhatsApp de ${nom || "ton contact"}, au format international (ex. 33612345678 pour le 06 12 34 56 78)`, c.tel || ""); if (tel === null) return null;
  let n = tel.replace(/\D/g, ""); if (n.startsWith("00")) n = n.slice(2); else if (n.startsWith("0")) n = "33" + n.slice(1);
  if (n.length < 9) { toast("Numéro incomplet"); return null; }
  const v = { nom: nom.trim() || "Ahmed", tel: n }; ls.set("pariapp.contact", v); return v;
}
function envoyer(t) {
  let c = contact(); if (!c.tel) { c = reglerContact(); if (!c) return; }
  const txt = `${t.name}\nCote ${fmt(t.cote)} → ${fmt(t.gain)} € pour ${fmt(t.mise)} € · à valider avant ${hm(t.deadline)}\n`
    + t.legs.map(l => `• ${legMatch(l)} : ${l.label} (${fmt(l.cote)})`).join("\n") + `\n${t.link}`;
  window.open(`https://wa.me/${c.tel}?text=${encodeURIComponent(txt)}`, "_blank", "noopener");
}
function recap(list = S.tickets, hd = hedges()) {
  return list.map(t => `${t.name} · ${t.legs.length} sél. · cote ${fmt(t.cote)} → ${fmt(t.gain)} € pour ${fmt(t.mise)} € · TRJ ${pct(t.trj)} · avant ${hm(t.deadline)}\n`
    + (t.story ? `${t.story}\n` : "")
    + t.legs.map(l => `  ${hm(legStart(l))}  ${legMatch(l)} : ${l.label} ${fmt(l.cote)}${l.isValue ? " (value)" : ""}`).join("\n") + `\n${t.link}`).join("\n\n")
    + (hd.length ? "\n\nCouvertures : " + hd.map(h => `${h.match} (${h.ta} / ${h.tb})`).join(" ; ") : "");
}

// ---------- rendu ----------
function banner() {
  const out = []; const age = offreAgeMin(); const s = S.summary || {};
  if (S.loadError) out.push(`<div class="banner bad">${esc(S.loadError)}</div>`);
  if (age != null && age > OFFRE_VIEILLE_MIN) out.push(`<div class="banner warn">Offre relayée il y a ${Math.round(age)} min : les cotes ont pu bouger, celles de l'appli FDJ font foi.</div>`);
  if (s.last_error) out.push(`<div class="banner warn">Relais : ${esc(s.last_error)}</div>`);
  return out.join("");
}
function render(step, msg) {
  S.step = step; $("#stepbar").innerHTML = STEPS.map((s, i) => `<span class="${i <= step ? 'on' : ''}" title="${s}"></span>`).join("");
  const m = $("#main"); m.innerHTML = banner();
  if (step === 0) {
    const s = S.summary || {}; const age = offreAgeMin();
    const ko = (s.next_followed_kickoffs || []).filter(k => Date.parse(k.fin) > Date.now()).slice(0, 10);
    const spent = spentThisWeek(); const cap = S.prefs.budgetHebdo || 0;
    // Tickets du jour composés côté serveur : carte principale en tête s'il en reste au moins un jouable, sinon mention discrète plus bas.
    const cl = S.claude; const play = claudePlayable();
    if (cl && cl.check && cl.check.ok === false) m.appendChild(el(`<div class="banner bad">Tickets Claude : vérification en échec${cl.check.errors?.length ? " — " + esc(cl.check.errors[0]) : ""}. Compose toi-même ou vérifie chaque cote.</div>`));
    if (play.length) {
      const oAge = ageMin(cl.offer_created_at); const next = Math.min(...play.map(t => t.deadline));
      const stale = S.offre && cl.offer_created_at && S.offre.offer_created_at && Date.parse(S.offre.offer_created_at) > Date.parse(cl.offer_created_at) + 60000;
      m.appendChild(el(`<div class="card ticket"><h2>Tickets du jour (Claude)</h2>
        <p class="small">Composés à <b>${esc(dm(cl.generated_at))}</b> sur l'offre FDJ de ${cl.offer_created_at ? esc(dm(cl.offer_created_at)) : "?"}${oAge != null ? ` (${oAge} min)` : ""}.</p>
        <p class="small"><b>${play.length}</b> ticket${play.length > 1 ? "s" : ""} jouable${play.length > 1 ? "s" : ""}${S.claudeTickets.length > play.length ? ` (${S.claudeTickets.length - play.length} périmé${S.claudeTickets.length - play.length > 1 ? "s" : ""})` : ""} · première validation avant <b>${esc(hm(next))}</b>.</p>
        ${stale ? `<p class="small warn">L'offre relayée a été rafraîchie depuis : les cotes de l'appli FDJ font foi.</p>` : ""}
        <button class="pri" id="goClaude" style="width:100%">Voir les tickets →</button></div>`));
      $("#goClaude").onclick = () => render(STEP_CLAUDE);
    }
    m.appendChild(el(`<div class="card"><h2>État des données</h2>
      ${S.offre ? `<p class="small">Offre FDJ du <b>${esc(dm(S.offre.offer_created_at))}</b> (${age != null ? Math.round(age) + " min" : "?"}), relayée ${s.fetched_at ? esc(dm(s.fetched_at)) : "?"} · ${S.events.length} matchs jouables.</p>
      <p class="small">Référence Pinnacle : ${s.last_snapshot_at ? `relevé ${esc(dm(s.last_snapshot_at))} (${esc(s.last_snapshot_kind || "")}), <b>${s.picks_count ?? 0}</b> sélection(s) à valeur positive` : "aucun relevé pour l'instant"}${s.credits_remaining != null ? ` · ${s.credits_remaining} crédits API restants` : ""}.</p>`
      : `<p class="mut">${esc(msg || "")}</p>`}
      ${cap ? `<p class="small">Budget hebdo : <b>${fmt(spent)} €</b> validés / ${fmt(cap)} €</p><div class="meter"><i class="${spent > cap ? 'over' : ''}" style="width:${Math.min(100, 100 * spent / cap)}%"></i></div>` : ""}
    </div>`));
    if (ko.length) {
      const c = el(`<div class="card"><h2>Prochains coups d'envoi suivis</h2><table class="ko"></table></div>`);
      ko.forEach(k => c.querySelector("table").appendChild(el(`<tr><td>${esc(k.match)}<br><span class="mut">${esc(k.comp)}</span></td><td>${esc(dm(k.start))}</td></tr>`)));
      m.appendChild(c);
    }
    if (!play.length) {
      m.appendChild(el(`<div class="card"><p class="mut" style="margin:0">Pas de tickets Claude pour l'instant (passage prévu vers 17h30, 12h30 le week-end).${S.claudeTickets.length ? ` Les ${S.claudeTickets.length} tickets composés à ${esc(dm(cl.generated_at))} sont périmés.` : ""}</p>
        ${S.claudeTickets.length ? `<button class="sm" id="goClaude" style="margin-top:8px">Voir les tickets périmés</button>` : ""}</div>`));
      if (S.claudeTickets.length) $("#goClaude").onclick = () => render(STEP_CLAUDE);
    }
    m.appendChild(el(`<div class="card"><button class="${play.length ? "" : "pri"}" id="go" ${S.offre ? "" : "disabled"} style="width:100%">${play.length ? "Composer moi-même" : "Préparer ma soirée →"}</button>
      <div class="row" style="margin-top:8px"><button class="sm" id="goSuivi">Suivi</button><button class="sm" id="share">Partager l'appli</button><button class="sm" id="reload">Recharger les données</button><button class="sm" id="exp0">Exporter le journal (${validated.length})</button></div>
      <p class="mut small" style="margin-top:8px">Outil d'organisation : il ne crée pas d'avantage, que les tickets soient composés par Claude ou ici. Le TRJ point de vente est plafonné à 76,5 %, un combiné multiplie les marges ; chaque ticket affiche son TRJ effectif.</p></div>`));
    if (S.offre) $("#go").onclick = () => render(1);
    $("#reload").onclick = () => { S.loadError = null; load(); };
    $("#goSuivi").onclick = () => render(STEP_SUIVI);
    // Partage de l'adresse de l'appli : feuille de partage du téléphone (WhatsApp, SMS…), sinon copie dans le presse-papiers.
    $("#share").onclick = () => { const url = location.origin + location.pathname;
      if (navigator.share) navigator.share({ title: "PariApp", text: "Les tickets Parions Sport du jour", url }).catch(() => { });
      else copy(url, "Adresse de l'appli copiée"); };
    $("#exp0").onclick = exportJournal;
  }
  if (step === 1) {
    const opts = [["soir", "Ce soir"], ["demain", "+ demain"], ["trois", "3 jours"], ["tout", "Tout"]];
    m.appendChild(el(`<div class="card"><h2>Périmètre</h2><div class="row">${opts.map(([k, l]) => `<span class="chip ${S.scope === k ? 'on' : ''}" data-k="${k}">${l}</span>`).join("")}</div><p class="mut" id="cnt"></p></div>`));
    const upd = () => { $("#cnt").textContent = eventsInScope().length + " matchs de football dans ce périmètre (validation possible encore ≥ 45 min)"; };
    m.querySelectorAll(".chip").forEach(c => c.onclick = () => { S.scope = c.dataset.k; ls.set("pariapp.scope", S.scope); m.querySelectorAll(".chip").forEach(x => x.classList.toggle("on", x === c)); upd(); });
    upd(); nav(m, 0, 2);
  }
  if (step === 2) {
    const comps = compsInScope();
    if (!S.compsOn.size) (S.prefs.favComps.length ? S.prefs.favComps : [45461, 45460, 46231, 45452]).forEach(id => { if (comps.some(c => c.id === id)) S.compsOn.add(id); });
    const card = el(`<div class="card"><h2>Compétitions</h2><div class="row" style="margin-bottom:6px"><button class="sm" id="all">Tout</button><button class="sm" id="none">Aucune</button></div><div id="list"></div></div>`);
    if (!comps.length) card.querySelector("#list").appendChild(el(`<p class="mut">Aucun match dans ce périmètre.</p>`));
    comps.forEach(c => {
      const l = el(`<label class="ck"><input type="checkbox" ${S.compsOn.has(c.id) ? 'checked' : ''}><span style="flex:1">${esc(c.comp)}${c.followed ? ' <span class="badge">suivi</span>' : ''}</span><span class="mut">${c.n} · ${hm(c.first)}</span></label>`);
      l.querySelector("input").onchange = e => { e.target.checked ? S.compsOn.add(c.id) : S.compsOn.delete(c.id); S.prefs.favComps = [...S.compsOn]; savePrefs(); };
      card.querySelector("#list").appendChild(l);
    });
    m.appendChild(card);
    $("#all").onclick = () => { comps.forEach(c => S.compsOn.add(c.id)); S.prefs.favComps = [...S.compsOn]; savePrefs(); render(2); };
    $("#none").onclick = () => { S.compsOn.clear(); render(2); };
    nav(m, 1, 3, () => S.compsOn.size ? true : (toast("Coche au moins une compétition"), false));
  }
  if (step === 3) {
    const p = S.prefs; const spent = spentThisWeek();
    m.appendChild(el(`<div class="card"><h2>Réglages</h2>
      <div class="grid2"><label class="small">Tickets<input type="number" id="nb" min="1" max="10" inputmode="numeric" value="${p.nb}"></label><label class="small">Mise / ticket (€)<input type="number" id="mise" min="1" step="0.5" inputmode="decimal" value="${p.mise}"></label>
      <label class="small">Gain mini (€)<input type="number" id="gmin" min="5" inputmode="numeric" value="${p.gmin}"></label><label class="small">Gain maxi (€)<input type="number" id="gmax" min="10" inputmode="numeric" value="${p.gmax}"></label></div>
      <p class="small" style="margin:10px 0 6px">Style</p><div class="row" id="styles">${Object.entries(STYLE_LABELS).map(([k, l]) => `<span class="chip ${p.style === k ? 'on' : ''}" data-k="${k}">${l}</span>`).join("")}</div>
      <p class="mut small" id="styleHelp"></p>
      <label class="small" style="margin-top:10px">Plafond de budget hebdomadaire (€, 0 = aucun)<input type="number" id="budget" min="0" step="5" inputmode="numeric" value="${p.budgetHebdo}"></label>
      <p class="mut" id="bk"></p></div>`));
    const help = { melange: "4 à 10 sélections, au moins 4 types de paris différents, cote cible = gain visé / mise.",
      safe: "6 à 12 sélections à cote ≤ 1,80 (favoris, double chance, buts). Le TRJ s'effondre quand même avec le nombre de jambes.",
      risque: "3 à 7 sélections plus payées (outsiders, buteurs, buts équipe), jamais au-dessus de 2,50 par jambe ; ni match nul ni doublé joueur.",
      discipline: "2 à 3 sélections, marchés 1N2 / double chance / +−2,5 / les 2 marquent uniquement, cote totale 3 à 8. Les gains mini/maxi ne s'appliquent pas." };
    const upd = () => {
      p.nb = Math.min(10, +$("#nb").value || 5); p.mise = +$("#mise").value || 3; p.gmin = +$("#gmin").value || 200; p.gmax = Math.max(p.gmin + 1, +$("#gmax").value || 2000); p.budgetHebdo = +$("#budget").value || 0; savePrefs();
      const cfg = STYLES[p.style]; const [a, b] = targetRange(cfg);
      $("#styleHelp").textContent = help[p.style];
      $("#bk").textContent = `Bankroll de la soirée ${fmt(p.nb * p.mise)} € · cote cible ${fmt(a)} – ${fmt(b)}` + (p.budgetHebdo ? ` · déjà validé cette semaine : ${fmt(spent)} € / ${fmt(p.budgetHebdo)} €` : "");
    };
    m.querySelectorAll("input").forEach(i => i.oninput = upd);
    m.querySelectorAll("#styles .chip").forEach(c => c.onclick = () => { p.style = c.dataset.k; savePrefs(); m.querySelectorAll("#styles .chip").forEach(x => x.classList.toggle("on", x === c)); upd(); });
    upd(); nav(m, 2, 4);
  }
  if (step === 4) {
    const evs = eventsInScope().filter(e => S.compsOn.has(e.comp_id));
    const card = el(`<div class="card"><h2>Matchs</h2><p class="mut">Décoche ce que tu ne veux pas. ${evs.length} matchs. <span class="badge">value</span> = une sélection dépasse ${S.value.min_value_pct ?? 3} % de valeur vs Pinnacle.</p><div id="list"></div></div>`);
    let lastComp = null;
    evs.forEach(e => {
      if (e.comp !== lastComp) { lastComp = e.comp; card.querySelector("#list").appendChild(el(`<p class="mut" style="margin:10px 0 2px"><b>${esc(e.comp)}</b></p>`)); }
      const legs = S.legsByEvent[e.event_id] || []; const fav = legs.find(l => l.type === "fav"); const val = legs.filter(l => l.isValue).sort((a, b) => b.value - a.value)[0];
      const l = el(`<label class="ck"><input type="checkbox" ${S.evOff.has(e.event_id) ? '' : 'checked'}><span style="flex:1">${esc(e.match)}${val ? ` <span class="badge">value ${esc(val.label)} +${fmt(val.value, 1)} %</span>` : ''}<br><span class="mut small">${hm(e.start_ts)} · ${legs.length} paris${fav ? ' · ' + esc(fav.label) + ' ' + fmt(fav.cote) : ''}</span></span></label>`);
      l.querySelector("input").onchange = ev => ev.target.checked ? S.evOff.delete(e.event_id) : S.evOff.add(e.event_id);
      card.querySelector("#list").appendChild(l);
    });
    m.appendChild(card);
    nav(m, 3, 5, () => { const n = selectedEvents().length; const min = S.prefs.style === "discipline" ? 2 : 3; if (n < min) { toast(`Garde au moins ${min} matchs`); return false; } generateAll(); return true; }, "Générer les tickets →");
  }
  if (step === 5) {
    const now = nowS(); const cap = S.prefs.budgetHebdo || 0; const spent = spentThisWeek();
    if (cap && spent + S.tickets.filter(t => !isValidated(t.key)).reduce((s, t) => s + t.mise, 0) > cap) m.appendChild(el(`<div class="banner warn">Plafond hebdo ${fmt(cap)} € : ${fmt(spent)} € déjà validés cette semaine.</div>`));
    if (!S.tickets.length) m.appendChild(el(`<div class="card bad">Aucun ticket possible dans cette fourchette avec ces matchs. Élargis le périmètre, la fourchette de gains ou change de style.</div>`));
    S.tickets.forEach((t, i) => {
      const done = isValidated(t.key); const late = t.deadline - now < 30 * 60;
      const c = el(`<div class="card ticket ${done ? 'done' : ''}"><div class="row between"><h2 style="margin:0">${esc(t.name)}</h2><label class="small row" style="gap:6px"><input type="checkbox" ${done ? 'checked' : ''} style="width:22px;height:22px;margin:0"> validé</label></div>
        <div class="kpi"><span>Cote <b>${fmt(t.cote)}</b>${t.boost ? ` <span class="ok">+${fmt(t.boost * 100, 0)} %</span>` : ""}</span><span>Gain <b>${fmt(t.gain)} €</b></span><span title="Retour théorique au joueur de ce ticket (produit des TRJ des marchés, bonus Combi inclus)">TRJ <b class="${t.trj < 0.5 ? 'bad' : t.trj < 0.7 ? 'warn' : ''}">${pct(t.trj)}</b></span><span class="${late ? 'bad' : ''}">avant <b>${hm(t.deadline)}</b></span></div>
        <div class="legs"></div>
        <a class="open" href="${t.link}" target="_blank" rel="noopener">Ouvrir dans Parions Sport</a>
        <div class="row" style="margin-top:8px"><button class="sm" data-a="regen">Régénérer</button><button class="sm" data-a="copy">Copier le lien</button>${contact().tel ? `<button class="sm" data-a="wa">Envoyer à ${esc(contact().nom)}</button>` : ""}</div></div>`);
      t.legs.forEach((l, j) => {
        const e = S.byId[l.ev];
        const d = el(`<div class="leg"><span class="t">${TYPES[l.type]}</span><span class="m">${esc(e.match)}${l.isValue ? ` <span class="badge">value +${fmt(l.value, 1)} %</span>` : ""}<br><span class="mut small">${esc(l.label)} · ${hm(e.start_ts)}</span></span><span class="c">${fmt(l.cote)}</span><span class="x" title="Retirer">✕</span></div>`);
        d.querySelector(".x").onclick = () => dropLeg(i, j); c.querySelector(".legs").appendChild(d);
      });
      c.querySelector("input").onchange = e => { setValidated(t, e.target.checked); c.classList.toggle("done", e.target.checked); if (e.target.checked && cap && spentThisWeek() > cap) toast("Plafond hebdomadaire dépassé"); };
      c.querySelector("[data-a=regen]").onclick = () => regenTicket(i);
      { const w = c.querySelector("[data-a=wa]"); if (w) w.onclick = () => envoyer(t); }
      c.querySelector("[data-a=copy]").onclick = () => copy(t.link, "Lien copié");
      m.appendChild(c);
    });
    const hd = hedges();
    if (hd.length) m.appendChild(el(`<div class="card"><h2>Couvertures entre tickets</h2>${hd.map(h => `<p class="small" style="margin:4px 0">${esc(h.match)} : « ${esc(h.a)} » (${esc(h.ta)}) contre « ${esc(h.b)} » (${esc(h.tb)})</p>`).join("")}<p class="mut small">Deux tickets ne peuvent pas gagner tous les deux sur ce match. Le générateur l'évite ; « Régénérer » l'un des deux.</p></div>`));
    m.appendChild(el(`<div class="card"><div class="row"><button id="all">Tout régénérer</button><button id="txt">Copier le récap</button><button id="exp">Exporter le journal (${validated.length})</button></div>
      <p class="mut small" style="margin-top:8px">Cotes de l'offre du ${S.offre ? esc(dm(S.offre.offer_created_at)) : "?"} ; celles de l'appli FDJ à l'ouverture du panier font foi. Une sélection par match et par ticket, 12 sélections max. Bonus Combi Boosté : dès 4 sélections à cote ≥ ${fmt(S.offre?.boost?.min_cote ?? 1.2)}. Le TRJ affiché est le retour théorique du ticket : l'espérance reste négative.</p></div>`));
    $("#all").onclick = () => { generateAll(); render(5); };
    $("#txt").onclick = () => copy(recap(), "Récap copié");
    $("#exp").onclick = exportJournal;
    nav(m, 4, null);
  }
  if (step === STEP_CLAUDE) renderClaude(m);
  if (step === STEP_SUIVI) renderSuivi(m);
  // Après un remplacement, on revient sur la sélection changée (S.focus) au lieu de remonter en haut de page.
  const f = S.focus; S.focus = null;
  const carte = f && [...document.querySelectorAll(".ticket")].find(c => c.dataset.k === f.k);
  const cible = carte && ([...carte.querySelectorAll(".leg")].find(x => x.dataset.sel === f.sel) || carte);
  if (!cible) { window.scrollTo(0, 0); return; }
  cible.scrollIntoView({ block: "center" });
  if (cible !== carte) { cible.classList.add("flash"); setTimeout(() => cible.classList.remove("flash"), 2500); }
}
// Écran « Tickets du jour » : même présentation que l'étape 5, sans régénération ni retrait de jambe (tickets vérifiés côté serveur).
function renderClaude(m) {
  const cl = S.claude || {}; const now = nowS(); const cap = S.prefs.budgetHebdo || 0; const spent = spentThisWeek();
  const play = claudePlayable(); const limit = now + MARGE_SCAN_MIN * 60;
  if (cl.check && cl.check.ok === false) m.appendChild(el(`<div class="banner bad">Vérification en échec${cl.check.errors?.length ? " — " + esc(cl.check.errors[0]) : ""}. Vérifie chaque cote dans l'appli FDJ avant de valider.</div>`));
  if (cap && spent + play.filter(t => !isValidated(t.key)).reduce((s, t) => s + t.mise, 0) > cap) m.appendChild(el(`<div class="banner warn">Plafond hebdo ${fmt(cap)} € : ${fmt(spent)} € déjà validés cette semaine.</div>`));
  m.appendChild(el(`<div class="card"><h2>Tickets du jour (Claude)</h2><p class="mut" style="margin:0">Composés à ${cl.generated_at ? esc(dm(cl.generated_at)) : "?"} sur l'offre FDJ de ${cl.offer_created_at ? esc(dm(cl.offer_created_at)) : "?"}${cl.params ? ` · ${cl.params.nb} tickets demandés, ${fmt(cl.params.mise)} € la mise, gain visé ${fmt(cl.params.gmin)} – ${fmt(cl.params.gmax)} €` : ""}.</p></div>`));
  if (!S.claudeTickets.length) m.appendChild(el(`<div class="card bad">Aucun ticket dans le fichier du jour.</div>`));
  // Tickets encore jouables d'abord ; un ticket dont un match a commencé n'a plus de lien (le panier FDJ s'ouvrirait vide).
  [...S.claudeTickets].sort((a, b) => (a.deadline <= now) - (b.deadline <= now)).forEach(t => {
    const done = isValidated(t.key); const off = t.deadline <= now; const late = !off && t.deadline <= limit;   // jamais grisé, lien toujours cliquable
    const dispo = t.checks.dispo === "warn" ? `<p class="small warn" style="margin:4px 0 0">Disponibilité d'un joueur à vérifier.</p>` : t.checks.dispo === "unknown" ? `<p class="mut small" style="margin:4px 0 0">Disponibilité des joueurs non vérifiée.</p>` : "";
    const c = el(`<div class="card ticket ${done ? 'done' : ''}" data-k="${esc(t.key0 || t.key)}"><div class="row between"><h2 style="margin:0">${esc(t.name)}</h2><label class="small row" style="gap:6px"><input type="checkbox" ${done ? 'checked' : ''} style="width:22px;height:22px;margin:0"> validé</label></div>
      ${t.story ? `<p class="story">${esc(t.story)}</p>` : ""}${t.rembourse ? `<p class="small ok" style="margin:2px 0">Couverture : s'il passe, rembourse ${fmt(t.rembourse)} € de mises osées.</p>` : ""}
      <div class="kpi"><span>Cote <b>${fmt(t.cote)}</b>${t.boost ? ` <span class="ok">+${fmt(t.boost * 100, 0)} %</span>` : ""}</span><span>Gain <b>${fmt(t.gain)} €</b> pour ${fmt(t.mise)} €</span><span title="Retour théorique au joueur de ce ticket, calculé côté serveur">TRJ <b class="${t.trj < 0.5 ? 'bad' : t.trj < 0.7 ? 'warn' : ''}">${pct(t.trj)}</b></span><span class="${off || late ? 'bad' : ''}">${off ? `fermé depuis <b>${hm(t.deadline)}</b>` : `avant <b>${hm(t.deadline)}</b>`}</span></div>
      ${dispo}<div class="legs"></div>
      ${off ? `<p class="closed">Match commencé : ce ticket n'est plus jouable, son lien ouvrirait un panier vide.</p>` : `<a class="open" href="${esc(t.link)}" target="_blank" rel="noopener">Ouvrir dans Parions Sport</a>`}
      <div class="row" style="margin-top:8px"><button class="sm" data-a="copy">Copier le lien</button>${contact().tel ? `<button class="sm" data-a="wa">Envoyer à ${esc(contact().nom)}</button>` : ""}</div></div>`);
    t.legs.forEach(l => c.querySelector(".legs").appendChild(el(`<div class="leg" data-sel="${esc(l.mid + ":" + l.pos)}"><span class="t">${TYPES[l.type] || esc(l.type)}</span><span class="m">${esc(legMatch(l))}${l.isValue ? ` <span class="badge">value +${fmt(l.value, 1)} %</span>` : ""}<br><span class="mut small">${esc(l.label)} · ${hm(legStart(l))}</span>${l.why ? `<br><span class="why">${esc(l.why)}</span>` : ""}${off ? "" : `<br><button class="sm rbtn" data-i="${t.legs.indexOf(l)}">Remplacement</button>`}</span><span class="c">${fmt(l.cote)}</span></div>`)));
    c.querySelectorAll(".rbtn").forEach(b => b.onclick = () => ouvrirRemplacement(t, +b.dataset.i));
    if (t.modifie) { const p = el(`<p class="small warn" style="margin:6px 0 0">Ticket modifié par toi : cote et gain recalculés ici, non vérifiés par Claude. <a href="#" class="rundo">Revenir au ticket d'origine</a></p>`); p.querySelector(".rundo").onclick = (e) => { e.preventDefault(); annulerRemplacements(t); }; c.querySelector(".legs").after(p); }
    c.querySelector("input").onchange = e => { setValidated(t, e.target.checked); c.classList.toggle("done", e.target.checked); if (e.target.checked && cap && spentThisWeek() > cap) toast("Plafond hebdomadaire dépassé"); };
    c.querySelector("[data-a=copy]").onclick = () => copy(t.link, "Lien copié");
    { const w = c.querySelector("[data-a=wa]"); if (w) w.onclick = () => envoyer(t); }
    m.appendChild(c);
  });
  const notes = cl.notes || [], excl = cl.exclusions || [], warns = cl.check?.warnings || [];
  if (notes.length || excl.length || warns.length) m.appendChild(el(`<div class="card"><h2>Notes de composition</h2>
    ${notes.map(n => `<p class="small" style="margin:4px 0">${esc(n)}</p>`).join("")}
    ${excl.length ? `<p class="small" style="margin:6px 0 0"><b>Joueurs écartés :</b> ${excl.map(x => esc(x.player || "?") + (x.match ? ` (${esc(x.match)}${x.reason ? ", " + esc(x.reason) : ""})` : x.reason ? ` (${esc(x.reason)})` : "")).join(" ; ")}</p>` : ""}
    ${warns.map(w => `<p class="small warn" style="margin:6px 0 0">${esc(w)}</p>`).join("")}</div>`));
  m.appendChild(el(`<div class="card"><div class="row"><button id="txt">Copier le récap</button><button id="exp">Exporter le journal (${validated.length})</button></div>
    <p class="mut small" style="margin-top:8px">Tickets composés et vérifiés côté serveur sur l'offre du ${cl.offer_created_at ? esc(dm(cl.offer_created_at)) : "?"} ; les cotes de l'appli FDJ à l'ouverture du panier font foi. Pas de régénération ici : pour autre chose, compose toi-même. Le TRJ affiché est le retour théorique du ticket : l'espérance reste négative.</p></div>`));
  $("#txt").onclick = () => copy(recap(play.length ? play : S.claudeTickets, []), "Récap copié");
  $("#exp").onclick = exportJournal;
  const n = el(`<div class="nav"><button id="prev">← Accueil</button><button id="next">Composer moi-même</button></div>`);
  n.querySelector("#prev").onclick = () => render(0); n.querySelector("#next").onclick = () => render(1); m.appendChild(n);
}

// ---------- Suivi : journal des propositions, résultats, stats (data/suivi.json produit par scripts/suivi.py) ----------
// « Joué par moi » reste sur ce téléphone (localStorage) : le dépôt est public, rien de personnel n'y est écrit.
let joues = new Set(ls.get("pariapp.joues", []));
const estJoue = (cle) => joues.has(cle) || isValidated(cle);
function setJoue(cle, on) { if (on) joues.add(cle); else { joues.delete(cle); validated = validated.filter(v => v.key !== cle); saveValidated(); } ls.set("pariapp.joues", [...joues]); }
const SV = { tab: "hist", page: 0, open: null, qui: "tous", dim: "global", data: null, err: null };
const RES = { G: ["gagné", "ok"], P: ["perdu", "bad"], A: ["annulé", "mut"], "?": ["en attente", "warn"], I: ["introuvable", "mut"] };
const STYLE_LIB = { melange: "Mélange", safe: "Safe", discipline: "Discipliné", risque: "Risqué", couverture: "Couverture", jackpot: "Gros gain 2–5 k€", superjackpot: "Gros gain 10–20 k€", jackpot_leger: "Allégé 200–500 €", superjackpot_leger: "Allégé 1,6–3,4 k€" };
const TRANCHES = [[1.5, "moins de 1,50"], [2, "1,50 à 1,99"], [3, "2,00 à 2,99"], [6, "3,00 à 5,99"], [1e9, "6,00 et plus"]];
const pageRows = (reserve, h) => Math.max(3, Math.floor((window.innerHeight - reserve) / h));
function agg(rows, key) {
  const seg = {};
  rows.forEach(l => { const k = key(l); const d = seg[k] ||= { segment: k, n: 0, gagnes: 0, ret: 0 }; d.n++; if (l.res === "G") { d.gagnes++; d.ret += l.cote; } else if (l.res === "A") d.ret += 1; });
  return Object.values(seg).map(d => ({ ...d, taux: d.gagnes / d.n, rendement: d.ret / d.n - 1 })).sort((a, b) => b.n - a.n);
}
// Stats « mes tickets joués » : recalculées ici à partir des tickets de data/suivi.json cochés sur ce téléphone.
function statsJoues(tickets) {
  const mine = tickets.filter(t => estJoue(t.cle)); const regles = mine.filter(t => "GPA".includes(t.statut));
  const lignes = mine.flatMap(t => t.legs.filter(l => "GPA".includes(l.res)).map(l => ({ ...l, style: t.style })));
  const styles = {}; regles.forEach(t => { const d = styles[t.style || "?"] ||= { segment: t.style || "?", n: 0, gagnes: 0, mises: 0, retours: 0 }; d.n++; d.gagnes += t.statut === "G"; d.mises += t.mise; d.retours += t.retour || 0; });
  return { selections: { n: lignes.length, gagnes: lignes.filter(l => l.res === "G").length, en_attente: mine.flatMap(t => t.legs).filter(l => l.res === "?").length },
    tickets: { n: regles.length, gagnes: regles.filter(t => t.statut === "G").length, mises: regles.reduce((s, t) => s + t.mise, 0), retours: regles.reduce((s, t) => s + (t.retour || 0), 0), en_attente: mine.filter(t => t.statut === "?").length },
    par_style_ticket: Object.values(styles), par_pays: agg(lignes, l => l.pays), par_competition: agg(lignes, l => l.comp), par_marche: agg(lignes, l => l.type),
    par_cote: agg(lignes, l => TRANCHES.find(x => l.cote < x[0])[1]), opportunites: agg(lignes.filter(l => l.opp), l => l.type) };
}
function renderSuivi(m) {
  const box = el(`<div class="suivi"><div class="tabs">${[["hist", "Historique"], ["stats", "Stats"], ["lecons", "Leçons"], ["conf", "Config."]].map(([k, l]) => `<span class="tab ${SV.tab === k ? 'on' : ''}" data-k="${k}">${l}</span>`).join("")}</div><div class="sbody" id="sbody"></div>
    <div class="sfoot"><button class="sm" id="sback">← Accueil</button><span class="mut small" id="sinfo"></span><span class="row" style="gap:4px"><button class="sm" id="sprev">‹</button><button class="sm" id="snext">›</button></span></div></div>`);
  m.appendChild(box);
  box.querySelectorAll(".tab").forEach(t => t.onclick = () => { SV.tab = t.dataset.k; SV.page = 0; SV.open = null; render(STEP_SUIVI); });
  $("#sback").onclick = () => SV.open ? (SV.open = null, render(STEP_SUIVI)) : render(0);
  const body = $("#sbody"); const pager = (n, per) => { const pages = Math.max(1, Math.ceil(n / per)); SV.page = Math.min(SV.page, pages - 1);
    $("#sinfo").textContent = pages > 1 ? `page ${SV.page + 1} / ${pages}` : ""; $("#sprev").disabled = SV.page <= 0; $("#snext").disabled = SV.page >= pages - 1;
    $("#sprev").onclick = () => { SV.page--; render(STEP_SUIVI); }; $("#snext").onclick = () => { SV.page++; render(STEP_SUIVI); }; return SV.page * per; };
  if (!SV.data && !SV.err) { body.innerHTML = `<p class="mut">Chargement du suivi…</p>`; pager(0, 1);
    fetchJson("suivi.json", true).then(j => { if (j) SV.data = j; else SV.err = "Aucun suivi disponible pour l'instant."; if (S.step === STEP_SUIVI) render(STEP_SUIVI); }); return; }
  if (SV.err) { body.innerHTML = `<p class="mut">${esc(SV.err)}</p>`; pager(0, 1); return; }
  const d = SV.data; const seuil = d.seuil_conclusion || 100;
  if (SV.tab === "hist") {
    if (SV.open) {
      const t = d.tickets.find(x => x.cle === SV.open); const [lib, cls] = RES[t.statut];
      const perL = pageRows(300, 40); const fromL = pager(t.legs.length, perL);
      body.innerHTML = `<p class="small" style="margin:0 0 4px"><b>${esc(t.name)}</b> · ${esc(dm(t.at))} · cote ${fmt(t.cote)} · ${fmt(t.mise)} € → ${fmt(t.gain)} € · <b class="${cls}">${lib}</b></p>` +
        t.legs.slice(fromL, fromL + perL).map(l => `<div class="sleg"><span class="dot ${RES[l.res][1]}" title="${RES[l.res][0]}">${l.res === "?" ? "…" : l.res}</span><span class="m">${esc(l.label)}<br><span class="mut">${esc(l.match)}${l.score ? " · " + l.score : ""} · ${esc(l.comp)}</span></span><span class="c">${fmt(l.cote)}</span></div>`).join("");
      $("#sback").textContent = "← Liste"; return;
    }
    const per = pageRows(250, 47); const from = pager(d.tickets.length, per);
    body.innerHTML = d.tickets.length ? "" : `<p class="mut">Aucune proposition enregistrée.</p>`;
    d.tickets.slice(from, from + per).forEach(t => {
      const [lib, cls] = RES[t.statut]; const g = t.legs.filter(l => l.res === "G").length; const r = t.legs.filter(l => "GPA".includes(l.res)).length;
      const row = el(`<div class="srow"><input type="checkbox" title="joué par moi" ${estJoue(t.cle) ? "checked" : ""}><span class="m"><b>${esc(t.name)}</b><br><span class="mut">${esc(dm(t.at))} · cote ${fmt(t.cote)} · ${g}/${r || t.legs.length} sél.</span></span><span class="c ${cls}">${t.statut === "G" ? "+" + fmt(t.retour - t.mise) + " €" : t.statut === "P" ? "−" + fmt(t.mise) + " €" : lib}</span></div>`);
      row.querySelector("input").onclick = (e) => { e.stopPropagation(); setJoue(t.cle, e.target.checked); };
      row.onclick = () => { SV.open = t.cle; render(STEP_SUIVI); };
      body.appendChild(row);
    });
    return;
  }
  if (SV.tab === "stats") {
    const st = SV.qui === "joues" ? statsJoues(d.tickets) : d.stats;
    const DIMS = [["global", "Global"], ["par_pays", "Pays"], ["par_competition", "Compét."], ["par_marche", "Marché"], ["par_cote", "Cote"], ["opportunites", "Opport."]];
    body.innerHTML = `<div class="chips">${[["tous", "Toutes les propositions"], ["joues", "Mes tickets joués"]].map(([k, l]) => `<span class="chip sm ${SV.qui === k ? 'on' : ''}" data-q="${k}">${l}</span>`).join("")}</div>
      <div class="chips">${DIMS.map(([k, l]) => `<span class="chip sm ${SV.dim === k ? 'on' : ''}" data-d="${k}">${l}</span>`).join("")}</div><div id="stab"></div>`;
    body.querySelectorAll("[data-q]").forEach(c => c.onclick = () => { SV.qui = c.dataset.q; SV.page = 0; render(STEP_SUIVI); });
    body.querySelectorAll("[data-d]").forEach(c => c.onclick = () => { SV.dim = c.dataset.d; SV.page = 0; render(STEP_SUIVI); });
    const tab = $("#stab"); const sg = (x) => (x >= 0 ? "+" : "−") + fmt(Math.abs(x) * 100, 0) + " %";
    if (SV.dim === "global") {
      const T = st.tickets, L = st.selections; const bilan = T.retours - T.mises;
      tab.innerHTML = `<div class="kgrid"><div><span class="mut">Tickets réglés</span><b>${T.n}</b><span class="mut">${T.gagnes} gagnés${T.n ? " · " + pct(T.gagnes / T.n) : ""}</span></div>
        <div><span class="mut">Misé → revenu</span><b>${fmt(T.mises, 0)} → ${fmt(T.retours, 0)} €</b><span class="${bilan >= 0 ? 'ok' : 'bad'}">bilan ${bilan >= 0 ? "+" : "−"}${fmt(Math.abs(bilan), 0)} €${T.mises ? " · " + sg(bilan / T.mises) : ""}</span></div>
        <div><span class="mut">Sélections réglées</span><b>${L.n}</b><span class="mut">${L.gagnes} gagnées${L.n ? " · " + pct(L.gagnes / L.n) : ""}</span></div>
        <div><span class="mut">En attente</span><b>${L.en_attente}</b><span class="mut">sélections · ${T.en_attente} tickets</span></div></div>
        <div class="stable">${(st.par_style_ticket || []).slice(0, pageRows(520, 26)).map(x => `<div class="strow"><span class="m">${esc(STYLE_LIB[x.segment] || x.segment)}</span><span>${x.gagnes}/${x.n}</span><span class="${x.retours - x.mises >= 0 ? 'ok' : 'bad'}">${x.mises ? sg((x.retours - x.mises) / x.mises) : ""}</span></div>`).join("")}</div>
        <p class="mut small" style="margin:6px 0 0">${SV.qui === "joues" ? "Tickets cochés « joué » sur ce téléphone, 60 derniers jours." : "Toutes les propositions depuis le début, jouées ou non."}</p>`;
      pager(0, 1); return;
    }
    const rows = st[SV.dim] || []; const per = pageRows(390, 26); const from = pager(rows.length, per);
    tab.innerHTML = `<div class="stable"><div class="strow head"><span class="m">${esc(DIMS.find(x => x[0] === SV.dim)[1])}</span><span>gagnées</span><span>rendement</span></div>` +
      (rows.length ? rows.slice(from, from + per).map(x => `<div class="strow"><span class="m">${esc(SV.dim === "par_marche" || SV.dim === "opportunites" ? (TYPES[x.segment] || x.segment) : x.segment)}${x.n < seuil ? ` <span class="mut">à confirmer</span>` : ""}</span><span>${x.gagnes}/${x.n} · ${pct(x.taux)}</span><span class="${x.rendement >= 0 ? 'ok' : 'bad'}">${sg(x.rendement)}</span></div>`).join("") : `<p class="mut small">Aucune sélection réglée dans cette vue.</p>`) +
      `</div><p class="mut small" style="margin:6px 0 0">Rendement = gain moyen par euro si chaque sélection était jouée seule. Moins de ${seuil} sélections : à confirmer, pas de conclusion.</p>`;
    return;
  }
  if (SV.tab === "lecons") {
    const L = d.lecons || []; const per = pageRows(400, 64); const from = pager(L.length, per);
    body.innerHTML = `<p class="mut small" style="margin:0 0 4px">Extrait du carnet (data/apprentissage.md). Aucune conclusion sous ${seuil} sélections réglées par segment ; rien ne change sans ta validation.</p>` +
      (L.length ? L.slice(from, from + per).map(x => `<div class="lecon">${esc(x)}</div>`).join("") : `<p class="small">Pas encore de résultat réglé.</p>`) +
      `<p class="mut small" style="margin:6px 0 0">Résultats : ${esc(d.source_resultats || "")}. Mis à jour le ${esc(dm(d.updated_at))}. <a href="https://github.com/${REPO.owner}/${REPO.name}/blob/${REPO.branch}/data/apprentissage.md" target="_blank" rel="noopener">Carnet complet et suggestions</a></p>`;
    return;
  }
  pager(0, 1);
  body.innerHTML = SV.tab === "lecons" ? `<p class="small"></p><p class="mut small">Résultats : ${esc(d.source_resultats || "")}. Mis à jour le ${esc(dm(d.updated_at))}.</p>`
    : `<div class="strow"><span class="m">Buts en plus à la dernière journée</span><span></span><span>${(d.reglages || {}).derniere_journee_bonus_buts ? "+" + fmt(d.reglages.derniere_journee_bonus_buts, 1) : "désactivé"}</span></div>
      <div class="strow"><span class="m">Ticket de couverture (mode pro)</span><span></span><span>${(d.reglages || {}).couverture_active ? "actif" : "coupé"}</span></div>
      <div class="strow"><span class="m">Buts maximum pour la cohérence</span><span></span><span>${(d.reglages || {}).coherence_max_buts ?? 5}</span></div>
      <div class="strow"><span class="m">Contact WhatsApp : ${esc(contact().nom)}${contact().tel ? " (+" + esc(contact().tel) + ")" : " : aucun, bouton d'envoi masqué"}</span><span></span><span><a href="#" id="chgContact">${contact().tel ? "changer" : "ajouter"}</a></span></div>
      <p class="mut small" style="margin:8px 0 0">Ces réglages vivent dans le dépôt (config.json) : l'appli les affiche, elle ne peut pas les modifier. Pour en changer un, demande-le à Claude. Saisonnalité : seul l'effet « dernière journée » est solide (<a href="https://github.com/${REPO.owner}/${REPO.name}/blob/${REPO.branch}/data/saisonnalite.md" target="_blank" rel="noopener">étude</a>), et il ne bat pas les cotes.</p><p class="mut small">« Joué par moi » est enregistré sur ce téléphone uniquement : le dépôt des données est public.</p>`;
  const cg = $("#chgContact"); if (cg) cg.onclick = (e) => { e.preventDefault(); if (reglerContact()) render(STEP_SUIVI); };
}
function nav(m, prev, next, check, label) {
  const n = el(`<div class="nav"><button id="prev">← Retour</button>${next != null ? `<button class="pri" id="next">${label || "Suivant →"}</button>` : ""}</div>`);
  n.querySelector("#prev").onclick = () => render(prev); if (next != null) n.querySelector("#next").onclick = () => { if (!check || check()) render(next); }; m.appendChild(n);
}
// ---------- ouverture du panier Parions Sport ----------
// Sur Android, le lien adj.st ouvert dans un nouvel onglet (target=_blank) ne déclenche pas toujours l'appli : l'onglet reçoit une
// redirection vers intent:// sans geste de l'utilisateur et le navigateur (ou l'appli installée, ou un navigateur intégré) la bloque.
// On ouvre donc directement l'appli, dans l'onglet courant, avec le même lien profond que celui que renvoie adj.st ;
// si l'appli n'est pas installée, Android retombe sur le lien adj.st d'origine.
function intentUrl(link) {
  const u = new URL(link);
  return `intent://betslip${u.search}#Intent;scheme=parionssport;package=com.fdj.parionssport;S.browser_fallback_url=${encodeURIComponent(link)};end`;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a.open"); if (!a || !/Android/i.test(navigator.userAgent)) return;
  e.preventDefault(); location.href = intentUrl(a.href);
});
load();
