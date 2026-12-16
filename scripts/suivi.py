#!/usr/bin/env python3
"""Suivi des propositions : journal immuable, résultats, synthèse pour le tableau de bord de l'appli.

1. Journal   data/journal/AAAA-MM-JJ.json (date de Paris de la proposition) : chaque ticket de data/tickets.json y est AJOUTÉ une seule
             fois (clé = ensemble de ses sélections). Une proposition écrite n'est jamais réécrite ; les propositions écartées pour
             contradiction (champ `rejets` du fichier vérifié) y sont ajoutées aussi.
2. Résultats data/resultats.json : scores finaux et buts minute par minute, lus sur le tableau des scores public d'ESPN
             (gratuit, sans clé, un appel par journée de matchs, au plus toutes les refetch_hours heures et seulement s'il reste
             des sélections à régler). Aucun crédit The Odds API, aucun suivi des cotes après la proposition.
3. Synthèse  data/suivi.json : tickets des keep_days derniers jours avec le statut de chaque sélection (G gagné, P perdu,
             A annulé, ? en attente, I introuvable) et du ticket, plus les statistiques cumulées de toutes les propositions.

Les paris portent sur le temps réglementaire : les buts des prolongations et les tirs au but sont ignorés.

Usage : python3 scripts/suivi.py [--now <ts>] [--no-fetch] [--mock-espn fichier.json]
"""
import sys, json, argparse, datetime as dt, unicodedata, re, difflib
from pathlib import Path
from zoneinfo import ZoneInfo
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CONFIG, DATA, now_ts, iso, load_json, load_aliases, team_match_score, norm, update_summary
from check_tickets import same_player

S = CONFIG.get("suivi", {})
JDIR = DATA / "journal"
RESULTATS = DATA / "resultats.json"
SUIVI = DATA / "suivi.json"
ESPN = S.get("espn_url", "https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard")
PARIS, NEW_YORK = ZoneInfo("Europe/Paris"), ZoneInfo("America/New_York")
PAYS = S.get("pays", {})
TRANCHES = [(1.5, "moins de 1,50"), (2.0, "1,50 à 1,99"), (3.0, "2,00 à 2,99"), (6.0, "3,00 à 5,99"), (1e9, "6,00 et plus")]


def pays_de(comp: str) -> str:
    """Pays (ou zone) d'une compétition : table config.json > suivi > pays, sinon « D1 Pologne » -> Pologne, sinon Autre."""
    if comp in PAYS:
        return PAYS[comp]
    m = re.match(r"^(?:D[12]|Cpe|Coupe)\s+(?:de |du |d'|des )?(.+)$", comp or "")
    return m.group(1).strip() if m else "Autre"


def style_norm(x) -> str:
    """« mélange » et « melange », « discipliné » et « discipline » : un seul segment."""
    return unicodedata.normalize("NFKD", x or "?").encode("ascii", "ignore").decode().lower()


def tranche(cote: float) -> str:
    return next(lib for lim, lib in TRANCHES if cote < lim)


# ---------------------------------------------------------------- 1. journal
def equipes(l: dict, doc_legs: list, connus: dict) -> tuple:
    """(domicile, extérieur, côté de l'équipe du pari). Les tickets vérifiés avant l'ajout du suivi n'ont pas ces champs :
    on les retrouve dans l'offre / l'historique des matchs suivis, sinon avec l'équipe d'un pari « buts équipe » du même match,
    sinon en coupant le libellé au premier tiret."""
    home, away = l.get("home"), l.get("away")
    if not home or not away:
        k = connus.get(str(l["event_id"]))
        if k:
            home, away = k["home"], k["away"]
    if not home or not away:
        m = l["match"]
        cuts = [(m[:i], m[i + 1:]) for i, ch in enumerate(m) if ch == "-"]
        teams = {x.get("team") for x in doc_legs if x["event_id"] == l["event_id"] and x.get("team")}
        home, away = next(((a, b) for a, b in cuts if a in teams or b in teams), cuts[0] if cuts else (m, ""))
    side = l.get("side") or (None if not l.get("team") else "home" if l["team"] == home else "away")
    return home, away, side


def journaliser(doc: dict, now: float) -> int:
    """Ajoute au journal les tickets de `doc` qui n'y sont pas encore. Retourne le nombre de tickets ajoutés."""
    if not doc or not doc.get("tickets"):
        return 0
    JDIR.mkdir(parents=True, exist_ok=True)
    connus, rej_connus = set(), set()
    for f in JDIR.glob("*.json"):
        j = load_json(f, {})
        connus |= {p["cle"] for p in j.get("propositions", [])}
        rej_connus |= {json.dumps(r, sort_keys=True, ensure_ascii=False) for r in j.get("rejets", [])}
    at = doc.get("generated_at") or iso(now)
    jour = dt.datetime.fromisoformat(at.replace("Z", "+00:00")).astimezone(PARIS).strftime("%Y-%m-%d")
    path = JDIR / f"{jour}.json"
    j = load_json(path, {"date": jour, "propositions": [], "rejets": []})
    n = 0
    eq = {**load_json(DATA / "followed_history.json", {}), **{str(e["event_id"]): e for e in (load_json(DATA / "offre.json", {}) or {}).get("events", [])}}
    tous = [l for t in doc["tickets"] for l in t["legs"]]
    for t in doc["tickets"]:
        if t["key"] in connus:
            continue
        for l in t["legs"]:
            l["home"], l["away"], l["side"] = equipes(l, tous, eq)
        j["propositions"].append({
            "cle": t["key"], "propose_le": at, "ticket": t["name"], "style": t.get("style"), "mise": t["mise"], "cote": t["cote"], "gain": t["gain"],
            "deadline": t["deadline"], "offre_du": doc.get("offer_created_at"),
            "selections": [{"event_id": l["event_id"], "match": l["match"], "home": l.get("home"), "away": l.get("away"), "pays": pays_de(l["comp"]),
                            "competition": l["comp"], "coup_d_envoi": l["start"], "mk": l["mk"], "marche": l["market"], "selection": l["label"],
                            "pick": l["pick"], "type": l["type"], "cote": l["cote"], "market_id": l["market_id"], "pos": l["pos"],
                            "equipe": l.get("team"), "ligne": l.get("line"), "cote_equipe": l.get("side"), "joueur": l.get("player"),
                            "opportunite": bool(l.get("opportunite"))} for l in t["legs"]]})
        connus.add(t["key"]); n += 1
    nr = 0
    for r in doc.get("rejets", []):
        k = json.dumps(r, sort_keys=True, ensure_ascii=False)
        if k not in rej_connus:
            j["rejets"].append(r); rej_connus.add(k); nr += 1
    if n or nr:
        path.write_text(json.dumps(j, ensure_ascii=False, indent=1), encoding="utf-8")
    return n


def lire_journal() -> list:
    out = []
    for f in sorted(JDIR.glob("*.json")):
        j = load_json(f, {})
        out += [dict(p, jour=j.get("date", f.stem)) for p in j.get("propositions", [])]
    return out


# ---------------------------------------------------------------- 2. résultats
def ts_of(s: str) -> float:
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def espn_date(ts: float) -> str:
    """ESPN range les matchs par journée de New York."""
    return dt.datetime.fromtimestamp(ts, NEW_YORK).strftime("%Y%m%d")


def cote_equipe(fdj: str, api: str, aliases: dict) -> float:
    """Ressemblance d'un nom FDJ et d'un nom ESPN. Plus tolérant que l'appariement des cotes : le coup d'envoi identique et
    l'unicité du meilleur candidat protègent déjà (« Majadahonda » / « Rayo Majadahonda », « Hoek » / « HSV Hoek »)."""
    s = team_match_score(fdj, api, aliases)
    ta = {t for t in norm(fdj.replace(".", ". ")).split() if t != "f"}
    tb = {t for t in norm(api).split() if t != "f"}
    if any(len(t) >= 4 for t in ta & tb):
        s = max(s, 0.85)
    elif any(len(x) >= 4 and len(y) >= 4 and (x.startswith(y[:5]) or y.startswith(x[:5])) for x in ta for y in tb):
        s = max(s, 0.75)
    return s


def lire_espn(ev: dict) -> dict | None:
    """Événement ESPN -> {statut, h, a (temps réglementaire), buts[], complet}. None si le match n'est pas terminé."""
    st = ev["status"]["type"]
    name = st.get("name", "")
    if name in ("STATUS_POSTPONED", "STATUS_CANCELED", "STATUS_ABANDONED"):
        return {"statut": "annule", "source": "espn", "espn_id": ev["id"]}
    if not st.get("completed"):
        return None
    comp = ev["competitions"][0]
    side = {c["team"]["id"]: c["homeAway"] for c in comp["competitors"]}
    noms = {c["homeAway"]: c["team"]["displayName"] for c in comp["competitors"]}
    final = {c["homeAway"]: int(c.get("score") or 0) for c in comp["competitors"]}
    buts = []
    for d in comp.get("details") or []:
        if not d.get("scoringPlay") or d.get("shootout"):
            continue
        txt = (d.get("clock") or {}).get("displayValue") or ""
        m = re.match(r"(\d+)", txt)
        minute = int(m.group(1)) if m else 0
        who = (d.get("athletesInvolved") or [{}])
        buts.append({"min": minute, "txt": txt, "cote": side.get((d.get("team") or {}).get("id")), "joueur": who[0].get("displayName"),
                     "passeur": who[1].get("displayName") if len(who) > 1 else None, "csc": bool(d.get("ownGoal")), "pen": bool(d.get("penaltyKick"))})
    buts.sort(key=lambda b: b["min"])
    complet = sum(1 for b in buts if b["cote"] == "home") == final["home"] and sum(1 for b in buts if b["cote"] == "away") == final["away"]
    prolong = name in ("STATUS_FINAL_AET", "STATUS_FINAL_PEN") or any(b["min"] > 90 for b in buts)
    if prolong and not complet and final["home"] != final["away"] and name != "STATUS_FINAL_PEN":
        return {"statut": "a_verifier", "source": "espn", "espn_id": ev["id"], "final": f"{final['home']}-{final['away']}"}
    reg = [b for b in buts if b["min"] <= 90] if complet else None
    h = sum(1 for b in reg if b["cote"] == "home") if (prolong and complet) else final["home"]
    a = sum(1 for b in reg if b["cote"] == "away") if (prolong and complet) else final["away"]
    return {"statut": "final", "h": h, "a": a, "prolongation": prolong, "buts": [b for b in buts if b["min"] <= 90], "complet": complet,
            "source": "espn", "espn_id": ev["id"], "espn": f"{noms.get('home')} - {noms.get('away')}"}


def chercher_resultats(pending: list, res: dict, now: float, fetch, aliases: dict) -> int:
    """pending = sélections non réglées dont le match devrait être fini. Complète res["matches"]. Retourne le nombre d'appels."""
    par_date = {}
    for s in pending:
        if str(s["event_id"]) not in res["matches"]:
            par_date.setdefault(espn_date(ts_of(s["coup_d_envoi"])), {})[s["event_id"]] = s
    appels = 0
    for d, evs in sorted(par_date.items()):
        if now - res["dates"].get(d, 0) < S.get("refetch_hours", 3) * 3600:
            continue
        try:
            api = fetch(d)
        except Exception as e:  # noqa: BLE001 — une source en panne ne doit pas casser le relais
            print(f"suivi : ESPN {d} indisponible ({e})"); continue
        appels += 1
        res["dates"][d] = now
        for ev_id, s in evs.items():
            cands = []
            for ev in api:
                try:
                    c = ev["competitions"][0]["competitors"]
                    hn = next(x["team"]["displayName"] for x in c if x["homeAway"] == "home"); an = next(x["team"]["displayName"] for x in c if x["homeAway"] == "away")
                    if abs(ts_of(ev["date"]) - ts_of(s["coup_d_envoi"])) > 30 * 60:
                        continue
                except Exception:  # noqa: BLE001
                    continue
                sh, sa = cote_equipe(s["home"] or "", hn, aliases), cote_equipe(s["away"] or "", an, aliases)
                cands.append(((sh + sa) / 2, min(sh, sa), ev))
            cands.sort(key=lambda x: -x[0])
            if cands and cands[0][0] >= 0.65 and cands[0][1] >= 0.4 and (len(cands) == 1 or cands[0][0] - cands[1][0] >= 0.1):
                r = lire_espn(cands[0][2])
                if r:
                    res["matches"][str(ev_id)] = dict(r, match=s["match"], regle_le=iso(now))
    return appels


def regler_selection(s: dict, r: dict | None, now: float) -> str:
    """G gagné, P perdu, A annulé, ? en attente, I introuvable (match non retrouvé après abandon_jours ou marché non réglable)."""
    if not r:
        return "I" if now - ts_of(s["coup_d_envoi"]) > S.get("abandon_jours", 4) * 86400 else "?"
    if r["statut"] == "annule":
        return "A"
    if r["statut"] != "final":
        return "I"
    h, a, mk, pick = r["h"], r["a"], s["mk"], s["pick"]
    plus = pick.lower().startswith("plus")
    if mk == "1N2":
        return "G" if {"1": h > a, "N": h == a, "2": h < a}[pick] else "P"
    if mk == "DC":
        return "G" if {"1/N": h >= a, "N/2": h <= a, "1/2": h != a}[pick] else "P"
    if mk == "OU25":
        return "G" if (h + a > 2.5) == plus else "P"
    if mk == "BTTS":
        return "G" if (h > 0 and a > 0) == (pick == "Oui") else "P"
    if mk == "team_total":
        g = h if s.get("cote_equipe") == "home" else a
        return "G" if (g > float(str(s["ligne"]).replace(",", "."))) == plus else "P"
    if mk == "mene2":
        moi = "home" if s["pos"] == 1 else "away"
        if (h > a) if moi == "home" else (a > h):
            return "G"
        if not r.get("complet"):
            return "P" if (h if moi == "home" else a) < 2 else "I"
        diff = 0
        for b in r["buts"]:
            diff += 1 if b["cote"] == moi else -1
            if diff >= 2:
                return "G"
        return "P"
    if not r.get("complet"):
        return "I"
    marques = {}
    for b in r["buts"]:
        if b["joueur"] and not b["csc"]:
            marques[b["joueur"]] = marques.get(b["joueur"], 0) + 1
    if mk == "double_match":
        return "G" if (max(marques.values(), default=0) >= 2) == (pick == "Oui") else "P"
    n = sum(v for k, v in marques.items() if same_player(k, s.get("joueur") or ""))
    if mk == "buteur":
        return "G" if n >= 1 else "P"
    if mk == "double":
        return "G" if n >= 2 else "P"
    if mk == "decisif":
        passe = any(b.get("passeur") and same_player(b["passeur"], s.get("joueur") or "") for b in r["buts"])
        return "G" if n >= 1 or passe else "P"
    return "I"


def regler_ticket(p: dict, statuts: list) -> tuple:
    """(statut, retour en €). Une sélection annulée compte pour une cote de 1 ; le bonus Combi n'est repris que si rien n'est annulé."""
    if "P" in statuts:
        return "P", 0.0
    if "?" in statuts:
        return "?", None
    if "I" in statuts:
        return "I", None
    if all(x == "A" for x in statuts):
        return "A", p["mise"]
    if "A" not in statuts:
        return "G", p["gain"]
    cote = 1.0
    for s, x in zip(p["selections"], statuts):
        cote *= s["cote"] if x == "G" else 1.0
    return "G", round(p["mise"] * cote, 2)


# ---------------------------------------------------------------- 3. synthèse
def agreger(lignes: list, cle) -> list:
    """lignes = [(clé de segment, statut, cote)] de sélections réglées -> [{segment, n, gagnes, taux, rendement}] trié par effectif.
    rendement = gain moyen par euro misé si chaque sélection était jouée seule (0 = à l'équilibre)."""
    seg = {}
    for l in lignes:
        d = seg.setdefault(cle(l), {"n": 0, "g": 0, "ret": 0.0})
        d["n"] += 1; d["g"] += l["res"] == "G"; d["ret"] += l["cote"] if l["res"] == "G" else (1.0 if l["res"] == "A" else 0.0)
    return sorted(({"segment": k, "n": d["n"], "gagnes": d["g"], "taux": round(d["g"] / d["n"], 3), "rendement": round(d["ret"] / d["n"] - 1, 3)}
                   for k, d in seg.items()), key=lambda x: -x["n"])


def synthese(props: list, res: dict, now: float) -> dict:
    tickets, lignes = [], []
    for p in props:
        st = [regler_selection(s, res["matches"].get(str(s["event_id"])), now) for s in p["selections"]]
        statut, retour = regler_ticket(p, st)
        legs = []
        for s, x in zip(p["selections"], st):
            r = res["matches"].get(str(s["event_id"]))
            legs.append({"match": s["match"], "comp": s["competition"], "pays": s["pays"], "type": s["type"], "label": s["selection"], "cote": s["cote"],
                         "start": s["coup_d_envoi"], "res": x, "score": f"{r['h']}-{r['a']}" if r and r.get("statut") == "final" else None,
                         "opp": s.get("opportunite", False)})
            if x in ("G", "P", "A"):
                lignes.append({"res": x, "cote": s["cote"], "pays": s["pays"], "comp": s["competition"], "type": s["type"], "style": style_norm(p.get("style")),
                               "opp": s.get("opportunite", False)})
        tickets.append({"cle": p["cle"], "jour": p["jour"], "at": p["propose_le"], "name": p["ticket"], "style": style_norm(p.get("style")), "mise": p["mise"],
                        "cote": p["cote"], "gain": p["gain"], "deadline": p["deadline"], "statut": statut, "retour": retour, "legs": legs})
    regles = [t for t in tickets if t["statut"] in ("G", "P", "A")]
    par_style = {}
    for t in regles:
        d = par_style.setdefault(t["style"] or "?", {"n": 0, "g": 0, "mises": 0.0, "retours": 0.0})
        d["n"] += 1; d["g"] += t["statut"] == "G"; d["mises"] += t["mise"]; d["retours"] += t["retour"] or 0.0
    stats = {
        "selections": {"n": len(lignes), "gagnes": sum(l["res"] == "G" for l in lignes),
                       "en_attente": sum(l["res"] == "?" for t in tickets for l in t["legs"]), "introuvables": sum(l["res"] == "I" for t in tickets for l in t["legs"])},
        "tickets": {"n": len(regles), "gagnes": sum(t["statut"] == "G" for t in regles), "mises": round(sum(t["mise"] for t in regles), 2),
                    "retours": round(sum(t["retour"] or 0 for t in regles), 2), "en_attente": sum(t["statut"] == "?" for t in tickets)},
        "par_style_ticket": [{"segment": k, "n": d["n"], "gagnes": d["g"], "mises": round(d["mises"], 2), "retours": round(d["retours"], 2)} for k, d in sorted(par_style.items(), key=lambda x: -x[1]["n"])],
        "par_pays": agreger(lignes, lambda l: l["pays"]), "par_competition": agreger(lignes, lambda l: l["comp"]),
        "par_marche": agreger(lignes, lambda l: l["type"]), "par_cote": agreger(lignes, lambda l: tranche(l["cote"])),
        "opportunites": agreger([l for l in lignes if l["opp"]], lambda l: l["type"]),
    }
    limite = now - S.get("keep_days", 60) * 86400
    seuil = S.get("seuil_conclusion", 100)
    return {"updated_at": iso(now), "source_resultats": "ESPN (tableau des scores public), temps réglementaire",
            "seuil_conclusion": seuil, "stats": stats, "lecons": lecons(stats, seuil),
            "reglages": {"derniere_journee_bonus_buts": CONFIG["tickets"].get("saisonnalite", {}).get("derniere_journee_bonus_buts", 0),
                         "couverture_active": bool(CONFIG["tickets"].get("couverture", {}).get("actif")),
                         "coherence_max_buts": CONFIG["tickets"].get("coherence_max_buts", 5)},
            "tickets": sorted((t for t in tickets if ts_of(t["at"]) >= limite), key=lambda t: t["at"], reverse=True)}


# ---------------------------------------------------------------- 4. carnet d'apprentissage
CARNET = DATA / "apprentissage.md"
MANUEL = "<!-- manuel : tout ce qui suit est écrit à la main (suggestions, décisions de Jtab) et n'est jamais réécrit par le relais -->"
DIMS = [("par_marche", "Type de marché"), ("par_cote", "Niveau de cote"), ("par_pays", "Pays"), ("par_competition", "Compétition")]
TYPES_LIB = {"fav": "victoire du favori", "outsider": "victoire de l'outsider", "nul": "match nul", "dc": "double chance", "buts_eq": "buts d'une équipe",
             "total": "plus/moins 2,5 buts", "btts": "les 2 équipes marquent", "mene2": "gagne ou mène de 2 buts", "buteur": "buteur", "double": "doublé",
             "decisif": "joueur décisif", "double_match": "doublé dans le match"}


def lecons(stats: dict, seuil: int) -> list:
    """Constats factuels, du plus solide au plus fragile. Rien n'est conclu sous `seuil` sélections réglées dans le segment."""
    L, T = stats["selections"], stats["tickets"]
    out = []
    if T["n"]:
        out.append(f"Tickets : {T['gagnes']} gagnés sur {T['n']} réglés ; {T['mises']:.0f} € misés pour {T['retours']:.0f} € revenus "
                   f"(bilan {T['retours'] - T['mises']:+.0f} €) si tout avait été joué.")
    if L["n"]:
        p = L["gagnes"] / L["n"]
        etat = "mesuré" if L["n"] >= seuil else "à confirmer"
        out.append(f"Sélections : {L['gagnes']} gagnées sur {L['n']} ({p:.0%}) [{etat}]. À ce taux, un ticket de 3 sélections passe environ "
                   f"{p ** 3:.0%} du temps, de 6 sélections {p ** 6:.1%}, de 9 sélections {p ** 9:.2%}.")
    for cle, lib in DIMS:
        for x in stats.get(cle, []):
            if x["n"] >= seuil:
                nom = TYPES_LIB.get(x["segment"], x["segment"]) if cle == "par_marche" else x["segment"]
                # écart-type approché du rendement d'une sélection : celui d'un pari gagné avec la fréquence observée à la cote moyenne
                out.append(f"{lib} « {nom} » : {x['gagnes']}/{x['n']} gagnées ({x['taux']:.0%}), rendement {x['rendement']:+.0%} par euro [mesuré, {x['n']} sélections].")
    petits = sum(1 for cle, _ in DIMS for x in stats.get(cle, []) if x["n"] < seuil)
    if petits:
        out.append(f"{petits} segments ont moins de {seuil} sélections réglées : leurs chiffres sont « à confirmer », aucune conclusion n'en est tirée.")
    return out


def ecrire_carnet(out: dict) -> None:
    st, seuil = out["stats"], out["seuil_conclusion"]
    manuel = ""
    if CARNET.exists():
        txt = CARNET.read_text(encoding="utf-8")
        manuel = txt.split(MANUEL, 1)[1] if MANUEL in txt else ""
    lig = ["# Carnet d'apprentissage", "",
           f"Mis à jour le {out['updated_at']} par `scripts/suivi.py`. Source : toutes les propositions du journal (`data/journal/`), jouées ou non ; "
           f"résultats {out['source_resultats']}.", "",
           f"**Règle** : aucune conclusion tant qu'un segment a moins de {seuil} sélections réglées (« à confirmer »). Ce carnet ne modifie jamais "
           "la logique de proposition : il suggère, Jtab valide.", "",
           "Rendement = gain moyen par euro si chaque sélection était jouée seule (0 % = équilibre). La marge FDJ attendue est d'environ −16 % : "
           "un rendement proche de −16 % est donc « normal », pas une erreur de l'outil.", "", "## Constats", ""]
    lig += [f"- {x}" for x in out["lecons"]] or ["- Aucune sélection réglée pour l'instant."]
    for cle, lib in DIMS:
        rows = st.get(cle, [])
        if not rows:
            continue
        lig += ["", f"## {lib}", "", "| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |", "|---|---|---|---|---|---|"]
        for x in rows:
            nom = TYPES_LIB.get(x["segment"], x["segment"]) if cle == "par_marche" else x["segment"]
            lig.append(f"| {nom} | {x['n']} | {x['gagnes']} | {x['taux']:.0%} | {x['rendement']:+.0%} | {'mesuré' if x['n'] >= seuil else 'à confirmer'} |")
    lig += ["", "## Tickets par style", "", "| Style | Réglés | Gagnés | Misé | Revenu |", "|---|---|---|---|---|"]
    lig += [f"| {x['segment']} | {x['n']} | {x['gagnes']} | {x['mises']:.0f} € | {x['retours']:.0f} € |" for x in st.get("par_style_ticket", [])]
    if st.get("opportunites"):
        lig += ["", "## Paris « opportunité »", "", "| Type | Réglées | Gagnées | Rendement |", "|---|---|---|---|"]
        lig += [f"| {TYPES_LIB.get(x['segment'], x['segment'])} | {x['n']} | {x['gagnes']} | {x['rendement']:+.0%} |" for x in st["opportunites"]]
    lig += ["", MANUEL]
    CARNET.write_text("\n".join(lig) + (manuel if manuel.strip() else "\n\n## Suggestions en attente de validation\n\n_Aucune pour l'instant._\n"), encoding="utf-8")


def fetch_espn(date: str) -> list:
    import requests
    r = requests.get(ESPN, params={"dates": date, "limit": 500}, timeout=40, headers={"User-Agent": "Mozilla/5.0"})
    r.raise_for_status()
    return r.json().get("events", [])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--now", type=float)
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--mock-espn", help="fichier JSON {AAAAMMJJ: [événements ESPN]} à la place du réseau (tests)")
    a = ap.parse_args()
    now = a.now or now_ts()
    ajoutes = journaliser(load_json(DATA / "tickets.json", None), now)
    props = lire_journal()
    res = load_json(RESULTATS, {"dates": {}, "matches": {}})
    fin = S.get("fin_match_min", 115) * 60
    pending = [s for p in props for s in p["selections"] if str(s["event_id"]) not in res["matches"]
               and ts_of(s["coup_d_envoi"]) + fin < now and now - ts_of(s["coup_d_envoi"]) < S.get("abandon_jours", 4) * 86400]
    appels = 0
    if pending and not a.no_fetch:
        mock = json.loads(Path(a.mock_espn).read_text(encoding="utf-8")) if a.mock_espn else None
        avant = len(res["matches"])
        appels = chercher_resultats(pending, res, now, (lambda d: mock.get(d, [])) if mock is not None else fetch_espn, load_aliases())
        if appels:
            RESULTATS.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"suivi : {appels} appel(s) ESPN, {len(res['matches']) - avant} match(s) réglé(s)")
    out = synthese(props, res, now)
    ancien = load_json(SUIVI, {})
    if ajoutes or appels or {k: v for k, v in ancien.items() if k != "updated_at"} != {k: v for k, v in out.items() if k != "updated_at"}:
        SUIVI.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        ecrire_carnet(out)
    st = out["stats"]
    update_summary(suivi_tickets_regles=st["tickets"]["n"], suivi_tickets_gagnes=st["tickets"]["gagnes"], suivi_selections_reglees=st["selections"]["n"],
                   suivi_en_attente=st["selections"]["en_attente"])
    print(f"suivi : {ajoutes} ticket(s) journalisé(s), {st['selections']['n']} sélection(s) réglée(s) dont {st['selections']['gagnes']} gagnée(s), "
          f"{st['tickets']['n']} ticket(s) réglé(s) dont {st['tickets']['gagnes']} gagné(s), {st['selections']['en_attente']} en attente")
    return 0


if __name__ == "__main__":
    sys.exit(main())
