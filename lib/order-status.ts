// Statuts de commande partages entre l'admin (pages, formulaires, routes API).

export const ORDER_STATUSES = [
  "paid",
  "label_to_create",
  "label_created",
  "shipped",
  "ready_for_pickup",
  "picked_up",
  "refunded",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  paid: "Commande payée",
  label_to_create: "À préparer",
  label_created: "Prête à déposer",
  shipped: "Colis expédié",
  ready_for_pickup: "Colis à retirer",
  picked_up: "Colis retiré",
  refunded: "Annulée et remboursée",
};

// "refunded" ne se choisit pas a la main : seul le bouton d'annulation le pose,
// apres le remboursement Stripe.
export const MANUAL_ORDER_STATUSES: OrderStatus[] = ORDER_STATUSES.filter(
  (status) => status !== "refunded",
);

// Une seule definition de "a preparer" pour les filtres, compteurs et boutons.
export const TO_PREPARE_STATUSES: OrderStatus[] = ["paid", "label_to_create"];

// Statut suivant une fois toute la checklist de preparation cochee.
export const STATUS_AFTER_PREPARATION: OrderStatus = "label_created";

export function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    typeof value === "string" &&
    (ORDER_STATUSES as readonly string[]).includes(value)
  );
}

export function isManualOrderStatus(value: unknown): value is OrderStatus {
  return isOrderStatus(value) && value !== "refunded";
}

export function isToPrepareStatus(value: string): boolean {
  return (TO_PREPARE_STATUSES as string[]).includes(value);
}

export function orderStatusLabel(value: string): string {
  return isOrderStatus(value) ? ORDER_STATUS_LABELS[value] : value;
}
