import type { AgentTool } from "@/lib/agent/tools/types";
import {
  listDishes,
  listFoodProducts,
  loadNutritionDay,
  loadNutritionWeek,
  logDishPortion,
  logProductPortion,
  logQuickMeal,
  findFoodProductByExternalId,
  saveDish,
  saveFoodProduct,
  saveNutritionSettings,
  saveWeight,
  searchLocalProducts,
  softDeleteFoodLog,
} from "@/lib/db/nutrition";
import { searchMagnit } from "@/lib/features/nutrition/magnitCatalog";
import { searchYarche } from "@/lib/features/nutrition/yarcheCatalog";
import { REFERENCE_FOODS, foodQueryMatches, rankFoodTexts, searchReferenceFoods } from "@/lib/features/nutrition/referenceCatalog";
import { gramsFromAmount, type AmountUnit } from "@/lib/features/nutrition/portionUnits";
import { isMealSlot, todayIso, type MealSlotId } from "@/lib/features/nutrition/slots";
import { suggestRemainingMeals, type MealSuggestion } from "@/lib/features/nutrition/suggest";
import type { NutritionSettings } from "@/lib/features/nutrition/targets";

function dateOrToday(raw: unknown): string {
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return todayIso();
}

function asUnit(raw: unknown): AmountUnit {
  return raw === "piece" || raw === "tbsp" ? raw : "g";
}

function asNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
  return null;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function productSnapshot(raw: Record<string, unknown>): Record<string, unknown> | null {
  const nested = raw.product && typeof raw.product === "object" ? (raw.product as Record<string, unknown>) : null;
  const sourceRow = nested ?? raw;
  const name = typeof sourceRow.name === "string" ? sourceRow.name.trim() : "";
  if (!name || asNumber(sourceRow.kcalPer100) == null) return null;
  return sourceRow;
}

async function resolveDishLine(
  userId: string,
  raw: Record<string, unknown>
): Promise<{ productId: string; grams: number } | { error: string }> {
  const unit = asUnit(raw.unit);
  const amount = asNumber(raw.amount) ?? asNumber(raw.grams);

  const rawProductId = typeof raw.productId === "string" ? raw.productId.trim() : "";
  const externalId =
    (typeof raw.externalId === "string" && raw.externalId.trim()) ||
    (rawProductId && !isUuid(rawProductId) ? rawProductId : "");
  let productId = rawProductId && isUuid(rawProductId) ? rawProductId : "";
  let pieceGrams: number | null = null;
  let tbspGrams: number | null = null;

  if (!productId && typeof raw.referenceId === "string") {
    const food = REFERENCE_FOODS.find((item) => item.id === raw.referenceId);
    if (!food) return { error: `В справочнике нет ${raw.referenceId}.` };
    const saved = await saveFoodProduct(userId, {
      name: food.name,
      source: "manual",
      externalId: `ref:${food.id}`,
      kcalPer100: food.kcalPer100,
      proteinPer100: food.proteinPer100,
      fatPer100: food.fatPer100,
      carbsPer100: food.carbsPer100,
    });
    if ("error" in saved) return saved;
    productId = saved.product.id;
    pieceGrams = food.pieceGrams ?? null;
    tbspGrams = food.tbspGrams ?? null;
  }

  const snapshot = productSnapshot(raw);
  if (!productId && snapshot) {
    const source =
      snapshot.source === "magnit" || snapshot.source === "yarche" || snapshot.source === "manual"
        ? snapshot.source
        : "manual";
    const saved = await saveFoodProduct(userId, {
      name: String(snapshot.name ?? ""),
      source,
      externalId:
        (typeof snapshot.externalId === "string" && snapshot.externalId.trim()) || externalId || null,
      kcalPer100: asNumber(snapshot.kcalPer100) ?? Number.NaN,
      proteinPer100: asNumber(snapshot.proteinPer100) ?? Number.NaN,
      fatPer100: asNumber(snapshot.fatPer100) ?? Number.NaN,
      carbsPer100: asNumber(snapshot.carbsPer100) ?? Number.NaN,
      packageGrams: asNumber(snapshot.packageGrams),
      url: typeof snapshot.url === "string" ? snapshot.url : null,
    });
    if ("error" in saved) return saved;
    productId = saved.product.id;
  }

  if (!productId && externalId) {
    const found = await findFoodProductByExternalId(userId, externalId);
    if ("error" in found) return found;
    if (found.product) productId = found.product.id;
  }

  if (!productId && typeof raw.query === "string" && raw.query.trim().length >= 2) {
    const reference = searchReferenceFoods(raw.query, 5);
    if (reference.length === 1) {
      const food = reference[0];
      const saved = await saveFoodProduct(userId, {
        name: food.name,
        source: "manual",
        externalId: `ref:${food.id}`,
        kcalPer100: food.kcalPer100,
        proteinPer100: food.proteinPer100,
        fatPer100: food.fatPer100,
        carbsPer100: food.carbsPer100,
      });
      if ("error" in saved) return saved;
      productId = saved.product.id;
      pieceGrams = food.pieceGrams ?? null;
      tbspGrams = food.tbspGrams ?? null;
    } else if (reference.length > 1) {
      return {
        error: `«${raw.query}» — несколько продуктов: ${reference.map((item) => `${item.name} (${item.id})`).join(", ")}. Укажи referenceId.`,
      };
    } else {
      const local = await searchLocalProducts(userId, raw.query, 5);
      if ("error" in local) return local;
      if (local.products.length === 1) productId = local.products[0].id;
      else if (local.products.length > 1) {
        return {
          error: `«${raw.query}» — несколько своих продуктов: ${local.products.map((item) => item.name).join(", ")}. Укажи productId.`,
        };
      } else return { error: `Не нашёл продукт «${raw.query}». Сначала search_food_products.` };
    }
  }

  if (!productId) {
    return {
      error: externalId
        ? `Карточка ${externalId} не сохранена: передай product с name и КБЖУ из поиска, не один externalId. Блюдо не записано.`
        : "У ингредиента нет productId, referenceId, query или product. Блюдо не записано.",
    };
  }
  const grams =
    unit === "g" && asNumber(raw.grams) != null
      ? (asNumber(raw.grams) as number)
      : gramsFromAmount(amount ?? 0, unit, { pieceGrams, tbspGrams });
  if (grams == null) {
    return { error: "Не получилось перевести количество в граммы. Для штук и ложек нужен справочный продукт." };
  }
  return { productId, grams };
}

async function findSavedDish(userId: string, raw: { dishId?: unknown; dishName?: unknown }) {
  const listed = await listDishes(userId);
  if ("error" in listed) return listed;
  if (typeof raw.dishId === "string" && raw.dishId) {
    const dish = listed.dishes.find((item) => item.id === raw.dishId);
    return dish ? { dish } : { error: "Такого блюда нет." };
  }
  const name = typeof raw.dishName === "string" ? raw.dishName.trim() : "";
  if (!name) return { error: "Нужно dishId или dishName." };
  const hits = listed.dishes.filter((item) => foodQueryMatches(name, item.name));
  if (hits.length === 1) return { dish: hits[0] };
  if (hits.length === 0) return { error: `Сохранённого блюда «${name}» нет. Сначала save_dish.` };
  return { error: `Несколько блюд: ${hits.map((item) => `${item.name} (${item.id})`).join(", ")}.` };
}

function slotOr(raw: unknown, fallback: MealSlotId): MealSlotId {
  if (typeof raw === "string" && isMealSlot(raw)) return raw;
  return fallback;
}

export const getNutritionDayTool: AgentTool = {
  name: "get_nutrition_day",
  description:
    "Дневник питания за день: норма КБЖУ, съедено, остаток, записи приёмов и утренний вес. date = YYYY-MM-DD, по умолчанию сегодня по Москве.",
  parameters: {
    type: "object",
    properties: {
      date: { type: "string", description: "YYYY-MM-DD" },
    },
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const day = await loadNutritionDay(ctx.userId, dateOrToday(args.date));
    if ("error" in day) return { ok: false, error: day.error };
    return { ok: true, data: day.day };
  },
};

export const getNutritionWeekTool: AgentTool = {
  name: "get_nutrition_week",
  description:
    "Сводка дневника за календарную неделю даты (пн–вс): ккал по дням, среднее КБЖУ только по полным дням (два приёма и больше), ориентир расхода (базовый обмен × наступившие дни + калории тренировок), вес если записан. date — любой день этой недели, по умолчанию сегодня. Ничего не записывает.",
  parameters: {
    type: "object",
    properties: {
      date: { type: "string", description: "YYYY-MM-DD" },
    },
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const week = await loadNutritionWeek(ctx.userId, dateOrToday(args.date));
    if ("error" in week) return { ok: false, error: week.error };
    return { ok: true, data: week };
  },
};

export const searchFoodProductsTool: AgentTool = {
  name: "search_food_products",
  description:
    "Ищет продукт и свои блюда: сохранённые продукты, справочник (мясо, крупы, готовые блюда вроде том яма — с КБЖУ на 100 г), Магнит и Ярче, если на карточке есть КБЖУ, плюс dishes из list_dishes. «Говядина тушёная» в справочнике — мясо, не банка. Тушенка находится по слову «тушенка». Если вся фраза не нашлась, ищет по отдельным словам: «овсянка с чиа» может вернуть «Овсянка на воде». Ничего не записывает.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "Например: творог Ирмень обезжиренный" },
    },
    required: ["query"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (query.length < 2) return { ok: false, error: "Запрос короче 2 символов." };
    const [local, magnitAll, yarche, dishes] = await Promise.all([
      searchLocalProducts(ctx.userId, query, 8),
      searchMagnit(query, 4),
      searchYarche(query, 8),
      listDishes(ctx.userId),
    ]);
    const yarcheHits = yarche.hits.filter((hit) => hit.kcalPer100 != null);
    return {
      ok: true,
      data: {
        local: "error" in local ? [] : local.products,
        localError: "error" in local ? local.error : null,
        dishes:
          "error" in dishes
            ? []
            : rankFoodTexts(
                query,
                dishes.dishes,
                (dish) => [dish.name, ...dish.ingredients.map((item) => item.name)].join(" "),
                6
              ).map((dish) => ({
                id: dish.id,
                name: dish.name,
                cookedWeightG: dish.cookedWeightG,
                per100: dish.per100,
              })),
        dishError: "error" in dishes ? dishes.error : null,
        reference: searchReferenceFoods(query, 24),
        magnit: magnitAll.filter((hit) => hit.kcalPer100 != null),
        yarche: yarcheHits,
        yarcheNote: yarche.unavailable
          ? "Каталог Ярче сейчас не ответил. Внеси КБЖУ с упаковки."
          : yarche.hits.length > 0 && yarcheHits.length === 0
            ? "В Ярче нашлись товары без КБЖУ на карточке."
            : null,
      },
    };
  },
};

export const logFoodTool: AgentTool = {
  name: "log_food",
  description: [
    "Записывает одну позицию в дневник. После «да» / «записывай» / «подтверждаю» / «внеси» вызывай сразу, повторно не спрашивай.",
    "Несколько позиций за раз — log_foods, не пачка отдельных вопросов.",
    "Варианты одной записи: productId+grams (свой продукт), dishId или dishName + grams или fraction (своё блюдо),",
    "product{name,kcalPer100,proteinPer100,fatPer100,carbsPer100,source,externalId} и grams на верхнем уровне — сохранить карточку и записать порцию,",
    "quick{label,kcal,proteinG,fatG,carbsG} — только калории, без продукта.",
    "КБЖУ бренда не выдумывай: сначала search_food_products. Если карточки нет — спроси цифры с упаковки.",
  ].join(" "),
  parameters: {
    type: "object",
    properties: {
      date: { type: "string" },
      slot: { type: "string", enum: ["breakfast", "lunch", "dinner", "snack"] },
      productId: { type: "string" },
      referenceId: { type: "string", description: "id из search_food_products.reference, например beef-braised" },
      dishId: { type: "string" },
      dishName: { type: "string", description: "Название сохранённого блюда, если id неизвестен" },
      grams: { type: "number" },
      pieces: { type: "number", description: "Штуки, если в справочнике есть pieceGrams: банан 120 г, яблоко 180 г, апельсин 150 г" },
      fraction: { type: "number", description: "Доля готового блюда: 0.25 = четверть, 0.5 = половина, 1 = всё" },
      product: {
        type: "object",
        properties: {
          name: { type: "string" },
          kcalPer100: { type: "number" },
          proteinPer100: { type: "number" },
          fatPer100: { type: "number" },
          carbsPer100: { type: "number" },
          source: { type: "string", enum: ["manual", "magnit", "yarche"] },
          externalId: { type: "string" },
          packageGrams: { type: "number" },
          url: { type: "string" },
        },
        required: ["name", "kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"],
      },
      quick: {
        type: "object",
        properties: {
          label: { type: "string" },
          kcal: { type: "number" },
          proteinG: { type: "number" },
          fatG: { type: "number" },
          carbsG: { type: "number" },
        },
        required: ["label", "kcal"],
      },
    },
    required: ["slot"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const slot = slotOr(args.slot, "snack");
    const date = dateOrToday(args.date);
    const pieces = typeof args.pieces === "number" ? args.pieces : null;
    let grams = typeof args.grams === "number" ? args.grams : null;
    if (grams == null && pieces != null && pieces > 0 && typeof args.referenceId === "string") {
      const food = REFERENCE_FOODS.find((item) => item.id === args.referenceId);
      if (food?.pieceGrams) grams = Math.round(food.pieceGrams * pieces);
    }

    if (typeof args.referenceId === "string" && grams != null) {
      const food = REFERENCE_FOODS.find((item) => item.id === args.referenceId);
      if (!food) return { ok: false, error: "В справочнике нет такого id." };
      const saved = await saveFoodProduct(ctx.userId, {
        name: food.name,
        source: "manual",
        externalId: `ref:${food.id}`,
        kcalPer100: food.kcalPer100,
        proteinPer100: food.proteinPer100,
        fatPer100: food.fatPer100,
        carbsPer100: food.carbsPer100,
      });
      if ("error" in saved) return { ok: false, error: saved.error };
      const logged = await logProductPortion(ctx.userId, {
        eatenOn: date,
        slot,
        productId: saved.product.id,
        grams,
      });
      if ("error" in logged) return { ok: false, error: logged.error };
      return { ok: true, data: { product: saved.product, entry: logged.entry } };
    }
    if (typeof args.productId === "string" && grams != null) {
      const logged = await logProductPortion(ctx.userId, {
        eatenOn: date,
        slot,
        productId: args.productId,
        grams,
      });
      if ("error" in logged) return { ok: false, error: logged.error };
      return { ok: true, data: logged.entry };
    }
    if ((typeof args.dishId === "string" && args.dishId) || (typeof args.dishName === "string" && args.dishName.trim())) {
      const found = await findSavedDish(ctx.userId, args);
      if ("error" in found) return { ok: false, error: found.error };
      const fraction = typeof args.fraction === "number" ? args.fraction : null;
      const portionGrams =
        grams != null
          ? grams
          : fraction != null && fraction > 0 && fraction <= 1
            ? Math.round(found.dish.cookedWeightG * fraction)
            : null;
      if (portionGrams == null || !(portionGrams > 0)) {
        return { ok: false, error: "Укажи граммы порции или долю готового блюда, например 0.25." };
      }
      const logged = await logDishPortion(ctx.userId, {
        eatenOn: date,
        slot,
        dishId: found.dish.id,
        grams: portionGrams,
      });
      if ("error" in logged) return { ok: false, error: logged.error };
      return { ok: true, data: { dish: found.dish.name, grams: portionGrams, entry: logged.entry } };
    }
    if (args.product && typeof args.product === "object" && grams != null) {
      const p = args.product as Record<string, unknown>;
      const source =
        p.source === "magnit" || p.source === "yarche" || p.source === "manual" ? p.source : "manual";
      const saved = await saveFoodProduct(ctx.userId, {
        name: String(p.name ?? ""),
        source,
        externalId: typeof p.externalId === "string" ? p.externalId : null,
        kcalPer100: Number(p.kcalPer100),
        proteinPer100: Number(p.proteinPer100),
        fatPer100: Number(p.fatPer100),
        carbsPer100: Number(p.carbsPer100),
        packageGrams: typeof p.packageGrams === "number" ? p.packageGrams : null,
        url: typeof p.url === "string" ? p.url : null,
      });
      if ("error" in saved) return { ok: false, error: saved.error };
      const logged = await logProductPortion(ctx.userId, {
        eatenOn: date,
        slot,
        productId: saved.product.id,
        grams,
      });
      if ("error" in logged) return { ok: false, error: logged.error };
      return { ok: true, data: { product: saved.product, entry: logged.entry } };
    }
    if (args.quick && typeof args.quick === "object") {
      const q = args.quick as Record<string, unknown>;
      const logged = await logQuickMeal(ctx.userId, {
        eatenOn: date,
        slot,
        label: String(q.label ?? ""),
        kcal: Number(q.kcal),
        proteinG: typeof q.proteinG === "number" ? q.proteinG : 0,
        fatG: typeof q.fatG === "number" ? q.fatG : 0,
        carbsG: typeof q.carbsG === "number" ? q.carbsG : 0,
      });
      if ("error" in logged) return { ok: false, error: logged.error };
      return { ok: true, data: logged.entry };
    }
    return { ok: false, error: "Укажи productId, referenceId, dishId, product или quick, и граммы где нужно." };
  },
};

export const logFoodsTool: AgentTool = {
  name: "log_foods",
  description: [
    "Записывает сразу несколько позиций дневника за день. Один вызов на весь список.",
    "Вызывай сразу, как только человек сказал «да», «записывай», «подтверждаю» или «внеси».",
    "Не проси подтвердить ещё раз и не проси заново продиктовать меню.",
    "Каждая позиция — как у log_food: slot, referenceId+grams или pieces, dishName+fraction, product или quick.",
    "Вес салата — вес готовой тарелки. «Салат из пекинской капусты … 250 г» = referenceId salad-napa-light-mayo и grams 250, не каждый овощ по 250 г.",
    "Чего не хватает (нет состава десерта) — не клади в entries, в ответе одной строкой скажи, что не записал. Остальное запиши.",
  ].join(" "),
  parameters: {
    type: "object",
    properties: {
      date: { type: "string" },
      entries: {
        type: "array",
        minItems: 1,
        items: logFoodTool.parameters,
      },
    },
    required: ["entries"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const rows = Array.isArray(args.entries) ? args.entries : [];
    if (rows.length === 0) return { ok: false, error: "Список entries пуст." };
    const date = dateOrToday(args.date);
    const saved: unknown[] = [];
    const failed: { index: number; error: string }[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || typeof row !== "object") {
        failed.push({ index: i, error: "Пустая позиция." });
        continue;
      }
      const result = await logFoodTool.execute({ date, ...(row as Record<string, unknown>) }, ctx);
      if (result.ok) saved.push(result.data);
      else failed.push({ index: i, error: result.error });
    }
    if (saved.length === 0) {
      return { ok: false, error: failed.map((item) => item.error).join("; ") };
    }
    return { ok: true, data: { saved: saved.length, failed } };
  },
};

export const deleteFoodLogTool: AgentTool = {
  name: "delete_food_log",
  description: "Прячет запись дневника (soft-delete). Только после явного «да». id из get_nutrition_day.",
  parameters: {
    type: "object",
    properties: { id: { type: "string" } },
    required: ["id"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const id = typeof args.id === "string" ? args.id : "";
    if (!id) return { ok: false, error: "Нет id." };
    const res = await softDeleteFoodLog(ctx.userId, id);
    if ("error" in res) return { ok: false, error: res.error };
    return { ok: true, data: { deleted: id } };
  },
};

export const logWeightTool: AgentTool = {
  name: "log_weight",
  description: "Утренний вес: передай число в поле kg, например {\"kg\":81.3}. Одна запись на день, повтор перезаписывает. Только после явного «да».",
  parameters: {
    type: "object",
    properties: {
      kg: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 400 },
      date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    },
    required: ["kg"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const kg = typeof args.kg === "number" ? args.kg : Number.NaN;
    const saved = await saveWeight(ctx.userId, dateOrToday(args.date), kg);
    if ("error" in saved) return { ok: false, error: saved.error };
    return { ok: true, data: saved };
  },
};

export const saveDishTool: AgentTool = {
  name: "save_dish",
  description: [
    "Сохраняет своё блюдо, чтобы потом записывать порции. В дневник само не пишет.",
    "Ингредиент: referenceId из справочника, productId своего продукта (uuid), query (если совпадение одно) или product с КБЖУ карточки Магнита/Ярче.",
    "Карточку магазина передавай целиком в product: name, kcalPer100, proteinPer100, fatPer100, carbsPer100, source, externalId. Один externalId без КБЖУ не записывается, блюдо целиком не сохраняется.",
    "Повтор с тем же названием заменяет прежнее блюдо, а не создаёт копию.",
    "Количество: grams, либо amount + unit (g, piece, tbsp). Яйцо: unit piece, 1 шт = 55 г. Манка: unit tbsp, 1 ст. л. = 20 г.",
    "cookedWeightG — вес готового. Если не передан, берётся сумма граммов ингредиентов.",
    "Вызывай после явного «занеси» / «да», когда состав уже показан.",
  ].join(" "),
  parameters: {
    type: "object",
    properties: {
      name: { type: "string" },
      cookedWeightG: { type: "number" },
      ingredients: {
        type: "array",
        items: {
          type: "object",
          properties: {
            productId: { type: "string" },
            referenceId: { type: "string" },
            query: { type: "string" },
            grams: { type: "number" },
            amount: { type: "number" },
            unit: { type: "string", enum: ["g", "piece", "tbsp"] },
            name: { type: "string" },
            kcalPer100: { type: "number" },
            proteinPer100: { type: "number" },
            fatPer100: { type: "number" },
            carbsPer100: { type: "number" },
            source: { type: "string", enum: ["manual", "magnit", "yarche"] },
            externalId: { type: "string" },
            url: { type: "string" },
            product: {
              type: "object",
              properties: {
                name: { type: "string" },
                kcalPer100: { type: "number" },
                proteinPer100: { type: "number" },
                fatPer100: { type: "number" },
                carbsPer100: { type: "number" },
                source: { type: "string", enum: ["manual", "magnit", "yarche"] },
                externalId: { type: "string" },
                packageGrams: { type: "number" },
                url: { type: "string" },
              },
              required: ["name", "kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"],
            },
          },
        },
      },
    },
    required: ["name", "ingredients"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const rawLines = Array.isArray(args.ingredients) ? args.ingredients : [];
    const ingredients: { productId: string; grams: number }[] = [];
    for (const item of rawLines) {
      if (!item || typeof item !== "object") continue;
      const resolved = await resolveDishLine(ctx.userId, item as Record<string, unknown>);
      if ("error" in resolved) return { ok: false, error: resolved.error };
      ingredients.push(resolved);
    }
    const saved = await saveDish(ctx.userId, {
      name: typeof args.name === "string" ? args.name : "",
      cookedWeightG: typeof args.cookedWeightG === "number" ? args.cookedWeightG : null,
      ingredients,
    });
    if ("error" in saved) return { ok: false, error: saved.error };
    return { ok: true, data: saved.dish };
  },
};

export const listDishesTool: AgentTool = {
  name: "list_dishes",
  description:
    "Сохранённые блюда: id, вес готового, КБЖУ всего и на 100 г. Ничего не записывает. Нужен, чтобы потом занести порцию по имени.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  execute: async (_args, ctx) => {
    const listed = await listDishes(ctx.userId);
    if ("error" in listed) return { ok: false, error: listed.error };
    return {
      ok: true,
      data: listed.dishes.map((dish) => ({
        id: dish.id,
        name: dish.name,
        cookedWeightG: dish.cookedWeightG,
        total: dish.total,
        per100: dish.per100,
        quarterGrams: Math.round(dish.cookedWeightG / 4),
        halfGrams: Math.round(dish.cookedWeightG / 2),
      })),
    };
  },
};

export const saveNutritionSettingsTool: AgentTool = {
  name: "save_nutrition_settings",
  description: [
    "Меняет норму дневника. Белок и углеводы — г/кг. Жир считается остатком и ниже пола не опускается.",
    "Пустое поле не передавай: оно останется как было. override = null снимает фиксацию и возвращает формулу.",
    "Только после явного «да». Сначала покажи, какие граммы получатся.",
  ].join(" "),
  parameters: {
    type: "object",
    properties: {
      proteinGPerKg: { type: "number" },
      carbsGPerKg: { type: "number" },
      fatFloorGPerKg: { type: "number" },
      deficitKcalMin: { type: "number" },
      deficitKcalMax: { type: "number" },
      kcalOverride: { type: "number" },
      proteinGOverride: { type: "number" },
      carbsGOverride: { type: "number" },
      fatGOverride: { type: "number" },
      clearKcalOverride: { type: "boolean" },
      clearProteinOverride: { type: "boolean" },
      clearCarbsOverride: { type: "boolean" },
      clearFatOverride: { type: "boolean" },
    },
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const current = await loadNutritionDay(ctx.userId, todayIso());
    if ("error" in current) return { ok: false, error: current.error };
    const next: NutritionSettings = { ...current.day.settings };
    const numField = (key: keyof NutritionSettings, raw: unknown) => {
      if (typeof raw === "number") (next[key] as number) = raw;
    };
    numField("proteinGPerKg", args.proteinGPerKg);
    numField("carbsGPerKg", args.carbsGPerKg);
    numField("fatFloorGPerKg", args.fatFloorGPerKg);
    numField("deficitKcalMin", args.deficitKcalMin);
    numField("deficitKcalMax", args.deficitKcalMax);
    const nullable = (
      key: "kcalOverride" | "proteinGOverride" | "carbsGOverride" | "fatGOverride",
      clearKey: string
    ) => {
      if (args[clearKey] === true) next[key] = null;
      else if (typeof args[key] === "number") next[key] = args[key] as number;
    };
    nullable("kcalOverride", "clearKcalOverride");
    nullable("proteinGOverride", "clearProteinOverride");
    nullable("carbsGOverride", "clearCarbsOverride");
    nullable("fatGOverride", "clearFatOverride");
    if (next.deficitKcalMin > next.deficitKcalMax) {
      const swap = next.deficitKcalMin;
      next.deficitKcalMin = next.deficitKcalMax;
      next.deficitKcalMax = swap;
    }
    const saved = await saveNutritionSettings(ctx.userId, next);
    if ("error" in saved) return { ok: false, error: saved.error };
    const day = await loadNutritionDay(ctx.userId, todayIso());
    if ("error" in day) return { ok: true, data: { settings: saved.settings } };
    return { ok: true, data: { settings: saved.settings, target: day.day.target } };
  },
};

export const suggestRemainingMealsTool: AgentTool = {
  name: "suggest_remaining_meals",
  description:
    "Предлагает 1–2 порции из своих блюд и недавних продуктов под остаток КБЖУ. Ничего не записывает. Запись — отдельным log_food после «да».",
  parameters: {
    type: "object",
    properties: { date: { type: "string" } },
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const day = await loadNutritionDay(ctx.userId, dateOrToday(args.date));
    if ("error" in day) return { ok: false, error: day.error };
    if (!day.day.remaining) return { ok: false, error: day.day.targetError ?? "Нет нормы." };
    const [dishes, products] = await Promise.all([
      listDishes(ctx.userId),
      listFoodProducts(ctx.userId),
    ]);
    if ("error" in dishes) return { ok: false, error: dishes.error };
    if ("error" in products) return { ok: false, error: products.error };

    const lastGrams = new Map<string, number>();
    for (const entry of [...day.day.entries].reverse()) {
      if (entry.grams == null) continue;
      const key = entry.dishId ? `dish:${entry.dishId}` : entry.productId ? `product:${entry.productId}` : "";
      if (key && !lastGrams.has(key)) lastGrams.set(key, entry.grams);
    }

    const candidates: MealSuggestion[] = [];
    for (const dish of dishes.dishes) {
      const grams = lastGrams.get(`dish:${dish.id}`) ?? 200;
      const k = grams / 100;
      candidates.push({
        kind: "dish",
        id: dish.id,
        name: dish.name,
        grams,
        kcal: Math.round(dish.per100.kcal * k * 10) / 10,
        proteinG: Math.round(dish.per100.proteinG * k * 10) / 10,
        fatG: Math.round(dish.per100.fatG * k * 10) / 10,
        carbsG: Math.round(dish.per100.carbsG * k * 10) / 10,
      });
    }
    for (const product of products.products) {
      const grams = lastGrams.get(`product:${product.id}`) ?? 100;
      const k = grams / 100;
      candidates.push({
        kind: "product",
        id: product.id,
        name: product.name,
        grams,
        kcal: Math.round(product.kcalPer100 * k * 10) / 10,
        proteinG: Math.round(product.proteinPer100 * k * 10) / 10,
        fatG: Math.round(product.fatPer100 * k * 10) / 10,
        carbsG: Math.round(product.carbsPer100 * k * 10) / 10,
      });
    }
    return {
      ok: true,
      data: {
        remaining: day.day.remaining,
        suggestions: suggestRemainingMeals(day.day.remaining, candidates),
      },
    };
  },
};
