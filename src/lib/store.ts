/**
 * The product store — where the data actually lives. Server-only.
 *
 * It talks to ONE async key/value interface (`load`/`save`) with two backends,
 * chosen at import time by the environment:
 *
 * - **Supabase (Postgres)** whenever its keys are set — the `store` table, one
 *   row per person per collection. Every query runs as the signed-in person and
 *   row-level security keeps their rows private, so the same code serves your
 *   own account and every demo visitor.
 * - **A JSON file under .data/** for local development without keys — zero
 *   setup, and it keeps local edits off the real data.
 *
 * Everything above the two helpers is backend-agnostic: each collection is one
 * JSON blob under a stable key (products / settings / materials / costs), read
 * whole and written whole. Moving to a fully relational schema later still
 * only touches this file.
 *
 * What a collection holds the first time it is read depends on who is asking
 * (a `Seeds` pair): a demo visitor starts from the sample shop, a real account
 * starts empty — your own products, not the demo's.
 *
 * The "node:fs" import keeps this server-only by construction: a client bundle
 * that tried to include it would fail to build.
 */
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { seedFixedCostConfig, seedFixedCosts, seedMaterials, seedProducts } from "@/lib/seed";
import { DEFAULT_FIXED_COST_CONFIG, type FixedCost, type FixedCostConfig } from "@/lib/fixed-costs";
import type { LibraryMaterial } from "@/lib/materials";
import type { Product, ProductType } from "@/lib/products";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { createClient, currentUser, supabaseConfigured } from "@/lib/supabase/server";

type StoreKey = "products" | "settings" | "materials" | "costs";

/** What a collection starts as: the sample shop for demo visitors, blank for a real account. */
type Seeds<T> = { demo: T; fresh: T };

const DATA_DIR = path.join(process.cwd(), ".data");
const FILE_FOR: Record<StoreKey, string> = {
  products: "products.json",
  settings: "settings.json",
  materials: "materials.json",
  costs: "costs.json",
};

/**
 * Read a collection. The first read finds nothing, so we start it from the
 * right seed and persist it, so later reads and writes share one baseline.
 *
 * On Supabase a failed read THROWS rather than showing a placeholder: every
 * edit is read-modify-write, so quietly showing the sample shop after a hiccup
 * could save over someone's real data on their next click.
 */
async function read<T>(key: StoreKey, seeds: Seeds<T>): Promise<T> {
  if (supabaseConfigured) {
    const user = await currentUser();
    // The proxy keeps signed-out visitors off every page; this is the safety net.
    if (!user) return seeds.fresh;
    const seed = user.is_anonymous ? seeds.demo : seeds.fresh;
    const supabase = await createClient();
    const { data, error } = await supabase.from("store").select("value").eq("key", key).maybeSingle();
    if (error) throw error;
    if (data) return data.value as T;
    // Two reads can race on a brand-new account; the loser must not overwrite.
    const { error: seedError } = await supabase
      .from("store")
      .upsert({ user_id: user.id, key, value: seed }, { onConflict: "user_id,key", ignoreDuplicates: true });
    if (seedError) throw seedError;
    return seed;
  }
  try {
    const file = path.join(DATA_DIR, FILE_FOR[key]);
    if (!fs.existsSync(file)) {
      await write(key, seeds.demo);
      return seeds.demo;
    }
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return seeds.demo;
  }
}

async function write<T>(key: StoreKey, value: T): Promise<void> {
  if (supabaseConfigured) {
    const user = await currentUser();
    if (!user) throw new Error("Not signed in");
    const supabase = await createClient();
    const { error } = await supabase
      .from("store")
      .upsert({ user_id: user.id, key, value, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
    if (error) throw error;
    return;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, FILE_FOR[key]), JSON.stringify(value, null, 2));
}

/**
 * One request reads each collection ONCE. A page asks for settings in the
 * layout and again in the page, and costs twice (list + config); each used to
 * be its own round trip to the database. This per-request memo turns the
 * repeats into free lookups. It lives only for one request (React `cache`), so
 * nothing is ever served stale across requests, and `save` clears the entry so
 * a read after a write in the same request sees the new data.
 */
const requestMemo = cache(() => new Map<StoreKey, Promise<unknown>>());

function load<T>(key: StoreKey, seeds: Seeds<T>): Promise<T> {
  const memo = requestMemo();
  const hit = memo.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  const pending = read(key, seeds);
  memo.set(key, pending);
  // a failed read must not be remembered, or a retry in the same request would fail too
  pending.catch(() => memo.delete(key));
  return pending;
}

/** Write a collection whole. */
async function save<T>(key: StoreKey, value: T): Promise<void> {
  requestMemo().delete(key);
  await write(key, value);
  requestMemo().delete(key);
}

// ── products ────────────────────────────────────────────────────────────────

export async function listProducts(): Promise<Product[]> {
  return load("products", { demo: seedProducts, fresh: [] });
}

export async function getProduct(id: string): Promise<Product | undefined> {
  return (await listProducts()).find((p) => p.id === id);
}

/** Insert or replace a product by id. */
export async function saveProduct(product: Product): Promise<void> {
  const all = await listProducts();
  const i = all.findIndex((p) => p.id === product.id);
  if (i >= 0) all[i] = product;
  else all.push(product);
  await save("products", all);
}

export async function deleteProduct(id: string): Promise<void> {
  const all = await listProducts();
  await save(
    "products",
    all.filter((p) => p.id !== id),
  );
}

export async function setArchived(id: string, archived: boolean): Promise<void> {
  const p = await getProduct(id);
  if (p) await saveProduct({ ...p, archived });
}

/** A full copy, saved as a new draft named "… (copy)" (product-actions spec). */
export async function duplicateProduct(id: string): Promise<Product | undefined> {
  const p = await getProduct(id);
  if (!p) return undefined;
  const copy: Product = {
    ...p,
    id: `${slugify(p.name)}-${Date.now().toString(36)}`,
    name: `${p.name} (copy)`,
    workflow: "draft",
    archived: false,
    materials: p.materials.map((m) => ({ ...m })),
    labour: p.labour.map((l) => ({ ...l })),
    otherCosts: p.otherCosts.map((o) => ({ ...o })),
    benchmark: (p.benchmark ?? []).map((b) => ({ ...b })),
  };
  await saveProduct(copy);
  return copy;
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "product"
  );
}

/**
 * A new product is a valid placeholder draft the moment it has a name (PRD §5).
 * Target margin / VAT default to the sample account's settings (there's no
 * Settings model yet — see §14).
 */
export async function createDraft(name: string, type: ProductType): Promise<Product> {
  const product: Product = {
    id: `${slugify(name)}-${Date.now().toString(36)}`,
    name: name.trim(),
    type,
    workflow: "draft",
    finalPrice: null,
    materials: [],
    labour: [],
    otherCosts: [],
    benchmark: [],
  };
  await saveProduct(product);
  return product;
}

// ── account settings ──────────────────────────────────────────────────────

// A real account starts with VAT off (PRD: no VAT copy anywhere until switched on);
// the demo shop is priced gross with VAT, so it keeps DEFAULT_SETTINGS.
const FRESH_SETTINGS: Settings = { ...DEFAULT_SETTINGS, vatEnabled: false };

export async function getSettings(): Promise<Settings> {
  // spread over defaults so a new field added later still has a value
  return { ...DEFAULT_SETTINGS, ...(await load("settings", { demo: DEFAULT_SETTINGS, fresh: FRESH_SETTINGS })) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await save("settings", s);
}

// ── materials library ───────────────────────────────────────────────────────

export async function listMaterials(): Promise<LibraryMaterial[]> {
  return load("materials", { demo: seedMaterials, fresh: [] });
}

export async function saveMaterial(material: LibraryMaterial): Promise<void> {
  const all = await listMaterials();
  const i = all.findIndex((m) => m.id === material.id);
  if (i >= 0) all[i] = material;
  else all.push(material);
  await save("materials", all);
}

export async function deleteMaterial(id: string): Promise<void> {
  const all = await listMaterials();
  await save(
    "materials",
    all.filter((m) => m.id !== id),
  );
}

// ── fixed / business costs ──────────────────────────────────────────────────

type CostsFile = { costs: FixedCost[]; config: FixedCostConfig };
const COST_SEEDS: Seeds<CostsFile> = {
  demo: { costs: seedFixedCosts, config: seedFixedCostConfig },
  fresh: { costs: [], config: DEFAULT_FIXED_COST_CONFIG },
};

async function readCosts(): Promise<CostsFile> {
  return load("costs", COST_SEEDS);
}

export async function getFixedCosts(): Promise<FixedCost[]> {
  return (await readCosts()).costs;
}

export async function getFixedCostConfig(): Promise<FixedCostConfig> {
  return (await readCosts()).config;
}

export async function saveFixedCost(cost: FixedCost): Promise<void> {
  const data = await readCosts();
  const i = data.costs.findIndex((c) => c.id === cost.id);
  if (i >= 0) data.costs[i] = cost;
  else data.costs.push(cost);
  await save("costs", data);
}

export async function deleteFixedCost(id: string): Promise<void> {
  const data = await readCosts();
  await save("costs", { ...data, costs: data.costs.filter((c) => c.id !== id) });
}

export async function saveFixedCostConfig(config: FixedCostConfig): Promise<void> {
  await save("costs", { ...(await readCosts()), config });
}
