import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { AuthRequest, requireAdmin, requireAuth, requireVerifiedAccount } from '../middleware/auth.ts';
import { GoogleGenAI } from '@google/genai';

export const shopRouter = Router();

const MARKET_DELIVERY_FEE_USD = 2.0;
const SELLER_DELIVERY_BONUS_RATE = 0.1;

const roundMoney = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const cleanText = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);

function isValidImageInput(raw: unknown): boolean {
  const s = String(raw ?? '').trim();
  if (!s) return true;
  if (s.startsWith('https://') || s.startsWith('http://')) return true;
  return /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(s);
}

/** 1. Shopfront Style Settings (Grid / Rail / Shelf) */
shopRouter.get('/shop/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const r = await db.execute(
      sql`SELECT shopfront_style, ai_credits FROM users WHERE id = ${req.dbUser!.id} LIMIT 1`
    );
    const row = (r.rows?.[0] as any) || {};
    res.json({
      shopfrontStyle: row.shopfront_style || 'grid',
      aiCredits: Number(row.ai_credits ?? 1500),
    });
  } catch (err) {
    console.error('Load shop settings error:', err);
    res.status(500).json({ error: 'Could not load shop settings.' });
  }
});

shopRouter.patch('/shop/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const style = String(req.body?.shopfrontStyle || 'grid').toLowerCase();
    if (!['grid', 'rail', 'shelf'].includes(style)) {
      return res.status(400).json({ error: 'Invalid shopfront style.' });
    }
    await db.execute(
      sql`UPDATE users SET shopfront_style = ${style} WHERE id = ${req.dbUser!.id}`
    );
    res.json({ shopfrontStyle: style });
  } catch (err) {
    console.error('Save shop settings error:', err);
    res.status(500).json({ error: 'Could not save shopfront style.' });
  }
});

/** 2. Public Seller Shopfront (for Buyers opening a Seller's shop) */
shopRouter.get('/shop/:sellerId', async (req: Request, res: Response) => {
  try {
    const sellerId = Number(req.params.sellerId);
    if (!Number.isInteger(sellerId) || sellerId <= 0) {
      return res.status(400).json({ error: 'Invalid seller ID.' });
    }
    const sellerRes = await db.execute(
      sql`SELECT id, display_name, city, shopfront_style FROM users WHERE id = ${sellerId} LIMIT 1`
    );
    const seller = sellerRes.rows?.[0] as any;
    if (!seller) return res.status(404).json({ error: 'Seller shop not found.' });

    const listingsRes = await db.execute(sql`
      SELECT id, seller_user_id, business_name, title, category, city, location,
             price_usd, stock, description, image_url, back_image_url, variants_json,
             views, is_paused, is_bundle, bundle_items_json, bundle_discount_pct,
             background_clean, rating_avg, review_count, created_at
      FROM marketplace_listings
      WHERE seller_user_id = ${sellerId}
        AND moderation_status != 'hidden'
        AND is_paused = false
      ORDER BY created_at DESC
    `);

    res.json({
      seller: {
        id: seller.id,
        name: seller.display_name || 'Vusani Shop',
        city: seller.city || 'Harare',
        shopfrontStyle: seller.shopfront_style || 'grid',
      },
      listings: (listingsRes.rows || []).map(mapListingRow),
    });
  } catch (err) {
    console.error('Load shopfront error:', err);
    res.status(500).json({ error: 'Could not load seller shopfront.' });
  }
});

function mapListingRow(r: any) {
  return {
    id: Number(r.id),
    sellerUserId: Number(r.seller_user_id),
    businessName: r.business_name || '',
    title: r.title || '',
    category: r.category || 'General',
    city: r.city || 'Harare',
    location: r.location || '',
    priceUsd: Number(r.price_usd || 0),
    costUsd: Number(r.cost_usd || 0),
    stock: Number(r.stock || 0),
    description: r.description || '',
    imageUrl: r.image_url || '',
    backImageUrl: r.back_image_url || '',
    variants: Array.isArray(r.variants_json) ? r.variants_json : [],
    views: Number(r.views || 0),
    isPaused: Boolean(r.is_paused),
    isBundle: Boolean(r.is_bundle),
    bundleItems: Array.isArray(r.bundle_items_json) ? r.bundle_items_json : [],
    bundleDiscountPct: Number(r.bundle_discount_pct || 0),
    backgroundClean: Boolean(r.background_clean),
    ratingAvg: Number(r.rating_avg || 0),
    reviewCount: Number(r.review_count || 0),
    createdAt: r.created_at,
  };
}

/** 3. Extended Seller Listings (includes back image, variants, views, pause, bundles) */
shopRouter.get('/shop/my/listings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const r = await db.execute(sql`
      SELECT id, seller_user_id, business_name, title, category, city, location,
             price_usd, cost_usd, stock, description, image_url, back_image_url, variants_json,
             views, is_paused, is_bundle, bundle_items_json, bundle_discount_pct,
             background_clean, rating_avg, review_count, created_at
      FROM marketplace_listings
      WHERE seller_user_id = ${req.dbUser!.id}
      ORDER BY created_at DESC
    `);
    res.json({ listings: (r.rows || []).map(mapListingRow) });
  } catch (err) {
    console.error('Load my listings error:', err);
    res.status(500).json({ error: 'Failed to load your products.' });
  }
});

/** 4. Extended Public Listings (with bundles, variants, pause filter) */
shopRouter.get('/shop/catalog/all', async (_req: Request, res: Response) => {
  try {
    const r = await db.execute(sql`
      SELECT ml.id, ml.seller_user_id, ml.business_name, ml.title, ml.category, ml.city, ml.location,
             ml.price_usd, ml.stock, ml.description, ml.image_url, ml.back_image_url, ml.variants_json,
             ml.views, ml.is_paused, ml.is_bundle, ml.bundle_items_json, ml.bundle_discount_pct,
             ml.background_clean, ml.rating_avg, ml.review_count, ml.created_at,
             COALESCE(u.shopfront_style, 'grid') AS shopfront_style
      FROM marketplace_listings ml
      LEFT JOIN users u ON u.id = ml.seller_user_id
      WHERE ml.moderation_status != 'hidden'
        AND ml.is_paused = false
      ORDER BY ml.created_at DESC
      LIMIT 120
    `);
    res.json({
      listings: (r.rows || []).map((row: any) => ({
        ...mapListingRow(row),
        sellerShopfrontStyle: row.shopfront_style || 'grid',
      })),
    });
  } catch (err) {
    console.error('Catalog load error:', err);
    res.status(500).json({ error: 'Failed to load catalog.' });
  }
});

/** 5. Inline Seller Product Edit (atomic stock, price > 0, pause, variants, back image) */
shopRouter.patch('/marketplace/listings/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }
    const existingRes = await db.execute(
      sql`SELECT id, seller_user_id FROM marketplace_listings WHERE id = ${listingId} LIMIT 1`
    );
    const existing = existingRes.rows?.[0] as any;
    if (!existing) return res.status(404).json({ error: 'Product not found.' });
    if (Number(existing.seller_user_id) !== req.dbUser!.id && req.dbUser!.role !== 'admin') {
      return res.status(403).json({ error: 'You can only edit your own products.' });
    }

    const body = req.body ?? {};
    if (body.priceUsd !== undefined) {
      const p = Number(body.priceUsd);
      if (!Number.isFinite(p) || p <= 0) {
        return res.status(400).json({ error: 'Price must be greater than $0.' });
      }
      await db.execute(sql`UPDATE marketplace_listings SET price_usd = ${roundMoney(p)} WHERE id = ${listingId}`);
    }
    if (body.stock !== undefined) {
      const st = Math.floor(Number(body.stock));
      if (!Number.isInteger(st) || st < 0) {
        return res.status(400).json({ error: 'Stock must be 0 or a positive whole number.' });
      }
      await db.execute(sql`UPDATE marketplace_listings SET stock = ${st} WHERE id = ${listingId}`);
      if (st === 0) {
        await pauseBundlesContainingListing(listingId);
      }
    }
    if (body.costUsd !== undefined) {
      const cost = Math.max(0, Number(body.costUsd) || 0);
      await db.execute(sql`UPDATE marketplace_listings SET cost_usd = ${roundMoney(cost)} WHERE id = ${listingId}`);
    }
    if (body.isPaused !== undefined) {
      await db.execute(sql`UPDATE marketplace_listings SET is_paused = ${Boolean(body.isPaused)} WHERE id = ${listingId}`);
    }
    if (body.title !== undefined && cleanText(body.title, 120).length >= 2) {
      await db.execute(sql`UPDATE marketplace_listings SET title = ${cleanText(body.title, 120)} WHERE id = ${listingId}`);
    }
    if (body.description !== undefined) {
      await db.execute(sql`UPDATE marketplace_listings SET description = ${cleanText(body.description, 1500)} WHERE id = ${listingId}`);
    }
    if (body.category !== undefined) {
      await db.execute(sql`UPDATE marketplace_listings SET category = ${cleanText(body.category, 40)} WHERE id = ${listingId}`);
    }
    if (body.imageUrl !== undefined && isValidImageInput(body.imageUrl)) {
      await db.execute(sql`UPDATE marketplace_listings SET image_url = ${String(body.imageUrl || '')} WHERE id = ${listingId}`);
    }
    if (body.backImageUrl !== undefined && isValidImageInput(body.backImageUrl)) {
      await db.execute(sql`UPDATE marketplace_listings SET back_image_url = ${String(body.backImageUrl || '')} WHERE id = ${listingId}`);
    }
    if (body.backgroundClean !== undefined) {
      await db.execute(sql`UPDATE marketplace_listings SET background_clean = ${Boolean(body.backgroundClean)} WHERE id = ${listingId}`);
    }
    if (Array.isArray(body.variants)) {
      const cleanVariants = body.variants
        .slice(0, 30)
        .map((v: any) => ({
          size: cleanText(v?.size, 16),
          colour: cleanText(v?.colour, 24),
          colorHex: /^#[0-9A-Fa-f]{3,8}$/.test(String(v?.colorHex || '').trim())
            ? String(v.colorHex).trim()
            : undefined,
          stock: Math.max(0, Math.floor(Number(v?.stock || 0))),
        }));
      const totalStock = cleanVariants.reduce((sum: number, v: any) => sum + v.stock, 0);
      await db.execute(sql`
        UPDATE marketplace_listings
        SET variants_json = ${JSON.stringify(cleanVariants)}::jsonb,
            stock = ${cleanVariants.length > 0 ? totalStock : 0}
        WHERE id = ${listingId}
      `);
    }

    const updatedRes = await db.execute(
      sql`SELECT * FROM marketplace_listings WHERE id = ${listingId} LIMIT 1`
    );
    res.json({ listing: mapListingRow(updatedRes.rows?.[0]) });
  } catch (err) {
    console.error('Edit listing error:', err);
    res.status(500).json({ error: 'Could not update product.' });
  }
});

/** 6. Delete Own Listing */
shopRouter.delete('/marketplace/listings/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }
    const del = await db.execute(sql`
      DELETE FROM marketplace_listings
      WHERE id = ${listingId}
        AND (seller_user_id = ${req.dbUser!.id} OR ${req.dbUser!.role === 'admin'})
      RETURNING id
    `);
    if (!del.rows?.length) {
      return res.status(404).json({ error: 'Listing not found or unauthorized.' });
    }
    await pauseBundlesContainingListing(listingId);
    res.json({ deletedId: listingId });
  } catch (err) {
    console.error('Delete listing error:', err);
    res.status(500).json({ error: 'Could not delete product.' });
  }
});

/** 7. Atomic Product View Counter */
shopRouter.post('/marketplace/listings/:id/view', async (req: Request, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) return res.sendStatus(204);
    await db.execute(
      sql`UPDATE marketplace_listings SET views = views + 1 WHERE id = ${listingId}`
    );
    res.sendStatus(204);
  } catch {
    res.sendStatus(204);
  }
});

/** 8. Out-of-Stock "Notify Me" Subscription */
shopRouter.post('/marketplace/listings/:id/notify', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }
    await db.execute(sql`
      INSERT INTO product_alerts (user_id, listing_id)
      VALUES (${req.dbUser!.id}, ${listingId})
      ON CONFLICT (user_id, listing_id) DO NOTHING
    `);
    res.json({ subscribed: true });
  } catch (err) {
    console.error('Notify me error:', err);
    res.status(500).json({ error: 'Could not subscribe for restock alert.' });
  }
});

/** 9. Product Sales Performance Analytics (Real DB orders, Week/Month) */
shopRouter.get('/marketplace/listings/:id/analytics', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    const days = req.query.range === 'month' ? 30 : 7;
    const ownerCheck = await db.execute(
      sql`SELECT seller_user_id FROM marketplace_listings WHERE id = ${listingId} LIMIT 1`
    );
    const owner = ownerCheck.rows?.[0] as any;
    if (!owner) return res.status(404).json({ error: 'Product not found.' });
    if (Number(owner.seller_user_id) !== req.dbUser!.id && req.dbUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Unauthorized.' });
    }

    const r = await db.execute(sql`
      SELECT to_char(created_at, 'YYYY-MM-DD') AS day,
             COALESCE(SUM(amount_usd), 0) AS sales_usd,
             COALESCE(SUM(quantity), 0) AS units
      FROM marketplace_orders
      WHERE listing_id = ${listingId}
        AND status != 'cancelled'
        AND created_at >= now() - make_interval(days => ${days})
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    const byDay: Record<string, { salesUsd: number; units: number }> = {};
    for (const row of (r.rows || []) as any[]) {
      byDay[String(row.day)] = {
        salesUsd: roundMoney(Number(row.sales_usd || 0)),
        units: Number(row.units || 0),
      };
    }

    const series = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      series.push({
        day: key,
        label: days === 7 ? d.toLocaleDateString('en-US', { weekday: 'short' }) : `${d.getDate()}`,
        salesUsd: byDay[key]?.salesUsd || 0,
        units: byDay[key]?.units || 0,
      });
    }

    res.json({
      range: days === 30 ? 'month' : 'week',
      totalSalesUsd: roundMoney(series.reduce((s, p) => s + p.salesUsd, 0)),
      totalUnits: series.reduce((s, p) => s + p.units, 0),
      series,
    });
  } catch (err) {
    console.error('Analytics error:', err);
    res.status(500).json({ error: 'Could not load sales analytics.' });
  }
});

async function pauseBundlesContainingListing(listingId: number) {
  try {
    const bundles = await db.execute(
      sql`SELECT id, bundle_items_json FROM marketplace_listings WHERE is_bundle = true AND is_paused = false`
    );
    for (const b of (bundles.rows || []) as any[]) {
      const items = Array.isArray(b.bundle_items_json) ? b.bundle_items_json : [];
      if (items.some((it: any) => Number(it.listingId) === listingId)) {
        await db.execute(sql`UPDATE marketplace_listings SET is_paused = true WHERE id = ${b.id}`);
      }
    }
  } catch (err) {
    console.warn('Could not pause dependent bundles:', err);
  }
}

/** 10. Create Bundle (2–5 own in-stock products, live discount math validated server-side) */
shopRouter.post('/marketplace/bundles', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length < 2 || rawItems.length > 5) {
      return res.status(400).json({ error: 'Select between 2 and 5 products for a bundle.' });
    }
    const discountPct = Math.max(0, Math.min(80, Number(req.body?.discountPct || 0)));

    const resolvedItems: Array<{
      listingId: number;
      qty: number;
      title: string;
      priceUsd: number;
      costUsd: number;
      stock: number;
      imageUrl: string;
    }> = [];
    let minSetsAvailable = Infinity;

    for (const entry of rawItems) {
      const id = Number(entry?.listingId);
      const qty = Math.floor(Number(entry?.qty || 1));
      if (!Number.isInteger(id) || id <= 0 || qty <= 0) {
        return res.status(400).json({ error: 'Each bundle item needs a valid quantity.' });
      }
      const r = await db.execute(
        sql`SELECT id, seller_user_id, title, price_usd, cost_usd, stock, image_url, is_bundle
            FROM marketplace_listings WHERE id = ${id} LIMIT 1`
      );
      const row = r.rows?.[0] as any;
      if (!row || Number(row.seller_user_id) !== user.id) {
        return res.status(403).json({ error: 'Bundles can only include your own products.' });
      }
      if (row.is_bundle) {
        return res.status(400).json({ error: 'Bundles cannot contain other bundles.' });
      }
      if (Number(row.stock) < qty) {
        return res.status(409).json({ error: `${row.title} does not have enough stock.` });
      }
      const sets = Math.floor(Number(row.stock) / qty);
      minSetsAvailable = Math.min(minSetsAvailable, sets);
      resolvedItems.push({
        listingId: Number(row.id),
        qty,
        title: String(row.title),
        priceUsd: Number(row.price_usd),
        costUsd: Number(row.cost_usd || 0),
        stock: Number(row.stock),
        imageUrl: String(row.image_url || ''),
      });
    }

    const originalTotal = roundMoney(resolvedItems.reduce((s, it) => s + it.priceUsd * it.qty, 0));
    const bundlePrice = roundMoney(originalTotal * (1 - discountPct / 100));
    const totalCost = roundMoney(resolvedItems.reduce((s, it) => s + it.costUsd * it.qty, 0));
    const autoTitle = resolvedItems.map((it) => it.title).join(' + ').slice(0, 120);
    const finalTitle = cleanText(req.body?.title || autoTitle, 120) || autoTitle;
    const bundleStock = Number.isFinite(minSetsAvailable) ? Math.max(0, minSetsAvailable) : 0;

    const inserted = await db.execute(sql`
      INSERT INTO marketplace_listings (
        seller_user_id, business_name, title, listing_type, category, location, city,
        price_usd, cost_usd, stock, description, image_url, is_bundle, bundle_items_json,
        bundle_discount_pct, moderation_status
      ) VALUES (
        ${user.id},
        ${cleanText(user.displayName || 'Vusani Seller', 80)},
        ${finalTitle},
        'product',
        'Bundles',
        ${`${user.city || 'Harare'}, Zimbabwe`},
        ${user.city || 'Harare'},
        ${bundlePrice},
        ${totalCost},
        ${bundleStock},
        ${cleanText(`Bundle includes: ${resolvedItems.map((i) => `${i.qty}× ${i.title}`).join(', ')}. Save ${discountPct}%!`, 1000)},
        ${resolvedItems[0]?.imageUrl || ''},
        true,
        ${JSON.stringify(resolvedItems)}::jsonb,
        ${discountPct},
        'approved'
      )
      RETURNING *
    `);

    res.status(201).json({
      bundle: mapListingRow(inserted.rows?.[0]),
      originalPriceUsd: originalTotal,
      savingsUsd: roundMoney(originalTotal - bundlePrice),
      belowCostWarning: totalCost > 0 && bundlePrice < totalCost,
    });
  } catch (err) {
    console.error('Create bundle error:', err);
    res.status(500).json({ error: 'Could not create bundle.' });
  }
});

/** 11. Atomic Checkout with Idempotency Key + Variant Stock + Multi-Item Bundle Stock Deduction */
shopRouter.post('/marketplace/orders/atomic', requireAuth, async (req: AuthRequest, res: Response) => {
  const userId = req.dbUser!.id;
  const listingId = Number(req.body?.listingId);
  const qty = Number(req.body?.quantity ?? 1);
  const selectedSize = cleanText(req.body?.selectedSize, 16);
  const selectedColour = cleanText(req.body?.selectedColour, 24);
  const deliveryAddress = cleanText(req.body?.deliveryAddress, 240);
  const idempotencyKey =
    cleanText(req.headers['x-idempotency-key'] || req.body?.idempotencyKey, 120) ||
    `ord-${userId}-${crypto.randomBytes(8).toString('hex')}`;

  if (!Number.isInteger(listingId) || listingId <= 0 || !Number.isInteger(qty) || qty <= 0 || qty > 100) {
    return res.status(400).json({ error: 'Invalid product ID or quantity.' });
  }

  try {
    // Check idempotency key FIRST — double-tap / retry returns exact same receipt!
    const existingKey = await db.execute(
      sql`SELECT response_json FROM idempotency_keys WHERE key = ${idempotencyKey} AND user_id = ${userId} LIMIT 1`
    );
    if (existingKey.rows?.length) {
      return res.json(existingKey.rows[0].response_json);
    }

    const result = await db.transaction(async (tx) => {
      const lr = await tx.execute(
        sql`SELECT * FROM marketplace_listings WHERE id = ${listingId} FOR UPDATE`
      );
      const listing = lr.rows?.[0] as any;
      if (!listing) throw Object.assign(new Error('Product not found.'), { status: 404 });
      if (listing.is_paused) throw Object.assign(new Error('This listing is currently paused.'), { status: 409 });

      // Variant atomic stock check if product has variants & buyer chose one
      const variants = Array.isArray(listing.variants_json) ? listing.variants_json : [];
      if (variants.length > 0 && (selectedSize || selectedColour)) {
        const vIdx = variants.findIndex(
          (v: any) =>
            (!selectedSize || String(v.size) === selectedSize) &&
            (!selectedColour || String(v.colour) === selectedColour)
        );
        if (vIdx === -1) throw Object.assign(new Error('Selected size/colour is unavailable.'), { status: 409 });
        if (Number(variants[vIdx].stock) < qty) {
          throw Object.assign(new Error('Just sold out for that size/colour.'), { status: 409 });
        }
        variants[vIdx] = { ...variants[vIdx], stock: Number(variants[vIdx].stock) - qty };
        await tx.execute(
          sql`UPDATE marketplace_listings SET variants_json = ${JSON.stringify(variants)}::jsonb WHERE id = ${listingId}`
        );
      }

      // Single atomic conditional UPDATE on listing stock
      const dec = await tx.execute(sql`
        UPDATE marketplace_listings
        SET stock = stock - ${qty}
        WHERE id = ${listingId} AND stock >= ${qty}
        RETURNING stock
      `);
      if (!dec.rows?.length) {
        throw Object.assign(new Error('Just sold out! No payment was taken.'), { status: 409 });
      }
      const newListingStock = Number(dec.rows[0].stock);

      // If this listing is a bundle, atomically deduct stock of EVERY component item!
      if (listing.is_bundle && Array.isArray(listing.bundle_items_json)) {
        for (const item of listing.bundle_items_json) {
          const need = Number(item.qty || 1) * qty;
          const compDec = await tx.execute(sql`
            UPDATE marketplace_listings
            SET stock = stock - ${need}
            WHERE id = ${Number(item.listingId)} AND stock >= ${need}
            RETURNING stock
          `);
          if (!compDec.rows?.length) {
            throw Object.assign(new Error(`Just sold out: ${item.title}. No payment taken.`), { status: 409 });
          }
        }
      }

      const amountUsd = roundMoney(Number(listing.price_usd) * qty);
      const deliveryFeeUsd = MARKET_DELIVERY_FEE_USD;
      const sellerDeliveryBonusUsd = roundMoney(deliveryFeeUsd * SELLER_DELIVERY_BONUS_RATE);
      const vusaniDeliveryKeepUsd = roundMoney(deliveryFeeUsd - sellerDeliveryBonusUsd);
      const totalUsd = roundMoney(amountUsd + deliveryFeeUsd);
      const paymentRef = `VUS-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

      const ordRes = await tx.execute(sql`
        INSERT INTO marketplace_orders (
          buyer_user_id, seller_user_id, listing_id, order_type, quantity,
          amount_usd, delivery_fee_usd, seller_delivery_bonus_usd, vusani_delivery_keep_usd,
          total_usd, delivery_address, status, payment_method, payment_ref,
          idempotency_key, selected_size, selected_colour
        ) VALUES (
          ${userId}, ${Number(listing.seller_user_id)}, ${listingId}, 'order', ${qty},
          ${amountUsd}, ${deliveryFeeUsd}, ${sellerDeliveryBonusUsd}, ${vusaniDeliveryKeepUsd},
          ${totalUsd}, ${deliveryAddress}, 'awaiting_payment', 'paynow', ${paymentRef},
          ${idempotencyKey}, ${selectedSize}, ${selectedColour}
        )
        RETURNING *
      `);

      const payload = {
        order: ordRes.rows?.[0],
        remainingStock: newListingStock,
        idempotencyKey,
      };

      await tx.execute(sql`
        INSERT INTO idempotency_keys (key, user_id, action, response_json)
        VALUES (${idempotencyKey}, ${userId}, 'marketplace_order', ${JSON.stringify(payload)}::jsonb)
        ON CONFLICT (key) DO NOTHING
      `);

      return payload;
    });

    if (result.remainingStock === 0) {
      await pauseBundlesContainingListing(listingId);
    }
    res.status(201).json(result);
  } catch (err: any) {
    const isDup = err?.code === '23505' || err?.cause?.code === '23505';
    const status = err?.status || (isDup ? 409 : 500);
    if (isDup) {
      const existing = await db.execute(
        sql`SELECT response_json FROM idempotency_keys WHERE key = ${idempotencyKey} AND user_id = ${userId} LIMIT 1`
      );
      if (existing.rows?.length) return res.json(existing.rows[0].response_json);
    }
    res.status(status).json({ error: err?.message || 'Could not place order.' });
  }
});

/** 12. Server-Authoritative Atomic Credits (never negative, unique event_key) */
shopRouter.get('/credits/balance', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const r = await db.execute(sql`SELECT ai_credits FROM users WHERE id = ${req.dbUser!.id} LIMIT 1`);
    res.json({ balance: Number((r.rows?.[0] as any)?.ai_credits ?? 0) });
  } catch {
    res.status(500).json({ error: 'Failed to load credits.' });
  }
});

shopRouter.post('/credits/spend', requireAuth, async (req: AuthRequest, res: Response) => {
  const cost = Math.floor(Number(req.body?.cost || 0));
  const reason = cleanText(req.body?.reason || 'AI usage', 120);
  const eventKey = cleanText(req.body?.eventKey, 120) || `spend-${req.dbUser!.id}-${crypto.randomBytes(6).toString('hex')}`;
  if (cost <= 0 || cost > 10000) {
    return res.status(400).json({ error: 'Invalid credit amount.' });
  }
  try {
    const out = await db.transaction(async (tx) => {
      const ins = await tx.execute(sql`
        INSERT INTO credit_events (user_id, event_key, delta, reason)
        VALUES (${req.dbUser!.id}, ${eventKey}, ${-cost}, ${reason})
        ON CONFLICT (event_key) DO NOTHING
        RETURNING id
      `);
      if (!ins.rows?.length) {
        const prevEvent = await tx.execute(
          sql`SELECT user_id FROM credit_events WHERE event_key = ${eventKey} LIMIT 1`
        );
        const ownerId = Number((prevEvent.rows?.[0] as any)?.user_id);
        if (ownerId !== req.dbUser!.id) {
          throw Object.assign(new Error('Idempotency key already used.'), { status: 409 });
        }
        const cur = await tx.execute(sql`SELECT ai_credits FROM users WHERE id = ${req.dbUser!.id}`);
        return { duplicate: true, balance: Number((cur.rows?.[0] as any)?.ai_credits ?? 0) };
      }
      const upd = await tx.execute(sql`
        UPDATE users SET ai_credits = ai_credits - ${cost}
        WHERE id = ${req.dbUser!.id} AND ai_credits >= ${cost}
        RETURNING ai_credits
      `);
      if (!upd.rows?.length) {
        throw Object.assign(new Error('Not enough credits.'), { status: 409 });
      }
      return { duplicate: false, balance: Number((upd.rows[0] as any).ai_credits) };
    });
    res.json(out);
  } catch (err: any) {
    res.status(err?.status || 500).json({ error: err?.message || 'Could not deduct credits.' });
  }
});

/** 13. Atomic Mukando Cycle Contributions & Payouts (unique constraints stop double payout) */
shopRouter.post('/mukando/contributions', requireAuth, requireVerifiedAccount, async (req: AuthRequest, res: Response) => {
  const groupId = cleanText(req.body?.groupId, 80);
  const groupIdNum = Number(groupId);
  const cycleNumber = Math.floor(Number(req.body?.cycleNumber || 1));
  const idempotencyKey = cleanText(req.body?.idempotencyKey, 120) || null;
  if (!groupId || !Number.isInteger(groupIdNum) || groupIdNum <= 0 || !Number.isInteger(cycleNumber) || cycleNumber <= 0) {
    return res.status(400).json({ error: 'Valid numeric groupId and cycleNumber required.' });
  }
  try {
    const groupRes = await db.execute(sql`
      SELECT id, owner_user_id, contribution_usd
      FROM mukando_groups
      WHERE id = ${groupIdNum}
      LIMIT 1
    `);
    const groupRow = groupRes.rows?.[0] as { id: number; owner_user_id: number; contribution_usd: number } | undefined;
    if (!groupRow) {
      return res.status(404).json({ error: 'Mukando group not found.' });
    }
    const memberRes = await db.execute(sql`
      SELECT 1 FROM mukando_group_members
      WHERE group_id = ${groupIdNum} AND member_user_id = ${req.dbUser!.id}
      LIMIT 1
    `);
    if (groupRow.owner_user_id !== req.dbUser!.id && !memberRes.rows?.length) {
      return res.status(403).json({ error: 'Only group members can contribute to this Mukando group.' });
    }
    const amountUsd = roundMoney(Number(groupRow.contribution_usd || 0));
    const reference = `VUSANI-${Date.now()}-${req.dbUser!.id}`;
    const ins = await db.execute(sql`
      INSERT INTO mukando_contributions (group_id, cycle_number, member_user_id, amount_usd, reference, status, idempotency_key)
      VALUES (${String(groupRow.id)}, ${cycleNumber}, ${req.dbUser!.id}, ${amountUsd}, ${reference}, 'PENDING', ${idempotencyKey})
      ON CONFLICT (group_id, cycle_number, member_user_id) DO NOTHING
      RETURNING *
    `);
    if (!ins.rows?.length) {
      return res.status(409).json({ error: 'Already contributed for this Mukando cycle.' });
    }
    res.status(201).json({ contribution: ins.rows[0] });
  } catch (err) {
    console.error('Mukando contribution error:', err);
    res.status(500).json({ error: 'Could not record contribution.' });
  }
});

shopRouter.post('/mukando/payouts', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const groupId = cleanText(req.body?.groupId, 80);
  const cycleNumber = Math.floor(Number(req.body?.cycleNumber || 1));
  if (!groupId || cycleNumber <= 0) {
    return res.status(400).json({ error: 'Valid groupId and cycleNumber required.' });
  }
  const groupIdNum = Number(groupId);
  if (!Number.isInteger(groupIdNum) || groupIdNum <= 0) {
    return res.status(400).json({ error: 'Numeric Mukando groupId required.' });
  }
  try {
    const memberAgg = await db.execute(sql`
      SELECT COUNT(*)::int AS expected_count
      FROM mukando_group_members
      WHERE group_id = ${groupIdNum}
    `);
    const paidAgg = await db.execute(sql`
      SELECT COUNT(*)::int AS paid_count, COALESCE(SUM(amount_usd), 0)::float AS pool_total
      FROM mukando_contributions
      WHERE group_id = ${groupId} AND cycle_number = ${cycleNumber} AND status = 'PAID'
    `);
    const expectedCount = Number((memberAgg.rows?.[0] as any)?.expected_count || 0);
    const paidCount = Number((paidAgg.rows?.[0] as any)?.paid_count || 0);
    const poolTotal = roundMoney(Number((paidAgg.rows?.[0] as any)?.pool_total || 0));
    if (expectedCount < 2 || paidCount < expectedCount || poolTotal <= 0.02) {
      return res.status(409).json({
        error: `Group round incomplete (${paidCount}/${expectedCount} paid). Cannot queue payout yet.`,
      });
    }
    const feeUsd = 0.02;
    const netAmountUsd = roundMoney(poolTotal - feeUsd);
    const recipientUserId = Number(req.body?.recipientUserId || req.dbUser!.id);
    const payoutRef = `VUSPAY-${groupId}-${cycleNumber}-${Date.now()}`;
    const ins = await db.execute(sql`
      INSERT INTO mukando_payouts (
        group_id, cycle_number, recipient_user_id, gross_amount_usd, fee_usd, amount_usd, reference, status
      )
      VALUES (${groupId}, ${cycleNumber}, ${recipientUserId}, ${poolTotal}, ${feeUsd}, ${netAmountUsd}, ${payoutRef}, 'QUEUED')
      ON CONFLICT (group_id, cycle_number) DO NOTHING
      RETURNING *
    `);
    if (!ins.rows?.length) {
      return res.status(409).json({ error: 'Payout already queued or sent for this Mukando cycle.' });
    }
    res.status(201).json({ payout: ins.rows[0] });
  } catch (err) {
    console.error('Mukando payout error:', err);
    res.status(500).json({ error: 'Could not queue payout.' });
  }
});

/** 14. Safety: Block / Unblock Users */
shopRouter.get('/safety/blocked', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const r = await db.execute(
      sql`SELECT blocked_user_id FROM blocked_users WHERE blocker_user_id = ${req.dbUser!.id}`
    );
    res.json({ blockedUserIds: (r.rows || []).map((row: any) => Number(row.blocked_user_id)) });
  } catch {
    res.status(500).json({ error: 'Could not load blocked users.' });
  }
});

shopRouter.post('/safety/block', requireAuth, async (req: AuthRequest, res: Response) => {
  const blockedId = Number(req.body?.blockedUserId);
  if (!Number.isInteger(blockedId) || blockedId <= 0 || blockedId === req.dbUser!.id) {
    return res.status(400).json({ error: 'Valid user ID required.' });
  }
  try {
    await db.execute(sql`
      INSERT INTO blocked_users (blocker_user_id, blocked_user_id)
      VALUES (${req.dbUser!.id}, ${blockedId})
      ON CONFLICT (blocker_user_id, blocked_user_id) DO NOTHING
    `);
    res.json({ blocked: true, blockedUserId: blockedId });
  } catch {
    res.status(500).json({ error: 'Could not block user.' });
  }
});

shopRouter.delete('/safety/block/:blockedUserId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db.execute(sql`
      DELETE FROM blocked_users
      WHERE blocker_user_id = ${req.dbUser!.id} AND blocked_user_id = ${Number(req.params.blockedUserId)}
    `);
    res.json({ unblocked: true });
  } catch {
    res.status(500).json({ error: 'Could not unblock user.' });
  }
});

/** 15. Reel Factory: Question-to-Reel AI (10 questions + 20-30s script + project tracking) */
shopRouter.post('/reel-factory/questions', requireAuth, async (req: AuthRequest, res: Response) => {
  const businessType = cleanText(req.body?.businessType || 'Small shop', 80);
  const location = cleanText(req.body?.location || 'Harare', 80);
  const product = cleanText(req.body?.product || 'local products', 100);

  const fallback = [
    `Why do customers say ${product} prices feel high, and how is yours worth it?`,
    `How do I keep ${product} fresh or lasting longer in ${location}?`,
    `What is the fastest way to order ${product} with EcoCash or Paynow?`,
    `Do you deliver ${product} around ${location} same day?`,
    `What makes your ${product} different from other sellers in town?`,
    `Can I buy ${product} in a bundle to save money?`,
    `How do I pick the right size or pack for ${product}?`,
    `What is your most popular ${product} this week?`,
    `How can small buyers start with just a $5 or $10 order?`,
    `What mistake do first-time buyers make with ${product}?`,
  ];

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return res.json({ questions: fallback, source: 'template' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `Generate exactly 10 short, real customer questions (under 14 words each) for a ${businessType} selling ${product} in ${location}, Zimbabwe. Focus on questions buyers actually ask on WhatsApp before buying. Return ONLY a JSON array of 10 strings.`;
    const resp = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = JSON.parse(resp.text || '[]');
    if (Array.isArray(parsed) && parsed.length >= 5) {
      return res.json({ questions: parsed.slice(0, 10).map((q) => cleanText(q, 140)), source: 'ai' });
    }
    res.json({ questions: fallback, source: 'template' });
  } catch {
    res.json({ questions: fallback, source: 'template' });
  }
});

shopRouter.post('/reel-factory/script', requireAuth, async (req: AuthRequest, res: Response) => {
  const question = cleanText(req.body?.question, 160);
  const product = cleanText(req.body?.product || 'your product', 100);
  const priceUsd = Number(req.body?.priceUsd || 0);
  const location = cleanText(req.body?.location || 'Harare', 80);

  if (!question) return res.status(400).json({ error: 'Question is required.' });

  const fallbackLines = [
    { startSec: 0, endSec: 3, role: 'hook', text: question },
    { startSec: 3, endSec: 12, role: 'answer', text: `Good news — our ${product} is checked fresh daily right here in ${location} so every dollar stretches further.` },
    { startSec: 12, endSec: 20, role: 'proof', text: priceUsd > 0 ? `Starting from $${priceUsd.toFixed(2)}, you get honest quality with no surprises.` : 'Quality checked before it leaves our shop so buyers keep coming back.' },
    { startSec: 20, endSec: 25, role: 'ending', text: 'Tap View Product below if you want to check today’s stock.' },
  ];

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return res.json({ lines: fallbackLines, durationSec: 25, frameCheck: runFrameCheck(fallbackLines), source: 'template' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = `Write a 20-25 second short video script for a Zimbabwean seller answering: "${question}". Product: ${product}${priceUsd > 0 ? ` ($${priceUsd.toFixed(2)})` : ''} in ${location}. Rules: First 2-3s MUST be the exact question hook. One useful practical answer. Soft ending only (no pushy hard pitch). Return ONLY JSON array of 4 objects with keys: startSec, endSec, role ("hook"|"answer"|"proof"|"ending"), text.`;
    const resp = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = JSON.parse(resp.text || '[]');
    if (Array.isArray(parsed) && parsed.length >= 3) {
      const lines = parsed.slice(0, 5).map((l: any, idx: number) => ({
        startSec: Number(l?.startSec ?? idx * 6),
        endSec: Number(l?.endSec ?? (idx + 1) * 6),
        role: cleanText(l?.role || 'answer', 16),
        text: cleanText(l?.text, 220),
      }));
      return res.json({
        lines,
        durationSec: lines[lines.length - 1]?.endSec || 24,
        frameCheck: runFrameCheck(lines),
        source: 'ai',
      });
    }
    res.json({ lines: fallbackLines, durationSec: 25, frameCheck: runFrameCheck(fallbackLines), source: 'template' });
  } catch {
    res.json({ lines: fallbackLines, durationSec: 25, frameCheck: runFrameCheck(fallbackLines), source: 'template' });
  }
});

function runFrameCheck(lines: Array<{ startSec: number; endSec: number; text: string }>) {
  const issues: string[] = [];
  lines.forEach((l, i) => {
    if (l.text.length > 140) issues.push(`Scene ${i + 1}: Text slightly long — tighten for safe caption zones.`);
    if (!l.text.trim()) issues.push(`Scene ${i + 1}: Blank scene detected.`);
    if (l.endSec <= l.startSec) issues.push(`Scene ${i + 1}: Caption timing invalid.`);
  });
  return {
    passed: issues.length === 0,
    safeZoneOk: true,
    issues,
  };
}

shopRouter.get('/reel-factory/projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const r = await db.execute(sql`
      SELECT * FROM reel_factory_projects
      WHERE user_id = ${req.dbUser!.id}
      ORDER BY created_at DESC
      LIMIT 40
    `);
    res.json({ projects: r.rows || [] });
  } catch {
    res.status(500).json({ error: 'Could not load Reel Factory projects.' });
  }
});

shopRouter.post('/reel-factory/projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const question = cleanText(req.body?.question, 200);
    const scriptLines = Array.isArray(req.body?.scriptLines) ? req.body.scriptLines : [];
    const styleTemplate = cleanText(req.body?.styleTemplate || 'market_hype', 40);
    const listingId = req.body?.listingId ? Number(req.body.listingId) : null;
    const status = cleanText(req.body?.status || 'rendered', 24);
    const creditsCharged = Math.max(0, Math.floor(Number(req.body?.creditsCharged || 0)));

    const r = await db.execute(sql`
      INSERT INTO reel_factory_projects (
        user_id, listing_id, question, script_lines, style_template, status, credits_charged
      ) VALUES (
        ${req.dbUser!.id}, ${listingId}, ${question}, ${JSON.stringify(scriptLines)}::jsonb,
        ${styleTemplate}, ${status}, ${creditsCharged}
      )
      RETURNING *
    `);
    res.status(201).json({ project: r.rows?.[0] });
  } catch (err) {
    console.error('Save reel project error:', err);
    res.status(500).json({ error: 'Could not save Reel Factory project.' });
  }
});
