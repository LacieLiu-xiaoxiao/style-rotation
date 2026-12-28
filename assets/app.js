/* 风格轮动信号台 · 前端逻辑（无依赖，纯原生） */
(function () {
  'use strict';

  const $ = (s, el) => (el || document).querySelector(s);
  const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const C = {
    ink: '#16322a', ink2: '#46605a', muted: '#8c9a94',
    green: '#1f7a5c', red: '#bf462e', blue: '#3d77c6', amber: '#d39420',
    line: '#dfe5df'
  };
  let D = null;
  let DATA_VERSION = 0;

  const fmt = (x, d) => Number(x).toFixed(d == null ? 2 : d);
  const wan = (x) => (Number(x) / 10000);
  const weekday = (ds) => WD[new Date(ds + 'T00:00:00').getDay()];
  const shortDate = (ds) => ds ? ds.slice(2, 4) + '-' + ds.slice(5, 7) + '-' + ds.slice(8, 10) : '';
  const signed = (x, d) => (x > 0 ? '+' : '') + Number(x).toFixed(d == null ? 2 : d) + '%';

  const ZONE = {
    lo: { name: '低区', cls: 'blue', kicker: '低区 · 加仓', title: '阶梯加仓 · 定投加倍',
      desc: '比值已进入低区：穿到哪档就打哪档 3.33 万，同一档不重复；这周定投翻倍到 2380 元买创业板50（每周一次）。',
      today: '低区，阶梯加仓 + 定投加倍，钱打进创业板50' },
    mid: { name: '中间区', cls: 'gray', kicker: '中间区 · 停投', title: '停投 · 攒现金',
      desc: '今天不买创业板50，这笔钱进货币 / 511260，等跌回低区再按信号买。',
      today: '中间区，停投攒现金，钱进货币 / 511260' },
    hi: { name: '高区', cls: 'amber', kicker: '高区 · 切换', title: '全切红利低波',
      desc: '比值已到高区：把创业板50（含定投份额）一次性换成红利低波100（515100），并重置加仓梯队。',
      today: '高区，创业板50 全切红利低波100，重置阶梯' }
  };

  function moveText(x) {
    return x < 0 ? '跌' + Math.abs(x).toFixed(2) + '%' : '涨' + x.toFixed(2) + '%';
  }
  function chgSpan(x) {
    return '<span class="' + (x > 0 ? 'up' : 'down') + '">' + signed(x) + '</span>';
  }
  const LOGO = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">' +
    '<rect x="1" y="8" width="4" height="9" rx="1.2" fill="#3d77c6"/>' +
    '<rect x="7" y="3" width="4" height="14" rx="1.2" fill="#2f9d6f"/>' +
    '<rect x="13" y="6" width="4" height="11" rx="1.2" fill="#e0a23a"/></svg>';

  function head(title, sub, lead) {
    return '<div class="vhead"><div><div class="vtitle">' + LOGO + title + '</div>' +
      '<div class="vsub">' + sub + '</div></div>' +
      '<div class="vdate"><b>' + D.meta.data_date + '</b><span>' + weekday(D.meta.data_date) + ' · 收盘更新</span></div></div>' +
      (lead ? '<p class="vlead">' + lead + '</p>' : '');
  }

  function foot(extra) {
    return '<div class="foot">' +
      (extra ? '<div>' + extra + '</div>' : '') +
      '<div class="src">数据源：红利低波100 取中证指数官网（930955）；创业板50 取新浪财经日K（399673）；比值即两者收盘点数相除。</div>' +
      '<div class="src">数据截至 ' + D.meta.data_date + ' 收盘 · 更新于 ' + D.meta.generated_at +
      (location.hostname.indexOf('github.io') >= 0
        ? ' · 交易日 16:21 / 17:21 自动更新'
        : ' · <button id="reloadBtn">重新读取数据</button>') + '</div>' +
      '<div>个人研究记录，不构成投资建议。</div></div>';
  }

  /* ---------- SVG 图表 ---------- */

  function sparkline(ratios) {
    const n = ratios.length, W = 340, H = 112, L = 6, R = 8, T = 10, B = 6;
    const lo = 0.15, hi = Math.max(0.30, Math.max.apply(null, ratios) * 1.03);
    const x = (i) => L + (W - L - R) * i / (n - 1);
    const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    let d = '';
    for (let i = 0; i < n; i++) d += (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(ratios[i]).toFixed(1);
    const area = d + 'L' + x(n - 1).toFixed(1) + ',' + (H - B) + 'L' + x(0).toFixed(1) + ',' + (H - B) + 'Z';
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
    s += '<defs><linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + C.green + '" stop-opacity=".16"/>' +
      '<stop offset="1" stop-color="' + C.green + '" stop-opacity="0"/></linearGradient></defs>';
    [0.16, 0.28].forEach(function (v) {
      const yy = y(v);
      s += '<line x1="' + L + '" y1="' + yy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yy.toFixed(1) +
        '" stroke="#c9d2cc" stroke-width="1" stroke-dasharray="4 4"/>';
    });
    s += '<path d="' + area + '" fill="url(#sparkFill)"/>';
    s += '<path d="' + d + '" fill="none" stroke="' + C.green + '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>';
    const lx = x(n - 1), ly = y(ratios[n - 1]);
    s += '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="3.4" fill="#fff" stroke="' + C.green + '" stroke-width="1.8"/>';
    s += '</svg>';
    return s;
  }

  function yearChart(dates, ratios) {
    const n = ratios.length, W = 340, H = 250, L = 10, R = 8, T = 14, B = 26;
    const lo = 0.10, hi = 0.46;
    const x = (i) => L + (W - L - R) * i / (n - 1);
    const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const yLo = y(0.16), yHi = y(0.28);
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
    // 背景三区间
    s += '<rect x="' + L + '" y="' + yHi.toFixed(1) + '" width="' + (W - L - R) + '" height="' + (yLo - yHi).toFixed(1) + '" fill="#f7f8f5"/>';
    s += '<rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (yHi - T).toFixed(1) + '" fill="#fbf3e4"/>';
    s += '<rect x="' + L + '" y="' + yLo.toFixed(1) + '" width="' + (W - L - R) + '" height="' + (H - B - yLo).toFixed(1) + '" fill="#eef4fb"/>';
    // 阈值线
    s += '<line x1="' + L + '" y1="' + yHi.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yHi.toFixed(1) + '" stroke="#c8b68d" stroke-width="1" stroke-dasharray="5 4"/>';
    s += '<line x1="' + L + '" y1="' + yLo.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yLo.toFixed(1) + '" stroke="#a9c0dc" stroke-width="1" stroke-dasharray="5 4"/>';
    // 折线
    let d = '';
    for (let i = 0; i < n; i++) d += (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(ratios[i]).toFixed(1);
    s += '<path d="' + d + '" fill="none" stroke="' + C.green + '" stroke-width="1.5" stroke-linejoin="round"/>';
    const lx = x(n - 1), ly = y(ratios[n - 1]);
    s += '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="3.2" fill="#8fa39a"/>';
    // 阈值标签（盖在折线上方）
    s += '<rect x="' + (L + 4) + '" y="' + (yHi - 16).toFixed(1) + '" width="98" height="15" rx="3" fill="#fbf3e4"/>';
    s += '<text x="' + (L + 8) + '" y="' + (yHi - 5).toFixed(1) + '" font-size="9" fill="#9a7a37">0.28 以上换红利低波</text>';
    s += '<rect x="' + (L + 4) + '" y="' + (yLo - 16).toFixed(1) + '" width="90" height="15" rx="3" fill="#eef4fb"/>';
    s += '<text x="' + (L + 8) + '" y="' + (yLo - 5).toFixed(1) + '" font-size="9" fill="#4c6f9e">0.16 以下买创业板50</text>';
    // 年份刻度
    let lastYear = '';
    for (let i = 0; i < n; i++) {
      const yr = dates[i].slice(0, 4);
      if (yr !== lastYear) {
        lastYear = yr;
        if (parseInt(yr, 10) >= 2017) {
          s += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" font-size="9" fill="#9aa8a2" text-anchor="middle">' + yr + '</text>';
        }
      }
    }
    s += '</svg>';
    return s;
  }

  function navChart(nav, switches) {
    const rec = nav.recommended, bench = nav.benchmark;
    const n = rec.dates.length, W = 340, H = 224, L = 30, R = 10, T = 18, B = 24;
    const maxV = Math.max.apply(null, rec.values.concat(bench.values));
    const top = Math.ceil(maxV / 40) * 40;
    const x = (i) => L + (W - L - R) * i / (n - 1);
    const y = (v) => T + (H - T - B) * (1 - v / top);
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
    s += '<defs><linearGradient id="navFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + C.green + '" stop-opacity=".18"/>' +
      '<stop offset="1" stop-color="' + C.green + '" stop-opacity="0"/></linearGradient></defs>';
    // 网格 + y 轴
    for (let k = 0; k <= 4; k++) {
      const v = top * k / 4, yy = y(v);
      s += '<line x1="' + L + '" y1="' + yy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yy.toFixed(1) + '" stroke="#eef1ec" stroke-width="1"/>';
      s += '<text x="' + (L - 5) + '" y="' + (yy + 3).toFixed(1) + '" font-size="8.5" fill="#9aa8a2" text-anchor="end">' + (v === 0 ? '0万' : Math.round(v) + '万') + '</text>';
    }
    // 切换竖线
    (switches || []).forEach(function (sw) {
      const ym = sw.date.slice(0, 7);
      let idx = rec.dates.findIndex(function (d) { return d.slice(0, 7) === ym; });
      if (idx < 0) idx = 0;
      const xx = x(idx);
      s += '<line x1="' + xx.toFixed(1) + '" y1="' + T + '" x2="' + xx.toFixed(1) + '" y2="' + (H - B) + '" stroke="#d9b46a" stroke-width="1" stroke-dasharray="3 3"/>';
      const lab = sw.date.slice(2, 4) + '/' + sw.date.slice(5, 7) + ' 切换';
      const anchor = idx > n * 0.8 ? 'end' : 'start';
      s += '<text x="' + (xx + (anchor === 'end' ? -3 : 3)).toFixed(1) + '" y="' + (T - 5) + '" font-size="8.5" fill="#b3872d" text-anchor="' + anchor + '">' + lab + '</text>';
    });
    // 基准
    let db = '';
    for (let i = 0; i < n; i++) db += (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(bench.values[i]).toFixed(1);
    s += '<path d="' + db + '" fill="none" stroke="#b8c1bb" stroke-width="1.2" stroke-dasharray="4 3"/>';
    // 推荐
    let dr = '';
    for (let i = 0; i < n; i++) dr += (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(rec.values[i]).toFixed(1);
    const ar = dr + 'L' + x(n - 1).toFixed(1) + ',' + (H - B) + 'L' + x(0).toFixed(1) + ',' + (H - B) + 'Z';
    s += '<path d="' + ar + '" fill="url(#navFill)"/>';
    s += '<path d="' + dr + '" fill="none" stroke="' + C.green + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>';
    s += '<circle cx="' + x(n - 1).toFixed(1) + '" cy="' + y(rec.values[n - 1]).toFixed(1) + '" r="4.4" fill="' + C.green + '" stroke="#fff" stroke-width="1.6"/>';
    // x 轴年份
    let last = '';
    for (let i = 0; i < n; i++) {
      const yr = rec.dates[i].slice(0, 4);
      if (yr !== last && (i === 0 || parseInt(yr, 10) % 2 === 0 || i === 0)) {
        last = yr;
        s += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" font-size="8.5" fill="#9aa8a2" text-anchor="middle">' + yr + '</text>';
      }
    }
    s += '</svg>';
    return s;
  }

  /* ---------- 各视图 ---------- */

  function vSignal() {
    const L = D.latest, z = ZONE[L.zone];
    const pos = Math.max(0, Math.min(100, (L.ratio / 0.5) * 100));
    const today = '今天 创业板50 ' + moveText(L.cyb_chg) + '，红利低波' + moveText(L.dlv_chg) +
      '，比值' + (L.ratio_chg < 0 ? '回落' : '回升') + '到 <b>' + fmt(L.ratio, 4) + '</b>';
    const last250 = D.series.ratio.slice(-250);
    const distLo = L.ratio <= 0.16 ? '已进入低区' : '还需跌 ' + Math.abs(L.to_lo).toFixed(1) + '%';
    const distHi = L.ratio >= 0.28 ? '已进入高区' : '还需涨 ' + Math.abs(L.to_hi).toFixed(1) + '%';

    let h = head('风格轮动信号台', '创业板50 ÷ 红利低波100 · 阶梯建仓 + 定投', today);
    h += '<div class="bigwrap"><div class="bignum">' + fmt(L.ratio, 4) + '<small>倍</small></div></div>';
    h += '<div class="pills"><span class="pill">' + z.name + ' · 收盘</span>' +
      '<span class="pill">较上日 ' + signed(L.ratio_chg) + '</span>' +
      '<span class="pill">近1500日分位 ' + fmt(L.pct1500, 1) + '%</span></div>';

    // 区间条
    h += '<div class="range-wrap"><div class="range">' +
      '<div class="seg lo"></div><div class="seg mid"></div><div class="seg hi"></div>' +
      '<div class="marker" style="left:' + pos.toFixed(1) + '%"><b>' + fmt(L.ratio, 4) + '</b><i></i></div>' +
      '</div><div class="range-labels">' +
      '<span class="th" style="left:32%">0.16</span>' +
      '<span class="th" style="left:56%">0.28</span>' +
      '<span class="zn left">买创业板50</span>' +
      '<span class="zn mid">停投攒现金</span>' +
      '<span class="zn right">买红利低波</span>' +
      '</div></div>';

    // 动作卡
    h += '<div class="card action"><div class="kicker">' + z.kicker + '</div>' +
      '<h3>' + z.title + '</h3><p>' + z.desc + '</p></div>';

    // 两个指数
    h += '<div class="duo">' +
      '<div class="idx"><div class="top"><span>创业板50</span>' + chgSpan(L.cyb_chg) + '</div>' +
      '<div class="val">' + fmt(L.cyb, 2) + '</div><div class="code">399673 / 159949</div></div>' +
      '<div class="idx"><div class="top"><span>红利低波100</span>' + chgSpan(L.dlv_chg) + '</div>' +
      '<div class="val">' + fmt(L.dlv, 2) + '</div><div class="code">930955 / 515100</div></div>' +
      '</div>';

    // 250日走势
    h += '<div class="card chart-card"><div class="chart-title">近 250 个交易日比值走势</div>' +
      '<div class="chart">' + sparkline(last250) + '</div></div>';

    // 阶梯
    h += '<div class="ladder">' + L.ladder.map(function (x) {
      return '<div class="lad"><div class="lv">' + x.level.toFixed(2) + '</div>' +
        '<div class="amt">' + (x.amount / 10000).toFixed(2) + '万</div>' +
        '<div class="need">还需跌 ' + Math.abs(x.need).toFixed(1) + '%</div></div>';
    }).join('') + '</div>';
    h += '<div class="note" style="margin:8px 4px 0">阶梯 0.17 / 0.15 / 0.13 各打 3.33 万，跌破即打、每档只打一次；破 0.28 时一并换成红利低波。</div>';

    // 距阈值
    h += '<div class="ladder-split">' +
      '<div class="split"><div class="lb">距低区线 0.16</div><div class="vv blue">' + distLo + '</div></div>' +
      '<div class="split"><div class="lb">距高区线 0.28</div><div class="vv amber">' + distHi + '</div></div>' +
      '</div>';

    h += foot();
    return h;
  }

  function vTen() {
    const S = D.stats;
    const zs = S.zone_share;
    let h = head('比值十年走势', '创业板50 ÷ 红利低波100 · 2016-09-23 至今 ' + S.days + ' 个交易日', '全部历史 · 背景为三个区间');
    h += '<div class="card chart-card" style="padding-top:8px"><div class="chart">' + yearChart(D.series.dates, D.series.ratio) + '</div></div>';
    h += '<div class="stats5">' +
      '<div class="stat"><div class="lb">十年均值</div><div class="vv">' + fmt(S.mean, 4) + '</div></div>' +
      '<div class="stat"><div class="lb">十年中位</div><div class="vv">' + fmt(S.median, 4) + '</div></div>' +
      '<div class="stat"><div class="lb">十年最低</div><div class="vv blue">' + fmt(S.min, 4) + '</div></div>' +
      '<div class="stat"><div class="lb">十年最高</div><div class="vv amber">' + fmt(S.max, 4) + '</div></div>' +
      '<div class="stat"><div class="lb">当前分位</div><div class="vv">' + fmt(S.pct1500, 1) + '%</div></div>' +
      '</div>';
    h += '<div class="zonebar"><i style="width:' + zs.lo + '%;background:#a9c8ee"></i>' +
      '<i style="width:' + zs.mid + '%;background:#cfd4cf"></i>' +
      '<i style="width:' + zs.hi + '%;background:#eec27d"></i></div>';
    h += '<div class="zonelegend"><span class="z-lo">低区 <b>' + zs.lo + '%</b> 的周</span>' +
      '<span class="z-mid">中间区 <b>' + zs.mid + '%</b></span>' +
      '<span class="z-hi">高区 <b>' + zs.hi + '%</b></span></div>';
    h += foot('区间划分：0.16 以下买创业板50 · 0.16–0.28 停投 · 0.28 以上换红利低波100；占比按周频统计（共 ' + S.weeks + ' 周）。十年最低 ' + S.min_date + '，最高 ' + S.max_date + '。');
    return h;
  }

  function vStrat() {
    const L = D.latest, BT = D.backtest, P = D.meta.params;
    let h = head('策略：阶梯 + 定投', '20 万本金 · 0.16 以下买创业板50 · 0.28 以上全切红利低波');
    // 阶梯卡
    h += '<div class="ladder">' + L.ladder.map(function (x) {
      const sub = x.prev_trigger ? '上轮 ' + shortDate(x.prev_trigger) + ' 触发' : '上轮未触发';
      return '<div class="lad"><div class="lv">' + x.level.toFixed(2) + '</div>' +
        '<div class="amt">' + (x.amount / 10000).toFixed(2) + '万</div>' +
        '<div class="need">还需跌 ' + Math.abs(x.need).toFixed(1) + '%</div>' +
        '<div class="prev">' + sub + '</div></div>';
    }).join('') + '</div>';

    // 三档动作
    h += '<div class="card" style="padding:12px 14px">' +
      '<div class="rule-row"><div class="rule-main"><div class="t"><span>① 比值 &lt; 0.16</span><span class="tag blue">买创业板50</span></div>' +
      '<div class="d">穿到哪档打哪档 3.33 万，另加周定投 2380 元</div></div></div>' +
      '<div class="rule-row"><div class="rule-main"><div class="t"><span>② 0.16 – 0.28</span><span class="tag gray">停投攒现金</span></div>' +
      '<div class="d">一分不买，钱进货币基金 / 511260，等走出中间区</div></div></div>' +
      '<div class="rule-row"><div class="rule-main"><div class="t"><span>③ 比值 &gt; 0.28</span><span class="tag amber">全切红利低波</span></div>' +
      '<div class="d">创50 仓位（含定投份额）一次换 515100，锁定利润</div></div></div>' +
      '</div>';

    // 回测对比
    h += '<div class="card">' +
      '<div class="card-title" style="margin:0">十年回测对比</div>' +
      '<div class="note" style="margin-bottom:2px">20 万 + 每周 1000 · 含股息复投 · 右侧为期末总资产 / XIRR</div>';
    BT.schemes.forEach(function (s) {
      const rec = s.key === 'mixed';
      h += '<div class="bt-row' + (rec ? ' rec' : '') + '">' +
        '<div><div class="bt-name">' + s.name + (rec ? '<span class="rec-tag">推荐</span>' : '') + '</div>' +
        '<div class="bt-desc">' + s.desc + '</div></div>' +
        '<div class="bt-right"><div><span class="bt-final">' + (s.final / 10000).toFixed(1) + '万</span>' +
        '<span class="bt-xirr">' + (s.xirr > 0 ? '+' : '') + s.xirr.toFixed(2) + '%</span></div>' +
        '<div class="bt-sub">投入 ' + (s.invested / 10000).toFixed(1) + '万 · 最大回撤 ' + Math.abs(s.mdd).toFixed(1) + '%</div></div></div>';
    });
    h += '<div class="note" style="margin-top:8px">回测区间 ' + BT.assumptions.start + ' ~ ' + BT.assumptions.end +
      '（周频执行）· 含股息复投（红利 5.0% / 成长 0.6%），现金 3.76% · 未计交易费用与跟踪误差 · 阈值是事后确定的，存在过拟合风险</div></div>';

    // 净值
    const recS = BT.schemes.filter(function (s) { return s.key === 'mixed'; })[0];
    const gain = recS.final - recS.invested;
    h += '<div class="vhead" style="margin-top:26px"><div><div class="vtitle" style="font-size:17px">推荐方案净值</div>' +
      '<div class="vsub">10 万摊平 + 10 万阶梯 · 低区加倍 · 高区切换</div></div>' +
      '<div class="vdate"><b>' + D.meta.data_date + '</b><span>' + weekday(D.meta.data_date) + ' · 收盘更新</span></div></div>';
    h += '<div class="grid2">' +
      '<div class="kv"><div class="lb">累计投入</div><div class="vv">' + (recS.invested / 10000).toFixed(1) + '万</div>' +
      '<div class="sub">20 万本金 + 每周 1000 元 · ' + D.stats.weeks + ' 周</div></div>' +
      '<div class="kv"><div class="lb">期末总资产</div><div class="vv">' + (recS.final / 10000).toFixed(1) + '万</div>' +
      '<div class="sub">收益 +' + (gain / 10000).toFixed(1) + '万（' + (recS.final / recS.invested).toFixed(1) + ' 倍）</div></div>' +
      '<div class="kv"><div class="lb">年化收益 XIRR</div><div class="vv green">+' + recS.xirr.toFixed(2) + '%</div>' +
      '<div class="sub">按周现金流折算 · 含股息复投</div></div>' +
      '<div class="kv"><div class="lb">最大回撤</div><div class="vv red">' + recS.mdd.toFixed(1) + '%</div>' +
      '<div class="sub">净值口径 · 十年切换 ' + recS.switches + ' 次</div></div>' +
      '</div>';

    h += '<div class="card chart-card">' +
      '<div style="display:flex;gap:14px;align-items:center;padding:2px 4px 6px;font-size:11px;color:#5b6f68">' +
      '<span><i style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + C.green + ';margin-right:5px"></i>推荐方案（重仓 + 定投 + 切换）</span>' +
      '<span><i style="display:inline-block;width:14px;border-top:1.5px dashed #aab5af;vertical-align:middle;margin-right:5px"></i>纯定投基线</span></div>' +
      '<div class="chart">' + navChart(BT.nav, D.events.high) + '</div></div>';
    h += foot('月度净值（总资产，万元），最后一个点为 ' + D.meta.data_date + '；含股息复投（红利 5.0% / 成长 0.6%），现金 3.76%，未计交易费用。');
    return h;
  }

  function vRules() {
    const zs = D.stats.zone_share;
    const hi = D.events.high, lo = D.events.low;
    const lastHi = hi.length ? hi[hi.length - 1] : null;
    const l13 = D.latest.ladder.filter(function (x) { return x.level === 0.13; })[0];
    let h = head('执行规则 · 照搬就行', '不预测涨跌，只看比值落在哪个区间');
    h += '<div class="card" style="padding:10px 14px 4px">' +
      '<table class="ztable"><thead><tr><th>区间</th><th>比值</th><th>动作 / 标的</th><th style="text-align:right">历史占比</th></tr></thead><tbody>' +
      '<tr><td><span class="zn"><i class="dot blue"></i>低区</span></td><td class="num">&lt; 0.16</td>' +
      '<td class="act">阶梯加仓 + 定投加倍<div class="tg">创业板50 · 399673 / 159949</div></td><td class="num" style="text-align:right">' + zs.lo.toFixed(1) + '%</td></tr>' +
      '<tr><td><span class="zn"><i class="dot gray"></i>中间区</span></td><td class="num">0.16–0.28</td>' +
      '<td class="act">停投，钱进 511260<div class="tg">现金 / 国债ETF · 511260</div></td><td class="num" style="text-align:right">' + zs.mid.toFixed(1) + '%</td></tr>' +
      '<tr><td><span class="zn"><i class="dot amber"></i>高区</span></td><td class="num">&gt; 0.28</td>' +
      '<td class="act">创50 全切红利低波<div class="tg">红利低波100 · 930955 / 515100</div></td><td class="num" style="text-align:right">' + zs.hi.toFixed(1) + '%</td></tr>' +
      '</tbody></table></div>';

    // 四条纪律
    h += '<div class="card"><div class="card-title">阶梯重仓的四条纪律</div><ul class="disc">' +
      '<li><b>一、每档只打一次。</b>同一档位在一轮周期里不重复加仓，避免越跌越买、越买越多。</li>' +
      '<li><b>二、回到 0.28 以上再重置。</b>' + (lastHi ? lastHi.date + ' 已上穿 0.28 完成第 ' + hi.length + ' 次切换，梯队随之重置' : '尚未上穿 0.28') +
      '——当前 0.17 档处于待触发状态，跌破即打第一档。</li>' +
      '<li><b>三、只在首次穿越动手，且要收盘确认。</b>高区切换看周五收盘（两次切换日都是周五），阶梯档位看日线收盘首次跌破；盘中插针不算。</li>' +
      '<li><b>四、没触发就是没触发。</b>0.13 档历史只触发过 ' + l13.triggers + ' 次、最近一次 ' + (l13.last_trigger || '—') +
      '，钱闲着就是成本，不许临时降标准追高。</li></ul></div>';

    // 高区切换
    h += '<div class="card"><div class="card-title" style="color:#a8720f">高区切换（收益主要来源）</div>' +
      '<div class="hiscase">比值升破 0.28，说明成长贵了、红利便宜了——把创业板50 一次性全部换成红利低波100，包括定投累积的份额，不再等更高。十年只发生 ' + hi.length + ' 次，正是这两次锁住了成长段的利润，躲开了创50 后面的深度回撤。</div>' +
      '<div class="his-pills">' + hi.map(function (x) {
        return '<span class="his-pill">' + shortDate(x.date) + ' 比值 <b>' + x.ratio.toFixed(4) + '</b></span>';
      }).join('') + '</div></div>';
    h += foot('区间按周频统计（共 ' + D.stats.weeks + ' 周）；"历史占比" 指 2016-09-23 以来周线收盘落在该区间的比例。');
    return h;
  }

  function vList() {
    const L = D.latest, z = ZONE[L.zone];
    const lastHi = D.events.high.length ? D.events.high[D.events.high.length - 1].date : null;
    let h = head('每日操作清单', '每天约 3 分钟 · 只看一个比值，别的不看');
    h += '<div class="today">今天：' + z.today + '</div>';
    const steps = [
      ['看一次比值', '打开「风格轮动信号台」看顶部数字落在哪个区间，其余时间不看盘。'],
      ['先查阶梯', '比值下穿 0.17 / 0.15 / 0.13？穿到哪档就打哪档 3.33 万，同一档不重复。'],
      ['定投日才动手', '定投日（每周一次）：平时 1190 元，低区翻倍到 2380 元买创业板50；高区投红利低波；中间区一分不买，钱先停货币基金 511260。'],
      ['检查是否破 0.28', '若破，把创业板50 全部换成 515100' + (lastHi ? '（上次 ' + shortDate(lastHi) + '）' : '') + '，并重置加仓梯队。'],
      ['不做主观判断', '穿档就买，破线就换，没信号就等。机械执行是这套系统唯一的要求。']
    ];
    h += steps.map(function (s, i) {
      return '<div class="step"><div class="no">' + (i + 1) + '</div><div><div class="st">' + s[0] + '</div><div class="sd">' + s[1] + '</div></div></div>';
    }).join('');
    h += foot('当前比值 ' + fmt(L.ratio, 4) + '（' + z.name + '）· 阈值：低区 &lt; 0.16，高区 &gt; 0.28。');
    return h;
  }

  /* ---------- 渲染与导航 ---------- */

  const VIEWS = { signal: vSignal, ten: vTen, strat: vStrat, rules: vRules, list: vList };

  function render() {
    if (!D) return;
    const v = (location.hash || '#signal').slice(1);
    const key = VIEWS[v] ? v : 'signal';
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === key);
    });
    $('#view').innerHTML = VIEWS[key]();
    const rb = $('#reloadBtn');
    if (rb) rb.addEventListener('click', function () { load(true); });
    window.scrollTo(0, 0);
  }

  function load(force) {
    if (!force) {
      $('#view').innerHTML = '<div class="loading">正在读取数据…</div>';
    }
    fetch('data/data.json?t=' + Date.now() + (force ? '&force=1' : ''), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      D = d;
      render();
    }).catch(function (e) {
      $('#view').innerHTML = '<div class="err">读取 data/data.json 失败：' + e.message +
        '<br>如果你是在本地直接双击打开 index.html，浏览器会拦截本地 JSON 读取——请在目录里运行 ' +
        '<code>python3 -m http.server 8000</code> 后访问 <code>http://localhost:8000</code>；线上站点不受影响。</div>';
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        location.hash = '#' + b.getAttribute('data-v');
      });
    });
    window.addEventListener('hashchange', render);
    load(false);
  });
})();
