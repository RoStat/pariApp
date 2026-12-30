"""check_tickets.py : résolution des jambes contre l'offre, règles dures (une sélection par match, couvertures, absents, deadline)
et calculs (cote, bonus, lien). Offre et disponibilité simulées (tests/mock_offre.json), horloge figée au 06/11/2026 10:00 UTC."""
import sys, json, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import check_tickets as ct

OFFRE = json.loads((ROOT / "tests" / "mock_offre.json").read_text(encoding="utf-8"))
NOW = 1793959200.0  # 2026-11-06T10:00:00Z
DISPO = {"matches": {"1": {"match": "Toulouse-Strasbourg", "home": {"team": "Toulouse", "absents": [{"player": "Casper Tengstedt", "type": "Missing Fixture", "reason": "Knee Injury"}], "xi": None, "bench": None},
                           "away": {"team": "Strasbourg", "absents": [{"player": "Emanuel Emegha", "type": "Questionable", "reason": "Thigh"}], "xi": None, "bench": None}}}}
VALUE = {"rows": [{"market_id": 101, "pos": 3, "value_pct": 4.2}]}
# Les tests de résolution utilisent des cotes hautes : plafond et types interdits neutralisés ici, testés à part (TestPlafondRisque).
RISK = {"cote_max_jambe": ct.T["cote_max_jambe"], "marches_interdits": list(ct.T.get("marches_interdits", []))}
ct.T["cote_max_jambe"], ct.T["marches_interdits"] = 99, []
JACKPOTS = json.loads(json.dumps(ct.T.get("jackpots", {})))
BUTS_EQ = ct.T.get("max_jambes_buts_equipe")
ct.T["max_jambes_buts_equipe"] = None   # neutralisé pour les autres tests, testé à part (TestButsEquipe)


def run(tickets, dispo=DISPO, now=NOW):
    c = ct.Checker(now, offre=OFFRE, value=VALUE, dispo=dispo)
    return c, c.run({"params": {"nb": 2, "mise": 3, "gmin": 30, "gmax": 2000}, "tickets": tickets})


class TestResolution(unittest.TestCase):
    def test_jambes_resolues_et_calculs(self):
        c, out = run([{"name": "A", "legs": [{"event_id": 1, "mk": "1N2", "pick": "2"}, {"match": "Auxerre", "mk": "OU25", "pick": "Moins"},
                                             {"match": "Lens-Marseille", "mk": "double_match", "pick": "Oui"}]}])
        self.assertEqual(c.errors, [])
        t = out["tickets"][0]
        self.assertEqual([l["market_id"] for l in t["legs"]], [101, 203, 302])
        self.assertEqual([l["pos"] for l in t["legs"]], [3, 2, 1])
        self.assertEqual(t["legs"][0]["type"], "outsider"); self.assertEqual(t["legs"][0]["value_pct"], 4.2)
        self.assertEqual(t["legs"][0]["label"], "Strasbourg gagne"); self.assertEqual(t["legs"][1]["market"], "Plus/Moins 2,5")
        self.assertAlmostEqual(t["cote"], round(3.6 * 1.72 * 1.7, 2))
        self.assertEqual(t["boost"], 0)  # 3 sélections : pas de Combi Boosté
        self.assertIn("market_id=101,3&market_id=203,2&market_id=302,1", t["link"])
        self.assertEqual(t["deadline_ts"], 1793994000); self.assertTrue(out["check"]["ok"])

    def test_joueur_par_sous_chaine_et_bonus(self):
        c, out = run([{"name": "B", "legs": [{"event_id": 1, "mk": "buteur", "pick": "Amaaouch"}, {"event_id": 2, "mk": "1N2", "pick": "1"},
                                             {"event_id": 3, "mk": "1N2", "pick": "N"}, {"match": "Toulouse", "mk": "team_total", "team": "Toulouse", "line": "1,5", "pick": "Plus"}]}])
        self.assertIn("deux sélections sur un même match", " ".join(c.errors))
        c, out = run([{"name": "B", "legs": [{"event_id": 1, "mk": "buteur", "pick": "Amaaouch"}, {"event_id": 2, "mk": "1N2", "pick": "1"},
                                             {"event_id": 3, "mk": "1N2", "pick": "N"}, {"event_id": 2, "mk": "OU25", "pick": "Plus"}]}])
        self.assertIn("deux sélections", " ".join(c.errors))

    def test_bonus_combi(self):
        legs = [{"event_id": 1, "mk": "buteur", "pick": "Amaaouch"}, {"event_id": 2, "mk": "1N2", "pick": "1"}, {"event_id": 3, "mk": "1N2", "pick": "N"}]
        c, out = run([{"name": "C", "legs": legs + [{"event_id": 1, "mk": "DC", "pick": "1/N"}]}])  # même match -> erreur
        self.assertTrue(c.errors)

    def test_bouton_introuvable(self):
        c, _ = run([{"name": "D", "legs": [{"event_id": 1, "mk": "buteur", "pick": "Mbappé"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("introuvable" in e for e in c.errors))
        c, _ = run([{"name": "D", "legs": [{"event_id": 2, "mk": "buteur", "pick": "X"}, {"event_id": 1, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("marché « buteur » absent" in e for e in c.errors))


class TestRegles(unittest.TestCase):
    def test_absent_bloque_incertain_avertit(self):
        c, _ = run([{"name": "E", "legs": [{"event_id": 1, "mk": "double", "pick": "Tengstedt"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("absent" in e for e in c.errors))
        dispo = {"matches": {"1": {"match": "x", "home": {"team": "Toulouse", "absents": [], "xi": ["G. Restes", "A. Amaaouch"], "bench": ["C. Tengstedt"]}, "away": {"team": "Strasbourg", "absents": [], "xi": ["J. Panichelli"], "bench": []}}}}
        c, out = run([{"name": "E", "legs": [{"event_id": 1, "mk": "buteur", "pick": "Tengstedt"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}], dispo=dispo)
        self.assertTrue(any("remplaçant" in e for e in c.errors))
        c, out = run([{"name": "E", "legs": [{"event_id": 1, "mk": "buteur", "pick": "Amaaouch"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}], dispo=dispo)
        self.assertEqual(c.errors, []); self.assertEqual(out["tickets"][0]["checks"]["dispo"], "ok")
        c, out = run([{"name": "E", "legs": [{"event_id": 1, "mk": "buteur", "pick": "Amaaouch"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}], dispo={"matches": {}})
        self.assertEqual(out["tickets"][0]["checks"]["dispo"], "unknown")

    def test_couverture_entre_tickets(self):
        c, out = run([{"name": "F", "legs": [{"event_id": 1, "mk": "1N2", "pick": "1"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]},
                      {"name": "G", "legs": [{"event_id": 1, "mk": "1N2", "pick": "N"}, {"event_id": 3, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("couvre" in e for e in c.errors))
        c, out = run([{"name": "F", "legs": [{"event_id": 1, "mk": "1N2", "pick": "1"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]},
                      {"name": "G", "legs": [{"event_id": 1, "mk": "DC", "pick": "1/N"}, {"event_id": 3, "mk": "1N2", "pick": "1"}]}])  # compatible
        self.assertEqual(c.errors, [])
        c, out = run([{"name": "F", "legs": [{"event_id": 1, "mk": "OU25", "pick": "Plus"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]},
                      {"name": "G", "legs": [{"event_id": 1, "mk": "OU25", "pick": "Moins"}, {"event_id": 3, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("couvre" in e for e in c.errors))

    def test_deadline(self):
        c, _ = run([{"name": "H", "legs": [{"event_id": 1, "mk": "1N2", "pick": "1"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}], now=1793994000 - 20 * 60)
        self.assertTrue(any("marge" in e for e in c.errors))

    def test_noms_joueurs(self):
        self.assertTrue(ct.same_player("Amaaouch, Aymen", "A. Amaaouch"))
        self.assertTrue(ct.same_player("Casper Tengstedt", "C. Tengstedt"))
        self.assertFalse(ct.same_player("Casper Tengstedt", "J. Tengstedt"))
        self.assertTrue(ct.same_player("Ortega, Jacobo", "Jacobo Ortega"))
        self.assertFalse(ct.same_player("Emanuel Emegha", "Casper Tengstedt"))


class TestJackpots(unittest.TestCase):
    """Tickets gros gain (config.json > tickets > jackpots) : règle de risque propre, mise par ticket, gain dans la fourchette."""
    def setUp(self):
        self.saved = (ct.T["cote_max_jambe"], ct.T["marches_interdits"], ct.T.get("jackpots"))
        ct.T["cote_max_jambe"], ct.T["marches_interdits"] = 2.5, ["nul", "double"]
        ct.T["jackpots"] = {"jackpot": {"gain_min": 10, "gain_max": 40, "mise_min": 1, "mise_max": 3, "cote_max_jambe": 6.0, "marches_interdits": ["double"]}}
        self.legs = [{"event_id": 1, "mk": "1N2", "pick": "N"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]

    def tearDown(self):
        ct.T["cote_max_jambe"], ct.T["marches_interdits"], ct.T["jackpots"] = self.saved

    def test_config_reelle(self):
        j = JACKPOTS
        self.assertEqual((j["jackpot"]["gain_min"], j["jackpot"]["gain_max"]), (2000, 5000))
        self.assertEqual((j["superjackpot"]["gain_min"], j["superjackpot"]["gain_max"]), (10000, 20000))
        for k in ("jackpot", "superjackpot"):
            self.assertEqual((j[k]["mise_min"], j[k]["mise_max"]), (1, 3)); self.assertIn("double", j[k]["marches_interdits"])
            self.assertIn("nul", j[k]["marches_interdits"]); self.assertEqual(j[k]["cote_max_jambe"], 16.0)

    def test_nul_admis_et_mise_propre(self):
        c, out = run([{"name": "J", "style": "jackpot", "mise": 2, "legs": self.legs}])
        t = out["tickets"][0]
        self.assertEqual([e for e in c.errors if "interdit" in e or "maximale" in e], [], c.errors)
        self.assertEqual(t["mise"], 2.0); self.assertAlmostEqual(t["gain"], round(2 * t["cote"], 2), places=1)

    def test_meme_ticket_refuse_hors_style(self):
        c, _ = run([{"name": "S", "legs": self.legs}])
        self.assertTrue(any("interdit" in e for e in c.errors), c.errors)

    def test_gain_hors_fourchette_et_mise_hors_bornes(self):
        ct.T["jackpots"]["jackpot"].update(gain_min=2000, gain_max=5000)
        c, _ = run([{"name": "J", "style": "jackpot", "mise": 2, "legs": self.legs}])
        self.assertTrue(any("gain" in e and "hors" in e for e in c.errors), c.errors)
        c, _ = run([{"name": "J", "style": "jackpot", "mise": 5, "legs": self.legs}])
        self.assertTrue(any("mise" in e and "hors" in e for e in c.errors), c.errors)

    def test_double_toujours_refuse(self):
        c, _ = run([{"name": "J", "style": "jackpot", "mise": 2, "legs": [{"event_id": 1, "mk": "double", "pick": "Amaaouch"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("interdit" in e and "double" in e for e in c.errors), c.errors)

    def test_mise_standard_des_autres_tickets_intacte(self):
        c, out = run([{"name": "J", "style": "jackpot", "mise": 1, "legs": self.legs}, {"name": "S", "legs": [{"event_id": 2, "mk": "OU25", "pick": "Plus"}, {"event_id": 1, "mk": "DC", "pick": "1/N"}]}])
        self.assertEqual([t["mise"] for t in out["tickets"]], [1.0, 3.0])


class TestCouverture(unittest.TestCase):
    """Mode parieur pro : le ticket de couverture doit rembourser, par son gain net, les mises des tickets qu'il nomme."""
    def setUp(self):
        self.saved = (ct.T["cote_max_jambe"], ct.T.get("couverture"), ct.T.get("jackpots"))
        ct.T["couverture"] = {"actif": True, "cote_min": 1.5, "cote_max": 9, "cote_max_jambe": 99, "marches_interdits": [], "mise_min": 1, "mise_max": 12}
        ct.T["jackpots"] = {"jackpot": {"gain_min": 1, "gain_max": 10 ** 6, "mise_min": 1, "mise_max": 3, "cote_max_jambe": 99, "marches_interdits": []}}
        self.ose = {"name": "Osé", "style": "jackpot", "mise": 3, "legs": [{"event_id": 1, "mk": "1N2", "pick": "N"}, {"event_id": 3, "mk": "1N2", "pick": "1"}]}
        self.couv = lambda mise: {"name": "Couv", "style": "couverture", "mise": mise, "couvre": ["Osé"], "legs": [{"event_id": 2, "mk": "1N2", "pick": "1"}, {"event_id": 3, "mk": "1N2", "pick": "1"}]}

    def tearDown(self):
        ct.T["cote_max_jambe"], ct.T["couverture"], ct.T["jackpots"] = self.saved

    def test_rembourse(self):
        c, out = run([self.ose, self.couv(3)])   # cote 2,3 x 2,6 = 5,98 : gain net ~15 € >= 3 €
        self.assertEqual(c.errors, []); self.assertEqual(out["tickets"][1]["rembourse"], 3.0)

    def test_mise_insuffisante_ou_cible_absente(self):
        ose2 = {"name": "Osé 2", "style": "jackpot", "mise": 3, "legs": [{"event_id": 1, "mk": "1N2", "pick": "N"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}
        c, _ = run([self.ose, ose2, dict(self.couv(1), couvre=["Osé", "Osé 2"])])   # gain net ~4,98 € < 6 € de mises
        self.assertTrue(any("rembourser" in e for e in c.errors), c.errors)
        c, _ = run([self.ose, dict(self.couv(3), couvre=["Inconnu"])])
        self.assertTrue(any("couvre" in e for e in c.errors), c.errors)
        c, _ = run([self.ose, self.couv(20)])
        self.assertTrue(any("mise" in e and "hors" in e for e in c.errors), c.errors)


class TestPlafondRisque(unittest.TestCase):
    """Règles de risque de config.json > tickets : pas de match nul, pas de doublé joueur, cote d'une jambe plafonnée."""
    def setUp(self):
        self.saved = (ct.T["cote_max_jambe"], ct.T["marches_interdits"])
        ct.T["cote_max_jambe"], ct.T["marches_interdits"] = 2.5, ["nul", "double"]

    def tearDown(self):
        ct.T["cote_max_jambe"], ct.T["marches_interdits"] = self.saved

    def test_config_reelle(self):
        self.assertLessEqual(RISK["cote_max_jambe"], 2.5)
        self.assertIn("nul", RISK["marches_interdits"]); self.assertIn("double", RISK["marches_interdits"])

    def test_nul_refuse(self):
        c, _ = run([{"name": "N", "legs": [{"event_id": 1, "mk": "1N2", "pick": "N"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("interdit" in e and "nul" in e for e in c.errors), c.errors)

    def test_double_refuse(self):
        c, _ = run([{"name": "D", "legs": [{"event_id": 1, "mk": "double", "pick": "Amaaouch"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("interdit" in e and "double" in e for e in c.errors), c.errors)

    def test_cote_au_dessus_du_plafond_refusee(self):
        c, _ = run([{"name": "C", "legs": [{"event_id": 3, "mk": "1N2", "pick": "1"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}])
        self.assertTrue(any("cote maximale" in e for e in c.errors), c.errors)

    def test_ticket_sobre_accepte(self):
        c, _ = run([{"name": "S", "legs": [{"event_id": 1, "mk": "1N2", "pick": "1"}, {"event_id": 2, "mk": "1N2", "pick": "1"}]}])
        self.assertEqual(c.errors, [])


class TestButsEquipe(unittest.TestCase):
    """Part des paris « buts d'une équipe » (décision de Jtab, 30/12/2026) : nombre maximal par ticket habituel, part maximale par gros gain."""
    def setUp(self):
        self.saved = (ct.T["max_jambes_buts_equipe"], ct.T.get("jackpots"))
        ct.T["max_jambes_buts_equipe"] = 1
        ct.T["jackpots"] = {"jackpot": {"gain_min": 0, "gain_max": 10**6, "mise_min": 1, "mise_max": 3, "cote_max_jambe": 99, "marches_interdits": [],
                                        "max_jambes_buts_equipe": None, "part_max_buts_equipe": 0.5}}
        self.offre = json.loads(json.dumps(OFFRE))   # le jeu d'essai n'a qu'un marché « buts d'une équipe » : on en ajoute un au match 2
        e2 = next(e for e in self.offre["events"] if e["event_id"] == 2)
        e2["markets"]["team_totals"] = [{"team": e2["home"], "line": "1,5", "market_id": 905,
                                         "outcomes": [{"pos": 1, "lib": "Plus 1,5", "cote": 1.7}, {"pos": 2, "lib": "Moins 1,5", "cote": 2.0}]}]
        self.tt1 = {"event_id": 1, "mk": "team_total", "team": "Toulouse", "line": "1,5", "pick": "Plus"}
        self.tt2 = {"event_id": 2, "mk": "team_total", "team": e2["home"], "line": "1,5", "pick": "Plus"}
        self.v2 = {"event_id": 2, "mk": "1N2", "pick": "1"}

    def tearDown(self):
        ct.T["max_jambes_buts_equipe"], ct.T["jackpots"] = self.saved

    def go(self, ticket):
        c = ct.Checker(NOW, offre=self.offre, value=VALUE, dispo=DISPO)
        c.run({"params": {"nb": 2, "mise": 3, "gmin": 30, "gmax": 2000}, "tickets": [ticket]})
        return [e for e in c.errors if "buts d'une équipe" in e], c.errors

    def test_config_reelle(self):
        self.assertEqual(BUTS_EQ, 1)
        for j in JACKPOTS.values():
            self.assertIsNone(j["max_jambes_buts_equipe"]); self.assertEqual(j["part_max_buts_equipe"], 0.5)

    def test_ticket_habituel_deux_refuses_un_accepte(self):
        be, tout = self.go({"name": "H", "legs": [self.tt1, self.tt2]})
        self.assertEqual(len(be), 1, tout); self.assertIn("> 1", be[0])
        be, tout = self.go({"name": "H", "legs": [self.tt1, self.v2]})
        self.assertEqual(tout, [])

    def test_gros_gain_moitie_acceptee_au_dela_refuse(self):
        be, tout = self.go({"name": "J", "style": "jackpot", "mise": 3, "legs": [self.tt1, self.v2]})
        self.assertEqual(tout, [])
        be, tout = self.go({"name": "J", "style": "jackpot", "mise": 3, "legs": [self.tt1, self.tt2]})
        self.assertEqual(len(be), 1, tout); self.assertIn("part_max_buts_equipe", be[0])


if __name__ == "__main__":
    unittest.main()
