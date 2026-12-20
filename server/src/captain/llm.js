import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { GoogleGenAI, createPartFromFunctionResponse } from '@google/genai';
import { z } from 'zod';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { loadPricingConfigForCampus, resolveAndValidateCartItems } from '../services/orderService.js';
import { quote } from '../services/pricingService.js';
import { haversine } from '../utils/geo.js';
import { CAPTAIN_TOOL_SCHEMAS, createCaptainToolRunner, MAX_CAPTAIN_TOOL_CALLS } from './tools.js';

export const CAPTAIN_TIMEOUT_MS = 20_000;

export const captainComboSchema = z.object({
  title: z.string().min(1),
  restaurants: z
    .array(
      z.object({
        id: z.coerce.number().int().positive(),
        name: z.string().min(1),
      })
    )
    .min(1)
    .max(3),
  items: z
    .array(
      z.object({
        restaurantId: z.coerce.number().int().positive(),
        itemId: z.coerce.number().int().positive(),
        name: z.string().min(1),
        price: z.coerce.number().nonnegative(),
        qty: z.coerce.number().int().min(1).max(20),
      })
    )
    .min(1),
  total: z.coerce.number().nonnegative(),
  fitsBudget: z.boolean(),
  mode: z.enum(['window', 'combo_run']),
});

export const captainOutputSchema = z.object({
  message: z.string().min(1),
  combos: z.array(captainComboSchema).max(3),
});

export function buildCaptainSystemPrompt({ campusName, language = 'en' }) {
  const langLabel = language === 'ta' ? 'Tamil' : 'English';
  return (
    `You are the Window Captain for ${campusName}. ` +
    `Build up to 3 combo options from APPROVED restaurants only, max 3 restaurants each, all within 1.5 km, ` +
    `total including fees within the student's budget. Prefer in-window delivery. ` +
    `Reply in the student's language (Tamil or English; student preference is ${langLabel}, or match Tamil/Tanglish if the user writes in Tamil). ` +
    `Return final answer ONLY as JSON: { message, combos:[{ title, restaurants:[{id,name}], items:[{restaurantId,itemId,name,price,qty}], total, fitsBudget, mode }] }.`
  );
}

export function extractJsonPayload(rawText) {
  const text = String(rawText || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const sliced = firstBrace >= 0 && lastBrace > firstBrace
    ? candidate.slice(firstBrace, lastBrace + 1)
    : candidate;

  return JSON.parse(sliced);
}

function parseAndValidateCaptainJson(rawText) {
  const parsed = extractJsonPayload(rawText);
  return captainOutputSchema.parse(parsed);
}

/**
 * Re-validates LLM-generated combos against MySQL prices, campus approval, and 1.5 km rule
 * so fees, totals, and fitsBudget are always authoritative.
 */
async function sanitizeAndVerifyCombos(campusId, parsedOutput, budget) {
  const verifiedCombos = [];
  const config = await loadPricingConfigForCampus(campusId);

  for (const combo of parsedOutput.combos || []) {
    try {
      const { resolvedItems, restaurants } = await resolveAndValidateCartItems(campusId, combo.items);
      const q = quote({
        items: resolvedItems,
        mode: combo.mode,
        restaurants,
        config,
      });

      let distanceOk = true;
      for (let i = 0; i < restaurants.length; i++) {
        for (let j = i + 1; j < restaurants.length; j++) {
          if (haversine(restaurants[i].lat, restaurants[i].lng, restaurants[j].lat, restaurants[j].lng) > 1.5) {
            distanceOk = false;
          }
        }
      }
      if (!distanceOk) continue;

      const fitsBudget = budget ? Boolean(q.eligible && q.total <= budget) : Boolean(combo.fitsBudget);
      verifiedCombos.push({
        title: combo.title,
        restaurants: restaurants.map((r) => ({ id: r.id, name: r.name })),
        items: resolvedItems.map((it) => ({
          restaurantId: it.restaurantId,
          itemId: it.itemId,
          name: it.name,
          price: it.price,
          qty: it.qty,
        })),
        total: q.total,
        fitsBudget,
        mode: combo.mode,
      });
    } catch {
      // Skip invalid/unapproved restaurant hallucination safely
    }
  }

  return captainOutputSchema.parse({
    message: parsedOutput.message,
    combos: verifiedCombos.slice(0, 3),
  });
}

// ---------- Fallback Request Parsers ----------

export function parseBudgetFromMessage(message) {
  const text = String(message || '');
  const patterns = [
    /(?:rs\.?|inr|₹)\s*(\d{2,4})/i,
    /(?:under|below|within|max|budget)\s*(?:rs\.?|inr|₹)?\s*(\d{2,4})/i,
    /(\d{2,4})\s*(?:rs|inr|rupees?|la|ku|budget)\b/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && Number(m[1]) > 0) return Number(m[1]);
  }
  return null;
}

function detectLanguage(message, userLanguage = 'en') {
  const text = String(message || '');
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/\b(la|nalla|saapadu|sapadu|venum|kudunga|pannunga|irukka|evlo|kedaikuma|thaa|vaanga|saapda|romba|illa|seri)\b/i.test(text)) {
    return 'ta';
  }
  return userLanguage === 'ta' ? 'ta' : 'en';
}

function parseDietPreference(message) {
  const text = String(message || '').toLowerCase();
  const wantsNonVeg = /\b(non[- ]?veg|chicken|mutton|egg|kalaki|fish)\b/i.test(text);
  const mentionsVeg = /\b(veg|vegetarian|saivam|paneer|mushroom|gobi|idli|dosa|pongal|curd)\b/i.test(text);
  return {
    vegOnly: !wantsNonVeg && /\b(veg|pure veg|vegetarian|saivam)\b/i.test(text),
    preferNonVeg: wantsNonVeg,
    mentionsVeg,
  };
}

function tokenizeIntentTerms(message) {
  const raw = String(message || '').toLowerCase();
  const splitClauses = raw
    .split(/[+,&/|]|\band\b|\bwith\b/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const keywordSynonyms = {
    biryani: ['biryani', 'kuska'],
    juice: ['juice', 'milkshake', 'shake', 'rose milk', 'sarbath', 'lassi', 'jigarthanda', 'soda', 'coffee', 'badam milk'],
    parotta: ['parotta', 'kothu', 'salna'],
    dosa: ['dosa', 'roast', 'idli', 'pongal', 'tiffin', 'vada', 'chapathi', 'uttapam'],
    tiffin: ['idli', 'dosa', 'pongal', 'vada', 'tiffin', 'poori'],
    chinese: ['noodles', 'fried rice', 'manchurian', 'chilli', 'spring rolls', 'soup'],
    noodles: ['noodles', 'hakka'],
    rice: ['fried rice', 'curd rice', 'sambar sadam', 'pulao', 'biryani'],
    dessert: ['ice cream', 'sundae', 'brownie', 'halwa', 'jamun', 'cake', 'jigarthanda', 'falooda', 'payasam', 'sweet'],
    snack: ['sandwich', 'fruit', 'puff', 'vada', 'kalaki', 'roll', 'gobi'],
    coffee: ['coffee', 'milk', 'shake', 'juice'],
    drink: ['juice', 'shake', 'rose milk', 'sarbath', 'lassi', 'soda', 'coffee'],
    filling: ['biryani', 'parotta', 'kothu', 'fried rice', 'noodles', 'mini tiffin', 'pulao', 'dosa'],
    dinner: ['biryani', 'parotta', 'dosa', 'fried rice', 'noodles', 'tiffin', 'chapathi', 'pulao'],
    saapadu: ['biryani', 'parotta', 'dosa', 'rice', 'tiffin', 'meals', 'idli'],
  };

  const broadCategories = new Set(['filling', 'dinner', 'saapadu', 'rice', 'drink', 'coffee', 'snack']);
  const slots = [];
  for (const clause of splitClauses) {
    const matched = [];
    for (const [key, syns] of Object.entries(keywordSynonyms)) {
      const directMatch = clause.includes(key);
      const aliasMatch = !broadCategories.has(key) && syns.some((s) => clause.includes(s));
      if (directMatch || aliasMatch) {
        matched.push(...syns);
      }
    }
    if (matched.length > 0) {
      slots.push(Array.from(new Set(matched)));
    }
  }

  return {
    slots,
    allTerms: Array.from(new Set(slots.flat())),
    forTwo: /\b(for\s*2|two\s*people|2\s*persons|rendu\s*per)\b/i.test(raw),
  };
}

function scoreRestaurantForTerms(restaurant, terms, preferNonVeg) {
  const hay = `${restaurant.name} ${restaurant.cuisine}`.toLowerCase();
  let score = 0;
  for (const t of terms) {
    if (hay.includes(t)) score += 3;
  }
  if (preferNonVeg && !restaurant.vegOnly) score += 2;
  if (restaurant.clusterId === 'cluster-1') score += 0.5; // slightly closer to gate
  return score;
}

function itemMatchesAnyTerm(item, terms) {
  if (!terms || terms.length === 0) return true;
  const hay = `${item.name} ${item.category}`.toLowerCase();
  return terms.some((t) => hay.includes(t));
}

/**
 * Deterministic rule-based Captain fallback when LLM_API_KEY is absent.
 * Uses the real Captain tools (respecting the 6-call limit) so results match live DB/MCP state.
 */
async function runDeterministicCaptain({ campusId, campusName, message, userLanguage, runner }) {
  const parsedBudget = parseBudgetFromMessage(message);
  const budget = parsedBudget ?? 200;
  const lang = detectLanguage(message, userLanguage);
  const { vegOnly, preferNonVeg } = parseDietPreference(message);
  const { slots, allTerms, forTwo } = tokenizeIntentTerms(message);

  // Tool Call 1: get_window
  const windowSummary = await runner.executeTool('get_window', { campus_id: campusId });
  const isWindowOpen = Boolean(windowSummary?.window && !windowSummary.countdown?.isCutoffPassed);
  const preferredMode = isWindowOpen ? 'window' : 'combo_run';

  // Tool Call 2: search_restaurants (approved only)
  const searchRes = await runner.executeTool('search_restaurants', {
    query: '',
    veg_only: vegOnly,
  });
  const approvedRestaurants = searchRes.restaurants || [];
  const config = await loadPricingConfigForCampus(campusId);

  // Check if student named unapproved / closed / far-apart restaurants
  const [allDbRestaurants] = await pool.query(
    `SELECT r.id, r.name, r.cuisine, r.veg_only, r.lat, r.lng, cr.approved
     FROM restaurants r
     LEFT JOIN campus_restaurants cr ON cr.restaurant_id = r.id AND cr.campus_id = ?
     ORDER BY r.id ASC`,
    [campusId]
  );

  const genericWords = new Set([
    'sathy', 'fresh', 'corner', 'tamil', 'express', 'famous', 'biryani', 'juice',
    'parotta', 'tiffin', 'dragon', 'sweets', 'grill', 'snacks', 'cream', 'scoop',
    'chinese', 'food', 'fast', 'south', 'indian', 'butter', 'cake', 'cafe',
  ]);
  const lowerMsg = String(message || '').toLowerCase();
  const namedDbRestaurants = allDbRestaurants.filter((r) => {
    const words = r.name
      .toLowerCase()
      .split(/[\s&]+/)
      .filter((w) => w.length >= 3 && !genericWords.has(w));
    return words.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(lowerMsg));
  });

  const unavailableNamed = namedDbRestaurants.filter(
    (r) => !r.approved || !approvedRestaurants.some((ar) => ar.id === Number(r.id))
  );

  let distanceConflictNote = '';
  let preferredClusterId = null;

  if (namedDbRestaurants.length >= 2) {
    const firstTwoIds = namedDbRestaurants.slice(0, 2).map((r) => Number(r.id));
    const distRes = await runner.executeTool('check_combo_distance', { restaurant_ids: firstTwoIds });
    if (distRes && distRes.withinLimit === false) {
      const anchor = approvedRestaurants.find((r) => r.id === firstTwoIds[0]) || approvedRestaurants[0];
      preferredClusterId = anchor?.clusterId || null;
      distanceConflictNote =
        lang === 'ta'
          ? `${namedDbRestaurants[0].name} மற்றும் ${namedDbRestaurants[1].name} இடையே 1.5 km-க்கு மேல் தூரம் உள்ளது. அதற்கு பதில் பக்கத்து ஹோட்டல் காம்போ தருகிறேன்: `
          : `${namedDbRestaurants[0].name} and ${namedDbRestaurants[1].name} are over 1.5 km apart, so I paired nearby approved kitchens within 1.5 km instead. `;
    }
  } else if (unavailableNamed.length > 0) {
    distanceConflictNote =
      lang === 'ta'
        ? `${unavailableNamed[0].name} தற்போது இந்த கேட் விண்டோவில் இல்லை. அதற்கு பதிலாக பக்கத்து அங்கீகரிக்கப்பட்ட ஹோட்டல்களில் இருந்து தேர்வு செய்துள்ளேன்: `
        : `${unavailableNamed[0].name} is currently closed or not approved for this gate window, so I picked nearby approved alternatives instead. `;
  }

  // Group approved restaurants into spatial clusters (<= 1.5 km within cluster)
  const clusterGroups = new Map();
  for (const r of approvedRestaurants) {
    const list = clusterGroups.get(r.clusterId) || [];
    list.push(r);
    clusterGroups.set(r.clusterId, list);
  }

  // Pick best cluster (must have >= 2 restaurants when possible, best keyword coverage)
  const clusterCandidates = Array.from(clusterGroups.entries()).map(([clusterId, list]) => {
    const sorted = [...list].sort(
      (a, b) => scoreRestaurantForTerms(b, allTerms, preferNonVeg) - scoreRestaurantForTerms(a, allTerms, preferNonVeg)
    );
    const topScore = sorted.slice(0, 3).reduce((sum, r) => sum + scoreRestaurantForTerms(r, allTerms, preferNonVeg), 0);
    return { clusterId, list: sorted, score: topScore + (clusterId === preferredClusterId ? 50 : 0) };
  });
  clusterCandidates.sort((a, b) => b.score - a.score);

  const chosenCluster = clusterCandidates[0]?.list || approvedRestaurants;

  // Choose 2 (or 3 if budget of tool calls allows) distinct restaurants covering slots
  let targetRestaurants = [];
  if (slots.length >= 2) {
    const rSlot1 = [...chosenCluster].sort(
      (a, b) => scoreRestaurantForTerms(b, slots[0], preferNonVeg) - scoreRestaurantForTerms(a, slots[0], preferNonVeg)
    )[0];
    const rSlot2 = [...chosenCluster]
      .filter((r) => r.id !== rSlot1?.id)
      .sort((a, b) => scoreRestaurantForTerms(b, slots[1], false) - scoreRestaurantForTerms(a, slots[1], false))[0];
    if (rSlot1) targetRestaurants.push(rSlot1);
    if (rSlot2) targetRestaurants.push(rSlot2);
  } else {
    targetRestaurants = chosenCluster.slice(0, 3);
  }

  if (targetRestaurants.length < 2 && chosenCluster.length >= 2) {
    for (const r of chosenCluster) {
      if (!targetRestaurants.some((tr) => tr.id === r.id)) {
        targetRestaurants.push(r);
        if (targetRestaurants.length >= 2) break;
      }
    }
  }

  // Fetch menus for up to 2 or 3 selected restaurants (staying within 6 total calls!)
  const maxMenuCalls = Math.min(targetRestaurants.length, Math.max(1, MAX_CAPTAIN_TOOL_CALLS - runner.getCallCount() - 2));
  const restaurantsToFetch = targetRestaurants.slice(0, Math.max(2, maxMenuCalls));
  const menuByRestId = new Map();

  for (const rest of restaurantsToFetch) {
    if (runner.getCallCount() >= MAX_CAPTAIN_TOOL_CALLS - 1) break;
    const menuData = await runner.executeTool('get_menu', { restaurant_id: rest.id });
    if (menuData?.items) {
      menuByRestId.set(rest.id, { restaurant: rest, items: menuData.items });
    }
  }

  // Verify distance via tool if call budget remains and >= 2 restaurants
  if (restaurantsToFetch.length >= 2 && runner.getCallCount() < MAX_CAPTAIN_TOOL_CALLS - 1) {
    await runner.executeTool('check_combo_distance', {
      restaurant_ids: restaurantsToFetch.map((r) => r.id),
    });
  }

  // Build candidate 2-restaurant combinations from fetched menus
  const fetchedEntries = Array.from(menuByRestId.values());
  const rawCombos = [];

  function filterItems(list, slotTerms, forceVeg) {
    let poolItems = list.filter((it) => (!forceVeg || it.isVeg));
    if (slotTerms && slotTerms.length > 0) {
      const narrowed = poolItems.filter((it) => itemMatchesAnyTerm(it, slotTerms));
      if (narrowed.length > 0) poolItems = narrowed;
    }
    return [...poolItems].sort((a, b) => {
      if (preferNonVeg && a.isVeg !== b.isVeg) return a.isVeg ? 1 : -1;
      return a.price - b.price;
    });
  }

  if (fetchedEntries.length >= 2) {
    const entryPairs = [];
    for (let i = 0; i < fetchedEntries.length; i++) {
      for (let j = i + 1; j < fetchedEntries.length; j++) {
        entryPairs.push([fetchedEntries[i], fetchedEntries[j]]);
      }
    }

    for (const [entryA, entryB] of entryPairs) {
      const itemsA = filterItems(entryA.items, slots[0] || allTerms, vegOnly).slice(0, 6);
      const itemsB = filterItems(entryB.items, slots[1] || (slots.length === 1 ? [] : allTerms), vegOnly).slice(0, 6);

      for (const a of itemsA) {
        for (const b of itemsB) {
          const mainQty = forTwo && slots.length <= 1 ? 2 : 1;
          const items = [
            {
              restaurantId: entryA.restaurant.id,
              itemId: a.id,
              name: a.name,
              price: a.price,
              qty: mainQty,
            },
            {
              restaurantId: entryB.restaurant.id,
              itemId: b.id,
              name: b.name,
              price: b.price,
              qty: mainQty > 1 ? 1 : 1,
            },
          ];
          const q = quote({
            items,
            mode: preferredMode,
            restaurants: [entryA.restaurant, entryB.restaurant],
            config,
          });
          const hasNonVeg = !a.isVeg || !b.isVeg;
          rawCombos.push({
            title: `${a.name} + ${b.name}`,
            restaurants: [
              { id: entryA.restaurant.id, name: entryA.restaurant.name },
              { id: entryB.restaurant.id, name: entryB.restaurant.name },
            ],
            items,
            total: q.total,
            fitsBudget: q.total <= budget,
            mode: preferredMode,
            _score:
              (q.total <= budget ? 120 : -Math.abs(q.total - budget)) +
              (preferNonVeg && hasNonVeg ? 25 : 0) +
              (forTwo ? Math.min(q.subtotal, budget - 10) * 0.1 : 0) -
              Math.abs(budget * 0.85 - q.total) * 0.25,
          });
        }
      }
    }
  }

  // For single-slot/tight-budget requests (like "Rs 120 non-veg filling"), also include single-kitchen mains as backups
  if (slots.length < 2) {
    for (const entry of fetchedEntries) {
      const singles = filterItems(entry.items, allTerms, vegOnly).slice(0, 4);
      for (const it of singles) {
        if (preferNonVeg && it.isVeg) continue;
        const items = [{ restaurantId: entry.restaurant.id, itemId: it.id, name: it.name, price: it.price, qty: 1 }];
        const q = quote({
          items,
          mode: preferredMode,
          restaurants: [entry.restaurant],
          config,
        });
        rawCombos.push({
          title: it.name,
          restaurants: [{ id: entry.restaurant.id, name: entry.restaurant.name }],
          items,
          total: q.total,
          fitsBudget: q.total <= budget,
          mode: preferredMode,
          _score: (q.total <= budget ? 95 : -Math.abs(q.total - budget)) - Math.abs(budget * 0.85 - q.total) * 0.25,
        });
      }
    }
  }

  if (fetchedEntries.length === 1 && slots.length >= 2) {
    const entry = fetchedEntries[0];
    const items = filterItems(entry.items, allTerms, vegOnly).slice(0, 5);
    for (const it of items) {
      const q = quote({
        items: [{ restaurantId: entry.restaurant.id, itemId: it.id, qty: 1, price: it.price }],
        mode: preferredMode,
        restaurants: [entry.restaurant],
        config,
      });
      rawCombos.push({
        title: it.name,
        restaurants: [{ id: entry.restaurant.id, name: entry.restaurant.name }],
        items: [{ restaurantId: entry.restaurant.id, itemId: it.id, name: it.name, price: it.price, qty: 1 }],
        total: q.total,
        fitsBudget: q.total <= budget,
        mode: preferredMode,
        _score: q.total <= budget ? 100 - q.total * 0.1 : -q.total,
      });
    }
  }

  // Deduplicate combos by item-pair signature and ensure diverse item selection
  rawCombos.sort((a, b) => b._score - a._score);
  const picked = [];
  const usedSignatures = new Set();
  const usedFirstItem = new Set();

  for (const cand of rawCombos) {
    const sig = cand.items.map((i) => `${i.restaurantId}:${i.itemId}`).sort().join('|');
    if (usedSignatures.has(sig)) continue;
    const primaryKey = `${cand.items[0].restaurantId}:${cand.items[0].itemId}`;
    if (picked.length < 3 && (!usedFirstItem.has(primaryKey) || rawCombos.length <= 4)) {
      usedSignatures.add(sig);
      usedFirstItem.add(primaryKey);
      picked.push(cand);
    }
    if (picked.length >= 3) break;
  }

  // Fill up to 3 if unique-first pass yielded fewer
  if (picked.length < 3) {
    for (const cand of rawCombos) {
      const sig = cand.items.map((i) => `${i.restaurantId}:${i.itemId}`).sort().join('|');
      if (usedSignatures.has(sig)) continue;
      usedSignatures.add(sig);
      picked.push(cand);
      if (picked.length >= 3) break;
    }
  }

  // Tool Call (last available): authoritative budget_fit check on top pick
  if (picked[0] && runner.getCallCount() < MAX_CAPTAIN_TOOL_CALLS) {
    const fitRes = await runner.executeTool('budget_fit', {
      items: picked[0].items.map((i) => ({ restaurantId: i.restaurantId, itemId: i.itemId, qty: i.qty })),
      budget,
      mode: picked[0].mode,
    });
    if (fitRes && !fitRes.error) {
      picked[0].total = fitRes.total;
      picked[0].fitsBudget = Boolean(fitRes.fits);
    }
  }

  const cleanCombos = picked.map(({ _score, ...rest }) => rest);
  const anyFits = cleanCombos.some((c) => c.fitsBudget);

  let replyMessage;
  if (cleanCombos.length === 0) {
    replyMessage =
      lang === 'ta'
        ? `${campusName} கேட் விண்டோவில் தற்போது உங்கள் தேவைக்கேற்ற காம்போ கிடைக்கவில்லை.`
        : `Could not find matching approved items at ${campusName} right now.`;
  } else if (!anyFits) {
    const cheapest = [...cleanCombos].sort((a, b) => a.total - b.total)[0];
    const diff = Math.round(cheapest.total - budget);
    replyMessage =
      distanceConflictNote +
      (lang === 'ta'
        ? `உங்கள் Rs ${budget} பட்ஜெட்டுக்குள் (பிளாட்ஃபார்ம் கட்டணம் சேர்த்து) முழு காம்போ கிடைக்கவில்லை. மிகக் குறைந்த விலை காம்போ Rs ${cheapest.total} (Rs ${diff} அதிகம்) — கீழே பார்க்கவும்:`
        : `Honest check: even the lightest 2-kitchen Campus Gate option totals Rs ${cheapest.total} (Rs ${diff} over your Rs ${budget} budget after fees). Here are the cheapest picks:`);
  } else {
    const fittingCount = cleanCombos.filter((c) => c.fitsBudget).length;
    replyMessage =
      distanceConflictNote +
      (lang === 'ta'
        ? `${campusName} கேட் விண்டோவில் Rs ${budget}-க்குள் 1.5 km சுற்றளவில் ${fittingCount} சூப்பர் காம்போ தயார்!`
        : `Built ${fittingCount} approved 2-kitchen combo${fittingCount > 1 ? 's' : ''} within Rs ${budget} (all <= 1.5 km, Rs 0 window delivery at ${campusName}).`);
  }

  return captainOutputSchema.parse({
    message: replyMessage,
    combos: cleanCombos,
  });
}

// ---------- Provider Adapters with Tool-Calling Loop ----------

async function callAnthropicCaptain({ apiKey, systemPrompt, history, message, runner }) {
  const client = new Anthropic({ apiKey });
  const model = process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-latest';
  const tools = CAPTAIN_TOOL_SCHEMAS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }));

  const messages = [
    ...history.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: message },
  ];

  let validationRetries = 0;

  for (let step = 0; step < 8; step++) {
    const resp = await client.messages.create({
      model,
      max_tokens: 1200,
      system: systemPrompt,
      tools,
      messages,
    });

    const toolUses = (resp.content || []).filter((b) => b.type === 'tool_use');
    if (toolUses.length > 0 && runner.getCallCount() < MAX_CAPTAIN_TOOL_CALLS) {
      messages.push({ role: 'assistant', content: resp.content });
      const toolResults = [];
      for (const tu of toolUses) {
        const result = await runner.executeTool(tu.name, tu.input || {});
        toolResults.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: JSON.stringify(result),
        });
      }
      messages.push({ role: 'user', content: toolResults });
      continue;
    }

    const text = (resp.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');

    try {
      return parseAndValidateCaptainJson(text);
    } catch (err) {
      if (validationRetries < 1) {
        validationRetries += 1;
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content: `Invalid JSON (${err.message}). Return ONLY raw JSON matching { message, combos:[{ title, restaurants:[{id,name}], items:[{restaurantId,itemId,name,price,qty}], total, fitsBudget, mode }] }.`,
        });
        continue;
      }
      throw err;
    }
  }

  throw new Error('Captain exceeded tool loop steps without valid JSON');
}

async function callOpenAiCaptain({ apiKey, systemPrompt, history, message, runner }) {
  const client = new OpenAI({ apiKey });
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const tools = CAPTAIN_TOOL_SCHEMAS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: message },
  ];

  let validationRetries = 0;

  for (let step = 0; step < 8; step++) {
    const resp = await client.chat.completions.create({
      model,
      messages,
      tools,
      temperature: 0.2,
    });

    const msg = resp.choices?.[0]?.message;
    if (!msg) throw new Error('Empty OpenAI response');

    if (msg.tool_calls && msg.tool_calls.length > 0 && runner.getCallCount() < MAX_CAPTAIN_TOOL_CALLS) {
      messages.push(msg);
      for (const tc of msg.tool_calls) {
        const parsedArgs = JSON.parse(tc.function.arguments || '{}');
        const result = await runner.executeTool(tc.function.name, parsedArgs);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
      continue;
    }

    try {
      return parseAndValidateCaptainJson(msg.content || '');
    } catch (err) {
      if (validationRetries < 1) {
        validationRetries += 1;
        messages.push({ role: 'assistant', content: msg.content || '' });
        messages.push({
          role: 'user',
          content: `Invalid JSON (${err.message}). Return ONLY valid JSON with { message, combos }.`,
        });
        continue;
      }
      throw err;
    }
  }

  throw new Error('OpenAI Captain did not return valid JSON');
}

async function callGeminiCaptain({ apiKey, systemPrompt, history, message, runner }) {
  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  const tools = [
    {
      functionDeclarations: CAPTAIN_TOOL_SCHEMAS.map((t) => ({
        name: t.name,
        description: t.description,
        parametersJsonSchema: t.parameters,
      })),
    },
  ];

  const contents = [
    ...history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: message }] },
  ];

  let validationRetries = 0;

  for (let step = 0; step < 8; step++) {
    const resp = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: systemPrompt,
        tools,
        temperature: 0.2,
      },
    });

    const fcs = resp.functionCalls;
    if (fcs && fcs.length > 0 && runner.getCallCount() < MAX_CAPTAIN_TOOL_CALLS) {
      const modelContent = resp.candidates?.[0]?.content;
      if (modelContent) contents.push(modelContent);

      const responseParts = [];
      for (const fc of fcs) {
        const result = await runner.executeTool(fc.name, fc.args || {});
        responseParts.push(createPartFromFunctionResponse(fc.id || fc.name, fc.name, { result }));
      }
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    const text = resp.text || '';
    try {
      return parseAndValidateCaptainJson(text);
    } catch (err) {
      if (validationRetries < 1) {
        validationRetries += 1;
        contents.push({ role: 'model', parts: [{ text }] });
        contents.push({
          role: 'user',
          parts: [
            {
              text: `Invalid JSON (${err.message}). Return ONLY raw JSON matching { message, combos:[{ title, restaurants:[{id,name}], items:[{restaurantId,itemId,name,price,qty}], total, fitsBudget, mode }] }.`,
            },
          ],
        });
        continue;
      }
      throw err;
    }
  }

  throw new Error('Gemini Captain did not return valid JSON');
}

function withTimeout(promise, ms, controller) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort();
      const err = new Error(`Captain timed out after ${ms} ms`);
      err.statusCode = 504;
      err.code = 'CAPTAIN_TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/**
 * Provider-agnostic AI Window Captain entry point.
 */
export async function runCaptainChat({
  campusId,
  campusName = 'BIT Sathy',
  userLanguage = 'en',
  message,
  history = [],
  providerOverride,
  apiKeyOverride,
  timeoutMs = CAPTAIN_TIMEOUT_MS,
}) {
  const provider = String(providerOverride ?? env.llmProvider ?? 'none').toLowerCase().trim();
  const apiKey = String(apiKeyOverride ?? env.llmApiKey ?? '').trim();
  const controller = new AbortController();
  const runner = createCaptainToolRunner({
    campusId,
    maxCalls: MAX_CAPTAIN_TOOL_CALLS,
    signal: controller.signal,
  });
  const systemPrompt = buildCaptainSystemPrompt({ campusName, language: userLanguage });

  const execute = async () => {
    if (!apiKey || provider === 'none' || !['anthropic', 'openai', 'gemini'].includes(provider)) {
      const result = await runDeterministicCaptain({
        campusId,
        campusName,
        message,
        userLanguage,
        runner,
      });
      return {
        ...result,
        provider: 'fallback',
        toolCalls: runner.getCallCount(),
        demoData: runner.hasDemoData(),
      };
    }

    let rawParsed;
    if (provider === 'anthropic') {
      rawParsed = await callAnthropicCaptain({ apiKey, systemPrompt, history, message, runner });
    } else if (provider === 'openai') {
      rawParsed = await callOpenAiCaptain({ apiKey, systemPrompt, history, message, runner });
    } else {
      rawParsed = await callGeminiCaptain({ apiKey, systemPrompt, history, message, runner });
    }

    const budget = parseBudgetFromMessage(message);
    const verified = await sanitizeAndVerifyCombos(campusId, rawParsed, budget);
    return {
      ...verified,
      provider,
      toolCalls: runner.getCallCount(),
      demoData: runner.hasDemoData(),
    };
  };

  return withTimeout(execute(), timeoutMs, controller);
}
