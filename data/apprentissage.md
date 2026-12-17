# Carnet d'apprentissage

Mis à jour le 2026-12-17T17:06:02Z par `scripts/suivi.py`. Source : toutes les propositions du journal (`data/journal/`), jouées ou non ; résultats ESPN (tableau des scores public), temps réglementaire.

**Règle** : aucune conclusion tant qu'un segment a moins de 100 sélections réglées (« à confirmer »). Ce carnet ne modifie jamais la logique de proposition : il suggère, Jtab valide.

Rendement = gain moyen par euro si chaque sélection était jouée seule (0 % = équilibre). La marge FDJ attendue est d'environ −16 % : un rendement proche de −16 % est donc « normal », pas une erreur de l'outil.

## Constats

- Tickets : 6 gagnés sur 97 réglés ; 290 € misés pour 104 € revenus (bilan -186 €) si tout avait été joué.
- Sélections : 248 gagnées sur 487 (51%) [mesuré]. À ce taux, un ticket de 3 sélections passe environ 13% du temps, de 6 sélections 1.7%, de 9 sélections 0.23%.
- Type de marché « buts d'une équipe » : 81/174 gagnées (47%), rendement -29% par euro [mesuré, 174 sélections].
- Type de marché « victoire du favori » : 78/142 gagnées (55%), rendement -10% par euro [mesuré, 142 sélections].
- Niveau de cote « moins de 1,50 » : 123/204 gagnées (60%), rendement -19% par euro [mesuré, 204 sélections].
- Niveau de cote « 1,50 à 1,99 » : 100/198 gagnées (50%), rendement -16% par euro [mesuré, 198 sélections].
- Pays « Europe » : 82/162 gagnées (51%), rendement -23% par euro [mesuré, 162 sélections].
- 33 segments ont moins de 100 sélections réglées : leurs chiffres sont « à confirmer », aucune conclusion n'en est tirée.

## Type de marché

| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |
|---|---|---|---|---|---|
| buts d'une équipe | 174 | 81 | 47% | -29% | mesuré |
| victoire du favori | 142 | 78 | 55% | -10% | mesuré |
| les 2 équipes marquent | 76 | 43 | 57% | -17% | à confirmer |
| double chance | 32 | 20 | 62% | -19% | à confirmer |
| plus/moins 2,5 buts | 23 | 11 | 48% | -30% | à confirmer |
| match nul | 21 | 6 | 29% | -10% | à confirmer |
| victoire de l'outsider | 11 | 3 | 27% | -26% | à confirmer |
| gagne ou mène de 2 buts | 8 | 6 | 75% | +35% | à confirmer |

## Niveau de cote

| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |
|---|---|---|---|---|---|
| moins de 1,50 | 204 | 123 | 60% | -19% | mesuré |
| 1,50 à 1,99 | 198 | 100 | 50% | -16% | mesuré |
| 2,00 à 2,99 | 53 | 19 | 36% | -19% | à confirmer |
| 3,00 à 5,99 | 32 | 6 | 19% | -41% | à confirmer |

## Pays

| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |
|---|---|---|---|---|---|
| Europe | 162 | 82 | 51% | -23% | mesuré |
| France | 90 | 37 | 41% | -36% | à confirmer |
| Espagne | 80 | 42 | 52% | -10% | à confirmer |
| Angleterre | 56 | 32 | 57% | -9% | à confirmer |
| Italie | 50 | 26 | 52% | -10% | à confirmer |
| Allemagne | 41 | 24 | 58% | -12% | à confirmer |
| Pays-Bas | 5 | 3 | 60% | -20% | à confirmer |
| Portugal | 2 | 2 | 100% | +30% | à confirmer |
| Colombie | 1 | 0 | 0% | -100% | à confirmer |

## Compétition

| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |
|---|---|---|---|---|---|
| Premier League | 49 | 27 | 55% | -15% | à confirmer |
| LaLiga | 49 | 28 | 57% | -6% | à confirmer |
| L1 McDonald's | 48 | 19 | 40% | -37% | à confirmer |
| Serie A | 44 | 26 | 59% | +3% | à confirmer |
| LDN | 43 | 18 | 42% | -26% | à confirmer |
| ChampionsLeague | 43 | 19 | 44% | -33% | à confirmer |
| Ligue 2 BKT | 42 | 18 | 43% | -35% | à confirmer |
| Bundesliga 1 | 41 | 24 | 58% | -12% | à confirmer |
| Europa League | 36 | 23 | 64% | -8% | à confirmer |
| Copa del Rey | 31 | 14 | 45% | -17% | à confirmer |
| Europa Conf. | 28 | 15 | 54% | -23% | à confirmer |
| LDC (F) | 12 | 7 | 58% | -15% | à confirmer |
| EFL Cup | 7 | 5 | 71% | +37% | à confirmer |
| Coupe d'Italie | 6 | 0 | 0% | -100% | à confirmer |
| Coupe Pays-Bas | 5 | 3 | 60% | -20% | à confirmer |
| Cpe Portugal | 2 | 2 | 100% | +30% | à confirmer |
| D1 Colombie | 1 | 0 | 0% | -100% | à confirmer |

## Tickets par style

| Style | Réglés | Gagnés | Misé | Revenu |
|---|---|---|---|---|
| melange | 40 | 1 | 120 € | 42 € |
| discipline | 29 | 4 | 87 € | 45 € |
| safe | 16 | 1 | 48 € | 16 € |
| risque | 8 | 0 | 24 € | 0 € |
| jackpot | 2 | 0 | 6 € | 0 € |
| superjackpot | 2 | 0 | 5 € | 0 € |

<!-- manuel : tout ce qui suit est écrit à la main (suggestions, décisions de Jtab) et n'est jamais réécrit par le relais -->

## Suggestions en attente de validation

1. **Réduire la part des paris « buts d'une équipe »** (proposée le 16/12/2026, non appliquée). Sur 160 sélections réglées, rendement de
   −30 % par euro contre −11 % pour les victoires de favoris (137 sélections) et une marge FDJ attendue d'environ −16 %. L'écart est d'environ
   deux écarts-types : suspect, pas prouvé. Ce marché n'a par ailleurs aucune référence Pinnacle dans l'outil, donc aucune façon de voir si
   la cote est mal payée. Proposition : au plus 1 jambe « buts d'une équipe » par ticket habituel, à réévaluer à 300 sélections.
   Décision de Jtab : _en attente_.
2. **Raccourcir les tickets habituels** (proposée le 16/12/2026, non appliquée). Une sélection passe une fois sur deux (231/458) : un ticket de
   6 sélections passe donc environ 1,6 % du temps, et aucun des 53 tickets « mélange » ou « safe » réglés n'a gagné. Les 4 tickets gagnés sont
   tous des « disciplinés » de 2 à 3 sélections. Proposition : tickets habituels de 2 à 4 sélections. Décision de Jtab : _en attente_.
