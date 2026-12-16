# Carnet d'apprentissage

Mis à jour le 2026-12-16T21:38:55Z par `scripts/suivi.py`. Source : toutes les propositions du journal (`data/journal/`), jouées ou non ; résultats ESPN (tableau des scores public), temps réglementaire.

**Règle** : aucune conclusion tant qu'un segment a moins de 100 sélections réglées (« à confirmer »). Ce carnet ne modifie jamais la logique de proposition : il suggère, Jtab valide.

Rendement = gain moyen par euro si chaque sélection était jouée seule (0 % = équilibre). La marge FDJ attendue est d'environ −16 % : un rendement proche de −16 % est donc « normal », pas une erreur de l'outil.

## Constats

- Tickets : 4 gagnés sur 92 réglés ; 275 € misés pour 45 € revenus (bilan -230 €) si tout avait été joué.
- Sélections : 231 gagnées sur 458 (50%) [mesuré]. À ce taux, un ticket de 3 sélections passe environ 13% du temps, de 6 sélections 1.6%, de 9 sélections 0.21%.
- Type de marché « buts d'une équipe » : 75/160 gagnées (47%), rendement -30% par euro [mesuré, 160 sélections].
- Type de marché « victoire du favori » : 74/137 gagnées (54%), rendement -11% par euro [mesuré, 137 sélections].
- Niveau de cote « moins de 1,50 » : 113/192 gagnées (59%), rendement -20% par euro [mesuré, 192 sélections].
- Niveau de cote « 1,50 à 1,99 » : 95/190 gagnées (50%), rendement -17% par euro [mesuré, 190 sélections].
- Pays « Europe » : 75/150 gagnées (50%), rendement -23% par euro [mesuré, 150 sélections].
- 30 segments ont moins de 100 sélections réglées : leurs chiffres sont « à confirmer », aucune conclusion n'en est tirée.

## Type de marché

| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |
|---|---|---|---|---|---|
| buts d'une équipe | 160 | 75 | 47% | -30% | mesuré |
| victoire du favori | 137 | 74 | 54% | -11% | mesuré |
| les 2 équipes marquent | 74 | 41 | 55% | -18% | à confirmer |
| double chance | 31 | 20 | 64% | -17% | à confirmer |
| plus/moins 2,5 buts | 22 | 10 | 46% | -32% | à confirmer |
| match nul | 21 | 6 | 29% | -10% | à confirmer |
| victoire de l'outsider | 11 | 3 | 27% | -26% | à confirmer |
| gagne ou mène de 2 buts | 2 | 2 | 100% | +80% | à confirmer |

## Niveau de cote

| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |
|---|---|---|---|---|---|
| moins de 1,50 | 192 | 113 | 59% | -20% | mesuré |
| 1,50 à 1,99 | 190 | 95 | 50% | -17% | mesuré |
| 2,00 à 2,99 | 47 | 17 | 36% | -20% | à confirmer |
| 3,00 à 5,99 | 29 | 6 | 21% | -35% | à confirmer |

## Pays

| Segment | Sélections réglées | Gagnées | Taux | Rendement | Statut |
|---|---|---|---|---|---|
| Europe | 150 | 75 | 50% | -23% | mesuré |
| France | 90 | 37 | 41% | -36% | à confirmer |
| Espagne | 73 | 38 | 52% | -11% | à confirmer |
| Angleterre | 52 | 28 | 54% | -17% | à confirmer |
| Italie | 47 | 26 | 55% | -4% | à confirmer |
| Allemagne | 41 | 24 | 58% | -12% | à confirmer |
| Pays-Bas | 4 | 2 | 50% | -31% | à confirmer |
| Portugal | 1 | 1 | 100% | +32% | à confirmer |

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
| Europa Conf. | 28 | 15 | 54% | -23% | à confirmer |
| Copa del Rey | 24 | 10 | 42% | -20% | à confirmer |
| Coupe Pays-Bas | 4 | 2 | 50% | -31% | à confirmer |
| Coupe d'Italie | 3 | 0 | 0% | -100% | à confirmer |
| EFL Cup | 3 | 1 | 33% | -49% | à confirmer |
| Cpe Portugal | 1 | 1 | 100% | +32% | à confirmer |

## Tickets par style

| Style | Réglés | Gagnés | Misé | Revenu |
|---|---|---|---|---|
| melange | 39 | 0 | 117 € | 0 € |
| discipline | 28 | 4 | 84 € | 45 € |
| safe | 14 | 0 | 42 € | 0 € |
| risque | 8 | 0 | 24 € | 0 € |
| superjackpot | 2 | 0 | 5 € | 0 € |
| jackpot | 1 | 0 | 3 € | 0 € |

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
