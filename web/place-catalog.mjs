const commons = 'https://commons.wikimedia.org/wiki/File:';
const license = 'https://creativecommons.org/licenses/by-sa/4.0/';
const qingdao = 'https://www.qingdao.gov.cn/ywdt/bmdt/202605/t20260513_10592374.shtml';

export const zhanqiaoPhoto = {
  src: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3c/Qingdao_Zhanqiao.jpg/330px-Qingdao_Zhanqiao.jpg',
  source: commons + 'Qingdao_Zhanqiao.jpg', credit: 'Vitsuha / Wikimedia Commons', license,
};
const shangrilaPhoto = {
  src: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1d/Shangri-La_Hotel%2C_Qingdao.jpg/330px-Shangri-La_Hotel%2C_Qingdao.jpg',
  source: commons + 'Shangri-La_Hotel,_Qingdao.jpg', credit: '又黑蜗壳 / Wikimedia Commons', license,
};
const cityCatalog = {
  qingdao: {
    activities: [
      { id: 'qingdao-badaguan', name: '八大关风景区', duration: 70, source: 'https://www.qingdao.gov.cn/yfqd/qdwl/cjfw/wyqtsjd/202009/t20200910_521991.shtml' },
      { id: 'qingdao-zhanqiao', name: '栈桥周边', duration: 50, source: qingdao, photo: zhanqiaoPhoto,
        evidence: [{ subject: '施工期间开放', fact: '2026 年 10 月公告称回澜阁及周边区域施工期间暂停参观。出发前需复核施工范围与最新公告。', source: 'https://www.qingdao.gov.cn/ywdt/zwyw/202610/t20261006_10746545.shtml', date: '2026-10-06' }] },
      { id: 'qingdao-olympic', name: '青岛奥帆中心', duration: 70, source: 'https://www.qingdao.gov.cn/ywdt/bmdt/202510/t20251023_10341033.shtml' },
      { id: 'qingdao-may-fourth', name: '五四广场', duration: 45, source: 'https://www.qingdao.gov.cn/ywdt/bmdt/202510/t20251023_10341033.shtml' },
    ],
    lodgings: [
      { id: 'qingdao-shangrila', name: '青岛香格里拉', type: 'hotel', source: 'https://www.shangri-la.com/cn/qingdao/shangrila/about/local-guide/explore-qingdao/quick-facts/', photo: shangrilaPhoto },
      { id: 'qingdao-intercontinental', name: '青岛海尔洲际酒店', type: 'hotel', source: 'https://www.ihg.com/intercontinental/hotels/cn/zh/qingdao/daoha/hoteldetail' },
    ],
    terminal: null,
  },
};

export function publicCatalog(destination) {
  const key = /^(?:山东\s*)?青岛(?:市)?$|^qingdao$/iu.test(destination.trim()) ? 'qingdao' : '';
  const catalog = cityCatalog[key];
  if (!catalog) return null;
  const copy = structuredClone(catalog);
  copy.activities = copy.activities.map((item) => ({
    ...item, status: 'unknown', ticket: null,
    evidence: [{ subject: '地点来源', fact: '政务网公开资料', source: item.source }, ...(item.evidence || [])],
  }));
  return copy;
}

export function pendingLodging(trip) {
  return {
    id: 'lodging-pending', name: trip.stay === 'homestay-only' ? '民宿待确认' : trip.stay === 'hotel-only' ? '酒店待确认' : '住宿待确认',
    type: trip.stay === 'homestay-only' ? 'homestay' : 'hotel', pending: true, capacity: null, nightly: null,
  };
}
