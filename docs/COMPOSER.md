# Compositeur de tickets — procédure de l'agent Claude

Tâche planifiée Claude Code (17h27 Paris tous les jours, 12h27 samedi et dimanche). Le relais fournit les données,
**l'agent compose, le script vérifie**, l'appli affiche. Résultat : `data/tickets.json` sur `main`.

## 0. Préparer
```bash
git checkout main && git pull --ff-only origin main
python3 -m json.tool data/summary.json
```
Lire dans l'ordre : `data/summary.json` (état, erreurs, `credits_remaining`), `data/offre.json` (matchs, marchés, `avis` Pronosoft,
`boost`), `data/value.json` (`rows` : valeur FDJ vs Pinnacle en %, `picks` ≥ 3 %), `data/dispo.json` (absents, compos ; `status`),
`config.json > tickets` (paramètres par défaut : nombre, mise, fourchette de gains, marge de scan).
**Offre de plus de 2 h** (`summary.fetched_at`) : GitHub lance le relais en retard certains jours. Déclencher le workflow
`pariapp.yml` (GitHub Actions, *workflow_dispatch* sur `main`), attendre le commit « relais … » (1 à 3 min), refaire `git pull`,
puis composer sur l'offre fraîche. Si le déclenchement échoue ou si `summary.last_error` : le dire dans `notes` et composer quand même
si l'offre est exploitable.

## 1. Périmètre
Soirée = matchs dont `fin_ts` > maintenant + `marge_scan_min` (45 min) et coup d'envoi avant 05h00 Paris le lendemain.
Priorité aux compétitions suivies (`followed: true`) ; élargir aux autres compétitions de l'offre si moins de 6 matchs.
Le week-end à 12h27 : périmètre = l'après-midi et la soirée du jour.

## 2. Disponibilité des joueurs (règle absolue : aucun pari joueur non vérifié)
Pour chaque joueur envisagé (Buteur, Buteur 2 fois ou plus, Joueur décisif) :
1. `dispo.json > matches[event_id]` : `absents` (type `Missing Fixture` = exclu, `Questionable` = éviter), `xi`/`bench` quand les compos sont là.
2. `offre.json > events[].avis` (texte Pronosoft : « privés de X, suspendu », « amoindris par les blessures de… »).
3. Si le match n'est pas dans `dispo.json` (`status` ≠ `ok` ou non apparié) : une recherche web ciblée par match
   (« <équipe> compo probable <adversaire> » : L'Équipe, Maxifoot, Foot Mercato) pour confirmer que le joueur est dans le groupe et titulaire probable.
4. Sans confirmation : pas de jambe joueur sur ce match. Remplacer par un marché équipe (gagne ou mène de 2, double chance, les 2 marquent, +/−2,5).
Noter chaque joueur écarté dans `exclusions` (match, joueur, raison, source).

## 3. Choisir les sélections
Règle de risque de Jtab (25/11/2026) : **pas de match nul, pas de doublé joueur, aucune jambe au-dessus de 2,50**
(`config.json > tickets > cote_max_jambe` et `marches_interdits`). Le vérificateur refuse le ticket (code 1) sinon.
- **Victoire d'une équipe : toujours jouer « mène de 2 buts ou gagne » (`mk: "mene2"`) à la place de « gagne » (`1N2`)** quand le marché
  existe pour le match (demande de Jtab, 15/12/2026) : payé si l'équipe gagne OU mène de 2 buts à un moment, pour une cote à peine
  plus basse (≈ 2 à 4 %). Le `1N2` sec ne sert que si `mene2` est absent du match. Vaut pour tous les tickets, gros gains compris.
- **Peu de paris « buts d'une équipe » (+1,5 / +2,5) — décision de Jtab, 30/12/2026.** C'est le marché le plus joué et l'un des moins
  rentables au suivi (431 sélections, −19 % par euro, contre −7 % pour « gagne ou mène de 2 »), sans référence Pinnacle. Tickets habituels et
  couverture : **au plus 1 jambe « buts d'une équipe » par ticket** ; le reste en « gagne ou mène de 2 », double chance, victoire du favori,
  les 2 marquent. Gros gains et versions allégées : **au plus la moitié des jambes** (§3 bis). Le vérificateur refuse le ticket sinon
  (`config.json > tickets > max_jambes_buts_equipe` et `jackpots > part_max_buts_equipe`).
- Jambes de base : favoris 1,15–1,80, double chance 1,15–1,65, buts équipe +1,5, +/−2,5 ≤ 1,75, les 2 marquent ≤ 1,80.
- Jambes plus payées (1–2 par ticket, toujours ≤ 2,50) : favori court ou équipe en forme 1,80–2,50, buts équipe +2,5 d'un gros favori.
  Jamais de nul, jamais de doublé, jamais d'outsider au-delà de 2,50, même pour atteindre la fourchette de gains.
- La fourchette de gains passe APRÈS la règle de risque : si elle est hors d'atteinte sans jambe fragile, livrer un ticket
  sous la fourchette et le dire dans `notes` (l'avertissement du vérificateur est alors normal).
- Privilégier les sélections à `value_pct` ≥ 0 (surtout `picks`) ; éviter `value_pct` < −8 (FDJ nettement surcotée). Un marché sans
  référence (joueurs, buts équipe) se juge sur la cote, l'avis et le contexte, pas sur une intuition de score.
- **Aucune contradiction, tous tickets confondus** (gros gains compris) : pour chaque match, il doit exister un score réaliste
  (`coherence_max_buts` = 5 buts au plus, temps réglementaire) qui fait gagner TOUTES les sélections proposées sur ce match.
  Interdit : victoire de A ici et nul ou victoire de B ailleurs ; « moins de 2,5 buts » ici et « A +1,5 » plus « B +1,5 » ailleurs ;
  « A +2,5 » et « B +2,5 » (6 buts). Autorisé : « A +1,5 » et « B +1,5 » (2-2). Le vérificateur le contrôle (erreur « contradiction »),
  mémorise seul la proposition écartée et la verse au journal : corriger la sélection et relancer, rien d'autre à faire.
- Cohérence interne : une sélection par match et par ticket ; entre tickets, jamais deux choix incompatibles sur un même match
  (1 contre 2, Plus contre Moins…), ≤ 1 match commun entre deux tickets, un joueur dans ≤ 2 tickets.
- Mix par défaut pour `nb = 5` : 1 « discipliné » (2–3 sélections, cote 3–8, marchés 1N2/double chance/+−2,5/les 2 marquent),
  2 « mélange » (4–8 sélections, ≥ 3 types), 2 « safe » (6–10 sélections ≤ 1,80). Le style « risqué » n'est plus composé.
  Cote cible des tickets non disciplinés : `gain_min / mise` à `gain_max / mise` quand c'est atteignable sans enfreindre la règle de risque.
  ≥ 4 sélections à cote ≥ 1,20 déclenchent le Combi Boosté.
- Un nom et une phrase (`story`) par ticket ; `why` d'une ligne par jambe (fait vérifiable : forme, absents, valeur), pas de roman.

## 3 bis. Deux tickets « gros gain » à chaque passage (demande de Jtab, 15/12/2026)
En plus des tickets ci-dessus, ajouter **à chaque passage** deux tickets, placés en fin de liste :
- `"style": "jackpot"` : gain entre **2 000 et 5 000 €** ;
- `"style": "superjackpot"` : gain entre **10 000 et 20 000 €**.

Chacun porte son propre champ `"mise"` (entre 1 et 3 €, pas de 0,5 ; 1,5 € minimum pour garder le Combi Boosté) : ajuster la mise
pour tomber dans la fourchette. Paramètres dans `config.json > tickets > jackpots` ; le vérificateur met en **erreur** un gain ou une
mise hors fourchette.
- Règle de risque propre à ces deux tickets (décision de Jtab) : jambes jusqu'à **16,00**, **pas de nul, pas de doublé**, paris joueur
  toujours soumis au §2. Les autres tickets gardent la règle stricte (≤ 2,50, ni nul ni doublé).
- **Le moins de jambes possible** (viser 5 à 8) : chaque jambe ajoute ~16 % de marge FDJ ; 12 jambes courtes rendent ~12 % de la mise,
  6 jambes longues ~35 %. Prendre d'abord les sélections à meilleure `value_pct` du jour (outsiders, « une équipe ne marque pas »),
  jamais sous −8 % quand le relevé Pinnacle du jour existe.
- **Au plus la moitié des jambes en « buts d'une équipe »** (décision de Jtab, 30/12/2026, contrôlé par le vérificateur). Monter la cote
  d'abord avec des victoires d'outsiders courts (cote 2 à 4, équipe en forme ou adversaire en crise d'après l'avis), puis des victoires de
  favoris en « gagne ou mène de 2 » ; les « +2,5 buts » d'un gros favori ne viennent qu'en complément. Dire dans le compte rendu que ces
  tickets passent encore plus rarement qu'avec des favoris qui marquent.
- Une sélection par match ; aucune sélection incompatible avec un autre ticket (le vérificateur le refuse) ; ces deux tickets peuvent
  partager des matchs entre eux et avec les autres (pas de limite de matchs communs), mais varier les sélections entre les deux.
- Périmètre trop mince pour atteindre une fourchette sous ces règles : ne pas forcer, ne livrer que ce qui est atteignable et le dire
  en première ligne des `notes` et du compte rendu.
- Compte rendu : donner pour chacun cote, mise, gain, TRJ et la probabilité approximative de gain (TRJ / cote).

## 3 bis-2. Versions allégées des gros gains, à chaque passage (décision de Jtab, 17/12/2026)
Sous les deux tickets gros gain du passage, ajouter leurs deux versions allégées, dans cet ordre :
- `"style": "jackpot_leger"` : gain entre **200 et 500 €**, viser environ **10 fois moins** que le gros gain 2 000–5 000 € ;
- `"style": "superjackpot_leger"` : gain entre **1 600 et 3 400 €**, viser environ **6 fois moins** que le gros gain 10 000–20 000 €.

Même mise (1 à 3 €), mêmes règles de risque que les gros gains, fourchettes contrôlées par le vérificateur (`config.json > tickets > jackpots`).
- Partir du gros gain correspondant, **mêmes matchs**, et alléger **d'abord sans passer par les buts d'une équipe** (décision de Jtab,
  30/12/2026) : « l'équipe gagne » → « gagne ou mène de 2 buts » ou double chance (« l'équipe ou nul ») ; victoire d'un outsider → double
  chance. En dernier recours seulement : « +2,5 buts » → « +1,5 but ». La version allégée reste soumise à la limite de la moitié des jambes
  en « buts d'une équipe ». Ne changer que le nombre de jambes nécessaire pour atteindre le rapport visé ; garder au moins 4 jambes à
  cote ≥ 1,20 pour le Combi Boosté.
- Chaque jambe allégée doit rester compatible avec le gros gain d'origine et les autres tickets (contrôle de cohérence du vérificateur).
- `story` et `why` disent ce qui a été allégé par rapport au gros gain. Nommer les tickets « Version allégée — … ».
- Le ticket de couverture (§3 ter) couvre les quatre tickets : les deux gros gains et les deux versions allégées.
- Si un gros gain n'a pas pu être composé, pas de version allégée correspondante.

## 3 quater. Saisonnalité (réglage désactivé par défaut)
`config.json > tickets > saisonnalite > derniere_journee_bonus_buts` vaut 0 : ne rien faire. S'il est supérieur à 0 (décision de Jtab), et
seulement pour les matchs de la DERNIÈRE journée d'un championnat : pas de « moins de 2,5 buts » ni de « une équipe ne marque pas »,
préférer les marchés à buts. Source et limites : `data/saisonnalite.md` (aucun autre effet de période n'est assez solide).

## 3 ter. Mode parieur pro : le ticket de couverture (demande de Jtab, 16/12/2026)
Si `config.json > tickets > couverture > actif` est vrai, ajouter à chaque passage UN ticket `"style": "couverture"`, placé juste avant
les tickets gros gain du passage, avec `"couvre": [...]` nommant les QUATRE tickets osés du passage : les deux gros gains ET leurs deux versions allégées
(décision de Jtab, 17/12/2026). Ne pas y mettre les tickets conservés d'un passage précédent, déjà couverts.
- But : si ce ticket passe, son **gain net rembourse les mises des tickets osés** qu'il nomme. Le vérificateur le contrôle (erreur sinon)
  et écrit le montant remboursé (`rembourse`).
- Composition : 2 sélections (3 au plus), les plus sûres du passage, chacune ≤ 1,60, ni nul ni doublé, de préférence « gagne ou mène de
  2 buts », double chance ou buts d'un gros favori ; cote totale entre 1,70 et 2,60. Aucune sélection en contradiction avec les autres tickets.
- Mise : `mises à rembourser / (cote − 1)`, arrondie au demi-euro supérieur, 15 € au plus. Exemple : 10 € de tickets osés, cote 2,00 → 10 €.
- Fermeture : le ticket doit rester jouable aussi longtemps que les tickets qu'il couvre sont à valider (même première échéance ou plus tard).
- Dans `story` et dans le compte rendu, dire la vérité : la couverture ne crée pas d'avantage, elle augmente la somme engagée ; elle passe
  environ une fois sur deux, et quand elle perd la soirée coûte la couverture PLUS les tickets osés.

## 4. Écrire et vérifier
`data/tickets.json` minimal (le script complète identifiants, cotes, liens, gains, TRJ, deadline) :
```json
{"generated_at": "<ISO UTC>", "params": {"nb": 5, "mise": 3, "gmin": 200, "gmax": 2000},
 "notes": ["…"], "exclusions": [{"match": "…", "player": "…", "reason": "…"}],
 "tickets": [{"name": "…", "style": "melange|safe|discipline|couverture|jackpot|superjackpot", "story": "…", "legs": [
    {"event_id": 1318918, "mk": "1N2", "pick": "2", "why": "…"},
    {"event_id": 1318919, "mk": "OU25", "pick": "Plus"},
    {"event_id": 1318920, "mk": "team_total", "team": "Lille", "line": "1,5", "pick": "Plus"},
    {"event_id": 1318921, "mk": "buteur", "pick": "Panichelli"}]}]}
```
`mk` ∈ `1N2` (pick `1|N|2`), `mene2` (pick `1|2` ou nom de l'équipe), `DC` (`1/N|N/2|1/2`), `OU25` (`Plus|Moins`), `BTTS` (`Oui|Non`), `team_total` (+ `team`, `line` `1,5|2,5`, pick `Plus|Moins`),
`buteur`, `double`, `decisif` (pick = nom tel que dans l'offre ou sous-chaîne unique), `double_match` (`Oui`).
```bash
python3 scripts/check_tickets.py data/tickets.json
```
Code 1 = erreurs listées (bouton introuvable, deux sélections sur un match, couverture, joueur absent, deadline) : corriger la
spécification et relancer jusqu'au code 0. Lire les avertissements et les traiter si c'est un oubli (cote hors fourchette, joueur dans
3 tickets). Ne jamais contourner une erreur en éditant le fichier vérifié à la main.

## 5. Publier
```bash
git add data/tickets.json && git commit -m "tickets $(date -u +%Y-%m-%dT%H:%MZ)" \
  && (git pull --rebase origin main || (git checkout --theirs data/tickets.json; git add data/tickets.json; GIT_EDITOR=true git rebase --continue)) \
  && git push origin HEAD:main
```
Seul `data/tickets.json` est modifié par l'agent. Le suivi est fait par le relais (`scripts/suivi.py`, à chaque passage) : il ajoute
les tickets au journal `data/journal/AAAA-MM-JJ.json` (jamais réécrit), lit les scores finaux (ESPN, gratuit) dans `data/resultats.json`
et produit `data/suivi.json` pour l'écran « Suivi » de l'appli. Ne jamais modifier ces fichiers à la main. Avant de composer, lire
`data/suivi.json > stats` pour le compte rendu (bilan cumulé) ; n'en tirer aucune règle : aucune conclusion sous 100 sélections
réglées par segment, et la logique de proposition ne change que sur décision de Jtab. Compte rendu en 10 lignes : périmètre, tickets (nom, cote, gain, deadline), joueurs
écartés et pourquoi, avertissements restants, état des données (âge de l'offre, dispo `status`). Terminer par la ligne honnête :
l'outil organise et évite les erreurs grossières, il ne crée pas d'avantage (espérance négative).
