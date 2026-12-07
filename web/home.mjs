import { dateAt } from './planner.mjs';
import { planStatus } from './plan-presentation.mjs';

const license = 'https://creativecommons.org/licenses/by-sa/4.0/';
const photographs = {
  beijing: {
    local: './beijing-forbidden-city-golden-hour.jpg', city: '北京', english: 'BEIJING',
    subject: '景山远眺故宫', credit: 'Picrazy2',
    source: 'https://commons.wikimedia.org/wiki/File:Forbidden_City,_as_viewed_from_Jingshan.jpg', license,
  },
  qingdao: {
    local: './qingdao-coast.jpg', city: '青岛', english: 'QINGDAO',
    subject: '青岛海岸', credit: 'Vitsuha',
    source: 'https://commons.wikimedia.org/wiki/File:Qingdao_Zhanqiao.jpg', license,
  },
  taizhou: {
    local: './taizhou-shitang.jpg', city: '台州', english: 'TAIZHOU',
    subject: '温岭石塘', credit: 'Kejunorg',
    source: 'https://commons.wikimedia.org/wiki/File:Shitang_Town.jpg', license,
  },
  hangzhou: {
    local: './hangzhou-west-lake.jpg', city: '杭州', english: 'HANGZHOU',
    subject: '苏堤望西湖', credit: '钉钉',
    source: 'https://commons.wikimedia.org/wiki/File:West_Lake_seen_from_Su_Causeway.jpg', license,
  },
};

export function destinationPhoto(destination = '') {
  const name = destination.normalize('NFKC').trim().split(/[\s·・｜|，,／/、—–]+/u)[0];
  if (/^(?:北京市?|beijing)$/iu.test(name)) return photographs.beijing;
  if (/^(?:(?:山东省?)?青岛市?|qingdao)$/iu.test(name)) return photographs.qingdao;
  if (/^(?:(?:浙江省?)?台州市?|taizhou)$/iu.test(name)) return photographs.taizhou;
  if (/^(?:(?:浙江省?)?杭州市?|hangzhou)$/iu.test(name)) return photographs.hangzhou;
  return null;
}

export function currentHomePlan(plans) {
  const real = plans.filter((plan) => !plan.data?.demo).sort((a, b) => b.updated - a.updated);
  const plan = real.find((candidate) => !candidate.selected) || real[0];
  if (!plan) return null;
  const start = plan.trip.start || plan.conditionDraft?.start;
  const days = plan.conditionDraft?.days ? Number(plan.conditionDraft.days) : plan.trip.days;
  const end = start && /^\d{4}-\d{2}-\d{2}$/u.test(start) && Number.isFinite(Date.parse(start)) &&
    Number.isInteger(days) && days > 1 && days <= 30 ? dateAt(start, days - 1) : '';
  return {
    plan,
    dates: start ? start + (end ? ' 至 ' + end : '') : '日期待定',
    days: Number.isInteger(days) && days > 0 ? days : null,
    state: planStatus(plan),
  };
}
