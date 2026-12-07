export const expenseCategories = {
  lodging: '住宿', transit: '当地交通', tickets: '景点门票', meals: '餐饮', roundTrip: '往返大交通',
};
export const expenseStates = { verified: '已核实', user: '用户估算', system: '系统估算', missing: '待补充' };
export const expenseUnits = {
  group: '全团总价', person: '每人', night: '每晚', room: '每间房',
  roomNight: '每间每晚', personDay: '每天每人', vehicle: '每车',
};

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function expenseFields(input) {
  const name = clean(input?.name, 120);
  const category = input?.category;
  const state = input?.state;
  const unit = input?.unit;
  const currency = clean(input?.currency, 8).toUpperCase();
  const amount = state === 'missing' ? null : input?.amount;
  const quantity = input?.quantity ?? null;
  const source = clean(input?.source, 250);
  const sourceUrl = clean(input?.sourceUrl, 1000);
  const checkedAt = clean(input?.checkedAt, 10);
  const date = Date.parse(checkedAt);
  if (!name || !Object.hasOwn(expenseCategories, category) || !Object.hasOwn(expenseStates, state) ||
      !Object.hasOwn(expenseUnits, unit) || !/^[A-Z]{3}$/u.test(currency)) throw new Error('请填写有效的费用名称、类别、币种和计价方式。');
  if (state !== 'missing' && (!Number.isFinite(amount) || amount < 0 || amount > 10000000)) throw new Error('请填写 0 至 10000000 的金额。免费项目可填 0。');
  if (quantity != null && (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000)) throw new Error('计价数量应为 1 至 1000 的整数。');
  if (sourceUrl) {
    try {
      const url = new URL(sourceUrl);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
    } catch { throw new Error('来源链接需要有效的 HTTPS 地址。'); }
  }
  if (checkedAt && (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== checkedAt)) throw new Error('请输入有效的核实日期。');
  if (state === 'verified' && (!(source || sourceUrl) || !checkedAt)) throw new Error('已核实的费用需要填写来源和核实日期。');
  if (state === 'system' && !source) throw new Error('系统估算需要记录计算依据。');
  return { name, category, state, unit, currency, amount, quantity, source, sourceUrl, checkedAt,
    note: clean(input.note, 500), updatedAt: Number.isFinite(input.updatedAt) ? input.updatedAt : 0 };
}

export function normalizeExpenses(input) {
  if (!Array.isArray(input) || input.length > 250) throw new Error('费用明细格式无效，最多可保存 250 项。');
  const ids = new Set();
  const targets = new Set();
  return input.map((record) => {
    const id = clean(record?.id, 80);
    const target = clean(record?.target, 600);
    const deleted = record?.deleted === true;
    if (!id || ids.has(id) || (target && !deleted && targets.has(target))) throw new Error('同一费用项目只能有一条补充记录。');
    ids.add(id);
    if (target && !deleted) targets.add(target);
    const history = Array.isArray(record.history) ? record.history.slice(-20).map((prior) => ({
      ...expenseFields(prior),
      ...(prior.target && { target: clean(prior.target, 600) }),
      ...(Number.isFinite(prior.reassociatedAt) && { reassociatedAt: prior.reassociatedAt }),
      ...(prior.supersededBy && { supersededBy: clean(prior.supersededBy, 80) }),
    })) : [];
    return { id, target, ...expenseFields(record), history, deleted,
      ...(record.originalTarget && { originalTarget: clean(record.originalTarget, 600) }) };
  });
}

export function expenseKey(...parts) {
  return JSON.stringify(parts);
}

export function ticketExpenseTarget(target) {
  if (!target) return null;
  try {
    const [category, date, placeId, ...rest] = JSON.parse(target);
    if (category === 'tickets' && /^\d{4}-\d{2}-\d{2}$/u.test(date) && typeof placeId === 'string' && placeId && !rest.length) {
      return { date, placeId };
    }
  } catch { /* An old target may use a different format. */ }
  return null;
}

export function ticketDateMismatches(entries, plans) {
  const visits = new Map();
  const feasible = plans.filter((plan) => !plan.violations?.length);
  for (const plan of feasible) {
    for (const { date, events } of plan.days) {
      for (const { spot } of events) {
        const dates = visits.get(spot.id) || new Map();
        dates.set(date, spot.name);
        visits.set(spot.id, dates);
      }
    }
  }
  const active = (entries || []).filter(({ deleted }) => !deleted);
  return active.flatMap((entry) => {
    if (entry.category !== 'tickets') return [];
    const from = ticketExpenseTarget(entry.target);
    const dates = from && visits.get(from.placeId);
    // A still-used date or repeated visit needs a user decision about the intended visit.
    if (!dates || dates.has(from.date) || dates.size !== 1) return [];
    const [[to, name]] = dates;
    const target = expenseKey('tickets', to, from.placeId);
    return [{ entry, from: from.date, to, name, target, conflict: active.find((item) => item.target === target) }];
  });
}

export function reassociateTicketExpense(entries, plans, reviewed, replaceConflict = false, now = Date.now()) {
  const current = ticketDateMismatches(entries, plans).find(({ entry }) => entry.id === reviewed.entry.id);
  const same = (a, b) => a?.id === b?.id && a?.updatedAt === b?.updatedAt && a?.target === b?.target;
  if (!current || current.target !== reviewed.target || !same(current.entry, reviewed.entry) || !same(current.conflict, reviewed.conflict)) {
    throw new Error('行程或费用已变化，请重新查看后确认。');
  }
  if (current.conflict && !replaceConflict) throw new Error('目标日期已有费用，请先选择要保留的记录。');
  return entries.map((entry) => {
    if (entry.id === current.entry.id) return { ...entry, target: current.target,
      name: entry.name.startsWith(current.from) ? current.to + entry.name.slice(current.from.length) : entry.name,
      originalTarget: entry.originalTarget || entry.target, updatedAt: now,
      history: [...entry.history, { ...entry, reassociatedAt: now }] };
    if (entry.id === current.conflict?.id) return { ...entry, deleted: true, updatedAt: now,
      history: [...entry.history, { ...entry, reassociatedAt: now, supersededBy: current.entry.id }] };
    return entry;
  });
}

function valueFor(entry, row, trip) {
  const context = row || {};
  const quantities = {
    group: 1, person: trip.travelers, night: context.nights ?? trip.days - 1,
    room: context.rooms, roomNight: context.rooms == null ? null : context.rooms * (context.nights ?? trip.days - 1),
    personDay: trip.travelers * (context.days ?? trip.days), vehicle: context.vehicles,
  };
  const quantity = entry.quantity ?? quantities[entry.unit];
  return entry.state === 'missing' || entry.amount == null || !Number.isFinite(quantity) || quantity < 1
    ? null : Math.round(entry.amount * quantity * 100) / 100;
}

const add = (left, right) => Math.round((left + right) * 100) / 100;

export function summarizeExpenses(original, entries, trip) {
  const active = (entries || []).filter((entry) => !entry.deleted);
  const overrides = new Map(active.filter(({ target }) => target).map((entry) => [entry.target, entry]));
  const rows = original.flatMap((row) => !overrides.has(row.key) && row.alternatives?.some(({ key }) => overrides.has(key))
    ? row.alternatives.map((part) => ({ ...part, packageOriginal: row })) : [row]);
  const items = rows.map((base) => {
    const entry = overrides.get(base.key);
    if (!entry) return { ...base, state: base.amount == null ? 'missing' : base.state };
    const amount = valueFor(entry, base, trip);
    return { ...base, ...entry, original: base, amount, max: amount, state: amount == null ? 'missing' : entry.state };
  });
  for (const entry of active.filter(({ target }) => !target)) {
    const amount = valueFor(entry, null, trip);
    items.push({ ...entry, key: entry.id, scope: entry.id, amount, max: amount, state: amount == null ? 'missing' : entry.state });
  }
  const currencies = {};
  const categories = {};
  const coverage = [];
  for (const { category, currency, amount, max, state, scope } of items) {
    const details = categories[category] ??= { count: 0, missing: 0, coveredCny: 0, cny: 0 };
    details.count++;
    coverage.push(JSON.stringify([category, scope, amount == null ? null : currency]));
    if (amount == null) { details.missing++; continue; }
    if (currency === 'CNY') {
      details.coveredCny++;
      details.cny = add(details.cny, amount);
    }
    const subtotal = currencies[currency] ??= { verified: 0, user: 0, system: 0, total: 0, max: 0, count: 0 };
    subtotal[state] = add(subtotal[state], amount);
    subtotal.total = add(subtotal.total, amount);
    subtotal.max = add(subtotal.max, max ?? amount);
    subtotal.count++;
  }
  return { items, categories, currencies, coverage: coverage.sort(), pending: items.filter(({ amount }) => amount == null).length };
}
