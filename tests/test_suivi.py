"""Suivi : contrôle de cohérence par scores possibles, journal en ajout seul, règlement des sélections et des tickets."""
import sys, json, unittest, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import check_tickets as ct
import suivi as sv

L = lambda mk, pick, pos=1, **k: dict(mk=mk, pick=pick, pos=pos, **k)
TT = lambda side, line, pick="Plus": L("team_total", pick, side=side, line=line)


class TestCoherence(unittest.TestCase):
    def test_moins_25_contre_quatre_buts(self):
        legs = [L("OU25", "Moins"), TT("home", "1,5"), TT("away", "1,5")]
        self.assertEqual(ct.scores_possibles(legs, 5), [])          # 2-2 exigé d'un côté, moins de 2,5 buts de l'autre
        self.assertTrue(ct.scores_possibles(legs[1:], 5))           # 2 buts pour A + 2 buts pour B : compatible (2-2)
        self.assertTrue(ct.scores_possibles([legs[0], legs[1]], 5))  # moins de 2,5 + A marque 2 : 2-0

    def test_victoires_opposees_et_nul(self):
        self.assertEqual(ct.scores_possibles([L("1N2", "1"), L("1N2", "N")], 5), [])
        self.assertEqual(ct.scores_possibles([L("mene2", "x", pos=1), L("DC", "N/2")], 5), [])
        self.assertTrue(ct.scores_possibles([L("1N2", "1"), L("BTTS", "Oui"), L("OU25", "Plus")], 5))

    def test_trop_de_buts_pour_etre_realiste(self):
        legs = [TT("home", "2,5"), TT("away", "2,5")]               # 3-3 au minimum : 6 buts
        self.assertEqual(ct.scores_possibles(legs, 5), []); self.assertTrue(ct.scores_possibles(legs, 6))

    def test_btts_non_contre_les_deux_equipes(self):
        self.assertEqual(ct.scores_possibles([L("BTTS", "Non"), TT("home", "1,5"), TT("away", "1,5")], 5), [])


def sel(mk, pick, cote=2.0, pos=1, **k):
    return dict(event_id=1, match="A-B", home="A", away="B", coup_d_envoi="2026-12-01T20:00:00Z", mk=mk, pick=pick, pos=pos, cote=cote, **k)


BUTS = [{"min": 10, "cote": "home", "joueur": "Jean Dupont", "passeur": "Paul Martin", "csc": False, "pen": False},
        {"min": 30, "cote": "home", "joueur": "Jean Dupont", "passeur": None, "csc": False, "pen": False},
        {"min": 60, "cote": "away", "joueur": "Luc Durand", "passeur": None, "csc": False, "pen": False},
        {"min": 88, "cote": "away", "joueur": "Luc Durand", "passeur": None, "csc": False, "pen": False}]
R = {"statut": "final", "h": 2, "a": 2, "buts": BUTS, "complet": True}
NOW = sv.ts_of("2026-12-02T08:00:00Z")


class TestReglement(unittest.TestCase):
    def r(self, s, res=R):
        return sv.regler_selection(s, res, NOW)

    def test_marches_au_score(self):
        self.assertEqual(self.r(sel("1N2", "N")), "G"); self.assertEqual(self.r(sel("1N2", "1")), "P")
        self.assertEqual(self.r(sel("DC", "1/N")), "G"); self.assertEqual(self.r(sel("DC", "1/2")), "P")
        self.assertEqual(self.r(sel("OU25", "Plus")), "G"); self.assertEqual(self.r(sel("BTTS", "Non")), "P")
        self.assertEqual(self.r(sel("team_total", "Plus", cote_equipe="away", ligne="1,5")), "G")
        self.assertEqual(self.r(sel("team_total", "Plus", cote_equipe="home", ligne="2,5")), "P")

    def test_mene_de_deux_buts_sans_gagner(self):
        self.assertEqual(self.r(sel("mene2", "A", pos=1)), "G")   # 2-0 à la 30e puis 2-2
        self.assertEqual(self.r(sel("mene2", "B", pos=3)), "P")

    def test_joueurs(self):
        self.assertEqual(self.r(sel("buteur", "J. Dupont", joueur="Dupont, Jean")), "G")
        self.assertEqual(self.r(sel("double", "x", joueur="Luc Durand")), "G")
        self.assertEqual(self.r(sel("decisif", "x", joueur="Paul Martin")), "G")
        self.assertEqual(self.r(sel("buteur", "x", joueur="Marc Petit")), "P")
        self.assertEqual(self.r(sel("buteur", "x", joueur="Jean Dupont"), dict(R, complet=False)), "I")

    def test_attente_annulation_abandon(self):
        self.assertEqual(sv.regler_selection(sel("1N2", "1"), None, NOW), "?")
        self.assertEqual(sv.regler_selection(sel("1N2", "1"), None, NOW + 6 * 86400), "I")
        self.assertEqual(self.r(sel("1N2", "1"), {"statut": "annule"}), "A")

    def test_ticket(self):
        p = {"mise": 3.0, "gain": 20.0, "selections": [sel("1N2", "N", 2.0), sel("OU25", "Plus", 3.0)]}
        self.assertEqual(sv.regler_ticket(p, ["G", "G"]), ("G", 20.0))
        self.assertEqual(sv.regler_ticket(p, ["G", "P"]), ("P", 0.0))
        self.assertEqual(sv.regler_ticket(p, ["G", "?"]), ("?", None))
        self.assertEqual(sv.regler_ticket(p, ["G", "A"]), ("G", 6.0))   # sélection annulée : cote 1

    def test_prolongation_ignoree(self):
        ev = {"id": "1", "status": {"type": {"name": "STATUS_FINAL_AET", "completed": True}}, "competitions": [{"competitors": [
            {"homeAway": "home", "score": "2", "team": {"id": "10", "displayName": "A"}}, {"homeAway": "away", "score": "1", "team": {"id": "20", "displayName": "B"}}],
            "details": [{"scoringPlay": True, "clock": {"displayValue": "12'"}, "team": {"id": "10"}, "athletesInvolved": [{"displayName": "X"}]},
                        {"scoringPlay": True, "clock": {"displayValue": "90'+4'"}, "team": {"id": "20"}, "athletesInvolved": [{"displayName": "Y"}]},
                        {"scoringPlay": True, "clock": {"displayValue": "105'"}, "team": {"id": "10"}, "athletesInvolved": [{"displayName": "X"}]}]}]}
        r = sv.lire_espn(ev)
        self.assertEqual((r["h"], r["a"], r["prolongation"]), (1, 1, True))


class TestJournal(unittest.TestCase):
    def test_ajout_seul_sans_doublon(self):
        with tempfile.TemporaryDirectory() as d:
            old = sv.JDIR; sv.JDIR = Path(d)
            try:
                leg = {"event_id": 1, "match": "A-B", "home": "A", "away": "B", "comp": "Ligue 2 BKT", "start": "2026-12-01T20:00:00Z", "mk": "1N2", "market": "1/N/2",
                       "label": "A gagne", "pick": "1", "type": "fav", "cote": 1.5, "market_id": 9, "pos": 1}
                doc = {"generated_at": "2026-12-01T16:30:00Z", "tickets": [{"key": "9:1", "name": "T", "style": "safe", "mise": 3.0, "cote": 1.5, "gain": 4.5,
                       "deadline": "2026-12-01T19:55:00Z", "legs": [leg, dict(leg, event_id=2, market_id=8)]}], "rejets": [{"match": "C-D", "raison": "x"}]}
                self.assertEqual(sv.journaliser(doc, NOW), 1)
                avant = (Path(d) / "2026-12-01.json").read_text(encoding="utf-8")
                doc2 = json.loads(json.dumps(doc)); doc2["generated_at"] = "2026-12-01T18:00:00Z"; doc2["tickets"][0]["cote"] = 9.9
                self.assertEqual(sv.journaliser(doc2, NOW), 0)                      # même ticket reproposé : pas réécrit
                self.assertEqual((Path(d) / "2026-12-01.json").read_text(encoding="utf-8"), avant)
                j = json.loads(avant)
                self.assertEqual(j["propositions"][0]["selections"][0]["pays"], "France"); self.assertEqual(len(j["rejets"]), 1)
            finally:
                sv.JDIR = old


if __name__ == "__main__":
    unittest.main()
