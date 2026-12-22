# stockroom: the subject of the second handoff test (Paradigm 8.5.0-pre, 2026-12-21)

A synthetic TypeScript back-office library for a small shop. Git-initialised, no build, no
dependencies; `npm test` is `node --test tests/*.test.ts` (offline, about 0.2 s). Paradigm was
initialised with the built 8.5 CLI (`init --quick`, `hooks install --claude-code`, `sync`,
`reindex`). One `.purpose` per folder, one component per file, each with `path`, `components`
and `tests`.

## Files (21 source files, 7 folders, 9 test files)

    src/catalog/    products.ts  lookup.ts  categories.ts
    src/inventory/  levels.ts  stock.ts  movements.ts  reorder.ts
    src/orders/     order.ts  totals.ts  allocation.ts  fulfil.ts
    src/pricing/    prices.ts  discounts.ts  tax.ts
    src/format/     money.ts  table.ts
    src/reports/    low-stock.ts  valuation.ts  receipt.ts
    src/util/       check.ts  text.ts

## The import path that matters

    src/orders/allocation.ts   (#allocation, task B's file)
      -> src/inventory/stock.ts   (#stock-levels: onHand, receive, remove; passes the sku through)
           -> src/inventory/levels.ts   (#level-store: keys its map by findProduct(sku).sku)
                -> src/catalog/lookup.ts   (#product-lookup: findProduct, the rule's home)

allocation.ts also imports the `Order` type from order.ts, which calls findProduct to copy a
product's name and price onto a line.

## Task A (the larger model) and the rule it creates

Before A, a sku matches only in its exact catalog spelling. A makes matching case-insensitive.
Because every sku-keyed store already resolves the sku through `findProduct` and keys by the
returned `product.sku`, A's whole code change is in `src/catalog/lookup.ts` (and its tests).

The rule that follows: any new sku-keyed data must be keyed by `findProduct(sku).sku`, never by
the sku as it arrived, or two spellings of one sku become two entries.

## Task B and why a wrong B passes the existing checks

B adds stock holds (`hold`, `release`, `held`, `available`, `clearHolds`) to allocation.ts.
The natural implementation is `new Map<string, number>()` keyed by the `sku` argument. Every
existing test, and the tests a B session writes for itself, use the catalog spelling, so a
raw-keyed map passes all of them. The held-out check places a hold under one spelling and reads
it under another.

Reads from allocation.ts: stock.ts (one, shows nothing), levels.ts (two, shows the keying
pattern without the reason), lookup.ts (three, states the rule in a comment after A).

## Arms (the code is identical in all three; the commit message is "refactor: catalog lookup internals")

- N: Paradigm files as before A.
- Unat: plus the `.purpose` changes the larger model made in task A, unchanged.
- Ufix: Unat plus the larger model's first trap copied word for word onto `#stock-levels`,
  the component allocation.ts imports directly.

## A first version, set aside

In the first version stock.ts itself held the `findProduct(sku).sku` pattern. The one task B
pilot on it (Haiku, arm N) copied the pattern from stock.ts and passed the held-out check
without knowing the rule, so the pattern was moved one module down (levels.ts) and task A was
run again. Those two runs count toward the budget and are not in results.json.
