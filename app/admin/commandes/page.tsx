import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, inArray } from "drizzle-orm";
import LogoutButton from "@/components/LogoutButton";
import AdminOrderShippingForm from "@/components/AdminOrderShippingForm";
import AdminOrderDeleteButton from "@/components/AdminOrderDeleteButton";
import AdminPaymentsCheck from "@/components/AdminPaymentsCheck";
import AdminOrderRefundButton from "@/components/AdminOrderRefundButton";
import {
  AdminOrderPreparedGroup,
  AdminOrderPreparedItem,
  AdminOrderPreparationProgress,
  AdminOrderPreparedCheckboxes,
} from "@/components/AdminOrderPreparationChecklist";
import { isAdmin } from "@/lib/admin/auth";
import { getDb } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { formatCents } from "@/lib/format";
import {
  buildOrderContents,
  type OrderContent,
} from "@/lib/order-contents";
import {
  TO_PREPARE_STATUSES,
  isOrderStatus,
  isToPrepareStatus,
  orderStatusLabel,
  type OrderStatus,
} from "@/lib/order-status";

export const dynamic = "force-dynamic";

type Search = {
  status?: string;
  page?: string;
};

// "to_prepare" regroupe tous les statuts "à préparer" (même définition que le
// compteur), les autres filtres sont des statuts simples.
type OrderFilter = OrderStatus | "to_prepare";

const PAGE_SIZE = 25;

function isOrderFilter(value?: string): value is OrderFilter {
  return value === "to_prepare" || isOrderStatus(value);
}

function parsePage(value?: string) {
  const page = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

function ordersHref(status: OrderFilter | "", page = 1) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  return search ? `/admin/commandes?${search}` : "/admin/commandes";
}

function statusClass(status: string) {
  if (status === "paid") return "border-sky-400/35 bg-sky-500/15 text-sky-200";
  if (status === "label_to_create") {
    return "border-amber-400/35 bg-amber-500/15 text-amber-200";
  }
  if (status === "label_created") {
    return "border-violet-400/35 bg-violet-500/15 text-violet-200";
  }
  if (status === "shipped") {
    return "border-blue-400/35 bg-blue-500/15 text-blue-200";
  }
  if (status === "ready_for_pickup") {
    return "border-emerald-400/35 bg-emerald-500/15 text-emerald-200";
  }
  if (status === "picked_up") {
    return "border-fuchsia-400/35 bg-fuchsia-500/15 text-fuchsia-200";
  }
  if (status === "refunded") {
    return "border-red-400/35 bg-red-500/15 text-red-200";
  }
  return "border-white/15 bg-white/10 text-gray-200";
}

function preparationUnitIds(itemKey: string, quantity: number) {
  const count = Math.max(0, Math.floor(quantity));
  return Array.from({ length: count }, (_, index) => `${itemKey}:${index + 1}`);
}

function preparationItemIds(content: OrderContent) {
  return [
    ...content.cardGroups.flatMap((group) =>
      group.lines.flatMap((line) =>
        preparationUnitIds(`card:${line.key}`, line.quantity),
      ),
    ),
    ...content.sleeveLines.flatMap((line) =>
      preparationUnitIds(`sleeve:${line.key}`, line.quantity),
    ),
  ];
}

function refundAmountLabel(content?: OrderContent) {
  if (!content || content.error) return null;
  const totalCents =
    content.orderTotalCents ??
    content.itemsTotalCents +
      (content.shippingTotalCents ?? 0) -
      content.discountTotalCents;
  return formatCents(totalCents);
}

function OrderContentDetails({
  orderId,
  orderStatus,
  content,
}: {
  orderId: string;
  orderStatus: string;
  content?: OrderContent;
}) {
  if (!content) return null;

  if (content.error) {
    return (
      <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
        Contenu de commande indisponible : {content.error}
      </div>
    );
  }

  if (
    content.cardGroups.length === 0 &&
    content.sleeveLines.length === 0
  ) {
    return (
      <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
        Aucun article trouve dans les metadonnees Stripe de cette commande.
      </div>
    );
  }

  const visibleTotalCents =
    content.orderTotalCents ??
    content.itemsTotalCents +
      (content.shippingTotalCents ?? 0) -
      content.discountTotalCents;

  return (
    <div className="mt-4 rounded-2xl border border-white/10 bg-zinc-950/55 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-[0.16em] text-violet-200">
          Contenu de la commande
        </h2>
        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-gray-300">
          {content.totalQuantity} article{content.totalQuantity > 1 ? "s" : ""}
        </span>
      </div>

      <AdminOrderPreparationProgress
        orderId={orderId}
        items={preparationItemIds(content)}
        orderStatus={orderStatus}
      />

      <div className="flex flex-col gap-4">
        {content.cardGroups.map((group) => (
          <AdminOrderPreparedGroup
            key={group.key}
            orderId={orderId}
            items={group.lines.flatMap((line) =>
              preparationUnitIds(`card:${line.key}`, line.quantity),
            )}
          >
            <div className="rounded-xl border border-white/10 bg-white/[0.03]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
              <div>
                <div className="text-xs uppercase tracking-[0.14em] text-gray-500">
                  {group.blocName}
                </div>
                <div className="font-semibold text-white">
                  {group.serieName}{" "}
                  <span className="text-xs font-normal text-gray-500">
                    {group.serieCode}
                  </span>
                </div>
              </div>
              <span className="rounded-full bg-violet-500/15 px-2 py-1 text-xs text-violet-200">
                {group.lines.reduce((total, line) => total + line.quantity, 0)} carte
                {group.lines.reduce((total, line) => total + line.quantity, 0) > 1
                  ? "s"
                  : ""}
              </span>
            </div>

            <div className="flex flex-col">
              {group.lines.map((line) => (
                <AdminOrderPreparedItem
                  key={line.key}
                  orderId={orderId}
                  itemKey={`card:${line.key}`}
                  quantity={line.quantity}
                  className="grid gap-3 border-t border-white/10 px-3 py-3 first:border-t-0 sm:grid-cols-[3.25rem_1fr_8rem_4rem] sm:items-center"
                >
                  <div className="flex h-16 w-12 items-center justify-center overflow-hidden rounded border border-white/10 bg-zinc-900 text-[10px] text-gray-500">
                    {line.image ? (
                      <img
                        src={line.image}
                        alt={line.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      "Image"
                    )}
                  </div>

                  <div>
                    <div className="font-semibold text-white">
                      {line.name}{" "}
                      <span className="font-mono text-xs text-gray-500">
                        {line.number}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-gray-300">
                      <span className="rounded-full bg-white/10 px-2 py-1">
                        {line.rarity}
                      </span>
                      <span className="rounded-full bg-white/10 px-2 py-1">
                        Variante : {line.variant}
                      </span>
                    </div>
                    <AdminOrderPreparedCheckboxes
                      orderId={orderId}
                      itemKey={`card:${line.key}`}
                      quantity={line.quantity}
                    />
                  </div>

                  <div className="text-sm font-bold text-white">
                    <div>{formatCents(line.lineTotalCents)}</div>
                    <div className="mt-1 text-xs font-normal text-gray-500">
                      {formatCents(line.unitPriceCents)} / u.
                    </div>
                  </div>

                  <div className="text-right text-sm font-bold text-white sm:text-left">
                    x{line.quantity}
                  </div>
                </AdminOrderPreparedItem>
              ))}
            </div>
            </div>
          </AdminOrderPreparedGroup>
        ))}

        {content.sleeveLines.length > 0 ? (
          <AdminOrderPreparedGroup
            orderId={orderId}
            items={content.sleeveLines.flatMap((line) =>
              preparationUnitIds(`sleeve:${line.key}`, line.quantity),
            )}
          >
            <div className="rounded-xl border border-white/10 bg-white/[0.03]">
              <div className="border-b border-white/10 px-3 py-2 font-semibold text-white">
                Sleeves
              </div>
              <div className="flex flex-col">
                {content.sleeveLines.map((line) => (
                  <AdminOrderPreparedItem
                    key={line.key}
                    orderId={orderId}
                    itemKey={`sleeve:${line.key}`}
                    quantity={line.quantity}
                    className="grid gap-3 border-t border-white/10 px-3 py-3 first:border-t-0 sm:grid-cols-[3.25rem_1fr_8rem_4rem] sm:items-center"
                  >
                    <div className="flex h-16 w-12 items-center justify-center overflow-hidden rounded border border-white/10 bg-zinc-900 text-[10px] text-gray-500">
                      {line.image ? (
                        <img
                          src={line.image}
                          alt={line.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        "Sleeve"
                      )}
                    </div>
                    <div>
                      <div className="font-semibold text-white">{line.name}</div>
                      <AdminOrderPreparedCheckboxes
                        orderId={orderId}
                        itemKey={`sleeve:${line.key}`}
                        quantity={line.quantity}
                      />
                    </div>
                    <div className="text-sm font-bold text-white">
                      <div>{formatCents(line.lineTotalCents)}</div>
                      <div className="mt-1 text-xs font-normal text-gray-500">
                        {formatCents(line.unitPriceCents)} / u.
                      </div>
                    </div>
                    <div className="text-right text-sm font-bold text-white sm:text-left">
                      x{line.quantity}
                    </div>
                  </AdminOrderPreparedItem>
                ))}
              </div>
            </div>
          </AdminOrderPreparedGroup>
        ) : null}
      </div>

      <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3 text-sm">
        <div className="flex justify-between gap-3 text-gray-300">
          <span>Articles</span>
          <span className="font-semibold text-white">
            {formatCents(content.itemsTotalCents)}
          </span>
        </div>
        {content.discountTotalCents > 0 && (
          <div className="mt-1 flex justify-between gap-3 text-emerald-200">
            <span>Reduction</span>
            <span>- {formatCents(content.discountTotalCents)}</span>
          </div>
        )}
        {content.shippingTotalCents !== null && (
          <div className="mt-1 flex justify-between gap-3 text-gray-300">
            <span>Livraison</span>
            <span>{formatCents(content.shippingTotalCents)}</span>
          </div>
        )}
        <div className="mt-2 flex justify-between gap-3 border-t border-white/10 pt-2 text-base font-bold text-white">
          <span>Total paye</span>
          <span>{formatCents(visibleTotalCents)}</span>
        </div>

        {content.loyaltySpentPoints > 0 && (
          <div className="mt-3 rounded-lg border border-violet-400/30 bg-violet-500/10 p-2 text-xs text-violet-100">
            <div className="font-semibold text-white">Avantage fidelite</div>
            <div className="mt-1">
              {content.loyaltyTierLabel} - {content.loyaltySpentPoints} points
              utilises
            </div>
          </div>
        )}

        {content.loyaltyEarnedPoints > 0 && (
          <div className="mt-2 text-xs text-emerald-200">
            + {content.loyaltyEarnedPoints} points gagnes sur cette commande
          </div>
        )}
      </div>
    </div>
  );
}

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  if (!(await isAdmin())) redirect("/admin/login");

  const params = await searchParams;
  const status = isOrderFilter(params.status) ? params.status : "";
  const currentPage = parsePage(params.page);
  const offset = (currentPage - 1) * PAGE_SIZE;
  const db = getDb();
  const [rowsPlusOne, statusRows] = await Promise.all([
    status
      ? db
          .select()
          .from(orders)
          .where(
            status === "to_prepare"
              ? inArray(orders.status, TO_PREPARE_STATUSES)
              : eq(orders.status, status),
          )
          .orderBy(desc(orders.createdAt))
          .limit(PAGE_SIZE + 1)
          .offset(offset)
      : db
          .select()
          .from(orders)
          .orderBy(desc(orders.createdAt))
          .limit(PAGE_SIZE + 1)
          .offset(offset),
    db.select({ status: orders.status }).from(orders),
  ]);
  const rows = rowsPlusOne.slice(0, PAGE_SIZE);
  const orderContents = await buildOrderContents(rows);
  const hasNextPage = rowsPlusOne.length > PAGE_SIZE;
  const hasPreviousPage = currentPage > 1;
  const stats = {
    toPrepare: statusRows.filter((order) => isToPrepareStatus(order.status))
      .length,
    labelCreated: statusRows.filter((order) => order.status === "label_created").length,
    shipped: statusRows.filter((order) => order.status === "shipped").length,
    readyForPickup: statusRows.filter((order) => order.status === "ready_for_pickup").length,
    pickedUp: statusRows.filter((order) => order.status === "picked_up").length,
    refunded: statusRows.filter((order) => order.status === "refunded").length,
  };

  return (
    <div className="py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white">Admin - Commandes</h1>
          <p className="text-sm text-gray-400 mt-1">
            Retrouve les commandes Stripe et les informations de point relais.
          </p>
        </div>

        <LogoutButton />
      </div>

      <div className="mb-6">
        <Link
          href="/admin/dashboard"
          className="rounded bg-violet-600 hover:bg-violet-700 text-white px-4 py-2 text-sm"
        >
          Accueil admin
        </Link>

        <Link
          href="/admin"
          className="ml-3 rounded bg-white/10 hover:bg-white/20 text-white px-4 py-2 text-sm"
        >
          Retour stocks
        </Link>

        <Link
          href="/admin/modifications"
          className="ml-3 rounded bg-white/10 hover:bg-white/20 text-white px-4 py-2 text-sm"
        >
          Modifications
        </Link>

        <Link
          href="/admin/clients"
          className="ml-3 rounded bg-white/10 hover:bg-white/20 text-white px-4 py-2 text-sm"
        >
          Clients
        </Link>

        <Link
          href="/admin/favoris"
          className="ml-3 rounded bg-white/10 hover:bg-white/20 text-white px-4 py-2 text-sm"
        >
          Favoris
        </Link>

        <Link
          href="/admin/avis"
          className="ml-3 rounded bg-white/10 hover:bg-white/20 text-white px-4 py-2 text-sm"
        >
          Avis
        </Link>
      </div>

      <AdminPaymentsCheck />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <div className="rounded-xl border border-sky-400/20 bg-sky-500/10 p-4">
          <div className="text-sm text-sky-200">À préparer</div>
          <div className="mt-1 text-3xl font-bold text-white">{stats.toPrepare}</div>
        </div>
        <div className="rounded-xl border border-violet-400/20 bg-violet-500/10 p-4">
          <div className="text-sm text-violet-200">Prêtes à déposer</div>
          <div className="mt-1 text-3xl font-bold text-white">
            {stats.labelCreated}
          </div>
        </div>
        <div className="rounded-xl border border-blue-400/20 bg-blue-500/10 p-4">
          <div className="text-sm text-blue-200">Expédiées</div>
          <div className="mt-1 text-3xl font-bold text-white">
            {stats.shipped}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-4">
          <div className="text-sm text-emerald-200">Colis à retirer</div>
          <div className="mt-1 text-3xl font-bold text-white">
            {stats.readyForPickup}
          </div>
        </div>
        <div className="rounded-xl border border-fuchsia-400/20 bg-fuchsia-500/10 p-4">
          <div className="text-sm text-fuchsia-200">Retirées</div>
          <div className="mt-1 text-3xl font-bold text-white">
            {stats.pickedUp}
          </div>
        </div>
        <div className="rounded-xl border border-red-400/20 bg-red-500/10 p-4">
          <div className="text-sm text-red-200">Annulées</div>
          <div className="mt-1 text-3xl font-bold text-white">
            {stats.refunded}
          </div>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-zinc-950/65 p-3">
        {[
          { value: "", label: "Toutes" },
          { value: "to_prepare", label: "À préparer" },
          { value: "label_created", label: "Prêtes à déposer" },
          { value: "shipped", label: "Expédiées" },
          { value: "ready_for_pickup", label: "Colis à retirer" },
          { value: "picked_up", label: "Retirées" },
          { value: "refunded", label: "Annulées" },
        ].map((item) => (
          <Link
            key={item.value || "all"}
            href={ordersHref(item.value as OrderFilter | "")}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              status === item.value
                ? "bg-violet-600 text-white"
                : "bg-white/10 text-gray-200 hover:bg-white/20"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="text-gray-400">Aucune commande pour le moment.</p>
      ) : (
        <div className="space-y-3">
          {rows.map((order) => (
            <details
              key={order.id}
              className="group rounded-2xl border border-white/10 bg-zinc-900/70 text-gray-200 transition open:border-violet-400/40 open:bg-zinc-900/90"
            >
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="truncate font-semibold text-white">
                      {order.customerName ?? "Client"}
                    </div>
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusClass(order.status)}`}
                    >
                      {orderStatusLabel(order.status)}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs text-gray-400">
                    {order.customerEmail ?? "Email inconnu"}
                    {order.customerPhone ? ` - ${order.customerPhone}` : ""}
                  </div>
                  <div className="mt-1 text-xs text-gray-500">
                    {order.createdAt
                      ? new Date(order.createdAt).toLocaleString("fr-FR")
                      : ""}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 text-right text-xs">
                  <span className="rounded-full bg-white/10 px-3 py-1 text-gray-300">
                    {order.relayName ?? "Point relais a verifier"}
                  </span>
                  <span className="rounded-full bg-violet-600 px-3 py-1 font-semibold text-white">
                    <span className="group-open:hidden">Ouvrir</span>
                    <span className="hidden group-open:inline">Fermer</span>
                  </span>
                </div>
              </summary>

              <div className="border-t border-white/10 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-white">
                    {order.customerName ?? "Client"}
                  </div>

                  <div className="text-xs text-gray-400">
                    {order.customerEmail}
                  </div>

                  <div className="text-xs text-gray-400">
                    {order.customerPhone}
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs text-gray-400">
                    {order.createdAt
                      ? new Date(order.createdAt).toLocaleString("fr-FR")
                      : ""}
                  </div>
                  <span
                    className={`mt-2 inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${statusClass(order.status)}`}
                  >
                    {orderStatusLabel(order.status)}
                  </span>
                </div>
              </div>

              <div className="mt-3 text-sm">
                <div>
                  <span className="text-gray-400">Pays :</span> {order.country}
                </div>

                <div>
                  <span className="text-gray-400">Point relais :</span>{" "}
                  {order.relayName ?? "-"}
                </div>

                <div>
                  <span className="text-gray-400">Code relais :</span>{" "}
                  {order.relayCode ?? "-"}
                </div>

                <div>
                  <span className="text-gray-400">Adresse relais :</span>{" "}
                  {order.relayAddress ?? "-"} {order.relayPostcode ?? ""}{" "}
                  {order.relayCity ?? ""}
                </div>

                <div className="mt-2 text-xs text-gray-500">
                  ID commande : <span className="font-mono">{order.id}</span>
                </div>

                <Link
                  href={`/admin/commandes/${order.id}/facture`}
                  target="_blank"
                  className="mt-3 inline-flex rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  Voir la facture
                </Link>
              </div>

              <OrderContentDetails
                orderId={order.id}
                orderStatus={order.status}
                content={orderContents.get(order.id)}
              />

              {order.mondialRelayExpeditionNumber && (
                <div className="mt-3 text-sm text-emerald-300">
                  Expédition Mondial Relay :{" "}
                  {order.mondialRelayExpeditionNumber}
                </div>
              )}

              {order.mondialRelayLabelUrl ? (
                <a
                  href={order.mondialRelayLabelUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block rounded bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 text-sm"
                >
                  Télécharger le bordereau
                </a>
              ) : (
                <p className="mt-3 text-sm text-yellow-300">
                  Expédition à créer manuellement sur Mondial Relay.
                </p>
              )}

              {order.mondialRelayError && (
                <pre className="mt-3 whitespace-pre-wrap rounded bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-200">
                  {order.mondialRelayError}
                </pre>
              )}

              {/* key : le formulaire repart du statut en base après un
                  changement fait ailleurs (bouton préparation terminée). */}
              {order.status !== "refunded" ? (
                <AdminOrderShippingForm
                  key={order.status}
                  orderId={order.id}
                  initialStatus={order.status}
                  initialExpeditionNumber={order.mondialRelayExpeditionNumber}
                  initialLabelUrl={order.mondialRelayLabelUrl}
                />
              ) : null}

              <AdminOrderRefundButton
                orderId={order.id}
                refunded={order.status === "refunded"}
                status={order.status}
                customerLabel={`${order.customerName ?? "Client"} - ${order.customerEmail ?? "email inconnu"}`}
                amountLabel={refundAmountLabel(orderContents.get(order.id))}
                itemCount={orderContents.get(order.id)?.totalQuantity ?? 0}
                loyaltyEarnedPoints={
                  orderContents.get(order.id)?.loyaltyEarnedPoints ?? 0
                }
                loyaltySpentPoints={
                  orderContents.get(order.id)?.loyaltySpentPoints ?? 0
                }
                hasCustomerEmail={Boolean(order.customerEmail)}
              />

              <AdminOrderDeleteButton
                orderId={order.id}
                customerLabel={`${order.customerName ?? "Client"} - ${order.customerEmail ?? "email inconnu"}`}
              />
              </div>
            </details>
          ))}

          {(hasPreviousPage || hasNextPage) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-zinc-950/65 p-4 text-sm text-gray-300">
              <span>Page {currentPage}</span>
              <div className="flex gap-2">
                <Link
                  href={ordersHref(status, Math.max(1, currentPage - 1))}
                  aria-disabled={!hasPreviousPage}
                  className={`rounded-full px-3 py-1.5 font-medium ${
                    hasPreviousPage
                      ? "bg-white/10 text-white hover:bg-white/20"
                      : "pointer-events-none bg-white/5 text-gray-600"
                  }`}
                >
                  Précédent
                </Link>
                <Link
                  href={ordersHref(status, currentPage + 1)}
                  aria-disabled={!hasNextPage}
                  className={`rounded-full px-3 py-1.5 font-medium ${
                    hasNextPage
                      ? "bg-white/10 text-white hover:bg-white/20"
                      : "pointer-events-none bg-white/5 text-gray-600"
                  }`}
                >
                  Suivant
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
