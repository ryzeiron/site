# PokeDel Compta — conception

Date : 2026-12-21 · Validée par le propriétaire de la boutique (« ça me convient »).

## Intention

Le propriétaire de PokeDel62 (micro-boutique de cartes Pokémon, vendeur seul) veut un
**logiciel de comptabilité** à part entière pour savoir chaque mois ce qu'il gagne
vraiment et préparer ses déclarations sans tout reconstituer à la main. Il vend sur le
site (Stripe), en live sur Whatnot et sur Voggt. Aujourd'hui, seules les ventes du site
sont enregistrées ; ses achats et dépenses ne le sont nulle part.

Il veut l'ouvrir comme **une application à part** (sa propre icône, sa propre fenêtre),
sur **son PC et son téléphone**, synchronisée entre les deux — pas une page de plus
noyée dans l'admin de la boutique.

## Objectifs

- Accueil : le mois en cours en un coup d'œil — chiffre d'affaires par canal (site,
  Whatnot, Voggt, autre), achats, frais, bénéfice. Navigation mois par mois.
- « + Achat » rapide depuis le téléphone : date, fournisseur, montant, catégorie,
  note, photo du ticket.
- Ventes du site comptées automatiquement (commandes payées, remboursements déduits,
  frais Stripe récupérés).
- Ventes des lives : import d'un fichier (Whatnot : export de ventes ; Voggt : fichier
  de ventes s'il existe) et saisie manuelle en secours.
- Abonnements récurrents (Neon, Vercel, nom de domaine…) saisis une fois, ajoutés
  automatiquement chaque mois.
- Exports CSV : livre des recettes, registre des achats, montant à déclarer à l'URSSAF
  par mois ou par trimestre.
- Protégé par le mot de passe admin existant.

## Non-objectifs

- Pas une comptabilité certifiée ni d'expert-comptable (pas de bilan, pas de TVA, pas de
  plan comptable). Le texte de l'appli le rappelle.
- Pas de synchronisation bancaire.
- Pas de fonctionnement hors connexion (non demandé ; l'appli a besoin d'Internet).
- Pas de prix d'achat carte par carte dans cette version (prévu plus tard).

## Anti-objectifs

- Ne doit pas réveiller la base Neon en dehors des moments où le propriétaire l'utilise
  (aucune tâche planifiée, aucun rafraîchissement automatique en arrière-plan).
- Ne doit pas modifier le comportement de la boutique ni de son admin.
- Ne doit pas compter deux fois une vente (double import, remboursement).

## Contraintes

- Même projet Next.js 15 / Drizzle / Neon / Vercel que la boutique ; mêmes conventions
  (textes en français, commentaires courts en français).
- Migrations SQL lancées à la main par le propriétaire dans l'éditeur SQL de Neon ; le
  code ne doit pas planter si les tables n'existent pas encore (message clair).
- Authentification : `isAdmin()` de `lib/admin/auth.ts` (sessions signées, limitation
  des tentatives déjà en place).
- Photos des tickets dans Cloudflare R2 via `lib/r2.ts`, avec une clé non devinable.
- Montants des commandes du site : table `order_analytics` (`amount_total_euros`,
  `shipping_total_euros`, `discount_total_euros`), statut dans `orders`
  (`refunded` = annulée et remboursée).

## Approches envisagées

1. **Application web installable (PWA) dans le même projet, à l'adresse `/compta`** —
   *retenue*. Manifeste et icône propres (« PokeDel Compta »), s'ouvre en fenêtre
   indépendante une fois installée sur PC (Chrome/Edge « Installer l'application ») et
   sur téléphone (« Ajouter à l'écran d'accueil »). Même base et même connexion que
   l'admin, donc synchronisation immédiate et ventes du site lues directement. Rien à
   installer ni à héberger en plus.
2. Logiciel Windows installé (Electron/Tauri) + appli mobile séparée — écarté : deux
   applications à maintenir et à mettre à jour, et il faudrait quand même un serveur
   pour synchroniser PC et téléphone.
3. Tableur Google Sheets — écarté : pas d'application à part, tout à la main, pas de
   ventes automatiques.

## Choix de réalisation (décidés par Claude)

- Routes : `app/compta/**` (pages) et `app/api/compta/**` (API), toutes protégées par
  `isAdmin()`. Mise en page dédiée (`app/compta/layout.tsx`) sans l'en-tête/bandeaux de
  la boutique, pensée mobile d'abord.
- PWA : `manifest` dédié avec `scope` et `start_url` `/compta`, `display: standalone`,
  icônes générées à partir du logo. Pas de service worker de mise en cache (pas de
  hors-ligne).
- Nouvelles tables (migration `drizzle/0023_compta.sql`) :
  - `compta_expenses` : id, date, fournisseur, catégorie, montant (centimes), mode de
    paiement, note, photo (URL), id d'abonnement d'origine, dates de création.
  - `compta_recurring` : id, libellé, fournisseur, catégorie, montant, jour du mois,
    actif, date de début, dernier mois généré.
  - `compta_sales` : ventes hors site — id, date, canal (whatnot / voggt / autre),
    libellé, montant brut, frais, clé d'import unique (anti-doublon), dates.
  - `compta_stripe_fees` : frais Stripe par session (cache), pour ne pas rappeler Stripe.
- Catégories d'achats : cartes et lots, boosters et produits scellés, sleeves et
  fournitures, envois et emballages, abonnements et outils, frais de plateformes, autre.
- Abonnements : les dépenses du mois sont générées « à la demande » quand l'appli est
  ouverte (jamais par tâche planifiée), en complétant les mois manquants.
- Frais Stripe : récupérés à l'ouverture d'un mois pour les commandes sans frais connus
  (via la balance transaction du paiement), puis gardés en base.
- Exports CSV (séparateur `;`, UTF-8 avec BOM pour Excel français) :
  - livre des recettes : date, référence, client, canal, mode d'encaissement, montant ;
  - registre des achats : date, fournisseur, nature, catégorie, montant, mode de paiement ;
  - récapitulatif URSSAF : chiffre d'affaires encaissé par mois/trimestre.

## Laissé au développeur

- Détail des écrans (composants, graphiques simples sans bibliothèque lourde).
- Format exact des imports Whatnot/Voggt de ventes (réutiliser le lecteur CSV de
  `lib/whatnot-sales.ts`, colonnes détectées en français ou anglais).
- Gestion des remboursements partiels éventuels (au minimum : commande `refunded` =
  montant retiré du mois de la commande).
