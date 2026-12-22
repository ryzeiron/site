# PokeDel Compta — prix d'achat carte par carte et marges

Date : 2026-12-22 · Validée par le propriétaire (« Ok ça me va »).
Complète `docs/superpowers/specs/2026-12-21-pokedel-compta-design.md`.

## Intention

Le propriétaire veut enregistrer dans la compta **ce que chaque carte lui a coûté**,
carte par carte (et plus seulement une dépense « Cartes et lots »), pour connaître la
**marge réelle de chaque carte vendue** sur le site, Whatnot ou Voggt. Il veut aussi que
les **commissions Voggt** soient calculées selon les taux en vigueur.

## Objectifs

- Dans « + Achat », un type **« Cartes (détail) »** : recherche d'une carte du catalogue
  du site (nom ou numéro, mêmes noms que sur le site), choix de la variante, quantité,
  prix unitaire payé. Plusieurs cartes par achat.
- **Lot** : prix total + liste des cartes ; répartition automatique au prorata du prix
  de vente de chaque carte/variante sur le site (quantité incluse), chaque ligne
  corrigeable avant d'enregistrer ; la somme des lignes doit égaler le total.
- L'achat reste une dépense du mois (catégorie `cartes`), avec fournisseur, date,
  photo du ticket comme aujourd'hui.
- **Prix de revient moyen** par carte/variante (moyenne pondérée de tous les achats
  enregistrés).
- **Ventes reliées aux cartes** :
  - site : cartes et variantes de chaque commande (métadonnées Stripe de la session),
    mémorisées en base au moment où les frais Stripe sont récupérés ;
  - Whatnot : l'import des ventes de la compta lit la colonne SKU (`<cardId>:<variante>`)
    quand elle existe ;
  - Voggt / saisie manuelle : carte choisissable (facultatif) dans le formulaire de vente
    manuelle ; l'import lit une référence `Réf : <cardId>:<variante>` si elle apparaît
    dans une colonne du fichier.
- **Bilan** : nouvelle ligne « Marge sur les cartes vendues » (prix de vente des cartes
  vendues dont le coût est connu − leur prix de revient) + nombre de cartes vendues à
  « coût inconnu ».
- **Onglet « Marges »** (`/compta/marges`) : par carte/variante — quantités achetées et
  vendues, prix de revient moyen, prix de vente moyen, marge totale ; tri par marge
  (plus/moins rentables) ; filtre par période (mois / année) ; total de la valeur du
  stock au prix d'achat (quantités achetées − vendues, ≥ 0, × prix de revient).
- **Commissions des plateformes** : taux par canal et par période (date de début, %,
  frais fixes par commande), modifiables dans la compta (petit écran dans Abonnements
  ou un onglet Réglages). Valeurs initiales Voggt : du 2026-12-21 au 2026-12-31 :
  2,4 % + 0,30 € par commande ; à partir du 2027-01-01 : 8,4 % + 0 €. La commission
  s'applique au montant total payé par l'acheteur (produits + frais d'envoi), comme sur
  le relevé Voggt. Appliquée automatiquement aux ventes Voggt (import et saisie
  manuelle) quand le fichier ou le formulaire ne donne pas de frais.

## Non-objectifs

- La compta **ne modifie pas le stock du site** (géré dans l'admin), **sauf** une case
  explicite « Retirer aussi du stock du site » (décochée par défaut) sur une vente hors
  site à laquelle on rattache des cartes (demandée le 2026-12-22 pour Voggt).
- Pas de méthode FIFO / lots datés : prix de revient moyen uniquement.
- Pas de saisie rétroactive automatique du coût du stock existant (le propriétaire
  pourra saisir un achat « estimation » s'il le souhaite).
- Pas de lien avec Cardmarket ou d'autres sources de prix.

## Anti-objectifs

- Une vente sans carte connue ou une carte sans coût connu ne doit jamais être comptée
  avec un coût de 0 € (ça gonflerait les marges) : elle va dans « coût inconnu ».
- Ne pas réveiller Neon en arrière-plan (aucune tâche planifiée).
- Ne pas casser l'existant : les achats déjà saisis (sans détail) restent valables.

## Contraintes

- Même projet / conventions que la compta (`lib/compta/**`, `app/compta/**`,
  `app/api/compta/**`, logique pure testée avec `node --test`, accès base `server-only`).
- Nouvelle migration `drizzle/0024_compta_marges.sql` (la 0023 a peut-être déjà été
  lancée par le propriétaire) ; le code affiche « Lance la migration… » tant qu'elle ne
  l'est pas, sans planter les écrans existants (bilan, achats… doivent marcher sans 0024,
  seule la partie marges/cartes affiche le message).
- Montants en centimes ; mois Europe/Paris.
- Recherche de cartes : catalogue statique + cartes créées dans l'admin
  (`getAllCards`), noms modifiés dans l'admin (`getCardNameOverrides`), variantes via
  `listVariants` et prix du site via `applyStockOverrides` (prix seulement, pas le stock).
- Contenu des commandes du site : `decodeCompactMetadata` / `lib/order-contents.ts`
  (métadonnées Stripe de la session de paiement).

## Approches envisagées

1. **Lignes de cartes rattachées à la dépense + agrégats calculés à la lecture** —
   *retenue*. Table `compta_purchase_lines` (dépense, carte, variante, quantité, coût
   unitaire) ; tables de ventes de cartes ; prix de revient moyen et marges calculés à
   l'affichage par des fonctions pures. Simple, toujours cohérent après modification
   ou suppression d'un achat.
2. Prix de revient stocké sur la carte (champ mis à jour à chaque achat) — écarté :
   se désynchronise à la modification/suppression d'un achat.
3. Saisie du coût dans l'admin à côté du stock — écarté : le propriétaire veut saisir
   dans la compta.

## Choix de réalisation (décidés par Claude)

- Tables (0024) :
  - `compta_purchase_lines` : id, expense_id, card_id, variant, quantity, unit_cost_cents.
  - `compta_order_items` : stripe_session_id, card_id, variant, quantity, unit_price_cents
    (unique session+carte+variante) — rempli depuis les métadonnées Stripe.
  - `compta_sale_items` : sale_id (vente hors site), card_id, variant, quantity,
    unit_price_cents.
  - `compta_platform_fees` : id, channel, start_date, percent_bp (points de base,
    240 = 2,4 %), fixed_cents ; valeurs initiales Voggt insérées par la migration.
- Prix de vente d'une carte vendue sur le site : prix unitaire payé (métadonnées, après
  remise %), commandes remboursées exclues. Hors site : montant de la ligne de vente
  (une vente importée = une carte quand la SKU est connue).
- Répartition d'un lot : au prorata (prix du site × quantité), arrondi au centime, le
  reste d'arrondi sur la ligne la plus chère ; si aucune carte n'a de prix, parts égales.
- Commission Voggt par commande quand un identifiant de commande existe dans le
  fichier (frais fixes une fois par commande, % sur chaque ligne) ; sinon par ligne.
- Coût inconnu : carte/variante sans aucune ligne d'achat, ou vente sans carte.

## Décisions prises par Claude après relecture (à vérifier par le propriétaire)

- **Saisie manuelle d'une vente Voggt = une commande** : montant total payé par
  l'acheteur (frais d'envoi compris), plus 0, 1 ou plusieurs lignes de cartes avec leur
  prix ; la commission (avec ses frais fixes) est calculée une fois pour la vente.
- **Ventes déjà enregistrées** : un bouton « Modifier » sur chaque vente hors site
  permet d'y rattacher des cartes et de recalculer la commission selon le barème de la
  date de la vente. Pas de correction automatique en masse.
- **Whatnot sans SKU** : rapprochement par titre exact (titres générés par l'export du
  site), affiché « à vérifier » dans l'aperçu ; sinon la vente reste « coût inconnu ».
- **Prix de vente d'une carte pour la marge** : hors frais d'envoi. Quand une commande
  contient plusieurs cartes et que le fichier ne donne que le total, le total produits
  est réparti entre les cartes au prorata de leur prix sur le site.

## Laissé au développeur

- Détail des écrans et composants (réutiliser le style de la compta).
- Emplacement exact de l'écran des commissions.
